  // ═══ Optional AI (your own key, OpenAI-compatible endpoint) ═══
  // Long-video recaps with seekable timestamps, comment sentiment, vertical
  // reframe picks, and quizzes — all from transcripts/comments you already
  // have. No key, no calls: everything degrades to a setup prompt.
  // No Deck server is involved; the key stays in your localStorage.
  function aiGet(k, d) { try { const v = localStorage.getItem('deck_ai_' + k); return v == null ? d : v; } catch (e) { return d; } }
  function aiKey() { return (aiGet('key', '') || '').trim(); }
  function aiBase() { return (aiGet('base', '') || 'https://api.openai.com/v1').trim().replace(/\/+$/, ''); }
  function aiModel() { return (aiGet('model', '') || 'gpt-4o-mini').trim(); }
  // "Model configured" = the user actually picked one in Settings (the
  // aiModel() fallback above must not count — auto-chapters stay off until
  // the AI section is genuinely set up).
  function aiModelConfigured() { try { return !!((localStorage.getItem('deck_ai_model') || '').trim()); } catch (e) { return false; } }
  // Auto-create AI chapters when YouTube has none. Default off.
  function aiAutoChap() { try { return localStorage.getItem('deck_ai_autochap') === '1'; } catch (e) { return false; } }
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
  function aiExtraHeaders() {
    try {
      if (aiBase().indexOf('opencode.ai') >= 0) return { 'x-opencode-session': aiSessionId() };
    } catch (e) {}
    return null;
  }
  // Endpoint format, remembered per base URL: most providers speak
  // OpenAI chat/completions, but some (e.g. OpenCode Go for certain models)
  // only serve the /responses shape — detected once, then reused.
  function aiFormatGet() {
    try {
      const m = JSON.parse(localStorage.getItem('deck_ai_format') || '{}') || {};
      return m[aiBase()] || '';
    } catch (e) { return ''; }
  }
  function aiFormatPut(f) {
    try {
      const m = JSON.parse(localStorage.getItem('deck_ai_format') || '{}') || {};
      m[aiBase()] = f;
      localStorage.setItem('deck_ai_format', JSON.stringify(m));
    } catch (e) {}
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
    } catch (e) {}
    return '';
  }
  function aiIsFormatError(r) {
    try {
      const t = String((r && r.text) || '') + ' ' + String((r && r.json && r.json.error && r.json.error.message) || '');
      if (/not supported for format|oa-compat|unsupported model|does not support/i.test(t)) return true;
      if (r && (r.status === 404 || r.status === 405) && /chat\/completions|responses/i.test(String((r && r.text) || ''))) return true;
    } catch (e) {}
    return false;
  }
  async function aiPost(path, body) {
    const key = aiKey();
    if (!key) throw new Error('no-key');
    const headers = aiExtraHeaders();
    let r;
    try {
      if (window.deck && window.deck.aiFetch) {
        r = await window.deck.aiFetch({ url: aiBase() + path, key, method: 'POST', body: JSON.stringify(body), headers });
      } else {
        const hh = Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, headers || {});
        const rw = await fetch(aiBase() + path, { method: 'POST', headers: hh, body: JSON.stringify(body) });
        const text = await rw.text().catch(() => '');
        let json = null;
        try { json = JSON.parse(text); } catch (_) {}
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
  async function aiComplete(messages, maxTokens) {
    const fmt = aiFormatGet();
    const tryChat = async () => {
      const r = await aiPost('/chat/completions', { model: aiModel(), messages, max_tokens: maxTokens || 1200, temperature: 0.3 });
      if (!r.ok) {
        const err = new Error(aiHttpError(r));
        err.aiResponse = r;
        throw err;
      }
      const text = aiExtractText(r.json);
      if (!text) throw new Error('empty reply');
      return text;
    };
    const tryResponses = async () => {
      // Thinking models burn the whole budget reasoning (Go defaults to
      // high); minimal effort leaves room for the answer. Providers that
      // reject the param get a bare retry.
      let r = await aiPost('/responses', { model: aiModel(), input: messages, max_output_tokens: Math.max(16, maxTokens || 1200), reasoning: { effort: 'minimal' } });
      if (!r.ok && /reasoning/i.test(String((r.text || '') + ' ' + String((r.json && r.json.error && r.json.error.message) || '')))) {
        r = await aiPost('/responses', { model: aiModel(), input: messages, max_output_tokens: Math.max(16, maxTokens || 1200) });
      }
      if (!r.ok) {
        const err = new Error(aiHttpError(r));
        err.aiResponse = r;
        throw err;
      }
      const text = aiExtractText(r.json);
      if (!text) throw new Error('empty reply');
      return text;
    };
    if (fmt === 'responses') {
      try { return await tryResponses(); }
      catch (e) { if (!e.aiResponse || !aiIsFormatError(e.aiResponse)) throw e; }
      const t = await tryChat();
      aiFormatPut('chat');
      return t;
    }
    try {
      const t = await tryChat();
      if (!fmt) aiFormatPut('chat');
      return t;
    } catch (e) {
      if (e.aiResponse && aiIsFormatError(e.aiResponse)) {
        const t = await tryResponses();
        aiFormatPut('responses');
        return t;
      }
      throw e;
    }
  }
  async function aiChat(messages, maxTokens) {
    return aiComplete(messages, maxTokens);
  }
  function aiCacheGet(k) { try { const m = JSON.parse(localStorage.getItem('deck_ai_cache_v1') || '{}') || {}; return m[k] || null; } catch (e) { return null; } }
  function aiCachePut(k, v) {
    try {
      const m = JSON.parse(localStorage.getItem('deck_ai_cache_v1') || '{}') || {};
      m[k] = { v, ts: Date.now() };
      const ks = Object.keys(m);
      if (ks.length > 20) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 20).forEach(x => delete m[x]); }
      localStorage.setItem('deck_ai_cache_v1', JSON.stringify(m));
    } catch (e) {}
  }
  function aiNeedKey() {
    errorLine.textContent = 'AI needs your own API key — opening Settings → AI.';
    try { aiOpenSettings(); } catch (e) {}
    return false;
  }
  function aiVidFor(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.parsed || s.parsed.kind !== 'youtube' || !s.parsed.id) { errorLine.textContent = 'AI video tools work on YouTube videos (active slot).'; return null; }
      return { i, vid: s.parsed.id, label: (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(s.url, s.label || s.url); } catch (e) {} return s.label || s.url; })() };
    } catch (e) { return null; }
  }
  async function aiTranscriptText(vid, maxChars) {
    const r = await transcriptGet(vid);
    if (!r.ok) throw new Error(r.error === 'live' ? 'Livestreams have no transcript.' : 'No transcript — open Transcript and paste one first.');
    return r.segments.map(s => (s.t >= 0 ? fmtTime(s.t) + ' ' : '') + s.text).join('\n').slice(0, maxChars || 12000);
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
      try { deckSeekSlot(slotIdx, +b.dataset.t); } catch (err) {}
    });
  }
  function aiRecapHtml(t, text, cached, isPanel) {
    return '<h2>Recap · ' + escHtml(String(t.label).slice(0, 50)) + '</h2>' +
      '<p class="hint">AI summary — timestamps jump. ' + (cached ? '(cached)' : '') + '</p>' +
      '<div class="ev-list ai-out" style="white-space:pre-wrap;">' + aiLinkifyTimes(null, t.i, text) + '</div>' +
      '<div class="actions"><button type="button" id="aiCopy">Copy</button>' +
      (isPanel ? '' : '<button type="button" id="aiPop">Pop out</button><button type="button" class="primary" id="aiClose">Done</button>') + '</div>';
  }
  function aiRecapWire(bd, t, text) {
    aiWireTimes(bd, t.i);
    const close = bd.querySelector('#aiClose');
    if (close) close.addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
    const copy = bd.querySelector('#aiCopy');
    if (copy) copy.addEventListener('click', () => { try { if (navigator.clipboard) navigator.clipboard.writeText(text); } catch (e) {} });
    const pop = bd.querySelector('#aiPop');
    if (pop) pop.addEventListener('click', () => {
      try {
        if (typeof deckOpenPanel === 'function') {
          Promise.resolve(deckOpenPanel('airecap', { slot: t.i })).then((ok) => {
            if (ok !== false) { try { bd.remove(); } catch (e) {} }
          }).catch(() => {});
          return;
        }
      } catch (e) {}
    });
  }
  async function aiRecap(i) {
    try {
      const t = aiVidFor(i);
      if (!t) return false;
      if (!aiKey()) return aiNeedKey();
      const ck = 'recap:' + aiModel() + ':' + t.vid;
      const hit = aiCacheGet(ck);
      // Shared recap body for the modal AND the pop-out panel window.
      const show = (text, cached) => {
        const bd = msModal('aiModal', aiRecapHtml(t, text, cached), 'ms-modal');
        aiRecapWire(bd, t, text);
      };
      if (hit) { show(hit.v, true); return true; }
      errorLine.textContent = 'AI recap: thinking…';
      const txt = await aiTranscriptText(t.vid);
      const out = await aiChat([
        { role: 'system', content: 'Summarize videos tightly. Reply with a 5-8 line overview, then "Key moments" as bullets "MM:SS - one line". No preamble.' },
        { role: 'user', content: 'Summarize this video transcript:\n' + txt }
      ], 1000);
      aiCachePut(ck, out);
      errorLine.textContent = '';
      show(out, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('AI recap failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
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
        } catch (e) {}
      }
      if (!texts.length) { errorLine.textContent = 'No comments readable (disabled or rate-limited).'; return false; }
      const ck = 'sent:' + aiModel() + ':' + t.vid + ':' + texts.length;
      const hit = aiCacheGet(ck);
      const show = (text, cached) => {
        const bd = msModal('aiModal', '<h2>Comment mood · ' + escHtml(String(t.label).slice(0, 50)) + '</h2>' +
          '<p class="hint">From ' + texts.length + ' comments. ' + (cached ? '(cached)' : '') + '</p>' +
          '<div class="ev-list" style="white-space:pre-wrap;">' + escHtml(text) + '</div>' +
          '<div class="actions"><button type="button" class="primary" id="aiClose">Done</button></div>', 'ms-modal');
        bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      };
      if (hit) { show(hit.v, true); return true; }
      errorLine.textContent = 'AI sentiment: thinking…';
      const out = await aiChat([
        { role: 'system', content: 'You read video comments. Reply: "Mood: X/10" then 2-3 lines on what viewers love/hate, then the top complaint in one line.' },
        { role: 'user', content: texts.join('\n') }
      ], 600);
      aiCachePut(ck, out);
      errorLine.textContent = '';
      show(out, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Sentiment failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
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
        bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
        const toSec = (s) => { const p = String(s || '').split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
        bd.addEventListener('click', (e) => {
          const b = e.target.closest('[data-a]');
          if (!b) return;
          const line = bd._lines[+b.closest('.nch-row').dataset.j];
          const m = line.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
          if (b.dataset.a === 'prev' && m) { try { deckSeekSlot(t.i, toSec(m[1])); } catch (err) {} }
          else { try { if (navigator.clipboard) navigator.clipboard.writeText(line); errorLine.textContent = 'Moment copied.'; } catch (err) {} }
        });
      };
      if (hit) { errorLine.textContent = ''; show(hit.v, true); return true; }
      const out = await aiChat([
        { role: 'system', content: 'Pick vertical-video moments. Reply with exactly 3 lines, each "MM:SS - MM:SS - one-line why it works cropped to 9:16". Moments 20-45s. Nothing else.' },
        { role: 'user', content: txt }
      ], 400);
      aiCachePut(ck, out);
      errorLine.textContent = '';
      show(out, false);
      return true;
    } catch (e) {
      errorLine.textContent = String(e && e.message) === 'no-key' ? 'AI needs a key first.' : ('Reframe failed: ' + String((e && e.message) || e).slice(0, 140));
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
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
        ], 1200);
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
      bd.querySelector('#aiClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      bd.addEventListener('click', (e) => {
        const sk = e.target.closest('[data-a="seek"]');
        if (sk) {
          const p = String(sk.dataset.t).split(':').map(Number);
          const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
          try { deckSeekSlot(t.i, sec); } catch (err) {}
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
      if (String(e && e.message) === 'no-key') { try { aiOpenSettings(); } catch (_) {} }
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
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      aiSession: () => aiSessionId(),
      aiConfigured: () => !!aiKey(),
      aiKey: (k) => { if (k !== undefined) localStorage.setItem('deck_ai_key', String(k)); return !!aiKey(); },
      aiBase: (b) => { if (b !== undefined) localStorage.setItem('deck_ai_base', String(b)); return aiBase(); },
      aiModel: (m) => { if (m !== undefined) localStorage.setItem('deck_ai_model', String(m)); return aiModel(); },
      aiChat: (msgs, max) => aiChat(msgs, max),
      aiRecapRun: (i) => aiRecap(typeof i === 'number' ? i : activeSlot),
      aiAutoChapGet: () => { try { return aiAutoChap(); } catch (e) { return false; } },
      aiModelConfiguredGet: () => { try { return aiModelConfigured(); } catch (e) { return false; } },
      aiCacheClear: () => { try { localStorage.removeItem('deck_ai_cache_v1'); } catch (e) {} return true; }
    });
  } catch (e) {}
