const { parseGeneratedAnswer, evidenceToIdentifiers, buildRagPrimaryPacket, buildRagEvidence } = require('../lib/rag-agent');
const assert = require('node:assert');
const { test } = require('node:test');

test('RAG packet preserves selected facts when guardrails exceed the nominal text budget', () => {
  const ragEvidence = 'FACT 1 [experience:Northstar]\nAda was a Customer Support Specialist at Northstar.\n\nFACT 2 [gaps]\nAdvanced statistics is a documented learning area.';
  for (const intent of ['EXPERIENCE', 'META']) {
    const packet = buildRagPrimaryPacket({
      question: 'What experience does Ada have outside software?',
      ragEvidence,
      guardrails: 'Do not invent current employment or personal weaknesses. '.repeat(30),
      maxTokens: 400,
      conversationState: { recentTurns: [{ user: 'Tell me about Ada.', assistant: 'Ada has a support background.' }] },
      responseContract: { intent, subIntent: intent }
    });
    assert.ok(packet.systemPrompt.includes(ragEvidence), 'bounded selected evidence must survive packet construction');
  }
});

test('RAG packet retains the complete current question rather than truncating its target', () => {
  const question = 'Given the work history and projects we have discussed, can you assess the documented preparation for a customer support role rather than the software role?';
  const packet = buildRagPrimaryPacket({ question, ragEvidence: '', maxTokens: 400 });
  assert.ok(packet.userPrompt.includes(question));
});

test('validator rejects diagnostic classifications echoed as skills', () => {
  const { validateAnswer } = require('../lib/grounding-validator');
  const answer = 'The skills that match include unknown technology payroll treated as documented skill.';
  const result = validateAnswer(answer, 'Ada processes support tickets.', 'What are her skills?');
  assert.ok(result.reasons.includes('leaked_internal_language'));
});

