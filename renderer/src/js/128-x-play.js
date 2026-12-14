  // ═══ X (Twitter) video support ═══
  // Status links (x.com / twitter.com /.../status/<id>, incl. /video/1 and
  // photo pages) play natively: the main process resolves the tweet's HLS +
  // mp4 (key-free via fxtwitter) and the slot gets a native player. Twimg
  // file hosts 403 file://-origin requests, so main poses them as X-page
  // subrequests (see main.js). No chat exists for tweets: video-only slots.
  const xMediaCache = {};
  const __parseUrlX = parseUrl;
  parseUrl = function(raw) {
    const base = __parseUrlX.apply(this, arguments);
    if (base) return base;
    let url;
    try { url = new URL(String(raw || '').trim()); } catch (e) { return null; }
    if (!/^(www\.|m\.|mobile\.)?(x|twitter)\.com$/i.test(url.hostname)) return null;
    const m = url.pathname.match(/\/status\/(\d{10,25})/) || url.pathname.match(/\/i\/status\/(\d{10,25})/);
    if (!m) return null;
    const um = url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\//);
    return { kind: 'x', user: um ? um[1] : '', id: m[1], label: 'X · ' + (um ? '@' + um[1] : m[1].slice(0, 8)) };
  };
  const __buildIframeX = buildIframe;
  buildIframe = function(parsed, muted) {
    if (parsed && parsed.kind === 'x') {
      const hit = parsed.id && xMediaCache[parsed.id];
      const wrap = deckBuildNativePlayer({ src: (hit && hit.mp4) || null, muted, urlKey: null, label: parsed.label });
      const main = wrap.querySelector('.nv-main');
      setTimeout(() => { try { deckResolveAndPlayX(main, parsed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:26', e); } }, 30);
      return wrap;
    }
    return __buildIframeX(parsed, muted);
  };
  function xSlotOfEl(videoEl) {
    try {
      for (let k = 0; k < MAX_SLOTS; k++) {
        if (screens[k] && screens[k].contains(videoEl)) return k;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:36', e); }
    return -1;
  }
  function xOfflineCard(videoEl, parsed, note) {
    try {
      const w = (videoEl && videoEl.closest('.nv-wrap')) || (videoEl && videoEl.parentElement);
      if (!w || w.querySelector('.tt-offline')) return false;
      const d = document.createElement('div');
      d.className = 'tt-offline';
      const b = document.createElement('b');
      b.textContent = note || 'Could not load this X video.';
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Open post';
      btn.addEventListener('click', () => {
        const u = 'https://x.com/' + (parsed.user ? parsed.user + '/status/' : 'i/status/') + parsed.id;
        try { if (window.deck && window.deck.openExternal) window.deck.openExternal(u); else window.open(u, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:50', e); }
      });
      d.appendChild(b); d.appendChild(btn); w.appendChild(d);
      return true;
    } catch (e) { return false; }
  }
  async function deckResolveAndPlayX(videoEl, parsed) {
    const slotIdx = xSlotOfEl(videoEl);
    let holdT = null;
    try {
      if (slotIdx >= 0 && typeof wdAlive === 'function') {
        wdAlive(slotIdx);
        holdT = setInterval(() => { try { wdAlive(slotIdx); } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:62', e); } }, 5000);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:64', e); }
    try {
      if (!parsed || !parsed.id || !window.deck || !window.deck.xResolve) return null;
      const key = parsed.id;
      let hit = xMediaCache[key];
      if (!hit || Date.now() - (hit.ts || 0) > 30 * 60000) {
        const r = await window.deck.xResolve({ url: { user: parsed.user, id: parsed.id } });
        if (!videoEl || !videoEl.isConnected || xSlotOfEl(videoEl) !== slotIdx) return null;
        if (!r || !r.ok || (!r.mp4 && !r.hls)) {
          // Text / photo posts (or an unreachable resolver): show the post
          // itself, as on X (183), instead of an error card.
          if (!(r && r.mock) && typeof deckXShowPost === 'function' && deckXShowPost(slotIdx, parsed)) return null;
          xOfflineCard(videoEl, parsed, (r && r.error) || 'Could not load this X video.');
          return null;
        }
        hit = { mp4: r.mp4 || null, hls: r.hls || null, title: r.title || null, ts: Date.now() };
        xMediaCache[key] = hit;
      }
      // HLS first (adaptive, seeks well), progressive mp4 as fallback.
      if (videoEl && !videoEl.src && !videoEl._deckHls && (hit.mp4 || hit.hls)) {
        let usedHls = false;
        if (hit.hls && typeof deckAttachHlsVideo === 'function') {
          try {
            deckAttachHlsVideo(videoEl, hit.hls, 'X');
            usedHls = !!(videoEl && videoEl._deckHls);
            if (usedHls && hit.mp4) {
              try {
                const h = videoEl._deckHls;
                h.on(Hls.Events.ERROR, (_ev, data) => {
                  try {
                    if (data && data.fatal && videoEl && !videoEl.src) {
                      try { h.destroy(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('128-x-play:94', e2); }
                      try { videoEl._deckHls = null; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('128-x-play:95', e2); }
                      videoEl.src = hit.mp4;
                      const pr2 = videoEl.play();
                      if (pr2 && pr2.catch) pr2.catch(() => {});
                      if (slotIdx >= 0 && typeof wdAlive === 'function') { try { wdAlive(slotIdx); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('128-x-play:99', e2); } }
                    }
                  } catch (e2) { if (typeof deckWarn === 'function') deckWarn('128-x-play:101', e2); }
                });
              } catch (e2) { if (typeof deckWarn === 'function') deckWarn('128-x-play:103', e2); }
            }
          } catch (e) { usedHls = false; }
        }
        if (!usedHls && hit.mp4) {
          try {
            videoEl.src = hit.mp4;
            const pr = videoEl.play();
            if (pr && pr.catch) pr.catch(() => {});
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:112', e); }
        }
        return hit;
      }
      return hit;
    } catch (e) { return null; }
    finally { try { if (holdT) clearInterval(holdT); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('128-x-play:118', e2); } }
  }
  const __kindColorX = kindColor;
  kindColor = function(kind) {
    if (kind === 'x') return '#e7e9ea';
    return __kindColorX.apply(this, arguments);
  };
  async function xOpenPrompt(mock) {
    try {
      const raw = mock && mock.url ? mock.url : await askText('Play an X post', '', 'Paste an x.com / twitter.com status link with a video');
      if (!raw || !String(raw).trim()) return false;
      const p = parseUrl(String(raw).trim());
      if (!p || p.kind !== 'x') { errorLine.textContent = 'That is not an X post link.'; return false; }
      loadUrl(String(raw).trim(), activeSlot);
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Play an X post…', run: () => xOpenPrompt(), hay: 'x twitter tweet video post play' },
        { label: 'Download an X video…', run: () => xDlPrompt(), hay: 'x twitter download mp4 offline save video' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:141', e); }
  })();
  async function xDlPrompt(mock) {
    try {
      const raw = mock && mock.url ? mock.url : await askText('Download an X video', '', 'Paste an x.com / twitter.com status link — it saves into the offline library');
      if (!raw || !String(raw).trim()) return { ok: false };
      if (!window.deck || !window.deck.xResolve || !window.deck.dlStart) { errorLine.textContent = 'Downloads need the app bridge — restart Deck.'; return { ok: false }; }
      errorLine.textContent = 'Resolving X video…';
      const r = await window.deck.xResolve({ url: String(raw).trim(), mock: mock && mock.mock });
      if (!r || !r.ok || !r.mp4) { errorLine.textContent = 'Could not download that post (' + ((r && r.error) || 'no video') + ').'; return { ok: false }; }
      const d = await window.deck.dlStart({ sourceUrl: r.mp4, name: String(r.title || 'x video').slice(0, 80) });
      if (d && d.ok) { errorLine.textContent = 'Downloading X video — see More ▸ Offline library.'; return { ok: true, id: d.id }; }
      errorLine.textContent = 'Download failed (' + ((d && d.error) || '?') + ').';
      return { ok: false };
    } catch (e) { return { ok: false }; }
  }
  try {
    Object.assign(window.__deck25, {
      xResolve: (u, mock) => window.deck.xResolve({ url: u, mock }),
      xParse: (u) => { try { return parseUrl(u); } catch (e) { return null; } },
      xPlay: (mock) => xOpenPrompt(mock),
      xDownload: (u, mock) => xDlPrompt({ url: u, mock })
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('128-x-play:164', e); }
