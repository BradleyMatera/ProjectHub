const projects = [
  {
    name: "AWS Serverless Metadata Extraction Workflow",
    desc: "AWS internship capstone that extracts metadata with Lambda, DynamoDB, S3, and an accessible frontend on AWS Amplify.",
    url: null,
    platform: "AWS",
    repo: "https://github.com/BradleyMatera",
    tech: ["AWS Lambda", "Amazon DynamoDB", "Amazon S3", "AWS Amplify"],
    apiEndpoint: null
  },
  {
    name: "AWS Infrastructure Cost-Analysis Model",
    desc: "Transparent cost model using measurable cloud inputs such as request counts, GB-month, compute time, read/write units, and transfer out.",
    url: null,
    platform: "AWS",
    repo: "https://github.com/BradleyMatera",
    tech: ["AWS usage metrics", "Data analysis", "Modeling"],
    apiEndpoint: null
  },
  {
    name: "CIRIS Ethical AI",
    desc: "Freelance contributor work on a real open-source project: local setup, onboarding docs, small code updates, JWT guidance, debugging, and GitHub issue tracking.",
    url: null,
    platform: "GitHub",
    repo: "https://github.com/BradleyMatera",
    tech: ["JavaScript", "Docker Compose", "GitHub", "JWT"],
    apiEndpoint: null
  },
  {
    name: "ProjectHub (Scout)",
    desc: "Embeddable recruiter assistant named Scout. One script tag adds a chat widget to any site. It combines Cloudflare Workers AI inference, BM25 retrieval, conversational memory, deterministic evidence tools, strict safety checks, local learning, and a live analytics dashboard. Frontend is vanilla JS on GitHub Pages; backend runs on a free GCP e2-micro VM.",
    url: "https://bradleymatera.github.io/ProjectHub/",
    platform: "GitHub Pages",
    repo: "https://github.com/BradleyMatera/ProjectHub",
    tech: ["JavaScript", "Node.js", "GitHub Pages", "GCP e2-micro", "Caddy", "Vite", "Carbon Design System"],
    apiEndpoint: null
  },
  {
    name: "Interactive Pokedex",
    desc: "Static Gen 1 Pokedex UI with all 151 entries, client-side search/filtering, data display, and theme controls.",
    url: "https://bradleymatera.github.io/Interactive-Pokedex/",
    platform: "GitHub Pages",
    repo: "https://github.com/BradleyMatera/Interactive-Pokedex",
    tech: ["JavaScript", "HTML", "CSS"],
    apiEndpoint: null
  },
  {
    name: "CheeseMath",
    desc: "Calculator and testing demo with arithmetic, string operations, regex analysis, input handling, and Jest validation.",
    url: "https://bradleymatera.github.io/CheeseMath-Jest-Tests/",
    platform: "GitHub Pages",
    repo: "https://github.com/BradleyMatera/CheeseMath-Jest-Tests",
    tech: ["JavaScript", "Jest"],
    apiEndpoint: null
  },
  {
    name: "Secrets & Environment Variables Demo",
    desc: "Educational frontend demo showing why secrets should not be hardcoded and how environment-variable concepts apply to application configuration.",
    url: "https://bradleymatera.github.io/EthicsFrontEndDemo/",
    platform: "GitHub Pages",
    repo: "https://github.com/BradleyMatera/EthicsFrontEndDemo",
    tech: ["JavaScript", "HTML", "CSS"],
    apiEndpoint: null
  },
  {
    name: "Animal Sounds",
    desc: "Interactive animal soundboard UI with audio playback and responsive frontend styling.",
    url: "https://bradleymatera.github.io/AnimalSounds/",
    platform: "GitHub Pages",
    repo: "https://github.com/BradleyMatera/AnimalSounds",
    tech: ["JavaScript", "HTML", "CSS"],
    apiEndpoint: null
  },
  {
    name: "Triangle Shader Lab",
    desc: "WebGPU learning demo with hello-triangle and textured-cube examples in a browser-based layout.",
    url: "https://bradleymatera.github.io/TriangleDemo/",
    platform: "GitHub Pages",
    repo: "https://github.com/BradleyMatera/TriangleDemo",
    tech: ["WebGPU", "JavaScript", "HTML"],
    apiEndpoint: null
  },
  {
    name: "Fallen Knight: Requiem of Honor",
    desc: "KAJAM game jam project built with classmates, ranked #9 in Artstyle.",
    url: "https://itch.io/jam/kajam/rate/3114394",
    platform: "itch.io",
    repo: "https://github.com/BradleyMatera",
    tech: [],
    apiEndpoint: null
  }
];

const codePens = [
  { name: "JavaScript Garbage Collection Tutorial", url: "https://codepen.io/student-account-bradley-matera/pen/ZYzoWpL", platform: "CodePen" },
  { name: "React Calculator", url: "https://codepen.io/student-account-bradley-matera/pen/ogvGZjJ", platform: "CodePen" },
  { name: "Sound Machine", url: "https://codepen.io/student-account-bradley-matera/details/dPbVvoa", platform: "CodePen" },
  { name: "Markdown Previewer", url: "https://codepen.io/student-account-bradley-matera/pen/ZYzXeEJ", platform: "CodePen" },
  { name: "Random Quote Machine", url: "https://codepen.io/student-account-bradley-matera/pen/azoLpeG", platform: "CodePen" },
  { name: "Random Quote Generator", url: "https://codepen.io/student-account-bradley-matera/pen/PwYJWMY", platform: "CodePen" },
  { name: "Data Visualization", url: "https://codepen.io/student-account-bradley-matera/details/dyEYbPO", platform: "CodePen" }
];

// Dropdown suggestions
const suggestions = [
  "Summarize Bradley as a junior software engineer",
  "What’s Bradley’s GitHub?",
  "What’s Bradley’s LinkedIn?",
  "What roles is Bradley targeting?",
  "What is Bradley’s strongest technical background?",
  "Does Bradley have AWS experience?",
  "Tell me about the AWS serverless workflow",
  "Tell me about CIRIS Ethical AI",
  "Tell me about ProjectHub",
  "Tell me about the Interactive Pokedex",
  "Tell me about CheeseMath",
  "Tell me about the Triangle Shader Lab",
  "List all projects",
  "List all CodePens",
  "How can I contact Bradley?"
];

// In-memory cache for GitHub metadata so we never block on repeated or slow API calls
const __githubCache = {};

// Function to fetch GitHub repo data (e.g., stars, last commit)
async function fetchGitHubRepoData(repoUrl) {
  if (__githubCache[repoUrl]) {
    return __githubCache[repoUrl];
  }
  const repoPath = repoUrl.replace("https://github.com/", "");
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000); // 3 second cap
    const response = await fetch(`https://api.github.com/repos/${repoPath}`, {
      signal: controller.signal,
      headers: {
        "Accept": "application/vnd.github.v3+json"
      }
    });
    clearTimeout(timeoutId);
    if (!response.ok) {
      __githubCache[repoUrl] = { stars: 0, lastCommit: "Unknown" };
      return __githubCache[repoUrl];
    }
    const data = await response.json();
    __githubCache[repoUrl] = {
      stars: data.stargazers_count || 0,
      lastCommit: data.pushed_at ? new Date(data.pushed_at).toLocaleDateString() : "Unknown"
    };
    return __githubCache[repoUrl];
  } catch (error) {
    console.error("GitHub fetch error:", error);
    __githubCache[repoUrl] = { stars: 0, lastCommit: "Unknown" };
    return __githubCache[repoUrl];
  }
}

// Function to fetch all GitHub data for projects (non-blocking background fill)
async function fetchAllGitHubData(projects) {
  const projectData = projects.map(p => ({ ...p, githubData: __githubCache[p.repo] || { stars: 0, lastCommit: "Unknown" } }));
  // Kick off background refresh without blocking
  Promise.all(projects.map(async (project) => {
    try {
      await fetchGitHubRepoData(project.repo);
    } catch (e) {
      console.error("Background GitHub refresh error:", e);
    }
  })).catch(() => {});
  return projectData;
}
function buildServerHistory(context) {
  return (Array.isArray(context) ? context : []).reduce((turns, turn) => {
    if (turn.role === 'user') {
      turns.push({ user: turn.content, assistant: '' });
    } else if ((turn.role === 'bot' || turn.role === 'assistant') && turns.length > 0) {
      turns[turns.length - 1].assistant = turn.content;
    }
    return turns;
  }, []).slice(-5);
}

const SCOUT_PUBLIC_PHONE = '(608) 313-5373';
const SCOUT_PUBLIC_PHONE_DIGITS = '6083135373';
const CLOUDFLARE_FREE_NEURONS_PER_DAY = 10000;
const CLOUDFLARE_USD_PER_1000_NEURONS = 0.011;

// Exact-model neuron pricing from the Cloudflare Workers AI pricing page.
// Only models with an exact published rate are included; the -fast model's
// rates are not published and must remain unknown.
const CLOUDFLARE_MODEL_NEURON_PRICING = {
  '@cf/meta/llama-3.2-1b-instruct': { input: 2457, output: 18252 },
  '@cf/meta/llama-3.2-3b-instruct': { input: 4625, output: 30475 },
  '@cf/meta/llama-3.1-8b-instruct-fp8-fast': { input: 4119, output: 34868 },
  '@cf/meta/llama-3.1-8b-instruct-fp8': { input: 13778, output: 26128 },
  '@cf/zai-org/glm-4.7-flash': { input: 5500, output: 36400 },
};

function escapeScoutHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>\"]/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '\"': '&quot;'
  }[c]));
}

