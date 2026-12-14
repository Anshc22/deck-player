  // ═══ When a stream ends ═══
  // A live stream ending (Twitch/Kick offline poll, YouTube state 0 on a live
  // slot, Twitch "ended") can now replace the slot instead of falling into
  // the VOD queue chain: the next live favorite, that channel's latest VOD,
  // or an empty slot. Settings ▸ Automation ▸ "When a live stream ends"
  // (default = the existing "What plays next" behavior).
  const SE_KEY = 'deck_stream_end';
  function streamEndPref() {
    try {
      const v = localStorage.getItem(SE_KEY);
      return v === 'next-live' || v === 'vod' || v === 'empty' ? v : 'default';
    } catch (e) { return 'default'; }
  }
  function streamEndSet(v) {
    try { localStorage.setItem(SE_KEY, v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:15', e); }
    try { const el = document.getElementById('setStreamEnd'); if (el) el.value = streamEndPref(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:16', e); }
    return streamEndPref();
  }
  try {
    deckSettingsSelect({ id: 'setStreamEnd', key: SE_KEY, def: 'default', section: 'Automation',
      label: 'When a live stream ends', hint: 'Live only — videos and VODs follow “What plays next”.',
      options: [['default', 'Same as “What plays next”'], ['next-live', 'Next live favorite'], ['vod', 'That channel’s latest VOD'], ['empty', 'Leave the slot empty']] });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:23', e); }
  // Was this slot showing live TV (even if the caller said live=false, as the
  // YouTube state-0 path does)?
  function streamEndIsLive(si) {
    try {
      const s = slots[si];
      if (!s) return false;
      if (s.parsed && s.parsed._isLive) return true;
      if (liveStatus[s.url] === 'on') return true;
      if (typeof deckIsLiveNow === 'function' && deckIsLiveNow(s.url)) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:33', e); }
    return false;
  }
  // First live favorite (favorites order) that isn't already on screen and
  // isn't the stream that just ended.
  function streamEndPickNextLive(excludeUrl) {
    try {
      const onScreen = {};
      (slots || []).forEach(s => { if (s && s.url) onScreen[s.url] = 1; });
      const favs = (typeof favorites !== 'undefined' && favorites) || [];
      for (const f of favs) {
        if (!f || !f.url || f.url === excludeUrl || onScreen[f.url]) continue;
        if (liveStatus[f.url] === 'on') return f.url;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:47', e); }
    return null;
  }
  // Pure decision (no loading): what should happen to slot si.
  function streamEndChoice(si, live) {
    const s = (typeof slots !== 'undefined' && slots[si]) || null;
    if (!s) return { action: 'default' };
    const isLive = !!live || streamEndIsLive(si);
    if (!isLive) return { action: 'default' };
    const pref = streamEndPref();
    if (pref === 'next-live') return { action: 'next-live', url: streamEndPickNextLive(s.url) };
    if (pref === 'vod') return { action: 'vod' };
    if (pref === 'empty') return { action: 'empty' };
    return { action: 'default' };
  }
  // Newest watchable entry of a yt-channel-videos list (skips live/upcoming).
  function streamEndPickVideo(videos) {
    try {
      const list = (videos || []).filter(v => v && !v.live && !v.upcoming);
      const v = list[0];
      if (!v) return null;
      return v.url || (v.videoId ? 'https://www.youtube.com/watch?v=' + v.videoId : null);
    } catch (e) { return null; }
  }
  // That channel's latest VOD (null when it can't be found offline-safe).
  // Tests can force the answer with streamEndStubVod(url|null/'real').
  let seVodOverride;
  function streamEndTwitchVodUrl(r) {
    try {
      const v = r && r.ok && r.videos && r.videos[0];
      return v && v.id ? 'https://www.twitch.tv/videos/' + v.id : null;
    } catch (e) { return null; }
  }
  async function streamEndVodFor(si) {
    if (seVodOverride !== undefined) return seVodOverride;
    const s = (typeof slots !== 'undefined' && slots[si]) || null;
    if (!s || !s.parsed) return null;
    const p = s.parsed;
    try {
      if (p.kind === 'youtube' || p.kind === 'youtube-channel') {
        if (!window.deck || !window.deck.ytChannelVideos) return null;
        const r = await window.deck.ytChannelVideos(p.channelId || p.channel || p.id);
        if (!r || !r.ok) return null;
        return streamEndPickVideo(r.videos);
      }
      if (p.kind === 'twitch' || p.kind === 'twitch-vod') {
        const login = String(p.channel || '').toLowerCase();
        if (!login || !window.deck || !window.deck.twitchPublic) return null;
        const r = await window.deck.twitchPublic({ op: 'videos', login });
        return streamEndTwitchVodUrl(r);
      }
      if ((p.kind === 'kick' || p.kind === 'kick-vod') && typeof deckVodFetch === 'function') {
        const vods = await deckVodFetch({ kind: 'kick', channel: p.channel });
        return (vods && vods[0] && vods[0].url) || null;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:102', e); }
    return null;
  }
  function streamEndName(url) {
    try { return deckFriendlyLabel(url, url).replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').slice(0, 50); } catch (e) { return String(url || '').slice(0, 50); }
  }
  // Test seams: capture loads instead of performing them; set fake slots.
  let seCap = null;
  function streamEndDoLoad(url, si) {
    if (seCap) { try { seCap.push([url, si]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:111', e); } return Promise.resolve(); }
    return loadUrl(url, si);
  }
  // Carry out a non-default choice. Returns true when the end is handled.
  function streamEndApply(si, c) {
    const s = (typeof slots !== 'undefined' && slots[si]) || null;
    if (!s || !c || c.action === 'default') return false;
    if (c.action === 'empty') {
      try { errorLine.textContent = 'Stream ended — slot ' + (si + 1) + ' emptied.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:119', e); }
      try { closeSlot(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:120', e); }
      return true;
    }
    if (c.action === 'next-live') {
      if (!c.url) {
        try { errorLine.textContent = 'Stream ended — no other live favorites.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:125', e); }
        return true;
      }
      try { autoAlert('Stream ended', streamEndName(s.url) + ' ended — now showing ' + streamEndName(c.url), c.url, { url: c.url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:128', e); }
      try { streamEndDoLoad(c.url, si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:129', e); }
      return true;
    }
    if (c.action === 'vod') {
      try { errorLine.textContent = 'Stream ended — finding ' + streamEndName(s.url) + '’s latest VOD…'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:133', e); }
      streamEndVodFor(si).then((url) => {
        if (si == null || slots[si] !== s) return;
        if (url) {
          try { autoAlert('Stream ended', streamEndName(slots[si].url) + ' ended — latest VOD', url, { url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:137', e); }
          try { streamEndDoLoad(url, si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:138', e); }
        } else {
          try { errorLine.textContent = 'Stream ended — no VOD found for ' + streamEndName(slots[si].url) + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:140', e); }
        }
      });
      return true;
    }
    return false;
  }
  // Full handler (also exposed for tests): decide + apply, with a guard so the
  // queue-advance path and the end-action path don't both replace the slot.
  function streamEndHandle(si, live) {
    try {
      const s = slots[si];
      if (!s) return false;
      if (s._seAt && Date.now() - s._seAt < 8000) return true;
      // A per-slot auto-close still wins (189 runs inside the previous chain).
      if (typeof deck189AutoCloseEff === 'function' && deck189AutoCloseEff(si)) return false;
      const c = streamEndChoice(si, live);
      if (c.action === 'default') return false;
      s._seAt = Date.now();
      return streamEndApply(si, c);
    } catch (e) { return false; }
  }
  // YouTube state 0 on a live slot must not advance the VOD queue: the queue
  // path (09) doesn't go through deckEndAction, so guard it too.
  try {
    if (typeof deckAutoplayNext === 'function') {
      const __seAutoplayNext = deckAutoplayNext;
      deckAutoplayNext = async function(i) {
        try {
          if (typeof streamEndHandle === 'function' && streamEndHandle(i, false)) return true;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:170', e); }
        return __seAutoplayNext.apply(this, arguments);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:174', e); }
  // Twitch/Kick offline poll + YouTube/Twitch end messages + native ended.
  try {
    if (typeof deckEndAction === 'function') {
      const __seEndAction = deckEndAction;
      deckEndAction = function(si, live) {
        try {
          if (typeof streamEndHandle === 'function' && streamEndHandle(si, live)) return true;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:182', e); }
        try { return __seEndAction.apply(this, arguments); } catch (e) { return false; }
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:186', e); }
  try {
    deckPaletteExtra.push({ label: 'When a stream ends… (next live / VOD / empty)', run: () => {
      const order = ['default', 'next-live', 'vod', 'empty'];
      const cur = streamEndPref();
      const next = order[(order.indexOf(cur) + 1) % order.length];
      streamEndSet(next);
      try { errorLine.textContent = 'Stream-end action: ' + ({ 'default': 'same as “What plays next”', 'next-live': 'next live favorite', vod: 'channel’s latest VOD', empty: 'leave the slot empty' }[next]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:193', e); }
    }, hay: 'stream ended offline finished next live favorite vod empty slot action' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:195', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      streamEndPref: () => streamEndPref(), streamEndSet: (v) => streamEndSet(v),
      streamEndChoice: (si, live) => streamEndChoice(si, live),
      streamEndPickNextLive: (x) => streamEndPickNextLive(x),
      streamEndPickVideo: (v) => streamEndPickVideo(v),
      streamEndVodFor: (si) => streamEndVodFor(si),
      streamEnd: (si, live) => streamEndHandle(si, live),
      streamEndTestSlot: (i, o) => { try { slots[i] = o || null; return true; } catch (e) { return false; } },
      streamEndCapture: (on) => { if (on) seCap = []; const out = seCap || []; if (!on) seCap = null; return out; },
      streamEndStubVod: (v) => { seVodOverride = (v === 'real' ? undefined : v); return true; },
      streamEndTwitchVodUrl: (r) => streamEndTwitchVodUrl(r)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('198-stream-end:209', e); }
