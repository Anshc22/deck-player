  // ═══ Optional AI (your own key, OpenAI-compatible endpoint) ═══
  // Long-video recaps with seekable timestamps, comment sentiment, vertical
  // reframe picks, and quizzes — all from transcripts/comments you already
  // have. No key, no calls: everything degrades to a setup prompt.
  // No Deck server is involved; the key stays in your localStorage.
  function aiGet(k, d) { try { if (k === 'key' && typeof aiVaultCache !== 'undefined' && aiVaultCache && aiVaultCache.loaded) return aiVaultCache.key || d; const v = localStorage.getItem('deck_ai_' + k); return v == null ? d : v; } catch (e) { return d; } }
  // Providers Settings ▸ AI offers. All but Anthropic speak OpenAI
  // chat/completions at `base`; Anthropic goes through its Messages API.
  // keyGroup: providers sharing one account key. noKey: local servers.
  // models: offered when the provider has no list endpoint (or it fails).
  // An endpoint containing YOUR-… must be edited before use.
  const AI_PROVIDERS = [
    { id: 'openai', name: 'OpenAI', group: 'Major labs', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keyUrl: 'https://platform.openai.com/api-keys' },
    { id: 'anthropic', name: 'Anthropic (Claude)', group: 'Major labs', base: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1'], keyUrl: 'https://console.anthropic.com/settings/keys' },
    { id: 'gemini', name: 'Google Gemini', group: 'Major labs', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey' },
    { id: 'xai', name: 'xAI (Grok)', group: 'Major labs', base: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai' },
    { id: 'mistral', name: 'Mistral AI', group: 'Major labs', base: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys' },
    { id: 'deepseek', name: 'DeepSeek', group: 'Major labs', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', keyUrl: 'https://platform.deepseek.com/api_keys' },
    { id: 'meta', name: 'Meta Llama API', group: 'Major labs', base: 'https://api.llama.com/compat/v1', keyUrl: 'https://llama.developer.meta.com' },
    { id: 'cohere', name: 'Cohere', group: 'Major labs', base: 'https://api.cohere.ai/compatibility/v1', model: 'command-a-03-2025', models: ['command-a-03-2025', 'command-r-plus-08-2024', 'command-r-08-2024', 'command-r7b-12-2024'], keyUrl: 'https://dashboard.cohere.com/api-keys' },
    { id: 'ai21', name: 'AI21 (Jamba)', group: 'Major labs', base: 'https://api.ai21.com/studio/v1', models: ['jamba-large', 'jamba-mini'], keyUrl: 'https://studio.ai21.com/account/api-key' },
    { id: 'perplexity', name: 'Perplexity (Sonar)', group: 'Major labs', base: 'https://api.perplexity.ai', model: 'sonar', models: ['sonar', 'sonar-pro', 'sonar-reasoning-pro', 'sonar-deep-research'], keyUrl: 'https://www.perplexity.ai/settings/api' },
    { id: 'moonshot', name: 'Moonshot (Kimi)', group: 'Asia', base: 'https://api.moonshot.ai/v1', keyUrl: 'https://platform.moonshot.ai/console/api-keys' },
    { id: 'zai', name: 'Z.ai (GLM)', group: 'Asia', base: 'https://api.z.ai/api/paas/v4', keyUrl: 'https://z.ai/manage-apikey/apikey-list' },
    { id: 'qwen', name: 'Alibaba Qwen (DashScope)', group: 'Asia', base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', keyUrl: 'https://modelstudio.console.alibabacloud.com/' },
    { id: 'minimax', name: 'MiniMax', group: 'Asia', base: 'https://api.minimax.io/v1', models: ['MiniMax-M2', 'MiniMax-M1', 'MiniMax-Text-01'], keyUrl: 'https://www.minimax.io/platform/user-center/basic-information/interface-key' },
    { id: 'groq', name: 'Groq', group: 'Fast inference & hosting', base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
    { id: 'cerebras', name: 'Cerebras', group: 'Fast inference & hosting', base: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai' },
    { id: 'sambanova', name: 'SambaNova', group: 'Fast inference & hosting', base: 'https://api.sambanova.ai/v1', keyUrl: 'https://cloud.sambanova.ai/apis' },
    { id: 'together', name: 'Together AI', group: 'Fast inference & hosting', base: 'https://api.together.xyz/v1', keyUrl: 'https://api.together.ai/settings/api-keys' },
    { id: 'fireworks', name: 'Fireworks AI', group: 'Fast inference & hosting', base: 'https://api.fireworks.ai/inference/v1', keyUrl: 'https://fireworks.ai/account/api-keys' },
    { id: 'deepinfra', name: 'DeepInfra', group: 'Fast inference & hosting', base: 'https://api.deepinfra.com/v1/openai', keyUrl: 'https://deepinfra.com/dash/api_keys' },
    { id: 'nebius', name: 'Nebius AI Studio', group: 'Fast inference & hosting', base: 'https://api.studio.nebius.com/v1', keyUrl: 'https://studio.nebius.com/settings/api-keys' },
    { id: 'hyperbolic', name: 'Hyperbolic', group: 'Fast inference & hosting', base: 'https://api.hyperbolic.xyz/v1', keyUrl: 'https://app.hyperbolic.xyz/settings' },
    { id: 'novita', name: 'Novita AI', group: 'Fast inference & hosting', base: 'https://api.novita.ai/v3/openai', keyUrl: 'https://novita.ai/settings/key-management' },
    { id: 'nvidia', name: 'NVIDIA NIM', group: 'Fast inference & hosting', base: 'https://integrate.api.nvidia.com/v1', keyUrl: 'https://build.nvidia.com/settings/api-keys' },
    { id: 'featherless', name: 'Featherless', group: 'Fast inference & hosting', base: 'https://api.featherless.ai/v1', keyUrl: 'https://featherless.ai/account/api-keys' },
    { id: 'chutes', name: 'Chutes', group: 'Fast inference & hosting', base: 'https://llm.chutes.ai/v1', keyUrl: 'https://chutes.ai/app/api' },
    { id: 'venice', name: 'Venice AI', group: 'Fast inference & hosting', base: 'https://api.venice.ai/api/v1', keyUrl: 'https://venice.ai/settings/api' },
    { id: 'huggingface', name: 'Hugging Face (Inference Providers)', group: 'Fast inference & hosting', base: 'https://router.huggingface.co/v1', keyUrl: 'https://huggingface.co/settings/tokens' },
    { id: 'openrouter', name: 'OpenRouter', group: 'Gateways', base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', hint: 'One key for every model OpenRouter routes. Model ids look like "anthropic/claude-sonnet-4.5"; the list shows which ones take reasoning effort.' },
    { id: 'vercel', name: 'Vercel AI Gateway', group: 'Gateways', base: 'https://ai-gateway.vercel.sh/v1', keyUrl: 'https://vercel.com/dashboard/ai-gateway' },
    { id: 'github', name: 'GitHub Models', group: 'Gateways', base: 'https://models.github.ai/inference', modelsUrl: 'https://models.github.ai/catalog/models', model: 'openai/gpt-4.1-mini', keyUrl: 'https://github.com/settings/personal-access-tokens', hint: 'Use a GitHub token with the models:read permission.' },
    { id: 'opencode-go', name: 'OpenCode Go', group: 'Gateways', base: 'https://opencode.ai/zen/go/v1', keyGroup: 'opencode', keyUrl: 'https://opencode.ai/auth' },
    { id: 'opencode-free', name: 'OpenCode Zen (free models)', group: 'Gateways', base: 'https://opencode.ai/zen/v1', model: 'muse-spark-1.3-contributor-free', keyGroup: 'opencode', keyUrl: 'https://opencode.ai/auth' },
    { id: 'azure', name: 'Azure OpenAI / AI Foundry', group: 'Cloud platforms', base: 'https://YOUR-RESOURCE.openai.azure.com/openai/v1', keyUrl: 'https://portal.azure.com', hint: 'Put your resource name in the endpoint. Model = your deployment name.' },
    { id: 'bedrock', name: 'Amazon Bedrock', group: 'Cloud platforms', base: 'https://bedrock-runtime.us-west-2.amazonaws.com/openai/v1', models: ['openai.gpt-oss-120b-1:0', 'openai.gpt-oss-20b-1:0'], keyUrl: 'https://console.aws.amazon.com/bedrock/home#/api-keys', hint: 'Bedrock API key. Change the region in the endpoint if needed.' },
    { id: 'vertex', name: 'Google Vertex AI', group: 'Cloud platforms', base: 'https://aiplatform.googleapis.com/v1/projects/YOUR-PROJECT/locations/global/endpoints/openapi', models: ['google/gemini-2.5-flash', 'google/gemini-2.5-pro'], keyUrl: 'https://console.cloud.google.com/apis/credentials', hint: 'Needs an OAuth access token (gcloud auth print-access-token); it expires after an hour.' },
    { id: 'cloudflare', name: 'Cloudflare Workers AI', group: 'Cloud platforms', base: 'https://api.cloudflare.com/client/v4/accounts/YOUR-ACCOUNT-ID/ai/v1', models: ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/openai/gpt-oss-120b', '@cf/qwen/qwen3-30b-a3b-fp8'], keyUrl: 'https://dash.cloudflare.com/profile/api-tokens', hint: 'Put your account ID in the endpoint; the key is an API token with Workers AI access.' },
    { id: 'ollama', name: 'Ollama', group: 'Local (no key)', base: 'http://localhost:11434/v1', noKey: true, keyUrl: 'https://ollama.com/download' },
    { id: 'lmstudio', name: 'LM Studio', group: 'Local (no key)', base: 'http://localhost:1234/v1', noKey: true, keyUrl: 'https://lmstudio.ai' },
    { id: 'jan', name: 'Jan', group: 'Local (no key)', base: 'http://localhost:1337/v1', noKey: true, keyUrl: 'https://jan.ai' },
    { id: 'llamacpp', name: 'llama.cpp / LocalAI', group: 'Local (no key)', base: 'http://localhost:8080/v1', noKey: true },
    { id: 'vllm', name: 'vLLM', group: 'Local (no key)', base: 'http://localhost:8000/v1', noKey: true },
    { id: 'litellm', name: 'LiteLLM proxy', group: 'Local (no key)', base: 'http://localhost:4000/v1', noKey: true, hint: 'Add the proxy key if you set one.' },
    { id: 'custom', name: 'Custom (OpenAI-compatible)', group: 'Other', base: '' }
  ];
  function aiProviderById(id) { return AI_PROVIDERS.find(p => p.id === id) || null; }
  // Which provider a base URL belongs to (older installs stored only the URL).
  function aiProviderForBase(base) {
    const b = String(base || '').trim().replace(/\/+$/, '').toLowerCase();
    if (!b) return 'openai';
    const hit = AI_PROVIDERS.find(p => p.base && p.base.toLowerCase() === b);
    if (hit) return hit.id;
    try {
      const h = new URL(b).hostname;
      if (/\.openai\.azure\.com$|\.services\.ai\.azure\.com$/.test(h)) return 'azure';
      if (/^bedrock-runtime\./.test(h)) return 'bedrock';
      if (/aiplatform\.googleapis\.com$/.test(h)) return 'vertex';
      if (/(^|\.)anthropic\.com$/.test(h)) return 'anthropic';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:71', e); }
    return 'custom';
  }
  function aiProviderId() {
    const id = aiGet('provider', '');
    return aiProviderById(id) ? id : aiProviderForBase(aiGet('base', ''));
  }
  function aiLocalBase(base) { return /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(String(base || '')); }
  // Wire protocol + auth follow the endpoint, so a hand-edited URL still works.
  function aiProtocol(base) { try { return /(^|\.)anthropic\.com$/i.test(new URL(base).hostname) ? 'anthropic' : 'openai'; } catch (e) { return 'openai'; } }
  function aiAuth(base, key) {
    let host = '';
    try { host = new URL(base).hostname.toLowerCase(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:83', e); }
    if (aiProtocol(base) === 'anthropic') return { key: '', headers: Object.assign({ 'anthropic-version': '2023-06-01' }, key ? { 'x-api-key': key } : {}) };
    if (/\.openai\.azure\.com$|\.services\.ai\.azure\.com$|\.cognitiveservices\.azure\.com$/.test(host)) return { key: '', headers: key ? { 'api-key': key } : {} };
    const headers = {};
    if (/(^|\.)openrouter\.ai$/.test(host)) { headers['HTTP-Referer'] = 'https://deck.local'; headers['X-Title'] = 'Deck'; }
    return { key, headers };
  }
  // Local servers ignore the key, so they count as configured without one.
  function aiKey() {
    const k = (aiGet('key', '') || '').trim();
    if (k) return k;
    try { return aiLocalBase(aiBase()) ? 'local' : ''; } catch (e) { return ''; }
  }
  function aiBase() { return (aiGet('base', '') || 'https://api.openai.com/v1').trim().replace(/\/+$/, ''); }
  function aiOpenCodeBase(base) { return /^https:\/\/opencode\.ai\/(?:zen|inference)\/(?:go\/)?v1\/?$/i.test(base); }
  // OpenRouter speaks one unified reasoning shape (reasoning.effort) for every
  // model behind it, and its model list reports the efforts each model takes.
  // The provider id counts too: a proxy or self-hosted gateway can sit on
  // another host while still speaking OpenRouter's rules.
  function aiOpenRouterRoute(route) {
    try {
      if (route && route.provider === 'openrouter') return true;
      const b = String((route && route.base) || aiBase() || '');
      return /(^|\.)openrouter\.ai$/i.test(new URL(b).hostname);
    } catch (e) { return false; }
  }
  // Reasoning metadata per model id, read from a provider's model list.
  const AI_MODEL_REASONING = new Map();
  function aiModelReasoning(model) { return AI_MODEL_REASONING.get(String(model || '')) || null; }
  function aiModelReasoningStore(entries) {
    try {
      if (!entries || typeof entries.forEach !== 'function') return;
      entries.forEach((meta, id) => { if (id && meta) AI_MODEL_REASONING.set(String(id), meta); });
      while (AI_MODEL_REASONING.size > 400) AI_MODEL_REASONING.delete(AI_MODEL_REASONING.keys().next().value);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:reasoning-store', e); }
  }
  function aiFreeModel(model) { return /-free$/.test(model) || model === 'big-pickle'; }
  function aiStructuredModel(model) { return /^jev-/.test(model); }
  function aiModel() {
    const prov = aiProviderById(aiProviderId());
    const model = (aiGet('model', '') || (prov && prov.model) || 'gpt-4o-mini').trim();
    return aiOpenCodeBase(aiBase()) ? model.replace(/^opencode(?:-go)?\//, '') : model;
  }
  // Reasoning effort: '' = the model's default. Sent as reasoning_effort on
  // OpenAI-compatible chat endpoints, reasoning.effort on Responses, and
  // thinking + output_config.effort on Anthropic. Endpoints that reject the
  // parameter are retried without it, so unsupported models keep working.
  const AI_REASON_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
  function aiReasonEffort() {
    try {
      const v = (localStorage.getItem('deck_ai_reason') || '').trim().toLowerCase();
      return AI_REASON_LEVELS.indexOf(v) >= 0 ? v : '';
    } catch (e) { return ''; }
  }
  // Best-effort capability detection for the Settings hint. yes / no / unknown.
  function aiReasonSupport(model, base) {
    try {
      const raw = String(model == null ? aiModel() : model);
      const m = raw.toLowerCase();
      const b = String(base == null ? aiBase() : base).toLowerCase();
      if (!m || !b) return 'unknown';
      if (/opencode\.ai/.test(b)) return /^(?:muse-spark-|gpt-5|gpt-6|gpt-7|grok-|o[1-9])/.test(m) ? 'yes' : 'unknown';
      if (/(^|\.)openrouter\.ai$/.test(b)) {
        const meta = aiModelReasoning(raw);
        if (!meta) return 'unknown';
        return Array.isArray(meta.supported) && meta.supported.length ? 'yes' : 'no';
      }
      if (/api\.openai\.com|openai\.azure\.com|cognitiveservices\.azure\.com/.test(b)) return /^(?:o[1-9]|gpt-5|gpt-6|gpt-7)/.test(m) ? 'yes' : 'no';
      if (/anthropic\.com/.test(b)) return /^claude-(?:3[-.]?7|[4-9])/.test(m) ? 'yes' : 'unknown';
      if (/generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com/.test(b)) return /gemini-(?:2\.5|[3-9])/.test(m) ? 'yes' : 'unknown';
      if (/api\.x\.ai/.test(b)) return /^grok-(?:3|4|5)/.test(m) ? 'yes' : 'unknown';
      if (/api\.deepseek\.com/.test(b)) return /reasoner/.test(m) ? 'yes' : 'no';
      return 'unknown';
    } catch (e) { return 'unknown'; }
  }
  // Reasoning tokens count against the output budget: a short reply (the
  // Settings test asks for 64 tokens) is consumed entirely by thinking and
  // comes back empty. Add headroom for the chosen effort, capped so endpoints
  // with smaller output limits still accept it (they're retried bare anyway).
  const AI_REASON_ROOM = { minimal: 512, low: 2048, medium: 4096, high: 8192, xhigh: 12288 };
  function aiReasonBudget(maxTokens, effort) {
    const base = Math.max(16, maxTokens || 1200);
    const room = AI_REASON_ROOM[effort] || 0;
    return room ? Math.min(Math.max(base, 16384), base + room) : base;
  }
  // Request errors that mean "drop this optional field and retry".
  function aiRejects(r, re) {
    return !!r && !r.ok && r.status === 400 && re.test(String((r.text || '') + ' ' + String((r.json && r.json.error && r.json.error.message) || '')));
  }
  // Normalize levels some endpoints don't know (OpenAI-style only has
  // minimal..high; OpenCode's Go shows high when no effort is sent).
  function aiReasonWire(effort, base=aiRequestBase()) {
    if (!effort) return '';
    try {
      const b = base.toLowerCase();
      if (/opencode\.ai/.test(b)) return effort === 'none' ? 'minimal' : effort === 'xhigh' ? 'high' : effort;
      if (/api\.openai\.com|openai\.azure\.com|cognitiveservices\.azure\.com/.test(b)) return effort === 'xhigh' ? 'high' : effort;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:aiReasonWire', e); }
    return effort;
  }
  // A model that reports its efforts gets the closest one it actually takes,
  // so a saved "Extra high" does not turn into a rejected request.
  function aiReasonClamp(model, effort) {
    const want = String(effort || '').trim();
    if (!want) return '';
    const meta = aiModelReasoning(model);
    const supported = meta && Array.isArray(meta.supported) ? meta.supported.filter(x => typeof x === 'string' && x) : [];
    if (!supported.length) return want;
    if (supported.includes(want)) return want;
    if (want === 'none') return meta && meta.mandatory ? (supported[0] || want) : 'none';
    const ladder = AI_REASON_LEVELS.filter(level => level !== 'none');
    const at = ladder.indexOf(want);
    for (let i = at - 1; i >= 0; i--) if (supported.includes(ladder[i])) return ladder[i];
    return supported.includes('none') ? 'none' : (supported[0] || want);
  }
  function aiRequestBase() {
    const base = aiBase();
    return aiOpenCodeBase(base) && aiFreeModel(aiModel()) ? base.replace('/go/v1', '/v1') : base;
  }
  // "Model configured" = the user actually picked one in Settings (the
  // aiModel() fallback above must not count — auto-chapters stay off until
  // the AI section is genuinely set up).
  function aiModelConfigured() { try { return !!(((typeof deckPrefGet === 'function' ? deckPrefGet('deck_ai_model') : localStorage.getItem('deck_ai_model')) || '').trim()); } catch (e) { return false; } }
  // Auto-create AI chapters when YouTube has none. Default off.
  function aiAutoChap() { try { return localStorage.getItem('deck_ai_autochap') === '1'; } catch (e) { return false; } }
  // Chapter length is a preference, never a reason to discard a topic shift.
  // Keep the existing storage keys so saved percentage/minute choices survive.
  function deckChapterMinCfg() {
    const num = (k, d, lo, hi) => { const v = parseFloat(localStorage.getItem(k)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    const mode = localStorage.getItem('deck_ai_chap_min_mode');
    return { mode: ['percent','minutes'].includes(mode) ? mode : 'topics', pct: num('deck_ai_chap_min_pct', 15, 1, 50), mins: num('deck_ai_chap_min_mins', 3, 0.5, 60) };
  }
  function deckChapterMinSec(duration) {
    const c = deckChapterMinCfg();
    return c.mode === 'minutes' ? c.mins * 60 : c.mode === 'percent' && duration > 0 ? duration * c.pct / 100 : 0;
  }
  // Legacy name used by saved transcript chapters: normalize only. Short
  // topics and a short closing chapter must retain their own markers.
  function deckChapterEnforceMin(list, duration) {
    return (list || []).filter(c => c && Number.isFinite(c.t) && c.t >= 0 && (!(duration > 0) || c.t < duration)).slice().sort((a,b) => a.t - b.t).filter((c,i,a) => !i || c.t !== a[i-1].t);
  }
  // "Preferred AI chapter length" groups closely related topics into chapters
  // of about that length. The model's topic list stays the evidence; only the
  // boundaries that fall short of the preference are folded into the chapter
  // before them, so a percent/minute choice visibly changes the result.
  // Topics-only (the default) keeps every topic boundary untouched.
  function deckChapterMergeToTarget(list, duration) {
    const target = deckChapterMinSec(duration);
    const rows = Array.isArray(list) ? list.filter(c => c && Number.isFinite(c.t)).slice().sort((a, b) => a.t - b.t) : [];
    if (!(target > 0) || rows.length < 2) return rows;
    const out = [];
    for (let k = 0; k < rows.length; k++) {
      const c = rows[k], last = out[out.length - 1], gap = last ? c.t - last.t : Infinity, tail = k === rows.length - 1;
      // Keep the closing topic unless it is a trivial tail of the previous one.
      if (last && gap < target && !(tail && gap >= target * 0.25)) continue;
      out.push(c);
    }
    return out;
  }
  // Prompt wording so the model aims for the preferred length before the
  // merge pass enforces it.
  function deckChapterMinHint(duration) {
    const min = deckChapterMinSec(duration);
    if (!min) return '';
    const len = min >= 60 ? Math.round(min / 6) / 10 + ' minutes' : Math.round(min) + ' seconds';
    return ' Aim for chapters about ' + len + ' long: keep closely related points together until a chapter reaches about that length, and start a new chapter at a clear change of topic. A genuinely different topic still gets its own chapter, and the closing topic always gets one.';
  }
  // OpenCode Go/Zen route on a stable per-conversation session id sent as
  // x-opencode-session (missing header = HTTP 400 MissingSessionID). One
  // stable id per install; Deck's AI calls are one-shot, not chats.
  function aiSessionId() {
    try {
      let id = localStorage.getItem('deck_ai_session') || '';
      if (!/^[0-9a-f-]{8,60}$/i.test(id)) {
        id = ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) =>
          (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & 15) >> (c / 4)).toString(16));
        localStorage.setItem('deck_ai_session', id);
      }
      return id;
    } catch (e) { return 'deck-' + Date.now().toString(36); }
  }
  function aiExtraHeaders(base=aiBase()) {
    try {
      if (base.indexOf('opencode.ai') >= 0) return { 'x-opencode-session': aiSessionId() };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:132', e); }
    return null;
  }
  // Key + headers for a request to `base`: provider auth, then extras.
  function aiRequestAuth(base, key) {
    const a = aiAuth(base, key);
    return { key: a.key, headers: Object.assign({}, a.headers, aiExtraHeaders(base) || {}) };
  }
  // Endpoint format belongs to a model as well as its base URL: OpenCode
  // serves Muse Spark via Responses and its other free models via Chat.
  // Most providers speak
  // OpenAI chat/completions, but some (e.g. OpenCode Go for certain models)
  // only serve the /responses shape — detected once, then reused.
  function aiFormatGet(route) {
    try {
      const m = JSON.parse(localStorage.getItem('deck_ai_format') || '{}') || {};
      const base=route?.base||aiRequestBase(),model=route?.model||aiModel(),saved = m[base + '|' + model];
      if (saved) return saved;
      if (aiOpenCodeBase(base)) return /^(?:muse-spark-|gpt-|grok-)/.test(model) ? 'responses' : 'chat';
      return '';
    } catch (e) { return ''; }
  }
  function aiFormatPut(f, route) {
    try {
      const m = JSON.parse(localStorage.getItem('deck_ai_format') || '{}') || {};
      m[(route?.base||aiRequestBase()) + '|' + (route?.model||aiModel())] = f;
      localStorage.setItem('deck_ai_format', JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:159', e); }
  }
  function aiExtractText(j) {
    try {
      const c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (c) return String(c);
      const out = j && j.output;
      if (Array.isArray(out)) {
        for (const item of out) {
          if (item && item.type === 'message' && Array.isArray(item.content)) {
            for (const part of item.content) {
              if (part && (part.type === 'output_text' || part.type === 'text') && part.text) return String(part.text);
            }
          }
        }
      }
      if (j && typeof j.output_text === 'string' && j.output_text) return String(j.output_text);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:176', e); }
    return '';
  }
  // A reasoning model can spend the whole output budget thinking and stop
  // before it writes the answer. Treat that as a retryable incomplete reply,
  // not as a valid (but useless) answer.
  function aiReplyTruncated(j) {
    try {
      if (!j) return false;
      if (String(j.status || '').toLowerCase() === 'incomplete') return true;
      if (j.incomplete_details) return true;
      const ch = j.choices && j.choices[0];
      return !!(ch && (ch.finish_reason === 'length' || ch.finish_reason === 'max_tokens'));
    } catch (e) { return false; }
  }
  function aiIsFormatError(r) {
    try {
      const t = String((r && r.text) || '') + ' ' + String((r && r.json && r.json.error && r.json.error.message) || '');
      if (/not supported for format|oa-compat|unsupported model|does not support/i.test(t)) return true;
      if (r && (r.status === 404 || r.status === 405) && /chat\/completions|responses/i.test(String((r && r.text) || ''))) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:184', e); }
    return false;
  }
  function aiUsageContext(options={}) {
    const caller=(new Error().stack||'').split('\n').slice(2).map(line=>(line.match(/at (?:async )?([\w.$]+)/)||[])[1]).find(name=>name&&!/aiChat|aiComplete|aiUsageContext/.test(name));
    return {operation:crypto.randomUUID(),feature:window.DeckAiUsage.feature(options.feature||caller||'AI tool').label,timeoutMs:options.timeoutMs,reasoning:options.reasoning||'',images:Array.isArray(options.images)?options.images.filter(u=>typeof u==='string'&&u).slice(0,8):undefined};
  }
  function aiRouteSnapshot(choice={}) {
    const provider=choice.provider||aiProviderId(),definition=aiProviderById(provider);
    if(!definition)throw Error('The selected AI provider is unavailable. Review Model routing.');
    const active=provider===aiProviderId(),vault=aiRoutingRead('deck_ai_vault_v1',{}),saved=vault.prov?.[provider]||{};
    let base=active?aiBase():String(saved.base||definition.base||'').trim().replace(/\/+$/,'');
    let model=choice.model||(active?aiModel():saved.model||definition.model||'');
    const key=active?aiKey():vault.keys?.[definition.keyGroup||provider]||(aiLocalBase(base)?'local':'');
    if(!model)throw Error('Choose a model for '+definition.name+' in Model routing.');
    if(!/^https?:\/\//i.test(base)||/YOUR-/.test(base))throw Error('Configure the endpoint for '+definition.name+' in AI settings.');
    if(!key)throw Error('Save a key for '+definition.name+' in AI settings first.');
    if(aiOpenCodeBase(base)){model=model.replace(/^opencode(?:-go)?\//,'');if(aiFreeModel(model))base=base.replace('/go/v1','/v1');}
    return Object.freeze({provider,base,model,key,reasoning:choice.policy==='economy'?'minimal':choice.policy==='quality'?'high':aiReasonEffort()});
  }
  async function aiPost(path, body, usage) {
    const route=usage?.route||aiRouteSnapshot(),{route:privateRoute,images:privateImages,...publicUsage}=usage||{};
    const auth = aiRequestAuth(route.base, route.key);
    const key = auth.key, headers = auth.headers;
    let r;
    try {
      if (window.deck && window.deck.aiFetch) {
        r = await window.deck.aiFetch({ url: route.base + path, key, method: 'POST', body: JSON.stringify(body), headers,timeoutMs:usage?.timeoutMs,usage:{...publicUsage,provider:route.provider,reasoning:usage?.reasoning||route.reasoning} });
      } else {
        const hh = Object.assign({ 'Content-Type': 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}, headers);
        const rw = await fetch(route.base + path, { method: 'POST', headers: hh, body: JSON.stringify(body) });
        const text = await rw.text().catch(() => '');
        let json = null;
        try { json = JSON.parse(text); } catch (_) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:201', _); }
        r = { ok: rw.ok, status: rw.status, text, json };
      }
    } catch (e) { throw new Error(String((e && e.message) || e).slice(0, 140)); }
    return r;
  }
  function aiHttpError(r) {
    const body = String((r && r.text) || (r && r.error) || '').slice(0, 140);
    if (r && r.status === 401) return 'Key rejected (HTTP 401). ' + body;
    if (r && r.status === 403) return 'Forbidden (HTTP 403). ' + body;
    if (r && r.status === 404) return 'Not found (HTTP 404) — wrong endpoint? ' + body;
    if (r && r.status === 429) return 'Rate-limited (HTTP 429). ' + body;
    if (r && r.status) return 'HTTP ' + r.status + '. ' + body;
    return body || 'network failed — offline?';
  }
  // ——— Vision context: thumbnails and channel art ———
  // Opt-out via Settings ▸ AI. If a model rejects image input once, the rest of
  // the session falls back to text-only instead of failing every request.
  const AI_IMG_CACHE = new Map();
  const aiVisionOffModels = new Set();
  function aiVisionModelKey(usage) {
    const r = usage && usage.route;
    return String((r && r.base) || aiBase() || '') + '|' + String((r && r.model) || aiModel() || '');
  }
  function aiVisionOn() {
    try { return localStorage.getItem('deck_ai_vision') !== '0'; } catch (e) { return true; }
  }
  async function aiImageData(url) {
    const u = String(url || '');
    if (!u) return '';
    if (/^data:image\//i.test(u)) return u;
    if (!/^https?:\/\//i.test(u)) return '';
    const hit = AI_IMG_CACHE.get(u);
    if (hit && Date.now() - hit.at < 30 * 60000) return hit.data;
    try {
      if (!window.deck || !window.deck.aiImage) return '';
      const r = await window.deck.aiImage({ url: u });
      if (r && r.ok && /^data:image\//i.test(r.data || '')) {
        AI_IMG_CACHE.set(u, { data: r.data, at: Date.now() });
        while (AI_IMG_CACHE.size > 80) AI_IMG_CACHE.delete(AI_IMG_CACHE.keys().next().value);
        return r.data;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:image', e); }
    return '';
  }
  async function aiAttachImages(messages, urls) {
    const list = Array.isArray(urls) ? urls.slice(0, 6) : [];
    if (!list.length) return messages;
    const seen = new Set(), parts = [];
    for (const u of list) {
      const data = await aiImageData(u);
      if (!data || seen.has(data)) continue;
      seen.add(data);
      parts.push({ type: 'image_url', image_url: { url: data } });
    }
    if (!parts.length) return messages;
    const out = messages.map(m => Object.assign({}, m));
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i] && out[i].role === 'user') {
        const text = Array.isArray(out[i].content)
          ? out[i].content.filter(p => p && p.type === 'text').map(p => String(p.text || '')).join('\n')
          : String(out[i].content == null ? '' : out[i].content);
        out[i] = { role: 'user', content: [{ type: 'text', text: text || '(images)' }].concat(parts) };
        return out;
      }
    }
    return messages;
  }
  function aiVisionError(e) {
    return /image|vision|modality|multimodal|content.?type|unsupported/i.test(String((e && e.message) || e || ''));
  }
  // Anthropic Messages API: system prompt apart, strictly alternating turns.
  async function aiAnthropicComplete(messages, maxTokens, usage) {
    const route=usage.route||aiRouteSnapshot();
    const system = messages.filter(m => m && m.role === 'system').map(m => String(m.content || '')).join('\n\n');
    const blocksOf = (content) => {
      if (!Array.isArray(content)) return [{ type: 'text', text: String(content == null ? '' : content) }];
      return content.map((part) => {
        if (part && part.type === 'image_url') {
          const url = String((part.image_url && part.image_url.url) || '');
          const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(url);
          if (m) return { type: 'image', source: { type: 'base64', media_type: m[1].toLowerCase(), data: m[2] } };
          return { type: 'text', text: '[image: ' + url.slice(0, 200) + ']' };
        }
        return { type: 'text', text: String((part && part.text) || '') };
      }).filter(p => p.type !== 'text' || p.text);
    };
    const turns = [];
    messages.filter(m => m && m.role !== 'system').forEach((m) => {
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      const blocks = blocksOf(m.content);
      const last = turns[turns.length - 1];
      if (last && last.role === role) last.content.push(...blocks);
      else turns.push({ role, content: blocks });
    });
    if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', content: [{ type: 'text', text: '(start)' }] });
    const body = { model: route.model, max_tokens: Math.max(16, maxTokens || 1200), messages: turns };
    if (system) body.system = system;
    const effort = usage.reasoning || route.reasoning;
    if (effort && effort !== 'none') {
      // Adaptive thinking plus an explicit effort; temperature must stay at
      // its default while thinking is on.
      body.thinking = { type: 'adaptive' };
      body.output_config = { effort: effort === 'minimal' ? 'low' : effort };
      body.max_tokens = aiReasonBudget(maxTokens, effort);
    } else {
      body.temperature = 0.3;
    }
    let r = await aiPost('/messages', body, usage);
    if (body.max_tokens !== Math.max(16, maxTokens || 1200) && aiRejects(r, /max_tokens/i)) { body.max_tokens = Math.max(16, maxTokens || 1200); r = await aiPost('/messages', body, usage); }
    // Older models / endpoints reject the thinking or effort fields.
    if (!r.ok && r.status === 400 && body.output_config && /thinking|effort|output_config/i.test(String(r.text || ''))) {
      delete body.thinking; delete body.output_config; body.temperature = 0.3; body.max_tokens = Math.max(16, maxTokens || 1200);
      r = await aiPost('/messages', body, usage);
    }
    // Some models only accept their default sampling settings.
    if (!r.ok && r.status === 400 && /temperature/i.test(String(r.text || ''))) { delete body.temperature; r = await aiPost('/messages', body, usage); }
    if (!r.ok) throw new Error(aiHttpError(r));
    const parts = (r.json && Array.isArray(r.json.content)) ? r.json.content : [];
    const text = parts.filter(p => p && p.type === 'text' && p.text).map(p => p.text).join('');
    if (!text) throw new Error(r.json && r.json.stop_reason === 'refusal' ? 'the model declined' : 'empty reply');
    return text;
  }
  async function aiCompleteOnce(messages, maxTokens, usage=aiUsageContext()) {
    const hasImageParts = messages.some(m => Array.isArray(m.content) && m.content.some(p => p && p.type === 'image_url'));
    const route=usage.route||aiRouteSnapshot();
    usage={...usage,route};
    if (aiProtocol(route.base) === 'anthropic') return aiAnthropicComplete(messages, maxTokens, usage);
    if (aiOpenCodeBase(route.base) && aiStructuredModel(route.model)) throw new Error('Jev returns structured decisions, not text generation. Pick another free model for Deck AI tools.');
    const fmt = aiFormatGet(route);
    // A per-feature override lets long structured jobs choose a lean effort
    // without changing the viewer's global preference.
    const chosenEffort = aiReasonClamp(route.model, usage.reasoning || route.reasoning);
    // OpenRouter takes one reasoning shape for every model; OpenAI-style
    // endpoints take reasoning_effort. Sending the wrong one is a 400.
    const reasonField = (body, effort) => {
      if (!effort) return;
      if (aiOpenRouterRoute(route)) { body.reasoning = { effort }; delete body.reasoning_effort; }
      else { body.reasoning_effort = effort; delete body.reasoning; }
    };
    const tryChat = async () => {
      const plain = maxTokens || 1200;
      const body = { model: route.model, messages, max_tokens: plain, temperature: 0.3 };
      const effort = aiReasonWire(chosenEffort,route.base);
      if (effort) {
        reasonField(body, effort);
        // Reasoning models only accept their default temperature, and their
        // thinking shares max_tokens with the answer.
        if (effort !== 'none') { delete body.temperature; body.max_tokens = aiReasonBudget(plain, effort); }
      }
      let r = await aiPost('/chat/completions', body, usage);
      if (body.max_tokens !== plain && aiRejects(r, /max_tokens|max_completion_tokens|too large|maximum/i)) { body.max_tokens = plain; r = await aiPost('/chat/completions', body, usage); }
      // Models without reasoning support reject the field — retry bare.
      if ((body.reasoning_effort || body.reasoning) && aiRejects(r, /reasoning/i)) {
        delete body.reasoning_effort; delete body.reasoning; body.max_tokens = plain; body.temperature = 0.3;
        r = await aiPost('/chat/completions', body, usage);
      }
      // Output cut off (or consumed entirely by reasoning): retry lean with
      // room for the answer before failing the whole feature.
      if (r.ok && (aiReplyTruncated(r.json) || !aiExtractText(r.json)) && (body.reasoning_effort || body.reasoning) && effort !== 'minimal') {
        reasonField(body, 'minimal');
        body.max_tokens = Math.max(plain, 8192);
        r = await aiPost('/chat/completions', body, usage);
      }
      if (body.temperature != null && aiRejects(r, /temperature/i)) { delete body.temperature; r = await aiPost('/chat/completions', body, usage); }
      if (!r.ok) {
        const err = new Error(aiHttpError(r));
        err.aiResponse = r;
        throw err;
      }
      if (aiReplyTruncated(r.json)) throw new Error('The model ran out of output room before finishing. Retry, or lower Reasoning effort in Settings ▸ AI.');
      const text = aiExtractText(r.json);
      if (!text) throw new Error('empty reply');
      return text;
    };
    const tryResponses = async () => {
      // Thinking models burn the whole budget reasoning (Go defaults to
      // high); the chosen effort wins, and minimal keeps room for the answer.
      // Providers that reject the param get a bare retry.
      const plain = Math.max(16, maxTokens || 1200);
      const input = messages.map((m) => {
        if (!Array.isArray(m.content)) return m;
        return { role: m.role, content: m.content.map((p) => p && p.type === 'image_url'
          ? { type: 'input_image', image_url: String((p.image_url && p.image_url.url) || '') }
          : { type: 'input_text', text: String((p && p.text) || '') }) };
      });
      const body = { model: route.model, input, max_output_tokens: plain };
      const effort = aiReasonWire(chosenEffort,route.base) || (aiOpenCodeBase(route.base) ? 'minimal' : '');
      if (effort) { body.reasoning = { effort }; body.max_output_tokens = aiReasonBudget(plain, effort); }
      let r = await aiPost('/responses', body, usage);
      if (body.max_output_tokens !== plain && aiRejects(r, /max_output_tokens|too large|maximum/i)) { body.max_output_tokens = plain; r = await aiPost('/responses', body, usage); }
      if (!r.ok && body.reasoning && /reasoning/i.test(String((r.text || '') + ' ' + String((r.json && r.json.error && r.json.error.message) || '')))) {
        delete body.reasoning; body.max_output_tokens = plain;
        r = await aiPost('/responses', body, usage);
      }
      // Output cut off (or consumed entirely by reasoning): retry lean with
      // room for the answer before failing the whole feature.
      if (r.ok && (aiReplyTruncated(r.json) || !aiExtractText(r.json)) && body.reasoning && body.reasoning.effort !== 'minimal') {
        body.reasoning = { effort: 'minimal' };
        body.max_output_tokens = Math.max(plain, 8192);
        r = await aiPost('/responses', body, usage);
      }
      if (!r.ok) {
        const err = new Error(aiHttpError(r));
        err.aiResponse = r;
        throw err;
      }
      if (aiReplyTruncated(r.json)) throw new Error('The model ran out of output room before finishing. Retry, or lower Reasoning effort in Settings ▸ AI.');
      const text = aiExtractText(r.json);
      if (!text) throw new Error('empty reply');
      return text;
    };
    if (fmt === 'responses') {
      try { return await tryResponses(); }
      catch (e) { if (!e.aiResponse || !aiIsFormatError(e.aiResponse) || (hasImageParts && aiVisionError(e))) throw e; }
      const t = await tryChat();
      aiFormatPut('chat',route);
      return t;
    }
    try {
      const t = await tryChat();
      if (!fmt) aiFormatPut('chat',route);
      return t;
    } catch (e) {
      if (e.aiResponse && aiIsFormatError(e.aiResponse) && !(hasImageParts && aiVisionError(e))) {
        const t = await tryResponses();
        aiFormatPut('responses',route);
        return t;
      }
      throw e;
    }
  }
  // Attach optional artwork, retrying text-only once if the model rejects it.
  async function aiComplete(messages, maxTokens, usage=aiUsageContext()) {
    const urls = usage && Array.isArray(usage.images) ? usage.images : null;
    const vk = aiVisionModelKey(usage);
    if (!urls || !urls.length || !aiVisionOn() || aiVisionOffModels.has(vk)) return aiCompleteOnce(messages, maxTokens, usage);
    const withImages = await aiAttachImages(messages, urls);
    if (withImages === messages) return aiCompleteOnce(messages, maxTokens, usage);
    try {
      return await aiCompleteOnce(withImages, maxTokens, usage);
    } catch (e) {
      if (!aiVisionError(e)) throw e;
      aiVisionOffModels.add(vk);
      try { errorLine.textContent = 'Model has no image input — sent text only.'; } catch (_e) { deckDebugCatch('90-ai-suite', _e); }
      return aiCompleteOnce(messages, maxTokens, usage);
    }
  }
  async function aiChat(messages, maxTokens, options={}) {
    const usage=aiUsageContext(options),stamp=aiRoutingStamp(),choice=DeckWorkflowUpgrades.route(aiRoutingRead('deck_ai_routes_v1',{}),options.routeFeature||usage.feature),route=aiRouteSnapshot(choice);
    if(choice.policy!=='balanced')usage.reasoning=route.reasoning;
    const current=value=>{if(stamp!==aiRoutingStamp())throw Error('AI routing changed while this request was running. Retry using the selected route.');return value;};
    try{return current(await aiComplete(messages,maxTokens,{...usage,route}));}
    catch(error){if(!choice.fallback||!DeckWorkflowUpgrades.retryable(error))throw error;const fallback=aiRouteSnapshot();if(fallback.base===route.base&&fallback.model===route.model)throw error;return current(await aiComplete(messages,maxTokens,{...usage,route:fallback,fallback:true}));}
  }
  function aiRoutingRead(key,fallback){if(key==='deck_ai_vault_v1'&&typeof aiVaultCache!=='undefined'&&aiVaultCache&&aiVaultCache.loaded){try{return aiVaultCache.vaultJson?(JSON.parse(aiVaultCache.vaultJson)??fallback):fallback;}catch(_){return fallback;}}try{return JSON.parse(localStorage.getItem(key))??fallback;}catch(_){return fallback;}}
  function aiRoutingStamp(){const config=aiRoutingRead('deck_ai_routes_v1',null);if(!config)return '';const value=JSON.stringify(config)+'|'+aiProviderId()+'|'+aiBase()+'|'+aiModel()+'|'+JSON.stringify(aiRoutingRead('deck_ai_vault_v1',{}).prov);let hash=2166136261;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);return (hash>>>0).toString(36)+':';}
  function aiCacheGet(k) { k=aiRoutingStamp()+k;try { const m = JSON.parse(localStorage.getItem('deck_ai_cache_v1') || '{}') || {}; return m[k] || null; } catch (e) { return null; } }
  function aiCachePut(k, v) {
    k=aiRoutingStamp()+k;try {
      const m = JSON.parse(localStorage.getItem('deck_ai_cache_v1') || '{}') || {};
      m[k] = { v, ts: Date.now() };
      const ks = Object.keys(m);
      if (ks.length > 20) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 20).forEach(x => delete m[x]); }
      localStorage.setItem('deck_ai_cache_v1', JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:301', e); }
  }
  function aiNeedKey() {
    errorLine.textContent = 'AI needs your own API key — opening Settings → AI.';
    try { aiOpenSettings(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:305', e); }
    return false;
  }
  function aiVidFor(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.parsed || s.parsed.kind !== 'youtube' || !s.parsed.id) { errorLine.textContent = 'AI video tools work on YouTube videos (active slot).'; return null; }
      return { i, vid: s.parsed.id, label: (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(s.url, s.label || s.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:313', e); } return s.label || s.url; })() };
    } catch (e) { return null; }
  }
  // Video thumbnail + channel art for vision-capable models.
  function aiArtForVideo(vid) {
    try { return typeof deckAiArtFor === 'function' ? deckAiArtFor({ url: 'https://www.youtube.com/watch?v=' + vid }) : []; } catch (e) { return []; }
  }
  async function aiTranscriptText(vid, maxChars) {
    const r = await transcriptGet(vid);
    if (!r.ok) throw new Error(r.error === 'live' ? 'Livestreams have no transcript.' : 'No transcript — open Transcript and paste one first.');
    const context=typeof deckAiMediaContext==='function'?JSON.stringify(deckAiMediaContext({url:'https://www.youtube.com/watch?v='+vid},0)):'';
    const sample=typeof aiTranscriptSample==='function'?aiTranscriptSample(r.segments,maxChars||24000).text:r.segments.map(s => (s.t >= 0 ? fmtTime(s.t) + ' ' : '') + s.text).join('\n').slice(0,maxChars||24000);
    return 'Recording metadata (context only; factual claims must come from the transcript): '+context+'\nTranscript with original timestamps; […] marks omitted passages:\n'+sample;
  }
  function aiLinkifyTimes(box, slotIdx, text) {
    const esc = escHtml(text);
    return esc.replace(/(\d{1,2}:\d{2}(?::\d{2})?)/g, (m0) => {
      const parts = m0.split(':').map(Number);
      const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
      return '<button type="button" class="ai-t" data-t="' + sec + '">' + m0 + '</button>';
    });
  }
  function aiWireTimes(bd, slotIdx) {
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('.ai-t');
      if (!b) return;
      try { deckSeekSlot(slotIdx, +b.dataset.t); } catch (err) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:333', err); }
    });
  }
  function aiRecapRead(vid){
    let saved;try{saved=JSON.parse(localStorage.getItem('deck_recap_saved_v1')||'{}')?.[vid];} catch (_e) { deckDebugCatch('90-ai-suite', _e); }
    if(typeof saved?.v==='string'&&saved.v.trim())return saved;
    const legacy=aiCacheGet('recap:'+aiModel()+':'+vid);
    if(typeof legacy?.v==='string'&&legacy.v.trim()){aiRecapSave({vid},legacy.v);return legacy;}
    return null;
  }
  function aiRecapSave(t,text,model=aiModel()){
    try{let saved={};try{saved=JSON.parse(localStorage.getItem('deck_recap_saved_v1')||'{}')||{};if(typeof saved!=='object'||Array.isArray(saved))saved={};} catch (_e) { deckDebugCatch('90-ai-suite', _e); }saved[t.vid]={v:text,ts:Date.now(),model,label:t.label||t.vid};localStorage.setItem('deck_recap_saved_v1',JSON.stringify(saved));return true;}
    catch(e){deckWarn('recap-save',e);errorLine.textContent='Recap created, but could not be saved. Copy it before closing.';return false;}
  }
  const aiRecapPending=new Map();
  async function aiRecapGenerate(t){
    if(aiRecapPending.has(t.vid))return aiRecapPending.get(t.vid);
    const model=aiModel(),base=aiBase(),key=aiKey();
    const job=(async()=>{const txt=await aiTranscriptText(t.vid);if(model!==aiModel()||base!==aiBase()||key!==aiKey())throw Error('AI connection changed. Retry the recap with the selected connection.');const out=await aiChat([
      {role:'system',content:'Summarize videos tightly. Reply with a 5-8 line overview, then "Key moments" as bullets "MM:SS - one line". No preamble.'},
      {role:'user',content:'Summarize this video transcript:\n'+txt}
    ],1000,{images:aiArtForVideo(t.vid)});aiCachePut('recap:'+model+':'+t.vid,out);t.saved=aiRecapSave(t,out,model);return out;})();
    aiRecapPending.set(t.vid,job);try{return await job;}finally{aiRecapPending.delete(t.vid);}
  }
  function aiRecapBody(t,text){
    let moments=false,list=false,html='';
    const end=()=>{if(list){html+='</ul>';list=false;}};
    for(const raw of String(text).split(/\r?\n/)){
      const line=raw.trim();if(!line){end();continue;}
      if(/^(?:#{1,6}\s*)?(?:\*\*)?key moments(?:\*\*)?:?$/i.test(line)){end();moments=true;html+='<h3>Key moments</h3>';continue;}
      const bullet=/^[-*•]\s+/.test(line)||moments&&/^\d{1,2}:\d{2}/.test(line);
      if(bullet){if(!list){html+='<ul class="ai-recap-moments">';list=true;}html+='<li>'+aiLinkifyTimes(null,t.i,line.replace(/^[-*•]\s+/,''))+'</li>';}
      else{end();html+='<p>'+aiLinkifyTimes(null,t.i,line)+'</p>';}
    }
    end();return html;
  }
  function aiRecapHtml(t, text, cached, isPanel) {
    return '<h2 class="ai-recap-title">Recap · ' + escHtml(String(t.label)) + '</h2>' +
      '<p class="hint">' + (t.saved===false?'Could not save · Copy this recap before closing':cached ? 'Saved for this video' : 'Saved automatically for this video') + ' · Select a timestamp to jump.</p>' +
      '<div class="ev-list ai-out">' + aiRecapBody(t,text) + '</div>' +
      '<div class="actions"><button type="button" id="aiCopy">Copy</button>' +
      '<button type="button" id="aiRegenerate">Regenerate</button>'+
      (isPanel ? '' : '<button type="button" id="aiPop">Pop out</button><button type="button" class="primary" id="aiClose">Done</button>') + '</div>';
  }
  function aiRecapWire(bd, t, text) {
    if(bd._aiTimeClick)bd.removeEventListener('click',bd._aiTimeClick);
    bd._aiTimeClick=e=>{const b=e.target.closest('.ai-t');if(!b)return;if(slots[t.i]?.parsed?.id!==t.vid){errorLine.textContent='Open this video in its slot to use recap timestamps.';return;}deckSeekSlot(t.i,+b.dataset.t);};bd.addEventListener('click',bd._aiTimeClick);
    const regenerate=bd.querySelector('#aiRegenerate');
    if(regenerate)regenerate.onclick=async()=>{if(!aiKey()){aiNeedKey();return;}regenerate.disabled=true;regenerate.textContent='Generating…';bd._recapLoading=true;try{const out=await aiRecapGenerate(t);if(bd.isConnected){const panel=bd.classList.contains('panel-doc'),host=panel?bd:bd.querySelector(':scope > .modal');bd._recapText=out;host.innerHTML=aiRecapHtml(t,out,false,panel);aiRecapWire(bd,t,out);}}catch(e){if(bd.isConnected){errorLine.textContent='Regeneration failed. Your saved recap was kept.';regenerate.disabled=false;regenerate.textContent='Regenerate';}}finally{bd._recapLoading=false;}};
    const close = bd.querySelector('#aiClose');
    if (close) close.addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:346', e); } });
    const copy = bd.querySelector('#aiCopy');
    if (copy) copy.addEventListener('click', () => { try { if (navigator.clipboard) navigator.clipboard.writeText(text); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:348', e); } });
    const pop = bd.querySelector('#aiPop');
    if (pop) pop.addEventListener('click', () => {
      try {
        if (typeof deckOpenPanel === 'function') {
          Promise.resolve(deckOpenPanel('airecap', { slot: t.i })).then((ok) => {
            if (ok !== false) { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:354', e); } }
          }).catch(() => {});
          return;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:358', e); }
    });
  }
  async function aiRecap(i,regenerate=false) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      const hit = regenerate?null:aiRecapRead(t.vid);
      // Shared recap body for the modal AND the pop-out panel window.
      const show = (text, cached) => {
        const bd = msModal('aiModal', aiRecapHtml(t, text, cached), 'ms-modal');
        aiRecapWire(bd, t, text);
      };
      if (hit) { show(hit.v, true); return true; }
      if (!aiKey()) return aiNeedKey();
      errorLine.textContent = 'AI recap: thinking…';
      const out = await aiRecapGenerate(t);
      errorLine.textContent = '';
      if(slots[t.i]?.parsed?.id===t.vid)show(out, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('AI recap failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:386', _); } }
      return false;
    }
  }
  async function aiSentiment(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      if (!window.deck || !window.deck.ytComments) { errorLine.textContent = 'Comment reading needs the app bridge.'; return false; }
      errorLine.textContent = 'Reading comments…';
      const seen = [], texts = [];
      for (const sort of ['top', 'new']) {
        try {
          const r = await window.deck.ytComments({ videoId: t.vid, sort });
          (r && r.comments || []).forEach(c => {
            if (texts.length >= 60 || !c || !c.text) return;
            if (seen.indexOf(c.id) >= 0) return;
            seen.push(c.id);
            texts.push((c.author || '?') + ' (' + (c.likes || 0) + ' likes): ' + String(c.text).slice(0, 220));
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:407', e); }
      }
      if (!texts.length) { errorLine.textContent = 'No comments readable (disabled or rate-limited).'; return false; }
      const ck = 'sent:' + aiModel() + ':' + t.vid + ':' + texts.length;
      const hit = aiCacheGet(ck);
      const show = (text, cached) => {
        const bd = msModal('aiModal', '<h2>Comment mood · ' + escHtml(String(t.label).slice(0, 50)) + '</h2>' +
          '<p class="hint">From ' + texts.length + ' comments. ' + (cached ? '(cached)' : '') + '</p>' +
          '<div class="ev-list" style="white-space:pre-wrap;">' + escHtml(text) + '</div>' +
          '<div class="actions"><button type="button" class="primary" id="aiClose">Done</button></div>', 'ms-modal');
        bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:417', e); } });
      };
      if (hit) { show(hit.v, true); return true; }
      errorLine.textContent = 'AI sentiment: thinking…';
      const out = await aiChat([
        { role: 'system', content: 'You read video comments. Reply: "Mood: X/10" then 2-3 lines on what viewers love/hate, then the top complaint in one line.' },
        { role: 'user', content: texts.join('\n') }
      ], 600, { images: aiArtForVideo(t.vid) });
      aiCachePut(ck, out);
      errorLine.textContent = '';
      show(out, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Sentiment failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:431', _); } }
      return false;
    }
  }
  async function aiReframe(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      errorLine.textContent = 'AI reframe: reading transcript…';
      const txt = await aiTranscriptText(t.vid, 15000);
      const ck = 'reframe:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      const show = (text, cached) => {
        const lines = String(text).split('\n').filter(x => x.trim()).slice(0, 12);
        const bd = msModal('aiModal', '<h2>Vertical picks · ' + escHtml(String(t.label).slice(0, 50)) + '</h2>' +
          '<p class="hint">AI-chosen 20–45s moments for a 9:16 cut. Preview seeks; copy for the clip trimmer. ' + (cached ? '(cached)' : '') + '</p>' +
          '<div class="ev-list">' + lines.map((l, j) => {
            const m = l.match(/(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–]?\s*(\d{1,2}:\d{2}(?::\d{2})?)?\s*(.*)$/);
            return '<div class="nch-row" data-j="' + j + '"><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="prev">Preview</button><button type="button" data-a="copy">Copy</button></div>';
          }).join('') + '</div><div class="actions"><button type="button" class="primary" id="aiClose">Done</button></div>', 'ms-modal');
        bd._lines = lines;
        bd.querySelectorAll('.nch-row .lp-m').forEach(el => { el.textContent = bd._lines[+el.closest('.nch-row').dataset.j]; });
        bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:454', e); } });
        const toSec = (s) => { const p = String(s || '').split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) return;
          const line = bd._lines[+b.closest('.nch-row').dataset.j];
          const m = line.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
          if (b.dataset.a === 'prev' && m) { try { deckSeekSlot(t.i, toSec(m[1])); } catch (err) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:461', err); } }
          else { try { if (navigator.clipboard) navigator.clipboard.writeText(line); errorLine.textContent = 'Moment copied.'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:462', err); } }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Pick vertical-video moments. Reply with exactly 3 lines, each "MM:SS - MM:SS - one-line why it works cropped to 9:16". Moments 20-45s. Nothing else.' },
        { role: 'user', content: txt }
      ], 400, { images: aiArtForVideo(t.vid) });
      aiCachePut(ck, out);
      errorLine.textContent = '';
      show(out, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Reframe failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:476', _); } }
      return false;
    }
  }
  async function aiQuiz(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      errorLine.textContent = 'AI quiz: reading transcript…';
      const txt = await aiTranscriptText(t.vid, 15000);
      const ck = 'quiz:' + aiModel() + ':' + t.vid;
      let raw = aiCacheGet(ck);
      if (!raw) {
        const out = await aiChat([
          { role: 'system', content: 'Write a 5-question multiple-choice quiz from the transcript. Reply as JSON array only: [{"q":"...","opts":["a","b","c","d"],"a":0,"t":"MM:SS"}]. No prose.' },
          { role: 'user', content: txt }
        ], 1200, { images: aiArtForVideo(t.vid) });
        raw = { v: out };
        aiCachePut(ck, out);
      }
      let qs = null;
      try {
        const cleaned = String(raw.v || raw).replace(/```json|```/g, '').trim();
        qs = JSON.parse(cleaned);
      } catch (e) { qs = null; }
      if (!Array.isArray(qs) || !qs.length) throw new Error('quiz came back unparseable — retry');
      errorLine.textContent = '';
      const picks = {};
      const bd = msModal('aiModal', '<h2>Quiz · ' + escHtml(String(t.label).slice(0, 50)) + '</h2>' +
        qs.slice(0, 6).map((q, j) =>
          '<div class="nch-row" data-j="' + j + '" style="display:block;"><div><b>Q' + (j + 1) + '.</b> ' + escHtml(q.q || '') +
          (q.t ? ' <button type="button" data-a="seek" data-t="' + escHtml(q.t) + '">' + escHtml(q.t) + '</button>' : '') + '</div>' +
          (q.opts || []).slice(0, 4).map((o, k) => '<label style="display:block;"><input type="radio" name="aiq' + j + '" value="' + k + '"> ' + escHtml(o) + '</label>').join('') +
          '<div class="ai-mark"></div></div>').join('') +
        '<div class="actions"><span class="hint" id="aiScore"></span><button type="button" id="aiCheck">Check answers</button><button type="button" class="primary" id="aiClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:512', e); } });
      bd.addEventListener('click', (e) => {
        const sk = e.target.closest('[data-a="seek"]');
        if (sk) {
          const p = String(sk.dataset.t).split(':').map(Number);
          const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
          try { deckSeekSlot(t.i, sec); } catch (err) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:518', err); }
        }
      });
      bd.addEventListener('change', (e) => {
        const r = e.target.closest('input[type="radio"]');
        if (r) picks[r.name] = +r.value;
      });
      bd.querySelector('#aiCheck').addEventListener('click', () => {
        let score = 0, n = 0;
        bd.querySelectorAll('.nch-row[data-j]').forEach(row => {
          const j = +row.dataset.j, q = qs[j];
          if (!q || q.a == null) return;
          n++;
          const mark = row.querySelector('.ai-mark');
          if (picks['aiq' + j] === q.a) { score++; mark.textContent = '✓'; mark.style.color = '#9fe870'; }
          else { mark.textContent = '✗ (' + (q.opts[q.a] || '') + ')'; mark.style.color = '#ff7b72'; }
        });
        bd.querySelector('#aiScore').textContent = score + ' / ' + n;
      });
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Quiz failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:540', _); } }
      return false;
    }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'AI recap of the active video…', run: () => aiRecap(activeSlot), hay: 'ai recap summary tl;dw moments' },
        { label: 'AI comment mood for the active video…', run: () => aiSentiment(activeSlot), hay: 'ai sentiment comments mood vibe' },
        { label: 'AI vertical picks for the active video…', run: () => aiReframe(activeSlot), hay: 'ai reframe vertical shorts picks moments' },
        { label: 'AI quiz from the active video…', run: () => aiQuiz(activeSlot), hay: 'ai quiz test questions learn' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:552', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      aiSession: () => aiSessionId(),
      aiConfigured: () => !!aiKey(),
      aiKey: (k) => { if (k !== undefined && typeof aiVaultPersist === 'function') Promise.resolve(aiVaultPersist({ key: String(k) })).catch(() => {}); return !!aiKey(); },
      aiBase: (b) => { if (b !== undefined) localStorage.setItem('deck_ai_base', String(b)); return aiBase(); },
      aiModel: (m) => { if (m !== undefined) localStorage.setItem('deck_ai_model', String(m)); return aiModel(); },
      aiReason: (r) => { if (r !== undefined) { const v = String(r).toLowerCase(); if (AI_REASON_LEVELS.indexOf(v) >= 0) localStorage.setItem('deck_ai_reason', v); else localStorage.removeItem('deck_ai_reason'); } return aiReasonEffort(); },
      aiReasonSupport: (m, b) => aiReasonSupport(m, b),
      aiProviders: () => AI_PROVIDERS.map(p => ({ id: p.id, name: p.name, group: p.group, base: p.base, noKey: !!p.noKey })),
      aiProviderId: () => aiProviderId(),
      aiAuthFor: (base, key) => aiAuth(base, key),
      aiChat: (msgs, max) => aiChat(msgs, max),
      aiRecapRun: (i) => aiRecap(typeof i === 'number' ? i : activeSlot),
      aiAutoChapGet: () => { try { return aiAutoChap(); } catch (e) { return false; } },
      aiModelConfiguredGet: () => { try { return aiModelConfigured(); } catch (e) { return false; } },
      aiCacheClear: () => { try { localStorage.removeItem('deck_ai_cache_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:568', e); } return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('90-ai-suite:570', e); }
