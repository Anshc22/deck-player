  // ═══ PiP overhaul: multi-PiP, follows active slot, PiP chat ═══
  function deckChatUrlForSlot(i) {
    const s = slots[i];
    if (!s || !s.parsed) return '';
    try { return buildChatSrc(s.parsed) || ''; } catch (e) { return ''; }
  }
  async function deckPipSlot(i, withChat) {
    const s = slots[i];
    if (!s || !s.url) {
      errorLine.textContent = 'Nothing loaded in slot ' + (i + 1) + ' for picture-in-picture.';
      return false;
    }
    if (!window.deck || !window.deck.openPipSlot) {
      errorLine.textContent = 'PiP is unavailable in this build.';
      return false;
    }
    const pipKind = (s.parsed && s.parsed.kind) || '';
    if (pipKind === 'local-video' || pipKind === 'local-audio') {
      // Blob URLs are per-document — a new window can't reach the file.
      errorLine.textContent = 'PiP can\'t carry local files (their blob URL lives only in this window) — use Mini player (Alt+M) or keep the file in a slot.';
      return false;
    }
    const chat = withChat ? deckChatUrlForSlot(i) : '';
    try {
      const r = await window.deck.openPipSlot({
        url: s.url,
        index: String(i),
        label: s.label,
        chat,
        chatpos: deckLS('deck_pip_chatpos') || 'right'
      });
      if (r && r.ok === false) {
        errorLine.textContent = 'PiP failed: ' + (r.error || 'unknown');
        return false;
      }
      errorLine.textContent = 'PiP for slot ' + (i + 1) + (chat ? ' with chat' : '') +
        ' — each slot can have its own PiP window (/pip 2 chat).';
      return true;
    } catch (e) {
      errorLine.textContent = 'PiP failed: ' + String((e && e.message) || e);
      return false;
    }
  }
  async function deckCloseAllPip() {
    try {
      if (window.deck && window.deck.closePipAll) await window.deck.closePipAll();
      DECK25.pipFollow = false;
      DECK25._pipLast = '';
      deckPipFollowChrome();
    } catch (e) {}
    return true;
  }
  function deckPipFollowChrome() {
    const btn = deckEl('pipFollowBtn');
    if (btn) btn.classList.toggle('active', !!DECK25.pipFollow);
  }
  function deckSyncPipFollow() {
    if (!DECK25.pipFollow || DECK25_SECONDARY) return;
    if (!window.deck || !window.deck.openPipSlot) return;
    const i = deckPipFollowAuto() ? deckPipAutoSlot() : activeSlot;
    const s = slots[i];
    if (!s || !s.url) return;
    const wantChat = DECK25.pipFollowChat ? deckChatUrlForSlot(i) : '';
    if (DECK25._pipLast === s.url && DECK25._pipLastChat === wantChat) return;
    DECK25._pipLast = s.url;
    DECK25._pipLastChat = wantChat;
    try {
      window.deck.openPipSlot({
        url: s.url, index: 'follow', label: s.label, chat: wantChat,
        chatpos: deckLS('deck_pip_chatpos') || 'right'
      });
    } catch (e) {}
  }
  function deckSetPipFollow(on, withChat) {
    DECK25.pipFollow = !!on;
    if (typeof withChat === 'boolean') DECK25.pipFollowChat = withChat;
    deckPipFollowChrome();
    if (!DECK25.pipFollow) {
      DECK25._pipLast = '';
      try { if (window.deck && window.deck.closePipSlot) window.deck.closePipSlot('follow'); } catch (e) {}
      errorLine.textContent = 'PiP follow off.';
      return false;
    }
    const s = slots[activeSlot];
    if (!s) {
      DECK25.pipFollow = false;
      deckPipFollowChrome();
      errorLine.textContent = 'PiP follow armed, but the active slot is empty — load something first.';
      return false;
    }
    deckSyncPipFollow();
    errorLine.textContent = (deckPipFollowAuto() ? 'PiP auto-follows the loudest live slot' : 'PiP follows the active slot') + (DECK25.pipFollowChat ? ' (with chat)' : '') +
      ' — Alt+Shift+P toggles chat, Alt+F toggles follow.';
    return true;
  }
  function deckTogglePipFollow() {
    return deckSetPipFollow(!DECK25.pipFollow);
  }
  // Auto-follow: the follow-PiP tracks the loudest live slot (live first,
  // then audible level) instead of the active slot.
  function deckPipFollowAuto() {
    try { return localStorage.getItem('deck_pip_follow_auto') === '1'; } catch (e) { return false; }
  }
  function deckSetPipFollowAuto(on) {
    try { localStorage.setItem('deck_pip_follow_auto', on ? '1' : '0'); } catch (e) {}
    try { deckSyncPipFollow(); } catch (e2) {}
    return deckPipFollowAuto();
  }
  function deckPipAutoSlot() {
    try {
      let best = activeSlot, bestScore = -1;
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        let score = 0;
        try { if (typeof liveStatus !== 'undefined' && liveStatus[s.url] === 'on') score += 100; } catch (e) {}
        try { if (typeof deckSlotLevel === 'function') score += Math.max(0, deckSlotLevel(i)) * 10; } catch (e) {}
        try { if (s.muted) score -= 50; } catch (e) {}
        if (score > bestScore) { bestScore = score; best = i; }
      }
      return (bestScore > 0) ? best : activeSlot;
    } catch (e) { return activeSlot; }
  }
  setInterval(() => {
    try { if (DECK25.pipFollow && deckPipFollowAuto() && !DECK25_SECONDARY) deckSyncPipFollow(); } catch (e) {}
  }, 6000);
  const __deckSetActiveSlotForPip = setActiveSlot;
  setActiveSlot = function (i) {
    const r = __deckSetActiveSlotForPip.apply(this, arguments);
    try { deckSyncPipFollow(); } catch (e) {}
    return r;
  };
  // PiP window page (?pip=1&src=…&chat=…): video + optional chat column.
  function deckRenderPipChat() {
    let params;
    try { params = new URLSearchParams(location.search); } catch (e) { return; }
    if (params.get('pip') !== '1') return;
    const chat = params.get('chat') || '';
    const label = params.get('label') || '';
    const pos = params.get('chatpos') === 'bottom' ? 'bottom' : 'right';
    const src = params.get('src') || '';
    // Kick / Twitch VODs build a native player (.nv-wrap + <video> + custom bar),
    // so move the whole wrapper — pulling the <video> out of it would drop the
    // seek/speed bindings.
    const nvWrap = document.body.querySelector('.nv-wrap');
    const media = nvWrap || document.body.querySelector('iframe, webview, video');
    if (!media) return;
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:#0c0e12;display:flex;overflow:hidden;' +
      (pos === 'bottom' ? 'flex-direction:column' : 'flex-direction:row');
    const stage = document.createElement('div');
    stage.style.cssText = 'flex:1 1 auto;min-width:0;min-height:0;position:relative;background:#000';
    if (nvWrap) {
      nvWrap.style.width = '100%';
      nvWrap.style.height = '100%';
      let hosted = false;
      try {
        // deckResolveAndPlayKick finds the raw URL by looking for the element
        // inside a screen, so host this wrapper in slot 1 of the PiP page.
        const parsed = parseUrl(src);
        if (parsed && screens[0]) {
          slots[0] = {
            url: src, label: parsed.label || label, kind: parsed.kind, parsed,
            muted: false, spotifyFull: false, quality: 'auto', cc: false, autoNext: false
          };
          screens[0].innerHTML = '';
          screens[0].style.cssText = 'width:100%;height:100%;display:block';
          screens[0].appendChild(nvWrap);
          stage.appendChild(screens[0]);
          hosted = true;
        }
      } catch (e) {}
      if (!hosted) stage.appendChild(nvWrap);
    } else {
      media.style.cssText = 'width:100%;height:100%;border:0;display:block';
      stage.appendChild(media);
    }
    if (label) {
      const tag = document.createElement('div');
      tag.textContent = label;
      tag.style.cssText = 'position:absolute;top:6px;left:6px;z-index:3;padding:2px 7px;border-radius:6px;' +
        'background:color-mix(in srgb, var(--bg-raised) 80%, transparent);color:var(--text-dim);font:11px var(--font-ui)';
      stage.appendChild(tag);
    }
    document.body.appendChild(stage);
    if (chat) {
      const box = document.createElement('div');
      box.style.cssText = pos === 'bottom'
        ? 'flex:0 0 45%;min-height:120px;border-top:1px solid #2a3038;background:#0b0d11'
        : 'flex:0 0 34%;min-width:160px;border-left:1px solid #2a3038;background:#0b0d11';
      const ci = document.createElement('iframe');
      ci.src = chat;
      ci.style.cssText = 'width:100%;height:100%;border:0;display:block';
      box.appendChild(ci);
      document.body.appendChild(box);
    }
  }
  // ═══ Mini-player with transport controls ═══
  function deckMiniBar() {
    let bar = deckEl('miniTransport');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'miniTransport';
    bar.className = 'mini-transport';
    const mk = (label, title, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    bar.appendChild(mk('⏮', 'Previous slot (Alt+←)', () => deckStepActive(-1)));
    bar.appendChild(mk('⏯', 'Play / pause every slot (Space)', () => deckTogglePlayback()));
    bar.appendChild(mk('⏭', 'Next slot (Alt+→)', () => deckStepActive(1)));
    bar.appendChild(mk('🔇', 'Mute / unmute all (Shift+M)', () => toggleMuteAll()));
    bar.appendChild(mk('⊞', 'Choose layout (1/2/4/6/9)', (ev) => { try { ev && ev.stopPropagation(); } catch (e) {} layoutToggle.click(); }));
    const lab = document.createElement('span');
    lab.className = 'mt-label';
    lab.id = 'miniLabel';
    bar.appendChild(lab);
    bar.appendChild(mk('⤢', 'Leave mini player (Alt+M)', () => deckToggleMini()));
    document.body.appendChild(bar);
    return bar;
  }
  async function deckSyncMini() {
    if (!window.deck || !window.deck.getMiniState) return false;
    let isMini = false;
    try { isMini = await window.deck.getMiniState(); } catch (e) {}
    DECK25.isMini = !!isMini;
    document.body.classList.toggle('mini-mode', !!isMini);
    if (miniToggle) miniToggle.classList.toggle('active', !!isMini);
    if (isMini) {
      deckMiniBar();
      const lab = deckEl('miniLabel');
      const s = slots[activeSlot];
      if (lab) lab.textContent = s ? (s.label || s.kind || 'slot ' + (activeSlot + 1)) : 'slot ' + (activeSlot + 1) + ' empty';
    }
    return !!isMini;
  }
  async function deckToggleMini() {
    try {
      if (window.deck && window.deck.toggleMiniPlayer) await window.deck.toggleMiniPlayer();
    } catch (e) {}
    await deckSyncMini();
    errorLine.textContent = DECK25.isMini
      ? 'Mini player on — transport bar at the bottom (Alt+M to leave).'
      : 'Mini player off.';
    return !!DECK25.isMini;
  }
  function deckWireMini() {
    if (miniToggle) miniToggle.addEventListener('click', () => setTimeout(deckSyncMini, 120));
    if (window.deck && window.deck.onToggleMiniFromTray) {
      window.deck.onToggleMiniFromTray(() => setTimeout(deckSyncMini, 120));
    }
    deckSyncMini();
    if (!DECK25_SECONDARY) setInterval(deckSyncMini, 3000);
  }
  // The mini bar follows whichever slot is active.
  const __deckSetActiveSlotForMini = setActiveSlot;
  setActiveSlot = function (i) {
    const r = __deckSetActiveSlotForMini.apply(this, arguments);
    try { if (DECK25.isMini) deckSyncMini(); } catch (e) {}
    return r;
  };
  // ——— end: PiP + mini player ———
  // ═══ Window layouts snap: remember size/position per preset ═══
  async function deckGetBounds() {
    try {
      if (window.deck && window.deck.getWindowBounds) return await window.deck.getWindowBounds();
    } catch (e) {}
    return null;
  }
  async function deckApplyBounds(bounds) {
    if (!bounds || DECK25_SECONDARY) return false;
    try {
      if (window.deck && window.deck.setWindowBounds) await window.deck.setWindowBounds(bounds);
      return true;
    } catch (e) { return false; }
  }
  function deckSlotSnapshot(s) {
    if (!s) return null;
    return {
      url: s.url, label: s.label, kind: s.kind, muted: !!s.muted, volume: s.volume || 100,
      spotifyFull: !!s.spotifyFull, quality: s.quality || 'auto', speed: s.speed,
      cc: !!s.cc, autoNext: s.autoNext !== false
    };
  }
  // Non-interactive preset save (used by /preset save NAME and the control deck).
  async function deckSavePresetNamed(name) {
    const snapshot = {
      name: String(name || '').trim() || ('layout ' + (presets.length + 1)),
      layoutCount,
      slots: slots.map(deckSlotSnapshot),
      bounds: DECK25.rememberBounds ? await deckGetBounds() : null,
      savedAt: Date.now()
    };
    presets = presets.filter(p => p.name !== snapshot.name).concat([snapshot]).slice(-12);
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (e) {}
    renderPresets();
    return snapshot;
  }
  async function deckAttachBoundsToLatestPreset() {
    if (!DECK25.rememberBounds || !presets.length) return false;
    const last = presets[presets.length - 1];
    if (!last) return false;
    last.bounds = await deckGetBounds();
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (e) {}
    return !!last.bounds;
  }
  async function deckSnapWindow(mode) {
    if (!window.deck || !window.deck.snapWindow) {
      errorLine.textContent = 'Window snapping needs the desktop build.';
      return false;
    }
    try {
      const r = await window.deck.snapWindow(mode);
      if (!r || r.ok === false) {
        errorLine.textContent = 'Snap failed: ' + ((r && r.error) || 'unknown');
        return false;
      }
      errorLine.textContent = 'Window snapped (' + mode + ') — save it to a preset with Presets ▸ Save current.';
      return true;
    } catch (e) {
      errorLine.textContent = 'Snap failed: ' + String((e && e.message) || e);
      return false;
    }
  }
  async function deckRememberWindowNow() {
    DECK25.rememberBounds = true;
    deckLS('deck_remember_bounds', '1');
    const b = await deckGetBounds();
    if (b) {
      try { deckLS('deck_window_bounds', JSON.stringify(b)); } catch (e) {}
      errorLine.textContent = 'Window position remembered (' + b.width + '×' + b.height + ' at ' + b.x + ',' + b.y + ').';
    }
    return b;
  }
  // Presets keep the window geometry; loading one restores it too.
  const __deckSavePreset = savePreset;
  savePreset = async function () {
    const before = presets.slice();
    const r = await __deckSavePreset.apply(this, arguments);
    try {
      const last = presets[presets.length - 1];
      if (last && !before.some(p => p === last)) await deckAttachBoundsToLatestPreset();
    } catch (e) {}
    return r;
  };
  const __deckLoadPreset = loadPreset;
  loadPreset = function (pr) {
    const r = __deckLoadPreset.apply(this, arguments);
    try {
      if (DECK25.rememberBounds && pr && pr.bounds) {
        deckApplyBounds(pr.bounds).then(ok => {
          if (ok) errorLine.textContent = 'Preset "' + pr.name + '" loaded — window position restored too.';
        });
      }
    } catch (e) {}
    return r;
  };
  function deckFillWindowSettings() {
    if (deckEl('setRememberBounds')) deckEl('setRememberBounds').checked = !!DECK25.rememberBounds;
  }
  function deckSaveWindowSettings() {
    DECK25.rememberBounds = !!(deckEl('setRememberBounds') && deckEl('setRememberBounds').checked);
    deckLS('deck_remember_bounds', DECK25.rememberBounds ? '1' : '0');
  }
  function deckWireWindowSettings() {
    const bind = (id, fn) => { if (deckEl(id)) deckEl(id).addEventListener('click', fn); };
    bind('setSnapLeft', () => deckSnapWindow('left'));
    bind('setSnapRight', () => deckSnapWindow('right'));
    bind('setSnapCenter', () => deckSnapWindow('center'));
    bind('setSnapRemember', async () => {
      const raw = deckLS('deck_window_bounds');
      if (!raw) { errorLine.textContent = 'No saved window position yet — place the window, then press “Remember this position”.'; return; }
      let parsedBounds = null; try { parsedBounds = JSON.parse(raw); } catch(e){} const ok = parsedBounds ? await deckApplyBounds(parsedBounds) : false;
      errorLine.textContent = ok ? 'Window position restored.' : 'Could not restore the window position.';
    });
    bind('setSnapSave', () => deckRememberWindowNow());
    bind('setOpenWall', () => deckOpenSecondWindow('wall'));
    bind('setOpenControl', () => deckOpenSecondWindow('control'));
    window.addEventListener('beforeunload', () => {
      if (!DECK25.rememberBounds || DECK25_SECONDARY) return;
      try {
        if (window.deck && window.deck.getWindowBounds) {
          window.deck.getWindowBounds().then(b => { if (b) deckLS('deck_window_bounds', JSON.stringify(b)); }).catch(() => {});
        }
      } catch (e) {}
    });
  }
  // ——— end: window bounds / presets ———
