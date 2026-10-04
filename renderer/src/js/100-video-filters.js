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
      const m = JSON.parse(localStorage.getItem(BLOCK_KEY) || '{}') || {};
      return {
        channels: Array.isArray(m.channels) ? m.channels.map(normChanKey).filter(Boolean) : [],
        keywords: Array.isArray(m.keywords) ? m.keywords.map(s => String(s || '').trim().toLowerCase()).filter(Boolean) : []
      };
    } catch (e) { return { channels: [], keywords: [] }; }
  }
  function deckBlockedSave(bl) {
    try {
      const clean = (arr) => Array.from(new Set((arr || []).map(normChanKey).filter(Boolean))).slice(0, 500);
      const cleanKw = (arr) => Array.from(new Set((arr || []).map(s => String(s || '').trim().toLowerCase()).filter(Boolean))).slice(0, 500);
      localStorage.setItem(BLOCK_KEY, JSON.stringify({ channels: clean(bl.channels), keywords: cleanKw(bl.keywords) }));
    } catch (e) {}
  }
  function deckIsChanBlocked(ref) {
    try { return deckBlocked().channels.indexOf(normChanKey(ref)) >= 0; } catch (e) { return false; }
  }
  // { url, title, channel, channelId, name, label } → true when blocked.
  function deckBlockedVideo(o) {
    try {
      o = o || {};
      const bl = deckBlocked();
      if (!bl.channels.length && !bl.keywords.length) return false;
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
        } catch (e) {}
      }
      if (keys.some(k => bl.channels.indexOf(k) >= 0)) return true;
      const title = String(o.title || '').toLowerCase();
      if (title && bl.keywords.some(k => k && title.indexOf(k) >= 0)) return true;
      return false;
    } catch (e) { return false; }
  }
  function deckBlockRefreshViews() {
    try { if (typeof renderRelated === 'function') renderRelated(); } catch (e) {}
    try { if (document.getElementById('vodBrowser') && document.getElementById('vodBrowser').classList.contains('open') && typeof vbPicks === 'function') { vbPicks(); vbRender(); } } catch (e) {}
    try { if (document.getElementById('liveDash') && document.getElementById('liveDash').classList.contains('open') && typeof renderLiveDash === 'function') renderLiveDash(); } catch (e) {}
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
  // Settings wiring (Video filters section).
  function deckBlockSyncSettings() {
    try {
      const bl = deckBlocked();
      const c = document.getElementById('setBlockChannels');
      if (c) c.value = bl.channels.join('\n');
      const k = document.getElementById('setBlockKeywords');
      if (k) k.value = bl.keywords.join(', ');
    } catch (e) {}
  }
  function deckBlockSaveSettings() {
    try {
      const c = document.getElementById('setBlockChannels');
      const k = document.getElementById('setBlockKeywords');
      deckBlockedSave({
        channels: c ? String(c.value || '').split(/\r?\n/) : deckBlocked().channels,
        keywords: k ? String(k.value || '').split(',') : deckBlocked().keywords
      });
      deckBlockRefreshViews();
    } catch (e) {}
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(deckBlockSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) ssave.addEventListener('click', () => setTimeout(deckBlockSaveSettings, 0));
  } catch (e) {}
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Blocked channels & words…', run: () => { try { document.getElementById('settingsBtn').click(); } catch (e) {} setTimeout(() => { try { const secs = Array.from(document.querySelectorAll('#settingsModal .settings-section')); const f = secs.find(s => /Video filters/.test(s.textContent || '')); if (f) f.scrollIntoView({ block: 'start' }); } catch (err) {} }, 200); }, hay: 'block channel word filter hide' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      blocked: () => deckBlocked(),
      blockedVideo: (o) => deckBlockedVideo(o),
      blockToggle: (ref, display) => deckBlockToggle(ref, display),
      blockChannels: (v) => { const bl = deckBlocked(); if (v !== undefined) { bl.channels = String(v).split(/[,\n]/); deckBlockedSave(bl); } return deckBlocked().channels; },
      blockKeywords: (v) => { const bl = deckBlocked(); if (v !== undefined) { bl.keywords = String(v).split(','); deckBlockedSave(bl); } return deckBlocked().keywords; }
    });
  } catch (e) {}
