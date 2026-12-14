  // ═══ TikTok LIVE support ═══
  // Nothing existed for TikTok: links were "unsupported". Now parsed
  // (tiktok = live channel, tiktok-video = a video), played (LIVE natively
  // through hls.js via the main-process resolver, videos through TikTok's
  // official embed), and live-checked (LIVE badges, rules, notifications).
  // Chat: TikTok offers no embeddable live chat, so slots are video-only.
  const ttLiveCache = {};
  const __parseUrlTt = parseUrl;
  parseUrl = function(raw) {
    const base = __parseUrlTt.apply(this, arguments);
    if (base) return base;
    let url;
    try { url = new URL(String(raw || '').trim()); } catch (e) { return null; }
    const host = url.hostname.replace(/^www\.|^m\.|^vm\./, '');
    if (host === 'tiktok.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] && parts[0].charAt(0) === '@') {
        const user = parts[0].slice(1);
        if (!/^[A-Za-z0-9_.]{1,24}$/.test(user)) return null;
        if (parts[1] === 'video' && parts[2]) return { kind: 'tiktok-video', user, id: parts[2].split('?')[0], label: 'TikTok · ' + parts[2].slice(0, 8) };
        return { kind: 'tiktok', user, livePage: parts[1] === 'live', label: 'TikTok LIVE · @' + user };
      }
      const emb = url.pathname.match(/^\/embed\/v2\/([A-Za-z0-9]+)/);
      if (emb) return { kind: 'tiktok-video', user: '', id: emb[1], label: 'TikTok · ' + emb[1].slice(0, 8) };
    }
    return null;
  };
  const __buildIframeTt = buildIframe;
  buildIframe = function(parsed, muted) {
    if (parsed && parsed.kind === 'tiktok-video') {
      const f = document.createElement('iframe');
      f.allow = 'autoplay; fullscreen; encrypted-media';
      f.allowFullscreen = true;
      f.src = 'https://www.tiktok.com/embed/v2/' + encodeURIComponent(parsed.id);
      return f;
    }
    if (parsed && parsed.kind === 'tiktok') {
      const hit = parsed.user && ttLiveCache[parsed.user.toLowerCase()];
      const wrap = deckBuildNativePlayer({ hlsUrl: (hit && hit.hls) || null, muted, urlKey: null, label: parsed.label });
      const main = wrap.querySelector('.nv-main');
      setTimeout(() => { try { deckResolveAndPlayTiktok(main, parsed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:41', e); } }, 30);
      return wrap;
    }
    return __buildIframeTt(parsed, muted);
  };
  function ttSlotOfEl(videoEl) {
    try {
      for (let k = 0; k < MAX_SLOTS; k++) {
        if (screens[k] && screens[k].contains(videoEl)) return k;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:51', e); }
    return -1;
  }
  function ttOfflineCard(videoEl, parsed, note) {
    try {
      const user = (parsed && parsed.user) || '';
      const w = (videoEl && videoEl.closest('.nv-wrap')) || (videoEl && videoEl.parentElement);
      if (!w || w.querySelector('.tt-offline')) return false;
      const d = document.createElement('div');
      d.className = 'tt-offline';
      const b = document.createElement('b');
      b.textContent = note || ('@' + user + ' is not live right now.');
      const s = document.createElement('span');
      s.textContent = note ? 'TikTok offers no replay here — open the profile in the browser.' : 'TikTok offers no replay here — open the profile in the browser.';
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Open profile';
      btn.addEventListener('click', () => {
        const u = 'https://www.tiktok.com/@' + encodeURIComponent(user);
        try { if (window.deck && window.deck.openExternal) window.deck.openExternal(u); else window.open(u, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:68', e); }
      });
      d.appendChild(b); d.appendChild(s); d.appendChild(btn); w.appendChild(d);
      return true;
    } catch (e) { return false; }
  }
  async function deckResolveAndPlayTiktok(videoEl, parsed) {
    // The watchdog flags sourceless players after 22s; a resolve in flight is
    // not a dead embed — hold it off until the resolve settles either way.
    const slotIdx = ttSlotOfEl(videoEl);
    let holdT = null;
    try {
      if (slotIdx >= 0 && typeof wdAlive === 'function') {
        wdAlive(slotIdx);
        holdT = setInterval(() => { try { wdAlive(slotIdx); } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:82', e); } }, 5000);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:84', e); }
    try {
      const user = parsed && parsed.user;
      if (!user || !window.deck || !window.deck.tiktokLive) return null;
      const key = user.toLowerCase();
      let hit = ttLiveCache[key];
      // A fresh hit is authoritative either way (live with HLS, or not live)
      // — only refetch when there is none or it is older than 5 minutes.
      if (!hit || Date.now() - (hit.ts || 0) > 5 * 60000) {
        const r = await window.deck.tiktokLive({ user });
        if (!r || !r.ok) { ttOfflineCard(videoEl, parsed, '@' + user + ' — could not reach TikTok (' + ((r && r.error) || 'offline?') + ').'); return null; }
        hit = { hls: r.hls || null, live: !!r.live, title: r.title || null, ts: Date.now() };
        ttLiveCache[key] = hit;
        try {
          const u = 'https://www.tiktok.com/@' + user;
          liveStatus[u] = hit.live ? 'on' : 'off';
          liveStatus[parsed._srcUrl || u] = liveStatus[u];
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:101', e); }
        if (hit.title && videoEl) { try { videoEl.setAttribute('data-tt-title', hit.title); } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:102', e); } }
      }
      if (hit.hls && videoEl && !videoEl._deckHls) {
        try { deckAttachHlsVideo(videoEl, hit.hls, 'TikTok'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:105', e); }
        return hit;
      }
      if (!hit.live) ttOfflineCard(videoEl, parsed, null);
      return hit;
    } catch (e) { return null; }
    finally { try { if (holdT) clearInterval(holdT); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:111', e2); } }
  }
  // Live checks: TikTok LIVE badges feed favorites, rules and notifications.
  const __checkLiveTt = checkLive;
  checkLive = async function(item) {
    try {
      const parsed = parseUrl(item.url);
      if (parsed && (parsed.kind === 'tiktok') && parsed.user && window.deck && window.deck.tiktokLive) {
        const r = await window.deck.tiktokLive({ user: parsed.user });
        // No answer (offline): unknown, not OFF — see deckLiveNotifyGate.
        liveStatus[item.url] = !(r && r.ok) ? (liveStatus[item.url] === 'on' ? 'on' : 'unk') : r.live ? 'on' : 'off';
        try { deckTrackLive(item.url, liveStatus[item.url], '@' + parsed.user); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:122', e2); }
        return;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:125', e); }
    return __checkLiveTt.apply(this, arguments);
  };
  const __platOfTt = deckPlatOf;
  deckPlatOf = function(url) {
    try {
      const k = String(((typeof parseUrl === 'function' && parseUrl(String(url || ''))) || {}).kind || '');
      if (k.indexOf('tiktok') === 0) return 'tiktok';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:133', e); }
    return __platOfTt.apply(this, arguments);
  };
  const __kindColorTt = kindColor;
  kindColor = function(kind) {
    if (kind && String(kind).indexOf('tiktok') === 0) return '#FE2C55';
    return __kindColorTt.apply(this, arguments);
  };
  async function ttOpenPrompt(mock) {
    try {
      const raw = mock && mock.url ? mock.url : await askText('Play TikTok LIVE', '', 'Paste a TikTok profile or LIVE link, e.g. tiktok.com/@someone');
      if (!raw || !String(raw).trim()) return false;
      const p = parseUrl(String(raw).trim());
      if (!p || p.kind.indexOf('tiktok') !== 0) { errorLine.textContent = 'That is not a TikTok link.'; return false; }
      loadUrl(String(raw).trim(), activeSlot);
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Play TikTok LIVE…', run: () => ttOpenPrompt(), hay: 'tiktok live play stream' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:156', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      tiktokResolve: (u, mock) => window.deck.tiktokLive({ url: u, mock }),
      tiktokSeed: (u, hit) => { try { ttLiveCache[String(u || '').toLowerCase()] = hit; return true; } catch (e) { return false; } },
      tiktokParse: (u) => { try { return parseUrl(u); } catch (e) { return null; } },
      tiktokPlay: (mock) => ttOpenPrompt(mock),
      tiktokCache: () => Object.keys(ttLiveCache)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('122-tiktok:166', e); }
