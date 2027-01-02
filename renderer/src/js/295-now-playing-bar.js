  // ═══ #20 Persistent Now-Playing Mini-Bar / Global Transport Strip ═══
  // Compact floating transport bar at the bottom of Deck whenever at least
  // one slot is loaded AND either an overlay (VOD browser, History, Settings,
  // TV Library, Media queue) is open OR the user toggled it always-on.
  (function initNowPlayingBar() {
    if (typeof DECK25_SECONDARY !== 'undefined' && DECK25_SECONDARY) return;
    const NP_ALWAYS_KEY = 'deck_np_always_v1';
    const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
    let alwaysOn = false;
    let dismissedForOverlay = false;
    try { alwaysOn = localStorage.getItem(NP_ALWAYS_KEY) === '1'; } catch (_) {}

    const bar = document.createElement('div');
    bar.id = 'deckNowPlayingBar';
    bar.className = 'deck-np-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Now playing transport controls');
    bar.hidden = true;
    const npIco = (name, fallback) => (typeof deckIcon === 'function' ? deckIcon(name) : fallback);
    bar.innerHTML =
      '<div class="np-slots" id="npSlots" hidden></div>' +
      '<div class="np-media">' +
        '<span class="np-art" id="npArt" aria-hidden="true"></span>' +
        '<div class="np-meta">' +
          '<strong class="np-title" id="npTitle"></strong>' +
          '<small class="np-sub" id="npSub"></small>' +
        '</div>' +
      '</div>' +
      '<div class="np-controls">' +
        '<button type="button" class="np-btn" id="npPrev" title="Previous in queue" aria-label="Previous" data-no-action-icon="">' + npIco('skipBack', '⏮') + '</button>' +
        '<button type="button" class="np-btn np-play" id="npPlay" title="Play / Pause active slot" aria-label="Play or pause" data-no-action-icon="">' + npIco('playPause', '⏯') + '</button>' +
        '<button type="button" class="np-btn" id="npNext" title="Next in queue" aria-label="Next" data-no-action-icon="">' + npIco('skipForward', '⏭') + '</button>' +
        '<button type="button" class="np-pill" id="npSpeed" title="Cycle playback speed" aria-label="Playback speed" data-no-action-icon="">1×</button>' +
        '<button type="button" class="np-btn" id="npMute" title="Mute / Unmute active slot" aria-label="Mute active slot" aria-pressed="false" data-no-action-icon="">' + npIco('volume', '🔊') + '</button>' +
        '<button type="button" class="np-btn np-pin" id="npPin" title="Keep Now Playing bar always visible" aria-label="Pin Now Playing bar" aria-pressed="false" data-no-action-icon="">' + npIco('pin', '⌖') + '</button>' +
        '<button type="button" class="np-btn np-close" id="npHide" title="Hide bar" aria-label="Hide Now Playing bar" data-no-action-icon="">' + npIco('x', '×') + '</button>' +
      '</div>' +
      '<div class="np-progress" id="npProgress" role="slider" aria-label="Seek active video" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="npProgFill"></i><span class="np-seek-tip" id="npSeekTip" hidden></span></div>';
    document.body.appendChild(bar);

    const $ = (s) => bar.querySelector(s);
    const slotsEl = $('#npSlots');
    const artEl = $('#npArt');
    const titleEl = $('#npTitle');
    const subEl = $('#npSub');
    const playBtn = $('#npPlay');
    const speedBtn = $('#npSpeed');
    const muteBtn = $('#npMute');
    const pinBtn = $('#npPin');
    const progEl = $('#npProgress');
    const progFill = $('#npProgFill');
    const seekTip = $('#npSeekTip');
    const mediaBox = bar.querySelector('.np-media');

    // #45: Click media artwork/title -> dismiss open overlay and focus the active slot
    if (mediaBox) {
      mediaBox.style.cursor = 'pointer';
      mediaBox.title = 'Jump to playing slot';
      mediaBox.addEventListener('click', () => {
        try {
          if (typeof vbClose === 'function' && document.getElementById('vodBrowser')?.classList.contains('open')) vbClose();
          document.getElementById('tvLibClose')?.click();
          if (document.getElementById('settingsModal')?.classList.contains('open')) document.getElementById('settingsCancel')?.click();
          if (document.getElementById('fxModal')?.classList.contains('open') && typeof deck26ModalClose === 'function') deck26ModalClose();
          document.getElementById('histSearchClose')?.click();
          const ai = typeof activeSlot === 'number' ? activeSlot : 0;
          if (typeof setActiveSlot === 'function') setActiveSlot(ai);
          if (frames[ai] && typeof frames[ai].scrollIntoView === 'function') frames[ai].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch (_) {}
      });
    }

    // #45: Wheel over #npMute adjusts active slot volume ±5%
    muteBtn.addEventListener('wheel', (e) => {
      e.preventDefault();
      const i = typeof activeSlot === 'number' ? activeSlot : 0;
      const delta = e.deltaY < 0 ? 5 : -5;
      if (typeof bumpVolume === 'function') bumpVolume(delta, i);
      else if (typeof deckBumpVolume === 'function') deckBumpVolume(i, delta);
      paint();
    }, { passive: false });

    // #45: Interactive scrubbable progress bar for VOD / local / LAN slots
    if (progEl) {
      let npDragging = false;
      const seekAtClientX = (clientX, commit) => {
        if (bar.classList.contains('np-live')) return;
        const i = typeof activeSlot === 'number' ? activeSlot : 0;
        const pos = typeof pbPos === 'function' ? pbPos(i) : null;
        if (!pos || !(pos.dur > 0)) return;
        const r = progEl.getBoundingClientRect();
        if (!(r.width > 0)) return;
        const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
        const sec = ratio * pos.dur;
        if (seekTip) {
          seekTip.textContent = typeof fmtTime === 'function' ? fmtTime(sec) : Math.round(sec) + 's';
          seekTip.style.left = (ratio * 100).toFixed(1) + '%';
          seekTip.hidden = false;
        }
        if (commit) {
          if (typeof pbSeek === 'function') pbSeek(i, sec);
          else if (typeof deckSeekSlot === 'function') deckSeekSlot(i, sec);
          progFill.style.width = (ratio * 100).toFixed(1) + '%';
        }
      };
      progEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || bar.classList.contains('np-live')) return;
        npDragging = true;
        try { progEl.setPointerCapture(e.pointerId); } catch (_) {}
        seekAtClientX(e.clientX, true);
      });
      progEl.addEventListener('pointermove', (e) => seekAtClientX(e.clientX, npDragging));
      progEl.addEventListener('pointerup', (e) => {
        if (!npDragging) return;
        npDragging = false;
        seekAtClientX(e.clientX, true);
        try { progEl.releasePointerCapture(e.pointerId); } catch (_) {}
      });
      progEl.addEventListener('pointerleave', () => { if (!npDragging && seekTip) seekTip.hidden = true; });
    }

    function setAlways(on) {
      alwaysOn = !!on;
      dismissedForOverlay = false;
      try { localStorage.setItem(NP_ALWAYS_KEY, alwaysOn ? '1' : '0'); } catch (_) {}
      const menuBtn = document.getElementById('nowPlayingBtn');
      if (menuBtn) {
        menuBtn.classList.toggle('active', alwaysOn);
        menuBtn.setAttribute('aria-pressed', String(alwaysOn));
      }
      paint();
    }

    function anyOverlayOpen() {
      return !!document.querySelector('#vodBrowser.open, #settingsModal.open, .modal-backdrop.open, #tvLibraryModal.open');
    }

    function activeSlotPlayPause() {
      const i = typeof activeSlot === 'number' ? activeSlot : 0;
      const s = slots[i];
      if (!s) return;
      const v = screens[i] && screens[i].querySelector('video');
      if (v) {
        if (v.paused) v.play().catch(() => {});
        else v.pause();
        paint();
        return;
      }
      if (typeof deckTogglePlayback === 'function') {
        deckTogglePlayback();
        paint();
      }
    }

    function activeSlotNextPrev(dir) {
      const i = typeof activeSlot === 'number' ? activeSlot : 0;
      if (window.DeckPlayQueue) {
        if (dir > 0 && typeof window.DeckPlayQueue.hasNext === 'function' && window.DeckPlayQueue.hasNext()) {
          window.DeckPlayQueue.playNext(i);
          return;
        }
        if (dir < 0 && typeof window.DeckPlayQueue.playPrev === 'function' && window.DeckPlayQueue.playPrev(i)) {
          return;
        }
      }
      if (dir > 0 && slots[i] && slots[i].url && window.__deck25 && typeof window.__deck25.tvNextEpisode === 'function') {
        const nxt = window.__deck25.tvNextEpisode(slots[i].url);
        if (nxt && nxt.episode) { loadUrl(nxt.episode.url, i); return; }
      }
      const msg = dir > 0 ? 'No next item in Media queue.' : 'No previous item in Media queue.';
      if (anyOverlayOpen() && typeof deckToast === 'function') deckToast(msg, 'info');
      else if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = msg;
    }

    $('#npPrev').addEventListener('click', () => activeSlotNextPrev(-1));
    playBtn.addEventListener('click', () => activeSlotPlayPause());
    $('#npNext').addEventListener('click', () => activeSlotNextPrev(1));
    speedBtn.addEventListener('click', () => {
      const i = typeof activeSlot === 'number' ? activeSlot : 0;
      const s = slots[i];
      if (!s) return;
      const cur = typeof slotSpeed === 'function' ? slotSpeed(i) : (Number(s.speed) || 1);
      const idx = SPEEDS.findIndex(v => Math.abs(v - cur) < 0.05);
      const next = SPEEDS[(idx + 1) % SPEEDS.length];
      s.speed = next;
      const v = screens[i] && screens[i].querySelector('video');
      if (v) v.playbackRate = next;
      if (typeof applySlotSpeed === 'function') { try { applySlotSpeed(i); } catch (_) {} }
      paint();
    });
    muteBtn.addEventListener('click', () => {
      const i = typeof activeSlot === 'number' ? activeSlot : 0;
      if (typeof toggleMute === 'function') toggleMute(i);
      paint();
    });
    pinBtn.addEventListener('click', () => setAlways(!alwaysOn));
    $('#npHide').addEventListener('click', () => {
      if (alwaysOn) setAlways(false);
      dismissedForOverlay = true;
      bar.hidden = true;
    });

    let lastOverlayState = false;
    let lastHidden = true;
    let lastPlayTxt = '', lastPlayTitle = '', lastSpdTxt = '', lastMuteTxt = '', lastMuted = false, lastPinOn = false, lastPct = '', lastLive = false;
    const liveFrameCache = new Map(); // url -> { dataUrl, at, dark }
    const failedThumbUrls = new Set(); // http(s) thumb URLs that failed to load
    let captureCanvas = null;

    function isRealThumbSrc(src) {
      const s = String(src || '').trim();
      if (!s) return false;
      if (/^data:image\/svg\+xml/i.test(s)) return false;
      if (/#lthumb=/.test(s)) return false;
      if (failedThumbUrls.has(s)) return false;
      return /^(?:https?:|data:image\/|file:)/i.test(s);
    }

    function captureSlotVideoFrame(slotIdx, url) {
      const key = String(url || '');
      if (!key) return '';
      const cached = liveFrameCache.get(key);
      const now = Date.now();
      // Reuse a bright cached frame for 20s; retry dark/fade-in frames every 2s.
      if (cached && cached.dataUrl && (now - cached.at) < (cached.dark ? 2000 : 20000)) {
        return cached.dataUrl;
      }
      try {
        const v = screens[slotIdx] && screens[slotIdx].querySelector('video');
        if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return (cached && cached.dataUrl) || '';
        // Don't repeatedly redraw/readback pixels while the video is paused on the same dark frame.
        if (v.paused && cached && cached.dataUrl) return cached.dataUrl;
        if (!captureCanvas) {
          captureCanvas = document.createElement('canvas');
          captureCanvas.width = 160;
          captureCanvas.height = 90;
        }
        const ctx = captureCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return (cached && cached.dataUrl) || '';
        const vw = v.videoWidth, vh = v.videoHeight;
        const scale = Math.max(160 / vw, 90 / vh);
        const dw = vw * scale, dh = vh * scale;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, 160, 90);
        ctx.drawImage(v, (160 - dw) / 2, (90 - dh) / 2, dw, dh);
        // Sample 5 pixels to detect solid black intro/fade frames so we recapture once video brightens.
        let dark = false;
        try {
          const pts = [[40, 25], [120, 25], [80, 45], [40, 65], [120, 65]];
          let lumaSum = 0;
          for (const [px, py] of pts) {
            const d = ctx.getImageData(px, py, 1, 1).data;
            lumaSum += (d[0] * 0.299 + d[1] * 0.587 + d[2] * 0.114);
          }
          dark = (lumaSum / pts.length) < 12;
        } catch (_) {}
        const dataUrl = captureCanvas.toDataURL('image/jpeg', 0.78);
        if (!dataUrl || dataUrl.length < 200) return (cached && cached.dataUrl) || '';
        // If we already have a bright frame and the current frame is dark (transition/fade), keep the bright frame.
        if (dark && cached && cached.dataUrl && !cached.dark) {
          cached.at = now;
          return cached.dataUrl;
        }
        if (liveFrameCache.size > 40) {
          const firstKey = liveFrameCache.keys().next().value;
          if (firstKey) liveFrameCache.delete(firstKey);
        }
        liveFrameCache.set(key, { dataUrl, at: now, dark });
        // Share captured frame with LAN stream thumb cache so tooltips/toasts get it too when no TVMaze art exists.
        if (/\/lan\/stream\//i.test(key) && !dark && window.__deck25 && typeof window.__deck25.tvSetLanThumb === 'function') {
          try {
            const curTip = typeof deckTipThumb === 'function' ? deckTipThumb(key) : '';
            if (!isRealThumbSrc(curTip)) window.__deck25.tvSetLanThumb(key, dataUrl);
          } catch (_) {}
        }
        return dataUrl;
      } catch (_) {
        return (cached && cached.dataUrl) || '';
      }
    }

    function resolveNowPlayingThumb(slotIdx, url) {
      const cands = [];
      try { if (typeof deckTipThumb === 'function') cands.push(deckTipThumb(url)); } catch (_) {}
      try { if (typeof deckVinfoGet === 'function') cands.push((deckVinfoGet(url) || {}).thumb); } catch (_) {}
      try { if (typeof dmGetMeta === 'function') cands.push((dmGetMeta(url) || {}).art); } catch (_) {}
      for (const c of cands) {
        if (isRealThumbSrc(c)) return c;
      }
      // Fallback: capture a live frame straight from the slot's active <video> element
      // (covers LAN streams, Kick Live/VOD, local files before ffmpeg finishes, direct MP4/HLS).
      const liveFrame = captureSlotVideoFrame(slotIdx, url);
      if (liveFrame) return liveFrame;
      return '';
    }
    function setBarHidden(h) {
      if (lastHidden !== h) {
        lastHidden = h;
        bar.hidden = h;
        document.body.classList.toggle('np-bar-open', !h);
      }
    }
    function isFullscreenOrTheater() {
      return !!(
        document.fullscreenElement
        || document.body.classList.contains('winfs')
        || document.body.classList.contains('mini-mode')
        || document.body.classList.contains('theater')
        || document.body.classList.contains('slot-theater')
        || document.body.classList.contains('px-cursor-idle')
      );
    }
    function paint() {
      try {
        if (isFullscreenOrTheater()) {
          setBarHidden(true);
          return;
        }
        const n = typeof layoutCount === 'number' ? layoutCount : 1;
        const loaded = [];
        for (let i = 0; i < n; i++) if (slots[i] && slots[i].url) loaded.push(i);
        if (!loaded.length) {
          setBarHidden(true);
          return;
        }
        const overlay = anyOverlayOpen();
        if (overlay !== lastOverlayState) {
          if (overlay) dismissedForOverlay = false;
          lastOverlayState = overlay;
        }
        const shouldShow = alwaysOn || (overlay && !dismissedForOverlay);
        if (!shouldShow) {
          setBarHidden(true);
          return;
        }

        const ai = loaded.includes(activeSlot) ? activeSlot : loaded[0];
        const s = slots[ai];
        setBarHidden(false);

        // Slot switcher pills (when 2+ slots loaded)
        if (loaded.length > 1) {
          const sig = loaded.join(',') + ':' + ai;
          if (slotsEl._sig !== sig) {
            slotsEl._sig = sig;
            slotsEl.innerHTML = '';
            loaded.forEach((idx) => {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'np-slot-pill' + (idx === ai ? ' on' : '');
              b.textContent = 'S' + (idx + 1);
              b.title = 'Switch active slot to Slot ' + (idx + 1);
              b.addEventListener('click', () => { if (typeof setActiveSlot === 'function') setActiveSlot(idx); paint(); });
              slotsEl.appendChild(b);
            });
          }
          if (slotsEl.hidden) slotsEl.hidden = false;
        } else {
          if (!slotsEl.hidden) slotsEl.hidden = true;
          if (slotsEl._sig || slotsEl.childElementCount) {
            slotsEl._sig = '';
            slotsEl.innerHTML = '';
          }
        }

        // Artwork & title — never display bare literal "video" when slot/queue/vinfo/history knows a real title
        let title = (typeof deckNameFor === 'function' ? deckNameFor(s.url, s.label, s.parsed) : (s.label || s.url)) || '';
        if (!title || /^video$/i.test(title.trim())) {
          const domLbl = frames[ai] && frames[ai].querySelector('.slot-label')?.textContent?.trim();
          const qHit = (typeof ytQueue !== 'undefined' && Array.isArray(ytQueue)) ? ytQueue.find(x => x && x.url === s.url && x.label && !/^video$/i.test(x.label)) : null;
          const rHit = (typeof recent !== 'undefined' && Array.isArray(recent)) ? recent.find(x => x && x.url === s.url && x.label && !/^video$/i.test(x.label)) : null;
          const cand = [s.title, domLbl, qHit && qHit.label, rHit && rHit.label].find(x => x && !/^video$/i.test(String(x).trim()) && !/^slot\s+\d+$/i.test(String(x).trim()));
          title = cand || '';
        }
        if (typeof deckCleanLocalTitle === 'function' && title) title = deckCleanLocalTitle(title);
        const chan = (typeof deckChanNameFor === 'function' ? deckChanNameFor(s.url, s.parsed) : '') || '';
        if (!title) title = chan || 'Playing';
        const isLive = typeof pbLive === 'function' ? pbLive(ai) : false;
        const pos = typeof pbPos === 'function' ? pbPos(ai) : null;
        const timeStr = isLive ? 'LIVE' : (pos && pos.dur > 0 && typeof fmtTime === 'function' ? (fmtTime(pos.t || 0) + ' / ' + fmtTime(pos.dur)) : '');
        const sub = [chan, timeStr].filter(Boolean).join(' · ');

        if (titleEl.textContent !== title) titleEl.textContent = title;
        if (subEl.textContent !== sub) subEl.textContent = sub;

        const thumb = resolveNowPlayingThumb(ai, s.url);
        const artKey = thumb || ('plat:' + (typeof deckPlatOf === 'function' ? deckPlatOf(s.url) : ''));
        if (artEl._key !== artKey) {
          artEl._key = artKey;
          if (thumb) {
            artEl.innerHTML = '';
            const img = document.createElement('img');
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            img.src = thumb;
            img.addEventListener('error', () => {
              if (!/^data:/i.test(thumb)) failedThumbUrls.add(thumb);
              if (artEl._key === artKey) {
                artEl._key = '';
                const fallbackFrame = captureSlotVideoFrame(ai, s.url);
                if (fallbackFrame) {
                  artEl._key = fallbackFrame;
                  img.src = fallbackFrame;
                } else {
                  const plat = typeof deckPlatOf === 'function' ? deckPlatOf(s.url) : '';
                  artEl.innerHTML = (plat && typeof deckPlatSvg === 'function' ? deckPlatSvg(plat) : (typeof deckIcon === 'function' ? deckIcon('play') : '▶'));
                }
              }
            }, { once: true });
            artEl.appendChild(img);
          } else {
            const plat = typeof deckPlatOf === 'function' ? deckPlatOf(s.url) : '';
            artEl.innerHTML = (plat && typeof deckPlatSvg === 'function' ? deckPlatSvg(plat) : (typeof deckIcon === 'function' ? deckIcon('play') : '▶'));
          }
        }

        const isPaused = pos ? !!pos.paused : !!pausedGlobal;
        const nextPlayKey = isPaused ? 'play' : 'pause';
        const nextPlayTitle = isPaused ? 'Play active slot' : 'Pause active slot';
        if (lastPlayTxt !== nextPlayKey) { lastPlayTxt = nextPlayKey; playBtn.innerHTML = npIco(nextPlayKey, isPaused ? '▶' : '⏸'); }
        if (lastPlayTitle !== nextPlayTitle) { lastPlayTitle = nextPlayTitle; playBtn.title = nextPlayTitle; playBtn.setAttribute('aria-label', nextPlayTitle); }

        const spd = typeof slotSpeed === 'function' ? slotSpeed(ai) : (Number(s.speed) || 1);
        const nextSpdTxt = (Math.round(spd * 100) / 100) + '×';
        if (lastSpdTxt !== nextSpdTxt) { lastSpdTxt = nextSpdTxt; speedBtn.textContent = nextSpdTxt; speedBtn.setAttribute('aria-label', 'Playback speed ' + nextSpdTxt); }

        const isMuted = !!(s.muted || (typeof audioState !== 'undefined' && audioState[ai] && audioState[ai].muted));
        const nextMuteKey = isMuted ? 'volumeMute' : 'volume';
        if (lastMuteTxt !== nextMuteKey) { lastMuteTxt = nextMuteKey; muteBtn.innerHTML = npIco(nextMuteKey, isMuted ? '🔇' : '🔊'); }
        if (lastMuted !== isMuted) { lastMuted = isMuted; muteBtn.classList.toggle('muted', isMuted); muteBtn.setAttribute('aria-pressed', String(isMuted)); muteBtn.setAttribute('aria-label', isMuted ? 'Unmute active slot' : 'Mute active slot'); }

        if (lastPinOn !== alwaysOn) {
          lastPinOn = alwaysOn;
          pinBtn.classList.toggle('on', alwaysOn);
          pinBtn.setAttribute('aria-pressed', String(alwaysOn));
        }

        const pct = isLive ? 100 : (pos && pos.dur > 0 ? Math.max(0, Math.min(100, (pos.t / pos.dur) * 100)) : 0);
        const nextPct = pct.toFixed(1) + '%';
        if (lastPct !== nextPct) { lastPct = nextPct; progFill.style.width = nextPct; }
        if (lastLive !== !!isLive) { lastLive = !!isLive; bar.classList.toggle('np-live', !!isLive); }
      } catch (_) {}
    }

    // Wire More menu toggle + Command Palette action
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !document.getElementById('nowPlayingBtn')) {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = 'nowPlayingBtn';
        b.textContent = 'Now Playing bar';
        b.title = 'Keep the compact Now Playing transport mini-bar pinned at the bottom of Deck';
        b.classList.toggle('active', alwaysOn);
        b.setAttribute('aria-pressed', String(alwaysOn));
        b.addEventListener('click', () => setAlways(!alwaysOn));
        menu.appendChild(b);
      }
      if (typeof deckPaletteExtra !== 'undefined' && Array.isArray(deckPaletteExtra)) {
        deckPaletteExtra.push({
          label: 'Toggle persistent Now Playing mini-bar',
          run: () => setAlways(!alwaysOn),
          icon: 'nowPlaying',
          hay: 'now playing mini bar transport strip play pause speed mute'
        });
      }
    } catch (_) {}

    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) setBarHidden(true);
      else paint();
    });
    try {
      if (window.deck && typeof window.deck.onWinFs === 'function') {
        window.deck.onWinFs((d) => {
          const isFs = !!(d && (d.on != null ? d.on : d.fullscreen));
          if (isFs) setBarHidden(true);
          else setTimeout(paint, 50);
        });
      }
    } catch (_) {}
    if (typeof deckHookAfter === 'function') {
      try { deckHookAfter('applyLayout', 'now-playing-bar', paint); } catch (_) {}
      try { deckHookAfter('setActiveSlot', 'now-playing-bar', paint); } catch (_) {}
    }
    if (typeof deckEvery === 'function') deckEvery(1000, paint);
    else setInterval(paint, 1000);
    window.addEventListener('deck-media-info', () => paint());
    document.addEventListener('loadeddata', (e) => {
      if (e && e.target && e.target.tagName === 'VIDEO') paint();
    }, true);

    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        nowPlayingBar: () => {
          const img = artEl.querySelector('img');
          return {
            visible: !bar.hidden,
            alwaysOn,
            slotsHidden: slotsEl.hidden,
            slotPills: Array.from(slotsEl.querySelectorAll('.np-slot-pill')).map(b => b.textContent),
            title: titleEl.textContent,
            sub: subEl.textContent,
            hasThumbImg: !!(img && img.getAttribute('src') && !/^data:image\/svg\+xml/i.test(img.getAttribute('src'))),
            thumbSrc: img ? img.getAttribute('src') : ''
          };
        },
        nowPlayingSetAlways: setAlways,
        nowPlayingRefresh: paint
      });
    } catch (_) {}
  })();
