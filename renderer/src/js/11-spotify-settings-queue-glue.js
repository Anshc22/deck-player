  // ——— Spotify in parseUrl/buildIframe (monkey-patch) ———
  const _parseUrl = parseUrl;
  parseUrl = function(raw) {
    const base = _parseUrl(raw);
    if (base) return base;
    let url;
    try { url = new URL(raw.trim()); } catch(e) { return null; }
    const host = url.hostname.replace(/^www\./,'');
    if (host === 'open.spotify.com' || host === 'spotify.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      // track|album|playlist|artist|episode|show
      if (parts.length >= 2 && ['track','album','playlist','artist','episode','show'].includes(parts[0])) {
        return { kind: 'spotify', type: parts[0], id: parts[1].split('?')[0], label: 'Spotify · ' + parts[0] + '/' + parts[1].slice(0,8) };
      }
    }
    // file:// or path-like rejected earlier
    return null;
  };
  const _buildIframe = buildIframe;
  buildIframe = function(parsed, muted) {
    if (parsed.kind === 'spotify') {
      const w = document.createElement('webview');
      w.setAttribute('partition', 'persist:spotify');
      w.setAttribute('webpreferences', 'autoplayPolicy=no-user-gesture-required');
      // Popups stay in-slot (see new-window handler): the logged-out embed
      // opens login via popup, and blocking it is what made Play do nothing.
      w.setAttribute('allowpopups', 'true');
      w.setAttribute('allowfullscreen', 'true');
      // Plain Chrome UA matching running Chromium: Spotify degrades Electron-branded agents to previews.
      w.setAttribute('useragent', typeof deckPlainChromeUa === 'function' ? deckPlainChromeUa() : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36');
      // Embed = compact single-item view. Full client (Premium + login) gives
      // reliable playback, queue and browse — toggled per slot (▣ button).
      const embedUrl = 'https://open.spotify.com/embed/' + parsed.type + '/' + encodeURIComponent(parsed.id) + '?utm_source=generator&theme=0';
      const pageUrl = 'https://open.spotify.com/' + parsed.type + '/' + encodeURIComponent(parsed.id);
      w.src = parsed.spotifyFull ? pageUrl : embedUrl;
      w.dataset.pageUrl = pageUrl;
      w.dataset.embedUrl = embedUrl;
      w.style.cssText = 'width:100%;height:100%;border:0;background:#121212;';
      const stayHere = (url) => {
        if (!url || /^spotify:/i.test(url)) return;
        try { if (w.isConnected) w.loadURL(url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:41', err); }
      };
      w.addEventListener('new-window', (e) => {
        try { if (e.preventDefault) e.preventDefault(); stayHere(e.url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:44', err); }
      });
      w.addEventListener('dom-ready', () => {
        // Honor Deck mute state — webviews have no URL mute flag like iframes.
        // No auto-click: scripted clicks are not user gestures, so playback
        // stays blocked; the user's own click on Play is what starts audio.
        try { if (typeof w.setAudioMuted === 'function') w.setAudioMuted(!!muted); } catch (err) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:50', err); }
      });
      return w;
    }
    return _buildIframe(parsed, muted);
  };
  const _kindColor = kindColor;
  kindColor = function(kind) {
    if (kind === 'spotify') return '#1DB954';
    if (kind && kind.startsWith('local')) return '#8b93a1';
    return _kindColor(kind);
  };

  // Settings save include spotify + oauth fields
  const _save = document.getElementById('settingsSave');
  if (_save) {
    deckSettingsReadNative(() => {
      const partial = {
        twitchClientId: (document.getElementById('setTwitch') || {}).value?.trim?.() || '',
        youtubeApiKey: (document.getElementById('setYoutube') || {}).value?.trim?.() || '',
        twitchClientSecret: (document.getElementById('setTwitchSecret') || {}).value || '',
        youtubeClientId: (document.getElementById('setYtClientId') || {}).value || '',
        youtubeClientSecret: (document.getElementById('setYtClientSecret') || {}).value || '',
        spotifyClientId: (document.getElementById('setSpotifyId') || {}).value || '',
        spotifyClientSecret: (document.getElementById('setSpotifySecret') || {}).value || '',
        kickClientId: (document.getElementById('setKickClientId') || {}).value?.trim?.() || '',
        kickClientSecret: (document.getElementById('setKickClientSecret') || {}).value || ''
      };
      return partial;
    });
  }
  settingsBtn.addEventListener('click', () => {
    setTimeout(() => {
      const map = {
        setTwitchSecret: 'twitchClientSecret',
        setYtClientId: 'youtubeClientId',
        setYtClientSecret: 'youtubeClientSecret',
        setSpotifyId: 'spotifyClientId',
        setSpotifySecret: 'spotifyClientSecret',
        setKickClientId: 'kickClientId',
        setKickClientSecret: 'kickClientSecret'
      };
      Object.keys(map).forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = appSettings[map[id]] || '';
      });
      if (window.deck && window.deck.getOAuthStatus) {
        window.deck.getOAuthStatus().then(st => deckOAuthPaint(st)).catch(() => {});
      }
    }, 100);
  });


  // Expose exact redirect URLs in settings
  settingsBtn.addEventListener('click', async () => {
    try {
      if (window.deck && window.deck.getOAuthRedirectUrls) {
        const u = await window.deck.getOAuthRedirectUrls();
        const th = document.getElementById('twitchRedirectHint');
        const yh = document.getElementById('ytRedirectHint');
        const sh = document.getElementById('spRedirectHint');
        const kh = document.getElementById('kickRedirectHint');
        if (th && u.twitch) th.textContent = u.twitch;
        if (yh && u.youtube) yh.textContent = u.youtube;
        if (sh && u.spotify) sh.textContent = u.spotify;
        if (kh && u.kick) kh.textContent = u.kick;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:112', e); }
    setTimeout(() => {
      const sy = document.getElementById('setSpeedYoutube');
      const sl = document.getElementById('setSpeedLocal');
      if (sy) sy.value = String(appSettings.speedYoutube || 1);
      if (sl) sl.value = String(appSettings.speedLocal || 1);
      const qy = document.getElementById('setDefaultQualityYoutube');
      const qt = document.getElementById('setDefaultQualityTwitch');
      const qk = document.getElementById('setDefaultQualityKick');
      if (qy) qy.value = String(appSettings.defaultQualityYoutube || 'auto');
      if (qt) qt.value = String(appSettings.defaultQualityTwitch || 'auto');
      if (qk) qk.value = String(appSettings.defaultQualityKick || 'auto');
    }, 80);
  });

  // Save speeds & default starting qualities
  const saveSpeedBtn = document.getElementById('settingsSave');
  if (saveSpeedBtn) {
    deckSettingsReadNative(() => {
      const sy = document.getElementById('setSpeedYoutube');
      const sl = document.getElementById('setSpeedLocal');
      const qy = document.getElementById('setDefaultQualityYoutube');
      const qt = document.getElementById('setDefaultQualityTwitch');
      const qk = document.getElementById('setDefaultQualityKick');
      const normQ = (el) => {
        const v = el ? String(el.value || 'auto') : 'auto';
        return ['auto', '1080', '720', '480', '360'].includes(v) ? v : 'auto';
      };
      const partial = {
        speedYoutube: sy ? parseFloat(sy.value) : 1,
        speedLocal: sl ? parseFloat(sl.value) : 1,
        defaultQualityYoutube: normQ(qy),
        defaultQualityTwitch: normQ(qt),
        defaultQualityKick: normQ(qk)
      };
      return partial;
    });
  }

  // Apply YT speed & starting quality after load (per-slot / channel override falls back to platform default)
  function applyYouTubeSpeed(slotIndex) {
    const rate = slotSpeed(slotIndex);
    if (rate === 1) return;
    const iframe = screens[slotIndex] && screens[slotIndex].querySelector('iframe');
    if (!iframe) return;
    try {
      iframe.contentWindow.postMessage(JSON.stringify({
        event: 'command', func: 'setPlaybackRate', args: [rate]
      }), '*');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:146', e); }
  }
  function applyYouTubeQuality(slotIndex) {
    const s = slots[slotIndex];
    if (!s || !s.parsed || !(s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) return;
    if (!s.quality || s.quality === 'auto' || s.quality === 'ladder') return;
    const vq = typeof ytQualityParam === 'function' ? ytQualityParam(s.quality) : null;
    if (!vq) return;
    const iframe = screens[slotIndex] && screens[slotIndex].querySelector('iframe');
    if (!iframe || !iframe.contentWindow) return;
    try {
      iframe.contentWindow.postMessage(JSON.stringify({
        event: 'command', func: 'setPlaybackQuality', args: [vq]
      }), '*');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:160', e); }
  }
  deckHook('loadUrl', '11-spotify-settings-queue-glue-__loadUrlSpeed', function(next, args) { const __loadUrlSpeed = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
    __loadUrlSpeed(raw, targetSlot, arguments[2]);
    const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
    setTimeout(() => { applyYouTubeSpeed(slot); applyYouTubeQuality(slot); }, 1200);
  }).apply(this, args); }, { order: deckWrapperOrder() });

  // Universal queue (not YT-only)
  addToQueue = function(url) {
    const parsed = parseUrl(url);
    if (!parsed && !(url || '').startsWith('file://') && !(url || '').startsWith('blob:')) {
      // allow raw if looks like media path from slots
      if (!url) {
        errorLine.textContent = 'Nothing to add to queue.';
        return;
      }
    }
    try {
      if (deckInQueue(url) >= 0) { errorLine.textContent = 'Already in the queue.'; return; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:167', e); }
    const label = (parsed && parsed.label) || url;
    const kind = (parsed && parsed.kind) || 'url';
    ytQueue.push({ url, label, kind, id: parsed && parsed.id });
    saveQueue();
    renderQueue();
      };

  // Queue add works for local files from active slot
  if (queueAddBtn) {
    // already bound - override by adding another listener that handles local
    queueAddBtn.addEventListener('click', () => {
      const s = slots[activeSlot];
      if (s && (s.kind === 'local-video' || s.kind === 'local-audio')) {
        // re-queue by name only - blob may be gone; user should re-open file
        errorLine.textContent = 'Local files: re-open via File when playing from queue after restart. Added label for this session.';
        ytQueue.push({
          url: s.parsed && s.parsed.blobUrl ? s.parsed.blobUrl : s.url,
          label: s.label,
          kind: s.kind,
          blobUrl: s.parsed && s.parsed.blobUrl
        });
        saveQueue();
        renderQueue();
      }
    });
  }

  // playQueueIndex handles local blob
  const __playQueueIndex = playQueueIndex;
  playQueueIndex = function(idx) {
    if (!ytQueue[idx]) return;
    ytQueueIndex = idx;
    const item = ytQueue[idx];
    if (item.blobUrl || (item.kind && item.kind.startsWith('local'))) {
      const slot = activeSlot;
      const url = item.blobUrl || item.url;
      const isVideo = item.kind === 'local-video' || /\.mp4|webm|mkv/i.test(item.label || '');
      const playback = deckSlotPlaybackFlags(slot);
      saveResumeForSlot(slot, true);
      try { destroySlotMedia(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:207', e); }
      slots[slot] = {
        url: item.url,
        label: item.label,
        kind: item.kind || (isVideo ? 'local-video' : 'local-audio'),
        parsed: { kind: item.kind, blobUrl: url, name: item.label },
        ...playback, muted: !!playback.muted
      };
      screens[slot].innerHTML = '';
      if (isVideo) {
        const v = document.createElement('video');
        v.src = url; v.controls = true; v.autoplay = !playback.userPaused; v.muted = !!playback.muted;
        v.playbackRate = appSettings.speedLocal || 1;
        v.style.cssText = 'width:100%;height:100%;background:#000';
        screens[slot].appendChild(v);
        attachResumeRestore(v, item.url, item.label);
        try { if (typeof wdAttach === 'function') wdAttach(slot, v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:223', e); }
        try { deckAttachSlotAudio(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:224', e); }
      } else {
        const wrap = document.createElement('div');
        wrap.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:var(--bg-inset);color:var(--text-dim)';
        const titleEl = document.createElement('div');
        titleEl.style.fontSize = 'calc(13px * var(--font-scale, 1) * var(--ui-scale, 1))';
        titleEl.textContent = String(item.label || '');
        wrap.appendChild(titleEl);
        const a = document.createElement('audio');
        a.src = url; a.controls = true; a.autoplay = !playback.userPaused; a.muted = !!playback.muted;
        a.playbackRate = appSettings.speedLocal || 1;
        a.style.width = '80%';
        wrap.appendChild(a);
        attachResumeRestore(a, item.url, item.label);
        try { if (typeof wdAttach === 'function') wdAttach(slot, a); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:235', e); }
        // when audio ends, next in manual Media queue
        a.addEventListener('ended', () => {
          if (window.DeckPlayQueue && window.DeckPlayQueue.autoplayOn() && window.DeckPlayQueue.hasNext()) {
            window.DeckPlayQueue.playNext(slot);
          }
        });
        screens[slot].appendChild(wrap);
        try { deckAttachSlotAudio(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:243', e); }
      }
      updateStatus(); updateSlotPicker(); updateSlotChrome();
      stopBtn.disabled = false;
      renderQueue();
      return;
    }
    __playQueueIndex(idx);
  };

  // Spotify: mark screen class + ensure visible
  const __buildIframeSp = buildIframe;
  buildIframe = function(parsed, muted) {
    const el = __buildIframeSp(parsed, muted);
    if (parsed && parsed.kind === 'spotify' && el && el.tagName === 'IFRAME') {
      el.style.minHeight = '152px';
      el.style.width = '100%';
      el.style.height = '100%';
      el.setAttribute('allow', 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture');
    }
    return el;
  };
  const __renderSlotSp = renderSlot;
  renderSlot = function(i) {
    __renderSlotSp(i);
    const s = slots[i];
    if (screens[i]) {
      screens[i].classList.toggle('spotify-slot', !!(s && s.kind === 'spotify'));
    }
  };

  // Local file ended → next in manual Media queue
  // (audio handled above; video:)
  document.addEventListener('ended', (e) => {
    if (e.target && (e.target.tagName === 'VIDEO' || e.target.tagName === 'AUDIO')) {
      if (window.DeckPlayQueue && window.DeckPlayQueue.autoplayOn() && window.DeckPlayQueue.hasNext()) {
        window.DeckPlayQueue.playNext();
      }
    }
  }, true);


  // Twitch device-code connect + poll
  const btnTwitchConnect = document.getElementById('btnTwitchConnect');
  if (btnTwitchConnect) {
    // replace prior handler by cloning
    const fresh = btnTwitchConnect.cloneNode(true);
    btnTwitchConnect.parentNode.replaceChild(fresh, btnTwitchConnect);
    fresh.addEventListener('click', async () => {
      errorLine.textContent = 'Starting Twitch device login…';
      const res = await window.deck.startTwitchOAuth();
      if (!res || !res.ok) {
        errorLine.textContent = (res && res.error) || 'Twitch connect failed';
        return;
      }
      if (res.user_code) {
        errorLine.textContent = 'Twitch code: ' + res.user_code + ' — approve at twitch.tv/activate, waiting…';
        const statusEl = document.getElementById('twitchOAuthStatus');
        if (statusEl) statusEl.textContent = 'Code: ' + res.user_code;
        // poll every 5s — one loop at a time (a second Connect replaces it)
        let tries = 0;
        try { if (window.__deckTwitchPoll) clearInterval(window.__deckTwitchPoll); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:304', e); }
        const timer = setInterval(async () => {
          tries++;
          const poll = await window.deck.pollTwitchOAuth();
          if (poll && poll.connected) {
            clearInterval(timer);
            errorLine.textContent = 'Twitch connected. You can Import follows now.';
            if (statusEl) statusEl.textContent = 'Connected';
            try { refreshOAuthStatus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:312', e); }
            return;
          }
          if (poll && poll.error && !poll.pending) {
            clearInterval(timer);
            errorLine.textContent = poll.error;
            return;
          }
          if (tries > 180) {
            clearInterval(timer);
            errorLine.textContent = 'Timed out waiting for Twitch approval. Try Connect again.';
          }
        }, 5000);
        window.__deckTwitchPoll = timer;
      } else {
        errorLine.textContent = res.message || 'Browser opened for Twitch.';
      }
    });
  }

  // Local files in recent
  // wrap loadUrl path for local - when file opened, push to recent
  if (fileInput) {
    fileInput.addEventListener('change', () => {
      // after existing handler fires, ensure recent updated
      setTimeout(() => {
        const s = slots[activeSlot];
        if (s && (s.kind === 'local-video' || s.kind === 'local-audio')) {
          const item = { url: s.url, label: s.label, kind: s.kind };
          // manual recent push
          try {
            recent = recent.filter(r => r.url !== item.url && r.label !== item.label);
            recent.unshift(item);
            saveRecent();
            renderChips();
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:347', e); }
        }
      }, 100);
    });
  }
  // Also ensure renderChips shows local kinds
  const __renderChips = renderChips;
  renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return;
    __renderChips();
    // restyle local chips if needed - already shows label
  };

  // Spotify audio-only setting
  const audioOnlyCb = document.getElementById('setSpotifyAudioOnly');
  function applySpotifyAudioOnly() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      const sc = screens[i];
      if (!sc) continue;
      const on = !!appSettings.spotifyAudioOnly && !!(slots[i] && slots[i].kind === 'spotify');
      sc.classList.toggle('spotify-audio-only', on);
    }
  }
  settingsBtn.addEventListener('click', () => {
    setTimeout(() => {
      if (audioOnlyCb) audioOnlyCb.checked = !!appSettings.spotifyAudioOnly;
    }, 80);
  });
  const saveBtnSp = document.getElementById('settingsSave');
  if (saveBtnSp) {
    deckSettingsReadNative(() => audioOnlyCb ? { spotifyAudioOnly: audioOnlyCb.checked } : {});
    deckSettingsOnCommit(saveBtnSp, () => {
      if (audioOnlyCb) {
        applySpotifyAudioOnly();
      }
    });
  }
  const __renderSlotAo = renderSlot;
  renderSlot = function(i) {
    try {
      if (typeof pendingSpotifyFull !== 'undefined' && pendingSpotifyFull[i]) {
        if (slots[i]) slots[i].spotifyFull = true;
        delete pendingSpotifyFull[i];
      }
      const s0 = slots[i];
      if (s0 && s0.parsed && s0.parsed.kind === 'spotify') {
        if (s0.spotifyFull) s0.parsed.spotifyFull = true;
        else delete s0.parsed.spotifyFull;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:394', e); }
    __renderSlotAo(i);
    applySpotifyAudioOnly();
    try { updateSpotifySlotButtons(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:397', e); }
    try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:398', e); }
    try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:399', e); }
    try {
      const s1 = slots[i];
      if (s1 && s1.parsed && s1.parsed.kind === 'spotify' && typeof errorLine !== 'undefined' && errorLine) {
        errorLine.textContent = 'Spotify loaded — if Play does nothing, use More ▸ Log in to Spotify first (Premium signs in once, then full songs play). ▣ toggles the full player.';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:405', e); }
  };

  // Spotify per-slot controls: full-client toggle (Premium) — injected once per frame
  function updateSpotifySlotButtons(i) {
    const frame = frames[i];
    if (!frame) return;
    const bar = frame.querySelector('.slot-controls');
    if (!bar) return;
    let btn = bar.querySelector('.spotify-full-btn');
    const s = slots[i];
    const isSp = !!(s && s.parsed && s.parsed.kind === 'spotify');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spotify-full-btn';
      btn.textContent = '▣';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const sl = slots[i];
        if (!sl || !sl.parsed || sl.parsed.kind !== 'spotify') return;
        sl.spotifyFull = !sl.spotifyFull;
        sl.parsed.spotifyFull = sl.spotifyFull;
        renderSlot(i);
      });
      const closeBtn = bar.querySelector('.close-slot');
      if (closeBtn) bar.insertBefore(btn, closeBtn);
      else bar.appendChild(btn);
    }
    btn.style.display = isSp ? '' : 'none'; // no empty gap on non-Spotify slots
    btn.classList.toggle('active', !!(s && s.spotifyFull));
    const title = (s && s.spotifyFull)
      ? 'Full Spotify player active — click for compact embed'
      : 'Compact Spotify embed — click for full player (Premium + login recommended)';
    if(btn.title!==title)btn.title=title;
  }


  // —— Platform icons ——
  // YouTube / Twitch / Kick: inline brand marks (crisp at any size, no
  // network). deckPlatSvg(platform) → inline <svg>; deckPlatOf(url) → the
  // platform of a link ('youtube' | 'twitch' | 'kick' | '').
  const DECK_PLAT_SVG = {
    youtube: '<rect x="1" y="4.5" width="22" height="15" rx="4.5" fill="#FF0033"/><path d="M9.8 8.6v6.8l5.9-3.4z" fill="#fff"/>',
    twitch: '<path fill="#9146FF" d="M4.4 1.5L2 5.8v14.6h5v2.6h2.8l2.6-2.6h3.9L22 14.7V1.5z"/><path fill="#fff" d="M6.2 3.4h13.9v10.4l-3.2 3.2h-4.4l-2.6 2.6V17H6.2z"/><path fill="#9146FF" d="M11 7h1.9v5.4H11zM15.7 7h1.9v5.4h-1.9z"/>',
    kick: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#53FC18"/><path fill="#0b0e0f" d="M6.5 5.5h4.2v3.8h1.4V7.4h1.9V5.5h4.3v4.6h-1.9V12h-1.9v0.1h1.9v1.9h1.9v4.5h-4.3v-1.9h-1.9v-1.9h-1.4v3.8H6.5z"/>',
    dgg: '<path fill="#59AEEA" d="M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4v-4H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><circle cx="9" cy="10.5" r="1.4" fill="#0b0e12"/><circle cx="14.5" cy="10.5" r="1.4" fill="#0b0e12"/>',
    linkers: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#8b5cf6"/><path d="M9.6 14.4a3.2 3.2 0 0 1 0-4.5l1.6-1.6a3.2 3.2 0 0 1 4.5 4.5l-.8.8M14.4 9.6a3.2 3.2 0 0 1 0 4.5l-1.6 1.6a3.2 3.2 0 0 1-4.5-4.5l.8-.8" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>',
    spotify: '<circle cx="12" cy="12" r="10" fill="#1DB954"/><path d="M7.5 10.4c2.8-.8 5.9-.4 8.2 1.1M7.8 12.9c2.3-.7 4.9-.3 6.7.9M8.1 15.2c1.8-.5 3.9-.2 5.3.7" stroke="#191414" stroke-width="1.4" fill="none" stroke-linecap="round"/>',
    x: '<path fill="#e7e9ea" d="M4 3.5h4.1l5 6.4 5.5-6.4h2.9l-7 8.2 7.3 8.8h-4.1l-5.4-6.9-5.9 6.9H3.5l7.5-8.7z"/>',
    rumble: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#85c742"/><path d="M9 7.5l8 4.5-8 4.5z" fill="#0b0e0f"/>',
    tiktok: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#111"/><path d="M14.5 6.2c.8 1.2 1.9 2 3.3 2.1v2.4c-1.2 0-2.3-.4-3.3-1v5.1a4.3 4.3 0 1 1-3.8-4.3v2.5a1.8 1.8 0 1 0 1.4 1.8V6.2h2.4z" fill="#fff"/>',
    trovo: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#19d66b"/><path d="M6.5 7.5h11v2.6h-4.1v6.4h-2.8v-6.4H6.5z" fill="#0b0e0f"/>',
    facebook: '<circle cx="12" cy="12" r="10" fill="#1877F2"/><path d="M13.3 19v-6.2h2.1l.3-2.4h-2.4V8.8c0-.7.2-1.2 1.2-1.2h1.3V5.5c-.6-.1-1.3-.1-2-.1-2 0-3.3 1.2-3.3 3.4v1.6H8.4v2.4h2.1V19h2.8z" fill="#fff"/>',
    vimeo: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#1ab7ea"/><path d="M6.2 9.4l1.2-.8c1.1-.8 1.9-.3 2.2 1.1l.9 4c.4 1.4.9 1.6 1.7.7.8-.9 1.9-2.5 2-3.4.1-.9-.5-1.2-1.4-.9.5-1.7 1.6-2.8 3.2-2.7 1.4.1 2 1 1.7 2.8-.4 2.3-3.1 6.1-5.2 7.4-1.5.9-2.7.5-3.4-1.3l-1.5-5.3c-.3-1-.7-1.4-1.4-1.6z" fill="#fff"/>',
    dailymotion: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#0a6cff"/><path d="M13.5 6.5v4.1a3.4 3.4 0 1 0 0 5.8v1.1h2.7v-11h-2.7zm-2 8.7a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8z" fill="#fff"/>',
    soundcloud: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#ff5500"/><path d="M10.5 16.5h7.2a2.5 2.5 0 0 0 .3-5 3.6 3.6 0 0 0-6.8-1.4 2.2 2.2 0 0 0-.7 4.3v2.1zm-4.7 0h1.4v-4.2H5.8v4.2zm2.3 0h1.4v-5.6H8.1v5.6z" fill="#fff"/>',
    bandcamp: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#1da0c3"/><path d="M5.5 16.2L9.4 7.8h9.1l-3.9 8.4z" fill="#fff"/>',
    instagram: '<rect x="1.5" y="1.5" width="21" height="21" rx="5.5" fill="#e1306c"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="#fff" stroke-width="2"/><circle cx="16.8" cy="7.2" r="1.2" fill="#fff"/>',
    bilibili: '<rect x="1.5" y="5" width="21" height="15" rx="3.8" fill="#00a1d6"/><path d="M7.5 2.5l2.5 2.5M16.5 2.5L14 5" stroke="#00a1d6" stroke-width="1.8" stroke-linecap="round"/><rect x="7.5" y="10.2" width="2.2" height="3.2" rx="1" fill="#fff"/><rect x="14.3" y="10.2" width="2.2" height="3.2" rx="1" fill="#fff"/>',
    niconico: '<rect x="1.5" y="5" width="21" height="14.5" rx="3" fill="#252525" stroke="#888" stroke-width="1.2"/><path d="M8 2.5l3 2.5M16 2.5L13 5" stroke="#aaa" stroke-width="1.6" stroke-linecap="round"/><path d="M8.5 10.5h7M8.5 14h4.5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
    odysee: '<circle cx="12" cy="12" r="10" fill="#8b3dff"/><circle cx="12" cy="12" r="4.5" fill="none" stroke="#fff" stroke-width="2.2"/>',
    peertube: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#e07b1a"/><path d="M7.5 6.5v11l4.8-5.5-4.8-5.5zm5 0v5.5l4.8-2.75L12.5 6.5z" fill="#fff"/>',
    afreeca: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#0a5cc2"/><circle cx="12" cy="12" r="5" fill="none" stroke="#fff" stroke-width="2.2"/>',
    // Local files: a film strip for video, a music note for audio.
    'local-video': '<rect x="1.5" y="3.5" width="21" height="17" rx="3.5" fill="#F5B04C"/><path fill="#1b1f27" d="M3.6 6h1.8v1.8H3.6zM3.6 11.1h1.8v1.8H3.6zM3.6 16.2h1.8V18H3.6zM18.6 6h1.8v1.8h-1.8zM18.6 11.1h1.8v1.8h-1.8zM18.6 16.2h1.8V18h-1.8zM10 8.6v6.8l5.6-3.4z"/>',
    'local-audio': '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#F5B04C"/><path fill="#1b1f27" d="M10 6.6l7.5-1.8v9.9a2.4 2.4 0 1 1-1.7-2.3V8.2l-4.1 1v6.9a2.4 2.4 0 1 1-1.7-2.3z"/>'
  };
  let deckPlatMaskSerial=0;
  // Generated mask IDs and runtime thumbnail load/error state classes/hidden
  // flags do not represent a visual/content change when comparing renders.
  function deckVisualMarkupKey(markup) {
    return String(markup)
      .replace(/(id="|url\(#)deck-plat-mask-\d+(["\)])/g, '$1deck-plat-mask$2')
      .replace(/\bthumb-(?:ready|broken)\b/g, '')
      .replace(/class="([^"]*)"/g, (_, cls) => 'class="' + cls.trim().replace(/\s+/g, ' ') + '"')
      .replace(/(<img\b[^>]*?)\s+hidden(?:=""|="hidden")?/gi, '$1');
  }
  function deckPlatSvg(platform, cls) {
    const k = platform === 'youtube-channel' ? 'youtube' : platform;
    if (!DECK_PLAT_SVG[k]) return '';
    return '<svg class="dk-plat dk-plat-' + k + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + DeckActionIcons.monochrome(DECK_PLAT_SVG[k],'deck-plat-mask-'+(++deckPlatMaskSerial)) + '</svg>';
  }
  function deckPlatOf(url) {
    const k = String((function() { try { return (parseUrl(String(url || '')) || {}).kind || ''; } catch (e) { return ''; } })());
    if (k.indexOf('youtube') === 0) return 'youtube';
    if (k.indexOf('twitch') === 0) return 'twitch';
    if (k.indexOf('kick') === 0) return 'kick';
    if (k === 'x') return 'x';
    if (k.indexOf('destiny') === 0) return 'dgg';
    if (k === 'linkers') return 'linkers';
    if (/^yt:/.test(String(url || ''))) return 'youtube';
    return '';
  }
  const deckPlatUri = (k) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' + DECK_PLAT_SVG[k] + '</svg>');
  const PLATFORM_ICON = {
    twitch: deckPlatUri('twitch'),
    youtube: deckPlatUri('youtube'),
    'youtube-channel': deckPlatUri('youtube'),
    kick: deckPlatUri('kick'),
    dgg: deckPlatUri('dgg'),
    linkers: deckPlatUri('linkers'),
    x: deckPlatUri('x'),
    spotify: deckPlatUri('spotify'),
    rumble: deckPlatUri('rumble'),
    trovo: deckPlatUri('trovo'),
    facebook: deckPlatUri('facebook'),
    tiktok: deckPlatUri('tiktok'),
    vimeo: deckPlatUri('vimeo'),
    dailymotion: deckPlatUri('dailymotion'),
    soundcloud: deckPlatUri('soundcloud'),
    bandcamp: deckPlatUri('bandcamp'),
    instagram: deckPlatUri('instagram'),
    bilibili: deckPlatUri('bilibili'),
    niconico: deckPlatUri('niconico'),
    odysee: deckPlatUri('odysee'),
    peertube: deckPlatUri('peertube'),
    afreeca: deckPlatUri('afreeca'),
    // Inline file glyph: the favicon service 404s for localhost and needs
    // network, so local files get an offline-safe data-URI icon instead.
    local: deckPlatUri('local-video'),
    // Globe for everything else (direct file links, unparsed pages): always
    // available, never the wrong brand.
    other: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.4" fill="none" stroke="#8b93a1" stroke-width="1.5"/><path d="M1.6 8h12.8M8 1.6c1.9 1.9 2.9 4.1 2.9 6.4s-1 4.5-2.9 6.4c-1.9-1.9-2.9-4.1-2.9-6.4S6.1 3.5 8 1.6z" fill="none" stroke="#8b93a1" stroke-width="1.1"/></svg>')
  };
  PLATFORM_ICON.local = PLATFORM_ICON['local-video'] = deckPlatUri('local-video');
  PLATFORM_ICON['local-audio'] = deckPlatUri('local-audio');
  const PLATFORM_ORDER = ['twitch', 'youtube', 'youtube-channel', 'kick', 'x', 'spotify', 'rumble', 'tiktok', 'dgg', 'trovo', 'facebook', 'bilibili', 'niconico', 'vimeo', 'dailymotion', 'soundcloud', 'bandcamp', 'instagram', 'odysee', 'peertube', 'afreeca', 'local-video', 'local-audio', 'other'];
  const PLATFORM_TITLE = {
    twitch: 'TWITCH', youtube: 'YOUTUBE', 'youtube-channel': 'YOUTUBE',
    kick: 'KICK', x: 'X', spotify: 'SPOTIFY', rumble: 'RUMBLE', tiktok: 'TIKTOK', dgg: 'DGG', trovo: 'TROVO',
    facebook: 'FACEBOOK', bilibili: 'BILIBILI', niconico: 'NICONICO', vimeo: 'VIMEO', dailymotion: 'DAILYMOTION',
    soundcloud: 'SOUNDCLOUD', bandcamp: 'BANDCAMP', instagram: 'INSTAGRAM', odysee: 'ODYSEE', peertube: 'PEERTUBE', afreeca: 'SOOP',
    'local-video': 'LOCAL', 'local-audio': 'LOCAL', other: 'OTHER'
  };
  // Canonical site key for any URL: folds every parse kind onto its platform
  // group, so unknown / new kinds land in 'other' instead of inheriting
  // whatever icon happened to be the default (which used to be YouTube).
  function deckSiteKey(url, kind) {
    try {
      let k = '';
      try { const p = parseUrl(String(url || '')); if (p && p.kind) k = p.kind; } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:506', e); }
      if (!k) k = String(kind || '');
      if (!k) return 'other';
      if (k === 'youtube-channel') return 'youtube';
      if (k === 'rumble-channel') return 'rumble';
      if (k === 'twitch-clip' || k === 'twitch-vod') return 'twitch';
      if (k === 'kick-vod') return 'kick';
      if (k === 'tiktok-video') return 'tiktok';
      if (k === 'instagram-live') return 'instagram';
      if (k === 'bilibili-live') return 'bilibili';
      if (k === 'niconico-live') return 'niconico';
      if (k === 'destiny') return 'dgg';
      if (k === 'local-audio') return 'local-audio';
      if (k.indexOf('local') === 0 || k === 'local-direct') return /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|wma|aiff?|alac)(?:$|[?#])/i.test(String(url || '')) ? 'local-audio' : 'local-video';
      if (k === 'direct' || k === 'webvideo') return 'other';
      if (['twitch', 'youtube', 'kick', 'x', 'spotify', 'rumble', 'tiktok', 'dgg', 'trovo', 'facebook', 'bilibili', 'niconico', 'vimeo', 'dailymotion', 'soundcloud', 'bandcamp', 'instagram', 'odysee', 'peertube', 'afreeca'].indexOf(k) >= 0) return k;
      return 'other';
    } catch (e) { return 'other'; }
  }
  // Live or favorited? Platform marks only show for live/favorited channels.
  function deckSiteLiveFav(url) {
    try {
      if (!url) return false;
      if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') return true;
      if (typeof deckFindFavorite === 'function' && deckFindFavorite(url)) return true;
      try {
        const favs = (typeof favorites !== 'undefined' ? favorites : []);
        let cu = url;
        try { cu = (typeof deckCanonUrl === 'function') ? deckCanonUrl(url) : url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:531', e); }
        if (favs.some(f => { try { return ((typeof deckCanonUrl === 'function') ? deckCanonUrl(f.url) : f.url) === cu; } catch (e) { return f.url === url; } })) return true;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:533', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:534', e); }
    return false;
  }
  // Favicon/image URL for a site key (image contexts that need a src).
  function deckSiteIconSrc(url, kind) {
    try {
      const k = deckSiteKey(url, kind);
      if (typeof PLATFORM_ICON !== 'undefined' && PLATFORM_ICON[k]) return PLATFORM_ICON[k];
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:542', e); }
    try { if (typeof PLATFORM_ICON !== 'undefined' && PLATFORM_ICON.other) return PLATFORM_ICON.other; } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:543', e); }
    return '';
  }
  // The right mark for any URL: inline brand SVG where Deck has one
  // (crisp, offline), else the site favicon, else a globe — never another
  // site's brand. Shown only for live or favorited channels; group headers
  // (called with no URL) always show. Use this everywhere a row shows
  // "which site is this from".
  const DECK_SITE_BRANDS = /^(youtube|twitch|kick|x|spotify|dgg|rumble|tiktok|trovo|facebook|vimeo|dailymotion|soundcloud|bandcamp|instagram|bilibili|niconico|odysee|peertube|afreeca|local-video|local-audio)$/;
  function deckSiteIcon(url, kind, cls) {
    const c = (cls || 'dk-plat-inline') + ' dk-site-mark';
    // Local files are never live or favorited channels; always mark them.
    try { const lk = url ? deckSiteKey(url, kind) : ''; if (lk === 'local-video' || lk === 'local-audio') return deckPlatSvg(lk, c); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:554', e); }
    try {
      let plat = '';
      try { plat = (typeof deckPlatOf === 'function') ? deckPlatOf(url) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:558', e); }
      // Group headers call this with no URL and the platform as the kind.
      // Without this fallback they all fell back to the globe.
      if (!plat) {
        try {
          const sk = deckSiteKey(url, kind);
          if (DECK_SITE_BRANDS.test(sk)) plat = sk;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:559', e); }
      }
      // The Twitch / YouTube / Kick marks stay on every row that has a link.
      // Other sites still need live/favourite context, so the rows do not fill
      // with globes for arbitrary pages.
      try {
        if (url && !DECK_SITE_BRANDS.test(plat) && typeof deckSiteLiveFav === 'function' && !deckSiteLiveFav(url)) return '';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:555', e); }
      let svg = '';
      try { svg = (typeof deckPlatSvg === 'function' && plat) ? deckPlatSvg(plat, c) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:560', e); }
      if (svg) return svg;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:562', e); }
    try { return DeckActionIcons.svg('globe',c); } catch (_e) { deckDebugCatch('11-spotify-settings-queue-glue', _e); }
    try { if (typeof deckIcon === 'function') return deckIcon('globe', c); } catch (e) { if (typeof deckWarn === 'function') deckWarn('11-spotify-settings-queue-glue:567', e); }
    return '';
  }

