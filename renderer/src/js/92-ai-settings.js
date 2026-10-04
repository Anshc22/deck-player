  // ═══ Settings UI: AI section + audited toggles (not just the palette) ═══
  // Every row added in 14-settings-dialog.html syncs on open (settingsBtn)
  // and writes on Save (settingsSave), same pattern as the queue toggle.
  const $set = (id) => { try { return document.getElementById(id); } catch (e) { return null; } };
  const setVal = (id, v) => { try { const el = $set(id); if (el) el.value = v; } catch (e) {} };
  const setChecked = (id, v) => { try { const el = $set(id); if (el) el.checked = !!v; } catch (e) {} };
  const getChecked = (id) => { try { const el = $set(id); return el ? !!el.checked : false; } catch (e) { return false; } };
  const getVal = (id) => { try { const el = $set(id); return el ? el.value : ''; } catch (e) { return ''; } };
  function jGet(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  // ——— audited rows: sync + save ———
  function aiRowsSync() {
    try {
      setVal('aiKey', aiKey());
      setVal('aiBase', aiBase());
      const sel = $set('aiModel');
      if (sel) {
        const cur = aiModel();
        if (cur && !Array.from(sel.options).some(o => o.value === cur)) {
          const o = document.createElement('option'); o.value = cur; o.textContent = cur;
          sel.appendChild(o);
        }
        sel.value = cur;
      }
      const tpl = (typeof scTplGet === 'function') ? scTplGet() : null;
      setChecked('setSlotTpl', !tpl || tpl.on !== false);
      setVal('setSleepFade', String(sleepFadeSecs()));
      const sp = (function() { try { return JSON.parse(localStorage.getItem('deck_sleepsounds_v1') || '{}') || {}; } catch (e) { return {}; } })();
      setVal('setSleepSndVol', String(sp.vol != null ? sp.vol : 25));
      const h = (typeof hearGet === 'function') ? hearGet() : { on: false };
      setChecked('setPersonalEQ', !!h.on);
      setChecked('setAutoDuck', localStorage.getItem('deck_autoduck') === '1');
      setChecked('setLevelSlots', localStorage.getItem('deck_level_on') === '1');
      setVal('setDvrRate', String((function() { try { return parseFloat(localStorage.getItem('deck_dvr_rate')) || 1.25; } catch (e) { return 1.25; } })()));
      setChecked('setSmartFill', (typeof smartFillOn === 'function') ? smartFillOn() : true);
      setChecked('setArrivals', (typeof arrivalsOn === 'function') ? arrivalsOn() : true);
      setChecked('setGestures', (typeof deckGesturesOn === 'function') ? deckGesturesOn() : true);
      setChecked('setAiAutoChap', (typeof aiAutoChap === 'function') ? aiAutoChap() : false);
    } catch (e) {}
  }
  function aiRowsSave() {
    try {
      const k = getVal('aiKey').trim();
      if (k && k !== '••••••') localStorage.setItem('deck_ai_key', k);
      const b = getVal('aiBase').trim();
      if (b) localStorage.setItem('deck_ai_base', b);
      const m = getVal('aiModel').trim();
      if (m) localStorage.setItem('deck_ai_model', m);
      const tpl = (typeof scTplGet === 'function') ? (scTplGet() || {}) : {};
      tpl.on = getChecked('setSlotTpl');
      try { localStorage.setItem('deck_slot_tpl_v1', JSON.stringify(tpl)); } catch (e) {}
      const fs = Math.max(0, Math.min(120, parseFloat(getVal('setSleepFade')) || 0));
      localStorage.setItem('deck_sleep_fade', String(fs));
      const sv = Math.max(0, Math.min(100, parseInt(getVal('setSleepSndVol'), 10)));
      if (isFinite(sv)) {
        const p = (function() { try { return JSON.parse(localStorage.getItem('deck_sleepsounds_v1') || '{}') || {}; } catch (e) { return {}; } })();
        p.vol = sv;
        localStorage.setItem('deck_sleepsounds_v1', JSON.stringify(p));
      }
      const h = (typeof hearGet === 'function') ? hearGet() : { ratings: {} };
      h.on = getChecked('setPersonalEQ');
      try { localStorage.setItem('deck_hearing_v1', JSON.stringify(h)); } catch (e) {}
      try { if (typeof hearApply === 'function') hearApply(); } catch (e) {}
      localStorage.setItem('deck_autoduck', getChecked('setAutoDuck') ? '1' : '0');
      localStorage.setItem('deck_level_on', getChecked('setLevelSlots') ? '1' : '0');
      const dr = parseFloat(getVal('setDvrRate'));
      if (dr === 1.25 || dr === 1.5 || dr === 2) {
        try { localStorage.setItem('deck_dvr_rate', String(dr)); if (typeof DVR !== 'undefined') DVR.catchRate = dr; } catch (e) {}
      }
      localStorage.setItem('deck_smartfill', getChecked('setSmartFill') ? '1' : '0');
      localStorage.setItem('deck_watch_pl', getChecked('setArrivals') ? '1' : '0');
      localStorage.setItem('deck_gestures', getChecked('setGestures') ? '1' : '0');
      // Auto-chapters needs a configured model first — refuse with guidance.
      if (getChecked('setAiAutoChap')) {
        const hasKey = !!(typeof aiKey === 'function' ? aiKey() : getVal('aiKey').trim()) || !!getVal('aiKey').trim();
        const hasModel = !!(typeof aiModelConfigured === 'function' ? aiModelConfigured() : getVal('aiModel').trim()) || !!getVal('aiModel').trim();
        if (!hasKey || !hasModel) {
          setChecked('setAiAutoChap', false);
          localStorage.setItem('deck_ai_autochap', '0');
          try { errorLine.textContent = 'Auto-chapters needs an API key + model first — set those above, then enable it.'; } catch (e) {}
        } else localStorage.setItem('deck_ai_autochap', '1');
      } else localStorage.setItem('deck_ai_autochap', '0');
    } catch (e) {}
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(aiRowsSync, 120));
    const ssave = document.getElementById('settingsSave');
    if (ssave) ssave.addEventListener('click', () => setTimeout(aiRowsSave, 0));
  } catch (e) {}
  // ——— AI: open Settings at the AI section ———
  function aiOpenSettings() {
    try {
      const btn = document.getElementById('settingsBtn');
      if (btn) btn.click();
      setTimeout(() => {
        try {
          aiRowsSync();
          const secs = Array.from(document.querySelectorAll('#settingsModal .settings-section'));
          const ai = secs.find(s => /^AI\b/.test((s.textContent || '').trim()));
          if (ai && ai.classList.contains('collapsed')) ai.click();
          if (ai) ai.scrollIntoView({ block: 'start' });
          const key = document.getElementById('aiKey');
          if (key) key.focus();
        } catch (e) {}
      }, 150);
      return true;
    } catch (e) { return false; }
  }
  // ——— AI: presets ———
  const AI_PRESETS = {
    go: { base: 'https://opencode.ai/zen/go/v1', model: '' },
    openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    local: { base: 'http://localhost:11434/v1', model: '' }
  };
  function aiPreset(name) {
    try {
      const p = AI_PRESETS[name];
      if (!p) return false;
      setVal('aiBase', p.base);
      if (p.model) {
        const sel = $set('aiModel');
        if (sel && !Array.from(sel.options).some(o => o.value === p.model)) {
          const o = document.createElement('option'); o.value = p.model; o.textContent = p.model;
          sel.appendChild(o);
        }
        setVal('aiModel', p.model);
      }
      try {
        const st = $set('aiTestStatus');
        if (st) st.textContent = name === 'go' ? 'OpenCode Go endpoint set — add your key, then Load models.' : 'Endpoint set — add your key, then Load models.';
      } catch (e) {}
      return true;
    } catch (e) { return false; }
  }
  // ——— AI: import from the OpenCode CLI auth file ———
  async function aiImportCli() {
    const st = $set('aiCliStatus');
    const say = (t) => { try { if (st) st.textContent = t; } catch (e) {} };
    try {
      if (!window.deck || !window.deck.opencodeAuth) { say('Restart Deck for CLI import.'); return false; }
      say('Reading OpenCode CLI auth…');
      const r = await window.deck.opencodeAuth();
      if (!r || !r.ok || !r.accounts || !r.accounts.length) { say('No OpenCode CLI auth found.'); return false; }
      const withKeys = r.accounts.filter(a => a.hasKey);
      if (!withKeys.length) { say('CLI auth has no usable keys.'); return false; }
      // Prefer the Go subscription, then a full opencode key, then anything.
      const pick = withKeys.find(a => a.id === 'opencode-go') || withKeys.find(a => a.id === 'opencode') || withKeys[0];
      const key = r.keys && r.keys[pick.id];
      if (!key) { say('No key stored for ' + pick.id + '.'); return false; }
      setVal('aiKey', key);
      if (pick.id === 'opencode-go') setVal('aiBase', AI_PRESETS.go.base);
      say('Imported "' + pick.id + '" key (' + withKeys.length + ' found). Save to keep it.');
      errorLine.textContent = 'AI key imported from the OpenCode CLI (' + pick.id + '). Press Save.';
      return true;
    } catch (e) { say('Import failed.'); return false; }
  }
  // All AI HTTP goes through the main-process bridge (no CORS, no page
  // origin); raw fetch is only a fallback for very old builds.
  async function aiHttp(url, key, body) {
    try {
      if (window.deck && window.deck.aiFetch) {
        return await window.deck.aiFetch({ url, key, method: body != null ? 'POST' : 'GET', body: body != null ? body : undefined });
      }
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    try {
      const r = await fetch(url, body != null
        ? { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body }
        : { headers: { Authorization: 'Bearer ' + key } });
      const text = await r.text().catch(() => '');
      let json = null;
      try { json = JSON.parse(text); } catch (_) {}
      return { ok: r.ok, status: r.status, text, json };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  }
  // ——— AI: load model list from the endpoint ———
  async function aiModelsRefresh() {
    const sel = $set('aiModel'), st = $set('aiTestStatus');
    const say = (t) => { try { if (st) st.textContent = t; } catch (e) {} };
    try {
      const base = (getVal('aiBase') || aiBase()).trim().replace(/\/+$/, '');
      const key = getVal('aiKey').trim() || aiKey();
      if (!key) { say('Add your API key first.'); return false; }
      say('Loading models…');
      const r = await aiHttp(base + '/models', key);
      if (!r.ok) { say('Models failed: ' + (r.status ? 'HTTP ' + r.status + ' ' + String(r.text || '').slice(0, 80) : (r.error || 'offline?'))); return false; }
      const j = r.json;
      const ids = ((j && (j.data || j.models)) || []).map(m => m.id || m.name).filter(Boolean).slice(0, 100);
      if (!ids.length) { say('No models listed.'); return false; }
      const cur = getVal('aiModel') || aiModel();
      sel.innerHTML = '';
      ids.sort().forEach(id => { const o = document.createElement('option'); o.value = id; o.textContent = id; sel.appendChild(o); });
      sel.value = ids.indexOf(cur) >= 0 ? cur : ids[0];
      say(ids.length + ' models. Pick one, then Save.');
      return true;
    } catch (e) { say('Models failed: offline?'); return false; }
  }
  async function aiTestNow() {
    const st = $set('aiTestStatus');
    const say = (t) => { try { if (st) st.textContent = t; } catch (e) {} };
    // Test the on-screen values without committing them (Save still owns that).
    const orig = { k: aiKey(), b: aiBase(), m: aiModel() };
    try {
      const key = getVal('aiKey').trim(), base = getVal('aiBase').trim().replace(/\/+$/, ''), model = getVal('aiModel').trim();
      if (!key) { say('Add your API key first.'); return false; }
      if (!model) { say('Pick a model first (Load models).'); return false; }
      try {
        localStorage.setItem('deck_ai_key', key);
        if (base) localStorage.setItem('deck_ai_base', base);
        localStorage.setItem('deck_ai_model', model);
      } catch (e) {}
      say('Testing…');
      const text = await aiComplete([{ role: 'user', content: 'Reply with exactly: OK' }], 64);
      say('Works — model replied: ' + String(text).slice(0, 40));
      return true;
    } catch (e) {
      const msg = String((e && e.message) || e);
      say('Test failed: ' + (msg === 'no-key' ? 'Add your API key first.' : msg.slice(0, 160)));
      return false;
    } finally {
      try {
        localStorage.setItem('deck_ai_key', orig.k);
        localStorage.setItem('deck_ai_base', orig.b);
        localStorage.setItem('deck_ai_model', orig.m);
      } catch (e) {}
    }
  }
  try {
    const b = (id, fn) => { const el = $set(id); if (el) el.addEventListener('click', fn); };
    b('aiPresetGo', () => aiPreset('go'));
    b('aiPresetOpenAI', () => aiPreset('openai'));
    b('aiPresetLocal', () => aiPreset('local'));
    b('aiImportCli', () => aiImportCli());
    b('aiModelsRefresh', () => aiModelsRefresh());
    b('aiTest', () => aiTestNow());
  } catch (e) {}
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'AI setup (key, endpoint, model)…', run: () => aiOpenSettings(), hay: 'ai setup settings key model configure' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      aiSettings: () => aiOpenSettings(),
      aiPreset: (n) => aiPreset(n),
      aiImportCli: () => aiImportCli(),
      aiModelsRefresh: () => aiModelsRefresh(),
      aiTestNow: () => aiTestNow(),
      aiRowsSync: () => { aiRowsSync(); return true; },
      aiRowsSave: () => { aiRowsSave(); return true; }
    });
  } catch (e) {}
