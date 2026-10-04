  // ——— YouTube: owner-blocked embeds fall back to the watch page ———
  // Some videos are listed as embeddable yet the embed refuses them (onError
  // 150/101/152 — the owner or a rights claim blocks playback on other sites)
  // and the slot shows "This video is unavailable". youtube.com/watch still
  // plays them: the slot's iframe is swapped for a webview of the watch page,
  // trimmed to just the player. Position, watched log, mute and queue
  // autoplay keep working through a small poller.
  const DECK_YT_PAGE_CSS = [
    'html, body, ytd-app { overflow: hidden !important; background: #000 !important; }',
    '#masthead-container, ytd-masthead, #secondary, #below, #chat, ytd-watch-metadata, tp-yt-app-drawer, ytd-mini-guide-renderer,',
    'ytd-popup-container, tp-yt-iron-overlay-backdrop, ytd-consent-bump-v2-lightbox, #guide { display: none !important; }',
    '#movie_player, #player-container-outer, #player-container-inner, #player-container, #ytd-player, ytd-player {',
    '  position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important;',
    '  max-width: none !important; max-height: none !important; margin: 0 !important; padding: 0 !important; z-index: 2147483000 !important; }',
    '#movie_player video.html5-main-video { width: 100vw !important; height: 100vh !important; left: 0 !important; top: 0 !important; object-fit: contain !important; }'
  ].join('\n');
  const DECK_YT_EMBED_BLOCKED = { 101: 1, 150: 1, 152: 1 };

  function deckYtPageFallback(si, code) {
    const s = slots[si], sc = screens[si];
    if (!s || !sc || !s.parsed || s.parsed.kind !== 'youtube' || !s.parsed.id) return false;
    const fr = sc.querySelector('iframe');
    if (!fr || s._ytPage === s.parsed.id) return false;
    const id = s.parsed.id;
    s._ytPage = id;
    let t = 0;
    try { t = Math.floor(s.ytTime || ((getResume(s.url) || {}).t) || 0); } catch (e) {}
    const w = document.createElement('webview');
    try { const part = (typeof lfContainerPartition === 'function') ? lfContainerPartition('youtube', si) : null; if (part) w.setAttribute('partition', part); } catch (e) {}
    w.setAttribute('allowfullscreen', 'true');
    w.setAttribute('webpreferences', 'autoplayPolicy=no-user-gesture-required');
    // Plain Chrome UA: YouTube serves Electron-branded agents a degraded page.
    w.setAttribute('useragent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
    w.className = fr.className;
    w.style.cssText = 'width:100%;height:100%;border:0;background:#000;';
    w.dataset.ytPage = id;
    w.src = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) + (t > 5 ? '&t=' + t + 's' : '');
    w.addEventListener('dom-ready', () => {
      try { Promise.resolve(w.insertCSS(DECK_YT_PAGE_CSS)).catch(() => {}); } catch (e) {}
      try { w.setAudioMuted(!!effectiveMuted(si)); } catch (e) {}
      try { Promise.resolve(w.executeJavaScript('setTimeout(() => dispatchEvent(new Event("resize")), 400); setTimeout(() => dispatchEvent(new Event("resize")), 2000);')).catch(() => {}); } catch (e) {}
    });
    fr.replaceWith(w);
    try { wireHealth(si, w); } catch (e) {}
    errorLine.textContent = 'Slot ' + (si + 1) + ': this video only plays on YouTube itself — switched to the YouTube page player.';
    deckYtPagePoll(si, w, id);
    return true;
  }

  function deckYtPagePoll(si, w, id) {
    let ended = false;
    const timer = setInterval(() => {
      const s = slots[si];
      if (!w.isConnected || !s || !s.parsed || s.parsed.id !== id) { clearInterval(timer); return; }
      try { w.setAudioMuted(!!effectiveMuted(si)); } catch (e) {}
      let p;
      try { p = w.executeJavaScript('(() => { const v = document.querySelector("#movie_player video"); return v ? [v.currentTime, v.duration, v.ended] : null; })()'); } catch (e) { return; }
      Promise.resolve(p).then((r) => {
        if (!r || slots[si] !== s) return;
        if (isFinite(r[0])) s.ytTime = r[0];
        if (isFinite(r[1]) && r[1] > 0) s.ytDur = r[1];
        try { if (typeof wdAlive === 'function') wdAlive(si); } catch (e) {}
        try { saveResumeForSlot(si, false); } catch (e) {}
        if (r[2] && !ended) {
          ended = true;
          try { deckWatchMarkDone(s.url, s.label); } catch (e) {}
          if (queueAutoplay && queueAutoplay.checked && ytQueue.length && ytQueueIndex + 1 < ytQueue.length) { playQueueIndex(ytQueueIndex + 1); return; }
          try { if (deckAutoNextEffective(si)) playNextInSeries(si); } catch (e) {}
        } else if (!r[2]) ended = false;
      }).catch(() => {});
    }, 3000);
  }

  window.addEventListener('message', (event) => {
    try {
      let data = event.data;
      if (typeof data === 'string') { if (data.indexOf('onError') < 0) return; data = JSON.parse(data); }
      if (!data || data.event !== 'onError' || !DECK_YT_EMBED_BLOCKED[data.info]) return;
      for (let si = 0; si < MAX_SLOTS; si++) {
        const fr = screens[si] && screens[si].querySelector('iframe');
        if (fr && fr.contentWindow === event.source) { deckYtPageFallback(si, data.info); break; }
      }
    } catch (e) {}
  });
