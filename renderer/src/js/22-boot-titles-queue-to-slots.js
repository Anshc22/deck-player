  // ═══ Boot: preferences + wiring ═══
  function deckLoadAllPrefs() {
    DECK25.themeAuto = deckLS('deck_theme_auto') || 'off';
    DECK25.themeDay = deckLS('deck_theme_day') || 'day';
    DECK25.themeNight = deckLS('deck_theme_night') || 'default';
    DECK25.density = deckLS('deck_density') || 'comfortable';
    DECK25.fontScale = parseFloat(deckLS('deck_font_scale')) || 1;
    DECK25.accent = deckLS('deck_accent') || '';
    // #ffb64a is the picker's default (and the default theme's own accent):
    // saved by every Settings save before the fix, not chosen — use the theme's.
    if (String(DECK25.accent).toLowerCase() === '#ffb64a') { DECK25.accent = ''; deckLS('deck_accent', ''); }
    // The theme gallery / editor used to save a theme's own accent as a
    // custom override, so a later theme kept the old theme's colour. An
    // override that is exactly some theme's accent was never hand-picked.
    try {
      if (DECK25.accent && deckLS('deck_accent_mig_v1') !== '1') {
        const a = String(DECK25.accent).toLowerCase();
        if (deckAllThemes().some(t => deckThemeOwnAccent(t) === a)) { DECK25.accent = ''; deckLS('deck_accent', ''); }
      }
      deckLS('deck_accent_mig_v1', '1');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:accent-mig', e); }
    DECK25.watchdog = deckLSBool('deck_watchdog', true);
    DECK25.watchdogReload = deckLSBool('deck_watchdog_reload', true);
    DECK25.globalHotkeys = deckLSBool('deck_global_hotkeys', false);
    DECK25.rememberBounds = deckLSBool('deck_remember_bounds', true);
    DECK25.wallMute = true;
  }
  function deckApplyAppearancePrefs() {
    deckApplyFontScale(DECK25.fontScale);
    deckApplyAccent(DECK25.accent);
    deckApplyDensity(DECK25.density);
    deckApplyEffectiveTheme();
  }
  function deckPipModePage() {
    try { return new URLSearchParams(location.search).get('pip') === '1'; } catch (e) { return false; }
  }
  function deckUpdateFooterHint() {
    const f = document.querySelector('footer');
    if (!f) return;
    const k = (key, what) => '<span class="fh-item"><kbd>' + escHtml(key) + '</kbd>' + what + '</span>';
    // The live binding (rebound or cleared shortcuts show as they are now).
    const kb = (id, what) => { let c = ''; try { c = deckCurrentCombo(id); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:32', e); } return c ? k(deckComboLabel(c), what) : ''; };
    f.innerHTML = kb('palette', 'Command palette') + k('Alt+1–9', 'Focus slot') + kb('video-toggle', 'Play / pause') + kb('mute-slot', 'Mute') +
      kb('solo-slot', 'Solo') + kb('theater', 'Theater') + kb('theater-slot', 'Slot theater') + kb('swap-next', 'Swap') + kb('pip', 'PiP') + kb('shortcuts-page', 'All shortcuts') +
      '<span class="fh-item fh-tip">Type <code>/help</code> in the link box for commands</span>';
  }
  // Tooltip coverage for controls the original static tips missed.
  function deckAddExtraTooltips() {
    const set = (sel, text) => {
      document.querySelectorAll(sel).forEach(el => {
        if (!el.getAttribute('data-tip')) el.setAttribute('data-tip', text);
      });
    };
    set('#slotPicker', 'Choose which slot the Play button loads into');
    set('#queueAddBtn', "Queue the current URL to play after what's on");
    set('#queueClearBtn', 'Clear the media queue');
    set('#queueAutoplay', 'Play the next queued item automatically');
    set('#chatOpacity', 'Chat opacity in overlay mode');
    set('#urlInput', 'Paste a link — or type a command: /mute 2 · /theater 1 · /sleep 30 · /help');
    set('.vol-slider', 'Slot volume ([ and ] also work)');
    set('#setAccent', 'Accent color — tints focus rings, the active slot and sliders');
    set('#setSeekBack', 'Seconds the J shortcut jumps back');
    set('#setSeekFwd', 'Seconds the L shortcut jumps forward');
    set('#shortcutsReset', 'Restore every shortcut to its default');
  }
  function deckBoot() {
    deckLoadAllPrefs();
    deckApplyAppearancePrefs();
    try { deckWireThemeSync(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:59', e); }
    // ——— PiP window page: only the embed + optional chat ———
    if (deckPipModePage()) {
      // This window is a player, nothing else: never auto-resume (which would
      // start an invisible embed) and never let its empty state overwrite
      // recents / history / deck_last_url / the emergency backup.
      loadUrl = function () { return undefined; };
      buildBackupDump = function () { return null; };
      try { deckRenderPipChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:67', e); }
      return;
    }
    // ——— Second window: video wall / control deck ———
    if (DECK25_SECONDARY) {
      const mode = deckSecondaryMode();
      // Never auto-play or write state from the mirror window.
      loadUrl = function () { return undefined; };
      buildBackupDump = function () { return null; };
      if (window.deck && window.deck.onWallState) {
        window.deck.onWallState((state) => {
          try {
            const m = deckSecondaryMode();
            if (m === 'wall') deckWallRender(state);
            else if (m === 'panel') deckPanelRenderState(state);
            else deckControlRenderState(state);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:83', e); }
        });
      }
      if (mode === 'wall') {
        deckWallMode();
        DECK25.wallMute = true;
      } else if (mode === 'panel') {
        // Panel module (52-panel-windows.js) loads after this file, so it
        // self-boots at the end of its own part. Calling deckPanelBoot here
        // would hit the const TDZ (DECK_PANELS not initialized yet).
      } else {
        deckBuildControlDeck();
      }
      try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:96', e); }
      return;
    }
    deckGridLoad();
    deckGridApply();
    deckWireAppearanceAccent();
    deckWireShortcuts();
    deckWireMini();
    deckWireWindowSettings();
    deckWireSecondWindow();
    try { deckWirePanelPopouts(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:106', e); }
    deckWireSettingsModal();
    deckAugmentMoreMenu();
    deckAddExtraTooltips();
    deckUpdateFooterHint();
    wdStartWatchdog();
    deckWatchClock();
    setTimeout(() => { deckApplyGlobalHotkeys(DECK25.globalHotkeys); }, 2500);
    // Restore the remembered window rectangle once the window is on screen.
    setTimeout(async () => {
      if (!DECK25.rememberBounds) return;
      const raw = deckLS('deck_window_bounds');
      if (!raw) return;
      try { await deckApplyBounds(JSON.parse(raw)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:119', e); }
    }, 1800);
    if (DECK25.themeAuto !== 'off') {
      errorLine.textContent = 'Theme: ' + deckEffectiveTheme() + ' (auto ' + DECK25.themeAuto + ' mode).';
    }
  }
  async function deckSaveAllFeatureSettings() {
    deckSaveAppearanceSettings();
    deckSaveWatchdogSettings();
    if (typeof deckSaveEventsSettings === 'function') deckSaveEventsSettings();
    deckSaveWindowSettings();
    return await deckSaveShortcutSettings();
  }
  function deckWireSettingsModal() {
    const btn = deckEl('settingsBtn');
    if (btn) {
      btn.addEventListener('click', () => {
        setTimeout(() => {
          try {
            deckFillAppearanceSettings();
            deckFillWatchdogSettings();
            try { if (typeof deckFillEventsSettings === 'function') deckFillEventsSettings(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:144', e); }
            deckFillShortcutSettings();
            deckFillWindowSettings();
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:147', e); }
        }, 60);
      });
    }
    const save = deckEl('settingsSave');
    if (save) {
      deckSettingsOnCommit(save, deckSaveAllFeatureSettings);
    }
  }
  async function deckPipAll() {
    let n = 0;
    for (let i = 0; i < layoutCount; i++) {
      if (!slots[i] || !slots[i].url) continue;
      const ok = await deckPipSlot(i, false);
      if (ok) n++;
    }
    errorLine.textContent = n
      ? ('Opened ' + n + ' PiP window' + (n === 1 ? '' : 's') + ' (More ▸ Close all PiP closes them).')
      : 'No loaded slots to send to PiP.';
    return n;
  }
  function deckAugmentMoreMenu() {
    const menu = deckEl('moreMenu');
    if (!menu || menu.querySelector('[data-deck25]')) return;
    const add = (id, label, fn, title) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.setAttribute('data-deck25', id);
      b.id = id;
      if (title) b.title = title;
      b.addEventListener('click', fn);
      menu.appendChild(b);
      return b;
    };
    const group = (id, label) => {
      const d = document.createElement('div');
      d.className = 'menu-group-label';
      d.setAttribute('data-deck25', id);
      d.textContent = label;
      menu.appendChild(d);
    };
    group('grp-pip', 'Picture-in-picture');
    add('pipFollowBtn', 'PiP follows active slot', () => deckTogglePipFollow(), 'Mirror the active slot into a PiP window');
    add('pipAllBtn', 'PiP every loaded slot', () => deckPipAll(), 'One PiP window per slot');
    add('pipChatBtn', 'PiP + chat (active slot)', () => deckPipSlot(activeSlot, true), 'Video and chat side by side');
    add('pipCloseBtn', 'Close all PiP windows', () => deckCloseAllPip());
    group('grp-grid', 'Grid & slots');
    const addSc = (id, base, scId, fn) => {
      add(id, typeof deckShortcutTitle === 'function' ? deckShortcutTitle(base, scId) : base, fn);
      const el = document.getElementById(id);
      if (el) { el.setAttribute('data-sc-id', scId); el.setAttribute('data-sc-base', base); el.setAttribute('data-sc-mode', 'text'); }
    };
    addSc('gridHandlesBtn', 'Grid: show / hide drag handles', 'grid-handles', () => deckToggleGridHandles());
    addSc('gridResetBtn', 'Grid: reset to even splits', 'grid-reset', () => deckGridReset());
    addSc('slotTheaterBtn', 'Theater active slot', 'theater-slot', () => deckToggleSlotTheater(activeSlot));
    group('grp-windows', 'Windows');
    add('wallBtn', 'Open video wall window', () => deckOpenSecondWindow('wall'), 'Mirror slots on the second monitor');
    add('controlBtn', 'Open control deck window', () => deckOpenSecondWindow('control'), 'Remote controls on the second screen');
    add('snapLeftBtn', 'Window: snap left half', () => deckSnapWindow('left'));
    add('snapRightBtn', 'Window: snap right half', () => deckSnapWindow('right'));
    add('snapCenterBtn', 'Window: center 80%', () => deckSnapWindow('center'));
    add('rememberWindowBtn', 'Window: remember this position', () => deckRememberWindowNow());
    group('grp-tools', 'Tools & help');
    add('audioOnlyToggle', 'Audio-only', () => setAudioOnly(!audioOnly), 'Hide video, keep playing in the background');
    add('resumeAllBtn', 'Resume all slots', () => deckResumeAllSlots(), 'Un-pause every slot (bandwidth/sleep/autoplay)');
    add('sleepBtn', 'Sleep timer…', () => deckAskSleep(), 'Pause + mute every slot after N minutes (remembers your value)');
    add('commandsBtn', 'URL commands (/help)', () => deckRunCommand('/help'));
    add('shortcutsBtn', 'Shortcuts…', () => deckOpenShortcutsPage());
    deckPipFollowChrome();
    try { applyAudioOnly(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:214', e); }
    try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:215', e); }
    try { deckOrganizeMoreMenu(menu); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:216', e); }
  }
  // One entry per action, grouped by task. Window snaps live in Settings ▸
  // Hotkeys & windows (and /window), so they are not repeated here.
  function deckOrganizeMoreMenu(menu) {
    const plan = [
      ['Playback', ['syncToggle', 'queueToggleBtn', 'syncSeekBtn', 'relatedBtn', 'playlistsBtn', 'wlAddBtn', 'videoMarkerAddBtn', 'videoMarkersBtn', 'songIdBtn', 'resumeAllBtn', 'sleepBtn', 'audioOnlyToggle']],
      ['Recording & capture', ['recordSlotBtn', 'recAudioBtn', 'recSchedBtn', 'recMarkerBtn', 'recMarkersBtn', 'clipBufferBtn', 'clipSaveBtn', 'screenshotBtn']],
      ['Chat & live', ['chatToggle', 'chatAllToggle', 'detachChatBtn', 'smartLiveBtn', 'queueLiveBtn', 'vodBrowserBtn']],
      ['View & slots', ['layoutToggle', 'focusToggle', 'theaterBtn', 'slotTheaterBtn', 'fullscreenSlotBtn', 'miniToggle', 'gridHandlesBtn', 'gridResetBtn']],
      ['Picture-in-picture', ['pipBtn', 'pipChatBtn', 'pipAllBtn', 'pipFollowBtn', 'pipCloseBtn']],
      ['Windows', ['wallBtn', 'controlBtn']],
      ['Spotify', ['spotifyLoginBtn', 'spotifyLogoutBtn', 'spRemoteToggle']],
      ['App & help', ['settingsBtn', 'historySearchBtn', 'historyBtn', 'commandsBtn', 'shortcutsBtn', 'updateBtn']]
    ];
    const hidden = ['snapLeftBtn', 'snapRightBtn', 'snapCenterBtn', 'rememberWindowBtn'];
    const byId = {};
    menu.querySelectorAll('button[id]').forEach(b => { byId[b.id] = b; });
    const placed = new Set();
    const frag = document.createDocumentFragment();
    // Two explicit columns (balanced by item count); they stack on narrow windows.
    const cols = [document.createElement('div'), document.createElement('div')];
    cols.forEach(c => { c.className = 'menu-col'; frag.appendChild(c); });
    const colOf = [0, 0, 1, 1, 1, 0, 1, 0];
    plan.forEach(([label, ids], gi) => {
      const sec = document.createElement('div');
      sec.className = 'menu-section';
      const g = document.createElement('div');
      g.className = 'menu-group-label';
      g.setAttribute('data-deck25', 'grp-' + gi);
      g.textContent = label;
      sec.appendChild(g);
      ids.forEach(id => { if (byId[id]) { sec.appendChild(byId[id]); placed.add(id); } });
      cols[colOf[gi] || 0].appendChild(sec);
    });
    const rest = Object.keys(byId).filter(id => !placed.has(id));
    const tail = document.createElement('div');
    tail.className = 'menu-section';
    rest.forEach(id => {
      const b = byId[id];
      if (hidden.includes(id)) { b.style.display = 'none'; b.setAttribute('aria-hidden', 'true'); }
      tail.appendChild(b);
    });
    menu.innerHTML = '';
    menu.appendChild(frag);
    if (tail.childNodes.length) cols[1].appendChild(tail);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && deckSlotMenuEl) deckCloseSlotMenu();
    if (e.key === 'Escape' && deckHelpPanelEl) deckCloseHelpPanel();
  });
  deckBoot();
  // Test hooks for the e2e suite (drive the pack without real network/OS input).
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      version: 'v25',
      prefs: () => JSON.parse(JSON.stringify({
        themeAuto: DECK25.themeAuto, themeDay: DECK25.themeDay, themeNight: DECK25.themeNight,
        density: DECK25.density, effectiveDensity: DECK25.effectiveDensity,
        fontScale: DECK25.fontScale, accent: DECK25.accent,
        watchdog: DECK25.watchdog, watchdogReload: DECK25.watchdogReload,
        globalHotkeys: DECK25.globalHotkeys, rememberBounds: DECK25.rememberBounds,
        pipFollow: !!DECK25.pipFollow, isMini: !!DECK25.isMini
      })),
      theme: () => deckEffectiveTheme(),
      setTheme: (n) => { applyTheme(n); return deckEffectiveTheme(); },
      cycleTheme: () => deckCycleTheme(),
      setDensity: (v) => deckApplyDensity(v),
      setFont: (v) => deckApplyFontScale(v),
      setAccent: (v) => deckApplyAccent(v),
      help: () => deckCommandHelp(),
      run: (raw) => deckRunCommand(raw),
      routeEmbed: (d) => deckRouteEmbedLink(d),
      slotParsedId: (i) => { try { return (slots[i] && slots[i].parsed && slots[i].parsed.id) || null; } catch (e) { return null; } },
      slotTime: (i) => {
        try {
          const s = slots[i];
          if (!s) return null;
          const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
          if (v && isFinite(v.currentTime)) return { t: v.currentTime, paused: !!v.paused, ready: v.readyState || 0 };
          if (typeof s.ytTime === 'number' && isFinite(s.ytTime)) return { t: s.ytTime, paused: !!s.userPaused };
          return null;
        } catch (e) { return null; }
      },
      slotState: (i) => {
        const st = WD.slots[i];
        return st ? JSON.parse(JSON.stringify({ state: st.state, attempts: st.attempts, reason: st.reason })) : null;
      },
      markProblem: (i, reason, msg) => {
        wdMarkProblem(i, reason || 'error', msg || 'e2e test problem');
        return !!(frames[i] && frames[i].classList.contains('offline'));
      },
      retry: (i) => slotRetry(i),
      offlineVisible: (i) => !!(frames[i] && frames[i].classList.contains('offline')),
      swap: (a, b) => deckSwapSlots(a, b),
      move: (a, b) => deckMoveSlot(a, b),
      slotTheater: (i) => {
        if (i < 0 || i >= MAX_SLOTS || !slots[i]) return { slot: DECK_SLOT_THEATER.slot, body: document.body.classList.contains('slot-theater'), loaded: false };
        deckSetSlotTheater(i, true);
        return { slot: DECK_SLOT_THEATER.slot, body: document.body.classList.contains('slot-theater'), loaded: true };
      },
      slotTheaterOff: () => { deckSetSlotTheater(-1, false); return document.body.classList.contains('slot-theater'); },
      grid: () => ({ splits: JSON.parse(JSON.stringify(DECK_GRID.splits)), handles: DECK_GRID.handles, current: deckGridCurrent() }),
      dragGrid: (axis, idx, deltaPx) => {
        const g = deckGridCurrent();
        DECK_GRID.drag = {
          axis, idx, usable: 1000,
          base: { cols: g.cols.slice(), rows: g.rows.slice() },
          startX: 0, startY: 0
        };
        deckGridDragApply(axis === 'col' ? { clientX: deltaPx, clientY: 0 } : { clientX: 0, clientY: deltaPx });
        DECK_GRID.drag = null;
        deckGridPersist();
        return deckGridCurrent();
      },
      gridReset: () => { deckGridReset(); return deckGridCurrent(); },
      toggleGridHandles: (on) => deckToggleGridHandles(on),
      snap: (m) => deckSnapWindow(m),
      windowBounds: () => deckGetBounds(),
      state: () => deckStateSnapshot(),
      secondWindow: (m) => deckOpenSecondWindow(m),
      remote: (cmd) => deckHandleRemoteCmd(cmd),
      sleep: (m) => deckSetSleep(m),
      sleepUntil: () => DECK25.sleepUntil || 0,
      pipFollowState: () => !!DECK25.pipFollow,
      setPipFollow: (on, chat) => deckSetPipFollow(on, chat),
      miniState: () => !!DECK25.isMini,
      popupActionRow: () => !!document.querySelector('.slot-popup [data-deck-actions="1"]'),
      slotChromeCount: (i) => {
        const fr = frames[i];
        return fr ? fr.querySelectorAll('.swap-slot-btn, .theater-slot-btn').length : 0;
      },
      slots: () => slots.map(s => s ? { muted: !!s.muted, solo: !!s.solo, kind: s.kind || '', label: s.label || '' } : null),
      effectiveMuted: (i) => { try { return !!effectiveMuted(i); } catch (e) { return null; } },
      toggleMuteAll: () => { toggleMuteAll(); return slots.map(s => s ? !!s.muted : null); },
      slotStatsText: (i) => { try { const r = deckSlotStatsText(i); return r ? r.text : null; } catch (e) { return null; } },
      slotStatsSet: (i, obj) => {
        try {
          const s = slots[i];
          if (!s) return null;
          deckViewStats[s.url] = Object.assign({ views: null, viewers: null, live: false, at: Date.now() }, obj || {});
          deckSlotStatsPaint();
          const el = document.querySelector('.screen-frame[data-slot="' + i + '"] .slot-stats');
          return el ? { text: el.textContent, shown: el.classList.contains('show'), live: el.classList.contains('live') } : null;
        } catch (e) { return null; }
      },
      slotStatsFetch: (i) => deckSlotStatsFetch(i),
      chaptersRefresh: (i) => deckChaptersRefresh(i),
      chapterCount: (i) => {
        const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
        return fr ? fr.querySelectorAll('.deck-chapters').length : -1;
      },
      setSlotVideoId: (i, id) => { try { if (slots[i] && slots[i].parsed) { slots[i].parsed.id = id; return true; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:368', e); } return false; },
      ytInfoDelivery: (i, info) => {
        try {
          const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
          const iframe = fr && fr.querySelector('iframe');
          if (!iframe) return false;
          const evt = new MessageEvent('message', { data: JSON.stringify({ event: 'infoDelivery', info: info }) });
          Object.defineProperty(evt, 'source', { value: iframe.contentWindow });
          window.dispatchEvent(evt);
          return true;
        } catch (e) { return false; }
      },
      fullscreenFrame: async (i, exit) => {
        try {
          const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
          if (!fr) return { ok: false, err: 'no frame' };
          if (exit) { for (let k = 0; k < 3 && document.fullscreenElement; k++) { try { await document.exitFullscreen(); } catch (err) { break; } } return { ok: !document.fullscreenElement }; }
          const p = fr.requestFullscreen();
          if (p && p.then) await p;
          await new Promise(r => setTimeout(r, 250));
          return { ok: !!document.fullscreenElement, enabled: document.fullscreenEnabled };
        } catch (e) { return { ok: false, err: String(e && e.message) }; }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:392', e); }
  // ——— Condensed video titles for RECENT + MEDIA QUEUE (no API key needed) ———
  // parseUrl() labels YouTube links as "YouTube · <videoId>" — this swaps those
  // bare-ID labels for the real video title (condensed), resolved key-free via
  // YouTube oEmbed through the main-process fetchText proxy (no CORS issues).
  // Titles are cached in localStorage so re-renders are instant after first hit.
  const TITLE_KEY = 'deck_yt_titles_v1';
  let titleCache = {};
  try { const s = localStorage.getItem(TITLE_KEY); if (s) titleCache = JSON.parse(s) || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:400', e); }
  function saveTitleCache() {
    try {
      const keys = Object.keys(titleCache);
      if (keys.length > 400) keys.slice(0, keys.length - 400).forEach(k => delete titleCache[k]);
      localStorage.setItem(TITLE_KEY, JSON.stringify(titleCache));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:406', e); }
  }
  function condenseTitle(t, max) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    max = max || 42;
    if (t.length <= max) return t;
    return t.slice(0, max - 1).trimEnd() + '…';
  }
  function ytIdOf(item) {
    try {
      if (item && item.id && /^[A-Za-z0-9_-]{6,}$/.test(item.id)) return item.id;
      const p = parseUrl(item.url || '');
      if (p && p.kind === 'youtube' && p.id) return p.id;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:419', e); }
    return null;
  }
  function isBareIdLabel(item) {
    const l = String((item && item.label) || '');
    if (/^YouTube\s*·\s*[A-Za-z0-9_-]{6,}$/.test(l)) return true;
    if (/^youtu\.be\/[A-Za-z0-9_-]{6,}/.test(l)) return true;
    if (/^YouTube\s*·\s*UC[A-Za-z0-9_-]{6,}/.test(l)) return true;
    return false;
  }
  function displayTitle(item) {
    const vid = ytIdOf(item);
    if (vid && titleCache[vid]) return condenseTitle(titleCache[vid]);
    // Platform-aware labels: channels and Kick/Twitch never resolve through
    // oEmbed, so use cached names or a prettified form instead of bare URLs.
    try {
      const p = parseUrl(item.url || '');
      if (p) {
        if (p.kind === 'youtube-channel') {
          const ck = 'ch:' + (p.channelId || p.handle || p.legacy || '');
          if (ck && titleCache[ck]) return condenseTitle(titleCache[ck]);
        } else if (p.kind === 'kick' && p.channel) {
          const kk = 'kick:' + String(p.channel).toLowerCase();
          if (titleCache[kk]) return condenseTitle(titleCache[kk]);
          if (!item.label || /^kick\.com\//i.test(item.label)) return condenseTitle('Kick · ' + p.channel);
        } else if (p.kind === 'kick-vod') {
          try {
            const h = kickHlsCache[p.video];
            if (h && h.title) return condenseTitle('Kick VOD · ' + h.title);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:448', e); }
          if (!item.label || /^kick vod · [0-9a-f]{6,8}$/i.test(item.label)) {
            let ch = null;
            try { ch = kickChannelFromUrl(item.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:451', e); }
            return condenseTitle('Kick VOD · ' + (ch || String(p.video || '').slice(0, 8)));
          }
        } else if (p.kind === 'twitch' && p.channel) {
          // Like Kick: a name the user saved wins; only bare links/logins get the prettified form.
          if (!item.label || /^(?:https?:\/\/)?(?:www\.)?twitch\.tv\//i.test(item.label) || item.label.toLowerCase() === String(p.channel).toLowerCase()) return condenseTitle('Twitch · ' + p.channel);
        } else if (p.kind === 'twitch-vod') {
          if (!item.label || /^(?:https?:\/\/)?(?:www\.)?twitch\.tv\//i.test(item.label) || /^twitch vod · \w+$/i.test(item.label)) return condenseTitle('Twitch VOD · ' + String(p.video || '').slice(0, 12));
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:461', e); }
    if (item && item.label && !isBareIdLabel(item)) return condenseTitle(item.label);
    if (vid && titleCache[vid + '|author']) return condenseTitle(titleCache[vid]);
    return condenseTitle((item && item.label) || (item && item.url) || 'video');
  }
  // Human label for ANY user-facing text: never a raw video id, channel id
  // or URL unless there is genuinely nothing else (local file paths keep
  // their names — they are meaningful, not opaque ids).
  function deckFriendlyLabel(url, label) {
    let t = '';
    try { t = deckBestLabel(url, label || ''); } catch (e) { t = label || ''; }
    try {
      if (t && !isBareIdLabel({ label: t }) && !/^https?:\/\//i.test(t)) return condenseTitle(t, 60);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:474', e); }
    try {
      const p = parseUrl(url || '');
      if (p) {
        if (p.kind === 'youtube') return 'YouTube video';
        if (p.kind === 'youtube-channel') return 'YouTube channel';
        if (p.kind === 'twitch-vod') return 'Twitch VOD';
        if (p.kind === 'twitch') return 'Twitch · ' + (p.channel || 'stream');
        if (p.kind === 'kick-vod') return 'Kick VOD';
        if (p.kind === 'kick') return 'Kick · ' + (p.channel || 'stream');
        if (p.kind === 'spotify') return 'Spotify track';
        if (p.kind === 'twitch-clip') return 'Twitch clip';
        if (p.kind === 'website') return (typeof deckWebsiteLabel === 'function' ? deckWebsiteLabel(url) : (p.label || url));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:487', e); }
    if (/^https?:\/\//i.test(String(url || '')) && typeof deckWebsiteLabel === 'function') return deckWebsiteLabel(url);
    return 'video';
  }
  function fullTitle(item) {
    const vid = ytIdOf(item);
    if (vid && titleCache[vid]) return titleCache[vid];
    try {
      const p = parseUrl(item.url || '');
      if (p && p.kind === 'youtube-channel') {
        const ck = 'ch:' + (p.channelId || p.handle || p.legacy || '');
        if (ck && titleCache[ck]) return titleCache[ck];
      }
      if (p && p.kind === 'kick' && p.channel) {
        const kk = 'kick:' + String(p.channel).toLowerCase();
        if (titleCache[kk]) return titleCache[kk];
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:503', e); }
    return (item && item.label) || (item && item.url) || '';
  }
  const titleInflight = {};
  const titleRetryAt = {};
  // Freshness for volatile entries (Kick live titles change per stream).
  const titleCacheTime = {};
  function titleStale(key, ms) {
    try { return Date.now() - (titleCacheTime[key] || 0) > ms; } catch (e) { return true; }
  }
  async function fetchYtTitle(vid) {
    if (!vid || titleCache[vid] || titleInflight[vid]) return titleCache[vid] || null;
    titleInflight[vid] = true;
    try {
      const oembed = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + vid);
      let title = null;
      if (window.deck && window.deck.fetchText) {
        const r = await window.deck.fetchText(oembed);
        if (r && r.ok !== false && r.text) {
          try { title = JSON.parse(r.text).title || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:521', e); }
        }
      }
      if (!title) {
        try {
          const res = await fetch(oembed, { headers: { Accept: 'application/json' } });
          if (res.ok) title = (await res.json()).title || null;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:528', e); }
      }
      if (title) {
        titleCache[vid] = String(title).replace(/\s+/g, ' ').trim().slice(0, 120);
        saveTitleCache();
        return titleCache[vid];
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:535', e); }
    finally { delete titleInflight[vid]; }
    return null;
  }
  let titleEnrichTimer = null;
  let titleEnriching = false;
  // YouTube channel display name, key-free via the channel page title.
  async function fetchYtChannelName(parsed) {
    const key = 'ch:' + ((parsed && (parsed.channelId || parsed.handle || parsed.legacy)) || '');
    if (!parsed || !key || titleCache[key] || titleInflight[key]) return titleCache[key] || null;
    titleInflight[key] = true;
    try {
      let pageUrl = null;
      if (parsed.channelId) pageUrl = 'https://www.youtube.com/channel/' + parsed.channelId;
      else if (parsed.handle) pageUrl = 'https://www.youtube.com/@' + parsed.handle;
      else if (parsed.legacy) pageUrl = 'https://www.youtube.com/user/' + parsed.legacy;
      if (pageUrl && window.deck && window.deck.fetchText) {
        const r = await window.deck.fetchText(pageUrl);
        const html = r && (r.text || '');
        if (html) {
          let name = (html.match(/<title>([^<]{1,120})<\/title>/) || [])[1] || null;
          if (name) name = String(name).replace(/\s*-\s*YouTube\s*$/, '').trim();
          if (!name) name = (html.match(/"author":"([^"]{1,80})"/) || [])[1] || null;
          if (name) {
            titleCache[key] = String(name).replace(/\s+/g, ' ').trim().slice(0, 80);
            saveTitleCache();
            return titleCache[key];
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:565', e); }
    finally { delete titleInflight[key]; }
    return null;
  }
  // Kick channel label: live session title when live, else the channel name.
  async function fetchKickLabel(channel) {
    const key = 'kick:' + String(channel || '').toLowerCase();
    if (!channel) return null;
    if (titleCache[key] && !titleStale(key, 10 * 60 * 1000)) return titleCache[key];
    if (titleInflight[key]) return titleCache[key] || null;
    titleInflight[key] = true;
    try {
      if (window.deck && window.deck.fetchJson) {
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(channel));
        const d = res && res.data ? res.data : null;
        if (d) {
          const ls = d.livestream || null;
          const uname = (d.user && d.user.username) || d.slug || channel;
          let label = 'Kick · ' + uname;
          if (ls && ls.session_title) label = String(ls.session_title).replace(/\s+/g, ' ').trim().slice(0, 80);
          else if (ls) label = 'Kick · ' + uname + ' (live)';
          titleCache[key] = label;
          titleCacheTime[key] = Date.now();
          saveTitleCache();
          return label;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:592', e); }
    finally { delete titleInflight[key]; }
    return null;
  }
  function scheduleTitleEnrich() {
    clearTimeout(titleEnrichTimer);
    titleEnrichTimer = setTimeout(enrichTitles, 300);
  }
  async function enrichTitles() {
    if (titleEnriching) return;
    titleEnriching = true;
    try {
      const jobs = [];
      const byKey = new Map();
      const addJob = (key, job) => {
        if (titleInflight[key] || Date.now() < (titleRetryAt[key] || 0)) return;
        const existing = byKey.get(key);
        if (existing) { existing.apply.push(job.apply); return; }
        const entry = { ...job, key, apply: [job.apply] };
        byKey.set(key, entry); jobs.push(entry);
      };
      const label = (it, t) => { if (it.label === t) return false; it.label = t; return true; };
      try {
        const lists = [ytQueue || [], recent || []];
        lists.forEach(lst => lst.forEach(it => {
          let p = null;
          try { p = parseUrl(it.url || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:609', e); }
          const isChan = !!(p && p.kind === 'youtube-channel');
          const vid = isChan ? null : ytIdOf(it);
          if (vid && !titleCache[vid]) addJob(vid, { vid, apply: (t) => isBareIdLabel(it) && label(it, t) });
          if (p && p.kind === 'youtube-channel') {
            const ck = 'ch:' + (p.channelId || p.handle || p.legacy || '');
            if (ck && !titleCache[ck]) addJob(ck, { fetch: () => fetchYtChannelName(p), apply: (t) => label(it, t) });
          } else if (p && p.kind === 'kick' && p.channel) {
            const kk = 'kick:' + String(p.channel).toLowerCase();
            if (!titleCache[kk] || titleStale(kk, 10 * 60 * 1000)) addJob(kk, { fetch: () => fetchKickLabel(p.channel), apply: (t) => label(it, t) });
          }
        }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:621', e); }
      if (!jobs.length) return;
      // Small batches so a long queue can't flood the network.
      const batch = jobs.slice(0, 6);
      let changed = false;
      await Promise.all(batch.map(async (j) => {
        const before = titleCache[j.key];
        const t = j.fetch ? await j.fetch() : await fetchYtTitle(j.vid);
        if (!t) { titleRetryAt[j.key] = Date.now() + 60000; return; }
        delete titleRetryAt[j.key];
        if (before !== titleCache[j.key]) changed = true;
        for (const apply of j.apply) {
          try { if (apply(t)) changed = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:628', e); }
        }
      }));
      if (changed) {
        try { saveQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:631', e); }
        try { saveRecent(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:632', e); }
        // Outermost renderers (looked up at call time): keeps queue
        // drag/click handlers and chip enrichment intact after backfill.
        // Terminates: cache is filled, so the scheduled re-run finds no jobs.
        try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:636', e); }
        try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:637', e); }
        try { deckRefreshMixerIfOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:638', e); }
      }
      if (jobs.length > batch.length) scheduleTitleEnrich();
    } finally {
      titleEnriching = false;
    }
  }
  // Wrap the final renderers so rows/chips show condensed titles + full tooltip,
  // then lazily backfill any missing titles.

  deckHook('renderQueue', '22-boot-titles-queue-to-slots-__renderQueueTitles', function(next, args) { const __renderQueueTitles = function() { return next(Array.from(arguments)); }; return (function() {
    __renderQueueTitles();
    try {
      const rows = deckQueueRows();
      rows.forEach((row, idx) => {
        const item = ytQueue[idx];
        if (!item) return;
        const lab = row.querySelector('.q-label');
        if (lab) {
          // Keep the badge + title-span structure so the title can ellipsize.
          const keep = lab.querySelector(':scope > .live-badge.on');
          lab.textContent = '';
          if (keep) lab.appendChild(keep);
          const sp = document.createElement('span');
          sp.className = 'q-title';
          sp.textContent = (idx + 1) + '. ' + displayTitle(item);
          lab.appendChild(sp);
          lab.title = fullTitle(item) + '\n' + deckShortUrl(item.url || '');
        }
        row.title = (fullTitle(item) || '') + '\n' + deckShortUrl(item.url || '');
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:669', e); }
    scheduleTitleEnrich();
  }).apply(this, args); }, { order: deckWrapperOrder() });
  const __renderChipsTitles = renderChips;
  renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return;
    __renderChipsTitles();
    try {
      const list = recent.filter(item => {
        try { return matchesQuery(item.label) || matchesQuery(item.url); } catch (e) { return true; }
      }).slice(0, 6);
      chips.querySelectorAll('.chip').forEach((chip, idx) => {
        const item = deckRecentItemOf(chip, idx) || list[idx];
        if (!item) return;
        if (item.url) chip.dataset.url = item.url;
        const lab = chip.querySelector('.label');
        if (lab) {
          lab.textContent = displayTitle(item);
          chip.title = fullTitle(item) + '\n' + deckShortUrl(item.url || '');
          lab.title = fullTitle(item);
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:690', e); }
    scheduleTitleEnrich();
  };
  try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:693', e); }
  try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:694', e); }

  // ——— Queue → slots: click label plays to active slot, drag row onto a slot ———
  // Frames already accept favorite drops + slot swaps (first drop handler);
  // this second handler accepts queue items, recent chips and plain-URL text.
  // (stopPropagation in the first handler does not block same-element listeners,
  // so this handler defers to it via defaultPrevented: the first handler owns
  // every slot drop and confirms before replacing. Loading here as well is
  // what used to replace the slot before the user answered Replace.)
  function deckUrlFromDrop(e) {
    try {
      const dt = e.dataTransfer;
      // Favorite drops + slot swaps are owned by the first frame handler.
      if (dt.getData('application/x-deck-fav')) return null;
      if (dt.getData('application/x-deck-slot')) return null;
      const q = dt.getData('application/x-deck-queue') || '';
      if (q) return q;
      const r = dt.getData('application/x-deck-recent') || '';
      if (r) return r;
      // Plain text may be a URL (favorites/recent also set text/plain, but
      // those carry x-deck-fav / x-deck-recent which we handled above).
      const t = dt.getData('text/plain') || '';
      if (t && !t.startsWith('slot:') && /^https?:\/\//i.test(t.trim())) return t.trim();
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:717', err); }
    return null;
  }
  try {
    frames.forEach((f) => {
      f.addEventListener('drop', (e) => {
        // Owned by the first frame handler (confirm-before-replace): it ran
        // first on this same element and already preventDefaulted.
        if (e.defaultPrevented) return;
        const to = +f.getAttribute('data-slot');
        if (to >= layoutCount) return;
        // Queue rows carry their exact index: play the entry itself in the
        // target slot. This covers local files (blob: URLs, file paths)
        // that loadUrl could never resolve, with no URL guessing.
        try {
          const qi = parseInt((e.dataTransfer && e.dataTransfer.getData('application/x-deck-queue-idx')) || '', 10);
          if (isFinite(qi) && ytQueue[qi]) {
            e.preventDefault();
            setActiveSlot(to);
            playQueueIndex(qi);
            return;
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:739', err); }
        const u = deckUrlFromDrop(e);
        if (u) {
          e.preventDefault();
          // Local queue items (blob: URLs, file paths) can't loadUrl — play
          // the queue entry itself in the target slot instead.
          try {
            const qi = (typeof ytQueue !== 'undefined' ? ytQueue.findIndex(q => q && q.url === u) : -1);
            const qit = qi >= 0 ? ytQueue[qi] : null;
            if (qit && (qit.blobUrl || (qit.kind && String(qit.kind).indexOf('local') === 0))) {
              setActiveSlot(to);
              playQueueIndex(qi);
              return;
            }
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:753', err); }
          setActiveSlot(to);
          loadUrl(u, to);
        }
      });
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:759', e); }

  deckHook('renderQueue', '22-boot-titles-queue-to-slots-__renderQueueDD', function(next, args) { const __renderQueueDD = function() { return next(Array.from(arguments)); }; return (function() {
    __renderQueueDD();
    try {
      deckQueueRows().forEach((row, idx) => {
        const item = ytQueue[idx];
        if (!item || !item.url) return;
        row.draggable = true;
        row.dataset.url = item.url;
        row.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('application/x-deck-queue', item.url);
          e.dataTransfer.setData('application/x-deck-queue-idx', String(idx));
          e.dataTransfer.setData('text/plain', item.url);
          e.dataTransfer.effectAllowed = 'copy';
        });
        const lab = row.querySelector('.q-label');
        if (lab && !lab.dataset.qplay) {
          lab.dataset.qplay = '1';
          lab.title = (fullTitle(item) || '') + '\n' + deckShortUrl(item.url || '') + '\nClick: play in active slot · drag: drop onto a slot';
          lab.addEventListener('click', () => playQueueIndex(idx));
        }
        if (!row.querySelector('.q-copy')) {
          const cp = document.createElement('button');
          cp.type = 'button'; cp.className = 'q-copy'; cp.textContent = '⧉'; cp.title = 'Copy URL';
          cp.addEventListener('click', (e) => { e.stopPropagation(); deckCopyUrl(item.url, fullTitle(item)); });
          const rm = row.querySelectorAll('button')[1];
          if (rm) row.insertBefore(cp, rm);
          else row.appendChild(cp);
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:790', e); }
  }).apply(this, args); }, { order: deckWrapperOrder() });
  try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('22-boot-titles-queue-to-slots:792', e); }