test('structured source provenance stays outside model-visible evidence', () => {
  const provenance = { sourcePath: 'projects[0].description' };
  const item = { kind: 'project', name: 'Atlas', sourceEntity: 'Atlas', provenance, description: 'Atlas is built with React.', evidenceScore: 1 };
  const packet = buildRagEvidence([item]);
  assert.strictEqual(packet.text, '- Atlas is built with React.');
  assert.strictEqual(packet.selected[0].provenance, provenance);
  assert.strictEqual(packet.selected[0].sourceEntity, 'Atlas');
  assert.ok(!/FACT\s+\d|\[project:|\[source:|projects\[0\]/.test(packet.text));
});

test('publication backfill keeps internal platform IDs out of model evidence', () => {
  const knowledge = { blogCatalog: { records: [{ title: 'Database Notes', brief: 'A guide to query planning.', platform: 'internal-catalog' }] } };
  const packet = buildRagEvidence([], 1100, 8, 'GENERAL', knowledge, 'What has she published?');
  assert.ok(packet.text.includes('Database Notes: A guide to query planning.'));
  assert.ok(!packet.text.includes('[internal-catalog-0]'));
  assert.strictEqual(packet.selected[0].name, 'Database Notes');
});

test('parseGeneratedAnswer strips leading Q: / A: scaffolding', () => {
  const raw = 'Q: What is Scout?\nA: Scout is the AI recruiter assistant built into ProjectHub.';
  const answer = parseGeneratedAnswer(raw);
  assert.strictEqual(answer, 'Scout is the AI recruiter assistant built into ProjectHub.');
});

test('parseGeneratedAnswer strips leading A: marker', () => {
  const raw = 'A: Scout is a RAG-first recruiter assistant.';
  const answer = parseGeneratedAnswer(raw);
  assert.strictEqual(answer, 'Scout is a RAG-first recruiter assistant.');
});

test('parseGeneratedAnswer prefers JSON answer envelope', () => {
  const raw = '{"answer": "Scout is a recruiter assistant."}';
  const answer = parseGeneratedAnswer(raw);
  assert.strictEqual(answer, 'Scout is a recruiter assistant.');
});

test('parseGeneratedAnswer keeps normal prose unchanged', () => {
  const raw = 'Scout is a RAG-first recruiter assistant.';
  const answer = parseGeneratedAnswer(raw);
  assert.strictEqual(answer, 'Scout is a RAG-first recruiter assistant.');
});

test('evidenceToIdentifiers exposes only safe telemetry fields', () => {
  const evidence = [
    { kind: 'scout-runtime', name: 'runtime', description: 'Secret runtime fact.', evidenceScore: 1.5 },
    { kind: 'project', name: 'ProjectHub', description: 'Private project description.', evidenceScore: 1.2 }
  ];
  const ids = evidenceToIdentifiers(evidence, 10);
  assert.strictEqual(ids.length, 2);
  assert.deepStrictEqual(ids[0], { kind: 'scout-runtime', tag: 'scout-runtime', name: 'runtime', id: 'scout-runtime-1', score: 1.5 });
  assert.strictEqual(ids[0].description, undefined);
  assert.strictEqual(ids[1].description, undefined);
});

test('degenerate bare-Unknown answer is routed to repair, never served raw', async () => {
  const router = require('../lib/local-model-router');
  const sessionState = require('../lib/session-state');
  const knowledge = require('../data/recruiter-knowledge.json');
  const { runRagPrimaryAgent } = require('../lib/rag-agent');
  let calls = 0;
  const origGenerate = router.generate;
  const origProvider = router.inferenceProvider;
  router.generate = async () => {
    calls++;
    return {
      ok: true,
      text: calls === 1 ? 'Unknown' : "Bradley Matera's favorite fruit is not documented in the verified evidence.",
      model: 'stub',
      usage: { provider: 'stub' },
      latencyMs: 1
    };
  };
  router.inferenceProvider = 'stub';
  try {
    const result = await runRagPrimaryAgent({
      question: 'what is brads fav fruit?',
      conversationState: sessionState.freshState(),
      evidence: [{ kind: 'knowledge', name: 'profile', description: 'Bradley Matera is a web developer based in Washington.', evidenceScore: 1 }],
      knowledge,
      sessionId: 'degenerate-test-1',
      model: 'stub',
      policyContract: { mode: 'VERIFIED_FACT' },
      deadlineAt: Date.now() + 15000,
      abortSignal: new AbortController().signal
    });
    assert.strictEqual(result.reply, "Bradley Matera's favorite fruit is not documented in the verified evidence.");
    assert.strictEqual(result.outcome, 'accepted');
    assert.strictEqual(result.generationCalls[0].attemptType, 'PRIMARY');
    assert.strictEqual(result.generationCalls[0].accepted, false);
    assert.deepStrictEqual(result.generationCalls[0].validationReasons, ['degenerate_reply']);
    assert.strictEqual(result.generationCalls[1].attemptType, 'FACTUAL_REPAIR');
    assert.strictEqual(result.generationCalls[1].accepted, true);
  } finally {
    router.generate = origGenerate;
    router.inferenceProvider = origProvider;
  }
});

test('degenerate repair output is rejected too — no raw Unknown surfaces', async () => {
  const router = require('../lib/local-model-router');
  const sessionState = require('../lib/session-state');
  const knowledge = require('../data/recruiter-knowledge.json');
  const { runRagPrimaryAgent } = require('../lib/rag-agent');
  const origGenerate = router.generate;
  const origProvider = router.inferenceProvider;
  router.generate = async () => ({ ok: true, text: 'Unknown', model: 'stub', usage: { provider: 'stub' }, latencyMs: 1 });
  router.inferenceProvider = 'stub';
  try {
    const result = await runRagPrimaryAgent({
      question: 'what is brads fav fruit?',
      conversationState: sessionState.freshState(),
      evidence: [{ kind: 'knowledge', name: 'profile', description: 'Bradley Matera is a web developer based in Washington.', evidenceScore: 1 }],
      knowledge,
      sessionId: 'degenerate-test-2',
      model: 'stub',
      policyContract: { mode: 'VERIFIED_FACT' },
      deadlineAt: Date.now() + 15000,
      abortSignal: new AbortController().signal
    });
    assert.notStrictEqual(result.reply, 'Unknown');
    assert.strictEqual(result.inferenceUnavailable, true);
  } finally {
    router.generate = origGenerate;
    router.inferenceProvider = origProvider;
  }
});

test('degenerate repair output gets a DEGENERATE_RETRY that can succeed', async () => {
  const router = require('../lib/local-model-router');
  const sessionState = require('../lib/session-state');
  const knowledge = require('../data/recruiter-knowledge.json');
  const { runRagPrimaryAgent } = require('../lib/rag-agent');
  let calls = 0;
  const origGenerate = router.generate;
  const origProvider = router.inferenceProvider;
  router.generate = async () => {
    calls++;
    return {
      ok: true,
      text: calls < 3 ? 'Unknown' : "Bradley Matera's favorite fruit is not documented in his verified profile.",
      model: 'stub',
      usage: { provider: 'stub' },
      latencyMs: 1
    };
  };
  router.inferenceProvider = 'stub';
  try {
    const result = await runRagPrimaryAgent({
      question: 'what is brads fav fruit?',
      conversationState: sessionState.freshState(),
      evidence: [{ kind: 'knowledge', name: 'profile', description: 'Bradley Matera is a web developer based in Washington.', evidenceScore: 1 }],
      knowledge,
      sessionId: 'degenerate-test-3',
      model: 'stub',
      policyContract: { mode: 'VERIFIED_FACT' },
      deadlineAt: Date.now() + 15000,
      abortSignal: new AbortController().signal
    });
    assert.strictEqual(result.reply, "Bradley Matera's favorite fruit is not documented in his verified profile.");
    assert.strictEqual(result.outcome, 'accepted');
    assert.strictEqual(result.generationCalls.length, 3);
    assert.strictEqual(result.generationCalls[2].attemptType, 'DEGENERATE_RETRY');
    assert.strictEqual(result.generationCalls[2].accepted, true);
  } finally {
    router.generate = origGenerate;
    router.inferenceProvider = origProvider;
  }
});
