  // ═══ Reddit + Bluesky feed panels ═══
  // Same panel contract as the X feed (183-x-feed.js): More-menu toggle,
  // side panel with feed tabs, hide keeps the guest, close removes it,
  // unload placeholder, saved URL+scroll restore, compact/theme/mode
  // settings, zoom + find, sign-in card on its own cookie jar, to-slot.
  // Differences from X: feed modes are URL routes (no in-page tab picking),
  // theme follows the site's own appearance via color-scheme only, and
  // there is no detached pop-out/dock/image viewer (To slot covers it).
  const SF_SITES = {
    reddit: {
      key: 'reddit', label: 'Reddit', partition: 'persist:deck-reddit',
      feeds: [
        { id: 'following', label: 'Home', url: 'https://www.reddit.com/' },
        { id: 'foryou', label: 'Popular', url: 'https://www.reddit.com/r/popular' }
      ],
      compactCss: 'left-rail,reddit-left-nav,[data-testid="left-sidebar"],[data-testid="right-rail"],.right-sidebar-carrier,shreddit-app [class*="right-sidebar"]{display:none!important}'
    },
    bluesky: {
      key: 'bluesky', label: 'Bluesky', partition: 'persist:deck-bsky',
      feeds: [
        { id: 'following', label: 'Following', url: 'https://bsky.app/' },
        { id: 'foryou', label: 'Discover', url: 'https://bsky.app/search' }
      ],
      compactCss: 'nav[aria-label="Primary"],div[role="navigation"]{display:none!important}'
    }
  };
  const SFD = {};
  const sfGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? (d ?? '') : v; } catch (e) { return d ?? ''; } };
  const sfPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:put', e); } };
  function sfState(key) {
    if (!SFD[key]) SFD[key] = { on: false, host: null, grip: null, wv: null, signedIn: null, skipSignin: false, restore: null, poll: null, epoch: 0, findReq: 0 };
    return SFD[key];
  }
  const sfMode = (key) => { const v = sfGet('deck_' + key + '_mode', 'following'); return ['following', 'foryou', 'keep'].includes(v) ? v : 'following'; };
  const sfCompact = (key) => sfGet('deck_' + key + '_compact', '1') !== '0';
  const sfTabEnabled = (key) => sfGet('deck_' + key + '_tab', '1') !== '0';
  const sfTheme = (key) => { const v = sfGet('deck_' + key + '_theme', 'auto'); return ['auto', 'dark', 'light'].includes(v) ? v : 'auto'; };
  const sfThemeResolved = (key) => { const t = sfTheme(key); return t === 'auto' ? (document.documentElement.classList.contains('theme-light') ? 'light' : 'dark') : t; };
  const sfFeedUrl = (key, mode) => { const s = SF_SITES[key]; const f = s.feeds.find(x => x.id === mode) || s.feeds[0]; return f.url; };
  const sfMainWindow = () => (typeof deckSessionMainWindow === 'function'
    ? deckSessionMainWindow() && !/[?&]panel=/.test(location.search)
    : !/[?&](panel|deckwindow|pip|workspace)=/.test(location.search));
  const SF_CAP = () => (typeof DECK_PANEL_W_CAP === 'number' && DECK_PANEL_W_CAP > 0) ? DECK_PANEL_W_CAP : 640;
  function sfWidth(key) {
    let w = parseInt(sfGet('deck_' + key + '_width', ''), 10);
    if (!Number.isFinite(w) || w < 260) w = 420;
    return Math.min(SF_CAP(), Math.max(260, w));
  }
  function sfApplyWidth(key) {
    const st = sfState(key);
    const w = sfWidth(key);
    if (st.host) { st.host.style.setProperty('--sf-width', w + 'px'); }
    if (st.grip) st.grip.setAttribute('aria-valuenow', String(w));
    try { if (typeof dockSchedule === 'function') dockSchedule(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:width', e); }
  }
  function sfStoredState(key) {
    try { const s = JSON.parse(sfGet('deck_' + key + '_state_v1', '') || 'null'); return (s && typeof s.url === 'string') ? s : null; } catch (e) { return null; }
  }
  function sfSaveCurrent(key) {
    const st = sfState(key), wv = st.wv;
    if (!wv || !wv.isConnected) return;
    try {
      wv.executeJavaScript('({url:location.href,y:window.scrollY||0})').then(r => {
        if (!r || typeof r.url !== 'string' || !/^https:/i.test(r.url)) return;
        const next = { url: r.url, y: Math.round(Number(r.y) || 0), at: Date.now() };
        const prev = sfStoredState(key);
        if (prev && prev.url === next.url && Math.abs((prev.y || 0) - next.y) < 100) return;
        sfPut('deck_' + key + '_state_v1', JSON.stringify(next));
      }).catch(() => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:save', e); }
  }
  function sfThemeCss(key) {
    const mode = sfThemeResolved(key);
    const dark = mode === 'dark';
    const base = ':root{color-scheme:' + mode + '!important}';
    if (key === 'reddit') {
      return base + (dark
        ? 'html,body,shreddit-app{background:#0b0f14!important;color:#e6edf3!important}'
        : 'html,body,shreddit-app{background:#ffffff!important;color:#0f1419!important}');
    }
    if (key === 'bluesky') {
      return base + (dark
        ? 'html,body,#root{background:#0c1118!important;color:#eef2f7!important}'
        : 'html,body,#root{background:#ffffff!important;color:#0f1419!important}');
    }
    return base;
  }
  async function sfGuestCss(wv, css) {
    if (!wv) return null;
    try { return await wv.insertCSS(css); } catch (e) { return null; }
  }
  async function sfRemoveCss(wv, key) {
    if (!wv || key == null) return;
    try { await wv.removeInsertedCSS(key); } catch (e) { /* guest navigated */ }
  }
  function sfWebview(key, url, where) {
    const site = SF_SITES[key], st = sfState(key);
    const wv = document.createElement('webview');
    wv.setAttribute('partition', site.partition);
    wv.setAttribute('allowpopups', '');
    wv.setAttribute('allowfullscreen', '');
    wv.className = 'sf-view sf-' + where;
    wv.dataset.social = key;
    wv.setAttribute('src', url);
    const epoch = ++st.epoch;
    wv.addEventListener('ipc-message', (e) => {
      if (e.channel === 'deck-social-command') sfGuestCommand(key, String(e.args && e.args[0] || ''));
    });
    wv.addEventListener('dom-ready', async () => {
      if (st.wv !== wv || st.epoch !== epoch) return;
      try { wv.send('deck-social-context', where); } catch (e) { /* older guest */ }
      try { const z = parseFloat(sfGet('deck_' + key + '_zoom', '1')); if (Number.isFinite(z) && z > 0) wv.setZoomFactor(Math.min(2, Math.max(0.5, z))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:zoom', e); }
      if (st._compactKey != null) { await sfRemoveCss(wv, st._compactKey); st._compactKey = null; }
      if (sfCompact(key)) st._compactKey = await sfGuestCss(wv, site.compactCss);
      if (st._themeKey != null) { await sfRemoveCss(wv, st._themeKey); st._themeKey = null; }
      st._themeKey = await sfGuestCss(wv, sfThemeCss(key));
      if (where === 'panel' && st.restore && st.restore.url === (() => { try { return wv.getURL(); } catch (e) { return ''; } })() && st.restore.y > 0) {
        try { await wv.executeJavaScript('window.scrollTo(0,' + Math.round(st.restore.y) + ')'); } catch (e) { /* gone */ }
      }
      if (where === 'panel') sfPanelSync(key);
    });
    wv.addEventListener('did-navigate', () => { if (where === 'panel') sfPanelSync(key); });
    wv.addEventListener('did-navigate-in-page', () => { if (where === 'panel') sfPanelSync(key); });
    wv.addEventListener('did-finish-load', () => { if (where === 'panel') sfPanelSync(key); });
    wv.addEventListener('found-in-page', (e) => {
      const res = e.result || {};
      const span = st.host && st.host.querySelector('.sf-find-count');
      if (span && st.findReq === res.requestId) span.textContent = res.finalUpdate ? (res.activeMatchOrdinal || 0) + ' / ' + (res.matches || 0) : '…';
    });
    wv.addEventListener('render-process-gone', () => {
      const status = st.host && st.host.querySelector('.sf-status');
      if (status) status.textContent = site.label + ' crashed — use Reload in the ⋯ menu.';
    });
    return wv;
  }
  function sfBuildHost(key) {
    const site = SF_SITES[key], st = sfState(key);
    if (st.host) return st.host;
    const host = document.createElement('section');
    host.id = key + 'FeedHost'; host.className = 'sf-host sf-panel'; host.hidden = true;
    host.setAttribute('role', 'region'); host.setAttribute('aria-label', site.label + ' feed');
    const feedBtns = site.feeds.map(f => '<button type="button" class="pin-btn" data-sf-feed="' + f.id + '">' + f.label + '</button>').join('');
    host.innerHTML =
      '<div class="sf-header"><b>' + escHtml(site.label) + ' feed</b><span class="sf-status" role="status"></span>' +
      '<button type="button" class="pin-btn" data-sf="expand" aria-label="Expand ' + escHtml(site.label) + ' feed" aria-pressed="false" title="Expand">⛶</button>' +
      '<button type="button" class="pin-btn" data-sf="popout" aria-label="Pop out ' + escHtml(site.label) + ' feed" title="Open in separate window">↗</button>' +
      '<button type="button" class="pin-btn" data-sf="slot" title="Open in a stream slot">To slot</button>' +
      '<button type="button" class="pin-btn" data-sf="close" aria-label="Close ' + escHtml(site.label) + ' feed">×</button></div>' +
      '<div class="sf-bar">' + feedBtns + '<span class="sf-spacer"></span>' +
      '<button type="button" class="pin-btn" data-sf="theme" aria-label="' + escHtml(site.label) + ' appearance" aria-pressed="false" title="Appearance">Dark</button>' +
      '<button type="button" class="pin-btn" data-sf="back" aria-label="Back" title="Back">‹</button>' +
      '<button type="button" class="pin-btn" data-sf="forward" aria-label="Forward" title="Forward">›</button>' +
      '<button type="button" class="pin-btn" data-sf="reload" aria-label="Reload" title="Reload">↻</button>' +
      '<button type="button" class="pin-btn" data-sf="more" aria-label="More ' + escHtml(site.label) + ' options" aria-haspopup="menu" title="More">⋯</button></div>' +
      '<div class="sf-find" hidden><input type="search" class="sf-find-input" aria-label="Find in ' + escHtml(site.label) + '" placeholder="Find in page…"><span class="sf-find-count"></span>' +
      '<button type="button" class="pin-btn" data-sf-find="prev" aria-label="Previous match" title="Previous">↑</button><button type="button" class="pin-btn" data-sf-find="next" aria-label="Next match" title="Next">↓</button>' +
      '<button type="button" class="pin-btn" data-sf-find="close" aria-label="Close find" title="Close find">×</button></div>' +
      '<div class="sf-stage"><div class="sf-signin" hidden><p>Sign in to ' + site.label + ' in Deck — it stays in its own cookie jar on this PC.</p>' +
      '<div class="sf-signin-acts"><button type="button" class="pin-btn primary" data-sf="signin">Sign in</button><button type="button" class="pin-btn" data-sf="skip">Browse without signing in</button></div></div></div>';
    const stage = document.getElementById('stage');
    const grip = document.createElement('div');
    grip.className = 'sf-resizer'; grip.id = key + 'FeedResizer'; grip.hidden = true;
    grip.setAttribute('role', 'separator'); grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', site.label + ' feed width'); grip.tabIndex = 0;
    stage.append(grip, host);
    st.host = host; st.grip = grip;
    host.addEventListener('click', (e) => {
      const fb = e.target.closest('[data-sf-feed]');
      if (fb) { sfAction(key, 'feed:' + fb.dataset.sfFeed); return; }
      const ff = e.target.closest('[data-sf-find]');
      if (ff) { sfFindAction(key, ff.dataset.sfFind); return; }
      const b = e.target.closest('[data-sf]');
      if (b) sfAction(key, b.dataset.sf, b);
    });
    host.querySelector('.sf-find-input').addEventListener('input', (e) => sfFind(key, e.target.value, { forward: true, findNext: false }));
    host.querySelector('.sf-find-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); sfFind(key, e.target.value, { forward: !e.shiftKey, findNext: true }); }
      if (e.key === 'Escape') sfFindAction(key, 'close');
    });
    sfResizeWire(key);
    sfApplyWidth(key);
    sfThemeSync(key);
    return host;
  }
  function sfResizeWire(key) {
    const st = sfState(key), grip = st.grip;
    if (!grip || grip._sfWired) return;
    grip._sfWired = true;
    let startX = 0, startW = 0, dragging = false;
    const hostEl = () => st.host;
    grip.addEventListener('pointerdown', (e) => { dragging = true; startX = e.clientX; startW = sfWidth(key); document.body.classList.add('sf-resizing'); grip.setPointerCapture(e.pointerId); e.preventDefault(); });
    grip.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const stage = document.getElementById('stage');
      const chatLeft = !!(stage && stage.classList.contains('snap-chat-left'));
      const delta = chatLeft ? (e.clientX - startX) : (startX - e.clientX);
      const w = Math.min(SF_CAP(), Math.max(260, startW + delta));
      sfPut('deck_' + key + '_width', String(Math.round(w)));
      sfApplyWidth(key);
    });
    const end = () => { if (!dragging) return; dragging = false; document.body.classList.remove('sf-resizing'); try { if (typeof persistLayoutCrash === 'function') persistLayoutCrash(); } catch (e) {} };
    grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
    grip.addEventListener('dblclick', () => { sfPut('deck_' + key + '_width', '420'); sfApplyWidth(key); });
    grip.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 40 : 8;
      if (e.key === 'ArrowLeft') { sfPut('deck_' + key + '_width', String(Math.max(260, sfWidth(key) - step))); sfApplyWidth(key); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { sfPut('deck_' + key + '_width', String(Math.min(SF_CAP(), sfWidth(key) + step))); sfApplyWidth(key); e.preventDefault(); }
      else if (e.key === 'Home') { sfPut('deck_' + key + '_width', '420'); sfApplyWidth(key); e.preventDefault(); }
    });
    void hostEl;
  }
  function sfStage(key) { const st = sfState(key); return st.host && st.host.querySelector('.sf-stage'); }
  function sfLoad(key, url) {
    const st = sfState(key), site = SF_SITES[key];
    const stage = sfStage(key);
    if (!stage) return;
    const saved = sfStoredState(key);
    const mode = sfMode(key);
    const startUrl = url || (saved && mode === 'keep' ? saved.url : null) || sfFeedUrl(key, mode === 'keep' ? 'following' : mode);
    st.restore = saved && saved.url === startUrl ? saved : null;
    if (st.wv && st.wv.isConnected) {
      try { st.wv.loadURL(startUrl); return; } catch (e) { /* recreate below */ }
    }
    stage.querySelectorAll('webview').forEach(w => w.remove());
    stage.querySelector('.sf-empty')?.remove();
    const wv = sfWebview(key, startUrl, 'panel');
    st.wv = wv;
    stage.append(wv);
    sfPanelSync(key);
    void site;
  }
  function sfUnload(key) {
    const st = sfState(key), site = SF_SITES[key];
    sfSaveCurrent(key);
    if (st.wv) { try { st.wv.remove(); } catch (e) {} st.wv = null; }
    const stage = sfStage(key);
    if (!stage) return;
    stage.querySelectorAll('webview').forEach(w => w.remove());
    if (!stage.querySelector('.sf-empty')) {
      const empty = document.createElement('div');
      empty.className = 'sf-empty';
      const p = document.createElement('p'); p.textContent = site.label + ' is unloaded.';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pin-btn'; b.textContent = 'Load ' + site.label;
      b.addEventListener('click', () => sfLoad(key));
      empty.append(p, b);
      stage.append(empty);
    }
  }
  function sfPaintControls(key) {
    const st = sfState(key), site = SF_SITES[key];
    const toggle = document.getElementById(key + 'FeedToggle');
    if (toggle) {
      toggle.hidden = !sfTabEnabled(key);
      toggle.classList.toggle('active', !!st.on);
      toggle.setAttribute('aria-pressed', st.on ? 'true' : 'false');
      toggle.title = (st.on ? 'Hide ' : 'Show ') + site.label + ' feed';
    }
    if (st.host) {
      st.host.querySelectorAll('[data-sf-feed]').forEach(b => {
        let active = false;
        try { active = !!st.wv && new URL(st.wv.getURL()).pathname === new URL(site.feeds.find(f => f.id === b.dataset.sfFeed).url).pathname && new URL(st.wv.getURL()).hostname === new URL(site.feeds.find(f => f.id === b.dataset.sfFeed).url).hostname; } catch (e) { active = false; }
        b.classList.toggle('on', active); b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const back = st.host.querySelector('[data-sf="back"]'), fwd = st.host.querySelector('[data-sf="forward"]');
      try {
        if (back) back.disabled = !(st.wv && st.wv.canGoBack());
        if (fwd) fwd.disabled = !(st.wv && st.wv.canGoForward());
      } catch (e) { /* guest gone */ }
    }
  }
  function sfVisibility(key, save) {
    const st = sfState(key);
    sfBuildHost(key);
    if (st.host) st.host.hidden = !st.on;
    if (st.grip) st.grip.hidden = !st.on;
    if (st.on) sfApplyWidth(key);
    if (save !== false && sfMainWindow()) sfPut('deck_' + key + '_visible', st.on ? '1' : '0');
    sfPaintControls(key);
    try { if (typeof dockSchedule === 'function') dockSchedule(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:vis', e); }
  }
  function sfSetGuestMuted(key, muted) {
    const st = sfState(key);
    try { if (st.wv && typeof st.wv.setAudioMuted === 'function') st.wv.setAudioMuted(!!muted); } catch (e) { /* guest gone */ }
  }
  function sfShow(key) {
    const st = sfState(key);
    if (!sfTabEnabled(key)) sfPut('deck_' + key + '_tab', '1');
    sfBuildHost(key);
    st.on = true;
    if (!st.wv || !st.wv.isConnected) sfLoad(key);
    sfSetGuestMuted(key, false);
    sfVisibility(key, true);
    sfPanelSync(key);
    if (!st.poll) st.poll = setInterval(() => { if (st.on) sfSaveCurrent(key); }, 5000);
  }
  function sfHide(key) {
    const st = sfState(key);
    if (st.poll) { clearInterval(st.poll); st.poll = null; }
    if (st.host) st.host.classList.remove('sf-expanded');
    sfSetGuestMuted(key, true);
    sfSaveCurrent(key);
    st.on = false;
    sfVisibility(key, true);
  }
  function sfClose(key) {
    const st = sfState(key);
    sfHide(key);
    const epoch = st.epoch;
    setTimeout(() => {
      if (st.epoch !== epoch || st.on) return;
      sfSaveCurrent(key);
      if (st.wv) { try { st.wv.remove(); } catch (e) {} st.wv = null; }
      const stage = sfStage(key);
      if (stage) stage.querySelectorAll('webview').forEach(w => w.remove());
    }, 450);
  }
  async function sfPanelSync(key) {
    const st = sfState(key), site = SF_SITES[key];
    if (!st.host) return;
    try {
      if (window.deck && window.deck.socialFeedStatus) {
        const r = await window.deck.socialFeedStatus(key);
        if (r && r.ok) st.signedIn = r.signedIn;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:sync', e); }
    const card = st.host.querySelector('.sf-signin');
    if (card) card.hidden = !(st.signedIn === false && !st.skipSignin && st.wv && st.wv.isConnected);
    sfPaintControls(key);
    sfThemeSync(key);
    sfSettingsState(key);
  }
  function sfThemeSync(key) {
    const st = sfState(key);
    if (!st.host) return;
    const dark = sfThemeResolved(key) === 'dark';
    st.host.querySelectorAll('[data-sf="theme"]').forEach(b => { b.classList.toggle('on', dark); b.setAttribute('aria-pressed', dark ? 'true' : 'false'); b.textContent = dark ? 'Dark' : 'Light'; b.title = siteLabel(key) + ' appearance: ' + (sfTheme(key) === 'auto' ? 'follow Deck' : sfTheme(key)); });
  }
  function siteLabel(key) { return SF_SITES[key] ? SF_SITES[key].label : key; }
  function sfSetTheme(key, val) {
    sfPut('deck_' + key + '_theme', val);
    sfThemeSync(key);
    const st = sfState(key);
    if (st.wv) {
      (async () => {
        if (st._themeKey != null) await sfRemoveCss(st.wv, st._themeKey);
        st._themeKey = await sfGuestCss(st.wv, sfThemeCss(key));
      })();
    }
  }
  function sfFind(key, text, opts) {
    const st = sfState(key), wv = st.wv;
    if (!wv) return;
    const q = String(text || '').trim();
    const span = st.host && st.host.querySelector('.sf-find-count');
    if (!q) {
      st.findReq = 0;
      if (span) span.textContent = '';
      try { wv.stopFindInPage('clearSelection'); } catch (e) {}
      return;
    }
    const forward = opts && typeof opts.forward === 'boolean' ? opts.forward : true;
    const findNext = opts && typeof opts.findNext === 'boolean' ? opts.findNext : false;
    try {
      const reqId = wv.findInPage(q, { forward, findNext });
      if (typeof reqId === 'number') st.findReq = reqId;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:find', e); }
  }
  function sfFindAction(key, action) {
    const st = sfState(key);
    const row = st.host && st.host.querySelector('.sf-find');
    const input = st.host && st.host.querySelector('.sf-find-input');
    if (!row || !input) return;
    if (action === 'close') {
      row.hidden = true;
      st.findReq = 0;
      const span = st.host && st.host.querySelector('.sf-find-count');
      if (span) span.textContent = '';
      try { if (st.wv) st.wv.stopFindInPage('clearSelection'); } catch (e) {}
      return;
    }
    if (action === 'open') { row.hidden = false; input.focus(); input.select(); return; }
    sfFind(key, input.value, { forward: action === 'next', findNext: true });
  }
  function sfGuestCommand(key, cmd) {
    const st = sfState(key);
    if (!st.on) return;
    const wv = st.wv;
    try {
      if (cmd === 'find') sfFindAction(key, 'open');
      else if (cmd === 'find-next' || cmd === 'find-prev') sfFind(key, (st.host.querySelector('.sf-find-input') || {}).value || '', { forward: cmd === 'find-next', findNext: true });
      else if (cmd === 'back' && wv && wv.canGoBack()) wv.goBack();
      else if (cmd === 'forward' && wv && wv.canGoForward()) wv.goForward();
      else if (cmd === 'zoom-in' || cmd === 'zoom-out' || cmd === 'zoom-reset') sfZoom(key, cmd);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:cmd', e); }
  }
  function sfZoom(key, action) {
    const st = sfState(key);
    let z = parseFloat(sfGet('deck_' + key + '_zoom', '1')) || 1;
    if (action === 'zoom-in' || action === 'in') z = Math.min(2, z + 0.1);
    else if (action === 'zoom-out' || action === 'out') z = Math.max(0.5, z - 0.1);
    else if (action === 'zoom-reset' || action === 'reset') z = 1;
    z = Math.round(z * 100) / 100;
    sfPut('deck_' + key + '_zoom', String(z));
    try { if (st.wv) st.wv.setZoomFactor(z); } catch (e) { /* gone */ }
    document.querySelectorAll('webview[data-social="' + key + '"]').forEach(w => { try { w.setZoomFactor(z); } catch (e) {} });
    return z;
  }
  function sfFreeSlot() {
    const count = (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) ? MAX_SLOTS : layoutCount;
    for (let j = 0; j < count; j++) if (!slots[j]) return j;
    return -1;
  }
  function sfToSlot(key) {
    const st = sfState(key);
    let url = '';
    try { url = st.wv ? st.wv.getURL() : ''; } catch (e) { url = ''; }
    if (!url) url = sfFeedUrl(key, sfMode(key) === 'keep' ? 'following' : sfMode(key));
    try {
      const free = sfFreeSlot();
      if (free >= 0) { setActiveSlot(free); loadUrl(url, free); return true; }
      return deckDropUrlToSlot(url, activeSlot);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:slot', e); return false; }
  }
  function sfExternal(url) {
    try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); else window.open(url, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:ext', e); }
  }
  function sfMenu(key, anchor) {
    document.querySelectorAll('.sf-menu').forEach(m => m.remove());
    const site = SF_SITES[key], st = sfState(key);
    const menu = document.createElement('div');
    menu.className = 'deck-ctx-menu sf-menu';
    menu.setAttribute('role', 'menu');
    const item = (label, run, checked) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctx-item'; b.setAttribute('role', 'menuitem');
      b.textContent = (checked ? '✓ ' : '') + label;
      b.addEventListener('click', () => { close(); run(); });
      menu.append(b);
      return b;
    };
    const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = (e) => { if (!menu.contains(e.target)) close(); };
    const curUrl = () => { try { return st.wv ? st.wv.getURL() : ''; } catch (e) { return ''; } };
    item('Copy link', async () => { try { await navigator.clipboard.writeText(curUrl()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:copy', e); } });
    item('Zoom in', () => sfZoom(key, 'in'));
    item('Zoom out', () => sfZoom(key, 'out'));
    item('Reset zoom', () => sfZoom(key, 'reset'));
    item('Compact layout', () => { sfPut('deck_' + key + '_compact', sfCompact(key) ? '0' : '1'); if (st.wv) { try { st.wv.reload(); } catch (e) {} } }, sfCompact(key));
    item('Theme: follow Deck', () => sfSetTheme(key, 'auto'), sfTheme(key) === 'auto');
    item('Theme: dark', () => sfSetTheme(key, 'dark'), sfTheme(key) === 'dark');
    item('Theme: light', () => sfSetTheme(key, 'light'), sfTheme(key) === 'light');
    item('Scroll to top', () => { try { if (st.wv) st.wv.executeJavaScript('window.scrollTo(0,0)'); } catch (e) {} });
    item('Open in browser', () => sfExternal(curUrl() || sfFeedUrl(key, 'following')));
    item('Unload ' + site.label, () => sfUnload(key));
    item('Sign out of ' + site.label, () => sfSignOut(key));
    item('Hide ' + site.label + ' button', () => { sfPut('deck_' + key + '_tab', '0'); sfClose(key); sfPaintControls(key); });
    document.body.append(menu);
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, right: innerWidth / 2, bottom: innerHeight / 2 };
    const mw = menu.offsetWidth || 220, mh = menu.offsetHeight || 200;
    const left = Math.min(innerWidth - mw - 8, Math.max(8, r.right - mw));
    const below = r.bottom + 6;
    const top = (below + mh <= innerHeight - 8) ? below : Math.max(8, r.top - mh - 6);
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.max(8, top) + 'px';
    document.addEventListener('mousedown', outside, true);
    const first = menu.querySelector('button'); if (first) first.focus();
    menu.addEventListener('keydown', (e) => {
      const items = Array.from(menu.querySelectorAll('button.ctx-item'));
      const cur = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); close(); if (anchor && anchor.focus) anchor.focus(); }
      else if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); items[(cur + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); items[(cur - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home' && items.length) { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End' && items.length) { e.preventDefault(); items[items.length - 1].focus(); }
    });
  }
  function sfAction(key, action, btn) {
    const st = sfState(key), site = SF_SITES[key];
    if (action === 'popout') {
      let url = '';
      try { url = st.wv ? st.wv.getURL() : ''; } catch (_) {}
      if (!url) url = sfFeedUrl(key, sfMode(key) === 'keep' ? 'following' : sfMode(key));
      try {
        if (window.deck && typeof window.deck.socialFeedLogin === 'function' && st.signedIn === false) {
          window.deck.socialFeedLogin(key);
        } else if (typeof deckOpenSecondWindow === 'function' && window.deck && typeof window.deck.openPanelWindow === 'function' && typeof DECK_PANELS !== 'undefined' && DECK_PANELS[key]) {
          deckOpenPanel(key);
        } else {
          sfExternal(url);
        }
      } catch (e) { sfExternal(url); }
      return;
    }
    if (action.startsWith('feed:')) {
      const mode = action.slice(5);
      sfPut('deck_' + key + '_mode', mode);
      const url = sfFeedUrl(key, mode);
      if (!st.wv || !st.wv.isConnected) sfLoad(key, url);
      else {
        let cur = '';
        try { cur = st.wv.getURL(); } catch (e) { cur = ''; }
        if (cur === url) { try { st.wv.reload(); } catch (e) {} }
        else { try { st.wv.loadURL(url); } catch (e) { sfLoad(key, url); } }
      }
      sfPaintControls(key);
      return;
    }
    if (action === 'more') { sfMenu(key, btn); return; }
    if (action === 'close') { sfClose(key); return; }
    if (action === 'expand') { if (st.host) st.host.classList.toggle('sf-expanded'); return; }
    if (action === 'slot') { sfToSlot(key); return; }
    if (action === 'theme') {
      const cur = sfThemeResolved(key);
      sfSetTheme(key, cur === 'dark' ? 'light' : 'dark');
      return;
    }
    if (action === 'signin') { sfSignIn(key); return; }
    if (action === 'skip') { st.skipSignin = true; sfPanelSync(key); return; }
    if (!st.wv || !st.wv.isConnected) { sfLoad(key); return; }
    try {
      if (action === 'back' && st.wv.canGoBack()) st.wv.goBack();
      else if (action === 'forward' && st.wv.canGoForward()) st.wv.goForward();
      else if (action === 'reload') st.wv.reload();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:action', e); }
    void site;
  }
  async function sfSignIn(key) {
    if (!window.deck || !window.deck.socialFeedLogin) { errorLine.textContent = 'Restart Deck to sign in to ' + siteLabel(key) + '.'; return false; }
    errorLine.textContent = 'Sign in to ' + siteLabel(key) + ' in the window that opened.';
    try {
      const r = await window.deck.socialFeedLogin(key);
      if (r && r.signedIn === true) {
        const st = sfState(key);
        st.signedIn = true;
        st.skipSignin = false;
        sfLoad(key);
        sfPanelSync(key);
        sfSettingsState(key);
        errorLine.textContent = 'Signed in to ' + siteLabel(key) + '.';
        return true;
      }
      if (r && r.pending) return false;
      if (r && r.ok && r.signedIn === null) {
        const st = sfState(key);
        st.signedIn = null;
        st.skipSignin = false;
        if (st.wv && st.wv.isConnected) { try { st.wv.reload(); } catch (e) { sfLoad(key); } }
        else sfLoad(key);
        sfPanelSync(key);
        sfSettingsState(key);
        errorLine.textContent = siteLabel(key) + ' sign-in window closed — reloaded feed.';
        return true;
      }
      if (r && r.signedIn === false) {
        sfState(key).signedIn = false;
        sfPanelSync(key);
        sfSettingsState(key);
        errorLine.textContent = 'Sign-in window closed — ' + siteLabel(key) + ' keeps you signed out.';
        return false;
      }
      errorLine.textContent = 'Sign-in failed: ' + String((r && r.error) || 'cancelled');
      return false;
    } catch (e) { errorLine.textContent = 'Sign-in failed: ' + String(e && e.message || e); return false; }
  }
  async function sfSignOut(key) {
    try { if (!(await deckConfirm('Sign out of ' + siteLabel(key) + ' in Deck?', 'This clears only Deck’s ' + siteLabel(key) + ' cookie jar.', 'Sign out'))) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:signout-confirm', e); return; }
    try {
      if (window.deck && window.deck.socialFeedSignOut) await window.deck.socialFeedSignOut(key);
      sfState(key).signedIn = false;
      sfPanelSync(key);
      document.querySelectorAll('webview[data-social="' + key + '"]').forEach(w => { try { w.reload(); } catch (e) {} });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:signout', e); }
  }
  const SF_PLAYABLE = /youtube|youtu\.be|twitch\.tv|kick\.com|vimeo|dailymotion|rumble|bilibili|tiktok/i;
  function sfOnLink(d) {
    if (!d || !d.url) return;
    const key = d.site;
    if (SF_SITES[key] && siteLabel(key) && (() => { try { return new URL(d.url).hostname.endsWith(new URL(SF_SITES[key].feeds[0].url).hostname.replace(/^www\./, '.')) || new URL(d.url).hostname === new URL(SF_SITES[key].feeds[0].url).hostname; } catch (e) { return false; } })()) {
      const st = sfState(key);
      const guestId = (() => { try { return st.wv && typeof st.wv.getWebContentsId === 'function' ? st.wv.getWebContentsId() : -1; } catch (e) { return -1; } })();
      if (st.wv && (!d.guestId || guestId === d.guestId)) { try { st.wv.loadURL(d.url); return; } catch (e) {} }
    }
    let playable = false;
    try { playable = SF_PLAYABLE.test(d.url) && !!parseUrl(d.url); } catch (e) { playable = false; }
    if (playable) {
      try {
        const free = sfFreeSlot();
        if (free >= 0) { setActiveSlot(free); loadUrl(d.url, free); }
        else deckDropUrlToSlot(d.url, activeSlot);
        return;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:link', e); }
    }
    try {
      if (typeof deckWebsiteOpen === 'function') { deckWebsiteOpen(d.url); return; }
      sfExternal(d.url);
    } catch (e) { sfExternal(d.url); }
  }
  function sfCtxMenu(d) {
    document.querySelectorAll('.sf-menu').forEach(m => m.remove());
    const key = d.site || 'reddit';
    const url = String(d.link || '');
    const menu = document.createElement('div');
    menu.className = 'deck-ctx-menu sf-menu';
    menu.setAttribute('role', 'menu');
    const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = (e) => { if (!menu.contains(e.target)) close(); };
    const item = (label, run) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctx-item'; b.setAttribute('role', 'menuitem'); b.textContent = label;
      b.addEventListener('click', () => { close(); run(); });
      menu.append(b);
    };
    const guestFor = () => document.querySelector('webview[data-social="' + key + '"]');
    if (url) {
      item('Open link here', () => { const w = guestFor(); if (w) try { w.loadURL(url); } catch (e) { sfExternal(url); } });
      item('Play in Deck slot', () => { try { deckDropUrlToSlot(url, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:ctxplay', e); } });
      item('Copy link', async () => { try { await navigator.clipboard.writeText(url); } catch (e) {} });
      item('Open in browser', () => sfExternal(url));
    }
    if (d.selection) item('Copy selection', async () => { try { await navigator.clipboard.writeText(String(d.selection)); } catch (e) {} });
    if (!menu.children.length) { close(); return; }
    document.body.append(menu);
    let x = Number(d.x) || 0, y = Number(d.y) || 0;
    if (!d.absolute) {
      const w = guestFor();
      if (w) { const r = w.getBoundingClientRect(); const z = (typeof w.getZoomFactor === 'function' ? w.getZoomFactor() : 1) || 1; x = r.left + x / z; y = r.top + y / z; }
    }
    menu.style.left = Math.min(innerWidth - 240, Math.max(8, x)) + 'px';
    menu.style.top = Math.min(innerHeight - menu.offsetHeight - 8, Math.max(8, y)) + 'px';
    document.addEventListener('mousedown', outside, true);
    const first = menu.querySelector('button'); if (first) first.focus();
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
  // Workspaces keep each feed's visibility/width (mirrors X at 183-x-feed).
  try {
    const __sfWorkspaceState = deckWorkspaceState;
    deckWorkspaceState = function() {
      const base = __sfWorkspaceState.apply(this, arguments);
      base.redditFeed = { visible: !!(SFD.reddit && SFD.reddit.on), width: sfWidth('reddit') };
      base.blueskyFeed = { visible: !!(SFD.bluesky && SFD.bluesky.on), width: sfWidth('bluesky') };
      return base;
    };
    const __sfWorkspaceApply = deckWorkspaceApply;
    deckWorkspaceApply = function(ws) {
      const result = __sfWorkspaceApply.apply(this, arguments);
      if (ws && sfMainWindow()) {
        for (const [key, prop] of [['reddit', 'redditFeed'], ['bluesky', 'blueskyFeed']]) {
          const v = ws[prop];
          if (!v) continue;
          const w = Number(v.width);
          if (Number.isFinite(w) && w >= 260) { sfPut('deck_' + key + '_width', String(Math.min(SF_CAP(), w))); sfApplyWidth(key); }
          if (v.visible) sfShow(key); else { const st = sfState(key); if (st.on) sfHide(key); }
        }
      }
      return result;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:workspace', e); }
  // Toggle buttons (More ▸ View & slots, pinnable) + boot restore.
  try {
    const chatButton = document.getElementById('chatToggle');
    for (const key of Object.keys(SF_SITES)) {
      const site = SF_SITES[key], st = sfState(key);
      if (chatButton && !document.getElementById(key + 'FeedToggle')) {
        const toggle = document.createElement('button');
        toggle.type = 'button'; toggle.id = key + 'FeedToggle'; toggle.className = 'pin-btn';
        toggle.textContent = site.label + ' feed';
        toggle.setAttribute('aria-label', site.label + ' feed');
        toggle.setAttribute('aria-controls', key + 'FeedHost'); toggle.setAttribute('aria-pressed', 'false');
        toggle.addEventListener('click', () => { const s2 = sfState(key); s2.on ? sfHide(key) : sfShow(key); });
        const menu = (typeof deckMenuSection === 'function') ? deckMenuSection('View & slots') : document.getElementById('moreMenu');
        if (menu) { menu.appendChild(toggle); toggle.setAttribute('data-dm', '1'); if (typeof deckPinApplyAll === 'function') deckPinApplyAll(); }
        else chatButton.after(toggle);
      }
      sfBuildHost(key);
      sfVisibility(key, false);
      if (sfMainWindow() && !(typeof deckSessionState !== 'undefined' && deckSessionState.safe) && sfTabEnabled(key) && sfGet('deck_' + key + '_visible', '0') === '1') sfShow(key);
      void st;
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:toggle', e); }
  window.addEventListener('storage', (e) => {
    for (const key of Object.keys(SF_SITES)) {
      if (e.key === 'deck_' + key + '_width') sfApplyWidth(key);
      if (e.key === 'deck_' + key + '_tab' && sfMainWindow()) { if (!sfTabEnabled(key) && sfState(key).on) sfClose(key); sfPaintControls(key); }
    }
  });
  // Settings ▸ Live & channels rows (mirrors X wiring).
  function sfSettingsState(key) {
    try {
      const el = document.getElementById(key + 'FeedState');
      if (!el) return;
      const st = sfState(key);
      el.textContent = st.signedIn === true ? 'Signed in to ' + siteLabel(key) + ' in Deck.' : st.signedIn === false ? 'Not signed in to ' + siteLabel(key) + ' in Deck — open the feed to sign in.' : st.signedIn === null ? 'Open the ' + siteLabel(key) + ' feed to use your own account.' : 'Open the ' + siteLabel(key) + ' feed.';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:setstate', e); }
  }
  function sfSettingsSync(key) {
    try {
      const cap = key[0].toUpperCase() + key.slice(1);
      const tabEl = document.getElementById('set' + cap + 'FeedTab');
      const modeEl = document.getElementById('set' + cap + 'FeedMode');
      const themeEl = document.getElementById('set' + cap + 'FeedTheme');
      const compactEl = document.getElementById('set' + cap + 'FeedCompact');
      if (tabEl) tabEl.checked = sfTabEnabled(key);
      if (modeEl) modeEl.value = sfMode(key);
      if (themeEl) themeEl.value = sfTheme(key);
      if (compactEl) compactEl.checked = sfCompact(key);
      sfSettingsState(key);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:setsync', e); }
  }
  function sfSettingsSyncAll() {
    for (const key of Object.keys(SF_SITES)) sfSettingsSync(key);
  }
  try {
    const btn = document.getElementById('settingsBtn');
    if (btn) btn.addEventListener('click', () => setTimeout(sfSettingsSyncAll, 90));
    document.addEventListener('deck-settings-opened', sfSettingsSyncAll);
    const sm = document.getElementById('settingsModal');
    if (sm && typeof MutationObserver === 'function') {
      new MutationObserver(() => { if (sm.classList.contains('open')) sfSettingsSyncAll(); }).observe(sm, { attributes: true, attributeFilter: ['class'] });
    }
    const ss = document.getElementById('settingsSave');
    if (ss && typeof deckSettingsOnCommit === 'function') {
      deckSettingsOnCommit(ss, () => {
        for (const key of Object.keys(SF_SITES)) {
          const cap = key[0].toUpperCase() + key.slice(1);
          const tabEl = document.getElementById('set' + cap + 'FeedTab');
          const modeEl = document.getElementById('set' + cap + 'FeedMode');
          const themeEl = document.getElementById('set' + cap + 'FeedTheme');
          const compactEl = document.getElementById('set' + cap + 'FeedCompact');
          const prevMode = sfMode(key), prevCompact = sfCompact(key);
          if (tabEl) sfPut('deck_' + key + '_tab', tabEl.checked ? '1' : '0');
          if (modeEl && modeEl.value !== prevMode) { sfPut('deck_' + key + '_mode', modeEl.value); try { localStorage.removeItem('deck_' + key + '_state_v1'); } catch (e) {} }
          if (themeEl) sfSetTheme(key, themeEl.value);
          if (compactEl) sfPut('deck_' + key + '_compact', compactEl.checked ? '1' : '0');
          if (compactEl && compactEl.checked !== prevCompact && sfState(key).wv) { try { sfState(key).wv.reload(); } catch (e) {} }
          if (tabEl && !tabEl.checked && sfState(key).on) sfClose(key);
          sfPaintControls(key);
        }
      });
    }
    for (const key of Object.keys(SF_SITES)) {
      const cap = key[0].toUpperCase() + key.slice(1);
      const openBtn = document.getElementById(cap + 'FeedOpenBtn');
      if (openBtn) openBtn.addEventListener('click', () => { const c = document.getElementById('settingsCancel'); if (c) c.click(); sfShow(key); });
      const outBtn = document.getElementById(cap + 'FeedSignOutBtn');
      if (outBtn) outBtn.addEventListener('click', () => sfSignOut(key));
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:settings', e); }
  try {
    if (window.deck && window.deck.onSocialLink) window.deck.onSocialLink(sfOnLink);
    if (window.deck && window.deck.onSocialCtx) window.deck.onSocialCtx(sfCtxMenu);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:ipc', e); }
  try {
    for (const key of Object.keys(SF_SITES)) {
      const label = SF_SITES[key].label;
      deckPaletteExtra.push(
        { label: 'Show ' + label + ' feed', run: () => sfShow(key), hay: label.toLowerCase() + ' feed panel show social' },
        { label: 'Show/hide ' + label + ' feed', run: () => { sfState(key).on ? sfHide(key) : sfShow(key); }, hay: label.toLowerCase() + ' feed toggle' },
        { label: 'Close ' + label + ' feed', run: () => sfClose(key), hay: label.toLowerCase() + ' feed close unload' },
        { label: 'Unload ' + label + ' feed', run: () => sfUnload(key), hay: label.toLowerCase() + ' feed unload memory' },
        { label: 'Open ' + label + ' feed in a slot', run: () => sfToSlot(key), hay: label.toLowerCase() + ' feed slot' },
        { label: 'Sign in to ' + label, run: () => sfSignIn(key), hay: label.toLowerCase() + ' sign in login feed' },
        { label: 'Sign out of ' + label, run: () => sfSignOut(key), hay: label.toLowerCase() + ' sign out logout feed' }
      );
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:palette', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      sfShow, sfHide, sfClose, sfUnload, sfState: (key) => { const st = sfState(key); return { on: st.on, signedIn: st.signedIn, url: (() => { try { return st.wv ? st.wv.getURL() : ''; } catch (e) { return ''; } })(), width: sfWidth(key) }; },
      sfPanelSync, sfToSlot
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('289-social-feeds:export', e); }
