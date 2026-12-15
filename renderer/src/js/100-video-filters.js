  // ═══ Video filters: block channels and title words ═══
  // Blocked channels and words never appear in Up Next, the VOD browser, the
  // live dashboard, suggestions, new-upload badges or auto-queue. Your queue,
  // history, favorites and explicit search results are untouched.
  // Channels match by id, @handle or name (case-insensitive); words match
  // video-title substrings. Managed in Settings → Video filters, or
  // right-click any channel → Block / Unblock.
  const BLOCK_KEY = 'deck_blocked_v1';
  function normChanKey(s) { return String(s || '').trim().toLowerCase().replace(/^@/, ''); }
  function deckBlocked() {
    try {
      const m = deckJsonCacheGet(BLOCK_KEY, (raw) => { try { return JSON.parse(raw || '{}') || {}; } catch (e) { return {}; } }) || {};
      const vids = Array.isArray(m.videos) ? m.videos : [];
      return {
        channels: Array.isArray(m.channels) ? m.channels.map(normChanKey).filter(Boolean) : [],
        keywords: Array.isArray(m.keywords) ? m.keywords.map(s => String(s || '').trim().toLowerCase()).filter(Boolean) : [],
        videos: vids.filter(v => v && (v.u || v.t)).map(v => ({ u: String(v.u || ''), t: String(v.t || ''), label: String(v.label || v.t || v.u || '') })).slice(0, 500)
      };
    } catch (e) { return { channels: [], keywords: [], videos: [] }; }
  }
  function deckBlockedSave(bl) {
    try {
      const clean = (arr) => Array.from(new Set((arr || []).map(normChanKey).filter(Boolean))).slice(0, 500);
      const cleanKw = (arr) => Array.from(new Set((arr || []).map(s => String(s || '').trim().toLowerCase()).filter(Boolean))).slice(0, 500);
      const cleanVid = (arr) => (Array.isArray(arr) ? arr : []).filter(v => v && (v.u || v.t))
        .map(v => ({ u: String(v.u || ''), t: String(v.t || ''), label: String(v.label || v.t || v.u || '').slice(0, 80), at: +v.at || 0 })).slice(0, 500);
      localStorage.setItem(BLOCK_KEY, JSON.stringify({ channels: clean(bl.channels), keywords: cleanKw(bl.keywords), videos: cleanVid(bl.videos) }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:28', e); }
  }
  function deckIsChanBlocked(ref) {
    try { return deckBlocked().channels.indexOf(normChanKey(ref)) >= 0; } catch (e) { return false; }
  }
  // { url, title, channel, channelId, name, label } → true when blocked.
  function deckBlockedVideo(o) {
    try {
      o = o || {};
      const bl = deckBlocked();
      if (!bl.channels.length && !bl.keywords.length && !(bl.videos || []).length) return false;
      const keys = [];
      ['channelId', 'channel', 'name', 'label'].forEach(k => {
        let v = normChanKey(o[k]);
        if (v) keys.push(v);
        // "Platform · Name" labels: also match the bare name.
        if (k === 'label' && o[k]) {
          const bare = normChanKey(String(o[k]).replace(/^(YouTube|Twitch|Kick)\s*·\s*/i, ''));
          if (bare) keys.push(bare);
        }
      });
      const url = String(o.url || '');
      if (url) {
        keys.push(url.toLowerCase());
        try {
          const p = parseUrl(url);
          if (p) {
            if (p.channelId) keys.push(normChanKey(p.channelId));
            if (p.channel) keys.push(normChanKey(p.channel));
            if (p.handle) { keys.push(normChanKey('@' + p.handle)); keys.push(normChanKey(p.handle)); }
            if (p.legacy) keys.push(normChanKey(p.legacy));
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:60', e); }
      }
      if (keys.some(k => bl.channels.indexOf(k) >= 0)) return true;
      const title = String(o.title || '').toLowerCase();
      if (title && bl.keywords.some(k => k && title.indexOf(k) >= 0)) return true;
      // Blocked videos: exact canonical URL, or the exact title (case-insensitive).
      try {
        const vids = bl.videos || [];
        if (vids.length) {
          let canon = '';
          try { if (typeof deckCanonUrl === 'function' && url) canon = deckCanonUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:70', e); }
          for (let j = 0; j < vids.length; j++) {
            const v = vids[j] || {};
            if (v.u && canon && v.u === canon) return true;
            if (v.t && title && v.t === title) return true;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:77', e); }
      return false;
    } catch (e) { return false; }
  }
  function deckBlockRefreshViews() {
    try { if (typeof renderRelated === 'function') renderRelated(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:82', e); }
    try { if (document.getElementById('vodBrowser') && document.getElementById('vodBrowser').classList.contains('open') && typeof vbPicks === 'function') { vbPicks(); vbRender(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:83', e); }
  }
  function deckBlockToggle(ref, display) {
    try {
      const key = normChanKey(ref);
      if (!key) { errorLine.textContent = 'Nothing blockable here.'; return false; }
      const bl = deckBlocked();
      const at = bl.channels.indexOf(key);
      if (at >= 0) {
        bl.channels.splice(at, 1);
        errorLine.textContent = 'Unblocked ' + (display || key) + ' — it can appear again.';
      } else {
        bl.channels.push(key);
        errorLine.textContent = 'Blocked ' + (display || key) + ' — hidden from Up Next, VODs and suggestions.';
      }
      deckBlockedSave(bl);
      deckBlockRefreshViews();
      return at < 0;
    } catch (e) { return false; }
  }
  function deckBlockedVideoKey(url, title) {
    let canon = '';
    try { if (typeof deckCanonUrl === 'function' && url) canon = deckCanonUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:105', e); }
    const t = String(title || '').trim().toLowerCase();
    return { u: canon, t };
  }
  function deckBlockVideoToggle(url, title, display) {
    try {
      const k = deckBlockedVideoKey(url, title);
      if (!k.u && !k.t) { errorLine.textContent = 'Nothing blockable here.'; return false; }
      const bl = deckBlocked();
      const at = bl.videos.findIndex(v => (v.u && k.u && v.u === k.u) || (v.t && k.t && v.t === k.t));
      const name = String(display || title || url || 'video').slice(0, 60);
      if (at >= 0) {
        bl.videos.splice(at, 1);
        errorLine.textContent = 'Unblocked ' + name + ' — it can appear again.';
      } else {
        bl.videos.push({ u: k.u, t: k.t, label: name, at: Date.now() });
        errorLine.textContent = 'Blocked ' + name + ' — hidden from Up Next, VODs and suggestions.';
      }
      deckBlockedSave(bl);
      deckBlockRefreshViews();
      return at < 0;
    } catch (e) { return false; }
  }
  // Settings wiring (Video filters section).
  function deckBlockVideosPaint() {
    try {
      const box = document.getElementById('setBlockVideos');
      if (!box) return;
      const vs = deckBlocked().videos;
      box.innerHTML = vs.length ? vs.map((v, j) => '<div class="nch-row" data-j="' + j + '"><b></b><span class="tg-sp"></span><button type="button" title="Unblock">×</button></div>').join('') : '<div class="ms-empty">None — right-click any video → Block.</div>';
      box.querySelectorAll('.nch-row b').forEach((b, j) => { b.textContent = (vs[j] && vs[j].label) || ''; });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:136', e); }
  }
  function deckBlockSyncSettings() {
    try {
      const bl = deckBlocked();
      const c = document.getElementById('setBlockChannels');
      if (c) c.value = bl.channels.join('\n');
      const k = document.getElementById('setBlockKeywords');
      if (k) k.value = bl.keywords.join(', ');
      deckBlockVideosPaint();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:146', e); }
  }
  function deckBlockSaveSettings() {
    try {
      const prev = deckBlocked();
      const prevSig = JSON.stringify([prev.channels, prev.keywords]);
      const c = document.getElementById('setBlockChannels');
      const k = document.getElementById('setBlockKeywords');
      deckBlockedSave({
        channels: c ? String(c.value || '').split(/\r?\n/) : prev.channels,
        keywords: k ? String(k.value || '').split(',') : prev.keywords,
        videos: prev.videos
      });
      const next = deckBlocked();
      if (JSON.stringify([next.channels, next.keywords]) !== prevSig) deckBlockRefreshViews();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:158', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(deckBlockSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, deckBlockSaveSettings);
    const vb = document.getElementById('setBlockVideos');
    if (vb && !vb.dataset.wired) {
      vb.dataset.wired = '1';
      vb.addEventListener('click', (e) => {
        const row = e.target.closest('.nch-row');
        if (!row || e.target.tagName !== 'BUTTON') return;
        try {
          const bl = deckBlocked();
          bl.videos.splice(+row.dataset.j, 1);
          deckBlockedSave(bl);
          deckBlockVideosPaint();
          deckBlockRefreshViews();
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:177', err); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:180', e); }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Blocked channels, videos & words…', run: () => { try { document.getElementById('settingsBtn').click(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:184', e); } setTimeout(() => { try { const secs = Array.from(document.querySelectorAll('#settingsModal .settings-section')); const f = secs.find(s => /Video filters/.test(s.textContent || '')); if (f) f.scrollIntoView({ block: 'start' }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:184', err); } }, 200); }, hay: 'block channel video word filter hide' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:186', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      blocked: () => deckBlocked(),
      blockedVideo: (o) => deckBlockedVideo(o),
      blockToggle: (ref, display) => deckBlockToggle(ref, display),
      blockChannels: (v) => { const bl = deckBlocked(); if (v !== undefined) { bl.channels = String(v).split(/[,\n]/); deckBlockedSave(bl); } return deckBlocked().channels; },
      blockKeywords: (v) => { const bl = deckBlocked(); if (v !== undefined) { bl.keywords = String(v).split(','); deckBlockedSave(bl); } return deckBlocked().keywords; },
      blockVideo: (u, t, d) => deckBlockVideoToggle(u, t, d),
      blockVideos: () => deckBlocked().videos
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-video-filters:198', e); }
