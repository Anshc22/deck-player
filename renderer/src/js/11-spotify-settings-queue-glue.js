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
      // Plain Chrome UA: Spotify degrades Electron-branded agents to previews.
      w.setAttribute('useragent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36');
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
        try { if (w.isConnected) w.loadURL(url); } catch (err) {}
      };
      w.addEventListener('new-window', (e) => {
        try { if (e.preventDefault) e.preventDefault(); stayHere(e.url); } catch (err) {}
      });
      w.addEventListener('dom-ready', () => {
        // Honor Deck mute state — webviews have no URL mute flag like iframes.
        // No auto-click: scripted clicks are not user gestures, so playback
        // stays blocked; the user's own click on Play is what starts audio.
        try { if (typeof w.setAudioMuted === 'function') w.setAudioMuted(!!muted); } catch (err) {}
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
    _save.addEventListener('click', () => {
      const partial = {
        twitchClientId: (document.getElementById('setTwitch') || {}).value?.trim?.() || appSettings.twitchClientId,
        youtubeApiKey: (document.getElementById('setYoutube') || {}).value?.trim?.() || '',
        twitchClientSecret: (document.getElementById('setTwitchSecret') || {}).value || '',
        youtubeClientId: (document.getElementById('setYtClientId') || {}).value || '',
        youtubeClientSecret: (document.getElementById('setYtClientSecret') || {}).value || '',
        spotifyClientId: (document.getElementById('setSpotifyId') || {}).value || '',
        spotifyClientSecret: (document.getElementById('setSpotifySecret') || {}).value || ''
      };
      Object.assign(appSettings, partial);
      if (window.deck && window.deck.setSettings) window.deck.setSettings(partial);
    });
  }
  settingsBtn.addEventListener('click', () => {
    setTimeout(() => {
      const map = {
        setTwitchSecret: 'twitchClientSecret',
        setYtClientId: 'youtubeClientId',
        setYtClientSecret: 'youtubeClientSecret',
        setSpotifyId: 'spotifyClientId',
        setSpotifySecret: 'spotifyClientSecret'
      };
      Object.keys(map).forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = appSettings[map[id]] || '';
      });
      if (window.deck && window.deck.getOAuthStatus) {
        window.deck.getOAuthStatus().then(st => {
          const ts = document.getElementById('twitchOAuthStatus');
          const ys = document.getElementById('ytOAuthStatus');
          const ss = document.getElementById('spOAuthStatus');
          if (ts) ts.textContent = st.twitch ? 'Connected' : 'Not connected';
          if (ys) ys.textContent = st.youtube ? 'Connected' : 'Not connected';
          if (ss) ss.textContent = st.spotify ? 'Connected' : 'Not connected';
        });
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
        if (th && u.twitch) th.textContent = u.twitch;
        if (yh && u.youtube) yh.textContent = u.youtube;
        if (sh && u.spotify) sh.textContent = u.spotify;
      }
    } catch (e) {}
    setTimeout(() => {
      const sy = document.getElementById('setSpeedYoutube');
      const sl = document.getElementById('setSpeedLocal');
      if (sy) sy.value = String(appSettings.speedYoutube || 1);
      if (sl) sl.value = String(appSettings.speedLocal || 1);
    }, 80);
  });

  // Save speeds
  const saveSpeedBtn = document.getElementById('settingsSave');
  if (saveSpeedBtn) {
    saveSpeedBtn.addEventListener('click', () => {
      const sy = document.getElementById('setSpeedYoutube');
      const sl = document.getElementById('setSpeedLocal');
      const partial = {
        speedYoutube: sy ? parseFloat(sy.value) : 1,
        speedLocal: sl ? parseFloat(sl.value) : 1
      };
      Object.assign(appSettings, partial);
      if (window.deck && window.deck.setSettings) window.deck.setSettings(partial);
    });
  }

  // Apply YT speed after load (per-slot override falls back to global)
  function applyYouTubeSpeed(slotIndex) {
    const rate = slotSpeed(slotIndex);
    if (rate === 1) return;
    const iframe = screens[slotIndex] && screens[slotIndex].querySelector('iframe');
    if (!iframe) return;
    try {
      iframe.contentWindow.postMessage(JSON.stringify({
        event: 'command', func: 'setPlaybackRate', args: [rate]
      }), '*');
    } catch (e) {}
  }
  const __loadUrlSpeed = loadUrl;
  loadUrl = function(raw, targetSlot) {
    __loadUrlSpeed(raw, targetSlot);
    const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
    setTimeout(() => applyYouTubeSpeed(slot), 1200);
  };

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
    } catch (e) {}
    const label = (parsed && parsed.label) || url;
    const kind = (parsed && parsed.kind) || 'url';
    ytQueue.push({ url, label, kind, id: parsed && parsed.id });
    saveQueue();
    renderQueue();
    document.body.classList.remove('queue-hidden');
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
      slots[slot] = {
        url: item.url,
        label: item.label,
        kind: item.kind || (isVideo ? 'local-video' : 'local-audio'),
        parsed: { kind: item.kind, blobUrl: url, name: item.label },
        muted: false
      };
      try { destroySlotMedia(slot); } catch (e) {}
      screens[slot].innerHTML = '';
      if (isVideo) {
        const v = document.createElement('video');
        v.src = url; v.controls = true; v.autoplay = true;
        v.playbackRate = appSettings.speedLocal || 1;
        v.style.cssText = 'width:100%;height:100%;background:#000';
        screens[slot].appendChild(v);
        attachResumeRestore(v, item.url, item.label);
        try { if (typeof wdAttach === 'function') wdAttach(slot, v); } catch (e) {}
        try { deckAttachSlotAudio(slot); } catch (e) {}
      } else {
        const wrap = document.createElement('div');
        wrap.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#05060a;color:var(--text-dim)';
        wrap.innerHTML = '<div style="font-size:13px">' + String(item.label).replace(/</g,'') + '</div>';
        const a = document.createElement('audio');
        a.src = url; a.controls = true; a.autoplay = true;
        a.playbackRate = appSettings.speedLocal || 1;
        a.style.width = '80%';
        wrap.appendChild(a);
        attachResumeRestore(a, item.url, item.label);
        try { if (typeof wdAttach === 'function') wdAttach(slot, a); } catch (e) {}
        // when audio ends, next queue
        a.addEventListener('ended', () => {
          if (queueAutoplay && queueAutoplay.checked && ytQueueIndex + 1 < ytQueue.length) {
            playQueueIndex(ytQueueIndex + 1);
          }
        });
        screens[slot].appendChild(wrap);
        try { deckAttachSlotAudio(slot); } catch (e) {}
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

  // Local file ended → next queue
  // (audio handled above; video:)
  document.addEventListener('ended', (e) => {
    if (e.target && (e.target.tagName === 'VIDEO' || e.target.tagName === 'AUDIO')) {
      if (queueAutoplay && queueAutoplay.checked && ytQueue.length && ytQueueIndex + 1 < ytQueue.length) {
        playQueueIndex(ytQueueIndex + 1);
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
        try { if (window.__deckTwitchPoll) clearInterval(window.__deckTwitchPoll); } catch (e) {}
        const timer = setInterval(async () => {
          tries++;
          const poll = await window.deck.pollTwitchOAuth();
          if (poll && poll.connected) {
            clearInterval(timer);
            errorLine.textContent = 'Twitch connected. You can Import follows now.';
            if (statusEl) statusEl.textContent = 'Connected';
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
  const __pushRecent = typeof pushRecent === 'function' ? pushRecent : null;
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
          } catch (e) {}
        }
      }, 100);
    });
  }
  // Also ensure renderChips shows local kinds
  const __renderChips = renderChips;
  renderChips = function() {
    __renderChips();
    // restyle local chips if needed - already shows label
  };

  // Spotify audio-only setting
  const audioOnlyCb = document.getElementById('setSpotifyAudioOnly');
  function applySpotifyAudioOnly() {
    document.querySelectorAll('.screen').forEach((sc, i) => {
      const on = !!appSettings.spotifyAudioOnly && slots[i] && slots[i].kind === 'spotify';
      sc.classList.toggle('spotify-audio-only', on);
    });
  }
  settingsBtn.addEventListener('click', () => {
    setTimeout(() => {
      if (audioOnlyCb) audioOnlyCb.checked = !!appSettings.spotifyAudioOnly;
    }, 80);
  });
  const saveBtnSp = document.getElementById('settingsSave');
  if (saveBtnSp) {
    saveBtnSp.addEventListener('click', () => {
      if (audioOnlyCb) {
        appSettings.spotifyAudioOnly = audioOnlyCb.checked;
        if (window.deck && window.deck.setSettings) window.deck.setSettings({ spotifyAudioOnly: audioOnlyCb.checked });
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
    } catch (e) {}
    __renderSlotAo(i);
    applySpotifyAudioOnly();
    try { updateSpotifySlotButtons(i); } catch (e) {}
    try { applySlotSpeed(i); } catch (e) {}
    try { updateSlotChrome(); } catch (e) {}
    try {
      const s1 = slots[i];
      if (s1 && s1.parsed && s1.parsed.kind === 'spotify' && typeof errorLine !== 'undefined' && errorLine) {
        errorLine.textContent = 'Spotify loaded — if Play does nothing, use More ▸ Log in to Spotify first (Premium signs in once, then full songs play). ▣ toggles the full player.';
      }
    } catch (e) {}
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
    btn.title = (s && s.spotifyFull)
      ? 'Full Spotify player active — click for compact embed'
      : 'Compact Spotify embed — click for full player (Premium + login recommended)';
  }


  // —— Platform icons ——
  // YouTube / Twitch / Kick: inline brand marks (crisp at any size, no
  // network). deckPlatSvg(platform) → inline <svg>; deckPlatOf(url) → the
  // platform of a link ('youtube' | 'twitch' | 'kick' | '').
  const DECK_PLAT_SVG = {
    youtube: '<rect x="1" y="4.5" width="22" height="15" rx="4.5" fill="#FF0033"/><path d="M9.8 8.6v6.8l5.9-3.4z" fill="#fff"/>',
    twitch: '<path fill="#9146FF" d="M4.4 1.5L2 5.8v14.6h5v2.6h2.8l2.6-2.6h3.9L22 14.7V1.5z"/><path fill="#fff" d="M6.2 3.4h13.9v10.4l-3.2 3.2h-4.4l-2.6 2.6V17H6.2z"/><path fill="#9146FF" d="M11 7h1.9v5.4H11zM15.7 7h1.9v5.4h-1.9z"/>',
    kick: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#53FC18"/><path fill="#0b0e0f" d="M6.5 5.5h4.2v3.8h1.4V7.4h1.9V5.5h4.3v4.6h-1.9V12h-1.9v0.1h1.9v1.9h1.9v4.5h-4.3v-1.9h-1.9v-1.9h-1.4v3.8H6.5z"/>'
  };
  function deckPlatSvg(platform, cls) {
    const k = platform === 'youtube-channel' ? 'youtube' : platform;
    if (!DECK_PLAT_SVG[k]) return '';
    return '<svg class="dk-plat dk-plat-' + k + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + DECK_PLAT_SVG[k] + '</svg>';
  }
  function deckPlatOf(url) {
    const k = String((function() { try { return (parseUrl(String(url || '')) || {}).kind || ''; } catch (e) { return ''; } })());
    if (k.indexOf('youtube') === 0) return 'youtube';
    if (k.indexOf('twitch') === 0) return 'twitch';
    if (k.indexOf('kick') === 0) return 'kick';
    if (/^yt:/.test(String(url || ''))) return 'youtube';
    return '';
  }
  const deckPlatUri = (k) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' + DECK_PLAT_SVG[k] + '</svg>');
  const PLATFORM_ICON = {
    twitch: deckPlatUri('twitch'),
    youtube: deckPlatUri('youtube'),
    'youtube-channel': deckPlatUri('youtube'),
    kick: deckPlatUri('kick'),
    spotify: 'https://www.google.com/s2/favicons?domain=spotify.com&sz=32',
    rumble: 'https://www.google.com/s2/favicons?domain=rumble.com&sz=32',
    trovo: 'https://www.google.com/s2/favicons?domain=trovo.live&sz=32',
    facebook: 'https://www.google.com/s2/favicons?domain=facebook.com&sz=32',
    // Inline file glyph: the favicon service 404s for localhost and needs
    // network, so local files get an offline-safe data-URI icon instead.
    local: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#2b303c"/><path d="M6.5 4.5v7l5.5-3.5z" fill="#f5b04c"/></svg>')
  };
  PLATFORM_ICON['local-video'] = PLATFORM_ICON.local;
  PLATFORM_ICON['local-audio'] = PLATFORM_ICON.local;
  const PLATFORM_ORDER = ['twitch', 'youtube', 'youtube-channel', 'kick', 'spotify', 'rumble', 'trovo', 'facebook', 'local-video', 'local-audio'];
  const PLATFORM_TITLE = {
    twitch: 'TWITCH', youtube: 'YOUTUBE', 'youtube-channel': 'YOUTUBE',
    kick: 'KICK', spotify: 'SPOTIFY', rumble: 'RUMBLE', trovo: 'TROVO',
    facebook: 'FACEBOOK', 'local-video': 'LOCAL', 'local-audio': 'LOCAL'
  };

