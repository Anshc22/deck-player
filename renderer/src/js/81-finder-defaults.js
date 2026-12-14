  // ═══ Slot finder (Ctrl+K → "slot:…") ═══
  // Fuzzy-jump to any loaded slot by label, URL or number. Wraps the palette
  // builder (outermost, so it sees the query first) and renders slot rows
  // with the same list/keyboard behaviour as normal palette items.
  function slotFinderRows(q) {
    q = String(q || '').replace(/^slot:/i, '').trim().toLowerCase();
    const rows = [];
    try {
      for (let i = 0; i < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 9); i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        const label = (function() { try { if (typeof slotDisplayLabel === 'function') return slotDisplayLabel(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:12', e); } return String(s.label || s.url || ''); })();
        const hay = ('s' + (i + 1) + ' slot ' + (i + 1) + ' ' + label + ' ' + s.url).toLowerCase();
        if (q && hay.indexOf(q) < 0) {
          // fuzzy fallback: every char in order
          let li = 0, ok = true;
          for (const ch of q) { const at = hay.indexOf(ch, li); if (at < 0) { ok = false; break; } li = at + 1; }
          if (!ok) continue;
        }
        rows.push({ i, label: 'Slot ' + (i + 1) + ' · ' + label.slice(0, 60) + (i === activeSlot ? '  (active)' : ''), url: s.url });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:22', e); }
    return rows;
  }
  function slotFinderGo(i) {
    try {
      setActiveSlot(i);
      if (typeof focusMode !== 'undefined' && focusMode && typeof applyFocusMode === 'function') applyFocusMode();
      try { deckRecordPalette('Go to slot'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:29', e); }
      try { closePalette(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:30', e); }
      return true;
    } catch (e) { return false; }
  }
  try {
    const __bpiSlot = buildPaletteItems;
    buildPaletteItems = function(q) {
      const qq = String(q || '');
      if (/^\s*slot:/i.test(qq)) {
        try {
          const rows = slotFinderRows(qq);
          paletteItems = rows.map(r => ({ label: r.label, hay: r.url, run: () => slotFinderGo(r.i) }));
          paletteIndex = 0;
          if (deckPaletteCollecting) return;
          paletteList.innerHTML = '';
          if (!rows.length) paletteList.innerHTML = '<div class="palette-item">No loaded slot matches.</div>';
          paletteItems.slice(0, 14).forEach((it, idx) => {
            const div = document.createElement('div');
            div.className = 'palette-item' + (idx === paletteIndex ? ' active' : '');
            div.textContent = it.label;
            div.addEventListener('click', () => { try { it.run(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:49', e); } });
            paletteList.appendChild(div);
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:52', e); }
        return;
      }
      return __bpiSlot.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:57', e); }
  // ═══ Slot template: new slots inherit your speed/volume/zoom/sleep ═══
  const SCTPL_KEY = 'deck_slot_tpl_v1';
  function scTplGet() { try { return JSON.parse(localStorage.getItem(SCTPL_KEY) || 'null') || null; } catch (e) { return null; } }
  function scTplFlags() {
    const t = scTplGet();
    if (!t || t.on === false) return {};
    const f = {};
    if (typeof t.speed === 'number') f.speed = t.speed;
    if (typeof t.volume === 'number') f.volume = t.volume;
    if (t.muted === true) f.muted = true;
    if (t.quality) f.quality = t.quality;
    if (t.cc === true) f.cc = true;
    if (t.zoom && typeof t.zoom === 'object') f.zoom = t.zoom;
    return f;
  }
  function scTplSaveFromSlot(i) {
    try {
      const s = slots[i];
      if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      const snap = (typeof imemSnap === 'function') ? imemSnap(s) : {};
      const t = { on: true, ts: Date.now() };
      ['speed', 'volume', 'muted', 'quality', 'cc', 'zoom'].forEach(k => { if (snap[k] !== undefined) t[k] = snap[k]; });
      localStorage.setItem(SCTPL_KEY, JSON.stringify(t));
      errorLine.textContent = 'Slot template saved from slot ' + (i + 1) + ' — new slots inherit ' + imemDescribe(t) + '.';
      return true;
    } catch (e) { return false; }
  }
  // ═══ Per-channel defaults (template < channel < per-video memory) ═══
  const CHDEF_KEY = 'deck_chan_prefs_v1';
  function chDefAll() { try { return JSON.parse(localStorage.getItem(CHDEF_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function chDefSave(m) { try { localStorage.setItem(CHDEF_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:88', e); } }
  // Channel key knowable synchronously at load time (deferred pass in 85
  // covers YouTube videos, whose channel arrives with vinfo).
  function chDefKeyAtLoad(parsed) {
    try {
      if (!parsed) return null;
      const k = parsed.kind || '';
      if ((k === 'twitch' || k === 'twitch-vod') && parsed.channel) return { key: 'twitch:' + String(parsed.channel).toLowerCase(), name: parsed.channel, platform: 'twitch' };
      if ((k === 'kick' || k === 'kick-vod') && parsed.channel) return { key: 'kick:' + String(parsed.channel).toLowerCase(), name: parsed.channel, platform: 'kick' };
      if (k === 'youtube-channel' && parsed.id) return { key: 'ytchan:' + parsed.id, name: parsed.label || parsed.id, platform: 'youtube' };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:98', e); }
    return null;
  }
  function chDefFlagsForParsed(parsed) {
    const ck = chDefKeyAtLoad(parsed);
    if (!ck) return {};
    const d = chDefAll()[ck.key];
    if (!d) return {};
    const f = {};
    if (typeof d.speed === 'number') f.speed = d.speed;
    if (typeof d.volume === 'number') f.volume = d.volume;
    if (d.muted === true) f.muted = true;
    if (d.quality) f.quality = d.quality;
    if (d.cc === true) f.cc = true;
    return f;
  }
  function chDefSameUrl(slot, raw) {
    try {
      const cur = slots[slot];
      if (!cur || !cur.url) return false;
      if (typeof imemKey === 'function') return imemKey(cur.url) === imemKey(raw);
      return deckCanonUrl(cur.url) === deckCanonUrl(raw);
    } catch (e) { return false; }
  }
  try {

    deckHook('loadUrl', '81-finder-defaults-__loadUrlChan', function(next, args) { const __loadUrlChan = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
      try {
        const slot = (typeof targetSlot === 'number') ? targetSlot : activeSlot;
        const parsed = (typeof parseUrl === 'function') ? parseUrl(raw) : null;
        if (parsed && !chDefSameUrl(slot, raw)) {
          // Template first, channel defaults on top; per-video memory (50,
          // inner wrapper) still wins for keys it stored.
          const flags = Object.assign({}, scTplFlags(), chDefFlagsForParsed(parsed));
          if (Object.keys(flags).length) {
            pendingSlotFlagsMap[slot] = Object.assign({}, flags, pendingSlotFlagsMap[slot] || {});
          }
          // YouTube video: channel arrives with vinfo — deferred pass fills
          // speed/volume/muted later if the slot is still untouched and has
          // no per-video memory (which always wins).
          if (parsed.kind === 'youtube' && parsed.id) chDefDeferred(slot, raw);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:140', e); }
      return __loadUrlChan.apply(this, arguments);
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:143', e); }
  // Deferred YouTube-video pass: apply channel defaults once vinfo lands,
  // only if nothing else claimed the slot (no video memory, no user edits).
  function chDefDeferred(slot, raw) {
    try {
      if (typeof imemGet === 'function' && imemGet(raw)) return;
      setTimeout(() => {
        try {
          const s = slots[slot];
          if (!s || s.url !== raw || s._chdefDone) return;
          s._chdefDone = true;
          const ch = (typeof deckSlotChannel === 'function') ? deckSlotChannel(slot) : null;
          if (!ch || !ch.key) return;
          const d = chDefAll()[ch.key];
          if (!d) return;
          let changed = false;
          if (typeof d.speed === 'number' && !(s.speed > 0)) { s.speed = d.speed; changed = true; }
          if (typeof d.volume === 'number' && typeof s.volume !== 'number') { s.volume = d.volume; changed = true; }
          if (d.muted === true && !s.muted) { s.muted = true; changed = true; }
          if (!changed) return;
          try { applySlotSpeed(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:163', e); }
          try { applySlotVolume(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:164', e); }
          try { applyAudioStates(); updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:165', e); }
          errorLine.textContent = 'Slot ' + (slot + 1) + ': channel defaults for ' + (ch.name || ch.key) + '.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:167', e); }
      }, 9000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:169', e); }
  }
  function chDefFromSlot(i) {
    try {
      const ch = (typeof deckSlotChannel === 'function') ? deckSlotChannel(i) : null;
      const s = slots[i];
      let key = ch && ch.key, name = ch && (ch.name || ch.key);
      if (!key && s && s.parsed && s.parsed.kind === 'youtube-channel' && s.parsed.id) { key = 'ytchan:' + s.parsed.id; name = s.label || s.parsed.id; }
      if (!key) { errorLine.textContent = 'Channel unknown yet (YouTube resolves it in a few seconds) — try again shortly.'; return false; }
      chDefDialog(key, name || key);
      return true;
    } catch (e) { return false; }
  }
  function chDefDialog(key, name) {
    try {
      const cur = chDefAll()[key] || {};
      const bd = msModal('chdefModal', '<h2>Defaults · ' + escHtml(String(name).slice(0, 40)) + '</h2>' +
        '<p class="hint">Applied to new slots from this channel. Per-video settings still win.</p>' +
        '<div class="ev-list">' +
        '<label>Speed <input id="chdSpeed" type="number" min="0.25" max="4" step="0.25" style="width:70px" value="' + (cur.speed != null ? cur.speed : '') + '" placeholder="1"></label>' +
        '<label>Volume <input id="chdVol" type="number" min="0" max="100" step="1" style="width:70px" value="' + (cur.volume != null ? cur.volume : '') + '" placeholder="100"></label>' +
        '<label>Quality <select id="chdQ"><option value="">auto</option>' +
        [2160, 1440, 1080, 720, 480, 360].map(q => '<option value="' + q + '"' + (String(cur.quality) === String(q) ? ' selected' : '') + '>' + q + 'p</option>').join('') + '</select></label>' +
        '<label><input id="chdMuted" type="checkbox"' + (cur.muted ? ' checked' : '') + '> Muted</label>' +
        '<label><input id="chdCc" type="checkbox"' + (cur.cc ? ' checked' : '') + '> Captions</label>' +
        '</div><div class="actions"><button type="button" id="chdDel">Clear</button><button type="button" class="primary" id="chdSave">Save</button><button type="button" id="chdClose">Close</button></div>', 'ms-modal');
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:195', e); } };
      bd.querySelector('#chdClose').addEventListener('click', close);
      bd.querySelector('#chdDel').addEventListener('click', () => { const m = chDefAll(); delete m[key]; chDefSave(m); errorLine.textContent = 'Channel defaults cleared.'; close(); });
      bd.querySelector('#chdSave').addEventListener('click', () => {
        const g = (id) => { const el = bd.querySelector(id); return el ? el.value.trim() : ''; };
        const d = {};
        const sp = parseFloat(g('#chdSpeed')); if (sp > 0) d.speed = sp;
        const vo = parseInt(g('#chdVol'), 10); if (isFinite(vo)) d.volume = Math.max(0, Math.min(100, vo));
        const q = g('#chdQ'); if (q) d.quality = q;
        if (bd.querySelector('#chdMuted').checked) d.muted = true;
        if (bd.querySelector('#chdCc').checked) d.cc = true;
        d.name = String(name).slice(0, 60); d.ts = Date.now();
        const m = chDefAll(); m[key] = d; chDefSave(m);
        errorLine.textContent = Object.keys(d).length > 2 ? ('Channel defaults saved (' + imemDescribe(d) + ').') : 'Channel defaults saved.';
        close();
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:211', e); }
  }
  function chDefManager() {
    try {
      const m = chDefAll();
      const keys = Object.keys(m).sort((a, b) => (m[b].ts || 0) - (m[a].ts || 0));
      const bd = msModal('chdefList', '<h2>Channel defaults</h2>' +
        (keys.length ? keys.map(k => '<div class="nch-row" data-k="' + escHtml(k) + '"><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="del">×</button></div>').join('')
          : '<div class="ms-empty">None yet — slot menu → Extras → Channel default.</div>') +
        '<div class="actions"><button type="button" class="primary" id="chdDone">Done</button></div>', 'ms-modal');
      bd.querySelectorAll('.nch-row .lp-m').forEach(el => {
        const k = el.closest('.nch-row').dataset.k;
        el.textContent = (m[k].name || k) + ' — ' + imemDescribe(m[k]);
      });
      bd.querySelector('#chdDone').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:225', e); } });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a="del"]');
        if (!b) return;
        const k = b.closest('.nch-row').dataset.k;
        const mm = chDefAll(); delete mm[k]; chDefSave(mm);
        b.closest('.nch-row').remove();
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:233', e); }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Go to slot… (type slot: in the palette)', run: () => { try { openPalette(); const pi = document.getElementById('paletteInput'); if (pi) { pi.value = 'slot:'; pi.dispatchEvent(new Event('input')); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:238', e); } }, hay: 'slot finder jump goto focus' },
        { label: 'Slot template: save active slot as the default', run: () => scTplSaveFromSlot(activeSlot), hay: 'slot template default new inherit' },
        { label: 'Slot template: on / off', run: () => { const t = scTplGet() || {}; t.on = t.on === false; localStorage.setItem(SCTPL_KEY, JSON.stringify(t)); errorLine.textContent = 'Slot template ' + (t.on === false ? 'off.' : 'on.'); }, hay: 'slot template toggle' },
        { label: 'Channel defaults…', run: () => chDefManager(), hay: 'channel defaults per speed volume' },
        { label: 'Channel default: save for the active slot', run: () => chDefFromSlot(activeSlot), hay: 'channel default save current' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:244', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      slotFinder: (q) => slotFinderRows(q).map(r => ({ slot: r.i + 1, label: r.label, url: r.url })),
      slotGo: (i) => slotFinderGo(i),
      chanDefaults: (key, d) => {
        if (key && d !== undefined) { const m = chDefAll(); if (d) m[key] = d; else delete m[key]; chDefSave(m); return true; }
        return chDefAll();
      },
      chanFlags: (parsed) => chDefFlagsForParsed(parsed),
      slotTemplate: (t) => {
        if (t !== undefined) { localStorage.setItem(SCTPL_KEY, JSON.stringify(t)); return true; }
        return scTplGet();
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('81-finder-defaults:260', e); }