function scrubPublicPhoneNumbers(value) {
  const phonePattern = /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}/g;
  return String(value == null ? '' : value).replace(phonePattern, match => {
    const digits = match.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    return digits === SCOUT_PUBLIC_PHONE_DIGITS ? SCOUT_PUBLIC_PHONE : '[phone withheld]';
  });
}

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatScoutNumber(value, maximumFractionDigits = 1) {
  return finiteNumber(value).toLocaleString(undefined, { maximumFractionDigits });
}

function toKnownNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function addNullableKnown(accum, value) {
  const n = toKnownNumber(value);
  if (n == null) return null;
  const a = toKnownNumber(accum);
  if (a == null) return n;
  return a + n;
}

function cloudflareNeuronPricing(model) {
  return CLOUDFLARE_MODEL_NEURON_PRICING[model] || null;
}

function estimateCloudflareNeurons(model, inputTokens, outputTokens) {
  const pricing = cloudflareNeuronPricing(model);
  if (!pricing) return null;
  return (finiteNumber(inputTokens) / 1e6) * pricing.input
    + (finiteNumber(outputTokens) / 1e6) * pricing.output;
}

function estimatedCloudflareMeteredUsd(neurons) {
  if (neurons == null) return null;
  return (finiteNumber(neurons) / 1000) * CLOUDFLARE_USD_PER_1000_NEURONS;
}

function getScoutUsageState() {
  if (!window.__PROJECTHUB_USAGE__) {
    window.__PROJECTHUB_USAGE__ = {
      questions: 0,
      providerCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      actualNeurons: null,
      estimatedNeurons: null,
      neurons: null,
      neuronsComplete: true,
      inferenceLatencyMs: 0,
      repairs: 0,
      generatedAnswers: 0,
      directKbAnswers: 0,
      technicalErrors: 0
    };
  }
  return window.__PROJECTHUB_USAGE__;
}

function summarizeGenerationCalls(data) {
  const calls = Array.isArray(data?.agent?.generationCalls) ? data.agent.generationCalls : [];
  const model = data?.model || calls[0]?.model || null;

  const totals = {
    inputTokens: 0,
    outputTokens: 0,
    actualNeurons: null,
    estimatedNeurons: null,
    neurons: null,
    latencyMs: 0,
    repairs: 0
  };

  let actualKnown = 0;
  let estimatedKnown = 0;
  let neuronKnown = 0;
  let actualSum = 0;
  let estimatedSum = 0;
  let neuronSum = 0;

  for (const call of calls) {
    totals.inputTokens += finiteNumber(call.inputTokens);
    totals.outputTokens += finiteNumber(call.outputTokens);
    totals.latencyMs += finiteNumber(call.latencyMs);
    if (String(call.attemptType || '').toUpperCase() === 'FACTUAL_REPAIR') totals.repairs += 1;

    const a = toKnownNumber(call.actualNeurons);
    const e = toKnownNumber(call.estimatedNeurons);
    const perCall = a ?? e ?? estimateCloudflareNeurons(call.model || model, call.inputTokens, call.outputTokens);

    if (perCall != null) {
      neuronSum += perCall;
      neuronKnown += 1;
    }

    if (a != null) { actualSum += a; actualKnown += 1; }
    if (e != null) { estimatedSum += e; estimatedKnown += 1; }
  }

  if (actualKnown > 0 && actualKnown === calls.length) totals.actualNeurons = actualSum;
  if (estimatedKnown > 0 && estimatedKnown === calls.length) totals.estimatedNeurons = estimatedSum;
  if (neuronKnown > 0 && neuronKnown === calls.length) totals.neurons = neuronSum;

  // If individual call values were inconclusive but the exact model has published
  // pricing, fall back to an aggregate estimate from total tokens.
  if (totals.neurons == null && calls.length > 0 && (totals.inputTokens || totals.outputTokens)) {
    totals.neurons = estimateCloudflareNeurons(model, totals.inputTokens, totals.outputTokens);
  }

  totals.calls = calls.length || finiteNumber(data?.agent?.actualProviderCalls);
  totals.provider = data?.provider || calls[0]?.provider || 'none';
  totals.model = data?.model || calls[0]?.model || 'none';
  totals.callsDetail = calls;
  return totals;
}

function recordScoutUsage(data, requestMetrics) {
  const session = getScoutUsageState();
  session.questions += 1;
  session.providerCalls += requestMetrics.calls;
  session.inputTokens += requestMetrics.inputTokens;
  session.outputTokens += requestMetrics.outputTokens;
  session.actualNeurons = addNullableKnown(session.actualNeurons, requestMetrics.actualNeurons);
  session.estimatedNeurons = addNullableKnown(session.estimatedNeurons, requestMetrics.estimatedNeurons);

  // Sticky session-neuron completeness: one unknown billable call makes the
  // complete session total unknown for the rest of the session.
  if (requestMetrics.calls > 0) {
    if (requestMetrics.neurons == null) {
      session.neuronsComplete = false;
      session.neurons = null;
    } else if (session.neuronsComplete) {
      session.neurons = addNullableKnown(session.neurons, requestMetrics.neurons);
    }
  }
  session.inferenceLatencyMs += requestMetrics.latencyMs;
  session.repairs += requestMetrics.repairs;
  session.model = data?.model || requestMetrics.model || session.model || null;

  const source = String(data?.proseSource || data?.agent?.proseSource || '').toUpperCase();
  if (source === 'MODEL_GENERATION') session.generatedAnswers += 1;
  else if (source === 'DIRECT_KB') session.directKbAnswers += 1;
  else if (source === 'TECHNICAL_ERROR') session.technicalErrors += 1;

  return session;
}

function getCostsApiUrl(chatApiUrl) {
  const url = String(chatApiUrl || '');
  if (/\/api\/chat(?:\?.*)?$/i.test(url)) return url.replace(/\/api\/chat(?:\?.*)?$/i, '/api/costs');
  if (/\.netlify\/functions\/recruiter-chat(?:\?.*)?$/i.test(url)) return url.replace(/\.netlify\/functions\/recruiter-chat(?:\?.*)?$/i, '.netlify/functions/costs');
  return null;
}

function resolveScoutChatApiUrl() {
  if (typeof window === 'undefined') return '';
  if (window.__PROJECTHUB_CHAT_API__) return window.__PROJECTHUB_CHAT_API__;
  if (window.location.pathname?.startsWith('/ProjectHub-dev/')) {
    return 'https://dev.projecthub-chat.bradleymatera.dev/api/chat';
  }
  if (/(^|\.)bradleymatera\.dev$/.test(window.location.hostname)) {
    return '/.netlify/functions/recruiter-chat';
  }
  return 'https://projecthub-chat.bradleymatera.dev/api/chat';
}

