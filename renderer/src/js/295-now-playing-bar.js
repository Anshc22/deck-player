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
    bar.innerHTML =
      '<div class="np-slots" id="npSlots"></div>' +
      '<div class="np-media">' +
        '<span class="np-art" id="npArt" aria-hidden="true"></span>' +
        '<div class="np-meta">' +
          '<strong class="np-title" id="npTitle"></strong>' +
          '<small class="np-sub" id="npSub"></small>' +
        '</div>' +
      '</div>' +
      '<div class="np-controls">' +
        '<button type="button" class="np-btn" id="npPrev" title="Previous in queue" aria-label="Previous" data-no-action-icon="">⏮</button>' +
        '<button type="button" class="np-btn np-play" id="npPlay" title="Play / Pause active slot" aria-label="Play or pause" data-no-action-icon="">⏯</button>' +
        '<button type="button" class="np-btn" id="npNext" title="Next in queue" aria-label="Next" data-no-action-icon="">⏭</button>' +
        '<button type="button" class="np-pill" id="npSpeed" title="Cycle playback speed" data-no-action-icon="">1×</button>' +
        '<button type="button" class="np-btn" id="npMute" title="Mute / Unmute active slot" aria-label="Mute active slot" data-no-action-icon="">🔊</button>' +
        '<button type="button" class="np-btn np-pin" id="npPin" title="Keep Now Playing bar always visible" aria-pressed="false" data-no-action-icon="">📌</button>' +
        '<button type="button" class="np-btn np-close" id="npHide" title="Hide bar" aria-label="Hide Now Playing bar" data-no-action-icon="">×</button>' +
      '</div>' +
      '<div class="np-progress"><i id="npProgFill"></i></div>';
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
    const progFill = $('#npProgFill');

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
      if (typeof errorLine !== 'undefined' && errorLine) {
        errorLine.textContent = dir > 0 ? 'No next item in Media queue.' : 'No previous item in Media queue.';
      }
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
    function setBarHidden(h) {
      if (lastHidden !== h) {
        lastHidden = h;
        bar.hidden = h;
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
        } else if (!slotsEl.hidden) {
          slotsEl.hidden = true;
        }

        // Artwork & title
        let title = (typeof deckNameFor === 'function' ? deckNameFor(s.url, s.label, s.parsed) : (s.label || s.url)) || 'Playing';
        if (typeof deckCleanLocalTitle === 'function') title = deckCleanLocalTitle(title);
        const chan = (typeof deckChanNameFor === 'function' ? deckChanNameFor(s.url, s.parsed) : '') || '';
        const isLive = typeof pbLive === 'function' ? pbLive(ai) : false;
        const pos = typeof pbPos === 'function' ? pbPos(ai) : null;
        const timeStr = isLive ? 'LIVE' : (pos && pos.dur > 0 && typeof fmtTime === 'function' ? (fmtTime(pos.t || 0) + ' / ' + fmtTime(pos.dur)) : '');
        const sub = [chan, timeStr].filter(Boolean).join(' · ');

        if (titleEl.textContent !== title) titleEl.textContent = title;
        if (subEl.textContent !== sub) subEl.textContent = sub;

        const thumb = (typeof deckTipThumb === 'function' ? deckTipThumb(s.url) : '') || (typeof deckVinfoGet === 'function' && (deckVinfoGet(s.url) || {}).thumb) || '';
        const artKey = thumb || ('plat:' + (typeof deckPlatOf === 'function' ? deckPlatOf(s.url) : ''));
        if (artEl._key !== artKey) {
          artEl._key = artKey;
          if (thumb && /^https?:|^data:image\/|^file:/i.test(thumb)) {
            artEl.innerHTML = '<img src="' + escHtml(thumb) + '" alt="" referrerpolicy="no-referrer">';
          } else {
            const plat = typeof deckPlatOf === 'function' ? deckPlatOf(s.url) : '';
            artEl.innerHTML = (plat && typeof deckPlatSvg === 'function' ? deckPlatSvg(plat) : (typeof deckIcon === 'function' ? deckIcon('play') : '▶'));
          }
        }

        const isPaused = pos ? !!pos.paused : !!pausedGlobal;
        const nextPlayTxt = isPaused ? '▶' : '⏸';
        const nextPlayTitle = isPaused ? 'Play active slot' : 'Pause active slot';
        if (lastPlayTxt !== nextPlayTxt) { lastPlayTxt = nextPlayTxt; playBtn.textContent = nextPlayTxt; }
        if (lastPlayTitle !== nextPlayTitle) { lastPlayTitle = nextPlayTitle; playBtn.title = nextPlayTitle; }

        const spd = typeof slotSpeed === 'function' ? slotSpeed(ai) : (Number(s.speed) || 1);
        const nextSpdTxt = (Math.round(spd * 100) / 100) + '×';
        if (lastSpdTxt !== nextSpdTxt) { lastSpdTxt = nextSpdTxt; speedBtn.textContent = nextSpdTxt; }

        const isMuted = !!(s.muted || (typeof audioState !== 'undefined' && audioState[ai] && audioState[ai].muted));
        const nextMuteTxt = isMuted ? '🔇' : '🔊';
        if (lastMuteTxt !== nextMuteTxt) { lastMuteTxt = nextMuteTxt; muteBtn.textContent = nextMuteTxt; }
        if (lastMuted !== isMuted) { lastMuted = isMuted; muteBtn.classList.toggle('muted', isMuted); }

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
          if (d && d.fullscreen) setBarHidden(true);
          else setTimeout(paint, 50);
        });
      }
    } catch (_) {}
    if (typeof deckEvery === 'function') deckEvery(1000, paint);
    else setInterval(paint, 1000);
    window.addEventListener('deck-media-info', () => paint());

    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        nowPlayingBar: () => ({ visible: !bar.hidden, alwaysOn, title: titleEl.textContent, sub: subEl.textContent }),
        nowPlayingSetAlways: setAlways,
        nowPlayingRefresh: paint
      });
    } catch (_) {}
  })();
