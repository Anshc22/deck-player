  // ——— Video details: views, likes and live state, refreshed on a timer ———
  // deckVinfo (36) is the one cache every surface reads: queue rows, Up Next,
  // favorites, the VOD browser, Continue watching, history, slot stats and the
  // hover cards. The setting below says how long a count stays usable; one
  // sweep asks the shared fetch queue to re-read what is on screen or queued,
  // and deck-media-info repaints the same rows in place. Live viewer counts
  // keep their own, faster cadence (53-live-viewers).
  const DECK_VIR_TICK_MS = 60000;
  const DECK_VIR_PER_TICK = 30;
  const deckVirAttempts = new Map();
  let deckVirLastTick = 0;
  let deckVirLastRun = null;
  let deckVirTimer = 0;

  // On screen first, then what plays next even when its panel is closed.
  function deckVirTargets() {
    const urls = [], seen = new Set();
    const add = (url) => {
      if (!url) return;
      let key = '';
      try { key = deckVinfoKey(url); } catch (e) { return; }
      if (!key || seen.has(key)) return;
      seen.add(key); urls.push(String(url));
    };
    try {
      document.querySelectorAll('[data-tip-url], [data-views-url]').forEach(el => {
        let visible = true;
        try { visible = el.getClientRects().length > 0; } catch (e) { visible = true; }
        if (visible) add(el.getAttribute('data-tip-url') || el.getAttribute('data-views-url'));
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:26', e); }
    try { if (typeof slots !== 'undefined') (slots || []).forEach(s => { if (s && s.url && !(s.parsed && s.parsed.blobUrl)) add(s.url); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:27', e); }
    try { if (typeof ytQueue !== 'undefined') (ytQueue || []).forEach(it => { if (it && it.url) add(it.url); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:28', e); }
    try { if (window.DeckPlayQueue && typeof window.DeckPlayQueue.state === 'function') (window.DeckPlayQueue.state().items || []).forEach(it => { if (it && it.url) add(it.url); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:29', e); }
    return urls;
  }

  // Only entries already showing a count are refreshed: an empty card is the
  // job of its own render path, and a live row belongs to the viewer ticker.
  function deckVirDue(url, now) {
    try {
      const v = deckVinfoGet(url);
      if (v.live === true || deckCountValue(v.views) == null) return false;
      const fresh = deckVinfoFreshMs();
      if (!isFinite(fresh)) return false;
      const key = deckVinfoKey(url);
      if (now - (deckVirAttempts.get(key) || 0) < fresh) return false;
      return now - (v.viewsAt || 0) >= fresh;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:41', e); return false; }
  }

  function deckVinfoRefreshTick(force) {
    let mins = 30;
    try { mins = deckVinfoRefreshMins(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:46', e); }
    if (mins <= 0) return 0;
    const now = Date.now();
    if (!force && now - deckVirLastTick < DECK_VIR_TICK_MS - 2000) return 0;
    deckVirLastTick = now;
    let targets = [];
    try { targets = deckVirTargets(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:52', e); }
    let asked = 0;
    for (let i = 0; i < targets.length && asked < DECK_VIR_PER_TICK; i++) {
      const url = targets[i];
      if (!deckVirDue(url, now)) continue;
      // One attempt per window: a failed read waits for the next window rather
      // than hammering YouTube every tick (the fetch queue keeps its own
      // retry throttle for on-demand reads).
      try { deckVirAttempts.set(deckVinfoKey(url), now); } catch (e) { continue; }
      asked++;
      try { deckVinfoFetch(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:63', e); }
    }
    if (deckVirAttempts.size > 1500) {
      const drop = deckVirAttempts.size - 1000;
      let n = 0;
      for (const key of deckVirAttempts.keys()) { if (n++ >= drop) break; deckVirAttempts.delete(key); }
    }
    deckVirLastRun = { at: now, targets: targets.length, asked };
    return asked;
  }

  (function () {
    try {
      if (typeof deckSettingsSelect === 'function') deckSettingsSelect({
        id: 'setVinfoRefresh', key: 'deck_vinfo_refresh_mins', def: '30',
        section: 'Live & channels', after: 'setViewersEvery',
        label: 'Refresh video details',
        hint: 'Views, likes and upload facts on every surface. 15 minutes to 3 hours, or off.',
        options: [['15', 'Every 15 minutes'], ['30', 'Every 30 minutes'], ['60', 'Every hour'], ['180', 'Every 3 hours'], ['0', 'Off']],
        onChange: () => { deckVirAttempts.clear(); deckVirLastTick = 0; deckVinfoRefreshTick(true); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:84', e); }
  })();

  try {
    clearInterval(deckVirTimer);
    deckVirTimer = setInterval(() => { try { deckVinfoRefreshTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:91', e); } }, DECK_VIR_TICK_MS);
    // First pass after startup has settled; then on window focus, so a Deck
    // left open in the background comes back with current numbers.
    setTimeout(() => { try { deckVinfoRefreshTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:94', e); } }, 15000);
    window.addEventListener('focus', () => { try { deckVinfoRefreshTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:95', e); } });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:96', e); }

  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      vinfoRefresh: {
        mins: () => deckVinfoRefreshMins(),
        freshMs: () => deckVinfoFreshMs(),
        targets: () => deckVirTargets(),
        due: (url) => deckVirDue(url, Date.now()),
        get: (url) => deckVinfoGet(url),
        compact: (n) => deckCompactViewers(n),
        tick: (force) => deckVinfoRefreshTick(force !== false),
        last: () => deckVirLastRun
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('279-video-details-refresh:107', e); }
