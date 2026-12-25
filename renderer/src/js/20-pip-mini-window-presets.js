  // ═══ PiP overhaul: multi-PiP, follows active slot, PiP chat ═══
  function deckChatUrlForSlot(i) {
    const s = slots[i];
    if (!s || !s.parsed) return '';
    try { return buildChatSrc(s.parsed) || ''; } catch (e) { return ''; }
  }
  // What a PiP window should load for slot i: local files play from the
  // local media server here (/__media/…), which the PiP window can reach too.
  // A file that is still only a blob/file URL in this document is registered
  // with the server on demand, so PiP works for local media instead of
  // opening a window that says the source can't play.
  function deckPipFileUrlPath(u) {
    const s = String(u || '');
    try {
      const x = new URL(s);
      if (x.protocol !== 'file:') return '';
      let p = decodeURIComponent(x.pathname);
      if (x.host) p = '//' + x.host + p;
      return /^\/[A-Za-z]:/.test(p) ? p.slice(1).replace(/\//g, '\\') : p;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:file', e); }
    return /^([A-Za-z]:[\\/]|\\\\)/.test(s) ? s : '';
  }
  async function deckPipTarget(i) {
    const s = slots[i];
    if (!s || !s.url) return { url: '', blocked: 'empty' };
    let v = null;
    try { v = screens[i] && screens[i].querySelector('video.nv-main, audio.nv-main, video, audio'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:14', e); }
    const at = Math.max(0, Math.floor((v && v.currentTime) || 0));
    if (/^https?:/i.test(s.url)) return { url: s.url, at };
    const cs = v && v.currentSrc;
    if (cs && /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(cs)) return { url: cs.split('#')[0] + '#t=' + at, at };
    const file = (v && v._plFile) || deckPipFileUrlPath(s.url);
    if (file && window.deck && window.deck.mediaRegister) {
      try {
        const reg = await window.deck.mediaRegister(file);
        if (reg && reg.ok && reg.url) return { url: reg.url + '#t=' + at, at };
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:29', e); }
    }
    return { url: '', blocked: 'local' };
  }
  function deckPipSrc(i) {
    try { const v = screens[i] && screens[i].querySelector('video.nv-main, audio.nv-main, video, audio'); if (v && v.currentSrc && /^https?:/i.test(v.currentSrc)) return v.currentSrc.split('#')[0] + '#t=' + Math.floor(v.currentTime || 0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:16', e); }
    return slots[i] ? slots[i].url : '';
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
    const target = await deckPipTarget(i);
    if (!target.url) {
      if ((pipKind === 'local-video' || pipKind === 'local-audio') && target.blocked === 'local') {
        errorLine.textContent = 'PiP can\'t carry this local file — use Mini player (I) or keep the file in a slot.';
        return false;
      }
      errorLine.textContent = 'Nothing loaded in slot ' + (i + 1) + ' for picture-in-picture.';
      return false;
    }
    const pipUrl = target.url;
    const chat = withChat ? deckChatUrlForSlot(i) : '';
    try {
      const r = await window.deck.openPipSlot({
        url: pipUrl,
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:63', e); }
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
    deckPipTarget(i).then(target => {
      if (!target.url || !DECK25.pipFollow) return;
      try {
        window.deck.openPipSlot({
          url: target.url, index: 'follow', label: s.label, chat: wantChat,
          chatpos: deckLS('deck_pip_chatpos') || 'right'
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:85', e); }
    }).catch(e => { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:87', e); });
  }
  function deckSetPipFollow(on, withChat) {
    DECK25.pipFollow = !!on;
    if (typeof withChat === 'boolean') DECK25.pipFollowChat = withChat;
    deckPipFollowChrome();
    if (!DECK25.pipFollow) {
      DECK25._pipLast = '';
      try { if (window.deck && window.deck.closePipSlot) window.deck.closePipSlot('follow'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:93', e); }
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
    try { localStorage.setItem('deck_pip_follow_auto', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:118', e); }
    try { deckSyncPipFollow(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:119', e2); }
    return deckPipFollowAuto();
  }
  function deckPipAutoSlot() {
    try {
      let best = activeSlot, bestScore = -1;
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        let score = 0;
        try { if (typeof liveStatus !== 'undefined' && liveStatus[s.url] === 'on') score += 100; } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:129', e); }
        try { if (typeof deckSlotLevel === 'function') score += Math.max(0, deckSlotLevel(i)) * 10; } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:130', e); }
        try { if (s.muted) score -= 50; } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:131', e); }
        if (score > bestScore) { bestScore = score; best = i; }
      }
      return (bestScore > 0) ? best : activeSlot;
    } catch (e) { return activeSlot; }
  }
  setInterval(() => {
    try { if (DECK25.pipFollow && deckPipFollowAuto() && !DECK25_SECONDARY) deckSyncPipFollow(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:138', e); }
  }, 6000);
  deckHookAfter('setActiveSlot', '20-pip-follow', () => {
    try { deckSyncPipFollow(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:143', e); }
  }, { order: 30 });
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
    const media = nvWrap || document.body.querySelector('iframe, webview, video, audio');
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
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:185', e); }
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
    const mk = (label, title, fn, id) => {
      const b = document.createElement('button');
      b.type = 'button';
      if (id) b.id = id;
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    const mkSc = (icon, base, scId, fn, id) => {
      const b = mk(icon, typeof deckShortcutTitle === 'function' ? deckShortcutTitle(base, scId) : base, fn, id);
      b.setAttribute('data-sc-id', scId);
      b.setAttribute('data-sc-base', base);
      return b;
    };
    bar.appendChild(mkSc('⏮', 'Previous slot', 'prev-slot', () => deckStepActive(-1)));
    bar.appendChild(mkSc('⏯', 'Play / pause every slot', 'play-pause', () => { deckTogglePlayback(); setTimeout(deckSyncMini, 80); }, 'miniPlayBtn'));
    bar.appendChild(mkSc('⏭', 'Next slot', 'next-slot', () => deckStepActive(1)));
    bar.appendChild(mkSc('🔇', 'Mute / unmute all', 'mute-all', () => { toggleMuteAll(); setTimeout(deckSyncMini, 80); }, 'miniMuteBtn'));
    bar.appendChild(mk('⊞', 'Choose layout (1/2/4/6/9)', (ev) => { try { ev && ev.stopPropagation(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:230', e); } layoutToggle.click(); }));
    const lab = document.createElement('span');
    lab.className = 'mt-label';
    lab.id = 'miniLabel';
    bar.appendChild(lab);
    bar.appendChild(mkSc('⤢', 'Leave mini player', 'mini', () => deckToggleMini()));
    document.body.appendChild(bar);
    return bar;
  }
  async function deckSyncMini() {
    if (!window.deck || !window.deck.getMiniState) return false;
    let isMini = false;
    try { isMini = await window.deck.getMiniState(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:242', e); }
    DECK25.isMini = !!isMini;
    document.body.classList.toggle('mini-mode', !!isMini);
    if (miniToggle) miniToggle.classList.toggle('active', !!isMini);
    if (isMini) {
      deckMiniBar();
      const lab = deckEl('miniLabel');
      const s = slots[activeSlot];
      if (lab) lab.textContent = s ? (s.label || s.kind || 'slot ' + (activeSlot + 1)) : 'slot ' + (activeSlot + 1) + ' empty';
      const pb = deckEl('miniPlayBtn');
      const mb = deckEl('miniMuteBtn');
      if (pb) {
        const paused = !!(s && s.userPaused);
        pb.setAttribute('data-no-action-icon', '');
        const pKey = paused ? 'play' : 'pause';
        if (pb.dataset.miniIco !== pKey) {
          pb.dataset.miniIco = pKey;
          pb.innerHTML = typeof deckIcon === 'function' ? deckIcon(pKey) : (paused ? '▶' : '⏸');
        }
        pb.setAttribute('aria-pressed', String(!paused));
      }
      if (mb) {
        const muted = typeof allMuted === 'boolean' ? allMuted : false;
        mb.setAttribute('data-no-action-icon', '');
        const mKey = muted ? 'volumeMute' : 'volume';
        if (mb.dataset.miniIco !== mKey) {
          mb.dataset.miniIco = mKey;
          mb.innerHTML = typeof deckIcon === 'function' ? deckIcon(mKey) : (muted ? '🔇' : '🔊');
        }
        mb.setAttribute('aria-pressed', String(muted));
      }
    }
    return !!isMini;
  }
  async function deckToggleMini() {
    try {
      if (window.deck && window.deck.toggleMiniPlayer) await window.deck.toggleMiniPlayer();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:257', e); }
    await deckSyncMini();
    errorLine.textContent = DECK25.isMini
      ? 'Mini player on — transport bar at the bottom (I to leave).'
      : 'Mini player off.';
    return !!DECK25.isMini;
  }
  function deckWireMini() {
    if (miniToggle) miniToggle.addEventListener('click', () => setTimeout(deckSyncMini, 120));
    if (window.deck && window.deck.onToggleMiniFromTray) {
      window.deck.onToggleMiniFromTray(() => setTimeout(deckSyncMini, 120));
    }
    deckSyncMini();
    if (!DECK25_SECONDARY) deckEvery(3000, deckSyncMini, { when: () => !document.hidden && !deckAppHidden });
  }
  // The mini bar follows whichever slot is active.
  deckHookAfter('setActiveSlot', '20-mini-sync', () => {
    try { if (DECK25.isMini) deckSyncMini(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:276', e); }
  }, { order: 35 });
  // ——— end: PiP + mini player ———
  // ═══ Window layouts snap: remember size/position per preset ═══
  async function deckGetBounds() {
    try {
      if (window.deck && window.deck.getWindowBounds) return await window.deck.getWindowBounds();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:284', e); }
    return null;
  }
  async function deckApplyBounds(bounds) {
    if (!bounds || DECK25_SECONDARY) return false;
    try {
      if (!window.deck || !window.deck.setWindowBounds) return false;
      const result = await window.deck.setWindowBounds(bounds);
      if (!result || result.ok === false) return false;
      // Main clamps stale monitor coordinates. Keep its acknowledged position
      // so the next boot does not try to restore the disconnected display again.
      if (result.bounds) deckLS('deck_window_bounds', JSON.stringify(result.bounds));
      return true;
    } catch (e) { return false; }
  }
  async function deckCurrentDisplay() {
    try {
      if (!window.deck || !window.deck.placesInfo) return null;
      const info = await window.deck.placesInfo();
      const wins = (info && info.windows) || [], ds = (info && info.displays) || [];
      const w = wins.find(x => x.key === 'main');
      const d = (w && w.display >= 0 ? ds[w.display] : null) || ds.find(x => x.primary) || null;
      return d ? { id: d.id, index: d.index != null ? d.index : ds.indexOf(d), label: d.label || '' } : null;
    } catch (e) { return null; }
  }
  function deckMatchDisplay(ds, target) {
    if (!Array.isArray(ds) || !ds.length || !target) return null;
    if (target.id != null) {
      const byId = ds.find(d => d && String(d.id) === String(target.id));
      if (byId) return byId;
    }
    if (target.label) {
      const byLabel = ds.filter(d => d && d.label === target.label);
      if (byLabel.length === 1) return byLabel[0];
    }
    if (Number.isInteger(target.index) && target.index >= 0 && target.index < ds.length) {
      return ds[target.index];
    }
    return null;
  }
  async function deckApplyDisplay(display) {
    if (!display || DECK25_SECONDARY || !window.deck || !window.deck.windowToDisplay) return false;
    try {
      if (display.id != null) {
        const r = await window.deck.windowToDisplay('main', { displayId: display.id });
        if (r && r.ok !== false) return true;
      }
      if (window.deck.placesInfo) {
        const info = await window.deck.placesInfo();
        const match = deckMatchDisplay((info && info.displays) || [], display);
        if (match && match.id != null) {
          const r2 = await window.deck.windowToDisplay('main', { displayId: match.id });
          if (r2 && r2.ok !== false) return true;
        }
      } else if (Number.isInteger(display.index)) {
        const r2 = await window.deck.windowToDisplay('main', display.index);
        if (r2 && r2.ok !== false) return true;
      }
      return false;
    } catch (e) { return false; }
  }
  function deckSlotSnapshot(s) {
    return deckSessionSlot(s);
  }
  // Non-interactive preset save (used by /preset save NAME and the control deck).
  async function deckSavePresetNamed(name) {
    const snapshot = {
      name: String(name || '').trim() || ('layout ' + (presets.length + 1)),
      layoutCount,
      slots: slots.map(deckSlotSnapshot),
      ws: deckWorkspaceState(),
      bounds: DECK25.rememberBounds ? await deckGetBounds() : null,
      display: DECK25.rememberBounds ? await deckCurrentDisplay() : null,
      savedAt: Date.now()
    };
    presets = presets.filter(p => p.name !== snapshot.name).concat([snapshot]).slice(-12);
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:313', e); }
    renderPresets();
    return snapshot;
  }
  async function deckAttachBoundsToLatestPreset() {
    if (!DECK25.rememberBounds || !presets.length) return false;
    const last = presets[presets.length - 1];
    if (!last) return false;
    last.bounds = await deckGetBounds();
    last.display = await deckCurrentDisplay();
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:322', e); }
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
      try { deckLS('deck_window_bounds', JSON.stringify(b)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:348', e); }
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:361', e); }
    return r;
  };
  const __deckLoadPreset = loadPreset;
  loadPreset = function (pr) {
    const r = __deckLoadPreset.apply(this, arguments);
    try {
      if (pr && DECK25.rememberBounds && (pr.bounds || pr.display)) {
        (async () => {
          const ok = pr.bounds ? await deckApplyBounds(pr.bounds) : false;
          let dispOk = false;
          if (pr.display) {
            let alreadyOnTarget = false;
            if (ok && window.deck && window.deck.placesInfo) {
              try {
                const info = await window.deck.placesInfo();
                const ds = (info && info.displays) || [];
                const mainWin = ((info && info.windows) || []).find(x => x.key === 'main');
                const cur = mainWin && mainWin.display >= 0 ? ds[mainWin.display] : null;
                const target = deckMatchDisplay(ds, pr.display);
                if (cur && target && String(cur.id) === String(target.id)) alreadyOnTarget = true;
              } catch (_) {}
            }
            if (!alreadyOnTarget) dispOk = await deckApplyDisplay(pr.display);
          }
          if (ok || dispOk) errorLine.textContent = 'Preset "' + pr.name + '" loaded — window position restored too.';
        })();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:373', e); }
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
      let parsedBounds = null; try { parsedBounds = JSON.parse(raw); } catch(e){ if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:391', e); } const ok = parsedBounds ? await deckApplyBounds(parsedBounds) : false;
      errorLine.textContent = ok ? 'Window position restored.' : 'Could not restore the window position.';
    });
    bind('setSnapSave', () => deckRememberWindowNow());
    bind('setOpenWall', () => deckOpenSecondWindow('wall'));
    bind('setOpenControl', () => deckOpenSecondWindow('control'));
    let boundsSaveTimer = null;
    const saveBoundsNow = () => {
      if (!DECK25.rememberBounds || DECK25_SECONDARY) return;
      try {
        if (window.deck && window.deck.getWindowBounds) {
          window.deck.getWindowBounds().then(b => { if (b) deckLS('deck_window_bounds', JSON.stringify(b)); }).catch(() => {});
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:403', e); }
    };
    const scheduleBoundsSave = () => {
      if (!DECK25.rememberBounds || DECK25_SECONDARY) return;
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = setTimeout(saveBoundsNow, 600);
    };
    window.addEventListener('resize', scheduleBoundsSave);
    window.addEventListener('blur', saveBoundsNow);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveBoundsNow(); });
    window.addEventListener('beforeunload', saveBoundsNow);
  }
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { presetSaveNamed: deckSavePresetNamed, currentDisplay: deckCurrentDisplay, applyDisplay: deckApplyDisplay, presetLoad: loadPreset }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('20-pip-mini-window-presets:export', e); }
  // ——— end: window bounds / presets ———
