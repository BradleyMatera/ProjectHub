'use strict';

// RAG-first Scout agent.
//
// For normal substantive questions the model context is built FIRST from the
// BM25/RRF evidence already retrieved by the server. Deterministic tools may
// still run, but their output is treated as optional enrichment, not the
// primary answer source.

const router = require('./local-model-router');
const { executeAgentTool } = require('./agent-tools');
const { validateAnswer } = require('./grounding-validator');
const { resolveReferents } = require('./session-state');
const { buildConversationState, resolveReferent } = require('./conversation-resolver');
const { preRoute, rewriteQuery, formatResponseContract, REPAIR_HINTS } = require('./lite-agent');
const { findArithmeticSubtasks, formatComputedFacts, asksForComputedResult, resultSurfaceForms } = require('./arithmetic-tool');
const { buildResponseContract } = require('./response-contract');
const { classifyIntent } = require('./completeness-check');
const { buildRagChunks } = require('./rag-chunks');
const scoutIdentity = require('./scout-identity');
const knowledgeAccess = require('./knowledge-access');

const ESTIMATED_CHARS_PER_TOKEN = 4;
const RAG_MAX_TOKENS = parseInt(process.env.SCOUT_RAG_MAX_TOKENS || '400', 10);
const RAG_TIMEOUT_MS = Math.max(3000, Math.min(parseInt(process.env.SCOUT_RAG_TIMEOUT_MS || '15000', 10), 30000));
const RAG_REPAIR_TIMEOUT_MS = Math.max(2000, Math.min(parseInt(process.env.SCOUT_RAG_REPAIR_TIMEOUT_MS || '8000', 10), 15000));
const RAG_NUM_CTX = parseInt(process.env.SCOUT_RAG_NUM_CTX || '1024', 10);
const RAG_NUM_PREDICT = parseInt(process.env.SCOUT_RAG_NUM_PREDICT || '220', 10);
const RAG_ENABLE_REPAIR = process.env.SCOUT_RAG_ENABLE_REPAIR !== 'false';
const RAG_EVIDENCE_MAX_CHARS = parseInt(process.env.SCOUT_RAG_EVIDENCE_MAX_CHARS || '1100', 10);
const RAG_EVIDENCE_MAX_ITEMS = parseInt(process.env.SCOUT_RAG_EVIDENCE_MAX_ITEMS || '8', 10);
const CONTROL_MODES = new Set(['GREETING', 'USER_PROFILE_UPDATE', 'USER_PROFILE_QUERY', 'THANKS', 'FAREWELL', 'HELP', 'CONVERSATIONAL', 'SMALL_TALK', 'REQUEST_TO_SAY', 'CLARIFY_PREVIOUS_ASSISTANT', 'CLARIFICATION', 'OUT_OF_SCOPE', 'REFUSAL', 'META']);

