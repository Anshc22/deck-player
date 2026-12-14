  // ═══ Settings UI: AI section + audited toggles (not just the palette) ═══
  // Every row added in 14-settings-dialog.html syncs on open (settingsBtn)
  // and writes on Save (settingsSave), same pattern as the queue toggle.
  const $set = (id) => { try { return document.getElementById(id); } catch (e) { return null; } };
  const setVal = (id, v) => { try { const el = $set(id); if (el) el.value = v; } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:5', e); } };
  const setChecked = (id, v) => { try { const el = $set(id); if (el) el.checked = !!v; } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:6', e); } };
  const getChecked = (id) => { try { const el = $set(id); return el ? !!el.checked : false; } catch (e) { return false; } };
  const getVal = (id) => { try { const el = $set(id); return el ? el.value : ''; } catch (e) { return ''; } };
  function jGet(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  // ——— audited rows: sync + save ———
  // ——— AI providers: one saved key per provider (or shared key group) ———
  // Stored in deck_ai_vault_v1 = { keys: { group: key }, prov: { id: { base, model } } }.
  // The active provider's values are also mirrored to deck_ai_key / _base /
  // _model, which every AI feature reads. Edits stay in a draft until Save.
  const AI_VAULT_KEY = 'deck_ai_vault_v1';
  const AIS = { ready: false, prov: 'openai', vault: { keys: {}, prov: {} } };
  // Secrets at rest live in main-process settings (safeStorage-encrypted),
  // not localStorage (audit #11). Cache populates async at boot; until then
  // readers fall back to the legacy plaintext keys, which are migrated into
  // settings and then cleared (retry next boot if the write fails).
  let aiVaultCache = null; // {key, vaultJson, loaded}
  let aiVaultWriteGen = 0;
  function aiVaultPersist(patch) {
    if (!aiVaultCache) aiVaultCache = { key: '', vaultJson: '', loaded: false };
    if (patch && patch.key !== undefined) aiVaultCache.key = String(patch.key || '');
    if (patch && patch.vaultJson !== undefined) aiVaultCache.vaultJson = String(patch.vaultJson || '');
    else if (patch && patch.vault !== undefined) aiVaultCache.vaultJson = JSON.stringify(patch.vault || {});
    aiVaultCache.loaded = true;
    const gen = ++aiVaultWriteGen;
    try { window.dispatchEvent(new StorageEvent('storage', { key: AI_VAULT_KEY })); } catch (_) {}
    if (window.deck && window.deck.setSettings) {
      return Promise.resolve(window.deck.setSettings({ aiKey: aiVaultCache.key, aiVaultJson: aiVaultCache.vaultJson })).then((res) => {
        if (res && res.ok === false) throw new Error(res.error || 'Could not save AI credentials');
        if (aiVaultWriteGen === gen) {
          try { localStorage.removeItem('deck_ai_key'); localStorage.removeItem(AI_VAULT_KEY); } catch (_) {}
        }
        return res;
      }).catch(e => {
        if (typeof deckWarn === 'function') deckWarn('92-ai-settings:vault-persist', e);
        throw e;
      });
    }
    try { localStorage.removeItem('deck_ai_key'); localStorage.removeItem(AI_VAULT_KEY); } catch (_) {}
    return Promise.resolve();
  }
  (function aiVaultBootLoad() {
    aiVaultCache = { key: '', vaultJson: '', loaded: false };
    const gen = aiVaultWriteGen;
    try {
      if (!window.deck || !window.deck.getSettings) return;
      window.deck.getSettings().then(s => {
        try {
          if (aiVaultWriteGen !== gen) return;
          if (s && (s.aiKey || s.aiVaultJson)) {
            aiVaultCache = { key: String(s.aiKey || ''), vaultJson: String(s.aiVaultJson || ''), loaded: true };
            try { localStorage.removeItem('deck_ai_key'); localStorage.removeItem(AI_VAULT_KEY); } catch (_) {}
            try { aiStateInit(true); aiProviderPaint(); aiRowsSync(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:vault-sync', e); }
            return;
          }
          const legacyKey = localStorage.getItem('deck_ai_key') || '';
          const legacyVault = localStorage.getItem(AI_VAULT_KEY) || '';
          if (legacyKey || legacyVault) {
            aiVaultCache = { key: legacyKey, vaultJson: legacyVault, loaded: true };
            const migGen = ++aiVaultWriteGen;
            window.deck.setSettings({ aiKey: legacyKey, aiVaultJson: legacyVault }).then(() => {
              if (aiVaultWriteGen === migGen) {
                try { localStorage.removeItem('deck_ai_key'); localStorage.removeItem(AI_VAULT_KEY); } catch (_) {}
              }
            }).catch(e => { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:vault-migrate', e); });
          } else {
            aiVaultCache.loaded = true;
          }
          try { aiStateInit(true); aiProviderPaint(); aiRowsSync(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:vault-sync', e); }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:vault-load', e); }
      }).catch(() => {});
    } catch (_) {}
  })();
  const aiModelCatalogs=new Map();let aiModelAutoTimer=0,aiModelListTicket=0;
  function aiModelsAutoSoon(){
    clearTimeout(aiModelAutoTimer);
    aiModelAutoTimer=setTimeout(()=>{
      if(!$set('settingsModal')?.classList.contains('open'))return;
      const base=getVal('aiBase').trim();
      if(!/^https?:\/\//i.test(base)||/YOUR-/.test(base))return;
      if(!getVal('aiKey').trim()&&!aiOpenCodeBase(base)&&!aiLocalBase(base))return;
      aiModelsRefresh({automatic:true});
    },450);
  }
  function aiKeyGroup(id) { const p = aiProviderById(id); return (p && p.keyGroup) || id; }
  function aiVaultRead() {
    let v = null;
    if (aiVaultCache && aiVaultCache.loaded) {
      if (aiVaultCache.vaultJson) { try { v = JSON.parse(aiVaultCache.vaultJson); } catch (_) {} }
      v = v || {};
    } else {
      v = jGet(AI_VAULT_KEY, null) || {};
    }
    return { keys: Object.assign({}, v.keys || {}), prov: Object.assign({}, v.prov || {}) };
  }
  function aiStateInit(force) {
    if (AIS.ready && !force) return;
    AIS.ready = true;
    AIS.vault = aiVaultRead();
    AIS.prov = aiProviderId();
    // The live values belong to the active provider (also migrates installs
    // that only ever had the single key / base / model).
    const g = aiKeyGroup(AIS.prov);
    const rawKey = ((aiVaultCache && aiVaultCache.loaded ? aiVaultCache.key : localStorage.getItem('deck_ai_key')) || '').trim();
    if (rawKey) AIS.vault.keys[g] = rawKey;
    const cur = AIS.vault.prov[AIS.prov] || {};
    const rawBase = (localStorage.getItem('deck_ai_base') || '').trim();
    const rawModel = (localStorage.getItem('deck_ai_model') || '').trim();
    const rawReason = (localStorage.getItem('deck_ai_reason') || '').trim();
    if (rawBase) cur.base = rawBase;
    if (rawModel) cur.model = rawModel;
    if (rawReason) cur.reason = rawReason;
    AIS.vault.prov[AIS.prov] = cur;
  }
  function aiModelOptions(list, cur) {
    const sel = $set('aiModel');
    if (!sel) return;
    sel.innerHTML = '';
    Array.from(new Set([cur].concat(list || []).filter(Boolean))).forEach((id) => {
      const o = document.createElement('option'); o.value = id; o.textContent = id;
      sel.appendChild(o);
    });
    sel.value = cur || (sel.options[0] ? sel.options[0].value : '');
    // A model catalog runs to hundreds of entries: give the list a search
    // field once it is long enough to need one.
    deckSearchSelect(sel, { min: 8, label: 'Search models', placeholder: 'Search models…' });
  }
  function aiProviderPaint() {
    const sel = $set('aiProvider');
    if (!sel) return;
    if (!sel.options.length) {
      const groups = {};
      AI_PROVIDERS.forEach((p) => {
        let og = groups[p.group];
        if (!og) { og = groups[p.group] = document.createElement('optgroup'); og.label = p.group; sel.appendChild(og); }
        const o = document.createElement('option'); o.value = p.id;
        og.appendChild(o);
      });
    }
    Array.from(sel.options).forEach((o) => {
      const p = aiProviderById(o.value);
      if (!p) return;
      o.textContent = p.name + (AIS.vault.keys[aiKeyGroup(p.id)] ? '  ✓ key saved' : (p.noKey ? '  (no key needed)' : ''));
    });
    sel.value = AIS.prov;
    // The provider list is long and grouped; a search field finds one fast.
    deckSearchSelect(sel, { min: 20, label: 'Search providers', placeholder: 'Search providers…' });
    const saved = [];
    AI_PROVIDERS.forEach((p) => {
      const g = aiKeyGroup(p.id);
      if (!AIS.vault.keys[g]) return;
      const nm = p.keyGroup === 'opencode' ? 'OpenCode' : p.name;
      if (saved.indexOf(nm) < 0) saved.push(nm);
    });
    const sk = $set('aiSavedKeys');
    if (sk) sk.textContent = saved.length ? saved.join(', ') : 'None yet';
    const p = aiProviderById(AIS.prov) || {};
    const hint = $set('aiProviderHint');
    if (hint) hint.textContent = p.hint || (p.noKey ? 'Runs on this PC: start the server; models load automatically.' : (p.id === 'custom' ? 'Any OpenAI-compatible endpoint.' : ''));
    const key = $set('aiKey');
    if (key) key.placeholder = p.noKey ? 'Not needed (optional)' : 'Paste ' + (p.name || 'provider') + ' key';
    const gk = $set('aiGetKey');
    if (gk) {
      gk.disabled = !p.keyUrl;
      const label = p.noKey ? 'Download ' + p.name : 'Get a key for ' + p.name;
      gk.setAttribute('aria-label', label);
      gk.title = p.keyUrl ? 'Open ' + p.keyUrl : label;
      if (gk.dataset.iconOnly !== '1') gk.textContent = p.noKey ? 'Download' : 'Get a key';
    }
  }
  // Fields → draft for the provider currently shown.
  function aiUiStash() {
    aiStateInit();
    const k = getVal('aiKey').trim();
    const g = aiKeyGroup(AIS.prov);
    if (k && k !== '••••••') AIS.vault.keys[g] = k; else if (!k) delete AIS.vault.keys[g];
    const cur = AIS.vault.prov[AIS.prov] || {};
    const b = getVal('aiBase').trim().replace(/\/+$/, '');
    const m = getVal('aiModel').trim();
    const r = getVal('aiReason').trim();
    if (b) cur.base = b; else delete cur.base;
    if (m) cur.model = m; else delete cur.model;
    if (r) cur.reason = r; else delete cur.reason;
    AIS.vault.prov[AIS.prov] = cur;
  }
  // Draft → fields for provider `id`.
  function aiUiLoad(id) {
    aiStateInit();
    const p = aiProviderById(id) || aiProviderById('custom');
    AIS.prov = p.id;
    const cur = AIS.vault.prov[p.id] || {};
    setVal('aiKey', AIS.vault.keys[aiKeyGroup(p.id)] || '');
    setVal('aiBase', cur.base || p.base || '');
    aiModelOptions(p.models, cur.model || p.model || '');
    setVal('aiReason', cur.reason || '');
    aiReasonHintPaint();
    aiProviderPaint();
    aiModelsAutoSoon();
  }
  // The row says whether the picked model uses reasoning effort at all.
  function aiReasonHintPaint() {
    const hint = $set('aiReasonHint');
    if (!hint) return;
    let support = 'unknown';
    try { support = typeof aiReasonSupport === 'function' ? aiReasonSupport(getVal('aiModel').trim(), getVal('aiBase').trim()) : 'unknown'; } catch (e) { support = 'unknown'; }
    const model = getVal('aiModel').trim();
    const meta = typeof aiModelReasoning === 'function' ? aiModelReasoning(model) : null;
    const efforts = meta && Array.isArray(meta.supported) ? meta.supported.filter(e => e && e !== 'none') : [];
    if (efforts.length) {
      hint.textContent = 'This model takes: ' + efforts.join(', ') + '. Deck uses the closest one that fits.'
        + (meta.mandatory ? ' Reasoning is always on for it.' : '');
      return;
    }
    hint.textContent = support === 'yes' ? 'Supported by this model.'
      : support === 'no' ? 'This model does not use reasoning effort — the setting is ignored.'
      : 'For reasoning models. Auto keeps the model default.';
  }
  function aiProviderSwitch(id) {
    aiUiStash();
    aiUiLoad(id);
    const p = aiProviderById(AIS.prov) || {};
    const st = $set('aiTestStatus');
    if (st) {
      st.textContent = p.noKey ? 'Start ' + p.name + '; models load automatically.'
        : getVal('aiKey').trim() ? 'Saved ' + p.name + ' key loaded. Models load automatically.'
        : 'Paste your ' + p.name + ' key (Get a key opens the page); models load automatically.';
    }
    return true;
  }
  function aiRowsSync() {
    try {
      aiStateInit(true);
      aiUiLoad(AIS.prov);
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
      setChecked('setManualQueue', (typeof deckManualQueueOnly === 'function') ? deckManualQueueOnly() : true);
      setChecked('setArrivals', (typeof arrivalsOn === 'function') ? arrivalsOn() : true);
      setChecked('setGestures', (typeof deckGesturesOn === 'function') ? deckGesturesOn() : true);
      setChecked('setAiAutoChap', (typeof aiAutoChap === 'function') ? aiAutoChap() : false);
      try { aiChapMinLoad(); aiTopicLoad(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:chap-topic', e); }
      setChecked('setAiFeatures', localStorage.getItem('deck_ai_features') !== '0');
      setChecked('setAiVision', localStorage.getItem('deck_ai_vision') !== '0');
      try { (typeof DECK_AI_FEATURES !== 'undefined' ? DECK_AI_FEATURES : []).forEach(f => setChecked(f.el, localStorage.getItem(f.key) !== '0')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:140', e); }
      try {
        aiQueueMemPaint();
        const memBtn = document.getElementById('setAiQueueMemManage');
        if (memBtn) memBtn.onclick = aiQueueMemManage;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:queuemem-hint', e); }
      try { setVal('setTrProvider', (typeof deckTrProvider === 'function') ? deckTrProvider() : 'google'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:141', e); }
      try { setVal('setTrLang', (typeof deckTrLang === 'function') ? deckTrLang() : 'en'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:142', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:143', e); }
  }
  // Optional spacing preference. Topic shifts always take priority.
  function aiChapMinLoad() {
    const c = typeof deckChapterMinCfg === 'function' ? deckChapterMinCfg() : { mode: 'topics', pct: 15, mins: 3 };
    setVal('setAiChapMinMode', c.mode); setVal('setAiChapMinPct', String(c.pct)); setVal('setAiChapMinMins', String(c.mins));
    const mode = document.getElementById('setAiChapMinMode');
    const sync = () => { document.getElementById('setAiChapMinPctWrap').hidden = mode.value !== 'percent'; document.getElementById('setAiChapMinMinsWrap').hidden = mode.value !== 'minutes'; };
    if (mode) { mode.onchange = sync; sync(); }
  }
  function aiChapMinSave() {
    const clamp = (v, lo, hi, d) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
    localStorage.setItem('deck_ai_chap_min_mode', ['percent','minutes'].includes(getVal('setAiChapMinMode')) ? getVal('setAiChapMinMode') : 'topics');
    localStorage.setItem('deck_ai_chap_min_pct', String(clamp(getVal('setAiChapMinPct'), 1, 50, 15)));
    localStorage.setItem('deck_ai_chap_min_mins', String(clamp(getVal('setAiChapMinMins'), 0.5, 60, 3)));
  }
  // AI topic grouping depth (default 2) and groupings the user removed.
  // Settings ▸ AI ▸ AI remembers queue removals. Two switches: the first records
  // deliberate removals, the second lets queueing act on the list. The hint
  // carries the count, Manage opens the list, and both repaint from
  // `deck-queue-memory` without reopening Settings.
  function aiQueueMemUsePref() {
    try { return localStorage.getItem('deck_ai_f_queuememuse') !== '0'; } catch (e) { return true; }
  }
  function aiQueueMemPaint() {
    const hint = document.getElementById('setAiQueueMemHint'), btn = document.getElementById('setAiQueueMemManage');
    const useHint = document.getElementById('setAiQueueMemUseHint');
    let n = 0;
    try { n = typeof deckAiQueueRemoved === 'function' ? deckAiQueueRemoved().length : 0; } catch (e) { n = 0; }
    const useOn = aiQueueMemUsePref();
    if (hint) hint.textContent = n
      ? n + ' remembered removal' + (n === 1 ? '' : 's') + (useOn
        ? ' — smart fill, auto-add and new uploads skip them and close matches.'
        : ' — not applied: auto-add ignores the list while the use switch is off.')
      : 'Videos you take out of the Media library before finishing them are remembered here.';
    if (useHint) useHint.textContent = useOn
      ? 'Smart fill, auto-add and new uploads skip those videos and close matches.'
      : 'Recorded removals are kept but not applied: auto-add ignores the list.';
    if (btn) { btn.style.display = n ? '' : 'none'; btn.textContent = 'Manage ' + n + '…'; }
  }
  function aiQueueMemManage() {
    if (typeof msModal !== 'function') return;
    const bd = msModal('aiQueueMemModal', '', 'ms-modal');
    const paint = () => {
      const list = typeof deckAiQueueRemoved === 'function' ? deckAiQueueRemoved() : [];
      const rows = list.map(v =>
        '<div class="nch-row" style="display:flex;gap:12px;align-items:center;justify-content:space-between;">' +
          '<div style="min-width:0;">' +
            '<b>' + escHtml(String(v.t || v.u).slice(0, 120)) + '</b>' +
            '<div class="lp-m">' + escHtml([v.c, v.w > 0 ? v.w + '% watched' : '', v.at ? new Date(v.at).toLocaleDateString() : ''].filter(Boolean).join(' · ')) + '</div>' +
          '</div>' +
          '<button type="button" class="pin-btn" data-forget="' + escHtml(String(v.u)) + '">Forget</button>' +
        '</div>').join('');
      bd.querySelector('.modal').innerHTML =
        '<h2>Remembered library removals</h2>' +
        '<p class="lp-m">Videos you took out of the Media library before finishing them. ' +
          (aiQueueMemUsePref()
            ? 'Auto-add keeps them out, and new uploads like them are skipped.'
            : 'The use switch is off, so auto-add currently ignores them.') +
          ' Forget one to allow it again.</p>' +
        (rows ? '<div class="ev-list" style="max-height:320px;overflow:auto;">' + rows + '</div>' : '<div class="ms-empty">Nothing remembered.</div>') +
        '<div class="actions">' + (rows ? '<button type="button" class="pin-btn" data-forget-all="1">Forget all</button>' : '') + '<button type="button" class="primary" data-done="1">Done</button></div>';
      aiQueueMemPaint();
    };
    paint();
    bd.addEventListener('click', (e) => {
      if (e.target.closest('[data-done]')) { bd.remove(); return; }
      const one = e.target.closest('[data-forget]'), all = e.target.closest('[data-forget-all]');
      if (one && typeof deckAiQueueForgetKeys === 'function') {
        const n = deckAiQueueForgetKeys([one.getAttribute('data-forget')]);
        try { if (n > 0 && typeof deckToast === 'function') deckToast('Forgot 1 remembered removal.', 'info'); } catch (_e) { deckDebugCatch('92-ai-settings', _e); }
        paint();
      } else if (all && typeof deckAiQueueForgetAll === 'function') {
        const n = typeof deckAiQueueRemoved === 'function' ? deckAiQueueRemoved().length : 0;
        deckAiQueueForgetAll();
        try { if (n > 0 && typeof deckToast === 'function') deckToast('Forgot all ' + n + ' remembered removals.', 'info'); } catch (_e) { deckDebugCatch('92-ai-settings', _e); }
        paint();
      }
    });
  }
  try { window.addEventListener('deck-queue-memory', () => { try { aiQueueMemPaint(); } catch (e) {} }); } catch (e) {}
  // Save stays open now: re-sync AI rows/hints in place after a successful save.
  try { document.addEventListener('deck-settings-saved', () => { try { aiRowsSync(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:rows-resync', e); } }); } catch (e) {}
  function aiTopicLoad() {
    setVal('setAiTopicDepth', String(typeof hsTopicDepth === 'function' ? hsTopicDepth() : 2));
    const hint = document.getElementById('setAiTopicRemovedHint'), btn = document.getElementById('setAiTopicRestore');
    const paint = () => {
      const removed = typeof hsTopicRemoved === 'function' ? [...hsTopicRemoved()] : [];
      if (hint) { hint.textContent = removed.length ? removed.length + ' removed: ' + removed.slice(0, 4).map(k => k.split(' › ').pop()).join(', ') + (removed.length > 4 ? '…' : '') : 'None removed. Use × on a topic header to remove a grouping.'; hint.title = removed.join('\n'); }
      if (btn) btn.disabled = !removed.length;
    };
    if (btn) btn.onclick = () => { if (typeof hsTopicRestoreAll === 'function') hsTopicRestoreAll(); window.dispatchEvent(new CustomEvent('deck-topics-changed')); paint(); };
    paint();
  }
  function aiTopicSave() {
    const before = localStorage.getItem('deck_topic_depth') || '2', next = String(Math.min(5, Math.max(1, parseInt(getVal('setAiTopicDepth'), 10) || 2)));
    localStorage.setItem('deck_topic_depth', next);
    if (before !== next) window.dispatchEvent(new CustomEvent('deck-topics-changed'));
  }
  function aiRowsSave() {
    let vaultTask = null;
    try {
      try { aiChapMinSave(); aiTopicSave(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:chap-topic-save', e); }
      // The active key is exactly the one for this provider: never send the
      // previous provider's key to a different host.
      aiUiStash();
      const prov = aiProviderById(AIS.prov) || {};
      const k = AIS.vault.keys[aiKeyGroup(AIS.prov)] || '';
      vaultTask = aiVaultPersist({ vault: AIS.vault, key: k });
      localStorage.setItem('deck_ai_provider', AIS.prov);
      const b = getVal('aiBase').trim() || prov.base || '';
      if (b) localStorage.setItem('deck_ai_base', b.replace(/\/+$/, ''));
      const m = getVal('aiModel').trim();
      if (m) localStorage.setItem('deck_ai_model', m); else localStorage.removeItem('deck_ai_model');
      const r = getVal('aiReason').trim();
      if (r) localStorage.setItem('deck_ai_reason', r); else localStorage.removeItem('deck_ai_reason');
      aiProviderPaint();
      const tpl = (typeof scTplGet === 'function') ? (scTplGet() || {}) : {};
      tpl.on = getChecked('setSlotTpl');
      try { localStorage.setItem('deck_slot_tpl_v1', JSON.stringify(tpl)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:162', e); }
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
      try { localStorage.setItem('deck_hearing_v1', JSON.stringify(h)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:173', e); }
      try { if (typeof hearApply === 'function') hearApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:174', e); }
      localStorage.setItem('deck_autoduck', getChecked('setAutoDuck') ? '1' : '0');
      localStorage.setItem('deck_level_on', getChecked('setLevelSlots') ? '1' : '0');
      const dr = parseFloat(getVal('setDvrRate'));
      if ([1.25, 1.5, 2, 2.25, 2.5, 2.75, 3].includes(dr)) {
        try { localStorage.setItem('deck_dvr_rate', String(dr)); if (typeof DVR !== 'undefined') DVR.catchRate = dr; } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:179', e); }
      }
      localStorage.setItem('deck_smartfill', getChecked('setSmartFill') ? '1' : '0');
      try { const mq = document.getElementById('setManualQueue'); if (mq) localStorage.setItem('deck_manual_queue', mq.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:182', e); }
      localStorage.setItem('deck_watch_pl', getChecked('setArrivals') ? '1' : '0');
      localStorage.setItem('deck_gestures', getChecked('setGestures') ? '1' : '0');
      // Auto-chapters needs a configured model first — refuse with guidance.
      if (getChecked('setAiAutoChap')) {
        const hasKey = !!(typeof aiKey === 'function' ? aiKey() : getVal('aiKey').trim()) || !!getVal('aiKey').trim();
        const hasModel = !!(typeof aiModelConfigured === 'function' ? aiModelConfigured() : getVal('aiModel').trim()) || !!getVal('aiModel').trim();
        if (!hasKey || !hasModel) {
          setChecked('setAiAutoChap', false);
          localStorage.setItem('deck_ai_autochap', '0');
          deckSettingsNotice('Auto-chapters needs an API key + model first — set those above, then enable it.');
        } else localStorage.setItem('deck_ai_autochap', '1');
      } else localStorage.setItem('deck_ai_autochap', '0');
      // AI features (192/193): master + one switch each. On by default; they
      // only act once a key + model are set.
      {
        const sig = () => [localStorage.getItem('deck_ai_features')].concat((typeof DECK_AI_FEATURES !== 'undefined' ? DECK_AI_FEATURES : []).map(f => localStorage.getItem(f.key))).join(',');
        const was = sig();
        localStorage.setItem('deck_ai_features', getChecked('setAiFeatures') ? '1' : '0');
        localStorage.setItem('deck_ai_vision', getChecked('setAiVision') ? '1' : '0');
        try { (typeof DECK_AI_FEATURES !== 'undefined' ? DECK_AI_FEATURES : []).forEach(f => { if (document.getElementById(f.el)) localStorage.setItem(f.key, getChecked(f.el) ? '1' : '0'); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:201', e); }
        if (was !== sig()) { try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:202', e); } try { if (typeof homePaint === 'function') homePaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:202', e); } }
      }
      // Chat translation via AI needs a configured key + model first — refuse
      // with guidance and stay on Google.
      const tp = getVal('setTrProvider') === 'ai' ? 'ai' : 'google';
      if (tp === 'ai') {
        const hasKey = !!(typeof aiKey === 'function' ? aiKey() : getVal('aiKey').trim()) || !!getVal('aiKey').trim();
        const hasModel = !!(typeof aiModelConfigured === 'function' ? aiModelConfigured() : getVal('aiModel').trim()) || !!getVal('aiModel').trim();
        if (!hasKey || !hasModel) {
          setVal('setTrProvider', 'google');
          localStorage.setItem('deck_translate_provider', 'google');
          deckSettingsNotice('AI translation needs an API key + model first — set those above, then pick it again.');
        } else localStorage.setItem('deck_translate_provider', 'ai');
      } else localStorage.setItem('deck_translate_provider', 'google');
      const tl = getVal('setTrLang').trim() || 'en';
      try { localStorage.setItem('deck_translate_lang', tl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:217', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:218', e); }
    return vaultTask;
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(aiRowsSync, 120));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, aiRowsSave);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:225', e); }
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:240', e); }
      }, 150);
      return true;
    } catch (e) { return false; }
  }
  // ——— AI: presets (older entry points; now just provider picks) ———
  const AI_PRESETS = { go: 'opencode-go', free: 'opencode-free', openai: 'openai', local: 'ollama' };
  function aiPreset(name) {
    try {
      const id = AI_PRESETS[name] || (aiProviderById(name) ? name : '');
      if (!id) return false;
      aiProviderSwitch(id);
      // A preset means the provider's stock endpoint (and model, if it has one).
      const p = aiProviderById(id);
      setVal('aiBase', p.base);
      if (p.model) aiModelOptions(p.models, p.model);
      aiReasonHintPaint();
      aiModelsAutoSoon();
      try {
        const st = $set('aiTestStatus');
        if (st && !p.noKey && !getVal('aiKey').trim()) st.textContent = p.name + ' endpoint set — add your key; models load automatically.';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:259', e); }
      return true;
    } catch (e) { return false; }
  }
  // ——— AI: import from the OpenCode CLI auth file ———
  // The CLI keeps one API key per provider id. Deck maps those ids onto its
  // own providers, so OpenCode Go, OpenCode Zen and OpenRouter (and any other
  // provider the CLI knows) arrive as saved keys of their own.
  function aiCliProviderFor(id) {
    if (id === 'opencode-go') return 'opencode-go';
    if (id === 'opencode') return 'opencode-free';
    return aiProviderById(id) ? id : '';
  }
  function aiImportCliAuth(payload) {
    const st = $set('aiCliStatus');
    const say = (t) => { try { if (st) st.textContent = t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:import', e); } };
    try {
      const r = payload || {};
      const accounts = Array.isArray(r.accounts) ? r.accounts : [];
      if (!accounts.length) { say('No OpenCode CLI auth found.'); return false; }
      const found = [], unknown = [];
      accounts.forEach(a => {
        if (!a || !a.id) return;
        const key = r.keys && r.keys[a.id];
        if (!key) return;                       // a signed-in session, not an API key
        const provider = aiCliProviderFor(a.id);
        if (!provider) { unknown.push(a.id); return; }
        found.push({ id: a.id, provider, key });
      });
      if (!found.length) {
        say('CLI auth has no usable API keys' + (unknown.length ? ' (' + unknown.join(', ') + ' is not a Deck provider).' : '.'));
        return false;
      }
      // Go before Zen: both share the OpenCode key slot, so the subscription
      // key wins when the CLI stores one.
      found.sort((a, b) => (a.id === 'opencode-go' ? -1 : b.id === 'opencode-go' ? 1 : 0));
      aiStateInit();
      // Show the provider already in use when it came across, else the Go
      // subscription, else Zen, else OpenRouter, else the first one.
      const order = ['opencode-go', 'opencode-free', 'openrouter'];
      const pick = found.find(f => f.provider === AIS.prov) || found.find(f => order.indexOf(f.provider) >= 0) || found[0];
      // Switch first: leaving a provider stashes its draft, and an empty key
      // field drops that provider's key. The imported keys are written after,
      // so a stash can never wipe one of them.
      // Switch first, then store: leaving a provider stashes its draft, and
      // an empty key field drops that provider's key. Writing the imported
      // keys afterwards keeps a stash from touching one of them.
      if (pick.provider !== AIS.prov) aiProviderSwitch(pick.provider);
      const written = new Set();
      found.forEach(item => {
        const group = aiKeyGroup(item.provider);
        if (written.has(group)) return;
        written.add(group);
        AIS.vault.keys[group] = item.key;
        const p = aiProviderById(item.provider) || {};
        const cur = AIS.vault.prov[item.provider] || {};
        if (!cur.base && p.base) cur.base = p.base;
        if (!cur.model && p.model) cur.model = p.model;
        AIS.vault.prov[item.provider] = cur;
      });
      setVal('aiKey', AIS.vault.keys[aiKeyGroup(pick.provider)] || pick.key);
      aiUiStash(); aiProviderPaint();
      aiModelsAutoSoon();
      const names = found.map(f => (aiProviderById(f.provider) || {}).name || f.provider);
      const groups = new Set(found.map(f => aiKeyGroup(f.provider)));
      const extra = unknown.length ? ' Skipped: ' + unknown.join(', ') + '.' : '';
      say('Imported ' + names.join(', ') + ' (' + groups.size + ' key' + (groups.size === 1 ? '' : 's') + ' saved). Save to keep it.' + extra);
      try { errorLine.textContent = 'AI keys imported from the OpenCode CLI (' + names.join(', ') + '). Press Save.'; } catch (_e) { deckDebugCatch('92-ai-settings', _e); }
      return true;
    } catch (e) { say('Import failed.'); return false; }
  }
  async function aiImportCli() {
    const st = $set('aiCliStatus');
    const say = (t) => { try { if (st) st.textContent = t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:266', e); } };
    try {
      if (!window.deck || !window.deck.opencodeAuth) { say('Restart Deck for CLI import.'); return false; }
      say('Reading OpenCode CLI auth…');
      const r = await window.deck.opencodeAuth();
      if (!r || !r.ok) { say('No OpenCode CLI auth found.'); return false; }
      return aiImportCliAuth(r);
    } catch (e) { say('Import failed.'); return false; }
  }
  // All AI HTTP goes through the main-process bridge (no CORS, no page
  // origin); raw fetch is only a fallback for very old builds.
  async function aiHttp(url, key, body, headers) {
    try {
      if (window.deck && window.deck.aiFetch) {
        return await window.deck.aiFetch({ url, key, method: body != null ? 'POST' : 'GET', body: body != null ? body : undefined, headers: headers || undefined });
      }
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    try {
      const hh = Object.assign(key ? { Authorization: 'Bearer ' + key } : {}, headers || {});
      const r = await fetch(url, body != null
        ? { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hh), body }
        : { headers: hh });
      const text = await r.text().catch(() => '');
      let json = null;
      try { json = JSON.parse(text); } catch (_) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:304', _); }
      return { ok: r.ok, status: r.status, text, json };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  }
  // Model ids from any list shape: { data }, { models }, or a bare array
  // (Together, GitHub). Gemini prefixes ids with "models/".
  function aiListedModels(json) {
    const arr = Array.isArray(json) ? json : ((json && (json.data || json.models)) || []);
    return arr.map(m => typeof m === 'string' ? m : (m && (m.id || m.name)))
      .filter(id => typeof id === 'string' && id).map(id => id.replace(/^models\//, ''));
  }
  // Reasoning capabilities per model, when the provider reports them
  // (OpenRouter lists supported_efforts, default_effort and mandatory).
  function aiListedReasoning(json) {
    const arr = Array.isArray(json) ? json : ((json && (json.data || json.models)) || []);
    const out = new Map();
    arr.forEach(m => {
      if (!m || typeof m !== 'object') return;
      const id = m.id || m.name;
      const meta = m.reasoning;
      if (!id || !meta || typeof meta !== 'object') return;
      const supported = Array.isArray(meta.supported_efforts) ? meta.supported_efforts.filter(x => typeof x === 'string' && x) : [];
      out.set(String(id), { supported, default: String(meta.default_effort || ''), mandatory: !!meta.mandatory, maxTokens: !!meta.supports_max_tokens });
    });
    return out;
  }
  function aiAudioModelLabel(status){return {audio:'Audio input',unsupported:'No audio input listed',unreliable:'Not for audio transcription',unknown:'Audio support unknown'}[status]||'Audio support unknown';}
  async function aiAudioModelTags(provider,models){
    try{const result=await window.deck?.transcription?.({action:'audio-models',provider,models});return new Map((result?.models||[]).map(row=>[row.model,row.status]));}catch(_){return new Map();}
  }
  // Embedding / speech / image models can't write text replies.
  const AI_NON_CHAT = /(^|[-_/.])(embed|embedding|whisper|tts|dall-e|moderation|transcribe|rerank|image|imagen|veo|sora|audio|realtime|guard|clip|stable-diffusion|flux)([-_/.]|$)/i;
  // ——— AI: load model list from the endpoint ———
  async function aiModelsRefresh(options={}) {
    const sel = $set('aiModel'), st = $set('aiTestStatus');
    const ticket=++aiModelListTicket,provider=AIS.prov,button=$set('aiModelsRefresh');let current=()=>ticket===aiModelListTicket;
    const say = (t) => { try { if (st&&current()) st.textContent = t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:320', e); } };
    try {
      aiStateInit();
      const p = aiProviderById(AIS.prov) || {};
      const base = (getVal('aiBase') || aiBase()).trim().replace(/\/+$/, '');
      const key = getVal('aiKey').trim();
      current=()=>ticket===aiModelListTicket&&$set('settingsModal')?.classList.contains('open')&&AIS.prov===provider&&getVal('aiBase').trim().replace(/\/+$/,'')===base&&getVal('aiKey').trim()===key;
      const openCode = aiOpenCodeBase(base), zenBase = base.replace('/go/v1', '/v1');
      if (/YOUR-/.test(base)) { say('Replace the YOUR-… part of the endpoint URL first.'); return false; }
      if (!key && !openCode && !aiLocalBase(base)) { say('Add your API key first.'); return false; }
      say('Loading models…');
      if(button)button.disabled=true;
      const anthropic = aiProtocol(base) === 'anthropic';
      const url = anthropic ? base + '/models?limit=1000' : (p.modelsUrl && base === p.base ? p.modelsUrl : base + '/models');
      // OpenCode's catalog is public. Do not send a key just to browse it.
      const auth = aiAuth(base, openCode ? '' : key);
      // Cache catalog metadata only in memory. Credentials never enter local
      // storage here; concurrent opens/provider syncs share one request.
      const cacheKey=JSON.stringify([provider,base,key]);let catalog=aiModelCatalogs.get(cacheKey);
      if(!catalog?.task&&(!options.automatic||!catalog?.result||Date.now()-catalog.at>300000)){
        catalog={at:0};catalog.task=Promise.all([aiHttp(url,auth.key,null,auth.headers),openCode&&zenBase!==base?aiHttp(zenBase+'/models',''):Promise.resolve(null)]).then(result=>{catalog.result=result;catalog.at=Date.now();catalog.task=null;if(!result[0]?.ok)aiModelCatalogs.delete(cacheKey);return result;});
        aiModelCatalogs.set(cacheKey,catalog);if(aiModelCatalogs.size>40)aiModelCatalogs.delete(aiModelCatalogs.keys().next().value);
      }
      const [r,free]=await(catalog.task||Promise.resolve(catalog.result));
      if(!current())return false;
      let ids = r.ok ? Array.from(new Set(aiListedModels(r.json).concat(free && free.ok ? aiListedModels(free.json).filter(aiFreeModel) : []))) : [];
      // A provider that reports per-model reasoning (OpenRouter) tells us
      // which efforts a model actually takes.
      try { const meta = aiListedReasoning(r.json); if (meta.size) aiModelReasoningStore(meta); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:reasoning-meta', e); }
      // No list endpoint (Perplexity, Cohere's compatibility API, Bedrock…):
      // offer the provider's known models instead of failing.
      if (!ids.length && p.models && p.models.length && (r.ok || r.status === 404 || r.status === 405)) {
        aiModelOptions(p.models, getVal('aiModel') || p.model || p.models[0]);
        say(p.name + ' has no model list here — showing its main models. Pick one, then Test.');
        return true;
      }
      if (!r.ok) {
        const why = r.status ? 'HTTP ' + r.status + ' ' + String(r.text || '').slice(0, 80) : (r.error || 'no response');
        // A dead local server is a setup step, not a provider error: name the app
        // that should be listening so the fix is obvious.
        const local = !r.status && aiLocalBase(base);
        say('Models failed: ' + why + (local ? ' Start ' + (p.name || 'the local server') + ', then Refresh models.' : ''));
        return false;
      }
      if (!ids.length) { say('No models listed.'); return false; }
      const audioTags=await aiAudioModelTags(provider,ids);if(!current())return false;
      const chat = ids.filter(id => !AI_NON_CHAT.test(id)||audioTags.get(id)==='audio');
      if (chat.length) ids = chat;
      // Keep a model the viewer already chose, but never a generic fallback:
      // "gpt-4o-mini" is not a model id on gateways like OpenRouter.
      const stored = (localStorage.getItem('deck_ai_model') || '').trim();
      const cur = openCode ? (getVal('aiModel') || aiModel()).replace(/^opencode(?:-go)?\//, '') : (getVal('aiModel') || stored);
      if(cur&&!ids.includes(cur)&&!(openCode&&aiStructuredModel(cur)))ids.unshift(cur);
      sel.innerHTML = '';
      ids.sort((a, b) => openCode ? Number(aiFreeModel(b)) - Number(aiFreeModel(a)) || a.localeCompare(b) : a.localeCompare(b)).forEach(id => {
        const o = document.createElement('option'); o.value = id;
        o.disabled = openCode && aiStructuredModel(id);
        o.textContent = id + (o.disabled ? ' (structured decisions only)' : openCode && aiFreeModel(id) ? ' (Free)' : '')+' - '+aiAudioModelLabel(audioTags.get(id));
        sel.appendChild(o);
      });
      const usable = id => !(openCode && aiStructuredModel(id));
      sel.value = ids.includes(cur) && usable(cur) ? cur : (p.model && ids.includes(p.model) ? p.model : ids.find(usable));
      // The list was rebuilt: the search field in front of it follows along.
      deckSearchSelectRefresh(sel);
      aiReasonHintPaint();
      say(ids.length + (ids.length === 1 ? ' model' : ' models') + '. Pick one, then Save.' + (free && !free.ok ? ' Extra free models unavailable; try Refresh models again.' : ''));
      return true;
    } catch (e) { say('Models failed. Use Refresh models to retry.'); return false; }
    finally{if(ticket===aiModelListTicket&&button)button.disabled=false;}
  }
  async function aiTestNow() {
    const st=$set('aiTestStatus'),say=text=>{if(st)st.textContent=text;};
    try {
      aiStateInit();
      const key=getVal('aiKey').trim(),rawBase=getVal('aiBase').trim().replace(/\/+$/,''),rawModel=getVal('aiModel').trim();
      if(!key&&!aiLocalBase(rawBase)){say('Add your API key first.');return false;}
      if(!rawModel){say('Pick a model first; use Refresh models if the list is unavailable.');return false;}
      const model=aiOpenCodeBase(rawBase)?rawModel.replace(/^opencode(?:-go)?\//,''):rawModel;
      const base=aiOpenCodeBase(rawBase)&&aiFreeModel(model)?rawBase.replace('/go/v1','/v1'):rawBase;
      const route={provider:AIS.prov,base,model,key:key||'local',reasoning:getVal('aiReason').trim()};
      say('Testing\u2026');
      const text=await aiComplete([{role:'user',content:'Reply with exactly: OK'}],64,{...aiUsageContext({feature:'AI connection test'}),route});
      say('Works \u2014 model replied: '+String(text).slice(0,40));return true;
    }catch(error){
      const text=String(error.message||error).slice(0,160);
      const base=getVal('aiBase').trim().replace(/\/+$/,'');
      const local=aiLocalBase(base)&&/refused the connection|Could not reach|Timed out|Cannot resolve/i.test(text);
      say('Test failed: '+text+(local?' Start '+((aiProviderById(AIS.prov)||{}).name||'the local server')+' and retry.':''));
      return false;
    }
  }
  try {
    aiStateInit();
    aiProviderPaint();
    const b = (id, fn) => { const el = $set(id); if (el) el.addEventListener('click', fn); };
    const ps = $set('aiProvider');
    if (ps) ps.addEventListener('change', () => aiProviderSwitch(ps.value));
    b('aiGetKey', () => {
      const p = aiProviderById(AIS.prov);
      if (!p || !p.keyUrl) return;
      try { if (window.deck && window.deck.openExternal) window.deck.openExternal(p.keyUrl); else window.open(p.keyUrl, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:404', e); }
    });
    b('aiKeyShow', () => {
      const k = $set('aiKey'), btn = $set('aiKeyShow');
      if (!k || !btn) return;
      const show = k.type === 'password';
      k.type = show ? 'text' : 'password';
      const label = show ? 'Hide API key' : 'Show API key';
      if (btn.dataset.iconOnly !== '1') btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    });
    b('aiKeyClear', () => {
      setVal('aiKey', '');
      aiUiStash(); aiProviderPaint();
      const st = $set('aiTestStatus');
      if (st) st.textContent = 'Key removed for ' + ((aiProviderById(AIS.prov) || {}).name || 'this provider') + ' — Save to make it stick.';
    });
    b('aiImportCli', () => aiImportCli());
    b('aiModelsRefresh', () => aiModelsRefresh());
    b('aiTest', () => aiTestNow());
    const modelSel = $set('aiModel');
    if (modelSel) modelSel.addEventListener('change', aiReasonHintPaint);
    const reasonSel = $set('aiReason');
    if (reasonSel) reasonSel.addEventListener('change', () => { aiUiStash(); aiReasonHintPaint(); });
    const baseInput = $set('aiBase');
    if (baseInput){baseInput.addEventListener('change',aiReasonHintPaint);baseInput.addEventListener('input',aiModelsAutoSoon);baseInput.addEventListener('change',aiModelsAutoSoon);}
    $set('aiKey')?.addEventListener('input',aiModelsAutoSoon);
    const modal=$set('settingsModal');if(modal)new MutationObserver(()=>{if(!modal.classList.contains('open')){clearTimeout(aiModelAutoTimer);aiModelListTicket++;const button=$set('aiModelsRefresh');if(button)button.disabled=false;}}).observe(modal,{attributes:true,attributeFilter:['class']});
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:423', e); }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'AI setup (provider, key, model)…', run: () => aiOpenSettings(), hay: 'ai setup settings key model configure provider openai anthropic claude gemini grok mistral deepseek groq openrouter ollama azure bedrock' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:429', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      aiSettings: () => aiOpenSettings(),
      aiPreset: (n) => aiPreset(n),
      aiProviderSwitch: (id) => aiProviderSwitch(id),
      aiDraft: () => ({ prov: AIS.prov, keys: Object.keys(AIS.vault.keys), prov2: JSON.parse(JSON.stringify(AIS.vault.prov)) }),
      aiImportCli: () => aiImportCli(),
      aiImportCliAuth: (payload) => aiImportCliAuth(payload),
      aiModelsRefresh: () => aiModelsRefresh(),
      aiTestNow: () => aiTestNow(),
      aiReasonClamp: (model, effort) => aiReasonClamp(model, effort),
      aiModelReasoning: (model) => aiModelReasoning(model),
      aiRowsSync: () => { aiRowsSync(); return true; },
      aiRowsSave: () => { Promise.resolve(aiRowsSave()).catch(() => {}); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('92-ai-settings:443', e); }
