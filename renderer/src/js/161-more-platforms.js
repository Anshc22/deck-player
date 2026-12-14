  // ═══ Vimeo, Dailymotion, SoundCloud, Bandcamp, Instagram ═══
  // Vimeo and SoundCloud play in their official players, driven over each
  // player's postMessage API (play, pause, seek, volume, mute, position,
  // end) through one small controller per slot, so Deck's keys, mixer,
  // seek tools, OS media controls and autoplay work on them. Dailymotion's
  // current player only talks to its own SDK, so Deck resolves the video's
  // HLS stream (main process) and plays it natively — full seek, speed, EQ
  // and live latency. Bandcamp resolves to the release's MP3 streams and
  // plays natively (the whole album steps track to track in the slot). Instagram reels resolve
  // to their MP4 when public (else Instagram's own embed); Instagram Live
  // opens the live page in the slot (Instagram requires a sign-in for live).
  // Titles, channel names and artwork come from oEmbed / public APIs.
  const MP_KINDS = { vimeo: 1, dailymotion: 1, soundcloud: 1, bandcamp: 1, instagram: 1, 'instagram-live': 1 };
  const MP_EMBED = { vimeo: 1, soundcloud: 1 };
  const MP_NAME = { vimeo: 'Vimeo', dailymotion: 'Dailymotion', soundcloud: 'SoundCloud', bandcamp: 'Bandcamp', instagram: 'Instagram', 'instagram-live': 'Instagram' };
  const MP_COLOR = { vimeo: '#1ab7ea', dailymotion: '#0a6cff', soundcloud: '#ff5500', bandcamp: '#1da0c3', instagram: '#e1306c', 'instagram-live': '#e1306c' };
  function mpParse(raw) {
    let url;
    try { url = new URL(String(raw || '').trim()); } catch (e) { return null; }
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.replace(/^www\.|^m\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      if (parts[0] === 'event' && /^\d+$/.test(parts[1] || '')) return { kind: 'vimeo', event: parts[1], id: parts[1], label: 'Vimeo live · ' + parts[1] };
      let id = '', hash = url.searchParams.get('h') || '';
      if (host === 'player.vimeo.com' && parts[0] === 'video') id = parts[1] || '';
      else {
        const k = parts.findIndex(p => /^\d{3,}$/.test(p));
        if (k >= 0) { id = parts[k]; if (!hash && /^[0-9a-f]{6,}$/i.test(parts[k + 1] || '')) hash = parts[k + 1]; }
      }
      if (/^\d{3,}$/.test(id)) return { kind: 'vimeo', id, hash, label: 'Vimeo · ' + id };
      return null;
    }
    if (host === 'dailymotion.com' || host === 'dai.ly' || host === 'geo.dailymotion.com') {
      let id = '';
      if (host === 'dai.ly') id = parts[0] || '';
      else { const m = url.pathname.match(/\/(?:embed\/)?video\/([a-z0-9]+)/i); id = m ? m[1] : (url.searchParams.get('video') || ''); }
      if (/^[a-z0-9]{5,}$/i.test(id)) return { kind: 'dailymotion', id, label: 'Dailymotion · ' + id };
      return null;
    }
    if (host === 'soundcloud.com' || host === 'on.soundcloud.com') {
      if (host === 'soundcloud.com' && (parts.length < 2 || /^(discover|stream|search|you|upload|charts|pages|settings|messages|notifications)$/.test(parts[0]))) return null;
      return { kind: 'soundcloud', id: parts.join('/'), src: url.origin + url.pathname, label: 'SoundCloud · ' + parts.slice(-1)[0] };
    }
    if (/\.bandcamp\.com$/.test(host) && (parts[0] === 'track' || parts[0] === 'album') && parts[1]) {
      return { kind: 'bandcamp', id: host.split('.')[0] + '/' + parts[0] + '/' + parts[1], src: url.origin + url.pathname, item: parts[0], label: 'Bandcamp · ' + parts[1].replace(/-/g, ' ').slice(0, 40) };
    }
    if (host === 'instagram.com') {
      const m = url.pathname.match(/^\/(?:[A-Za-z0-9_.]+\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/);
      if (m) return { kind: 'instagram', id: m[2], type: m[1] === 'p' ? 'p' : 'reel', label: 'Instagram · ' + m[2] };
      if (parts[0] && /^[A-Za-z0-9_.]{1,30}$/.test(parts[0]) && parts[1] === 'live') return { kind: 'instagram-live', user: parts[0], label: 'Instagram LIVE · @' + parts[0] };
    }
    return null;
  }
  // Known hosts are parsed before the universal-URL fallback (143) would
  // turn them into generic web videos.
  const __parseUrlMp = parseUrl;
  parseUrl = function(raw) {
    try { const p = mpParse(raw); if (p) return p; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:59', e); }
    return __parseUrlMp.apply(this, arguments);
  };
  // ——— Embed controllers ———
  function mpOrigin(kind) { return { vimeo: 'https://player.vimeo.com', soundcloud: 'https://w.soundcloud.com' }[kind] || '*'; }
  function mpCtlNew(kind, frame, opts) {
    const c = { kind, frame, t: 0, at: Date.now(), dur: (opts && opts.dur) || null, paused: true, ready: false, vol: 100, muted: !!(opts && opts.muted), live: !!(opts && opts.live), ended: false, started: false };
    c.post = (msg) => { try { frame.contentWindow.postMessage(msg, mpOrigin(kind)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:66', e); } };
    if (kind === 'vimeo') {
      c.cmd = (method, value) => c.post(JSON.stringify(value === undefined ? { method } : { method, value }));
      c.play = () => c.cmd('play');
      c.pause = () => c.cmd('pause');
      c.seek = (t) => { c.cmd('setCurrentTime', Math.max(0, t)); c.t = t; c.at = Date.now(); };
      c.setVolume = (v) => { c.vol = v; c.cmd('setVolume', Math.max(0, Math.min(1, v / 100))); };
      c.setMuted = (m) => { c.muted = m; c.cmd('setMuted', !!m); if (!m) c.cmd('setVolume', Math.max(0, Math.min(1, c.vol / 100))); };
      c.setRate = (r) => c.cmd('setPlaybackRate', r);
      c.onReady = () => { ['timeupdate', 'play', 'pause', 'ended', 'loaded', 'playbackratechange'].forEach(ev => c.cmd('addEventListener', ev)); c.cmd('getDuration'); };
    } else {
      c.cmd = (method, value) => c.post(JSON.stringify(value === undefined ? { method } : { method, value }));
      c.play = () => c.cmd('play');
      c.pause = () => c.cmd('pause');
      c.seek = (t) => { c.cmd('seekTo', Math.max(0, t) * 1000); c.t = t; c.at = Date.now(); };
      c.setVolume = (v) => { c.vol = v; if (!c.muted) c.cmd('setVolume', v); };
      c.setMuted = (m) => { c.muted = m; c.cmd('setVolume', m ? 0 : c.vol); };
      c.setRate = () => {};
      c.onReady = () => { ['playProgress', 'play', 'pause', 'finish'].forEach(ev => c.cmd('addEventListener', ev)); c.cmd('getDuration'); if (c.muted) c.cmd('setVolume', 0); };
    }
    frame._mp = c;
    return c;
  }
  function mpCtl(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed || !MP_EMBED[s.parsed.kind] || !screens[i]) return null;
      const f = screens[i].querySelector('iframe');
      return (f && f._mp) || null;
    } catch (e) { return null; }
  }
  function mpSlotOfWin(w) {
    for (let k = 0; k < MAX_SLOTS; k++) {
      try { const f = screens[k] && screens[k].querySelector('iframe'); if (f && f._mp && f.contentWindow === w) return k; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:99', e); }
    }
    return -1;
  }
  function mpEnded(i) {
    try {
      const c = mpCtl(i);
      if (c) { if (c.ended) return; c.ended = true; c.paused = true; }
      if (typeof deckEndAction === 'function' && deckEndAction(i, false)) return;
      if (typeof deckAutoplayNext === 'function') deckAutoplayNext(i);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:109', e); }
  }
  window.addEventListener('message', (e) => {
    try {
      if (!/^https:\/\/(player\.vimeo\.com|w\.soundcloud\.com)$/.test(e.origin)) return;
      const i = mpSlotOfWin(e.source);
      if (i < 0) return;
      const c = mpCtl(i);
      if (!c) return;
      const now = Date.now();
      let d = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch (err) { return; } }
      if (!d || typeof d !== 'object') return;
      if (c.kind === 'vimeo') {
        const ev = d.event || '';
        if (ev === 'ready') { c.ready = true; c.onReady(); }
        else if (ev === 'timeupdate' || ev === 'playProgress') { const x = d.data || {}; if (isFinite(x.seconds)) { c.t = x.seconds; c.at = now; } if (x.duration > 0) c.dur = x.duration; }
        else if (ev === 'play' || ev === 'playing') { c.paused = false; c.started = true; c.ended = false; c.at = now; }
        else if (ev === 'pause') c.paused = true;
        else if (ev === 'ended' || ev === 'finish') mpEnded(i);
        if (d.method === 'getDuration' && d.value > 0) c.dur = d.value;
        return;
      }
      // SoundCloud widget
      const m = d.method || '';
      if (m === 'ready') { c.ready = true; c.onReady(); }
      else if (m === 'playProgress') { const x = d.value || {}; if (isFinite(x.currentPosition)) { c.t = x.currentPosition / 1000; c.at = now; } }
      else if (m === 'play') { c.paused = false; c.started = true; c.ended = false; c.at = now; }
      else if (m === 'pause') c.paused = true;
      else if (m === 'finish') mpEnded(i);
      else if (m === 'getDuration' && d.value > 0) c.dur = d.value / 1000;
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:140', err); }
  });
  // ——— Building the players ———
  const mpBcCache = {};
  function mpSlotOfEl(el) { for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && el && screens[k].contains(el)) return k; return -1; }
  function mpHold(el) {
    // The watchdog flags sourceless players after 22 s: a resolve in flight
    // is not a dead slot.
    let t = null;
    try {
      const k = mpSlotOfEl(el);
      if (k >= 0 && typeof wdAlive === 'function') { wdAlive(k); t = setInterval(() => { try { wdAlive(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:151', e); } }, 5000); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:152', e); }
    return () => { try { if (t) clearInterval(t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:153', e); } };
  }
  function mpCard(wrapEl, title, note, openUrl) {
    try {
      if (!wrapEl || wrapEl.querySelector('.tt-offline')) return;
      const d = document.createElement('div');
      d.className = 'tt-offline';
      const b = document.createElement('b'); b.textContent = title;
      const sp = document.createElement('span'); sp.textContent = note || '';
      d.appendChild(b); d.appendChild(sp);
      if (openUrl) {
        const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Open in browser';
        btn.addEventListener('click', () => { try { if (window.deck && window.deck.openExternal) window.deck.openExternal(openUrl); else window.open(openUrl, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:165', e); } });
        d.appendChild(btn);
      }
      wrapEl.appendChild(d);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:169', e); }
  }
  // Bandcamp: native audio, one track after another, with a track pill.
  function mpBcPaint(wrapEl) {
    try {
      const st = wrapEl._bc;
      if (!st) return;
      let pill = wrapEl.querySelector('.bc-pill');
      if (!pill) {
        pill = document.createElement('div');
        pill.className = 'bc-pill';
        pill.innerHTML = '<button type="button" data-bc="-1" title="Previous track">‹</button><span></span><button type="button" data-bc="1" title="Next track">›</button>';
        pill.addEventListener('click', (e) => { const b = e.target.closest('[data-bc]'); if (b) { e.stopPropagation(); mpBcStep(wrapEl, +b.dataset.bc); } });
        wrapEl.appendChild(pill);
      }
      const t = st.tracks[st.idx] || {};
      pill.querySelector('span').textContent = (st.tracks.length > 1 ? (st.idx + 1) + '/' + st.tracks.length + ' · ' : '') + (t.title || '');
      pill.querySelector('[data-bc="-1"]').disabled = st.idx <= 0;
      pill.querySelector('[data-bc="1"]').disabled = st.idx >= st.tracks.length - 1;
      if (st.art) { wrapEl.style.setProperty('--bc-art', 'url("' + String(st.art).replace(/"/g, '%22') + '")'); wrapEl.classList.add('bc-wrap'); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:189', e); }
  }
  function mpBcPlay(wrapEl, idx, autoplay) {
    const st = wrapEl._bc;
    const v = wrapEl.querySelector('.nv-main');
    if (!st || !v || !st.tracks[idx]) return false;
    st.idx = idx;
    try { v.src = st.tracks[idx].file; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:196', e); }
    if (autoplay !== false) { try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:197', e); } }
    mpBcPaint(wrapEl);
    return true;
  }
  function mpBcStep(wrapEl, d) {
    const st = wrapEl && wrapEl._bc;
    if (!st) return false;
    const to = st.idx + d;
    if (to < 0 || to >= st.tracks.length) return false;
    return mpBcPlay(wrapEl, to, true);
  }
  async function mpBcResolve(wrapEl, parsed) {
    const v = wrapEl.querySelector('.nv-main');
    const release = mpHold(v);
    try {
      if (!window.deck || !window.deck.bandcampResolve) { mpCard(wrapEl, 'Restart Deck to play Bandcamp.', '', parsed.src); return; }
      let r = mpBcCache[parsed.src];
      if (!r || Date.now() - r.at > 20 * 60000) {
        r = await window.deck.bandcampResolve({ url: parsed.src });
        if (r && r.ok) { r.at = Date.now(); mpBcCache[parsed.src] = r; }
      }
      if (!r || !r.ok) { mpCard(wrapEl, 'Bandcamp: ' + ((r && r.error) || 'could not load this release') + '.', 'Some releases only play on Bandcamp itself.', parsed.src); return; }
      wrapEl._bc = { tracks: r.tracks, idx: 0, art: r.art, artist: r.artist, album: r.album };
      let start = 0;
      try { const want = parsed._bcTrack; if (want != null && r.tracks[want]) start = want; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:221', e); }
      mpBcPlay(wrapEl, start, true);
      mpLabel(mpSlotOfEl(v), r.album || (r.tracks[0] && r.tracks[0].title) || '', r.artist, r.art, r.tracks.reduce((a, t) => a + (t.dur || 0), 0));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:224', e); } finally { release(); }
  }
  // Album: step to the next track before Deck's own end handling runs.
  window.addEventListener('ended', (e) => {
    try {
      const v = e.target;
      const wrapEl = v && v.closest && v.closest('.nv-wrap');
      if (!wrapEl || !wrapEl._bc) return;
      if (wrapEl._bc.idx < wrapEl._bc.tracks.length - 1) { e.stopImmediatePropagation(); mpBcStep(wrapEl, 1); }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:233', err); }
  }, true);
  async function mpDmResolve(wrapEl, parsed) {
    const v = wrapEl.querySelector('.nv-main');
    const release = mpHold(v);
    try {
      const r = (window.deck && window.deck.dmResolve) ? await window.deck.dmResolve({ id: parsed.id }) : null;
      const i = mpSlotOfEl(v);
      if (!r || !r.ok || !r.hls) { mpCard(wrapEl, 'Dailymotion: ' + ((r && r.error) || 'could not load this video') + '.', '', 'https://www.dailymotion.com/video/' + parsed.id); return; }
      try { if (r.live) v._ytnLive = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:242', e); }
      try { deckAttachHlsVideo(v, r.hls, 'Dailymotion'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:243', e); }
      if (parsed._resumeStart && !r.live) { try { v.addEventListener('loadedmetadata', () => { try { v.currentTime = parsed._resumeStart; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:244', e); } }, { once: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:244', e); } }
      mpLabel(i, r.title, r.author, r.thumb, r.dur);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:246', e); } finally { release(); }
  }
  async function mpIgResolve(wrapEl, parsed) {
    const v = wrapEl.querySelector('.nv-main');
    const release = mpHold(v);
    try {
      const r = (window.deck && window.deck.instaResolve) ? await window.deck.instaResolve({ url: 'https://www.instagram.com/' + parsed.type + '/' + parsed.id + '/' }) : null;
      const i = mpSlotOfEl(v);
      if (r && r.ok && r.mp4) {
        try { v.src = r.mp4; const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:255', e); }
        mpLabel(i, r.title || '', r.author ? '@' + r.author : '', r.thumb, null);
        return;
      }
      // Not public / markup changed: Instagram's own embed.
      if (i >= 0 && screens[i] && screens[i].contains(wrapEl)) {
        const f = document.createElement('iframe');
        f.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
        f.allowFullscreen = true;
        f.src = 'https://www.instagram.com/' + parsed.type + '/' + encodeURIComponent(parsed.id) + '/embed/';
        f.className = 'ig-embed';
        wrapEl.replaceWith(f);
        try { if (typeof wireHealth === 'function') wireHealth(i, f); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:267', e); }
        errorLine.textContent = 'Instagram: no public video stream for this post — showing Instagram\'s own player.';
        if (r && (r.title || r.author)) mpLabel(i, r.title || '', r.author ? '@' + r.author : '', r.thumb, null);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:271', e); } finally { release(); }
  }
  const __buildIframeMp = buildIframe;
  buildIframe = function(parsed, muted) {
    if (!parsed || !MP_KINDS[parsed.kind]) return __buildIframeMp.apply(this, arguments);
    const k = parsed.kind;
    if (k === 'bandcamp' || k === 'instagram' || k === 'dailymotion') {
      const wrapEl = deckBuildNativePlayer({ src: null, muted, urlKey: null, label: parsed.label });
      wrapEl.classList.add(k === 'bandcamp' ? 'bc-wrap' : (k === 'instagram' ? 'ig-wrap' : 'dm-wrap'));
      setTimeout(() => { try { ({ bandcamp: mpBcResolve, instagram: mpIgResolve, dailymotion: mpDmResolve })[k](wrapEl, parsed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:280', e); } }, 30);
      return wrapEl;
    }
    if (k === 'instagram-live') {
      const w = document.createElement('webview');
      w.setAttribute('allowfullscreen', 'true');
      w.setAttribute('webpreferences', 'autoplayPolicy=no-user-gesture-required');
      w.setAttribute('useragent', typeof deckPlainChromeUa === 'function' ? deckPlainChromeUa() : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36');
      w.style.cssText = 'width:100%;height:100%;border:0;background:#000;';
      w.dataset.igLive = parsed.user;
      w.src = 'https://www.instagram.com/' + encodeURIComponent(parsed.user) + '/live/';
      w.addEventListener('dom-ready', () => { try { const i = mpSlotOfEl(w); if (i >= 0) w.setAudioMuted(!!effectiveMuted(i)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:291', e); } });
      return w;
    }
    const f = document.createElement('iframe');
    f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
    f.allowFullscreen = true;
    if (k === 'vimeo') {
      f.src = parsed.event
        ? 'https://vimeo.com/event/' + encodeURIComponent(parsed.event) + '/embed'
        : 'https://player.vimeo.com/video/' + encodeURIComponent(parsed.id) + '?autoplay=1&dnt=1&api=1&muted=' + (muted ? 1 : 0) + (parsed.hash ? '&h=' + encodeURIComponent(parsed.hash) : '') + (parsed._resumeStart ? '#t=' + parsed._resumeStart + 's' : '');
    } else {
      f.src = 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(parsed.src) + '&auto_play=true&visual=true&hide_related=true&show_comments=false&show_reposts=false&show_teaser=false';
    }
    mpCtlNew(k, f, { muted, live: !!parsed.event });
    return f;
  };
  // ——— Titles, channel names, artwork ———
  function mpLabel(i, title, author, thumb, dur) {
    try {
      if (i < 0) return;
      const s = slots[i];
      if (!s) return;
      try { deckVinfoSet(s.url, { title: title || null, channel: author || null, thumb: thumb || null, durSec: dur > 0 ? Math.round(dur) : null }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:313', e); }
      if (title && (!s.label || s.label === s.parsed.label || s.label === s.url)) s.label = String(title).slice(0, 120);
      if (thumb) s.thumb = thumb;
      try { updateSlotPicker(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:316', e); }
      try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:317', e); }
      try { if (typeof deckPaintSlotLabels === 'function') deckPaintSlotLabels(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:318', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:319', e); }
  }
  async function mpMeta(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed || !MP_EMBED[s.parsed.kind] || !window.deck || !window.deck.embedMeta) return;
      const r = await window.deck.embedMeta({ url: s.url });
      if (!r || !r.ok || !slots[i] || slots[i] !== s) return;
      mpLabel(i, r.title, r.author, r.thumb, r.dur);
      const c = mpCtl(i);
      if (c) { if (r.dur && !c.dur) c.dur = r.dur; if (r.live) c.live = true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:330', e); }
  }
  try {

    deckHook('loadUrl', '161-more-platforms-__loadUrlMp', function(next, args) { const __loadUrlMp = function() { return next(Array.from(arguments)); }; return (function(raw, slot) {
      const r = __loadUrlMp.apply(this, arguments);
      try {
        const p = parseUrl(String(raw || ''));
        if (p && MP_EMBED[p.kind]) {
          const at = typeof slot === 'number' ? slot : activeSlot;
          setTimeout(() => mpMeta(at), 600);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:342', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:345', e); }
  // ——— Deck's controls on the new players ———
  try {
    const __pbPosMp = pbPos;
    pbPos = function(i) {
      const c = mpCtl(i);
      if (c) {
        const t = c.t + (!c.paused && c.started ? Math.min(5, (Date.now() - c.at) / 1000) : 0);
        return { type: 'emb', el: c, t, dur: c.live ? null : (c.dur || null), paused: !!c.paused, rate: 1 };
      }
      return __pbPosMp.apply(this, arguments);
    };
    const __pbSeekMp = pbSeek;
    pbSeek = function(i, t) {
      const c = mpCtl(i);
      if (c) {
        if (c.live) return false;
        t = Math.max(0, c.dur ? Math.min(c.dur - 0.05, t) : t);
        c.seek(t);
        try { slots[i]._pbSeekAt = Date.now(); slots[i]._pbSeekT = t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:364', e); }
        return true;
      }
      return __pbSeekMp.apply(this, arguments);
    };
    const __pbLiveMp = pbLive;
    pbLive = function(i) {
      const c = mpCtl(i);
      if (c) return !!c.live;
      const s = slots[i];
      if (s && s.parsed && s.parsed.kind === 'instagram-live') return true;
      return __pbLiveMp.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:377', e); }
  try {
    const __playActiveMp = deckPlayActive;
    deckPlayActive = function(mode) {
      const c = mpCtl(activeSlot);
      if (c) {
        const play = mode === 'play' || (mode !== 'pause' && c.paused);
        try { slots[activeSlot].userPaused = !play; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:384', e); }
        if (play) c.play(); else c.pause();
        return true;
      }
      return __playActiveMp.apply(this, arguments);
    };
    const __seekActiveMp = deckSeekActive;
    deckSeekActive = function(delta) {
      const c = mpCtl(activeSlot);
      if (c) {
        if (c.live) { errorLine.textContent = 'Live stream — nothing to seek.'; return false; }
        const step = Math.abs(delta) || (appSettings.seekSeconds || 10);
        const p = pbPos(activeSlot);
        const next = Math.max(0, (p ? p.t : 0) + (delta < 0 ? -step : step));
        pbSeek(activeSlot, next);
        try { deckFlashMsg((delta < 0 ? '⏪ -' : '⏩ +') + step + 's → ' + fmtTime(next)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:399', e); }
        return true;
      }
      return __seekActiveMp.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:404', e); }
  // Mute / solo / focus rules: in-player, never a reload.
  try {
    const __applyAudioMp = applyAudioState;
    applyAudioState = function(i) {
      const s = slots[i];
      const k = s && s.parsed && s.parsed.kind;
      if (k && MP_KINDS[k] && screens[i]) {
        const m = effectiveMuted(i);
        if (s._appliedMuted === m) return;
        s._appliedMuted = m;
        const c = mpCtl(i);
        if (c) { c.setMuted(m); return; }
        const media = screens[i].querySelector('.nv-main, video, audio');
        if (media) {
          let routed = false;
          try { routed = !!deckAttachSlotAudio(i) && !!deckApplySlotAudio(i); } catch (_e) { deckDebugCatch('161-more-platforms', _e); }
          if (!routed) { try { media.muted = m; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:418', e); } }
          return;
        }
        const wv = screens[i].querySelector('webview');
        if (wv) { try { wv.setAudioMuted(m); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:420', e); } }
        return;
      }
      return __applyAudioMp.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:425', e); }
  document.addEventListener('input', (e) => {
    try {
      const sl = e.target;
      if (!sl || !sl.classList || !sl.classList.contains('vol-slider')) return;
      const i = +sl.getAttribute('data-slot');
      const s = slots[i];
      const k = s && s.parsed && s.parsed.kind;
      if (!k || !MP_KINDS[k]) return;
      const v = Math.max(0, Math.min(100, parseInt(sl.value, 10) || 0));
      const c = mpCtl(i);
      if (c) { c.setVolume(v); return; }
      const media = screens[i] && screens[i].querySelector('.nv-main');
      if (media) media.volume = v / 100;
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:439', err); }
  });
  // Ready players pick up the remembered volume once they talk.
  setInterval(() => {
    for (let i = 0; i < layoutCount; i++) {
      try {
        const c = mpCtl(i);
        if (!c || !c.ready || c._volApplied) continue;
        c._volApplied = true;
        const v = pbSlotVol(i);
        if (v < 100) c.setVolume(v);
        if (effectiveMuted(i)) c.setMuted(true);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:451', e); }
    }
  }, 1500);
  // ——— Platform identity: color, icon key, chat ———
  try {
    const __kindColorMp = kindColor;
    kindColor = function(kind) { return MP_COLOR[kind] || __kindColorMp.apply(this, arguments); };
    const __platOfMp = deckPlatOf;
    deckPlatOf = function(url) {
      try { const k = (parseUrl(String(url || '')) || {}).kind; if (k && MP_KINDS[k]) return k === 'instagram-live' ? 'instagram' : k; } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:460', e); }
      return __platOfMp.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:463', e); }
  // ——— Palette ———
  async function mpOpenPrompt() {
    const u = await askText('Play a Vimeo, Dailymotion, SoundCloud, Bandcamp or Instagram link', '', 'Paste the page link (video, track, album, reel or /live).');
    if (!u || !String(u).trim()) return false;
    const p = mpParse(String(u).trim());
    if (!p) { errorLine.textContent = 'Not a Vimeo / Dailymotion / SoundCloud / Bandcamp / Instagram link.'; return false; }
    try { input.value = String(u).trim(); loadUrl(String(u).trim(), activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:470', e); }
    return true;
  }
  try {
    deckPaletteExtra.push(
      { label: 'Play a Vimeo / Dailymotion / SoundCloud / Bandcamp / Instagram link…', run: () => mpOpenPrompt(), hay: 'vimeo dailymotion soundcloud bandcamp instagram reel music album track play' },
      { label: 'Bandcamp: next track (active slot)', run: () => { const w = screens[activeSlot] && screens[activeSlot].querySelector('.nv-wrap'); if (!mpBcStep(w, 1)) errorLine.textContent = 'No next Bandcamp track here.'; }, hay: 'bandcamp next track album' },
      { label: 'Bandcamp: previous track (active slot)', run: () => { const w = screens[activeSlot] && screens[activeSlot].querySelector('.nv-wrap'); if (!mpBcStep(w, -1)) errorLine.textContent = 'No previous Bandcamp track here.'; }, hay: 'bandcamp previous track album' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:479', e); }
  try {
    Object.assign(window.__deck25, {
      mpParse: (u) => mpParse(u),
      pbPos: (i) => { const p = pbPos(i); return p ? { type: p.type, t: p.t, dur: p.dur, paused: p.paused } : null; },
      slotLabel: (i) => (slots[i] && slots[i].label) || '',
      setActive: (i) => { try { setActiveSlot(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:485', e); } return activeSlot; },
      mpCtl: (i) => { const c = mpCtl(i); return c ? { kind: c.kind, ready: c.ready, t: c.t, dur: c.dur, paused: c.paused, muted: c.muted, vol: c.vol, live: c.live, started: c.started } : null; },
      mpCmd: (i, what, v) => { const c = mpCtl(i); if (!c) return false; if (what === 'seek') c.seek(v); else if (what === 'vol') c.setVolume(v); else if (what === 'mute') c.setMuted(!!v); else c[what](); return true; },
      mpBc: (i) => { const w = screens[i] && screens[i].querySelector('.nv-wrap'); return w && w._bc ? { idx: w._bc.idx, n: w._bc.tracks.length, title: (w._bc.tracks[w._bc.idx] || {}).title, src: (w.querySelector('.nv-main') || {}).src } : null; },
      mpBcStep: (i, d) => mpBcStep(screens[i] && screens[i].querySelector('.nv-wrap'), d)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('161-more-platforms:491', e); }