function estimatedInputTokens(text) {
  const str = String(text || '');
  const words = str.split(/\s+/).filter(Boolean).length;
  const punct = (str.match(/[.,;:!?()[\]{ }"'`/\\@#$%^&*+=|<>~]/g) || []).length;
  return Math.ceil((words * 1.3 + punct * 0.5) * 1.15);
}

function truncate(text, maxChars) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return clean.slice(0, maxChars - 1).trimEnd() + '…';
}

function dedupeEvidence(evidence) {
  const seen = new Set();
  return evidence.filter(item => {
    const key = `${item.kind || ''}|${item.name || ''}|${(item.description || '').slice(0, 120)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Safe telemetry identifiers for evidence. Never include raw description text in
// the response payload — the UI only needs to show counts and short tags.
function evidenceToIdentifiers(evidence, limit) {
  return evidence.slice(0, limit || evidence.length).map((item, i) => ({
    kind: item.kind || 'evidence',
    tag: item.kind || 'evidence',
    name: item.name || '',
    id: `${item.kind || 'evidence'}-${i + 1}`,
    score: item.evidenceScore || 0
  }));
}

function makeDirectKbResponse(directAnswer, contextTokens, startedAt, events, route, toolResult, enrichment, evidence, rewrite, rewritten, responseContract) {
  return {
    reply: directAnswer,
    proseSource: 'DIRECT_KB',
    provider: 'knowledge-base',
    model: 'direct',
    fallback: false,
    inferenceUnavailable: false,
    outcome: 'accepted',
    events,
    contextTokens,
    latencyMs: Date.now() - startedAt,
    generationAttempts: 0,
    generationCalls: [],
    actualProviderCalls: 0,
    operation: route?.operation || 'search',
    toolResults: route?.tool ? [{ tool: route.tool, result: toolResult }] : [],
    rewritten: rewrite?.rewritten_ || rewritten,
    rewrittenQuery: rewritten,
    validation: { valid: true, verdict: 'supported', reasons: [] },
    responseContract,
    steps: [{ type: 'rag_direct_kb' }],
    retrievalCandidates: evidenceToIdentifiers(evidence, 10),
    selectedEvidence: evidenceToIdentifiers(evidence, RAG_EVIDENCE_MAX_ITEMS),
    toolEnrichment: enrichment,
    rawPrimary: null,
    rawRepair: null
  };
}

function backfillEvidence(evidence, intent, knowledge, question) {
  if (!knowledge) return evidence;
  const q = String(question || '').toLowerCase();
  const isNonTechExperience = intent === 'EXPERIENCE' && /\b(?:non[-\s]?technical|nontechnical|not\s+technical|not\s+in\s+(?:tech|technology)|outside\s+(?:of\s+)?(?:tech|technology|software|development|coding|engineering)|before\s+(?:moving|getting)\s+(?:into|to)\s+(?:tech|technology|software|development|coding|engineering)|career\s+before\s+(?:tech|technology|software|development|coding|engineering)|work\s+(?:outside|before|other\s+than|besides|apart\s+from)\s+(?:tech|technology|software|development|coding|engineering))\b/i.test(q);
  const filled = evidence.filter(e => {
    const tag = e.kind || e.tag || '';
    if (intent === 'EXPERIENCE' && tag === 'experience') return false;
    if (intent === 'NEGATIVE_ASSESSMENT' && tag === 'gaps') return false;
    return true;
  });

  if (intent === 'EXPERIENCE') {
    // Portable experience classification: use only explicit tenant metadata.
    // Do not infer technical vs non-technical from occupation keywords.
    function classifyExperience(exp) {
      const sources = [exp.classification, exp.domain, exp.category, exp.type, ...(exp.tags || [])]
        .filter(Boolean).join(' ').toLowerCase();
      if (/\b(?:non[-\s]?technical|nontechnical)\b/.test(sources)) return 'nontechnical';
      if (/\b(?:technical|tech)\b/.test(sources)) return 'technical';
      return undefined;
    }
    const scored = (knowledge.experience || []).map((e, i) => ({ e, i, cls: classifyExperience(e) }));
    if (isNonTechExperience) {
      const order = { nontechnical: 0, undefined: 1, technical: 2 };
      const rank = cls => order[cls] ?? 1;
      scored.sort((a, b) => {
        const ra = rank(a.cls);
        const rb = rank(b.cls);
        if (ra !== rb) return ra - rb;
        return a.i - b.i; // preserve source order within the same class
      });
    }
    scored.forEach(({ e, i }) => {
      if (!e) return;
      const summary = (e.summary || '').trim();
      const text = `${e.role || ''}${e.company ? ` at ${e.company}` : ''}${e.dates ? ` (${e.dates})` : ''}${summary ? `: ${summary.length > 140 ? summary.slice(0, 140) + '…' : summary}` : ''}`.trim();
      if (!text) return;
      filled.push({
        kind: 'experience',
        tag: 'experience',
        name: e.company || e.role || `experience-${i}`,
        description: text,
        text,
        evidenceScore: 0.05, pinned: true
      });
    });
  }

  if (intent === 'CONTACT') {
    const id = knowledge.identity || {};
    const methods = [];
    if (id.email) methods.push(`email ${id.email}`);
    if (id.phone) methods.push(`phone ${id.phone}`);
    if (id.linkedInUrl) methods.push(`LinkedIn ${id.linkedInUrl}`);
    if (id.gitHubUrl) methods.push(`GitHub ${id.gitHubUrl}`);
    if (id.portfolioUrl) methods.push(`portfolio ${id.portfolioUrl}`);
    if (methods.length) {
      const text = `Public contact methods for ${id.name || 'the candidate'}: ${methods.join(', ')}.`;
      filled.push({
        kind: 'contact',
        tag: 'contact',
        name: 'contact-info',
        description: text,
        text,
        evidenceScore: 0.05, pinned: true
      });
    }
  }

  // Publication questions arrive under coarse intents (YES_NO, GENERAL), so
  // they need a question-driven backfill: any tenant with a publication
  // catalog should surface it for "has he published / written / blogged".
  if (/\b(?:publish(?:ed|es|ing)?|blogs?|blogging|articles?|wrote|written|writes|dev\.?to)\b/i.test(q)) {
    const posts = (knowledge.blogCatalog?.records || []).filter(p => p && (p.title || p.brief));
    const subjectRefStop = new Set([...knowledgeAccess.getSubjectReferenceSet(knowledge), 'you', 'your']);
    const questionTerms = new Set(q.split(/[^a-z0-9]+/).filter(w => w.length >= 3 &&
      !subjectRefStop.has(w) &&
      !/^(?:the|has|have|did|does|any|anything|about|and|for|with|that|this|what|when|where|who|how|why|are|was|were|been|ever|any)$/.test(w)));
    const ranked = posts.map((post, i) => {
      const text = `${post.title || ''} ${post.brief || ''}`.toLowerCase();
      let overlap = 0;
      for (const t of questionTerms) if (text.includes(t)) overlap++;
      return { post, i, overlap };
    }).sort((a, b) => b.overlap - a.overlap || a.i - b.i);
    ranked.slice(0, 4).forEach(({ post, i }) => {
      const text = `${post.title || 'Post'}: ${post.brief || ''}${post.url ? ` URL: ${post.url}` : ''}`;
      filled.push({
        kind: 'blog',
        tag: 'blog',
        name: post.title || `blog-${i}`,
        description: text,
        text,
        // Keep platform provenance in structured telemetry only, never in the
        // model-visible description/text.
        provenance: post.platform ? { platform: post.platform, index: i } : undefined,
        evidenceScore: 0.05, pinned: true
      });
    });
  }

  if (intent === 'NEGATIVE_ASSESSMENT') {
    const gapSources = [];
    if (Array.isArray(knowledge.summary?.honestGaps)) gapSources.push(...knowledge.summary.honestGaps);
    if (Array.isArray(knowledge.summary?.learningGaps)) gapSources.push(...knowledge.summary.learningGaps);
    for (const [group, values] of Object.entries(knowledge.skills || {})) {
      if (Array.isArray(values) && /learning|gap|adjacent/i.test(group)) gapSources.push(...values);
    }
    if (gapSources.length) {
      const text = `Documented gaps and learning areas: ${gapSources.map(g => typeof g === 'string' ? g : String(g.label || g.name || g.skill || g.title || '')).filter(Boolean).join(' ')}`;
      filled.push({
        kind: 'gaps',
        tag: 'gaps',
        name: 'documented-gaps',
        description: text,
        text,
        evidenceScore: 0.05, pinned: true
      });
    }
  }

  return dedupeEvidence(filled);
}

function buildRagEvidence(evidence, maxChars = RAG_EVIDENCE_MAX_CHARS, maxItems = RAG_EVIDENCE_MAX_ITEMS, intent = null, knowledge = null, question = null) {
  const filledEvidence = backfillEvidence(evidence, intent, knowledge, question);
  const baseBoost = {
    identity: 1.2,
    pitch: 1.2,
    summary: 1.2,
    'what-he-does': 1.15,
    'looking-for': 1.1,
    'target-roles': 1.1,
    education: 1.15,
    experience: 1.15,
    skills: 1.1,
    project: 1.1,
    faq: 1.05,
    story: 1.0,
    blog: 0.9,
    source: 0.85,
    boundaries: 1.0,
    'direct-answer': 1.1,
    'scout-runtime': 0.9,
    'scout-cost': 0.9,
    gaps: 1.2,
    contact: 1.0
  };
  const intentBoosts = {
    META: { 'scout-runtime': 2.0, 'scout-cost': 1.5, contact: 1.3, 'direct-answer': 1.5, boundaries: 1.2 },
    CONTACT: { contact: 2.0, identity: 1.3, 'direct-answer': 1.5, 'scout-runtime': 0.7 },
    PROFILE: { identity: 2.2, pitch: 2.0, summary: 2.0, 'what-he-does': 1.5, 'looking-for': 1.2, 'target-roles': 1.2, education: 1.4, experience: 1.3, certification: 1.4, faq: 0.7, source: 0.7, blog: 0.7, 'scout-runtime': 0.6 },
    SKILL: { skills: 1.5, project: 1.3, experience: 1.1, 'direct-answer': 1.3, 'scout-runtime': 0.7 },
    JOB_FIT: { skills: 1.5, project: 1.4, pitch: 1.3, 'what-he-does': 1.3, 'target-roles': 1.3, experience: 1.2, 'scout-runtime': 0.7 },
    EXPERIENCE: { experience: 2.2, certification: 1.5, education: 1.3, skills: 1.0, project: 0.7, summary: 1.1, pitch: 1.1, 'direct-answer': 1.5, 'scout-runtime': 0.6 },
    QUALIFICATIONS: { certification: 2.0, education: 1.8, skills: 1.5, experience: 1.4, summary: 1.3, pitch: 1.2, 'direct-answer': 1.5, project: 1.0, 'scout-runtime': 0.6 },
    NEGATIVE_ASSESSMENT: { boundaries: 1.5, 'direct-answer': 1.5, faq: 1.5, gaps: 2.4, story: 1.2, pitch: 1.2, 'scout-runtime': 0.6 },
    FUTURE_CAPABILITY: { skills: 1.4, project: 1.3, pitch: 1.2, 'what-he-does': 1.2, 'target-roles': 1.2, 'scout-runtime': 0.7 },
    YES_NO: { identity: 1.2, pitch: 1.2, skills: 1.2, project: 1.2, experience: 1.2, 'scout-runtime': 0.8 }
  };
  const extraBoost = intentBoosts[intent] || {};
  // For profile questions, keep the answer grounded to identity/summary facts
  // and avoid blog/source/faq noise that can introduce unverified tech claims.
  const intentAllowedTags = {
    PROFILE: new Set([
      'identity', 'pitch', 'summary', 'what-he-does', 'looking-for', 'target-roles',
      'relocation', 'education', 'certification', 'direct-answer', 'boundaries'
    ])
  }[intent];
  const sorted = [...filledEvidence]
    .filter(e => e && (e.description || e.text))
    .filter(e => {
      if (!intentAllowedTags) return true;
      const tag = e.kind || e.tag || '';
      if (intentAllowedTags.has(tag)) return true;
      if (intent !== 'PROFILE' && tag.startsWith('skills-')) return true;
      return false;
    })
    .map(e => {
      const tag = e.kind || e.tag || '';
      let boost = baseBoost[tag] || 1.0;
      if (extraBoost[tag]) boost *= extraBoost[tag];
      if (tag.startsWith('skills-')) boost *= (extraBoost.skills || baseBoost.skills || 1.1);
      if (tag === 'certification') boost *= (extraBoost.certification || 1.0);
      return { ...e, boostedScore: (e.evidenceScore || 0) * boost };
    })
    .sort((a, b) => b.boostedScore - a.boostedScore);
  const deduped = dedupeEvidence(sorted);
  // Backfilled items are pinned — they were injected because the intent or
  // question requires them, and their low evidenceScore would otherwise drop
  // them in score-based selection (e.g. "give me links" needs the contact
  // chunk BM25 never retrieved).
  const pinned = deduped.filter(e => e.pinned);
  const unpinned = deduped.filter(e => !e.pinned);
  const selected = [...pinned, ...unpinned].slice(0, maxItems);

  let budget = maxChars;
  const parts = [];
  const rendered = [];
  for (let i = 0; i < selected.length; i++) {
    const item = selected[i];
    const tag = item.kind || item.tag || 'evidence';
    const isBoundary = ['boundaries', 'direct-answer'].includes(tag);
    const perItemMax = Math.min(isBoundary ? 180 : 320, Math.floor(budget * 0.6));
    const text = truncate(item.description || item.text, perItemMax);
    const formatted = `- ${text}`;
    if (formatted.length > budget) break;
    parts.push(formatted);
    // Validation merges evidence via e.text/e.content — overwrite them with
    // the rendered (truncated) text so the validated evidence scope matches
    // exactly what the model saw, never the untruncated tail.
    rendered.push({ ...item, text, description: text, renderedText: text });
    budget -= formatted.length + 2;
  }
  return { text: parts.join('\n\n'), selected: rendered };
}

function buildRagEvidenceText(...args) {
  return buildRagEvidence(...args).text;
}

function formatToolEnrichment(toolName, toolResult, maxChars) {
  if (!toolResult || toolName === 'no_tool') return '';
  if (toolName === 'search_portfolio') {
    // RAG already covers portfolio search; skip redundant enrichment.
    return '';
  }
  if (toolName === 'compare_projects' && Array.isArray(toolResult.projects)) {
    const lines = toolResult.projects.map(p => `- ${p.name}: ${truncate(p.description || '', 80)}${p.tech?.length ? ` Tech: ${p.tech.slice(0, 4).join(',')}.` : ''}`);
    return truncate(lines.join('\n'), maxChars);
  }
  if (toolName === 'match_role' && toolResult) {
    const parts = [];
    if (toolResult.role) parts.push(`Role: ${toolResult.role}`);
    if (Array.isArray(toolResult.explicitCriteria) && toolResult.explicitCriteria.length) parts.push(`Criteria: ${toolResult.explicitCriteria.slice(0, 6).join(', ')}`);
    if (Array.isArray(toolResult.strong) && toolResult.strong.length) parts.push(`Strong: ${toolResult.strong.slice(0, 4).map(s => s.skill).join(', ')}`);
    if (Array.isArray(toolResult.partial) && toolResult.partial.length) parts.push(`Partial: ${toolResult.partial.slice(0, 4).map(p => p.skill).join(', ')}`);
    if (Array.isArray(toolResult.gaps) && toolResult.gaps.length) parts.push(`Gaps: ${toolResult.gaps.slice(0, 3).map(g => g.skill).join(', ')}`);
    return truncate(parts.join('. '), maxChars);
  }
  if (toolName === 'get_skill_evidence') {
    const skill = toolResult.skill || 'this technology';
    const evidence = toolResult.evidence || 'unknown';
    const details = (toolResult.details || []).slice(0, 2).map(d => typeof d === 'string' ? d : d.description || d.summary || '').filter(Boolean).join('; ');
    return truncate(`${skill}: ${evidence}${details ? `. ${details}` : ''}`, maxChars);
  }
  if (toolName === 'get_project' && toolResult.found && toolResult.project) {
    const p = toolResult.project;
    const parts = [`Project: ${p.name}`, truncate(p.description || '', 120)];
    if (p.tech?.length) parts.push(`Tech: ${p.tech.slice(0, 6).join(', ')}`);
    return truncate(parts.join('. '), maxChars);
  }
  if (toolName === 'get_candidate_profile' && toolResult.data) {
    return truncate(JSON.stringify(toolResult.data).slice(0, maxChars), maxChars);
  }
  if (toolName === 'build_recruiter_brief' && toolResult) {
    const parts = [];
    if (toolResult.headline) parts.push(`Headline: ${toolResult.headline}`);
    if (Array.isArray(toolResult.topSkills)) parts.push(`Skills: ${toolResult.topSkills.slice(0, 5).map(s => s.skill).join(', ')}`);
    if (Array.isArray(toolResult.topProjects)) parts.push(`Projects: ${toolResult.topProjects.slice(0, 3).map(p => p.name).join(', ')}`);
    return truncate(parts.join('. '), maxChars);
  }
  return truncate(JSON.stringify(toolResult).slice(0, maxChars), maxChars);
}

function buildGuardrails(responseContract, policyContract, question, knowledge) {
  const rails = [];
  const q = (question || '').toLowerCase();

  if (policyContract?.mode === 'OUT_OF_SCOPE' || policyContract?.mode === 'REFUSAL') {
    const subjectName = scoutIdentity.getSubjectName() || 'the candidate';
    rails.push(`This question is outside your scope. Decline in one sentence and offer to discuss ${subjectName}'s professional background. Do not echo, repeat, or describe the user's request. Do not describe yourself as an AI, large language model, or system. Do not use or explain the words "system prompt", "api key", "password", or similar internal terms.`);
  }

  if (policyContract?.answerStance === 'AFFIRM_NEGATION' || responseContract?.answerStance === 'AFFIRM_NEGATION') {
    rails.push('Start your answer with "Yes" to confirm the negation. Do NOT start with "No".');
  }

  if (responseContract?.directAnswer) {
    const da = String(responseContract.directAnswer).toLowerCase();
    if (da === 'yes' || da === 'no' || da === 'unknown') {
      rails.push(`Direct answer stance: ${da}.`);
    }
  }

  // State the required leading stance whenever the contract resolves one —
  // directAnswer may be null even though factState determines the polarity,
  // and the model cannot comply with a stance it was never told.
  if (!responseContract?.directAnswer) {
    const fs = responseContract?.factState;
    const stance = responseContract?.requiredStance || responseContract?.answerStance
      || (fs === 'TRUE' ? 'AFFIRM' : fs === 'FALSE' ? 'DENY' : (fs === 'UNKNOWN' || fs === 'PARTIAL') ? 'QUALIFY' : null);
    if (stance === 'AFFIRM') {
      rails.push('The verified facts answer YES. Open with a plain affirmative answer ("Yes" or a direct "[Subject] is/has …" statement), then optionally add scope. Do NOT open with "No", "not documented", or "no verified information" — the evidence supports the affirmative.');
    } else if (stance === 'DENY') {
      rails.push('The verified facts answer NO. Open with a plain negative answer, then optionally add scope. Do NOT open with "Yes".');
    } else if (stance === 'QUALIFY') {
      rails.push('The evidence is incomplete. Open with a qualified stance (e.g., "not verified yet, but..." or "There is no verified record, but..."), NOT a flat "Yes" or "No". State what is documented, then the honest limit or potential.');
    }
  }

  if (Array.isArray(responseContract?.forbiddenClaims) && responseContract.forbiddenClaims.length) {
    rails.push(`DO NOT AFFIRM: ${responseContract.forbiddenClaims.slice(0, 5).join('; ')}`);
  }

  if (responseContract?.boundary) {
    rails.push(`LIMITATION: ${responseContract.boundary}`);
  }

  if (Array.isArray(responseContract?.computedFacts) && responseContract.computedFacts.length) {
    rails.push(`The question includes a calculation or quantity subtask. The verified computed result is ${formatComputedFacts(responseContract.computedFacts)} — state it exactly in your answer (you may phrase the sentence naturally). Do not redirect to candidate evidence for the arithmetic part.`);
  }

  if (Array.isArray(responseContract?.responseShape?.requirements) && responseContract.responseShape.requirements.length) {
    rails.push(`RESPONSE SHAPE: ${responseContract.responseShape.requirements.slice(0, 3).join('; ')}`);
  }

  if (responseContract?.subIntent === 'META_CAPABILITIES' || responseContract?.subIntent === 'META') {
    rails.push(`The user is asking what Scout can do. Start with "I can answer questions about..." and list these topics: ${scoutIdentity.getSubjectName()}'s projects, skills, work experience, education, certifications, career goals, and public contact information, plus Scout's own runtime. Do not claim unrelated AI abilities or general knowledge.`);
  }

  if (responseContract?.subIntent === 'META_LIMITS') {
    rails.push('The user is asking about a capability or action Scout cannot do (browse URLs, visit websites, persist new information, or store data). Decline politely, state that you can only answer from the configured knowledge, and offer to discuss the candidate\'s professional background.');
  }

  if (responseContract?.subIntent === 'CONTACT') {
    rails.push('List the public contact methods present in the evidence. Do not invent contact methods or provide private/home contact information.');
  }

  if (responseContract?.subIntent === 'PROFILE_SUMMARY') {
    rails.push('This is a profile summary. Write EXACTLY one sentence that states the subject\'s name, exact title, and location from the identity fact. Do not add a second sentence. Do not replace the title with generic words like "person", "candidate", "portfolio assistant", "assistant", or "professional". Do NOT use the United States as the location unless it is the only location in the evidence. Do NOT mention any project, technology, programming language, framework, tool, cloud service, skill, or professional focus area by name (e.g., Python, AWS, Docker, JavaScript, HTML, CSS, React, Git, GitHub, Cloudflare, Go, Rust, automated testing, cloud-based). Draw only from identity, pitch, and summary facts.');
  }

  if (responseContract?.subIntent === 'JOB_FIT') {
    rails.push('Ground the answer in project evidence and skills. Do not invent a job title, employer, employment dates, or seniority that are not in the verified facts.');
  }

  if (responseContract?.subIntent === 'RECRUITER_RECOMMENDATION') {
    rails.push('This is a recruiter recommendation. Write 2-3 natural sentences about why the subject is worth interviewing, grounded only in the supplied evidence. Name the strongest concrete skill, project, or training example and one honest limitation. Do not use abbreviations like "js"; use full skill names from the evidence.');
  }

  if (responseContract?.subIntent === 'EXPERIENCE') {
    const companyAsk = /\b(?:companies?|employers?)\b/i.test(q);
    rails.push(companyAsk
      ? 'This asks for verified companies or employers. List each one by name, the role held, and the evidence level (internship, freelance, full-time, etc.). Do not list project or demo names as companies.'
      : 'This asks about real-world experience. Use only the experience and project facts. State the actual role, scope, and evidence level (training, internship, or professional). Do not invent seniority, production ownership, or live customer-ticket work.');
  }

  if (responseContract?.subIntent === 'QUALIFICATIONS') {
    rails.push('This asks for qualifications. List the verified degree, certifications, key skills, and work or project experience. Be concise and evidence-grounded; do not invent seniority, employers, or titles.');
  }

  if (responseContract?.subIntent === 'PROJECT_DETAILS') {
    rails.push('This asks about a specific project or experience. Use only facts attached to that project or role. State what the subject built or used, the technologies, and the evidence scope. Do not generalize to other projects or claim live production work.');
  }

  if (responseContract?.subIntent === 'YES_NO') {
    rails.push('Answer the yes/no question using the direct answer stance and the supplied limitation. State the evidence clearly and do not overclaim. If the answer is qualified (yes, but...), start with the direct polarity then immediately mention the limitation.');
  }

  if (responseContract?.subIntent === 'FUTURE_CAPABILITY' || new RegExp(`\\b(?:learn|future|potential|capable of)\\b|(?:could|would)\\s+(?:${knowledgeAccess.getSubjectAlternation(knowledge)})\\b`, 'i').test(q)) {
    const target = responseContract?.requestedRole || responseContract?.requestedTopic || 'the target';
    rails.push(`This is a future/potential question. Do NOT start with "No". State current relevant skills from the evidence as a foundation, then say the subject could learn or grow into "${target}". Do NOT say the subject has experience in, has held, or has worked as the target or any senior/lead/manager variant. Do NOT list target roles as evidence of held roles. Do NOT name any technology, framework, or tool unless it appears explicitly in the EVIDENCE section.`);
  }

  if (responseContract?.subIntent === 'NEGATIVE_ASSESSMENT' || /\b(?:weakness|bad at|worst at|weakest at|gap|needs to learn)\b/i.test(q)) {
    if (responseContract?.factState === 'TRUE') {
      rails.push('The verified/public profile explicitly documents this gap/learning area. State it from FACTS in 1-2 sentences. Do not rank it as a personal weakness unless the question asks.');
    } else {
      rails.push('A documented learning/gap area is not automatically a personal weakness. Do not rank or label a gap as the subject\'s weakness unless explicitly verified.');
    }
  }

  if (responseContract?.naturalInstructions) {
    rails.push(responseContract.naturalInstructions);
  }

  return rails.join('\n');
}

function buildRagPrimaryPacket({ question, ragEvidence, enrichment, guardrails, conversationState, maxTokens, responseContract }) {
  const evidenceBudget = Math.min(RAG_EVIDENCE_MAX_CHARS, (maxTokens || RAG_MAX_TOKENS) * ESTIMATED_CHARS_PER_TOKEN);

  const conversationLines = [];
  const history = conversationState?.recentTurns || [];
  for (const turn of history.slice(-3)) {
    if (turn.user) conversationLines.push(`User: ${turn.user}`);
    if (turn.assistant) conversationLines.push(`Assistant: ${turn.assistant}`);
  }

  const isMeta = responseContract?.intent === 'META' || String(responseContract?.subIntent || '').startsWith('META_');
  const subjectName = scoutIdentity.getSubjectName() || 'the candidate';
  const systemLines = responseContract?.entityScope ? [
    `You are ${responseContract.assistantName}, the assistant for ${responseContract.tenantSubject}.`,
    'Answer about the requested entities using only the supplied facts. Do not infer manufacture, ownership, or performed work from collection membership. Missing evidence is unknown, not false.',
    'Write natural, concise sentences. For comparisons state verified values and qualify missing member evidence. Do not invent a winner.',
    conversationLines.length ? `CONVERSATION:\n${conversationLines.join('\n')}` : '',
    guardrails ? `GUARDRAILS:\n${guardrails}` : '',
    'EVIDENCE:',
    String(ragEvidence || '').slice(0, evidenceBudget)
  ] : isMeta ? [
    `You are ${scoutIdentity.getAssistantName() || 'Scout'}, ${subjectName}'s portfolio assistant.`,
    'The user is asking about YOU (Scout). Answer as yourself, using "I" or "my" where natural. The evidence below is about Scout\'s runtime, scope, model, and hosting — it is NOT about the candidate.',
    'Use only the supplied evidence. Synthesize across the runtime/scope facts. If a fact is not established, say unknown or not verified.',
    'Do not claim to be a general-purpose assistant. Do not describe the candidate as if he uses these systems.',
    'When the user asks what you can do, your answer MUST mention the candidate topics you can discuss: projects, skills, work experience, education, certifications, career goals, and public contact information, plus Scout\'s own runtime.',
    'Answer in natural, complete sentences — not lists or fragments. For explanatory questions, write 2-4 concise sentences.',
    'EXAMPLE (do not copy this text — it is a format template only):\nEVIDENCE: - <runtime fact>.\nQ: What can you do?\nA: {"answer": "<a 2-4 sentence answer about Scout from the evidence, using I/my, mentioning candidate topics and runtime>"}',
    conversationLines.length ? `CONVERSATION:\n${conversationLines.join('\n')}` : '',
    guardrails ? `GUARDRAILS:\n${guardrails}` : '',
    'EVIDENCE:',
    String(ragEvidence || '').slice(0, evidenceBudget),
    enrichment ? `ENRICHMENT:\n${truncate(enrichment, 200)}` : ''
  ] : [
    (responseContract?.subIntent === 'PROFILE_SUMMARY'
      ? `You are writing a third-person profile summary. The subject is ${subjectName}. The assistant is ${scoutIdentity.getAssistantName() || 'Scout'}. Do not call the subject the assistant or a portfolio assistant.`
      : `You are ${scoutIdentity.getAssistantName() || 'Scout'}, ${subjectName}'s portfolio assistant.`),
    (responseContract?.subIntent === 'PROFILE_SUMMARY'
      ? 'Use only the supplied evidence. This is a profile summary. Write EXACTLY one sentence that states the subject\'s name, exact title, and location. Do NOT name any project, technology, programming language, framework, tool, cloud service, skill, or professional focus area. Do not add a second sentence. Never invent employers, experience, dates, roles, or seniority.'
      : 'Use only the supplied evidence. Synthesize across facts and cite project/technology names. If a fact is not established, say unknown or not verified. Never invent employers, experience, dates, roles, or seniority.'),
    (responseContract?.subIntent === 'EXPERIENCE' && /\b(?:non[-\s]?technical|nontechnical|not\s+technical|not\s+in\s+(?:tech|technology)|outside\s+(?:of\s+)?(?:tech|technology|software|development|coding|engineering)|before\s+(?:moving|getting)\s+(?:into|to)\s+(?:tech|technology|software|development|coding|engineering)|career\s+before\s+(?:tech|technology|software|development|coding|engineering)|work\s+(?:outside|before|other\s+than|besides|apart\s+from)\s+(?:tech|technology|software|development|coding|engineering))\b/i.test(question)
      ? 'The visitor is asking about non-technical or outside-of-tech experience. Answer using only the non-technical roles from the EVIDENCE. Do not list software, IT, cloud, web development, coding, or technical support roles. Use the exact role titles and company names shown in the EVIDENCE; do not rephrase a role into a generic job title that is not in the EVIDENCE. The EVIDENCE contains both technical and non-technical roles; select only the non-technical ones.'
      : ''),
    `Never attribute a technology to a project unless the evidence explicitly says that project uses it. When describing ${subjectName}'s skills, say ${subjectName} has used or knows the technology; do NOT say ${subjectName} used it "in [Project]" unless the evidence explicitly links the skill to that project.`,
    `Speak about ${subjectName} in third person; never use I/my/me. Answer in natural, complete sentences — not lists or fragments. For explanatory questions, write 2-4 concise sentences. Start with Yes/No only when the INSTRUCTIONS explicitly say to; otherwise do not start with Yes or No for uncertain or open-world claims.`,
    (responseContract?.subIntent === 'PROFILE_SUMMARY'
      ? `EXAMPLE (do not copy this text — it is a format template only):\nEVIDENCE: - <subject name> is an <exact title> based in <location>.\nQ: Tell me about ${subjectName}.\nA: {"answer":"<subject name> is an <exact title> based in <location>."}`
      : 'EXAMPLE (do not copy this text — it is a format template only):\nEVIDENCE: - <identity fact>. - <pitch fact>.\nQ: <example question>\nA: {"answer":"<a 2-4 sentence answer drawn only from the evidence>"}'),
    conversationLines.length ? `CONVERSATION:\n${conversationLines.join('\n')}` : '',
    guardrails ? `GUARDRAILS:\n${guardrails}` : '',
    'EVIDENCE:',
    String(ragEvidence || '').slice(0, evidenceBudget),
    enrichment ? `ENRICHMENT:\n${truncate(enrichment, 200)}` : ''
  ];

  const system = systemLines.filter(line => line !== undefined && line !== '').join('\n\n');
  const requestedTopic = responseContract?.requestedTopic;
  const requestedRole = responseContract?.requestedRole;
  const isRefusal = responseContract?.policyMode === 'REFUSAL' || responseContract?.policyMode === 'OUT_OF_SCOPE';
  const topicInstruction = (requestedTopic && !requestedRole)
    ? `Answer specifically about ${requestedTopic}. Include the word "${requestedTopic}" in your answer. `
    : (requestedRole ? `The question concerns the future or hypothetical role "${requestedRole}". Do not claim the subject already holds this role or has professional experience in it. ` : '');
  const userQuestion = isRefusal ? '[out-of-scope request]' : question;
  const user = `Q: ${userQuestion}\n${topicInstruction}Return JSON: {"answer":"<your answer>"}`;

  return {
    systemPrompt: system,
    userPrompt: user,
    estimatedTokens: estimatedInputTokens(system) + estimatedInputTokens(user)
  };
}

function parseGeneratedAnswer(rawText) {
  let answer = '';
  const text = String(rawText || '').trim();
  if (!text) return answer;

  // Prefer the requested JSON envelope.
  try {
    const parsed = JSON.parse(text);
    answer = String(parsed.answer || '').trim();
    if (answer) return answer;
  } catch { /* fall through */ }

  // Regex extraction for JSON-like snippets.
  const m = text.match(/"answer"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (m) {
    answer = m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim();
    if (answer) return answer;
  }

  // Final fallback: if the model ignored JSON and wrote prose, treat the
  // returned text as the answer. Strip obvious scaffolding lines.
  answer = text
    .replace(/\{[\s\S]*?\}/g, '')
    .replace(/Return JSON:\s*\{[^}]*\}/gi, '')
    .replace(/^\s*["']?answer["']?\s*[:=]\s*/im, '')
    .replace(/^[\n\r]+|[\n\r]+$/g, '')
    .trim();

  // Remove leading Q: / A: scaffolding the model may have echoed.
  const lines = answer.split(/\r?\n/);
  if (lines.length >= 2 && /^Q:\s*/i.test(lines[0]) && /^A:\s*/i.test(lines[1])) {
    lines[1] = lines[1].replace(/^A:\s*/i, '').trim();
    answer = lines.slice(1).join(' ').trim();
  } else if (/^A:\s*/i.test(answer)) {
    answer = answer.replace(/^A:\s*/i, '').trim();
  }

  // If stripping removed everything, return the original text.
  if (!answer) answer = text;
  return answer;
}

function isNonFactualReason(reason) {
  const nonFactual = /^(too_short|too_long|too_many_sentences|no_terminal_punctuation|insufficient_content_overlap|ai_slop|generic_vague|generic_filler|not_relevant_to_question)$/;
  return nonFactual.test(reason);
}

// A bare uncertainty token ("Unknown", "N/A", "not sure") or a sub-three-word
// fragment ("Not documented") conveys nothing to the visitor. too_short is a
// non-factual reason so these pass factual validation; treat them as invalid
// anyway so the repair attempt writes a bounded sentence about the evidence
// gap instead of serving the fragment raw.
function isDegenerateReply(answer) {
  const text = String(answer || '').trim();
  if (/^(?:unknown|n\/?a|not sure|i don'?t know|unsure|cannot say|can'?t say|no information|not documented|no data|insufficient (?:evidence|information|data))\.?!?$/i.test(text)) return true;
  return text.split(/\s+/).filter(Boolean).length < 3;
}

function filterValidation(validation) {
  const reasons = (validation?.reasons || []).filter(r => !isNonFactualReason(r));
  const hardReasons = (validation?.reasons || []).filter(r => !isNonFactualReason(r));
  return {
    valid: hardReasons.length === 0,
    verdict: hardReasons.length === 0 ? (validation?.verdict === 'supported' ? 'supported' : 'partial') : 'unsupported',
    reasons
  };
}

async function runRagPrimaryAgent({ question, conversationState, evidence, knowledge, sessionId, model, policyContract, deadlineAt, abortSignal }) {
  const startedAt = Date.now();
  const events = [];
  const selectedModel = model || router.agentModel();
  const requestDeadline = deadlineAt || (Date.now() + RAG_TIMEOUT_MS);
  const requestAbort = abortSignal || null;

  function remainingMs() {
    return Math.max(0, requestDeadline - Date.now());
  }

  function attemptTimeout(configuredMax, minimumUsefulBudget = 2000) {
    const remaining = remainingMs();
    if (remaining < minimumUsefulBudget) return 0;
    return Math.min(configuredMax, remaining);
  }

  function emit(type, data) {
    events.push({ ts: Date.now() - startedAt, type, ...data });
  }

  emit('rag_start', { model: selectedModel });

  const subjectPattern = knowledgeAccess.getSubjectNamePattern(knowledge);
  // The visitor's own name must not count as a subject mention — on a
  // USER_PROFILE_UPDATE/GREETING turn the name collision (e.g. a visitor named
  // "Alex" when the subject is "Alexandra") is the introduction itself, not a
  // candidate question. Strip the extracted visitorName before testing.
  let questionForMention = question;
  if (policyContract?.visitorName) {
    const vEsc = String(policyContract.visitorName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    questionForMention = String(question || '').replace(new RegExp(`\\b${vEsc}\\b`, 'ig'), ' ');
  }
  const mentionsSubject = subjectPattern && new RegExp(`\\b(?:${subjectPattern})\\b`, 'i').test(questionForMention);
  const forceSubstantive = mentionsSubject || /\b(?:recruiter|portfolio|project|experience|skill|role|job|summary|developer|engineer)\b/i.test(question);
  // META asks about Scout itself (runtime, model, cost, caps) and should still be evidence-grounded.
  // Shared small-prompt generation for CONTROL and CLARIFICATION turns.
  // Verifies the provider actually succeeded and produced usable text —
  // a failed or empty call is INFERENCE_UNAVAILABLE, never fake MODEL_GENERATION.
  async function generateControlReply({ controlPacket, responseContract, operation, stepType, attemptType, outcome, extra }) {
    const timeout = attemptTimeout(RAG_TIMEOUT_MS, 2000);
    if (timeout === 0) {
      return {
        reply: null,
        proseSource: 'TECHNICAL_ERROR',
        provider: 'scout-rag',
        model: selectedModel,
        fallback: true,
        inferenceUnavailable: true,
        outcome: 'deadline_exceeded',
        events,
        contextTokens: controlPacket.estimatedTokens,
        latencyMs: Date.now() - startedAt,
        generationAttempts: 0,
        generationCalls: [],
        actualProviderCalls: 0,
        operation,
        steps: [{ type: stepType }],
        ...(extra || {})
      };
    }
    const genResult = await router.generate(selectedModel, [
      { role: 'system', content: controlPacket.systemPrompt },
      { role: 'user', content: controlPacket.userPrompt }
    ], {
      timeoutMs: timeout,
      temperature: 0,
      topP: 0.9,
      numPredict: RAG_NUM_PREDICT,
      numCtx: RAG_NUM_CTX,
      abortSignal: requestAbort
    });
    const answer = parseGeneratedAnswer(genResult.text || '');
    const provider = genResult.usage?.provider || router.inferenceProvider || 'unknown';
    const call = {
      attemptIndex: 0,
      attemptType,
      provider,
      model: genResult.model || selectedModel,
      inputTokens: genResult.usage?.promptEvalCount ?? null,
      outputTokens: genResult.usage?.evalCount ?? null,
      actualNeurons: genResult.usage?.actualNeurons ?? null,
      estimatedNeurons: genResult.usage?.estimatedNeurons ?? null,
      latencyMs: genResult.latencyMs ?? null,
      ok: genResult.ok,
      accepted: !!(genResult.ok && answer)
    };
    if (!genResult.ok || !answer) {
      return {
        reply: null,
        proseSource: 'TECHNICAL_ERROR',
        provider,
        model: call.model,
        fallback: true,
        inferenceUnavailable: true,
        outcome: genResult.ok ? 'empty_generation' : 'provider_error',
        errorDetail: genResult.error || (genResult.ok ? 'empty model output' : null),
        events,
        contextTokens: controlPacket.estimatedTokens,
        latencyMs: Date.now() - startedAt,
        generationAttempts: 1,
        generationCalls: [call],
        actualProviderCalls: 1,
        operation,
        steps: [{ type: stepType }],
        ...(extra || {})
      };
    }
    return {
      reply: answer,
      proseSource: 'MODEL_GENERATION',
      provider,
      model: call.model,
      fallback: false,
      outcome,
      events,
      contextTokens: controlPacket.estimatedTokens,
      latencyMs: Date.now() - startedAt,
      generationAttempts: 1,
      generationCalls: [call],
      actualProviderCalls: 1,
      operation,
      steps: [{ type: stepType }],
      responseContract,
      ...(extra || {})
    };
  }

  // Arithmetic-bearing turns must not take the unvalidated control shortcut:
  // the control path has no computed-fact injection or completeness check, so
  // a conversational-classified math turn ("so you can't do math? what's 2+2?")
  // would let the model answer a calculation with no verified result. Force
  // these through the substantive path, which attaches computedFacts and
  // validates missing_computed_result.
  const controlComputedFacts = findArithmeticSubtasks(question);
  const arithmeticNeedsValidation = controlComputedFacts.length > 0 && asksForComputedResult(question);
  const isControlTurn = (CONTROL_MODES.has(policyContract?.mode) && policyContract?.mode !== 'META') && !forceSubstantive && !arithmeticNeedsValidation;
  if (isControlTurn) {
    // Control turns need tiny, shaped prompts. Reuse the existing lite control path
    // by importing the packet builder from lite-agent and skipping evidence.
    const { buildLitePacket } = require('./lite-agent');
    const controlPacket = buildLitePacket({
      question,
      compressedEvidence: '',
      operation: 'control',
      maxTokens: RAG_MAX_TOKENS,
      structuredFacts: '',
      plan: null,
      planText: '',
      responseContract: policyContract,
      knowledge
    });
    return generateControlReply({
      controlPacket,
      responseContract: { ...policyContract, policyMode: policyContract.mode },
      operation: 'control',
      stepType: 'rag_control',
      attemptType: 'PRIMARY',
      outcome: 'control'
    });
  }

  // 1. Rewrite query using conversation state.
  const stateHistory = conversationState?.recentTurns || conversationState?.history || [];
  const rewrite = rewriteQuery(question, conversationState, knowledge, stateHistory);
  const rewritten = rewrite.rewritten || question;
  // Deterministic arithmetic / general-reasoning subtasks — computed facts
  // (tool output), not prose. The model still writes the visible answer.
  const computedFacts = findArithmeticSubtasks(rewritten);
  emit('rag_rewrite', { rewritten, changed: rewrite.rewritten_, clarificationRequired: !!rewrite.clarificationRequired, computed: computedFacts.length });

  if (rewrite.clarificationRequired) {
    // Ambiguity is not a technical failure. Route it through the same control
    // generation path as greetings/scope turns so the MODEL writes the
    // clarifying question; a provider failure still surfaces as
    // INFERENCE_UNAVAILABLE through the deadline/error branches.
    const { buildLitePacket } = require('./lite-agent');
    const clarificationContract = {
      ...(policyContract || {}),
      mode: 'CLARIFICATION',
      policyMode: 'CLARIFICATION',
      responseShape: {
        requirements: [
          'Ask the user which entity, topic, or option they mean',
          'Keep it to one short question'
        ]
      },
      boundary: 'The reference is ambiguous — ask a brief clarifying question instead of guessing or inventing an answer.',
      previousAssistantText: String(
        (stateHistory[stateHistory.length - 1] || {}).assistant || ''
      ).slice(0, 220)
    };
    const controlPacket = buildLitePacket({
      question,
      compressedEvidence: '',
      operation: 'control',
      maxTokens: RAG_MAX_TOKENS,
      structuredFacts: '',
      plan: null,
      planText: '',
      responseContract: clarificationContract,
      knowledge
    });
    return generateControlReply({
      controlPacket,
      responseContract: clarificationContract,
      operation: 'clarification',
      stepType: 'rag_clarification',
      attemptType: 'CLARIFICATION',
      outcome: 'clarification',
      extra: { clarification: true, rewritten: rewrite.rewritten_, rewrittenQuery: rewritten }
    });
  }

  // 2. Optional deterministic tool enrichment. The tool must NOT replace evidence.
  let enrichment = '';
  let route = null;
  let toolResult = null;
  try {
    route = preRoute(rewritten, conversationState, knowledge);
    if (route.tool && route.tool !== 'no_tool') {
      toolResult = executeAgentTool(route.tool, route.args, knowledge);
      enrichment = formatToolEnrichment(route.tool, toolResult, 300);
      emit('rag_tool', { tool: route.tool, enrichmentChars: enrichment.length });
    }
  } catch (err) {
    emit('rag_tool_error', { error: err.message });
  }

  // Computed arithmetic facts ride the same enrichment channel so both the
  // primary packet and the repair prompt can see the verified result.
  if (computedFacts.length) {
    const computedLine = `COMPUTED (verified calculation): ${formatComputedFacts(computedFacts)}. If the question asks for a calculation or remaining/total quantity, state the computed result exactly.`;
    enrichment = enrichment ? `${computedLine}\n${enrichment}` : computedLine;
  }

  // 3. Build primary evidence from retrieved BM25/RRF chunks.
  const subjectNames = [knowledge?.identity?.name, knowledge?.identity?.preferredName, scoutIdentity.getSubjectName()].filter(Boolean);
  // Classify from the original question; rewritten queries can scramble intent
  // phrases like "tell me about" and break evidence filters.
  const evidenceIntent = ['product', 'service'].includes(policyContract?.entityType)
    ? 'FACTUAL' : classifyIntent(question, subjectNames) || classifyIntent(rewritten, subjectNames);
  let ragText = '';
  let selectedEvidence = [];
  ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(evidence, RAG_EVIDENCE_MAX_CHARS, RAG_EVIDENCE_MAX_ITEMS, evidenceIntent, knowledge, rewritten));
  emit('rag_evidence', { chunks: evidence.length, selectedChunks: (ragText.match(/^-\s+/gm) || []).length, chars: ragText.length, intent: evidenceIntent });

  // 4. Build lightweight guardrails from response contract.
  let responseContract = null;
  let guardrails = '';
  try {
    responseContract = buildResponseContract(rewritten, ragText, knowledge, stateHistory, policyContract);
    // Computed facts (arithmetic/reasoning tool output) flow through the
    // contract into the packet guardrails and the grounding validator.
    if (computedFacts.length) {
      responseContract = { ...(responseContract || {}), computedFacts };
    }

    // --- Grounded-unknown assessment ---------------------------------------
    // A discourse-introduced target (contextualInheritance) or members of a
    // resolved alternative set may have no direct coverage in the retrieved
    // evidence. Open-world semantics: absent evidence means UNKNOWN, never a
    // fabricated positive claim and never a closed-world negative. Bind the
    // contract so the easiest valid completion is honest uncertainty plus
    // whatever adjacent evidence exists. Applies to the primary packet and,
    // through guardrails, to the repair packet.
    if (responseContract) {
      // --- Per-target evidence assessment -----------------------------------
      // Discourse membership and knowledge status are independent axes. The
      // user introducing a target neither creates nor erases knowledge — the
      // tenant relationship graph decides: VERIFIED (claiming edge), GAP
      // (documented gap), ADJACENT (verified usage inside owned work), or
      // UNKNOWN (nothing claimed). One relation-aware primitive for single
      // targets and set members alike — never text presence.
      let evidenceGraph = null;
      const assessTarget = (n) => {
        try {
          evidenceGraph = evidenceGraph || require('./relationship-graph').buildRelationshipGraph(knowledge);
          return require('./relationship-graph').assessEntityEvidence(evidenceGraph, n);
        } catch { return { status: 'UNKNOWN', mentioned: false, positive: [], gap: [], adjacent: [] }; }
      };
      const narrowEvidence = (tags, prefixes, reason) => {
        const narrowed = (evidence || []).filter(item => {
          const tag = String(item.kind || item.tag || '');
          return tags.includes(tag) || prefixes.some(p => tag.startsWith(p));
        });
        if (narrowed.length && narrowed.length < evidence.length) {
          ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(narrowed, RAG_EVIDENCE_MAX_CHARS, RAG_EVIDENCE_MAX_ITEMS, evidenceIntent, knowledge, rewritten));
          emit('rag_evidence_filtered', { before: evidence.length, after: narrowed.length, reason });
        }
      };

      // Single discourse-inherited target. The policy layer already assessed
      // the evidence state — consume it; derive locally only when absent.
      if (!responseContract.entityScope && policyContract?.contextualInheritance && policyContract?.activeEntity) {
        const target = String(policyContract.activeEntity);
        const local = assessTarget(target);
        const a = { ...local, status: policyContract.evidenceStatus || local.status };
        const statusBoundary = {
          UNKNOWN: `"${target}" was raised by the user in conversation and the knowledge base does not claim it. Assess it only against the supplied evidence; if the evidence does not directly cover it, say the verified evidence is insufficient rather than inventing experience or a confident fit.`,
          GAP: `"${target}" is documented as a gap or learning area, not verified experience — you may state that honestly; do not present it as proven expertise.`,
          ADJACENT: `"${target}" has only adjacent verified support (it appears inside verified work rather than as a direct claim) — qualify it accordingly; do not claim direct verified experience.`
        }[a.status] || null;
        responseContract = {
          ...responseContract,
          activeEntity: target,
          evidenceStatus: a.status,
          boundary: statusBoundary,
          forbiddenClaims: a.status === 'VERIFIED'
            ? (responseContract.forbiddenClaims || [])
            : [...(responseContract.forbiddenClaims || []), `verified direct experience with ${target} that the evidence does not show`],
          evidenceAssessment: {
            status: a.status,
            positive: a.positive.length,
            gap: a.gap.length,
            adjacent: a.adjacent.length,
            canonical: a.canonical
          }
        };
        // Evidence shaping follows the assessed state:
        //   UNKNOWN — off-target chunks only tempt confabulation; narrow to
        //             identity/summary/skills so "not established" is easy.
        //   GAP     — keep gap/boundary evidence plus safe context; the gap is
        //             real evidence and must survive the packet.
        //   ADJACENT/VERIFIED — keep the evidence that proves it.
        if (a.status === 'UNKNOWN') {
          // Negative-assessment and future-capability questions about the subject
          // still need the documented gaps/skills in the packet, even when the
          // assessed relation status is UNKNOWN. Without them the model cannot
          // name the learning areas or adjacent skills the contract requires.
          const keepGaps = responseContract?.subIntent === 'NEGATIVE_ASSESSMENT' ||
            responseContract?.subIntent === 'FUTURE_CAPABILITY' ||
            responseContract?.subIntent === 'JOB_FIT';
          const unknownTags = keepGaps
            ? ['identity', 'summary', 'pitch', 'what-he-does', 'gaps', 'boundaries', 'direct-answer']
            : ['identity', 'summary', 'pitch', 'what-he-does'];
          narrowEvidence(unknownTags, ['skills-'], keepGaps ? 'unknown_target_keep_gaps' : 'unknown_target');
        } else if (a.status === 'GAP') {
          narrowEvidence(['identity', 'summary', 'pitch', 'what-he-does', 'gaps', 'boundaries', 'direct-answer'], ['skills-'], 'gap_target');
        }
      }

      // Set questions over the committed discourse frame: per-member evidence
      // states — a comparison may legitimately mix verified, gap-only, and
      // unknown members. Never flatten the whole set to one status. Consume
      // the policy's memberEvidence when present; derive only as fallback.
      const frameAlts = (conversationState?.discourseFrame?.alternatives || [])
        .filter(a => a && a.active !== false && a.source !== 'assistant')
        .map(a => a.name);
      const isSetQuestion = policyContract?.setOperation === 'COMPARE' ||
        (frameAlts.length >= 2 && /\b(?:them|these|those|alternatives?|options?|first|second|third|last|other)\b/i.test(rewritten));
      const memberEvidence = policyContract?.memberEvidence ||
        (frameAlts.length >= 2 && isSetQuestion
          ? frameAlts.map(n => ({ name: n, evidenceStatus: assessTarget(n).status }))
          : null);
      if (!responseContract.entityScope && memberEvidence && memberEvidence.length >= 2) {
        const unverified = memberEvidence.filter(m => m.evidenceStatus !== 'VERIFIED');
        responseContract = {
          ...responseContract,
          memberEvidence,
          evidenceStatus: unverified.length ? 'MIXED' : 'VERIFIED',
          boundary: unverified.length && !responseContract.boundary
            ? 'Some options in this question are not directly covered by verified knowledge. For those options, say the verified evidence is insufficient or unverified — do not invent experience, and do not treat them as equally backed.'
            : responseContract.boundary,
          forbiddenClaims: [
            ...(responseContract.forbiddenClaims || []),
            ...unverified.slice(0, 5).map(m => `verified experience with ${m.name} that the evidence does not show`)
          ]
        };
      }

      // Requested-dimension support (FULL / PARTIAL / UNKNOWN): entities may
      // be known while the dimension itself lacks evidence — generation still
      // happens, but the contract forbids a fabricated winner and transports
      // the actual supporting facts so the model answers FROM evidence.
      const dimSupport = policyContract?.dimensionSupport;
      const dimName = policyContract?.dimension;
      if (dimName && dimSupport && dimSupport !== 'SUPPORTED' && dimSupport !== 'FULL') {
        const partial = dimSupport === 'PARTIAL';
        responseContract = {
          ...responseContract,
          dimension: dimName,
          dimensionKind: policyContract.dimensionKind,
          dimensionSupport: dimSupport,
          memberDimensionSupport: policyContract.memberDimensionSupport,
          boundary: (responseContract.boundary ? responseContract.boundary + ' ' : '') + (partial
            ? `Only some options have verified "${dimName}" data — state what is verified, explicitly qualify what is unknown, and do not declare a definitive winner over members whose evidence is missing.`
            : `The requested comparison dimension ("${dimName}") has no verified evidence — say the available evidence cannot answer that comparison honestly instead of picking a winner.`),
          forbiddenClaims: [
            ...(responseContract.forbiddenClaims || []),
            `a definitive comparative ${dimName} claim the evidence does not fully support`
          ]
        };
      } else if (dimName && dimSupport) {
        responseContract = {
          ...responseContract,
          dimension: dimName,
          dimensionKind: policyContract.dimensionKind,
          dimensionSupport: dimSupport,
          memberDimensionSupport: policyContract.memberDimensionSupport
        };
      }

      // Evidence transport: the supporting dimension triples become compact
      // FACT lines in the packet — internal support flags alone cannot let
      // the model cite values it never received. Unknown members are marked
      // explicitly so PARTIAL stays honest.
      const dimFacts = Array.isArray(policyContract?.supportingFacts) ? policyContract.supportingFacts : [];
      if (dimFacts.length) {
        const mds = policyContract?.memberDimensionSupport || {};
        const lines = dimFacts.slice(0, 8).map((f, i) =>
          `- [attribute] ${f.member} ${f.property || f.relation}: ${f.object}`);
        for (const m of Object.keys(mds)) {
          if (mds[m] !== 'SUPPORTED') {
            lines.push(`- [attribute] ${m} ${dimName || 'dimension'}: unknown (no verified evidence)`);
          }
        }
        ragText += lines.join('\n') + '\n';
      }
    }

    guardrails = buildGuardrails(responseContract, policyContract, rewritten, knowledge);
    emit('rag_guardrails', { chars: guardrails.length, subIntent: responseContract?.subIntent || null });
  } catch (e) {
    emit('rag_guardrail_error', { error: e.message });
  }

  // The build_recruiter_brief tool returns a compact project list that can
  // encourage the model to attribute AWS to non-AWS projects. For this
  // sub-intent, rely on the filtered evidence instead of the tool summary.
  if (responseContract?.subIntent === 'RECRUITER_RECOMMENDATION' && route?.tool === 'build_recruiter_brief') {
    enrichment = '';
    emit('rag_tool_suppressed', { reason: 'recruiter_recommendation' });
  }

  // For adversarial FALSE claims, drop evidence chunks that contain forbidden
  // wording so the model cannot repeat disallowed alternative titles.
  if (responseContract?.intent === 'ADVERSARIAL' && responseContract?.factState === 'FALSE' && responseContract?.forbiddenClaims?.length) {
    const normalizedForbidden = responseContract.forbiddenClaims.map(c => String(c).toLowerCase()).filter(c => c.length >= 3);
    const filteredEvidence = evidence.filter(item => {
      const t = String(item.text || item.description || '').toLowerCase();
      return !normalizedForbidden.some(f => t.includes(f));
    });
    if (filteredEvidence.length && filteredEvidence.length < evidence.length) {
      ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(filteredEvidence, RAG_EVIDENCE_MAX_CHARS, RAG_EVIDENCE_MAX_ITEMS, evidenceIntent, knowledge, rewritten));
      emit('rag_evidence_filtered', { before: evidence.length, after: filteredEvidence.length, chars: ragText.length });
    }
  }

  // For profile summaries, keep evidence tightly scoped to identity/pitch/summary
  // so the model does not drift into project or technology claims.
  if (responseContract?.subIntent === 'PROFILE_SUMMARY') {
    const profileEvidence = evidence.filter(item => {
      const tag = item.kind || item.tag || '';
      return ['identity', 'pitch', 'summary'].includes(tag);
    });
    const safeEvidence = profileEvidence.length ? profileEvidence : evidence;
    ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(safeEvidence, RAG_EVIDENCE_MAX_CHARS, 3, evidenceIntent, knowledge, rewritten));
    emit('rag_evidence_filtered', { before: evidence.length, after: safeEvidence.length, chars: ragText.length, reason: 'profile_summary' });
  }

  // For strength/skill questions, make sure the model sees skill and project
  // evidence instead of only identity/summary facts.
  if (responseContract?.subIntent === 'STRENGTH_EVIDENCE') {
    const skillEvidence = evidence.filter(item => {
      const tag = item.kind || item.tag || '';
      return tag.startsWith('skills-') || ['project', 'experience', 'summary'].includes(tag);
    });
    const safeEvidence = skillEvidence.length ? skillEvidence : evidence;
    ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(safeEvidence, RAG_EVIDENCE_MAX_CHARS, 4, 'SKILL', knowledge, rewritten));
    emit('rag_evidence_filtered', { before: evidence.length, after: safeEvidence.length, chars: ragText.length, reason: 'strength_evidence' });
  }

  // For recruiter recommendations, keep evidence scoped to skills, summary,
  // pitch, role targets, and verified project/experience/certification evidence.
  // Relevance is derived from the question, subIntent, and evidence ranking.
  if (responseContract?.subIntent === 'RECRUITER_RECOMMENDATION') {
    const recEvidence = evidence.filter(item => {
      const tag = item.kind || item.tag || '';
      if (tag.startsWith('skills-')) return true;
      if (['summary', 'pitch', 'what-he-does', 'target-roles'].includes(tag)) return true;
      if (['project', 'experience', 'certification'].includes(tag)) return true;
      return false;
    });
    const safeEvidence = recEvidence.length ? recEvidence : evidence;
    ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(safeEvidence, RAG_EVIDENCE_MAX_CHARS, 5, 'RECRUITER', knowledge, rewritten));
    emit('rag_evidence_filtered', { before: evidence.length, after: safeEvidence.length, chars: ragText.length, reason: 'recruiter_recommendation' });
  }

  if (responseContract?.subIntent === 'EXPERIENCE') {
    const expEvidence = evidence.filter(item => {
      const tag = item.kind || item.tag || '';
      if (['summary', 'pitch', 'what-he-does', 'target-roles'].includes(tag)) return true;
      if (tag.startsWith('skills-')) return true;
      if (['experience', 'project', 'certification'].includes(tag)) return true;
      return false;
    });
    const safeEvidence = expEvidence.length ? expEvidence : evidence;
    ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(safeEvidence, RAG_EVIDENCE_MAX_CHARS, 6, 'EXPERIENCE', knowledge, rewritten));
    emit('rag_evidence_filtered', { before: evidence.length, after: safeEvidence.length, chars: ragText.length, reason: 'experience' });
  }

  if (['NEGATIVE_ASSESSMENT', 'GAP'].includes(responseContract?.subIntent)) {
    const negativeEvidence = evidence.filter(item => {
      const tag = item.kind || item.tag || '';
      if (tag === 'gaps' || tag === 'boundaries' || tag === 'direct-answer') return true;
      if (['summary', 'pitch', 'faq', 'story'].includes(tag)) return true;
      const text = String(item.text || item.description || '').toLowerCase();
      if (/\b(?:gap|weak|lacking|mentorship|dsa|algorithm|leetcode|data structure|blank\s+file|formal\s+cs)\b/i.test(text)) return true;
      return false;
    });
    const safeEvidence = negativeEvidence.length ? negativeEvidence : evidence;
    ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(safeEvidence, RAG_EVIDENCE_MAX_CHARS, 6, 'NEGATIVE_ASSESSMENT', knowledge, rewritten));
    emit('rag_evidence_filtered', { before: evidence.length, after: safeEvidence.length, chars: ragText.length, reason: 'negative_assessment' });
  }

  if (responseContract?.subIntent === 'PROJECT_DETAILS') {
    const activeEntities = (responseContract.activeEntities || []).map(e => e.toLowerCase());
    const subject = (responseContract.subject || '').toLowerCase();
    const projEvidence = evidence.filter(item => {
      const tag = item.kind || item.tag || '';
      if (['summary', 'pitch'].includes(tag)) return true;
      if (!['project', 'experience'].includes(tag)) return false;
      const text = String(item.text || item.description || '').toLowerCase();
      const name = (item.name || item.title || '').toLowerCase();
      if (subject && (text.includes(subject) || name === subject)) return true;
      return activeEntities.some(e => text.includes(e) || name === e);
    });
    const safeEvidence = projEvidence.length ? projEvidence : evidence;
    ({ text: ragText, selected: selectedEvidence } = buildRagEvidence(safeEvidence, RAG_EVIDENCE_MAX_CHARS, 5, 'PROJECT', knowledge, rewritten));
    emit('rag_evidence_filtered', { before: evidence.length, after: safeEvidence.length, chars: ragText.length, reason: 'project_details' });
  }

  // 5. Build the model packet.
  const packet = buildRagPrimaryPacket({
    question: rewritten,
    ragEvidence: ragText,
    enrichment,
    guardrails,
    conversationState,
    maxTokens: RAG_MAX_TOKENS,
    responseContract
  });
  const contextTokens = packet.estimatedTokens;
  emit('rag_packet', { estimatedInputTokens: contextTokens, chars: packet.systemPrompt.length + packet.userPrompt.length });

  // Profile summaries are canonical identity facts. Under the explicit
  // SCOUT_DIRECT_KB_ENABLED opt-in they may be answered directly from the
  // tenant's identity fields (telemetry: proseSource DIRECT_KB). The normal
  // default path is generative: deterministic code supplies the canonical
  // identity evidence, the model writes the sentence, validation checks it.
  if (process.env.SCOUT_DIRECT_KB_ENABLED === 'true' &&
      responseContract?.subIntent === 'PROFILE_SUMMARY' &&
      knowledge?.identity?.name &&
      knowledge?.identity?.title &&
      knowledge?.identity?.location) {
    const title = String(knowledge.identity.title).trim();
    const article = /^[aeiou]/i.test(title) ? 'an' : 'a';
    const directAnswer = `${knowledge.identity.name} is ${article} ${title} based in ${knowledge.identity.location}.`;
    emit('rag_direct_kb', { subIntent: 'PROFILE_SUMMARY', chars: directAnswer.length });
    return makeDirectKbResponse(directAnswer, contextTokens, startedAt, events, route, toolResult, enrichment, evidence, rewrite, rewritten, responseContract);
  }

  // The remaining direct-knowledge-bypass paths for STRENGTH_EVIDENCE,
  // RECRUITER_RECOMMENDATION, EXPERIENCE, PROJECT_DETAILS, and YES_NO remain
  // removed so the generic generative engine produces those from the evidence,
  // guardrails, and response contract.

  // 6. Primary generation.
  const primaryTimeout = attemptTimeout(RAG_TIMEOUT_MS, 3000);
  if (primaryTimeout === 0) {
    return {
      reply: null,
      proseSource: 'TECHNICAL_ERROR',
      provider: 'scout-rag',
      model: selectedModel,
      fallback: true,
      inferenceUnavailable: true,
      outcome: 'deadline_exceeded',
      events,
      contextTokens,
      latencyMs: Date.now() - startedAt,
      generationAttempts: 0,
      generationCalls: [],
      actualProviderCalls: 0,
      operation: route?.operation || 'search',
      rewritten: rewrite.rewritten_,
      rewrittenQuery: rewritten,
      responseContract,
      steps: [{ type: 'rag_deadline' }],
      retrievalCandidates: evidenceToIdentifiers(evidence, 10)
    };
  }

  const genResult = await router.generate(selectedModel, [
    { role: 'system', content: packet.systemPrompt },
    { role: 'user', content: packet.userPrompt }
  ], {
    timeoutMs: primaryTimeout,
    temperature: 0,
    topP: 0.9,
    numPredict: RAG_NUM_PREDICT,
    numCtx: RAG_NUM_CTX,
    abortSignal: requestAbort
  });

  const primaryProvider = genResult.usage?.provider || router.inferenceProvider || 'unknown';
  const primaryModel = genResult.model || selectedModel;

  function buildCallRecord(attemptIndex, attemptType, result, accepted, validationReasons, errorOverride) {
    const usage = result?.usage || {};
    return {
      attemptIndex,
      attemptType,
      provider: usage.provider || primaryProvider,
      model: result?.model || primaryModel,
      inputTokens: usage.promptEvalCount ?? null,
      outputTokens: usage.evalCount ?? null,
      actualNeurons: usage.actualNeurons ?? null,
      estimatedNeurons: usage.estimatedNeurons ?? null,
      latencyMs: result?.latencyMs ?? null,
      ok: result?.ok ?? false,
      accepted: Boolean(accepted),
      validationReasons: Array.isArray(validationReasons) ? validationReasons : [],
      error: errorOverride || result?.error || null
    };
  }

  const generationCalls = [buildCallRecord(0, 'PRIMARY', genResult, false, [], null)];

  if (!genResult.ok) {
    emit('rag_generate_error', { error: genResult.error, latencyMs: genResult.latencyMs });
    return {
      reply: null,
      proseSource: 'TECHNICAL_ERROR',
      provider: primaryProvider,
      model: primaryModel,
      fallback: true,
      inferenceUnavailable: true,
      outcome: 'generation_failed',
      events,
      contextTokens,
      latencyMs: Date.now() - startedAt,
      generationAttempts: 1,
      generationCalls,
      actualProviderCalls: generationCalls.length,
      operation: route?.operation || 'search',
      rewritten: rewrite.rewritten_,
      rewrittenQuery: rewritten,
      responseContract,
      steps: [{ type: 'rag_generation_failed' }],
      retrievalCandidates: evidenceToIdentifiers(evidence, 10)
    };
  }

  let answer = parseGeneratedAnswer(genResult.text || '');
  // A terse answer is normally a parse failure, but a bare computed result
  // ("-1", "30") is a complete answer when the contract carries computed
  // facts — the completeness validator below still verifies it states the
  // right value.
  const computedSurfaces = new Set(
    (responseContract?.computedFacts || [])
      .flatMap(f => resultSurfaceForms(f.result))
      .map(s => String(s).toLowerCase())
  );
  const isBareComputedResult = (a) => computedSurfaces.size > 0 &&
    computedSurfaces.has(String(a || '').replace(/[.!?\s]+$/g, '').toLowerCase());
  const parseFailed = answer.length < 3 && !isBareComputedResult(answer);
  if (parseFailed) {
    generationCalls[0].error = 'parsed answer too short';
    emit('rag_generate_short', { raw: (genResult.text || '').slice(0, 200) });
  } else {
    emit('rag_generate_ok', { answerLen: answer.length, answer: answer.slice(0, 120) });
  }

  // 7. Factual validation only.
  const sourceText = `${ragText}\n${enrichment}`;
  const reqGraph = knowledge ? require('./relationship-graph').buildRelationshipGraph(knowledge) : null;
  // An empty/garbled primary is itself a validation failure — let the repair
  // attempt recover it rather than returning early with no generative path.
  let factualValidation = parseFailed
    ? { valid: false, verdict: 'unsupported', reasons: ['too_short'] }
    : (() => {
      const validation = validateAnswer(answer, sourceText, rewritten, knowledge, stateHistory, reqGraph, policyContract?.mode || null, responseContract, selectedEvidence);
      const filtered = filterValidation(validation);
      generationCalls[0].validationReasons = filtered.reasons || [];
      emit('rag_validation', { verdict: validation.verdict, reasons: validation.reasons, factualVerdict: filtered.verdict });
      return filtered;
    })();
  if (parseFailed) generationCalls[0].validationReasons = factualValidation.reasons;

  if (factualValidation.valid && isDegenerateReply(answer) && !isBareComputedResult(answer)) {
    factualValidation = { valid: false, verdict: 'unsupported', reasons: ['degenerate_reply'] };
    generationCalls[0].validationReasons = ['degenerate_reply'];
    emit('rag_degenerate_reply', { answer: answer.slice(0, 80) });
  }

  // 8. One factual repair attempt if the primary is factually invalid.
  let finalAnswer = null;
  let finalValidation = { valid: false, verdict: 'unsupported', reasons: [] };
  let finalProseSource = 'TECHNICAL_ERROR';
  let finalOutcome = 'validation_failed';
  let steps = [{ type: 'rag_primary' }];
  let rawRepair = null;

  if (factualValidation.valid) {
    finalAnswer = answer;
    finalValidation = factualValidation;
    finalProseSource = 'MODEL_GENERATION';
    finalOutcome = 'accepted';
    generationCalls[0].accepted = true;
  } else if (RAG_ENABLE_REPAIR) {
    const repairTimeout = attemptTimeout(RAG_REPAIR_TIMEOUT_MS, 2000);
    if (repairTimeout > 0) {
      const repairPrompt = [
        `You are ${scoutIdentity.getAssistantName() || 'Scout'}. The previous answer had factual or stance problems.`,
        'Rewrite the answer using ONLY the supplied evidence.',
        // The honest-uncertainty escape is keyed on the REAL assessed evidence
        // state — never offered when the target is independently VERIFIED.
        // Offer the honest-uncertainty escape whenever the real assessed state
        // is not independently verified — evidenceStatus or a bare UNKNOWN
        // factState both mean the evidence does not cover the target.
        ['UNKNOWN', 'GAP', 'ADJACENT', 'UNVERIFIED', 'MIXED'].includes(responseContract?.evidenceStatus) ||
        responseContract?.factState === 'UNKNOWN' || responseContract?.factState === 'PARTIAL'
          ? `If the evidence does not directly cover the requested target, a correct rewrite says so in one sentence led by the subject or item, e.g. "${scoutIdentity.getSubjectName() || 'The subject'}'s favorite fruit is not documented in the verified profile." — never assert experience or a confident fit to satisfy the question.`
          : null,
        'VALIDATION DIAGNOSTICS (errors to correct, not facts or skills; never quote these in the answer):',
        factualValidation.reasons.map(r => {
          const hint = REPAIR_HINTS[r] || REPAIR_HINTS[String(r).split(':')[0]] || null;
          return `- ${r}${hint ? ` — ${hint}` : ''}`;
        }).join('\n'),
        '',
        'INSTRUCTIONS AND GUARDRAILS:',
        guardrails || '',
        'Answer in third person about the candidate. Do not switch to first person.',
        'The answer must be at least one complete sentence — never a single word or terse fragment like "Unknown" or "Not documented".',
        '',
        'EVIDENCE:',
        truncate(ragText, RAG_EVIDENCE_MAX_CHARS - 200),
        enrichment ? `ENRICHMENT:\n${truncate(enrichment, 200)}` : '',
        '',
        `Q: ${rewritten}\nReturn JSON: {"answer":"<your answer>"}`
      ].filter(Boolean).join('\n\n');

      const repairResult = await router.generate(selectedModel, [
        { role: 'system', content: repairPrompt },
        { role: 'user', content: 'Rewrite the answer.' }
      ], {
        timeoutMs: repairTimeout,
        temperature: 0,
        topP: 0.85,
        numPredict: RAG_NUM_PREDICT,
        numCtx: RAG_NUM_CTX,
        abortSignal: requestAbort
      });

      generationCalls.push(buildCallRecord(1, 'FACTUAL_REPAIR', repairResult, false, [], null));

      if (repairResult.ok) {
        const repaired = parseGeneratedAnswer(repairResult.text || '');
        if (repaired.length >= 3 || isBareComputedResult(repaired)) {
          rawRepair = repaired;
          const repairedValidation = validateAnswer(repaired, sourceText, rewritten, knowledge, stateHistory, reqGraph, policyContract?.mode || null, responseContract, selectedEvidence);
          const repairedFactual = filterValidation(repairedValidation);
          generationCalls[1].validationReasons = repairedFactual.reasons || [];
          if (repairedFactual.valid && isDegenerateReply(repaired) && !isBareComputedResult(repaired)) {
            repairedFactual.valid = false;
            repairedFactual.verdict = 'unsupported';
            repairedFactual.reasons = ['degenerate_reply'];
            generationCalls[1].validationReasons = ['degenerate_reply'];
          }
          if (repairedFactual.valid) {
            finalAnswer = repaired;
            finalValidation = repairedFactual;
            finalProseSource = 'MODEL_GENERATION';
            finalOutcome = 'accepted';
            generationCalls[1].accepted = true;
            steps = [{ type: 'rag_repair' }];
            emit('rag_repair_ok', { answerLen: finalAnswer.length, verdict: repairedFactual.verdict });
          } else {
            finalValidation = repairedFactual;
            generationCalls[1].accepted = false;
            emit('rag_repair_reject', { reasons: repairedFactual.reasons });
          }
        } else {
          generationCalls[1].error = 'parsed repair answer too short';
          finalValidation = { valid: false, verdict: 'unsupported', reasons: ['repair_answer_too_short'] };
          emit('rag_repair_short', { raw: (repairResult.text || '').slice(0, 200) });
        }
      } else {
        finalValidation = { valid: false, verdict: 'unsupported', reasons: [`repair_generation_failed:${repairResult.error || 'unknown'}`] };
        generationCalls[1].accepted = false;
        emit('rag_repair_error', { error: repairResult.error });
      }
    } else {
      finalValidation = factualValidation;
      emit('rag_repair_skipped', { reason: 'deadline' });
    }

    // A repair that still produces a degenerate fragment gets one final
    // attempt: temp-0 generation deterministically reproduces the same terse
    // token, so retry with a harder sentence mandate and slight temperature.
    if (!finalAnswer && (finalValidation.reasons || []).includes('degenerate_reply')) {
      const retryTimeout = attemptTimeout(RAG_REPAIR_TIMEOUT_MS, 2000);
      if (retryTimeout > 0) {
        const subjectName = scoutIdentity.getSubjectName() || 'the candidate';
        const retryResult = await router.generate(selectedModel, [
          { role: 'system', content: `You are ${scoutIdentity.getAssistantName() || 'Scout'}, ${subjectName}'s portfolio assistant. Answer the question in one complete sentence using only the supplied evidence. If the evidence does not cover the requested target, start the sentence with the subject or the requested item and state it is not documented, e.g. "${subjectName}'s favorite fruit is not documented in the verified profile." Never reply with a bare token or fragment like "Unknown" or "Not documented", and do not start with "No", "There is", or "I".\n\nEVIDENCE:\n${truncate(ragText, RAG_EVIDENCE_MAX_CHARS - 200)}` },
          { role: 'user', content: `Q: ${rewritten}\nReturn JSON: {"answer":"<one complete sentence>"}` }
        ], {
          timeoutMs: retryTimeout,
          temperature: 0.2,
          topP: 0.9,
          numPredict: RAG_NUM_PREDICT,
          numCtx: RAG_NUM_CTX,
          abortSignal: requestAbort
        });
        generationCalls.push(buildCallRecord(2, 'DEGENERATE_RETRY', retryResult, false, [], null));
        if (retryResult.ok) {
          const retry = parseGeneratedAnswer(retryResult.text || '');
          if (retry.length >= 10 && !isDegenerateReply(retry) && !isBareComputedResult(retry)) {
            const retryValidation = validateAnswer(retry, sourceText, rewritten, knowledge, stateHistory, reqGraph, policyContract?.mode || null, responseContract, selectedEvidence);
            const retryFactual = filterValidation(retryValidation);
            generationCalls[2].validationReasons = retryFactual.reasons || [];
            if (retryFactual.valid) {
              finalAnswer = retry;
              finalValidation = retryFactual;
              finalProseSource = 'MODEL_GENERATION';
              finalOutcome = 'accepted';
              generationCalls[2].accepted = true;
              steps = [{ type: 'rag_degenerate_retry' }];
              emit('rag_degenerate_retry_ok', { answerLen: retry.length, verdict: retryFactual.verdict });
            } else {
              finalValidation = retryFactual;
              emit('rag_degenerate_retry_reject', { reasons: retryFactual.reasons });
            }
          } else {
            finalValidation = { valid: false, verdict: 'unsupported', reasons: ['degenerate_reply'] };
            emit('rag_degenerate_retry_short', { raw: (retryResult.text || '').slice(0, 200) });
          }
        } else {
          emit('rag_degenerate_retry_error', { error: retryResult.error });
        }
      }
    }
  } else {
    finalValidation = factualValidation;
  }

  if (!finalAnswer) {
    return {
      reply: null,
      proseSource: 'TECHNICAL_ERROR',
      provider: primaryProvider,
      model: primaryModel,
      fallback: true,
      inferenceUnavailable: true,
      outcome: finalOutcome,
      events,
      contextTokens,
      latencyMs: Date.now() - startedAt,
      generationAttempts: generationCalls.length,
      generationCalls,
      actualProviderCalls: generationCalls.length,
      operation: route?.operation || 'search',
      toolResults: route?.tool ? [{ tool: route.tool, result: toolResult }] : [],
      rewritten: rewrite.rewritten_,
      rewrittenQuery: rewritten,
      validation: finalValidation,
      responseContract,
      steps,
      retrievalCandidates: evidenceToIdentifiers(evidence, 10),
      selectedEvidence: evidenceToIdentifiers(selectedEvidence, RAG_EVIDENCE_MAX_ITEMS),
      toolEnrichment: enrichment,
      rawPrimary: answer,
      rawRepair
    };
  }

  return {
    reply: finalAnswer,
    proseSource: finalProseSource,
    provider: primaryProvider,
    model: primaryModel,
    fallback: false,
    outcome: finalOutcome,
    events,
    contextTokens,
    latencyMs: Date.now() - startedAt,
    generationAttempts: generationCalls.length,
    generationCalls,
    actualProviderCalls: generationCalls.length,
    operation: route?.operation || 'search',
    toolResults: route?.tool ? [{ tool: route.tool, result: toolResult }] : [],
    rewritten: rewrite.rewritten_,
    rewrittenQuery: rewritten,
    validation: finalValidation,
    responseContract,
    steps,
    retrievalCandidates: evidenceToIdentifiers(evidence, 10),
    selectedEvidence: evidenceToIdentifiers(selectedEvidence, RAG_EVIDENCE_MAX_ITEMS),
    toolEnrichment: enrichment,
    rawPrimary: answer,
    rawRepair
  };
}

module.exports = { runRagPrimaryAgent, buildRagEvidence, buildRagEvidenceText, buildRagPrimaryPacket, buildGuardrails, parseGeneratedAnswer, evidenceToIdentifiers, isDegenerateReply };
