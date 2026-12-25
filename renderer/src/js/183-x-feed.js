  // ═══ X (Twitter) feed: the accounts you follow, inside Deck ═══
  // X has no free API for timelines, so Deck shows the real x.com, signed in
  // with your own account, on its own cookie jar (persist:deck-xfeed — main-
  // modules/x-feed.js). Two places:
  //   • an independent X panel beside stream chat. Chat refreshes, tab
  //     changes and visibility never replace or hide the timeline;
  //   • X pages as slots: x.com/home, a profile, a list, a search, or a post
  //     without video (status links with video keep the native player, 128).
  // Opens on Following (or For you / whatever X last showed). Links to things
  // Deck plays (YouTube, Twitch, Kick…) open in a slot; other links use
  // Deck's website view. Right-click a link for more choices.
  const XF_PART = 'persist:deck-xfeed';
  const XF_HOME = 'https://x.com/home';
  const XFD = { on: false, host: null, wv: null, path: '', signedIn: null, picked: false };
  const xfGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const xfPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:16', e); } };
  // Remember the X page and active timeline tab between closes/restarts.
  const XF_STATE_KEY = 'deck_xfeed_state_v1';
  function xfStoredState() {
    try {
      const s = JSON.parse(localStorage.getItem(XF_STATE_KEY) || 'null');
      return s && typeof s === 'object' ? s : null;
    } catch (e) { return null; }
  }
  function xfSaveState(patch) {
    try {
      const prev = xfStoredState() || {};
      const next = Object.assign(prev, patch || {});
      if (!next.url) return;
      localStorage.setItem(XF_STATE_KEY, JSON.stringify({ url: String(next.url), tab: String(next.tab || ''), y: Math.max(0, Number(next.y) || 0), at: Date.now() }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:state', e); }
  }
  function xfClearState() { try { localStorage.removeItem(XF_STATE_KEY); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:state', e); } }
  function xfButtonEnabled() { return xfGet('deck_xfeed_tab', '1') !== '0'; }
  function xfMode() { const m = xfGet('deck_xfeed_mode', 'following'); return m === 'foryou' || m === 'keep' ? m : 'following'; }
  function xfCompact() { return xfGet('deck_xfeed_compact', '1') !== '0'; }
  function xfIsXUrl(u) { try { const url = new URL(u); return url.protocol === 'https:' && !url.username && !url.password && !url.port && /^(?:[a-z0-9-]+\.)?(?:x|twitter)\.com$/i.test(url.hostname); } catch (e) { return false; } }
  // Kinds Deck plays well enough to take a link out of X for.
  const XF_PLAYABLE = /^(youtube|youtube-channel|youtube-playlist|youtube-shorts|youtube-clip|twitch|twitch-vod|twitch-clip|kick|kick-vod|kick-clip|rumble|rumble-channel|vimeo|dailymotion|soundcloud|tiktok|spotify|streamable|bilibili|bilibili-live|niconico|niconico-live|x|direct|hls|dash)$/;
  function xfPlayable(url) {
    try { const p = parseUrl(url); return !!(p && p.kind && XF_PLAYABLE.test(p.kind)); } catch (e) { return false; }
  }

  // ——— What runs inside the X page ———
  function xfCss(where) {
    const wide = where === 'slot';
    return 'header[role="banner"]{display:none!important}' +
      '[data-testid="sidebarColumn"],[data-testid="DMDrawer"],[data-testid="GrokDrawer"]{display:none!important}' +
      'main[role="main"]{align-items:' + (wide ? 'center' : 'stretch') + '!important}' +
      'main[role="main"]>div{width:100%!important;max-width:none!important}' +
      'main[role="main"]>div>div{max-width:none!important;justify-content:' + (wide ? 'center' : 'flex-start') + '!important}' +
      '[data-testid="primaryColumn"]{max-width:' + (wide ? '760px' : 'none') + '!important;width:100%!important;' + (wide ? '' : 'border-left:0!important;border-right:0!important;') + '}';
  }
  // Pick the Following / For you tab on x.com/home (by label in common
  // languages, else by position: For you is first, Following second).
  function xfPickJs(want) {
    const rx = want === 'foryou' ? '/^(for you|pour vous|para ti|para você|für dich|per te|voor jou|おすすめ|추천|для вас)$/i'
      : '/^(following|abonnements|siguiendo|seguindo|folge ich|gefolgt|seguiti|volgend|フォロー中|팔로잉|читаемые)$/i';
    return '(() => { if (!/^\\/home\\/?$/.test(location.pathname)) return "not-home";' +
      'const tabs = Array.from(document.querySelectorAll(\'[role="tablist"] [role="tab"]\'));' +
      'if (tabs.length < 2) return "wait";' +
      'let t = tabs.find(x => ' + rx + '.test((x.textContent || "").trim())) || tabs[' + (want === 'foryou' ? 0 : 1) + '];' +
      'if (t.getAttribute("aria-selected") === "true") return "already";' +
      't.click(); return "clicked"; })()';
  }
  const XF_STATE_JS = '(() => ({ path: location.pathname, title: document.title,' +
    ' signedIn: !!document.querySelector(\'[data-testid="SideNav_AccountSwitcher_Button"],[data-testid="AppTabBar_Profile_Link"],[data-testid="DashButton_ProfileIcon_Link"],[data-testid="SideNav_NewTweet_Button"],[data-testid="AppTabBar_Home_Link"]\'),' +
    ' loginWall: !!document.querySelector(\'[data-testid="loginButton"],[data-testid="login"],a[href="/login"],a[href="/i/flow/login"]\') }))()';
  async function xfState(wv) {
    try { return await wv.executeJavaScript(XF_STATE_JS); } catch (e) { return null; }
  }
  // X builds its tabs after load: retry for a few seconds.
  async function xfPick(wv, want) {
    for (let k = 0; k < 24; k++) {
      let r = 'wait';
      try { r = await wv.executeJavaScript(xfPickJs(want)); } catch (e) { r = 'wait'; }
      if (r === 'clicked' || r === 'already' || r === 'not-home') return r;
      await new Promise(res => setTimeout(res, 500));
      if (!wv.isConnected) return 'gone';
    }
    return 'timeout';
  }

  // Select a remembered home tab by its visible label (NFL, Following, For you,
  // a pinned list, …), not just the two default tabs.
  async function xfPickLabel(wv, label) {
    const want = String(label || '').trim();
    if (!want) return 'none';
    for (let k = 0; k < 24; k++) {
      let r = 'wait';
      try {
        r = await wv.executeJavaScript('(() => { const want = ' + JSON.stringify(want.toLowerCase()) + '; const t = Array.from(document.querySelectorAll(\'[role="tablist"] [role="tab"]\')); const x = t.find(n => (n.textContent || "").trim().toLowerCase() === want); if (!x) return "wait"; if (x.getAttribute("aria-selected") === "true") return "already"; x.click(); return "clicked"; })()');
      } catch (e) { r = 'wait'; }
      if (r === 'clicked' || r === 'already' || r === 'not-home') return r;
      await new Promise(res => setTimeout(res, 500));
      if (!wv.isConnected) return 'gone';
    }
    return 'timeout';
  }
  async function xfSaveCurrent() {
    const wv = XFD.wv;
    if (!wv || !wv.isConnected) return;
    try {
      const s = await wv.executeJavaScript('(() => { const t = Array.from(document.querySelectorAll(\'[role="tablist"] [role="tab"]\')); const a = t.find(n => n.getAttribute("aria-selected") === "true"); return { url: location.href, tab: a ? (a.textContent || "").trim() : "", y: window.scrollY || 0 }; })()');
      if (!s || !s.url) return;
      if (XFD.wv !== wv || !wv.isConnected || wv.getURL() !== s.url) return;
      const key = s.url + '|' + s.tab + '|' + Math.round((s.y || 0) / 100);
      if (key === XFD.saveKey) return;
      XFD.saveKey = key;
      xfSaveState(s);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:state', e); }
  }
  // Tab switches and scrolling are client-side; a light poll keeps the saved
  // filter state fresh even if Deck quits without closing the pane first.
  setInterval(() => {
    if (!document.hidden && XFD.on && XFD.wv && XFD.wv.isConnected) xfSaveCurrent();
  }, 5000);
  function xfWebview(url, where) {
    const wv = document.createElement('webview');
    wv.setAttribute('partition', XF_PART);
    wv.setAttribute('allowpopups', 'true');
    wv.setAttribute('allowfullscreen', 'true');
    wv.className = 'xf-view xf-' + where;
    wv.dataset.xfeed = where;
    wv.addEventListener('ipc-message', e => {
      if (e.channel === 'deck-x-images') xfImageOpen(wv, e.args && e.args[0]);
      if (e.channel === 'deck-x-command' && where === 'panel' && XFD.wv === wv) {
        const action = e.args && e.args[0];
        if (action === 'back' || action === 'forward') xfAction(action);
        else xfToolsAction(action);
      }
    });
    wv.setAttribute('src', url || XF_HOME);
    let cssKey = null;
    wv.addEventListener('dom-ready', async () => {
      xfToolsReady(wv, where);
      xfApplyTheme(wv);
      try {
        if (cssKey) { try { await wv.removeInsertedCSS(cssKey); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:79', e); } cssKey = null; }
        if (xfCompact()) cssKey = await wv.insertCSS(xfCss(where));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:81', e); }
      // Restore the remembered X page/tab before the configured default tab.
      try {
        const home = /\/home\/?$/.test(wv.getURL());
        const saved = where === 'panel' ? XFD.restore : null;
        if (saved) {
          if (home && saved.tab) {
            const picked = await xfPickLabel(wv, saved.tab);
            if (picked === 'clicked' || picked === 'already') wv._xfPicked = true;
          }
          if (saved.y > 0) {
            try { await wv.executeJavaScript('window.scrollTo(0,' + Math.max(0, Math.min(1000000, Math.round(saved.y))) + ')'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:state', e); }
          }
          XFD.restore = null;
        }
        XFD.restoring = false;
        if (!wv._xfPicked && xfMode() !== 'keep' && home) {
          wv._xfPicked = true;
          await xfPick(wv, xfMode());
        }
      } catch (e) { XFD.restoring = false; if (typeof deckWarn === 'function') deckWarn('183-x-feed:89', e); }
      try { if (where === 'panel') xfPanelSync(); else { const si = typeof deckWebSlotOfEl === 'function' ? deckWebSlotOfEl(wv) : -1; if (si >= 0 && typeof effectiveMuted === 'function') wv.setAudioMuted(!!effectiveMuted(si)); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:82', e); }
    });
    wv.addEventListener('render-process-gone', () => {
      try {
        if (where === 'panel' && XFD.wv === wv) { wv._xfFailed = true; xfFeedback('X stopped unexpectedly. Retry to reload.', true); }
        else { const si = typeof deckWebSlotOfEl === 'function' ? deckWebSlotOfEl(wv) : -1; if (si >= 0 && typeof wdMarkProblem === 'function') wdMarkProblem(si, 'X stopped unexpectedly'); }
      } catch (_e) { deckDebugCatch('183-x-feed', _e); }
    });
    const nav = () => { try { if (where === 'panel') xfPanelSync(); else xfSlotAlive(wv); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:91', e); } };
    wv.addEventListener('did-navigate', nav);
    wv.addEventListener('did-navigate-in-page', nav);
    wv.addEventListener('did-finish-load', nav);
    if (where === 'panel') {
      wv.addEventListener('did-start-navigation', e => {
        if (e.isMainFrame === false || XFD.wv !== wv) return;
        wv._xfFailed = false;
        xfFindClose(false); xfFeedback('Loading X…');
      });
      wv.addEventListener('did-finish-load', () => { if (XFD.wv === wv && !wv._xfFailed) xfFeedback(''); });
      wv.addEventListener('did-fail-load', e => {
        if (e.isMainFrame === false || e.errorCode === -3 || XFD.wv !== wv) return;
        wv._xfFailed = true;
        xfFeedback('X could not load this page. Check your connection and retry.', true);
      });
      wv.addEventListener('found-in-page', e => {
        const result = e.result;
        if (XF_TOOLS.findGuest !== wv || !result || result.requestId !== wv._xfFindRequestId) return;
        clearTimeout(XF_TOOLS.findTimer);
        const label = XFD.host?.querySelector('[data-xf-find-result]');
        if (label) label.textContent = result.matches ? result.activeMatchOrdinal + ' / ' + result.matches : 'No matches';
      });
    }
    return wv;
  }
  function xfSlotAlive(wv) {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) if (screens[i] && screens[i].contains(wv)) { if (typeof wdAlive === 'function') wdAlive(i); return i; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:100', e); }
    return -1;
  }

  // ——— Independent feed panel ———
  function xfOwnWindow() { return new URLSearchParams(location.search).get('panel') === 'xfeed'; }
  function xfMainWindow() { return typeof deckSessionMainWindow === 'function' && deckSessionMainWindow(); }
  // 420px is the smallest docked width that does not clip X's post actions
  // (the old 360 default did). Existing profiles in the old clipped range
  // migrate once; a width chosen after that (even a narrow one) is kept.
  const XF_DEFAULT_W = 420;
  try {
    if (!xfGet('deck_xfeed_width_v2', '')) {
      const old = Number(xfGet('deck_xfeed_width', ''));
      if (!Number.isFinite(old) || old < 400) xfPut('deck_xfeed_width', String(XF_DEFAULT_W));
      xfPut('deck_xfeed_width_v2', '1');
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:width-migrate', e); }
  function xfWidth() {
    const w = Number(xfGet('deck_xfeed_width', String(XF_DEFAULT_W)));
    return Math.min(DECK_PANEL_W_CAP, Math.max(260, Number.isFinite(w) ? w : XF_DEFAULT_W));
  }
  function xfApplyWidth() {
    document.documentElement.style.setProperty('--xf-width', xfWidth() + 'px');
    const grip = document.getElementById('xFeedResizer');
    if (grip) grip.setAttribute('aria-valuenow', String(Math.round(xfWidth())));
    try { dockSchedule(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:112', e); }
  }
  function xfResizeWire(grip) {
    let drag = null;
    const set = value => { xfPut('deck_xfeed_width', Math.round(Math.max(260, Math.min(DECK_PANEL_W_CAP, value)))); xfApplyWidth(); };
    const end = () => {
      if (!drag) return;
      drag = null; document.body.classList.remove('xf-resizing', 'dk-dragging');
      try { persistLayoutCrash(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:121', e); }
    };
    window.DeckDragControls.bind(grip, { start: e => {
      e.preventDefault();
      const width = XFD.host.getBoundingClientRect().width;
      drag = { id:e.pointerId, x:e.clientX, width, max:deckPanelMaxW(width), dir:stage.classList.contains('snap-chat-left') ? -1 : 1 };
      document.body.classList.add('xf-resizing', 'dk-dragging');
    }, move: (_context,e) => {
      if (!drag) return;
      set(Math.min(drag.max, drag.width + drag.dir * (drag.x - e.clientX)));
    }, end });
    grip.addEventListener('dblclick', () => { set(XF_DEFAULT_W); try { persistLayoutCrash(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:137', e); } });
    grip.addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight','Home'].includes(e.key)) return;
      e.preventDefault();
      const dir = stage.classList.contains('snap-chat-left') ? -1 : 1;
      set(e.key === 'Home' ? XF_DEFAULT_W : Math.min(deckPanelMaxW(xfWidth()), xfWidth() + (e.key === 'ArrowLeft' ? 20 : -20) * dir));
      try { persistLayoutCrash(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:143', err); }
    });
  }
  function xfVisibility(save = true) {
    if (XFD.host) XFD.host.hidden = !XFD.on;
    const grip = document.getElementById('xFeedResizer');
    if (grip) grip.hidden = !XFD.on;
    const toggle = document.getElementById('xFeedToggle');
    if (toggle) {
      toggle.hidden = !xfButtonEnabled();
      toggle.classList.toggle('active', XFD.on);
      toggle.setAttribute('aria-pressed', String(XFD.on));
      toggle.title = XFD.on ? 'Hide X feed (keep your place)' : 'Show X feed beside chat';
    }
    if (save && xfMainWindow()) xfPut('deck_xfeed_visible', XFD.on ? '1' : '0');
    try { dockSchedule(); if (save) persistLayoutCrash(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:158', e); }
  }
  function xfBuildHost() {
    if (XFD.host && XFD.host.isConnected) return XFD.host;
    if (!stage) return null;
    const host = document.createElement('div');
    host.className = 'xf-host xf-panel';
    host.id = 'xFeedHost';
    host.hidden = true;
    host.setAttribute('role', 'region'); host.setAttribute('aria-label', 'X feed');
    host.innerHTML = '<div class="xf-header"><strong aria-label="X feed">'+deckIcon('twitter')+' <span aria-hidden="true">Feed</span></strong>' +
      '<button type="button" class="library-toggle slot-dock-btn" data-slot-dock="xfeed">Dock</button>' +
      '<button type="button" class="xf-btn" data-xf="expand" aria-pressed="false" title="Use the whole Deck window for X">Expand</button>' +
      '<button type="button" class="xf-btn xf-icon" data-xf="popout" title="Open X feed in its own window" aria-label="Pop out X feed">↗</button>' +
      '<button type="button" class="xf-btn xf-icon" data-xf="close" title="Close X feed" aria-label="Close X feed">×</button></div>' +
      '<div class="xf-bar" role="toolbar" aria-label="X feed navigation">' +
      '<button type="button" class="xf-btn" data-xf="following" title="Posts from accounts you follow, newest first">Following</button>' +
      '<button type="button" class="xf-btn" data-xf="foryou" title="X\'s recommended posts">For you</button>' +
      '<span class="xf-gap"></span>' +
      '<button type="button" class="xf-btn xf-icon" data-xf="tools-toggle" aria-label="Toggle X search and navigation tools" aria-expanded="false" title="Search &amp; Go to">⌕</button>' +
      '<button type="button" class="xf-btn" data-xf="theme" aria-label="Dark mode for X" aria-pressed="false">Dark</button>' +
      '<button type="button" class="xf-btn xf-icon" data-xf="back" title="Back" aria-label="Back">‹</button>' +
      '<button type="button" class="xf-btn xf-icon" data-xf="forward" title="Forward" aria-label="Forward">›</button>' +
      '<button type="button" class="xf-btn xf-icon" data-xf="refresh" title="Refresh (back to the top)" aria-label="Refresh">↻</button>' +
      '<button type="button" class="xf-btn" data-xf="slot" title="Open this page in a slot — a post with video plays in Deck\'s player">To slot</button>' +
      '<button type="button" class="xf-btn xf-icon" data-xf="more" title="More" aria-label="More X options" aria-haspopup="menu">⋯</button>' +
      '</div>' + xfToolsMarkup() +
      '<div class="xf-stage"><div class="xf-signin" hidden><span class="xf-x" aria-hidden="true">'+deckIcon('twitter')+'</span><b>See posts from the accounts you follow</b>' +
      '<button type="button" class="primary" data-xf-signin>Sign in to X</button>' +
      '<small>Opens X’s own sign-in page in a window. Deck keeps you signed in on this PC; your password only goes to x.com.</small>' +
      '<button type="button" class="pin-btn" data-xf-skip>Browse without signing in</button></div></div>';
    const grip = document.createElement('div'); grip.id = 'xFeedResizer'; grip.className = 'xf-resizer'; grip.hidden = true;
    grip.tabIndex = 0; grip.setAttribute('role', 'separator'); grip.setAttribute('aria-label', 'Resize X feed');
    grip.setAttribute('aria-controls', host.id); grip.setAttribute('aria-orientation', 'vertical'); grip.setAttribute('aria-valuemin', '260'); grip.setAttribute('aria-valuemax', String(DECK_PANEL_W_CAP));
    grip.title = 'Drag to resize X feed; arrow keys resize; double-click resets';
    stage.append(grip, host); xfResizeWire(grip);
    host.querySelector('[data-xf-signin]').addEventListener('click', () => { xfSignIn(); });
    host.querySelector('[data-xf-skip]').addEventListener('click', () => { XFD.skipSignin = true; xfPanelSync(); });
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-xf]');
      if (!b) return;
      xfAction(b.dataset.xf, b);
    });
    XFD.host = host;
    xfToolsWire(host);
    host.querySelector('[data-slot-dock]').addEventListener('click', () => dockToggle('xfeed'));
    xfApplyWidth();
    try { dockSyncButtons(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:201', e); }
    xfThemeSync();
    return host;
  }
  function xfLoad() {
    const host = xfBuildHost();
    if (!host) return null;
    const stage = host.querySelector('.xf-stage');
    if (XFD.wv && XFD.wv.isConnected) return XFD.wv;
    stage.querySelectorAll(':scope > webview, :scope > .xf-empty').forEach(n => n.remove());
    const requested = xfOwnWindow() ? new URLSearchParams(location.search).get('url') : '';
    const saved = !requested ? xfStoredState() : null;
    const start = requested && xfIsXUrl(requested) ? requested : (saved && saved.url && xfIsXUrl(saved.url) ? saved.url : XF_HOME);
    XFD.restore = saved ? { tab: saved.tab, y: saved.y } : null;
    XFD.restoring = !!XFD.restore;
    XFD.saveKey = null;
    XFD.wv = xfWebview(start, 'panel');
    stage.appendChild(XFD.wv);
    return XFD.wv;
  }
  function xfUnload() {
    xfFindClose(false);
    try { if (XFD.wv) XFD.wv.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:217', e); }
    XFD.wv = null; XFD.signedIn = null;
    const host = XFD.host;
    if (host) {
      const stage = host.querySelector('.xf-stage');
      stage.querySelectorAll(':scope > .xf-empty').forEach(n => n.remove());
      stage.insertAdjacentHTML('beforeend', '<div class="xf-empty"><p>X is unloaded to save memory.</p><button type="button" class="pin-btn" data-xf-load>Load X</button></div>');
      const b = host.querySelector('[data-xf-load]');
      if (b) b.addEventListener('click', () => { xfLoad(); xfPanelSync(); });
    }
    errorLine.textContent = 'X feed unloaded — choose Load X or reopen the feed to load it again.';
  }
  function xfPaintControls() {
    // Remove any legacy chat-tab copy without touching stream chat selection.
    document.querySelectorAll('#chatTabs [data-x-tab]').forEach(t => t.remove());
    const toggle = document.getElementById('xFeedToggle');
    if (toggle) toggle.hidden = !xfButtonEnabled();
  }
  function xfShow() {
    try {
      if (!xfButtonEnabled()) { xfPut('deck_xfeed_tab', '1'); }
      if (!xfBuildHost()) return false;
      if (!XFD.wv || !XFD.wv.isConnected) xfLoad();
      XFD.on = true;
      XFD.viewEpoch = (XFD.viewEpoch || 0) + 1;
      try { if (XFD.wv && typeof XFD.wv.setAudioMuted === 'function') XFD.wv.setAudioMuted(false); } catch (_e) { deckDebugCatch('183-x-feed', _e); }
      xfVisibility();
      xfPaintControls();
      xfPanelSync();
      return true;
    } catch (e) { return false; }
  }
  function xfHide() {
    xfFindClose(false); xfExpand(false);
    if (xfImageView && xfImageView.wv === XFD.wv) xfImageClose();
    try { if (XFD.wv && typeof XFD.wv.setAudioMuted === 'function') XFD.wv.setAudioMuted(true); } catch (_e) { deckDebugCatch('183-x-feed', _e); }
    try { xfSaveCurrent(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:state', e); }
    XFD.on = false;
    XFD.viewEpoch = (XFD.viewEpoch || 0) + 1;
    xfVisibility();
  }
  async function xfClose() {
    if (xfOwnWindow()) { try { await xfSaveCurrent(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:state', e); } window.close(); return; }
    const wv = XFD.wv;
    // Hide immediately so a close -> show sequence cannot reopen a pane that
    // is still waiting on the guest's state snapshot.
    xfHide();
    const epoch = XFD.viewEpoch;
    try { await xfSaveCurrent(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:state', e); }
    if (XFD.on || XFD.viewEpoch !== epoch || XFD.wv !== wv) return;
    // Release only this panel's guest and space. Chat and X slots stay open.
    try { if (wv) wv.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:257', e); }
    XFD.wv = null; XFD.restore = null;
    try { if (XFD.host) XFD.host.querySelectorAll('.xf-empty').forEach(n => n.remove()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:259', e); }
    xfMenuClose();
  }
  async function xfPopout() {
    if (xfOwnWindow()) return true;
    const guest = XFD.wv, epoch = XFD.viewEpoch;
    let url = XF_HOME;
    try { if (guest && guest.isConnected) url = guest.getURL(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:266', e); }
    const accepted = await deckOpenPanel('xfeed', { url });
    if (accepted && XFD.wv === guest && XFD.viewEpoch === epoch) xfClose();
    return accepted;
  }
  async function xfMoveToSlot() {
    const wv = XFD.wv;
    if (!wv || !wv.isConnected || XFD.moving) return false;
    let url;
    try { url = wv.getURL(); } catch (e) { return false; }
    const epoch = XFD.viewEpoch, token = {};
    XFD.moving = token;
    const button = XFD.host && XFD.host.querySelector('[data-xf="slot"]');
    if (button) button.disabled = true;
    try {
      const accepted = await xfToSlot(url);
      // A replacement prompt can remain open while another action closes or
      // navigates the pane. Never close a newer page when that prompt resolves.
      if (accepted && XFD.on && XFD.viewEpoch === epoch && XFD.wv === wv && wv.isConnected && wv.getURL() === url) xfClose();
      return accepted;
    } catch (e) { return false; }
    finally { if (XFD.moving === token) { XFD.moving = null; if (button) button.disabled = false; } }
  }
  async function xfPanelSync() {
    const request = XFD.syncRequest = (XFD.syncRequest || 0) + 1;
    try { const r = window.deck && window.deck.xFeedStatus ? await window.deck.xFeedStatus() : null; if (r && r.ok) XFD.signedIn = !!r.signedIn; } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:290', e); }
    if (request !== XFD.syncRequest) return;
    const wv = XFD.wv, host = XFD.host;
    const card = host && host.querySelector('.xf-signin');
    if (card) card.hidden = XFD.signedIn !== false || !!XFD.skipSignin || !(wv && wv.isConnected);
    xfSettingsState();
    if (!wv || !host || !wv.isConnected) return;
    const st = await xfState(wv);
    if (XFD.wv !== wv || !wv.isConnected || request !== XFD.syncRequest) return;
    if (!st) { xfSettingsState(); return; }
    XFD.path = st.path || '';
    const onHome = /^\/home\/?$/.test(XFD.path);
    host.querySelectorAll('[data-xf="following"], [data-xf="foryou"]').forEach(b => b.classList.remove('on'));
    let tab = '', scrollY = 0;
    if (onHome) {
      try {
        const s = await wv.executeJavaScript('(() => { const t = Array.from(document.querySelectorAll(\'[role="tablist"] [role="tab"]\')); const x = t.find(n => n.getAttribute("aria-selected") === "true"); return { i: t.indexOf(x), label: x ? (x.textContent || "").trim() : "", y: window.scrollY || 0 }; })()');
        tab = s && s.label || '';
        scrollY = s && s.y || 0;
        const b = host.querySelector(s && s.i === 0 ? '[data-xf="foryou"]' : s && s.i === 1 ? '[data-xf="following"]' : null);
        if (b) b.classList.add('on');
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:307', e); }
    } else {
      try { scrollY = await wv.executeJavaScript('window.scrollY || 0'); } catch (e) { scrollY = 0; }
    }
    if (XFD.wv !== wv || !wv.isConnected || request !== XFD.syncRequest) return;
    XFD.state = { url: wv.getURL(), tab, y: scrollY };
    if (!XFD.restoring) {
      XFD.saveKey = XFD.state.url + '|' + XFD.state.tab + '|' + Math.round((XFD.state.y || 0) / 100);
      xfSaveState(XFD.state);
    }
    const back = host.querySelector('[data-xf="back"]');
    if (XFD.wv !== wv || !wv.isConnected) return;
    if (back) { try { back.disabled = !(wv.canGoBack && wv.canGoBack()); } catch (e) { back.disabled = true; } }
    const forward = host.querySelector('[data-xf="forward"]');
    if (forward) { try { forward.disabled = !(wv.canGoForward && wv.canGoForward()); } catch (_) { forward.disabled = true; } }
    xfSettingsState();
  }
  async function xfAction(what, btn) {
    if (xfToolsAction(what)) return;
    const wv = XFD.wv && XFD.wv.isConnected ? XFD.wv : null;
    if (what === 'more') return xfMoreMenu(btn);
    if (what === 'close') return xfClose();
    if (what === 'popout') return xfPopout();
    if (what === 'theme') return xfSetTheme(xfThemeResolved() === 'dark' ? 'light' : 'dark');
    if (!wv) { xfLoad(); return; }
    try {
      if (what === 'following' || what === 'foryou') {
        if (!/\/home\/?$/.test(wv.getURL())) {
          wv._xfPicked = true;
          await new Promise((res) => { const f = () => { wv.removeEventListener('dom-ready', f); res(); }; wv.addEventListener('dom-ready', f); wv.loadURL(XF_HOME).catch(() => res()); setTimeout(res, 8000); });
        }
        await xfPick(wv, what);
        setTimeout(xfPanelSync, 400);
      } else if (what === 'back') {
        if (wv.canGoBack()) wv.goBack();
      } else if (what === 'forward') {
        if (wv.canGoForward()) wv.goForward();
      } else if (what === 'refresh') {
        // Re-clicking the active tab is how X refreshes a timeline.
        const r = await wv.executeJavaScript('(() => { window.scrollTo(0, 0); const t = document.querySelector(\'[role="tablist"] [role="tab"][aria-selected="true"]\'); if (t && /^\\/home\\/?$/.test(location.pathname)) { t.click(); return true; } return false; })()').catch(() => false);
        if (!r) wv.reload();
      } else if (what === 'slot') {
        await xfMoveToSlot();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:338', e); }
  }
  function xfMoreMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    xfMenu(r.right - 230, r.bottom + 4, 'X feed', [
      { label: 'Copy current X link', run: () => { navigator.clipboard.writeText(XFD.wv?.getURL() || XF_HOME).then(() => xfFeedback('Link copied.'), () => xfFeedback('Could not copy the link.')); } },
      { label: 'Zoom in (' + Math.round(xfZoomValue() * 100) + '%)', run: () => xfToolsAction('zoom-in') },
      { label: 'Zoom out', run: () => xfToolsAction('zoom-out') },
      { label: 'Reset text zoom', run: () => xfToolsAction('zoom-reset') },
      { label: 'Scroll to top', run: () => { XFD.wv?.executeJavaScript('window.scrollTo({top:0,behavior:"auto"})').catch(() => {}); } },
      ...xfThemeMenu(),
      { label: (xfCompact() ? '✓ ' : '') + 'Compact layout (hide X\'s side columns)', run: () => { xfPut('deck_xfeed_compact', xfCompact() ? '0' : '1'); xfReloadAll(); } },
      { label: 'Opens on: ' + ({ following: 'Following', foryou: 'For you', keep: 'what X last showed' })[xfMode()] + ' (change…)', run: () => { const order = ['following', 'foryou', 'keep']; const n = order[(order.indexOf(xfMode()) + 1) % 3]; xfPut('deck_xfeed_mode', n); xfClearState(); errorLine.textContent = 'X now opens on ' + ({ following: 'Following', foryou: 'For you', keep: 'whatever X last showed' })[n] + '.'; } },
      { label: 'Open x.com in your browser', run: () => xfExternal(XFD.wv ? XFD.wv.getURL() : XF_HOME) },
      { label: 'Unload X (free memory)', run: () => xfUnload() },
      { label: 'Sign out of X in Deck', run: () => xfSignOut() },
      { label: 'Open X feed in its own window', run: () => xfPopout() },
      { label: 'Hide the X feed button', run: () => { xfPut('deck_xfeed_tab', '0'); xfClose(); xfPaintControls(); errorLine.textContent = 'X feed button hidden — bring it back from the palette or Settings ▸ Live & channels.'; } }
    ]);
  }
  function xfReloadAll() {
    document.querySelectorAll('webview[data-xfeed]').forEach(w => { try { w.reload(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:354', e); } });
  }
  function xfExternal(url) {
    try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); else window.open(url, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:357', e); }
  }
  async function xfSignIn() {
    try {
      if (!window.deck || !window.deck.xFeedLogin) { errorLine.textContent = 'Restart Deck to sign in to X.'; return false; }
      errorLine.textContent = 'Sign in to X in the window that opened — it closes by itself when you’re in.';
      const r = await window.deck.xFeedLogin();
      if (r && r.signedIn) {
        XFD.signedIn = true;
        document.querySelectorAll('webview[data-xfeed]').forEach(w => { try { w._xfPicked = false; w.loadURL(w.dataset.xfeed === 'panel' ? XF_HOME : w.getURL()).catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:366', e); } });
        errorLine.textContent = 'Signed in to X — showing ' + (xfMode() === 'foryou' ? 'For you' : 'the accounts you follow') + '.';
      } else if (r && !r.pending) errorLine.textContent = 'Not signed in to X.';
      xfPanelSync();
      return !!(r && r.signedIn);
    } catch (e) { return false; }
  }
  async function xfSignOut() {
    let ok = false;
    try { ok = await deckConfirm('Sign out of X in Deck?', 'Clears X\'s cookies and saved data in Deck only. Your browser and the X app stay signed in.', 'Sign out'); } catch (e) { ok = false; }
    if (!ok) return false;
    try { if (window.deck && window.deck.xFeedSignOut) await window.deck.xFeedSignOut(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:377', e); }
    XFD.signedIn = false; XFD.skipSignin = false;
    xfReloadAll();
    xfPanelSync();
    errorLine.textContent = 'Signed out of X in Deck.';
    xfSettingsState();
    return true;
  }

  // ——— Where an X link or page goes ———
  function xfFreeSlot() {
    // Detached panels mirror the main slots, but own no local slot layout.
    const count = deckSecondaryAll() ? MAX_SLOTS : layoutCount;
    for (let i = 0; i < count; i++) if (!slots[i]) return i;
    return -1;
  }
  async function xfToSlot(url) {
    url = String(url || '').trim();
    if (!url) return false;
    const free = xfFreeSlot();
    if (free >= 0) {
      try { setActiveSlot(free); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:398', e); }
      try { await loadUrl(url, free); } catch (e) { return false; }
      errorLine.textContent = 'Opened in slot ' + (free + 1) + '.';
      return true;
    }
    return deckDropUrlToSlot(url, activeSlot);
  }
  async function xfResolve(url) {
    if (/^https?:\/\/t\.co\//i.test(url) && window.deck && window.deck.xFeedResolveLink) {
      try { const r = await window.deck.xFeedResolveLink(url); if (r && r.ok && r.url) return r.url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:407', e); }
    }
    return url;
  }
  function xfWebviewOf(guestId) {
    try { return Array.from(document.querySelectorAll('webview[data-xfeed]')).find(w => { try { return w.getWebContentsId() === guestId; } catch (e) { return false; } }) || null; } catch (e) { return null; }
  }
  async function xfOnLink(d) {
    try {
      const url = await xfResolve(String((d && d.url) || ''));
      if (!/^https?:/i.test(url)) return;
      const wv = xfWebviewOf(d && d.guestId);
      if (!wv) return;
      if (xfIsXUrl(url)) { wv.loadURL(url).catch(() => {}); return; }
      if (xfPlayable(url)) { await xfToSlot(url); return; }
      await xfOpenLinkedPage(url);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:423', e); }
  }

  // Tweet photos open above the embedded page, using the whole Deck window.
  let xfImageView = null;
  function xfImageUrl(raw, original = false) {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.hostname !== 'pbs.twimg.com' || !url.pathname.startsWith('/media/') || url.username || url.password || url.port) return '';
      if (original) url.searchParams.set('name', 'orig');
      return url.href;
    } catch (_) { return ''; }
  }
  function xfImageClose() {
    const view = xfImageView;
    if (!view) return;
    xfImageView = null;
    view.observer.disconnect();
    view.wv.removeEventListener('did-start-navigation', view.navigate);
    view.wv.removeEventListener('destroyed', view.close);
    view.dialog.remove();
    const opener = view.opener && view.opener.isConnected && view.opener.getClientRects().length ? view.opener : document.getElementById('xFeedToggle');
    try { if (opener) opener.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('183-x-feed', _e); }
  }
  function xfImageZoom() {
    const view = xfImageView;
    if (!view || !view.image.complete || !view.image.naturalWidth) return;
    view.zoomed = !view.zoomed;
    view.frame.classList.toggle('zoomed', view.zoomed);
    view.image.style.width = view.zoomed ? Math.max(view.image.naturalWidth, view.frame.clientWidth * 2) + 'px' : '';
    view.zoom.setAttribute('aria-pressed', String(view.zoomed));
    view.zoom.textContent = view.zoomed ? 'Fit to window' : 'Zoom in';
    view.image.setAttribute('aria-label', view.zoomed ? 'Fit image to window' : 'Zoom in on image');
    view.frame.scrollTo(0, 0);
  }
  function xfImagePaint() {
    const view = xfImageView;
    if (!view) return;
    const photo = view.images[view.index];
    const image = document.createElement('img');
    image.alt = photo.alt || 'Tweet image ' + (view.index + 1);
    image.referrerPolicy = 'no-referrer';
    image.draggable = false;
    image.tabIndex = 0;
    image.setAttribute('role', 'button');
    image.setAttribute('aria-label', 'Zoom in on image');
    view.zoomed = false;
    view.zoom.disabled = true;
    view.zoom.textContent = 'Zoom in';
    view.zoom.setAttribute('aria-pressed', 'false');
    view.frame.classList.remove('zoomed');
    view.status.textContent = 'Loading image…';
    view.counter.textContent = (view.index + 1) + ' / ' + view.images.length;
    view.previous.disabled = view.index === 0;
    view.next.disabled = view.index === view.images.length - 1;
    let fallback = false;
    image.onload = () => {
      if (xfImageView !== view || view.image !== image) return;
      view.status.textContent = '';
      view.zoom.disabled = false;
    };
    image.onerror = () => {
      if (xfImageView !== view || view.image !== image) return;
      if (!fallback && image.src !== photo.url) { fallback = true; image.src = photo.url; return; }
      view.status.textContent = 'Image could not load. Try again or choose another image.';
    };
    image.addEventListener('click', xfImageZoom);
    image.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); xfImageZoom(); }
    });
    view.image = image;
    view.frame.replaceChildren(image);
    image.src = xfImageUrl(photo.url, true);
    view.frame.scrollTo(0, 0);
  }
  function xfImageStep(delta) {
    const view = xfImageView;
    if (!view) return;
    const next = Math.max(0, Math.min(view.images.length - 1, view.index + delta));
    if (next === view.index) return;
    view.index = next;
    xfImagePaint();
    // A boundary disables the pressed navigation button. Keep keyboard focus
    // in the viewer rather than allowing it to fall back into the feed.
    if (document.activeElement === document.body) view.dialog.querySelector('[data-xfi="close"]').focus();
  }
  function xfImageOpen(wv, data) {
    if (!wv || !wv.isConnected || !data || !Array.isArray(data.images)) return;
    try { if (!xfIsXUrl(wv.getURL())) return; } catch (_) { return; }
    const images = data.images.slice(0, 4).map(p => ({ url: xfImageUrl(p && p.url), alt: String(p && p.alt || '').slice(0, 1000) }));
    // Reject the whole payload if a photo is invalid: indices must stay stable.
    if (!images.length || images.some(p => !p.url) || !Number.isInteger(data.index) || data.index < 0 || data.index >= images.length) return;
    xfImageClose();
    xfMenuClose();
    const opener = document.activeElement;
    const dialog = document.createElement('div');
    dialog.className = 'modal-backdrop open xf-image-dialog';
    dialog.innerHTML = '<div class="modal xf-image-box" role="dialog" aria-modal="true" aria-label="Tweet images">' +
      '<div class="xf-image-toolbar"><strong>Tweet images</strong><span class="xf-image-count" role="status" aria-label="Image number"></span>' +
      '<button type="button" data-xfi="previous" aria-label="Previous image" title="Previous image (Left arrow)">Previous</button>' +
      '<button type="button" data-xfi="next" aria-label="Next image" title="Next image (Right arrow)">Next</button>' +
      '<button type="button" data-xfi="zoom" aria-pressed="false">Zoom in</button>' +
      '<button type="button" data-xfi="close" data-modal-x aria-label="Close image viewer" title="Close (Esc)">Close</button></div>' +
      '<div class="xf-image-stage"></div><div class="xf-image-footer"><span class="xf-image-status" role="status"></span>' +
      '<button type="button" data-xfi="retry">Reload image</button></div></div>';
    const view = { wv, dialog, images, index: data.index, opener, frame: dialog.querySelector('.xf-image-stage'), counter: dialog.querySelector('.xf-image-count'), status: dialog.querySelector('.xf-image-status'),
      previous: dialog.querySelector('[data-xfi="previous"]'), next: dialog.querySelector('[data-xfi="next"]'), zoom: dialog.querySelector('[data-xfi="zoom"]'), close: () => xfImageClose() };
    view.navigate = e => { if (e.isMainFrame !== false) xfImageClose(); };
    view.observer = new MutationObserver(() => { if (!wv.isConnected || !dialog.isConnected) xfImageClose(); });
    view.observer.observe(document.body, { childList: true, subtree: true });
    wv.addEventListener('did-start-navigation', view.navigate);
    wv.addEventListener('destroyed', view.close);
    xfImageView = view;
    dialog.addEventListener('click', e => {
      if (e.target === dialog) { xfImageClose(); return; }
      const action = e.target.closest('[data-xfi]')?.dataset.xfi;
      if (action === 'close') xfImageClose();
      else if (action === 'previous') xfImageStep(-1);
      else if (action === 'next') xfImageStep(1);
      else if (action === 'zoom') xfImageZoom();
      else if (action === 'retry') xfImagePaint();
    });
    document.body.appendChild(dialog);
    xfImagePaint();
    dialog.querySelector('[data-xfi="close"]').focus();
  }
  document.addEventListener('keydown', e => {
    if (!xfImageView || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') xfImageClose();
    else xfImageStep(e.key === 'ArrowLeft' ? -1 : 1);
  }, true);

  // ——— Right-click menu ———
  let xfMenuEl = null;
  function xfMenuClose() { try { if (xfMenuEl) xfMenuEl.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:428', e); } xfMenuEl = null; }
  function xfMenu(x, y, head, items) {
    xfMenuClose();
    try { if (typeof deckCtxClose === 'function') deckCtxClose(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:431', e); }
    try { if (typeof deckLinkMenuClose === 'function') deckLinkMenuClose(); } catch (_e) { deckDebugCatch('183-x-feed', _e); }
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu xf-menu';
    m.setAttribute('role', 'menu');
    m.innerHTML = (head ? '<div class="ctx-head"></div>' : '') + items.map((it, k) => '<button type="button" class="ctx-item" role="menuitem" data-k="' + k + '"></button>').join('');
    if (head) m.querySelector('.ctx-head').textContent = head;
    m.querySelectorAll('.ctx-item').forEach((b) => { b.textContent = items[+b.dataset.k].label; });
    m.addEventListener('click', (e) => {
      const b = e.target.closest('.ctx-item');
      if (!b) return;
      xfMenuClose();
      try { items[+b.dataset.k].run(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:442', err); }
    });
    m.addEventListener('keydown', (e) => {
      const its = Array.from(m.querySelectorAll('.ctx-item'));
      const k = its.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (its[k + 1] || its[0]).focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (its[k - 1] || its[its.length - 1]).focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); xfMenuClose(); }
    });
    document.body.appendChild(m);
    if (typeof deckPlaceMenuBeside === 'function') {
      deckPlaceMenuBeside(m, { x, y });
    } else {
      const r = m.getBoundingClientRect();
      m.style.left = Math.max(6, Math.min(window.innerWidth - r.width - 6, x + 10)) + 'px';
      m.style.top = Math.max(6, Math.min(window.innerHeight - r.height - 6, y + 6)) + 'px';
    }
    xfMenuEl = m;
    setTimeout(() => { try { const f = m.querySelector('.ctx-item'); if (f) f.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:456', e); } }, 0);
    return m;
  }
  document.addEventListener('mousedown', (e) => { if (xfMenuEl && !xfMenuEl.contains(e.target)) xfMenuClose(); }, true);
  window.addEventListener('blur', () => setTimeout(() => { if (xfMenuEl && !xfMenuEl.contains(document.activeElement)) xfMenuClose(); }, 150));
  async function xfOnCtx(d) {
    try {
      const wv = xfWebviewOf(d && d.guestId);
      if (!wv) return;
      const r = wv.getBoundingClientRect();
      const x = d.absolute ? (+d.x || 0) : (r.left + (+d.x || 0));
      const y = d.absolute ? (+d.y || 0) : (r.top + (+d.y || 0));
      const link = String(d.link || '');
      const items = [];
      const photo = xfImageUrl(d.src);
      if (photo) items.push({ label: 'Maximize image in Deck', run: () => xfImageOpen(wv, { images: [{ url: photo, alt: '' }], index: 0 }) });
      if (link) {
        const url = await xfResolve(link);
        const isX = xfIsXUrl(url);
        let p = null; try { p = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:472', e); }
        const isPost = !!(p && p.kind === 'x');
        if (typeof deckLinkMenuOpen === 'function') {
          const prependItems = photo ? [{ icon: 'camera', label: 'Maximize image in Deck', run: () => xfImageOpen(wv, { images: [{ url: photo, alt: '' }], index: 0 }) }] : [];
          deckLinkMenuOpen({
            x, y, url,
            label: String(d.linkText || url).slice(0, 80),
            source: 'x',
            prependItems,
            onOpenHere: isX ? () => wv.loadURL(url).catch(() => {}) : null,
            openHereLabel: 'Read post or page here',
            onOpenInDeck: isX
              ? () => xfToSlot(url)
              : (xfPlayable(url) ? () => xfToSlot(url) : () => xfOpenLinkedPage(url)),
            openInDeckLabel: isPost ? 'Play post in a slot' : (isX ? 'Open in current slot' : (xfPlayable(url) ? 'Play in Deck' : 'Read website in Deck'))
          });
          return;
        }
        if (isX) items.push({ label: 'Read post or page here', run: () => wv.loadURL(url).catch(() => {}) });
        else items.push({ label: 'Read website in Deck', run: () => xfOpenLinkedPage(url) });
        if (typeof deckVisibleEmptySlots === 'function' && deckVisibleEmptySlots().length > 0 && typeof deckOpenInEmptySlot === 'function') {
          const emptyIdx = deckVisibleEmptySlots()[0];
          items.push({ label: 'Open in empty slot (Slot ' + (emptyIdx + 1) + ')', run: () => deckOpenInEmptySlot(url, { slot: emptyIdx }) });
        }
        if (typeof deckOpenInNewSlot === 'function') items.push({ label: 'Open in new slot', run: () => deckOpenInNewSlot(url, { forceNew: true }) });
        if (isPost) items.push({ label: 'Play post in a slot', run: () => xfToSlot(url) });
        else if (isX) items.push({ label: 'Open in a slot', run: () => xfToSlot(url) });
        else if (xfPlayable(url)) items.push({ label: 'Play in Deck', run: () => xfToSlot(url) });
        items.push({ label: 'Open in browser', run: () => xfExternal(url) });
        items.push({ label: 'Copy link', run: () => { try { navigator.clipboard.writeText(url); errorLine.textContent = 'Link copied.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:479', e); } } });
        xfMenu(x, y, String(d.linkText || url).slice(0, 80), items);
        return;
      }
      if (d.selection) items.push({ label: 'Copy', run: () => { try { navigator.clipboard.writeText(String(d.selection)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:483', e); } } });
      items.push({ label: 'Back', run: () => { if (wv.canGoBack()) wv.goBack(); } });
      items.push({ label: 'Reload', run: () => wv.reload() });
      if (wv.dataset.xfeed === 'panel') items.push({ label: 'Move this page to a slot', run: () => xfMoveToSlot() }, { label: 'Close X pane', run: () => xfClose() });
      else items.push({ label: 'Show in the X feed panel', run: () => { xfShow(); if (XFD.wv) XFD.wv.loadURL(wv.getURL()).catch(() => {}); } });
      items.push(...xfThemeMenu());
      items.push({ label: 'Open in browser', run: () => xfExternal(wv.getURL()) });
      xfMenu(x, y, 'X', items);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:491', e); }
  }
  try {
    if (window.deck && window.deck.onXLink) window.deck.onXLink((d) => { xfOnLink(d); });
    if (window.deck && window.deck.onXCtx) window.deck.onXCtx((d) => { xfOnCtx(d); });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:496', e); }

  // ——— X pages as slots ———
  const XF_RESERVED = /^(home|explore|notifications|messages|i|search|settings|compose|login|logout|signup|tos|privacy|account|intent|share|hashtag|lists|bookmarks|jobs|premium_sign_up|communities)$/i;
  function xfParsePage(raw) {
    let u;
    try { u = new URL(String(raw || '').trim()); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol) || !/^(www\.|m\.|mobile\.)?(x|twitter)\.com$/i.test(u.hostname)) return null;
    if (/\/status\/\d/.test(u.pathname)) return null;   // posts: native player first (128)
    const path = u.pathname.replace(/\/+$/, '') || '/';
    const page = (p, label) => ({ kind: 'x-page', url: 'https://x.com' + p, label: 'X · ' + label });
    if (path === '/' || path === '/home') return page('/home', 'Home');
    let m;
    if ((m = path.match(/^\/i\/lists\/(\d+)$/))) return page(path, 'List');
    if (path === '/search' && u.searchParams.get('q')) return page('/search?' + u.searchParams.toString(), 'Search: ' + u.searchParams.get('q').slice(0, 40));
    if ((m = path.match(/^\/hashtag\/([^/]+)$/))) return page(path, '#' + decodeURIComponent(m[1]).slice(0, 40));
    if (/^\/(explore|notifications(?:\/mentions)?|messages(?:\/[^/]+)?|i\/(bookmarks|lists|communities|chat)|compose\/(post|tweet)|settings(?:\/[^/]+)?)$/.test(path)) return page(path, path.split('/').pop().replace(/^./, c => c.toUpperCase()));
    if ((m = path.match(/^\/([A-Za-z0-9_]{1,15})(\/(media|likes|with_replies|highlights|articles|lists|communities))?$/)) && !XF_RESERVED.test(m[1])) return page(path, '@' + m[1]);
    return null;
  }
  const __parseUrlXF = parseUrl;
  parseUrl = function(raw) {
    try { const p = xfParsePage(raw); if (p) return p; } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:518', e); }
    return __parseUrlXF.apply(this, arguments);
  };
  const __buildIframeXF = buildIframe;
  buildIframe = function(parsed, muted) {
    if (parsed && parsed.kind === 'x-page') return xfWebview(parsed.url, 'slot');
    return __buildIframeXF.apply(this, arguments);
  };
  const __kindColorXF = kindColor;
  kindColor = function(kind) {
    if (kind === 'x-page') return '#e7e9ea';
    return __kindColorXF.apply(this, arguments);
  };
  // A post without video (or when the video can't be resolved): show the
  // post itself in the slot instead of an error card.
  function deckXShowPost(i, parsed) {
    try {
      if (!(i >= 0) || !screens[i] || !parsed || !parsed.id) return false;
      const url = 'https://x.com/' + (parsed.user ? parsed.user + '/status/' : 'i/status/') + parsed.id;
      try { destroySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:537', e); }
      screens[i].innerHTML = '';
      const wv = xfWebview(url, 'slot');
      screens[i].appendChild(wv);
      try { if (typeof wdAttach === 'function') wdAttach(i, wv); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:541', e); }
      try { setHealth(i, 'ok'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:542', e); }
      errorLine.textContent = 'Slot ' + (i + 1) + ': this post has no playable video — showing it as on X.';
      return true;
    } catch (e) { return false; }
  }

  // Each workspace/checkpoint keeps the two panels' visibility separately.
  const __xfWorkspaceState = deckWorkspaceState;
  deckWorkspaceState = function() {
    return Object.assign(__xfWorkspaceState.apply(this, arguments), { xFeed: { visible:XFD.on, width:xfWidth() } });
  };
  const __xfWorkspaceApply = deckWorkspaceApply;
  deckWorkspaceApply = function(ws) {
    const result = __xfWorkspaceApply.apply(this, arguments);
    if (ws && ws.xFeed && xfMainWindow()) {
      const width = Number(ws.xFeed.width);
      if (Number.isFinite(width) && width >= 260) { xfPut('deck_xfeed_width', Math.min(DECK_PANEL_W_CAP, width)); xfApplyWidth(); }
      if (ws.xFeed.visible) xfShow(); else xfHide();
    }
    return result;
  };
  try {
    const chatButton = document.getElementById('chatToggle');
    if (chatButton && !document.getElementById('xFeedToggle')) {
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.id = 'xFeedToggle';
      toggle.className = 'pin-btn has-ic'; toggle.innerHTML = deckIcon('twitter') + 'X Feed';
      toggle.setAttribute('aria-label', 'X feed');
      toggle.setAttribute('aria-controls','xFeedHost'); toggle.setAttribute('aria-pressed','false');
      toggle.addEventListener('click', () => XFD.on ? xfHide() : xfShow());
      // Feed participates in the same pin/unpin system as other actions.
      const menu = typeof deckMenuSection === 'function' ? deckMenuSection('View & slots') : document.getElementById('moreMenu');
      if (menu) { menu.appendChild(toggle); toggle.setAttribute('data-dm', '1'); if (typeof deckPinApplyAll === 'function') deckPinApplyAll(); }
      else chatButton.after(toggle);
    }
    const restoreVisible = xfGet('deck_xfeed_visible','0') === '1';
    xfPaintControls(); xfVisibility(false);
    // Non-main windows never restore the main panel or overwrite its state.
    if (xfOwnWindow()) {
      xfShow();
    } else if (xfMainWindow() && !deckSessionState.safe && xfButtonEnabled() && restoreVisible) xfShow();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:580', e); }
  window.addEventListener('storage', e => {
    if (e.key === 'deck_xfeed_width') xfApplyWidth();
    if (e.key === 'deck_xfeed_tab' && xfMainWindow()) {
      if (!xfButtonEnabled() && XFD.on) xfClose();
      xfPaintControls();
    }
  });

  // ——— Settings ▸ Live & channels ———
  function xfSettingsState() {
    try {
      const el = document.getElementById('xFeedState');
      if (!el) return;
      el.textContent = XFD.signedIn === true ? 'Signed in to X in Deck.' : XFD.signedIn === false ? 'Not signed in to X in Deck — open the X feed to sign in.' : 'Open the X feed to sign in with your own account.';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:595', e); }
  }
  (function() {
    try {
      const sync = () => {
        const t = document.getElementById('setXFeedTab'), m = document.getElementById('setXFeedMode'), c = document.getElementById('setXFeedCompact');
        if (t) t.checked = xfButtonEnabled();
        if (m) m.value = xfMode();
        if (c) c.checked = xfCompact();
        xfThemeSync();
        xfSettingsState();
      };
      const save = () => {
        const t = document.getElementById('setXFeedTab'), m = document.getElementById('setXFeedMode'), c = document.getElementById('setXFeedCompact');
        if (t) xfPut('deck_xfeed_tab', t.checked ? '1' : '0');
        if (m) { const was = xfMode(); xfPut('deck_xfeed_mode', m.value); if (was !== m.value) xfClearState(); }
        const theme = document.getElementById('setXFeedTheme');
        if (theme) xfSetTheme(theme.value);
        if (c) { const was = xfCompact(); xfPut('deck_xfeed_compact', c.checked ? '1' : '0'); if (was !== c.checked) xfReloadAll(); }
        if (!xfButtonEnabled() && XFD.on) xfClose();
        xfPaintControls();
      };
      const sb = document.getElementById('settingsBtn'); if (sb) sb.addEventListener('click', () => setTimeout(sync, 90));
      const ss = document.getElementById('settingsSave'); if (ss) deckSettingsOnCommit(ss, save);
      const ob = document.getElementById('xFeedOpenBtn');
      if (ob) ob.addEventListener('click', () => { try { document.getElementById('settingsModal').classList.remove('open'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:620', e); } xfShow(); });
      const so = document.getElementById('xFeedSignOutBtn'); if (so) so.addEventListener('click', () => xfSignOut());
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:622', e); }
  })();
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !document.getElementById('xFeedToggle')) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'xFeedToggle';
      b.className = 'pin-btn has-ic'; b.setAttribute('data-dm', '1');
      b.innerHTML = deckIcon('twitter') + 'X Feed';
      b.setAttribute('aria-label', 'X feed');
      b.setAttribute('aria-controls', 'xFeedHost'); b.setAttribute('aria-pressed', String(!!XFD.on));
      b.addEventListener('click', () => XFD.on ? xfHide() : xfShow()); menu.appendChild(b);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:630', e); }
  try {
    deckPaletteExtra.push(
      { label: 'X feed: accounts you follow', run: () => xfShow(), hay: 'x twitter tweets timeline following feed home posts' },
      { label: 'X feed: show / hide panel', run: () => XFD.on ? xfHide() : xfShow(), hay: 'x twitter feed panel toggle visibility beside chat' },
      { label: 'X feed: close panel', run: () => xfClose(), hay: 'x twitter feed panel close free memory' },
      { label: 'X feed: open your timeline in a slot', run: () => xfToSlot(XF_HOME), hay: 'x twitter tweets timeline slot big home' },
      { label: 'X feed: sign in to X', run: () => { xfShow(); xfSignIn(); }, hay: 'x twitter login sign in account' },
      { label: 'X feed: sign out of X in Deck', run: () => xfSignOut(), hay: 'x twitter logout sign out account' },
      { label: 'X feed: unload (free memory)', run: () => xfUnload(), hay: 'x twitter memory unload close' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:641', e); }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      xfShow: () => xfShow(),
      xfHide: () => { xfHide(); return true; },
      xfState: () => ({ on: XFD.on, loaded: !!(XFD.wv && XFD.wv.isConnected), url: XFD.wv && XFD.wv.isConnected ? XFD.wv.getAttribute('src') : null, signedIn: XFD.signedIn, button: !!document.querySelector('#xFeedToggle:not([hidden])'), mode: xfMode(), compact: xfCompact(), width:xfWidth() }),
      xfClose: () => xfClose(),
      xfPopout: () => xfPopout(),
      xfWorkspaceState: () => deckWorkspaceState(),
      xfWorkspaceApply: ws => deckWorkspaceApply(ws),
      xfParse: (u) => { try { return parseUrl(u); } catch (e) { return null; } },
      xfPlayable: (u) => xfPlayable(u),
      xfPickJs: (w) => xfPickJs(w),
      xfCss: (w) => xfCss(w),
      xfOnLink: (d) => xfOnLink(d),
      xfToSlot: (u) => xfToSlot(u),
      xfUnload: () => { xfUnload(); return true; },
      xfShowPost: (i, p) => deckXShowPost(i, p),
      xfSync: () => xfPanelSync(),
      xfSignIn: () => xfSignIn()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-feed:662', e); }