async function fetchScoutCosts(chatApiUrl) {
  const costsUrl = getCostsApiUrl(chatApiUrl);
  if (!costsUrl) return null;
  try {
    const res = await fetch(costsUrl, { method: 'GET', headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function cloudflareDayFromCosts(costs, model) {
  const day = costs?.bySourceDay?.cloudflare || null;
  if (!day) return null;
  const inputTokens = finiteNumber(day.tokensIn);
  const outputTokens = finiteNumber(day.tokensOut);
  const neurons = estimateCloudflareNeurons(model, inputTokens, outputTokens);
  return {
    calls: finiteNumber(day.calls),
    inputTokens,
    outputTokens,
    neurons,
    pct: neurons == null ? null : Math.min(100, (neurons / CLOUDFLARE_FREE_NEURONS_PER_DAY) * 100),
    remaining: neurons == null ? null : Math.max(0, CLOUDFLARE_FREE_NEURONS_PER_DAY - neurons)
  };
}

function isProjectHubGithubPage() {
  if (typeof window === 'undefined' || !window.location) return false;
  return /(?:^|\.)github\.io$/i.test(window.location.hostname)
    && /\/ProjectHub(?:-dev)?(?:\/|$)/i.test(window.location.pathname);
}

function ensureScoutRuntimeDashboardStyles() {
  if (document.getElementById('scout-runtime-dashboard-styles')) return;
  const style = document.createElement('style');
  style.id = 'scout-runtime-dashboard-styles';
  style.textContent = `
    .scout-runtime-dashboard { margin-top: 1.5rem; padding: 1.25rem; border: 1px solid #525252; background: #161616; color: #f4f4f4; }
    .scout-runtime-dashboard h2 { margin: 0 0 .4rem; font-size: 1.2rem; font-weight: 500; }
    .scout-runtime-dashboard p { margin: .35rem 0; color: #c6c6c6; font-size: .86rem; line-height: 1.5; }
    .scout-runtime-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: .65rem; margin-top: .9rem; }
    .scout-runtime-metric { border: 1px solid #393939; padding: .75rem; min-height: 86px; background: #262626; }
    .scout-runtime-metric span { display:block; color:#a8a8a8; font-size:.68rem; text-transform:uppercase; letter-spacing:.04em; }
    .scout-runtime-metric strong { display:block; margin-top:.25rem; font-size:1rem; overflow-wrap:anywhere; }
    .scout-runtime-detail { margin-top:.8rem; padding-top:.7rem; border-top:1px solid #393939; font-size:.78rem; color:#c6c6c6; }
    @media (max-width:860px){.scout-runtime-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}
    @media (max-width:540px){.scout-runtime-grid{grid-template-columns:1fr;}}
  `;
  document.head.appendChild(style);
}

function getOrCreateScoutRuntimeDashboard() {
  if (!isProjectHubGithubPage()) return null;
  let panel = document.getElementById('scout-runtime-dashboard');
  if (panel) return panel;
  const host = document.querySelector('main.card') || document.querySelector('.card') || document.body;
  if (!host) return null;
  ensureScoutRuntimeDashboardStyles();
  panel = document.createElement('section');
  panel.id = 'scout-runtime-dashboard';
  panel.className = 'scout-runtime-dashboard';
  panel.setAttribute('aria-label', 'Scout runtime and usage dashboard');
  const firstSection = host.querySelector('.card-section');
  if (firstSection) host.insertBefore(panel, firstSection);
  else host.appendChild(panel);
  return panel;
}

async function refreshScoutRuntimeDashboard() {
  if (!isProjectHubGithubPage()) return;
  const panel = getOrCreateScoutRuntimeDashboard();
  if (!panel) return;
  const chatApiUrl = resolveScoutChatApiUrl();
  const costs = await fetchScoutCosts(chatApiUrl);
  const session = typeof window !== 'undefined' && window.__PROJECTHUB_USAGE__ ? window.__PROJECTHUB_USAGE__ : null;
  const day = cloudflareDayFromCosts(costs, session?.model);
  const sessionNeurons = session && session.neuronsComplete ? session.neurons : null;
  const dayUsage = day ? (day.neurons == null ? 'unknown' : `${formatScoutNumber(day.neurons, 2)} / 10,000`) : 'waiting for /api/costs';
  const dayPercent = day ? (day.pct == null ? 'unverified' : `${formatScoutNumber(day.pct, 2)}% used`) : 'daily total unavailable';
  const callsToday = day ? formatScoutNumber(day.calls, 0) : '—';
  const sessionTokens = session ? `${formatScoutNumber(session.inputTokens, 0)} in / ${formatScoutNumber(session.outputTokens, 0)} out` : '0 in / 0 out';
  panel.innerHTML = `
    <h2>Live Scout runtime & usage</h2>
    <p>This is the operational proof behind the free-tier claim. Local ProjectHub code performs conversation handling, BM25/RRF retrieval, evidence selection and factual validation; Cloudflare Workers AI performs normal generative inference.</p>
    <div class="scout-runtime-grid">
      <div class="scout-runtime-metric"><span>Generation</span><strong>Cloudflare Workers AI</strong><p>@cf/meta/llama-3.1-8b-instruct-fast</p></div>
      <div class="scout-runtime-metric"><span>Daily AI budget</span><strong>${escapeScoutHtml(dayUsage)} neurons</strong><p>${escapeScoutHtml(dayPercent)} · resets 00:00 UTC</p></div>
      <div class="scout-runtime-metric"><span>Model calls today</span><strong>${escapeScoutHtml(callsToday)}</strong><p>Backend ledger, when available</p></div>
      <div class="scout-runtime-metric"><span>App request control</span><strong>20 / minute / IP</strong><p>Server default unless overridden</p></div>
      <div class="scout-runtime-metric"><span>This browser session</span><strong>${escapeScoutHtml(sessionTokens)}</strong><p>${formatScoutNumber(session?.providerCalls || 0, 0)} model calls</p></div>
      <div class="scout-runtime-metric"><span>Session neurons</span><strong>${sessionNeurons == null ? 'unknown' : formatScoutNumber(sessionNeurons, 3)}</strong><p>${formatScoutNumber(session?.repairs || 0, 0)} factual repair calls</p></div>
      <div class="scout-runtime-metric"><span>Local RAG work</span><strong>BM25 + RRF</strong><p>Query/context → retrieval → evidence → validation</p></div>
      <div class="scout-runtime-metric"><span>Paid-rate reference</span><strong>$0.011 / 1k neurons</strong><p>Only a pricing reference; this panel does not infer billing charges</p></div>
    </div>
    <div class="scout-runtime-detail"><strong>How to read it:</strong> each Scout reply also shows its own provider calls, input/output tokens, neurons, model latency, RAG candidate/evidence counts, answer source and repair attempts. Free allocation is shared Cloudflare account usage, not a separate allowance for each visitor.</div>
  `;
}

function mountScoutRuntimeDashboard() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !isProjectHubGithubPage()) return;
  const start = () => {
    getOrCreateScoutRuntimeDashboard();
    refreshScoutRuntimeDashboard();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

function buildScoutTelemetryHtml(data, costs) {
  const request = summarizeGenerationCalls(data);
  const session = recordScoutUsage(data, request);
  const source = String(data?.proseSource || data?.agent?.proseSource || 'UNKNOWN').toUpperCase();
  const retrievalCandidates = Array.isArray(data?.agent?.retrievalCandidates) ? data.agent.retrievalCandidates : [];
  const selectedEvidence = Array.isArray(data?.agent?.selectedEvidence) ? data.agent.selectedEvidence : [];
  const selectedNames = selectedEvidence.slice(0, 8).map(item => {
    if (typeof item === 'string') return item.slice(0, 90);
    return item?.id || item?.chunkId || item?.tag || item?.name || item?.title || 'evidence';
  }).filter(Boolean);
  const day = cloudflareDayFromCosts(costs, session?.model || request.model);
  const neuronsForValue = request.neurons;
  const meteredValue = estimatedCloudflareMeteredUsd(neuronsForValue);
  const sessionNeurons = session && session.neuronsComplete ? session.neurons : null;
  const localWork = 'query/session context → BM25 + RRF retrieval → evidence selection → factual validation';
  const cloudWork = request.calls > 0
    ? `${request.calls} Cloudflare Workers AI inference call${request.calls === 1 ? '' : 's'}`
    : 'no model inference call';
  const answerPath = source === 'MODEL_GENERATION'
    ? 'RAG evidence → Cloudflare model → factual validator'
    : source === 'DIRECT_KB'
      ? 'verified knowledge answer; no generative model call'
      : source === 'TECHNICAL_ERROR'
        ? 'generation/validation failed closed'
        : 'server-selected response path';

  const dailyHtml = day
    ? `<div><strong>Daily Workers AI:</strong> ${day.neurons == null ? 'unverified' : `${formatScoutNumber(day.neurons, 2)} / ${formatScoutNumber(CLOUDFLARE_FREE_NEURONS_PER_DAY, 0)} neurons (${formatScoutNumber(day.pct, 2)}%)`}${day.neurons == null ? '' : `; ${formatScoutNumber(day.remaining, 2)} remaining`}; ${formatScoutNumber(day.calls, 0)} model calls today. Resets 00:00 UTC.</div>`
    : `<div><strong>Daily Workers AI:</strong> live /api/costs total unavailable on this frontend route. Cloudflare free allocation: ${formatScoutNumber(CLOUDFLARE_FREE_NEURONS_PER_DAY, 0)} neurons/day, reset 00:00 UTC.</div>`;

  const callsHtml = request.callsDetail.length
    ? `<div style="margin-top:6px"><strong>Provider calls:</strong>${request.callsDetail.map((call, i) => {
        const callNeurons = call.actualNeurons ?? call.estimatedNeurons
          ?? estimateCloudflareNeurons(call.model || request.model, call.inputTokens, call.outputTokens);
        const number = call.attemptIndex != null ? call.attemptIndex + 1 : i + 1;
        const neuronText = callNeurons == null ? 'unknown' : formatScoutNumber(callNeurons, 3);
        return `<div style="margin-left:10px">#${escapeScoutHtml(number)} ${escapeScoutHtml(call.attemptType || 'PRIMARY')}: ${formatScoutNumber(call.inputTokens, 0)} in / ${formatScoutNumber(call.outputTokens, 0)} out · ${neuronText} neurons · ${formatScoutNumber(call.latencyMs, 0)} ms · ${call.accepted ? 'accepted' : 'not accepted'}</div>`;
      }).join('')}</div>`
    : '<div style="margin-top:6px"><strong>Provider calls:</strong> none</div>';

  return `
<div class="scout-telemetry" style="margin-top:10px;padding:9px 10px;border:1px solid rgba(127,127,127,.28);border-radius:7px;font-size:11px;line-height:1.45;opacity:.92;background:rgba(127,127,127,.07)">
  <div style="font-weight:700;margin-bottom:4px">⚙ Scout usage · ${escapeScoutHtml(source)}</div>
  <div><strong>This reply:</strong> ${escapeScoutHtml(request.provider)} · ${escapeScoutHtml(request.model)} · ${formatScoutNumber(request.calls, 0)} call${request.calls === 1 ? '' : 's'} · ${formatScoutNumber(request.inputTokens, 0)} input + ${formatScoutNumber(request.outputTokens, 0)} output tokens · ${neuronsForValue == null ? 'unknown' : formatScoutNumber(neuronsForValue, 3)} neurons · ${formatScoutNumber(request.latencyMs, 0)} ms model time</div>
  <div><strong>RAG:</strong> ${formatScoutNumber(retrievalCandidates.length, 0)} candidates → ${formatScoutNumber(selectedEvidence.length, 0)} evidence blocks sent to generation · tool enrichment ${data?.agent?.toolEnrichment ? 'used' : 'not used'}</div>
  <details style="margin-top:5px">
    <summary style="cursor:pointer;font-weight:600">How this answer was made + full usage details</summary>
    <div style="margin-top:6px"><strong>Answer path:</strong> ${escapeScoutHtml(answerPath)}</div>
    <div><strong>Local deterministic work:</strong> ${escapeScoutHtml(localWork)}</div>
    <div><strong>Cloud work:</strong> ${escapeScoutHtml(cloudWork)}</div>
    <div><strong>Repair attempts:</strong> ${formatScoutNumber(request.repairs, 0)}</div>
    <div><strong>Approx. metered value of this model usage:</strong> ${meteredValue == null ? 'unverified' : `$${meteredValue.toFixed(6)}`}. This is a usage-equivalent value, not a claim that this request was billed.</div>
    ${callsHtml}
    <div style="margin-top:6px"><strong>Selected evidence IDs:</strong> ${selectedNames.length ? selectedNames.map(escapeScoutHtml).join(', ') : 'none exposed by backend'}</div>
    <div style="margin-top:6px"><strong>This browser session:</strong> ${formatScoutNumber(session.questions, 0)} questions · ${formatScoutNumber(session.providerCalls, 0)} provider calls · ${formatScoutNumber(session.inputTokens, 0)} input + ${formatScoutNumber(session.outputTokens, 0)} output tokens · ${sessionNeurons == null ? 'unknown' : formatScoutNumber(sessionNeurons, 3)} neurons · ${formatScoutNumber(session.repairs, 0)} repairs · ${formatScoutNumber(session.inferenceLatencyMs, 0)} ms model time</div>
    ${dailyHtml}
    <div><strong>App rate controls:</strong> server defaults to 20 chat requests/minute/IP unless configured otherwise. That is ProjectHub protection, separate from Cloudflare's daily AI allocation.</div>
    <div><strong>Spend:</strong> this dashboard shows the request's Cloudflare metered-value equivalent and free-allocation consumption. It does not infer an actual credit-card charge from token/neuron telemetry. Billing-plan charges, if any, must come from provider billing data rather than this estimate.</div>
  </details>
</div>`;
}

mountScoutRuntimeDashboard();

// Function to handle user queries
// The client is a thin pass-through: all routing, grounded answers, and LLM
// generation happen on the server. This keeps answers consistent, contextual,
// and conversation-aware instead of fragmented across client and server.
async function handleQuery(userQuery, projects, codePens, lastQueryTopic, fetchAllGitHubData, chatSession = {}) {
  let newTopic = lastQueryTopic;

  const CHAT_API_URL = resolveScoutChatApiUrl();
  const AI_TIMEOUT_MS = 18000;
  const AI_RETRIES = 1;

  async function askAIBackend() {
    let lastError = null;

    for (let attempt = 1; attempt <= AI_RETRIES; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
        const history = buildServerHistory(chatSession.context);

        const res = await fetch(CHAT_API_URL, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: userQuery,
            sessionId: chatSession.sessionId,
            history,
            options: chatSession.options || {}
          })
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          const data = await res.json();
          if (data.reply) {
            const flavor = data.flavor
              ? `<span class="ai-flavor" title="Tiny generated phrase">${escapeScoutHtml(data.flavor)}</span><br>`
              : "";
            const followUps = Array.isArray(data.followUps) && data.followUps.length
              ? `<div class="followup-list"><strong>Good follow-ups:</strong>${data.followUps.slice(0, 3).map(item => `<button type="button" class="followup-chip" data-followup="${escapeScoutHtml(item)}">${escapeScoutHtml(item)}</button>`).join("")}</div>`
              : "";
            const costs = await fetchScoutCosts(CHAT_API_URL);
            const safeReply = scrubPublicPhoneNumbers(data.reply);
            const telemetry = buildScoutTelemetryHtml(data, costs);
            refreshScoutRuntimeDashboard();
            return {
              reply: `${flavor}${safeReply}${followUps}${telemetry}`,
              error: null,
              sessionMemory: data.sessionMemory || null,
              telemetry: data.agent || null
            };
          }
        } else {
          lastError = `HTTP ${res.status}`;
          console.warn(`AI backend attempt ${attempt} failed: ${lastError}`);
        }
      } catch (error) {
        lastError = error.name === "AbortError" ? "timeout" : error.message;
        console.warn(`AI backend attempt ${attempt} error: ${lastError}`);
      }
    }

    return { reply: null, error: lastError || "no response" };
  }

  // Every question goes to the server. The server handles:
  // - Safety/injection blocking
  // - False-claim refusal
  // - Verified knowledge and RAG evidence retrieval
  // - Generative RAG for conversational questions
  // - Follow-up suggestions
  // - Session memory and conversation context
  const aiResult = await askAIBackend();

  if (aiResult.reply) {
    return { reply: aiResult.reply, newTopic: "ai", telemetry: aiResult.telemetry || null };
  }

  // Fallback if the server is unreachable
  const fallbackReply = "I'm here to help with Bradley Matera's work as a junior software engineer. Try asking about ProjectHub, the AWS serverless workflow, CIRIS Ethical AI, his GitHub or LinkedIn, target roles, or strongest technical skills.";
  return { reply: fallbackReply, newTopic: "unrelated" };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildServerHistory,
    scrubPublicPhoneNumbers,
    estimateCloudflareNeurons,
    summarizeGenerationCalls,
    recordScoutUsage,
    getScoutUsageState
  };
}

function setupChatUI(projects, codePens, suggestions, handleQuery, fetchAllGitHubData, initialization = {}) {
  const listenerOptions = { signal: initialization.signal };
  const isDevHost = typeof window !== "undefined" && /projecthub-dev/i.test(window.location.hostname + window.location.pathname);
  const devLabel = isDevHost ? " (dev)" : "";
  const botLabel = "Scout" + devLabel;
  let lastQueryTopic = null;
  let lastRequestTime = 0;
  let isRequestInFlight = false;
  let lastSubmittedQuery = "";
  let lastSubmittedAt = 0;
  let lastBotReplyText = "";
  let pendingQuery = "";
  let conversationContext = [];
  let turnCount = 0;

  const requestInterval = 900;
  const avatarUrl = window.__PROJECTHUB_AVATAR__ || (window.location.protocol === "file:" ? "bot-avatar.png" : "https://bradleymatera.github.io/ProjectHub/bot-avatar.png");
  const sessionStorageKey = "projecthub-chat-session-id";
  const nameStorageKey = "projecthub-chat-user-name";
  const settingsStorageKey = "projecthub-chat-settings";
  const defaultSettings = {
    enterToSend: true,
    compactMode: false
  };
  const isMobile = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
  const FLAVOR_ENABLED = true;
  const MEMORY_ENABLED = true;

  function createSessionId() {
    return `ph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  let sessionId = (() => {
    try {
      const existing = window.sessionStorage.getItem(sessionStorageKey);
      if (existing) return existing;
      const generated = createSessionId();
      window.sessionStorage.setItem(sessionStorageKey, generated);
      return generated;
    } catch (error) {
      return createSessionId();
    }
  })();

  let visitorName = (() => {
    try {
      return window.sessionStorage.getItem(nameStorageKey) || "";
    } catch (error) {
      return "";
    }
  })();

  let chatSettings = (() => {
    try {
      return { ...defaultSettings, ...JSON.parse(window.localStorage.getItem(settingsStorageKey) || "{}") };
    } catch (error) {
      return { ...defaultSettings };
    }
  })();

  function chatApiUrl() {
    if (window.__PROJECTHUB_CHAT_API__) return window.__PROJECTHUB_CHAT_API__;
    if (window.location.pathname?.startsWith('/ProjectHub-dev/')) {
      return 'https://dev.projecthub-chat.bradleymatera.dev/api/chat';
    }
    if (/(^|\.)bradleymatera\.dev$/.test(window.location.hostname)) {
      return '/.netlify/functions/recruiter-chat';
    }
    return 'https://projecthub-chat.bradleymatera.dev/api/chat';
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
  }

  function linkifyHtml(html) {
    return html.replace(/(^|[\s>])(https?:\/\/[^\s<]+)/g, (match, prefix, url) => {
      const trailing = /[.),!?]$/.test(url) ? url.slice(-1) : "";
      const cleanUrl = trailing ? url.slice(0, -1) : url;
      return `${prefix}<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer">${cleanUrl}</a>${trailing}`;
    });
  }

  function normalizeForCompare(value) {
    return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  const existingStyle = document.getElementById("projecthub-chat-styles");
  if (existingStyle) existingStyle.remove();

  const style = document.createElement("style");
  initialization.style = style;
  style.id = "projecthub-chat-styles";
  style.textContent = `
    :root {
      --ph-bg: #0d1412;
      --ph-panel: rgba(18, 29, 26, 0.94);
      --ph-panel-strong: #14231f;
      --ph-line: rgba(212, 230, 218, 0.16);
      --ph-text: #edf7ef;
      --ph-muted: #9fb4aa;
      --ph-accent: #39d98a;
      --ph-accent-2: #70b7ff;
      --ph-user: #dceee5;
      --ph-user-text: #10201a;
      --ph-shadow: 0 26px 80px rgba(0, 0, 0, 0.38), 0 8px 22px rgba(0, 0, 0, 0.24);
    }

    #bradley-chat {
      position: fixed;
      right: 22px;
      bottom: 22px;
      width: min(440px, calc(100vw - 28px));
      height: min(680px, calc(100vh - 34px));
      z-index: 2147483000;
      display: grid;
      grid-template-rows: auto 1fr auto;
      overflow: hidden;
      color: var(--ph-text);
      font-family: "Aptos", "Segoe UI", sans-serif;
      font-size: 15px;
      line-height: 1.45;
      background:
        radial-gradient(circle at 20% 0%, rgba(57, 217, 138, 0.18), transparent 34%),
        radial-gradient(circle at 95% 12%, rgba(112, 183, 255, 0.18), transparent 32%),
        linear-gradient(160deg, rgba(13, 20, 18, 0.98), rgba(20, 35, 31, 0.96));
      border: 1px solid var(--ph-line);
      border-radius: 18px;
      box-shadow: var(--ph-shadow);
      backdrop-filter: blur(16px);
      transform-origin: bottom right;
      animation: projecthub-enter 440ms cubic-bezier(.2,.85,.2,1) both;
    }

    #bradley-chat.projecthub-minimized {
      width: min(340px, calc(100vw - 28px));
      height: 84px;
      grid-template-rows: auto;
    }

    /* When both compact and minimized are active, minimize must win */
    #bradley-chat.projecthub-compact.projecthub-minimized {
      width: min(340px, calc(100vw - 28px));
      height: 84px;
    }

    #bradley-chat.projecthub-minimized .projecthub-body,
    #bradley-chat.projecthub-minimized .projecthub-composer,
    #bradley-chat.projecthub-minimized .projecthub-settings-panel {
      display: none;
    }

    #bradley-chat.projecthub-compact {
      width: min(390px, calc(100vw - 28px));
      height: min(560px, calc(100vh - 34px));
      font-size: 14px;
    }

    #bradley-chat.projecthub-compact .projecthub-header {
      padding: 11px;
    }

    #bradley-chat.projecthub-compact #chat-output {
      padding: 13px 11px 9px;
    }

    .projecthub-header {
      display: grid;
      grid-template-columns: auto 1fr auto;
      align-items: center;
      gap: 12px;
      padding: 14px;
      background: linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0.02));
      border-bottom: 1px solid var(--ph-line);
    }

    .projecthub-avatar-wrap {
      position: relative;
    }

    .projecthub-avatar {
      width: 48px;
      height: 48px;
      border-radius: 14px;
      object-fit: cover;
      display: block;
      border: 1px solid rgba(255,255,255,0.22);
      box-shadow: 0 10px 26px rgba(0,0,0,0.26);
      background: #20352e;
    }

    .projecthub-status-dot {
      position: absolute;
      right: -2px;
      bottom: -2px;
      width: 14px;
      height: 14px;
      border-radius: 999px;
      background: var(--ph-accent);
      border: 2px solid #10201a;
      box-shadow: 0 0 0 4px rgba(57, 217, 138, 0.14);
    }

    .projecthub-title-block {
      min-width: 0;
      overflow: hidden;
    }

    .projecthub-kicker {
      color: var(--ph-accent);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: .08em;
      text-transform: uppercase;
      margin-bottom: 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .projecthub-title {
      font-size: 16px;
      font-weight: 800;
      color: #fff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .projecthub-subtitle-row {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .projecthub-subtitle {
      color: var(--ph-muted);
      font-size: 12px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .projecthub-minimized .projecthub-subtitle-row {
      display: none;
    }

    .projecthub-free-badge {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      color: #07100c;
      background: linear-gradient(135deg, var(--ph-accent), #a8f0c7);
      box-shadow: 0 0 0 3px rgba(57, 217, 138, 0.14);
      cursor: help;
      animation: free-pulse 2.6s ease-in-out infinite;
    }

    .projecthub-free-badge::before {
      content: "";
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: #059669;
      box-shadow: 0 0 8px rgba(5, 150, 105, 0.8);
    }

    @keyframes free-pulse {
      0%, 100% { box-shadow: 0 0 0 3px rgba(57, 217, 138, 0.14); transform: scale(1); }
      50% { box-shadow: 0 0 0 6px rgba(57, 217, 138, 0.08); transform: scale(1.03); }
    }

    .projecthub-minimized .projecthub-title {
      font-size: 15px;
    }

    .projecthub-minimized .projecthub-actions {
      gap: 5px;
    }

    .projecthub-icon-button {
      width: 36px;
      height: 36px;
      border: 1px solid var(--ph-line);
      border-radius: 10px;
      color: var(--ph-text);
      background: rgba(255,255,255,0.06);
      cursor: pointer;
      display: grid;
      place-items: center;
      font-size: 20px;
      transition: transform 160ms ease, background 160ms ease, border-color 160ms ease;
    }

    .projecthub-icon-button:hover,
    .projecthub-icon-button:focus {
      transform: translateY(-1px);
      background: rgba(255,255,255,0.1);
      border-color: rgba(255,255,255,0.28);
      outline: none;
    }

    .projecthub-actions {
      display: flex;
      gap: 7px;
    }

    .projecthub-settings-panel {
      position: absolute;
      top: 74px;
      right: 12px;
      left: 12px;
      z-index: 4;
      display: none;
      padding: 12px;
      border: 1px solid rgba(255,255,255,0.16);
      border-radius: 14px;
      background: rgba(13, 20, 18, 0.97);
      box-shadow: 0 18px 48px rgba(0,0,0,0.32);
      backdrop-filter: blur(14px);
      animation: message-in 180ms ease both;
    }

    #bradley-chat.projecthub-settings-open .projecthub-settings-panel {
      display: block;
    }

    .settings-head,
    .settings-actions {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      justify-content: space-between;
    }

    .settings-title {
      color: #fff;
      font-weight: 850;
      font-size: 14px;
    }

    .settings-subtitle {
      color: var(--ph-muted);
      font-size: 12px;
      margin-top: 2px;
    }

    .settings-grid {
      display: grid;
      gap: 8px;
      margin-top: 10px;
    }

    .setting-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 9px;
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 12px;
      background: rgba(255,255,255,0.05);
    }

    .setting-row strong {
      display: block;
      color: var(--ph-text);
      font-size: 13px;
      line-height: 1.2;
    }

    .setting-row span span {
      display: block;
      color: var(--ph-muted);
      font-size: 11px;
      margin-top: 2px;
    }

    .setting-toggle {
      appearance: none;
      width: 42px;
      height: 24px;
      border-radius: 999px;
      background: rgba(255,255,255,0.16);
      border: 1px solid rgba(255,255,255,0.18);
      cursor: pointer;
      position: relative;
      flex: 0 0 auto;
      transition: background 160ms ease, border-color 160ms ease;
    }

    .setting-toggle::after {
      content: "";
      position: absolute;
      width: 18px;
      height: 18px;
      left: 2px;
      top: 2px;
      border-radius: 999px;
      background: #fff;
      transition: transform 160ms ease;
    }

    .setting-toggle:checked {
      background: rgba(57, 217, 138, 0.45);
      border-color: rgba(57, 217, 138, 0.65);
    }

    .setting-toggle:checked::after {
      transform: translateX(18px);
    }

    .settings-actions {
      margin-top: 10px;
      justify-content: flex-start;
    }

    .settings-action-button {
      border: 1px solid rgba(255,255,255,0.16);
      border-radius: 11px;
      color: var(--ph-text);
      background: rgba(255,255,255,0.08);
      padding: 8px 10px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }

    .settings-action-button.danger {
      color: #ffe7e7;
      border-color: rgba(255, 130, 130, 0.28);
      background: rgba(255, 130, 130, 0.11);
    }

    .projecthub-body {
      overflow: hidden;
      display: grid;
      grid-template-rows: 1fr auto;
      min-height: 0;
    }

    #chat-output {
      overflow-y: auto;
      padding: 18px 14px 12px;
      scroll-behavior: smooth;
    }

    #chat-output::-webkit-scrollbar {
      width: 10px;
    }

    #chat-output::-webkit-scrollbar-thumb {
      background: rgba(255,255,255,0.16);
      border-radius: 999px;
      border: 3px solid transparent;
      background-clip: padding-box;
    }

    .message-row {
      display: grid;
      grid-template-columns: 34px minmax(0, 1fr);
      gap: 9px;
      margin-bottom: 13px;
      animation: message-in 260ms cubic-bezier(.2,.8,.2,1) both;
    }

    .message-row.user-row {
      grid-template-columns: minmax(0, 1fr) 34px;
    }

    .message-avatar,
    .user-initial {
      width: 34px;
      height: 34px;
      border-radius: 11px;
      object-fit: cover;
      border: 1px solid rgba(255,255,255,0.16);
      background: #20352e;
    }

    .user-initial {
      display: grid;
      place-items: center;
      color: #10201a;
      background: linear-gradient(135deg, #dceee5, #9fe7c1);
      font-weight: 900;
      font-size: 13px;
      grid-column: 2;
    }

    .user-initial::before {
      content: "You";
    }

    .message {
      min-width: 0;
      padding: 12px 13px;
      border: 1px solid var(--ph-line);
      border-radius: 15px;
      word-wrap: break-word;
      box-shadow: 0 12px 24px rgba(0,0,0,0.14);
    }

    .bot-message {
      background: rgba(255,255,255,0.07);
      border-top-left-radius: 5px;
    }

    .user-message {
      grid-column: 1;
      grid-row: 1;
      color: var(--ph-user-text);
      background: linear-gradient(135deg, #edf8f1, #b5edcb);
      border-color: rgba(255,255,255,0.34);
      border-top-right-radius: 5px;
    }

    .message-label {
      display: block;
      color: var(--ph-muted);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: .03em;
      text-transform: uppercase;
      margin-bottom: 5px;
    }

    .user-message .message-label {
      color: rgba(16, 32, 26, 0.62);
    }

    .message a {
      color: #96d9ff;
      text-decoration: none;
      border-bottom: 1px solid rgba(150, 217, 255, 0.42);
    }

    .message a:hover,
    .message a:focus {
      color: #c5ecff;
      border-bottom-color: currentColor;
      outline: none;
    }

    .ai-flavor {
      display: inline-flex;
      width: fit-content;
      margin: 0 0 8px;
      padding: 4px 8px;
      border: 1px solid rgba(112, 183, 255, 0.26);
      border-radius: 999px;
      color: #c5ecff;
      background: rgba(112, 183, 255, 0.11);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: .02em;
    }

    .ai-flavor::before {
      content: "AI note";
      color: rgba(237, 247, 239, 0.56);
      margin-right: 6px;
      font-weight: 700;
    }

    .timestamp {
      color: var(--ph-muted);
      font-size: 11px;
      margin-top: 8px;
    }

    .user-message .timestamp {
      color: rgba(16, 32, 26, 0.58);
    }

    .projecthub-suggestions {
      padding: 0 14px 10px;
      display: flex;
      gap: 7px;
      flex-wrap: nowrap;
      overflow-x: auto;
      scrollbar-width: thin;
      -webkit-overflow-scrolling: touch;
      mask-image: linear-gradient(to right, black 90%, transparent 100%);
    }

    .projecthub-suggestions::-webkit-scrollbar {
      height: 5px;
    }
    .projecthub-suggestions::-webkit-scrollbar-thumb {
      background: rgba(255,255,255,0.2);
      border-radius: 3px;
    }

    .projecthub-suggestions--collapsed {
      overflow: hidden;
      max-height: 38px;
      flex-wrap: wrap;
    }

    .suggestion-toggle {
      margin: 0 14px 8px;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--ph-muted);
      font-size: 11px;
      cursor: pointer;
      text-align: left;
    }

    .suggestion-chip,
    .followup-chip {
      border: 1px solid rgba(255,255,255,0.16);
      border-radius: 999px;
      background: rgba(255,255,255,0.08);
      color: var(--ph-text);
      padding: 7px 10px;
      font: inherit;
      font-size: 12px;
      line-height: 1.2;
      cursor: pointer;
      white-space: nowrap;
      transition: transform 160ms ease, background 160ms ease, border-color 160ms ease;
    }

    .suggestion-chip:hover,
    .suggestion-chip:focus,
    .followup-chip:hover,
    .followup-chip:focus {
      transform: translateY(-1px);
      background: rgba(57, 217, 138, 0.14);
      border-color: rgba(57, 217, 138, 0.36);
      outline: none;
    }

    .followup-list {
      margin-top: 11px;
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      align-items: center;
    }

    .followup-list strong {
      width: 100%;
      color: #d9f7e6;
      font-size: 12px;
      margin-bottom: 1px;
    }

    .followup-chip {
      white-space: normal;
      text-align: left;
      background: rgba(57, 217, 138, 0.12);
      border-color: rgba(57, 217, 138, 0.26);
    }

    .projecthub-composer {
      padding: 12px 14px 14px;
      border-top: 1px solid var(--ph-line);
      background: rgba(7, 12, 10, 0.36);
    }

    .composer-shell {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: end;
      gap: 9px;
      border: 1px solid rgba(255,255,255,0.14);
      border-radius: 16px;
      padding: 8px;
      background: rgba(255,255,255,0.08);
      transition: border-color 160ms ease, box-shadow 160ms ease;
    }

    .composer-shell:focus-within {
      border-color: rgba(57, 217, 138, 0.46);
      box-shadow: 0 0 0 4px rgba(57, 217, 138, 0.10);
    }

    #chat-input {
      width: 100%;
      min-height: 42px;
      max-height: 130px;
      resize: none;
      overflow-y: auto;
      border: 0;
      outline: 0;
      color: var(--ph-text);
      background: transparent;
      font: inherit;
      line-height: 1.35;
      padding: 10px 4px 8px 6px;
    }

    #chat-input::placeholder {
      color: rgba(237, 247, 239, 0.52);
    }

    .send-button {
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: 13px;
      color: #07100c;
      background: linear-gradient(135deg, var(--ph-accent), #a8f0c7);
      display: grid;
      place-items: center;
      cursor: pointer;
      box-shadow: 0 12px 24px rgba(57, 217, 138, 0.18);
      transition: transform 160ms ease, opacity 160ms ease, filter 160ms ease;
    }

    .send-button:hover,
    .send-button:focus {
      transform: translateY(-1px);
      filter: brightness(1.04);
      outline: none;
    }

    .send-button:disabled {
      cursor: wait;
      opacity: 0.58;
      transform: none;
    }

    .typing-bubble {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }

    .typing-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: var(--ph-accent);
      animation: typing-dot 900ms ease-in-out infinite;
    }

    .typing-dot:nth-child(2) { animation-delay: 120ms; }
    .typing-dot:nth-child(3) { animation-delay: 240ms; }
    .thinking-tip {
      display: block;
      margin-top: 6px;
      font-size: 11px;
      opacity: 0.65;
      font-style: italic;
    }

    .thinking-steps {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-top: 8px;
      font-size: 11.5px;
      line-height: 1.4;
    }

    .thinking-step {
      display: flex;
      align-items: baseline;
      gap: 7px;
      opacity: 0.42;
      transition: opacity 200ms ease;
    }

    .thinking-step .step-dot {
      flex: 0 0 auto;
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: currentColor;
      opacity: 0.7;
    }

    .thinking-step.is-active {
      opacity: 1;
    }

    .thinking-step.is-active .step-dot {
      background: var(--ph-accent);
      animation: step-pulse 1.1s ease-in-out infinite;
    }

    .thinking-step.is-done {
      opacity: 0.55;
    }

    .thinking-step.is-done .step-label::after {
      content: " ✓";
      color: var(--ph-accent);
    }

    .thinking-elapsed {
      font-variant-numeric: tabular-nums;
      font-style: normal;
    }

    .thinking-slow {
      display: none;
      margin-top: 4px;
      font-size: 11px;
      opacity: 0.6;
      font-style: normal;
    }

    .thinking-slow.is-visible {
      display: block;
    }

    @keyframes step-pulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.6); opacity: 0.55; }
    }

    @keyframes typing-dot {
      0%, 80%, 100% { transform: translateY(0); opacity: .45; }
      35% { transform: translateY(-4px); opacity: 1; }
    }

    @keyframes projecthub-enter {
      from { opacity: 0; transform: translateY(18px) scale(.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    @keyframes message-in {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }

    @media (max-width: 560px) {
      #bradley-chat {
        right: 10px;
        left: 10px;
        bottom: 10px;
        width: auto;
        height: min(680px, calc(100vh - 20px));
        border-radius: 16px;
      }

      /* On mobile when minimized, show as a small floating pill instead of a full-width ghost panel */
      #bradley-chat.projecthub-minimized {
        left: auto;
        right: 14px;
        bottom: 14px;
        width: min(320px, calc(100vw - 28px));
        height: 64px;
        border-radius: 32px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
      }

      /* Compact + minimized must still collapse to pill on mobile */
      #bradley-chat.projecthub-compact.projecthub-minimized {
        width: min(320px, calc(100vw - 28px));
        height: 64px;
      }

      .projecthub-title {
        font-size: 15px;
      }

      .projecthub-subtitle {
        max-width: 210px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      #bradley-chat,
      .message-row,
      .typing-dot,
      .suggestion-chip,
      .followup-chip,
      .send-button,
      .projecthub-icon-button {
        animation: none !important;
        transition: none !important;
      }
    }
  `;
  document.head.appendChild(style);

  const chatDiv = document.createElement("section");
  initialization.chatDiv = chatDiv;
  chatDiv.id = "bradley-chat";
  chatDiv.setAttribute("aria-label", "Scout chat");

  chatDiv.innerHTML = `
    <header class="projecthub-header">
      <div class="projecthub-avatar-wrap">
        <img class="projecthub-avatar" src="${avatarUrl}" alt="Scout avatar">
        <span class="projecthub-status-dot" aria-hidden="true"></span>
      </div>
      <div class="projecthub-title-block">
        <div class="projecthub-kicker">Bradley Matera · Recruiter assistant${devLabel}</div>
        <div class="projecthub-title">Scout${devLabel}</div>
        <div class="projecthub-subtitle-row">
          <span class="projecthub-subtitle">Ask me about Bradley's projects, skills, fit, or contact info${devLabel}</span>
          <span class="projecthub-free-badge" title="Scout runs on free-tier infrastructure — GitHub Pages and Cloudflare Workers AI.">100% free</span>
        </div>
      </div>
      <div class="projecthub-actions">
        <button class="projecthub-icon-button projecthub-settings-button" type="button" aria-label="Open chat settings" title="Chat settings">⚙</button>
        <button class="projecthub-icon-button projecthub-minimize-button" type="button" aria-label="Minimize chat" title="Minimize chat">−</button>
      </div>
    </header>
    <div class="projecthub-settings-panel" role="dialog" aria-label="ProjectHub chat settings">
      <div class="settings-head">
        <div>
          <div class="settings-title">Chat Settings${devLabel}</div>
          <div class="settings-subtitle">Input behavior and session controls.${devLabel}</div>
        </div>
        <button class="projecthub-icon-button projecthub-settings-close" type="button" aria-label="Close settings" title="Close settings">×</button>
      </div>
      <div class="settings-grid">
        <label class="setting-row"><span><strong>Enter to send</strong><span>Shift+Enter still adds a new line.</span></span><input class="setting-toggle" type="checkbox" data-setting="enterToSend"></label>
      </div>
      <div class="settings-actions">
        <button class="settings-action-button danger clear-memory-button" type="button">Clear memory</button>
        <button class="settings-action-button rename-button" type="button">Change name</button>
      </div>
    </div>
    <div class="projecthub-body">
      <div id="chat-output" aria-live="polite"></div>
      <button class="suggestion-toggle" type="button" data-action="toggle-suggestions" hidden>Show suggestions</button>
      <div class="projecthub-suggestions" aria-label="Suggested questions"></div>
    </div>
    <form class="projecthub-composer">
      <div class="composer-shell">
        <textarea id="chat-input" rows="1" placeholder="Ask Scout about Bradley's work, projects, skills, or roles..."></textarea>
        <button class="send-button" type="submit" aria-label="Send message" title="Send message">
          <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="m22 2-7 20-4-9-9-4Z"></path>
            <path d="M22 2 11 13"></path>
          </svg>
        </button>
      </div>
    </form>
  `;

  document.body.appendChild(chatDiv);

  const chatOutput = chatDiv.querySelector("#chat-output");
  const suggestionBar = chatDiv.querySelector(".projecthub-suggestions");
  const suggestionToggle = chatDiv.querySelector(".suggestion-toggle");
  const chatInput = chatDiv.querySelector("#chat-input");
  const sendButton = chatDiv.querySelector(".send-button");
  const settingsBtn = chatDiv.querySelector(".projecthub-settings-button");
  const settingsCloseBtn = chatDiv.querySelector(".projecthub-settings-close");
  const minimizeBtn = chatDiv.querySelector(".projecthub-minimize-button");
  const clearMemoryBtn = chatDiv.querySelector(".clear-memory-button");
  const renameBtn = chatDiv.querySelector(".rename-button");
  const composer = chatDiv.querySelector(".projecthub-composer");

  function saveSettings() {
    try {
      window.localStorage.setItem(settingsStorageKey, JSON.stringify(chatSettings));
    } catch (error) {}
    const compact = Boolean(chatSettings.compactMode) || isMobile;
    chatDiv.classList.toggle("projecthub-compact", compact);
    chatDiv.querySelectorAll(".setting-toggle").forEach(toggle => {
      toggle.checked = Boolean(chatSettings[toggle.dataset.setting]);
    });
  }

  function saveVisitorName(name) {
    visitorName = name;
    try {
      if (name) window.sessionStorage.setItem(nameStorageKey, name);
      else window.sessionStorage.removeItem(nameStorageKey);
    } catch (error) {}
  }

  function extractVisitorName(value) {
    const cleaned = String(value || "").trim();
    const match = cleaned.match(/(?:my name is|i am|i'm|im|this is|call me)\s+([a-z][a-z .'-]{1,32})/i);
    const rawName = (match ? match[1] : cleaned).split(/[,.!?]/)[0].trim();
    if (!rawName || rawName.length > 32) return "";
    if (/\b(what|why|how|tell|about|project|bradley|aws|contact|github|linkedin|can|could|you|give|show|example|explain|describe|do|does|is|are|was|were|will|would|should|who|when|where|which|please|hey|hi|hello|test|help|question|yes|no|maybe|sure|ok|okay)\b/i.test(rawName)) return "";
    if (rawName.split(/\s+/).length > 2 && !match) return "";
    return rawName.split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join(" ");
  }

  async function clearRemoteMemory() {
    try {
      await fetch(chatApiUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear", sessionId })
      });
    } catch (error) {
      console.warn("ProjectHub remote memory clear skipped:", error.message);
    }
  }

  async function resetChatMemory() {
    await clearRemoteMemory();
    conversationContext = [];
    saveVisitorName("");
    lastBotReplyText = "";
    lastSubmittedQuery = "";
    lastSubmittedAt = 0;
    turnCount = 0;
    sessionId = createSessionId();
    try {
      window.sessionStorage.setItem(sessionStorageKey, sessionId);
    } catch (error) {}
    chatOutput.innerHTML = "";
    appendMessage("bot", botLabel, "Memory cleared. What should I call you for this new session?");
  }

  function isNearBottom() {
    if (!chatOutput) return true;
    const threshold = 80;
    return chatOutput.scrollHeight - chatOutput.clientHeight - chatOutput.scrollTop <= threshold;
  }

  function appendMessage(type, label, html, options = {}) {
    const row = document.createElement("div");
    row.className = `message-row ${type}-row`;

    const avatar = type === "bot"
      ? `<img class="message-avatar" src="${avatarUrl}" alt="ProjectHub bot">`
      : `<div class="user-initial" aria-hidden="true"></div>`;

    row.innerHTML = `
      ${avatar}
      <div class="message ${type}-message">
        <span class="message-label">${label}</span>
        <div class="message-content">${linkifyHtml(html)}</div>
        <div class="timestamp">${new Date().toLocaleTimeString()}</div>
      </div>
    `;

    if (options.statusId) row.id = options.statusId;
    const followBottom = isNearBottom();
    chatOutput.appendChild(row);
    if (followBottom) chatOutput.scrollTo({ top: chatOutput.scrollHeight, behavior: "instant" });
    return row;
  }

  // Reveal HTML reply word-by-word for a consistent, human-like typing effect.
  // Tags (including those with spaces in attributes) are emitted whole;
  // whitespace is merged into the preceding word so every tick adds a visible
  // word. The per-word delay adapts to reply length so long answers finish in
  // about the same time as short ones instead of dragging at a fixed cadence.
  const TYPE_TARGET_MS = 1400;
  function typeHtml(contentEl, html, wordDelayMs = 32) {
    return new Promise(resolve => {
      const tokens = [];
      let lastIndex = 0;
      const tagRe = /<[^>]+>/g;
      let m;
      while ((m = tagRe.exec(html)) !== null) {
        if (m.index > lastIndex) {
          const text = html.slice(lastIndex, m.index);
          tokens.push(...text.split(/(\s+)/).filter(Boolean));
        }
        tokens.push(m[0]);
        lastIndex = m.index + m[0].length;
      }
      if (lastIndex < html.length) {
        const text = html.slice(lastIndex);
        tokens.push(...text.split(/(\s+)/).filter(Boolean));
      }

      const merged = [];
      for (const token of tokens) {
        if (!token.startsWith('<') && /^\s+$/.test(token) && merged.length) {
          merged[merged.length - 1] += token;
        } else {
          merged.push(token);
        }
      }

      const wordCount = merged.filter(t => !t.startsWith('<')).length || 1;
      const effectiveDelay = Math.max(6, Math.min(wordDelayMs, Math.floor(TYPE_TARGET_MS / wordCount)));

      let i = 0;
      let buffer = '';
      function next() {
        if (i >= merged.length) {
          contentEl.innerHTML = buffer;
          resolve();
          return;
        }
        const token = merged[i++];
        if (token.startsWith('<')) {
          buffer += token;
        } else {
          // Escape lone ampersands so partial HTML stays valid, but don't double-escape entities
          buffer += token.replace(/&(?![a-zA-Z]+;|#[0-9]+;)/g, '&amp;');
        }
        const followBottom = isNearBottom();
        contentEl.innerHTML = buffer;
        if (followBottom) chatOutput.scrollTo({ top: chatOutput.scrollHeight, behavior: "instant" });
        setTimeout(next, token.startsWith('<') ? 0 : effectiveDelay);
      }
      next();
    });
  }

  function appendTypingStatus() {
    const row = appendMessage("bot", botLabel, `
      <span class="typing-bubble"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></span>
      <span class="thinking-steps">
        <span class="thinking-step" data-step="0"><span class="step-dot"></span><span class="step-label">Searching Bradley's verified profile data</span></span>
        <span class="thinking-step" data-step="1"><span class="step-dot"></span><span class="step-label">Generating a reply · Llama 3.1 8B on Cloudflare Workers AI</span></span>
        <span class="thinking-step" data-step="2"><span class="step-dot"></span><span class="step-label">Checking the reply against verified facts</span></span>
      </span>
      <span class="thinking-tip"><span class="thinking-elapsed">0.0s</span></span>
      <span class="thinking-slow">Still generating — free-tier inference can take a few extra seconds.</span>
    `, { statusId: "thinking-status" });
    const steps = [...row.querySelectorAll(".thinking-step")];
    const elapsedEl = row.querySelector(".thinking-elapsed");
    const slowEl = row.querySelector(".thinking-slow");
    const startedAt = Date.now();
    // Approximate stage boundaries for the real backend pipeline: retrieval is
    // typically sub-500ms, generation ~0.5-2s, grounding validation trails it.
    const STAGE_MS = [450, 1800];
    const timer = setInterval(() => {
      if (!document.body.contains(row)) { clearInterval(timer); return; }
      const elapsed = Date.now() - startedAt;
      if (elapsedEl) elapsedEl.textContent = `${(elapsed / 1000).toFixed(1)}s`;
      if (slowEl) slowEl.classList.toggle("is-visible", elapsed > 7000);
      const active = elapsed < STAGE_MS[0] ? 0 : elapsed < STAGE_MS[0] + STAGE_MS[1] ? 1 : 2;
      steps.forEach((step, i) => {
        step.classList.toggle("is-done", i < active);
        step.classList.toggle("is-active", i === active);
      });
    }, 100);
    row.dataset.tipTimer = String(timer);
    return row;
  }

  function setBusy(isBusy) {
    isRequestInFlight = isBusy;
    sendButton.disabled = isBusy;
    // Keep the input enabled so users can type while a reply is in flight;
    // submitChat() queues additional submissions instead of locking the composer.
    chatInput.classList.toggle("projecthub-input-busy", isBusy);
    chatDiv.classList.toggle("projecthub-busy", isBusy);
  }

  function resizeInput() {
    chatInput.style.height = "auto";
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 130)}px`;
  }

  function setInputValue(value) {
    chatInput.value = value;
    resizeInput();
    chatInput.focus();
  }

  function rememberTurn(role, content) {
    conversationContext.push({ role, content: normalizeForCompare(content).slice(0, 420), at: Date.now() });
    conversationContext = conversationContext.slice(-10);
  }

  function renderSuggestions() {
    const prioritySuggestions = [
      "Why is Bradley a good junior candidate?",
      "Tell me about ProjectHub",
      "What AWS experience does Bradley have?",
      "What concerns should a recruiter know?",
      "How can I contact Bradley?",
      "How is this chat free?",
      "How do daily caps and cooldowns work?"
    ];
    const isNarrow = window.innerWidth <= 640;
    const limit = isNarrow ? 6 : 12;
    const allSuggestions = [...prioritySuggestions, ...suggestions.filter(item => !prioritySuggestions.includes(item))].slice(0, limit);
    suggestionBar.innerHTML = allSuggestions.map(item => `<button class="suggestion-chip" type="button" data-suggestion="${escapeHtml(item)}">${escapeHtml(item)}</button>`).join("");
    updateSuggestionToggle();
  }

  function updateSuggestionToggle() {
    if (!suggestionToggle) return;
    const collapsed = suggestionBar.classList.contains('projecthub-suggestions--collapsed');
    suggestionToggle.hidden = window.innerWidth > 640;
    suggestionToggle.textContent = collapsed ? 'Show suggestions' : 'Hide suggestions';
  }

  minimizeBtn.addEventListener("click", () => {
    const isMinimized = chatDiv.classList.toggle("projecthub-minimized");
    minimizeBtn.innerHTML = isMinimized ? "+" : "−";
    minimizeBtn.setAttribute("aria-label", isMinimized ? "Open chat" : "Minimize chat");
    minimizeBtn.title = isMinimized ? "Open chat" : "Minimize chat";
  }, listenerOptions);

  settingsBtn.addEventListener("click", () => {
    chatDiv.classList.toggle("projecthub-settings-open");
  }, listenerOptions);

  settingsCloseBtn.addEventListener("click", () => {
    chatDiv.classList.remove("projecthub-settings-open");
  }, listenerOptions);

  chatDiv.querySelectorAll(".setting-toggle").forEach(toggle => {
    toggle.addEventListener("change", () => {
      chatSettings = { ...chatSettings, [toggle.dataset.setting]: toggle.checked };
      saveSettings();
    }, listenerOptions);
  });

  clearMemoryBtn.addEventListener("click", () => {
    resetChatMemory();
    chatDiv.classList.remove("projecthub-settings-open");
  }, listenerOptions);

  renameBtn.addEventListener("click", () => {
    saveVisitorName("");
    appendMessage("bot", botLabel, "No problem. What should I call you for this session?");
    chatDiv.classList.remove("projecthub-settings-open");
    chatInput.focus();
  }, listenerOptions);

  chatInput.addEventListener("input", resizeInput, listenerOptions);

  suggestionBar.addEventListener("click", event => {
    const suggestionButton = event.target.closest(".suggestion-chip");
    if (!suggestionButton || isRequestInFlight) return;
    setInputValue(suggestionButton.dataset.suggestion || suggestionButton.textContent || "");
    submitChat();
  }, listenerOptions);

  if (suggestionToggle) {
    suggestionToggle.addEventListener('click', () => {
      suggestionBar.classList.toggle('projecthub-suggestions--collapsed');
      updateSuggestionToggle();
    }, listenerOptions);
  }

  window.addEventListener('resize', () => {
    renderSuggestions();
  }, listenerOptions);

  chatOutput.addEventListener("click", event => {
    const followupButton = event.target.closest(".followup-chip");
    if (!followupButton || isRequestInFlight) return;
    setInputValue(followupButton.dataset.followup || followupButton.textContent || "");
    submitChat();
  }, listenerOptions);

  const MIN_TYPING_MS = 700;
  const WORD_DELAY_MS = 32;

  function clearTypingStatus(row) {
    const timer = row && row.dataset ? row.dataset.tipTimer : null;
    if (timer) clearInterval(Number(timer));
    if (row && row.parentNode) row.remove();
  }

  async function showBotReply(statusRow, html, typingStart) {
    const elapsed = Date.now() - typingStart;
    const wait = Math.max(0, MIN_TYPING_MS - elapsed);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    const timer = statusRow && statusRow.dataset ? statusRow.dataset.tipTimer : null;
    if (timer) clearInterval(Number(timer));
    statusRow.removeAttribute("id");
    const contentEl = statusRow.querySelector(".message-content");
    if (contentEl) contentEl.innerHTML = "";
    await typeHtml(contentEl || statusRow, html, WORD_DELAY_MS);
    return statusRow;
  }

  function flushPendingQuery() {
    if (pendingQuery) {
      const nextQuery = pendingQuery;
      pendingQuery = "";
      submitChat(nextQuery);
    }
  }

  async function typeNewBotMessage(html) {
    const row = appendMessage("bot", botLabel, "");
    await typeHtml(row.querySelector(".message-content"), html, WORD_DELAY_MS);
    return row;
  }

  const submitChat = async (queuedQuery = null) => {
    const now = Date.now();
    if (now - lastRequestTime < requestInterval) {
      chatInput.placeholder = "One moment...";
      return;
    }

    const userQuery = (queuedQuery ?? chatInput.value).trim();
    if (!userQuery) return;

    const normalizedQuery = userQuery.toLowerCase().replace(/\s+/g, " ");
    if (isRequestInFlight) {
      // Queue the next question instead of locking the composer. The current
      // turn will submit the queued query when it finishes.
      pendingQuery = userQuery;
      chatInput.value = "";
      resizeInput();
      chatInput.placeholder = "Question queued; Scout will answer next...";
      return;
    }

    if (normalizedQuery === lastSubmittedQuery && now - lastSubmittedAt < 20000) {
      chatInput.placeholder = "Try a follow-up detail or rephrase the question...";
      return;
    }

    lastRequestTime = now;
    lastSubmittedQuery = normalizedQuery;
    lastSubmittedAt = now;
    setBusy(true);
    if (queuedQuery === null) {
      chatInput.value = "";
      resizeInput();
    }

    appendMessage("user", "You", escapeHtml(userQuery));

    if (!visitorName) {
      const possibleName = extractVisitorName(userQuery);
      if (possibleName) {
        saveVisitorName(possibleName);
        const greetingText = `Nice to meet you, ${escapeHtml(visitorName)}. I’m Scout, Bradley’s assistant. Ask me about his projects, AWS background, role fit, honest gaps, or contact details.`;
        await typeNewBotMessage(greetingText);
        rememberTurn("user", userQuery);
        rememberTurn("assistant", greetingText);
        turnCount += 1;
        setBusy(false);
        flushPendingQuery();
        chatInput.focus();
        return;
      }
    }

    const statusRow = appendTypingStatus();
    const typingStart = Date.now();

    try {
      const { reply, newTopic } = await handleQuery(userQuery, projects, codePens, lastQueryTopic, fetchAllGitHubData, {
        sessionId,
        context: MEMORY_ENABLED ? conversationContext : [],
        options: {
          memoryEnabled: MEMORY_ENABLED,
          flavorEnabled: FLAVOR_ENABLED,
          visitorName
        }
      });
      lastQueryTopic = newTopic;
      const finalReply = reply;

      // Prepare the composer for the next question while the bot types.
      resizeInput();
      chatInput.focus();

      await showBotReply(statusRow, linkifyHtml(finalReply), typingStart);
      rememberTurn("user", userQuery);
      rememberTurn("assistant", finalReply);
      lastBotReplyText = normalizeForCompare(reply);
      turnCount += 1;
    } catch (error) {
      console.error("ProjectHub chat error:", error);
      if (statusRow) await showBotReply(statusRow, "I can still help from Bradley’s verified profile details. Try asking about projects, AWS experience, CIRIS, target roles, skills, or contact links.", typingStart);
    } finally {
      setBusy(false);
      chatInput.placeholder = "Ask Scout about Bradley's work, projects, skills, or roles...";
      flushPendingQuery();
      chatInput.focus();
    }
  };

  composer.addEventListener("submit", event => {
    event.preventDefault();
    submitChat();
  }, listenerOptions);

  chatInput.addEventListener("keydown", event => {
    if (chatSettings.enterToSend && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitChat();
    }
  }, listenerOptions);

  saveSettings();
  window.matchMedia('(max-width: 640px)').addEventListener('change', e => {
    chatDiv.classList.toggle("projecthub-compact", e.matches || Boolean(chatSettings.compactMode));
  }, listenerOptions);
  renderSuggestions();
  const freeNote = `<br><br><span style="display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;background:rgba(57,217,138,0.12);border:1px solid rgba(57,217,138,0.28);color:#b8f5d3;font-size:12px;">🟢 Scout runs on free-tier infrastructure — GitHub Pages and Cloudflare Workers AI.</span>`;
  const devNote = isDevHost ? `<br><br><span style="display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;background:rgba(255,193,7,0.12);border:1px solid rgba(255,193,7,0.35);color:#ffd54f;font-size:12px;">⚠️ You are on the dev/staging environment.</span>` : "";
  const welcomeHtml = visitorName
    ? `Welcome back, ${escapeHtml(visitorName)}. I’m Scout${devLabel}, Bradley’s assistant. Ask about his projects, AWS experience, CIRIS work, target roles, risks, or contact details and I’ll keep the thread coherent.${freeNote}${devNote}`
    : `Hi, I’m Scout${devLabel}, Bradley’s recruiter assistant. What should I call you for this session? A first name is enough, and then I’ll keep the conversation personal and coherent.${freeNote}${devNote}`;
  typeNewBotMessage(welcomeHtml);

  console.log("ProjectHub loaded!");
}

// Run the chat widget once the DOM is ready.
// Expose the initializer globally so embedders can call it explicitly after
// dynamically injecting the script, and guard against duplicate initialization.
function initProjectHub() {
  if (typeof window !== "undefined") {
    if (window.__projectHubInitialized || window.__projectHubInitializing) return;
    window.__projectHubInitializing = true;
  }
  const initialization = {};
  let controller;
  try {
    controller = new AbortController();
    initialization.signal = controller.signal;
    setupChatUI(projects, codePens, suggestions, handleQuery, fetchAllGitHubData, initialization);
    if (typeof window !== "undefined") window.__projectHubInitialized = true;
  } catch (error) {
    if (typeof window !== "undefined") window.__projectHubInitialized = false;
    controller?.abort();
    initialization.chatDiv?.remove();
    initialization.style?.remove();
    console.error("Error initializing ProjectHub:", error);
  } finally {
    if (typeof window !== "undefined") window.__projectHubInitializing = false;
  }
}

if (typeof window !== "undefined") {
  window.initProjectHub = initProjectHub;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initProjectHub);
} else {
  initProjectHub();
}
