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
