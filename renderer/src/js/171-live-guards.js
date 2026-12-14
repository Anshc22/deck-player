  // ═══ Live guards ═══
  // A stream that is live right now is neither "new content to queue" nor
  // "watched":
  //   • Automatic queueing (new-upload auto-queue, Binge mode, Smart fill)
  //     skips livestreams — live, scheduled, or a VOD still recording.
  //     Queueing by hand (buttons, notifications, drag) is unchanged.
  //   • While live, the player's "duration" is only the DVR window and the
  //     live edge sits at its end, so every live stream looked finished.
  //     Live items are never recorded as finished, and read as unwatched
  //     while live — the queue auto-remove, hide-watched filters, Continue
  //     watching and badges all read the same answer.
  const LG = { probe: {} };   // resume key → { live, at } from network checks
  const LG_TTL = 10 * 60 * 1000;
  function lgKey(url) { try { return resumeKeyFor(url); } catch (e) { return String(url || ''); } }
  // Cheap, synchronous: everything Deck already knows. Safe in list renders.
  function deckIsLiveNow(url) {
    try {
      if (!url) return false;
      if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') return true;
      const pr = LG.probe[lgKey(url)];
      if (pr && Date.now() - pr.at < LG_TTL) { if (pr.live) return true; }
      try { const vs = deckViewStats[url]; if (vs && vs.live && Date.now() - (vs.at || 0) < LG_TTL) return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:22', e); }
      const p = parseUrl(String(url));
      if (!p) return false;
      if (p.kind === 'youtube' && p.id) {
        try { if (Object.keys(ytLiveVideo).some(k => ytLiveVideo[k] === p.id && liveStatus[k] === 'on')) return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:26', e); }
      }
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s || !s.parsed) continue;
        if (s.url === url && (s.parsed._isLive || liveStatus[s.url] === 'on')) return true;
        if (p.id && s.parsed.id === p.id && s.parsed._isLive) return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:34', e); }
    return false;
  }
  // Network check for automatic queueing: live, scheduled, or still recording.
  // item: optional feed entry with live / upcoming / is_live flags.
  async function deckLiveNowCheck(url, item) {
    try {
      if (item && (item.live || item.upcoming || item.is_live || item.isLive)) return true;
      if (deckIsLiveNow(url)) return true;
      const key = lgKey(url);
      const c = LG.probe[key];
      if (c && Date.now() - c.at < LG_TTL) return c.live;
      const p = parseUrl(String(url || ''));
      if (!p || !window.deck) return false;
      let live = null;
      if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id && window.deck.ytVideoLive) {
        const r = await window.deck.ytVideoLive(p.id);
        if (r && r.ok && (r.contentKnown || (r.page !== false && !r.limited))) live = !!(r.live || r.upcoming || r.liveContent);
      } else if (p.kind === 'twitch-vod' && p.video) {
        const r = await twitchGql('query { video(id: "' + String(p.video).replace(/\D/g, '') + '") { status } }', {}, undefined);
        const d = twitchGqlData(r);
        if (d && d.video) live = d.video.status === 'RECORDING';
      } else if ((p.kind === 'twitch' || p.kind === 'kick') && p.channel) {
        live = liveStatus[url] === 'on';
      }
      if (live == null) return null;   // unknown: callers decide (auto-queue retries later)
      LG.probe[key] = { live, at: Date.now() };
      return live;
    } catch (e) { return null; }
  }
  // ——— Never "finished" while live ———
  try {
    const __watchLogLG = deckWatchLog;
    deckWatchLog = function(url, t, dur, label, parsed) {
      if (!deckIsLiveNow(url)) return __watchLogLG.apply(this, arguments);
      // Keep the position (resume / history), not the DVR window as a length.
      let prevDone = false;
      try { const e = deckWatchLoad()[resumeKeyFor(url, parsed)]; prevDone = !!(e && e.done); } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:71', e); }
      const r = __watchLogLG.call(this, url, t, 0, label, parsed);
      try {
        if (!prevDone) {
          const m = deckWatchLoad(), k = resumeKeyFor(url, parsed);
          if (m[k] && m[k].done) { m[k].done = false; deckWatchSave(m); }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:78', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:81', e); }
  try {
    const __markDoneLG = deckWatchMarkDone;
    deckWatchMarkDone = function(url) {
      if (deckIsLiveNow(url)) return;
      return __markDoneLG.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:88', e); }
  try {
    const __watchInfoLG = deckWatchInfo;
    deckWatchInfo = function(url) {
      const w = __watchInfoLG.apply(this, arguments);
      try { if (w && w.done && deckIsLiveNow(url)) return Object.assign({}, w, { done: false, pct: null, live: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:93', e); }
      return w;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:96', e); }
  try {
    const __isWatchedLG = deckIsWatched;
    deckIsWatched = function(url) {
      try { if (deckIsLiveNow(url)) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:100', e); }
      return __isWatchedLG.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:103', e); }
  try {
    Object.assign(window.__deck25, {
      isLiveNow: (u) => deckIsLiveNow(u),
      liveNowCheck: (u, it) => deckLiveNowCheck(u, it),
      liveProbeSeed: (u, live) => { LG.probe[lgKey(u)] = { live: !!live, at: Date.now() }; return true; },
      liveStatusSet: (u, st) => { liveStatus[u] = st; return true; },
      watchInfo: (u) => deckWatchInfo(u),
      queueUrls: () => ytQueue.map(q => q.url),
      queuePush: (u, l) => { ytQueue.push({ url: u, label: l || u }); return ytQueue.length; },
      queueDrop: (u) => { ytQueue = ytQueue.filter(q => q.url !== u); return ytQueue.length; },
      watchLog: (u, t, dur, label) => { deckWatchLog(u, t, dur, label); return deckWatchInfo(u); },
      watchMarkDone: (u) => { deckWatchMarkDone(u, ''); return deckWatchInfo(u); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('171-live-guards:117', e); }
