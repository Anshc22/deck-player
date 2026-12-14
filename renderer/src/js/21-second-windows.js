  // ═══ Second window: video wall + control deck ═══
  function deckStateSnapshot() {
    return {
      layoutCount: layoutCount,
      activeSlot: activeSlot,
      // Panel windows follow the playhead from here (transcript auto-sync), so
      // each slot carries its position too — the dedupe signature below still
      // ignores it, keeping the broadcast cadence unchanged.
      slots: slots.slice(0, MAX_SLOTS).map((s, idx) => {
        if (!s) return null;
        let play = null;
        try { play = typeof pbPos === 'function' ? pbPos(idx) : null; } catch (e) { play = null; }
        return {
          url: s.url, label: s.label || '', kind: s.kind || '',
          muted: !!s.muted, solo: !!s.solo, bwPaused: !!s.bwPaused,
          t: play && Number.isFinite(play.t) ? Math.max(0, play.t) : 0,
          dur: play && Number.isFinite(play.dur) && play.dur > 0 ? play.dur : 0,
          paused: play ? !!play.paused : true,
          rate: play && play.rate > 0 ? play.rate : 1
        };
      }),
      theater: document.body.classList.contains('theater'),
      slotTheater: DECK_SLOT_THEATER.slot,
      theme: DECK25.effectiveTheme || '',
      presets: presets.map(p => p.name).slice(-12),
      updatedAt: Date.now()
    };
  }
  // Watched by the health tick as well, so the second window stays in step.
  function wdPushState() { deckPushState(); }
  function deckPushState(force) {
    if (DECK25_SECONDARY || deckWorkspacePlaybackWindow()) return false;
    if (!window.deck || !window.deck.sendDeckState) return false;
    try {
      const snap = deckStateSnapshot();
      const sig = JSON.stringify({
        l: snap.layoutCount, a: snap.activeSlot,
        s: snap.slots.map(s => s && { u: s.url, lb: s.label, k: s.kind, m: s.muted, so: s.solo, bw: s.bwPaused }),
        t: snap.theater, st: snap.slotTheater, th: snap.theme
      });
      if (!force && sig === DECK25._lastStateSig) return false;
      DECK25._lastStateSig = sig;
      window.deck.sendDeckState(snap);
      return true;
    } catch (e) { return false; }
  }
  async function deckOpenSecondWindow(mode) {
    const want = mode === 'wall' ? 'wall' : 'control';
    if (!window.deck || !window.deck.openDeckWindow) {
      errorLine.textContent = 'The second window needs the desktop build (Electron).';
      return false;
    }
    try {
      const r = await window.deck.openDeckWindow({ mode: want });
      if (!r || r.ok === false) {
        errorLine.textContent = 'Second window failed: ' + ((r && r.error) || 'unknown');
        return false;
      }
      DECK25.secondOpen = true;
      errorLine.textContent = want === 'wall'
        ? 'Video wall window opened — it mirrors your slots on the other monitor (muted by default).'
        : 'Control deck window opened — drive Deck from the second screen.';
      deckPushState(true);
      return true;
    } catch (e) {
      errorLine.textContent = 'Second window failed: ' + String((e && e.message) || e);
      return false;
    }
  }
  // Commands arriving from the control deck window.
  function deckHandleRemoteCmd(cmd) {
    if (!cmd || !cmd.type) return false;
    try {
      if (cmd.type === 'action') return deckRunAction(cmd.id);
      if (cmd.type === 'command') return deckRunCommand(String(cmd.raw || ''));
      if (cmd.type === 'load') {
        if (!cmd.url) return false;
        input.value = cmd.url;
        loadUrl(cmd.url, typeof cmd.slot === 'number' ? cmd.slot : activeSlot);
        return true;
      }
      if (cmd.type === 'open-empty-slot') {
        if (!cmd.url || typeof deckOpenInEmptySlot !== 'function') return false;
        return deckOpenInEmptySlot(cmd.url, { website: !!cmd.website, slot: cmd.slot });
      }
      if (cmd.type === 'open-new-slot') {
        if (!cmd.url || typeof deckOpenInNewSlot !== 'function') return false;
        return deckOpenInNewSlot(cmd.url, { website: !!cmd.website, forceNew: !!cmd.forceNew });
      }
      if (cmd.type === 'slot') {
        setActiveSlot(Math.max(0, Math.min(MAX_SLOTS - 1, parseInt(cmd.slot, 10) || 0)));
        return true;
      }
      // Seek from panel windows (transcript / recap timestamps): the panel
      // owns no player, so the main window performs it on the real slot.
      if (cmd.type === 'seek') {
        try {
          try { window.__deck25._lastSeek = { slot: +cmd.slot || 0, sec: +cmd.sec || 0 }; } catch (_) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:74', _); }
          return deckSeekSlot(+cmd.slot || 0, +cmd.sec || 0);
        } catch (e) { return false; }
      }
      // Queue ops from secondary windows (wall / control / panels / PiP).
      // The main window owns the only fresh copy: apply + persist + render here.
      if (cmd.type === 'queue-add') {
        if (!cmd.url) return false;
        try { deckQueueReport([deckQueueAddItem(cmd.url, cmd.title || '')], '"' + String(cmd.title || cmd.url).slice(0, 50) + '"'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:82', e); }
        return true;
      }
      if (cmd.type === 'queue-add-many') {
        const items = Array.isArray(cmd.items) ? cmd.items.filter(it => it && it.url) : [];
        if (!items.length) return false;
        try {
          const res = items.map(it => deckQueueAddItem(it.url, it.label || ''));
          deckQueueReport(res, items.length + ' item' + (items.length === 1 ? '' : 's'));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:91', e); }
        return true;
      }
      if (cmd.type === 'play-queue-add') {
        if (!cmd.url) return false;
        try { if (window.DeckPlayQueue && typeof window.DeckPlayQueue.add === 'function') window.DeckPlayQueue.add(cmd.url, cmd.title || cmd.label || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:pq-add', e); }
        return true;
      }
      if (cmd.type === 'play-queue-add-many') {
        const items = Array.isArray(cmd.items) ? cmd.items.filter(it => it && it.url) : [];
        if (!items.length) return false;
        try { if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') window.DeckPlayQueue.addMany(items.map(it => ({ url: it.url, label: it.label || it.title || '' }))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:pq-add-many', e); }
        return true;
      }
      if (cmd.type === 'queue-pin') {
        window.DeckLibraryWorkflows?.setPin(cmd.url, !!cmd.pinned);
        return true;
      }
      if (cmd.type === 'queue-remove') {
        try {
          deckQueueRemoveUrl(cmd.url);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:102', e); }
        return true;
      }
      if (cmd.type === 'queue-clear') {
        try { deckSmartFillExcludeItems(ytQueue); ytQueue = []; ytQueueIndex = 0; saveQueue(); renderQueue(); errorLine.textContent = 'Media library cleared.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:106', e); }
        return true;
      }
      if (cmd.type === 'queue-play') {
        try {
          let at = cmd.url != null ? deckQueueFind(cmd.url) : -1;
          if (at < 0 && cmd.url == null && typeof cmd.index === 'number') at = cmd.index;
          if (at >= 0 && ytQueue[at]) { playQueueIndex(at); return true; }
          errorLine.textContent = 'That queue item is gone — the queue changed.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:115', e); }
        return true;
      }
      if (cmd.type === 'queue-move') {
        try {
          const from = deckQueueFind(cmd.url);
          if (from < 0) return true;
          const cur = ytQueue[ytQueueIndex] && ytQueue[ytQueueIndex].url;
          const to = Math.max(0, Math.min(ytQueue.length - 1, cmd.to | 0));
          const it = ytQueue.splice(from, 1)[0];
          ytQueue.splice(to, 0, it);
          const ni = cur ? deckQueueFind(cur) : -1;
          ytQueueIndex = ni >= 0 ? ni : Math.max(0, Math.min(ytQueueIndex, ytQueue.length - 1));
          saveQueue(); renderQueue();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:129', e); }
        return true;
      }
      if (cmd.type === 'watchlater-add') {
        try { deckWLAdd(cmd.url, cmd.title || '', cmd.kind || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:133', e); }
        return true;
      }
      if (cmd.type === 'watchlater-remove') {
        try { deckWLRemove(cmd.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:wlr', e); }
        return true;
      }
      if (cmd.type === 'fav-toggle') {
        try {
          toggleFavorite({ url: cmd.url, label: cmd.title || cmd.url, kind: cmd.kind || '' });
          errorLine.textContent = '★ favorites updated.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:140', e); }
        return true;
      }
      if (cmd.type === 'youtube-playlist-action') {
        if (['queue','play','save'].includes(cmd.action) && typeof deckYouTubePlaylistId === 'function' && deckYouTubePlaylistId(cmd.url)) deckYouTubePlaylistAction(cmd.url,cmd.action,String(cmd.title||''),Number.isInteger(cmd.slot)?cmd.slot:activeSlot);
        return true;
      }
      if (cmd.type === 'queue-play-list') {
        try {
          const items = (Array.isArray(cmd.items) ? cmd.items : []).filter(it => it && it.url).map(it => ({ url: it.url, label: it.label || it.url, ...(typeof it.playbackPlaylist === 'string' && Object.hasOwn(deckPlaylists, it.playbackPlaylist) ? { playbackPlaylist: it.playbackPlaylist } : {}) }));
          if (!items.length) return false;
          ytQueue = items;
          ytQueueIndex = Math.max(0, Math.min(cmd.index | 0, items.length - 1));
          saveQueue(); renderQueue();
                    try { if (queueAutoplay) queueAutoplay.checked = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:151', e); }
          playQueueIndex(ytQueueIndex);
          errorLine.textContent = 'Playing ' + items.length + ' items via the Media queue.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:154', e); }
        return true;
      }
      if (cmd.type === 'preset') {
        const pr = presets.find(p => p.name === cmd.name);
        if (pr) { loadPreset(pr); return true; }
        return false;
      }
    if (cmd.type === 'open') return deckOpenSecondWindow(cmd.mode);
    if (cmd.type === 'savePreset') { deckSavePresetNamed(cmd.name || ('wall ' + deckTime(new Date()))); return true; }
    if (cmd.type === 'state') { deckPushState(true); return true; }
      if (cmd.type === 'ping') { errorLine.textContent = 'Control deck connected.'; return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:166', e); }
    return false;
  }
  function deckWireSecondWindow() {
    if (DECK25_SECONDARY || deckWorkspacePlaybackWindow()) return;
    if (window.deck && window.deck.onRemoteCmd) window.deck.onRemoteCmd(deckHandleRemoteCmd);
    if (window.deck && window.deck.onDeckWindowClosed) {
      window.deck.onDeckWindowClosed(() => {
        errorLine.textContent = 'Second window closed.';
        DECK25.secondOpen = false;
      });
    }
    // No timer: the wall is pushed on slot changes (loadUrl / swaps / the
    // watchdog tick), so an idle Deck costs nothing.
    setTimeout(() => deckPushState(true), 1200);
  }
  // ——— Secondary window UI: ?deckwindow=wall | control ———
  function deckSecondaryMode() {
    try { return (new URLSearchParams(location.search).get('deckwindow') || '').toLowerCase(); } catch (e) { return ''; }
  }
  function deckInjectStyle(id, css) {
    if (document.getElementById(id)) return;
    const s = document.createElement('style');
    s.id = id;
    s.textContent = css;
    document.head.appendChild(s);
  }
  function deckWallMode() {
    document.body.classList.add('deckwindow', 'wall');
    document.body.classList.remove('mini-mode');
    void 0;
    const hide = (sel) => document.querySelectorAll(sel).forEach(el => { el.style.display = 'none'; });
    hide('header');
    hide('.library');
    hide('.deck-controls');
    hide('.error-line');
    hide('footer');
    hide('.queue-panel');
    hide('.live-dash');
    hide('.sp-bar');
    hide('#chatPanel');
    hide('#resizer');
    hide('#vResizer');
    let bar = document.getElementById('wallBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'wallBar';
      bar.style.cssText = 'position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:600;' +
        'display:flex;gap:6px;align-items:center;padding:5px 8px;border:1px solid var(--line);' +
        'border-radius:10px;background:color-mix(in srgb, var(--bg-raised) 90%, transparent);font:11px var(--font-ui);color:var(--text-dim)';
      const mk = (id, label, title, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = id;
        b.textContent = label;
        b.title = title;
        b.style.cssText = 'background:var(--bg-raised);border:1px solid var(--line);color:var(--text);' +
          'border-radius:7px;padding:4px 8px;font-size:calc(12px * var(--font-scale, 1));cursor:pointer';
        b.addEventListener('click', fn);
        return b;
      };
      bar.appendChild(mk('wallAudioBtn', '🔇 Wall muted', 'Toggle audio on the wall window', () => {
        DECK25.wallMute = !DECK25.wallMute;
        DECK25._wallSig = {};
        const b = document.getElementById('wallAudioBtn');
        if (b) b.textContent = DECK25.wallMute ? '🔇 Wall muted' : '🔊 Wall audio';
        deckWallRender(DECK25.lastWallState);
      }));
      const status = document.createElement('span');
      status.id = 'wallStatus';
      status.textContent = 'waiting for Deck…';
      bar.appendChild(status);
      const close = mk('wallCloseBtn', '✕', 'Close the wall window', () => {
        try { if (window.deck && window.deck.closeDeckWindow) window.deck.closeDeckWindow(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:239', e); }
      });
      bar.appendChild(close);
      document.body.appendChild(bar);
    }
    const st = document.getElementById('wallStatus');
    if (st) st.textContent = 'video wall · muted by default';
    // Ask for current slots now (and once more after boot): the forced push
    // on open can race this window still parsing and be lost otherwise.
    try { deckRemoteSend({ type: 'state' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:248', e); }
    setTimeout(() => { try { if (!DECK25.lastWallState) deckRemoteSend({ type: 'state' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:249', e); } }, 2000);
    return true;
  }
  function deckWallRender(state) {
    if (!state) return false;
    DECK25.lastWallState = state;
    if (state.layoutCount && state.layoutCount !== layoutCount) {
      layoutCount = state.layoutCount;
      try { applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:257', e); }
    }
    DECK25._wallSig = DECK25._wallSig || {};
    for (let i = 0; i < MAX_SLOTS; i++) {
      const d = state.slots ? state.slots[i] : null;
      const url = (d && d.url) || '';
      const sig = url + '|' + (DECK25.wallMute ? 'm' : 'u');
      if (DECK25._wallSig[i] === sig) continue;
      DECK25._wallSig[i] = sig;
      const host = screens[i];
      if (!host) continue;
      host.innerHTML = '';
      if (!url) continue;
      let parsed = null;
      let el = null;
      try { parsed = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:272', e); }
      try { if (parsed) el = buildIframe(parsed, !!DECK25.wallMute); } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:273', e); }
      if (!el) continue;
      el.style.cssText = 'width:100%;height:100%;border:0;display:block';
      host.appendChild(el);
    }
    const st = document.getElementById('wallStatus');
    if (st) {
      const live = (state.slots || []).filter(s => s && s.url).length;
      st.textContent = 'video wall · ' + live + '/' + (state.layoutCount || 1) + ' slots · ' +
        deckTime(new Date(state.updatedAt || Date.now()));
    }
    return true;
  }
  const DECK_REMOTE_ACTIONS = [
    ['play-pause', '⏯ Play / pause'],
    ['next-slot', '⏭ Next slot'],
    ['prev-slot', '⏮ Prev slot'],
    ['mute-slot', '🔇 Mute active slot'],
    ['mute-all', '🔇 Mute all'],
    ['solo-slot', '🅢 Solo active slot'],
    ['focus', '⧉ Focus active slot'],
    ['theater', 'Theater mode'],
    ['theater-slot', '⛶ Theater this slot'],
    ['layout-cycle', '⊞ Cycle layout'],
    ['cycle-theme', '🎨 Cycle theme'],
    ['mini', '▭ Mini player'],
    ['pip', 'PiP active slot'],
    ['pip-follow', 'PiP follows active slot'],
    ['retry-slot', '↻ Retry active slot'],
    ['swap-next', '⇄ Swap with next slot'],
    ['sleep-30', '⏱ Sleep timer 30 min'],
    ['grid-reset', 'Grid: even splits']
  ];
  function deckRemoteSend(cmd) {
    try {
      if (window.deck && window.deck.sendRemoteCmd) window.deck.sendRemoteCmd(cmd);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:309', e); }
  }
  function deckBuildControlDeck() {
    document.body.classList.add('deckwindow', 'remote');
    const host = document.querySelector('.deck') || document.body;
    host.innerHTML =
      '<div class="deck-remote">' +
        '<div class="dr-card">' +
          '<div class="dr-title">Deck control deck</div>' +
          '<div class="dr-actions">' +
            '<button type="button" data-cmd="open-wall">Video wall window</button>' +
            '<button type="button" data-cmd="close">Close control deck</button>' +
          '</div>' +
        '</div>' +
        '<div class="dr-card">' +
          '<div class="dr-title">Slots</div>' +
          '<div class="dr-slots" id="drSlots"></div>' +
        '</div>' +
        '<div class="dr-card">' +
          '<div class="dr-title">Send to active slot</div>' +
          '<input type="text" id="drUrl" autocomplete="off" spellcheck="false" placeholder="youtube / twitch link, or /mute 2">' +
          '<div class="dr-actions" style="margin-top:8px">' +
            '<button type="button" data-cmd="send-url">Play in Deck</button>' +
            '<button type="button" data-cmd="send-cmd">Run as /command</button>' +
          '</div>' +
        '</div>' +
        '<div class="dr-card">' +
          '<div class="dr-title">Transport &amp; mixer</div>' +
          '<div class="dr-actions">' + DECK_REMOTE_ACTIONS.map(a =>
            '<button type="button" data-action="' + a[0] + '">' + a[1] + '</button>').join('') + '</div>' +
        '</div>' +
        '<div class="dr-card">' +
          '<div class="dr-title">Presets</div>' +
          '<div class="dr-actions" id="drPresets"></div>' +
          '<input type="text" id="drPresetName" autocomplete="off" placeholder="save current layout as…" style="margin-top:8px">' +
          '<div class="dr-actions" style="margin-top:8px">' +
            '<button type="button" data-cmd="save-preset">Save current</button>' +
          '</div>' +
        '</div>' +
        '<div class="dr-card">' +
          '<div class="dr-title">Status</div>' +
          '<div id="drStatus" style="font:13px var(--font-mono);color:var(--text-dim);line-height:1.6;white-space:pre-wrap"></div>' +
        '</div>' +
      '</div>';
    host.addEventListener('click', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      const action = t.getAttribute('data-action');
      const cmd = t.getAttribute('data-cmd');
      if (action) { deckRemoteSend({ type: 'action', id: action }); return; }
      if (cmd === 'send-url') {
        const el = document.getElementById('drUrl');
        const v = ((el && el.value) || '').trim();
        if (!v) return;
        if (v.charAt(0) === '/') deckRemoteSend({ type: 'command', raw: v });
        else deckRemoteSend({ type: 'load', url: v, slot: DECK25.remoteActive || 0 });
        return;
      }
      if (cmd === 'send-cmd') {
        const el = document.getElementById('drUrl');
        const v = ((el && el.value) || '').trim();
        if (v) deckRemoteSend({ type: 'command', raw: v.charAt(0) === '/' ? v : '/' + v });
        return;
      }
      if (cmd === 'save-preset') {
        const el = document.getElementById('drPresetName');
        deckRemoteSend({ type: 'savePreset', name: ((el && el.value) || '').trim() });
        return;
      }
      if (cmd === 'open-wall') { deckRemoteSend({ type: 'open', mode: 'wall' }); return; }
      if (cmd === 'close') {
        try { if (window.deck && window.deck.closeDeckWindow) window.deck.closeDeckWindow(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('21-second-windows:380', e2); }
      }
    });
    deckRemoteSend({ type: 'ping' });
    deckRemoteSend({ type: 'state' });
    return true;
  }
  function deckControlRenderState(state) {
    if (!state) return false;
    DECK25.remoteActive = state.activeSlot || 0;
    const slotsHost = document.getElementById('drSlots');
    if (slotsHost) {
      if (!slotsHost.children.length) {
        for (let i = 0; i < MAX_SLOTS; i++) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'dr-slot';
          b.setAttribute('data-slot', String(i));
          b.textContent = 'Slot ' + (i + 1);
          b.addEventListener('click', () => deckRemoteSend({ type: 'slot', slot: i }));
          slotsHost.appendChild(b);
        }
      }
      Array.from(slotsHost.children).forEach((b, i) => {
        const d = state.slots ? state.slots[i] : null;
        b.style.display = i < (state.layoutCount || 1) ? '' : 'none';
        b.classList.toggle('active', i === (state.activeSlot || 0));
        b.classList.toggle('has', !!(d && d.url));
        b.textContent = 'Slot ' + (i + 1) + (d && d.url ? ' · ' + String(d.label || d.kind || 'loaded').slice(0, 18) : '');
        b.title = d && d.url ? d.url : 'empty';
      });
    }
    const presetHost = document.getElementById('drPresets');
    if (presetHost) {
      presetHost.innerHTML = '';
      const names = state.presets || [];
      if (!names.length) {
        const s = document.createElement('span');
        s.style.cssText = 'font-size:calc(11px * var(--font-scale, 1));color:var(--text-dim)';
        s.textContent = 'No presets saved yet.';
        presetHost.appendChild(s);
      }
      names.forEach(name => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = name;
        b.addEventListener('click', () => deckRemoteSend({ type: 'preset', name }));
        presetHost.appendChild(b);
      });
    }
    const status = document.getElementById('drStatus');
    if (status) {
      const live = (state.slots || []).filter(s => s && s.url).length;
      status.textContent =
        'Layout: ' + (state.layoutCount || 1) + ' slots · active: ' + ((state.activeSlot || 0) + 1) + '\n' +
        'Loaded: ' + live + ' · theme: ' + (state.theme || 'default') + '\n' +
        (state.theater ? 'Theater mode ON' : 'Theater off') +
        (state.slotTheater >= 0 ? ' · slot theater ' + (state.slotTheater + 1) : '') + '\n' +
        'Updated ' + deckTime(new Date(state.updatedAt || Date.now()));
    }
    return true;
  }
  // ——— end: second window (wall + control deck) ———
