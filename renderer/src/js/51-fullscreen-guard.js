  // ——— Fullscreen guard: never leave a blank fullscreen slot ———
  // Sometimes a slot went fullscreen and showed only its empty background
  // (#05060a) with the controls on top. Cause: YouTube's own ⛶ button puts the
  // embed's iframe in fullscreen and Deck upgrades that to the slot frame; the
  // iframe then keeps its size but loses its picture (compositing surface).
  // Nothing short of re-creating the player brings it back, so:
  //   • a few moments after a slot enters (or leaves) fullscreen the main
  //     process checks whether the video area is actually painted
  //   • if every sampled pixel is the empty-slot colour, the player is rebuilt
  //     in place — still fullscreen, resuming at the same time for videos
  //   • the YouTube page player (webview) is also checked for its layout
  //     (video filling the screen) and for crashes
  const FSG = { gen: 0, repairs: 0, lastRepair: 0 };
  const FSG_ROUNDS = [800, 1800, 3400, 6000];
  const FSG_KINDS = /^(youtube|youtube-channel|twitch|twitch-vod|kick|kick-vod|rumble|trovo|facebook)$/;
  function fsgSlotOf(frame) { const n = parseInt(frame && frame.getAttribute('data-slot'), 10); return isFinite(n) ? n : -1; }
  function fsgPlayerEl(i) { return screens[i] && screens[i].querySelector('iframe, webview, .twapi-wrap, .nv-wrap, video'); }
  async function fsgBlank(i) {
    const sc = screens[i];
    if (!sc || !window.deck || !window.deck.paintProbe) return null;
    const r = sc.getBoundingClientRect();
    if (r.width < 120 || r.height < 80) return null;
    // Empty-slot colour AND pure black: a dead decoder / collapsed player
    // shows black (#000), not the slot background — both count as blank.
    let e = null, b = null;
    try {
      const res = await window.deck.paintProbe({ x: r.left + r.width * 0.15, y: r.top + r.height * 0.22, w: r.width * 0.7, h: r.height * 0.56, color: [5, 6, 10] });
      if (res && res.ok) e = res.frac;
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:29', err); }
    try {
      const res2 = await window.deck.paintProbe({ x: r.left + r.width * 0.15, y: r.top + r.height * 0.22, w: r.width * 0.7, h: r.height * 0.56, color: [0, 0, 0] });
      if (res2 && res2.ok) b = res2.frac;
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:33', err); }
    if (e == null && b == null) return null;
    return { e: e || 0, b: b || 0 };
  }
  // Player position: native video clock, else tracked YouTube time.
  function fsgPos(i) {
    try {
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && isFinite(v.currentTime)) return { t: v.currentTime, paused: !!v.paused };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:42', e); }
    try {
      const s = slots[i];
      if (s && typeof s.ytTime === 'number' && isFinite(s.ytTime)) {
        let paused = !!s.userPaused;
        try { if (typeof pausedGlobal !== 'undefined' && pausedGlobal) paused = true; } catch (err) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:47', err); }
        return { t: s.ytTime, paused };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:50', e); }
    return null;
  }
  // Frozen picture? A dark scene looks identical to a dead player, so blank
  // only counts when the position isn't advancing — and never for a video
  // the viewer deliberately paused.
  function fsgFrozen(i) {
    const s = slots[i];
    try {
      // Still loading data (not stalled): not frozen, whatever the paint.
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && v.readyState < 2) return false;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:62', e); }
    const p = fsgPos(i);
    if (!p) return true;
    if (p.paused) return false;
    const last = s._fsLastPos;
    s._fsLastPos = p.t;
    if (last == null) return false;
    return Math.abs(p.t - last) < 0.5;
  }
  // Re-create the player (still fullscreen), resuming videos where they were.
  function fsgRepair(i, why) {
    const s = slots[i];
    if (!s || !s.parsed || !FSG_KINDS.test(s.parsed.kind)) return false;
    if (Date.now() - FSG.lastRepair < 2500) return false;
    FSG.lastRepair = Date.now(); FSG.repairs++;
    s._fsSettle = Date.now() + 9000;   // the new player is loading: not blank-judged yet
    s._fsBlank = 0;
    s._fsLastPos = null;
    const p = s.parsed;
    let t = 0;
    try {
      if (p.kind === 'youtube' || p.kind === 'youtube-channel') {
        const live = (function() { try { return deckYtSlotLive(s); } catch (e) { return false; } })();
        t = live ? 0 : Math.floor(s.ytTime || 0);
        if (t > 5) p._resumeStart = t; else delete p._resumeStart;
        s._ytPage = null;   // the page-player fallback may run again
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:89', e); }
    try { rebuildSlotMedia(i); } catch (e) { try { slotRetry(i); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:90', e2); } }
    try { delete p._resumeStart; } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:91', e); }
    try { errorLine.textContent = 'Slot ' + (i + 1) + ': the fullscreen picture was blank (' + why + ') — reloaded' + (t > 5 ? ' and resumed at ' + fmtTime(t) : '') + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:92', e); }
    return true;
  }
  // YouTube page player: the video must fill the screen (page CSS + resize).
  async function fsgPageLayout(el) {
    try {
      if (!el || el.tagName !== 'WEBVIEW' || !el.dataset.ytPage || !el.isConnected) return;
      const r = await el.executeJavaScript('(() => { const p = document.querySelector("#movie_player"); if (!p) return null; const b = p.getBoundingClientRect(); return { w: b.width, h: b.height, vw: innerWidth, vh: innerHeight }; })()');
      if (!r || r.w < r.vw * 0.97 || r.h < r.vh * 0.92) {
        try { await el.insertCSS(DECK_YT_PAGE_CSS); } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:101', e); }
        try { el.executeJavaScript('dispatchEvent(new Event("resize"))'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:102', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:104', e); }
  }
  function fsgNudge(i) {
    try {
      const sc = screens[i];
      if (!sc) return;
      sc.querySelectorAll('iframe, webview').forEach((el) => {
        try { el.style.width = 'calc(100% - 1px)'; requestAnimationFrame(() => { el.style.width = ''; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:111', e); }
        if (el.tagName === 'WEBVIEW') { try { el.executeJavaScript('dispatchEvent(new Event("resize"))'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:112', e); } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:114', e); }
  }
  // One check of slot i; frame = the fullscreen element (null when leaving).
  async function fsgCheck(i, frame, gen, round) {
    if (gen !== FSG.gen) return;
    if (frame && document.fullscreenElement !== frame) return;
    const s = slots[i];
    if (!s || !s.parsed || !FSG_KINDS.test(s.parsed.kind)) return;
    if (Date.now() < (s._fsSettle || 0)) return;
    const el = fsgPlayerEl(i);
    // A slot whose player is gone entirely (or has no size) — rebuild.
    if (!el) { fsgRepair(i, 'no player'); return; }
    const rc = el.getBoundingClientRect();
    if (round >= 1 && (rc.width < 20 || rc.height < 20)) { fsgRepair(i, 'player collapsed'); return; }
    fsgNudge(i);
    try { await fsgPageLayout(el); } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:129', e); }
    // Loading slots legitimately show the empty background for a moment.
    if (Date.now() - (s.touchedAt || 0) < 9000) return;
    const f = await fsgBlank(i);
    if (gen !== FSG.gen || f == null) return;
    if (Math.max(f.e, f.b) >= 0.97) {
      // Pure black needs a second opinion: a dark scene looks identical, so
      // it only counts on a frozen picture (paused videos are the viewer's
      // own frame). Empty-slot background always counts, as before.
      const blackOnly = f.b >= 0.97 && f.e < 0.97;
      if (!blackOnly || fsgFrozen(i)) {
        s._fsBlank = (s._fsBlank || 0) + 1;
        // Two blank looks in a row (or the last round)
        if (s._fsBlank >= 2 || round >= FSG_ROUNDS.length - 1) { s._fsBlank = 0; fsgRepair(i, f.b >= 0.97 ? 'black screen' : 'nothing drawn'); }
      } else s._fsBlank = 0;
    } else s._fsBlank = 0;
  }
  function fsgRun(i, frame) {
    try {
      // Fullscreen transitions flash black: judging the 800ms round used to
      // rebuild healthy players (losing state and glitching player chrome).
      // Genuine blanks persist well past this settle window.
      if (slots[i]) slots[i]._fsSettle = Math.max(slots[i]._fsSettle || 0, Date.now() + 2500);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:152', e); }
    const gen = ++FSG.gen;
    FSG_ROUNDS.forEach((ms, round) => setTimeout(() => { fsgCheck(i, frame, gen, round).catch(() => {}); }, ms));
  }
  let fsgLast = -1;
  document.addEventListener('fullscreenchange', () => {
    try {
      const fe = document.fullscreenElement;
      if (fe && fe.classList && fe.classList.contains('screen-frame')) {
        const i = fsgSlotOf(fe);
        if (i >= 0) { fsgLast = i; fsgRun(i, fe); }
      } else if (!fe && fsgLast >= 0) {
        // Back to the grid: the slot must not come back blank either.
        const i = fsgLast; fsgLast = -1;
        fsgRun(i, null);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:168', e); }
  });
  // Webviews: a crashed / gone guest reloads the slot (once every few seconds).
  const fsgWired = new WeakSet();
  function fsgWireWebview(w) {
    if (!w || fsgWired.has(w)) return;
    fsgWired.add(w);
    let last = 0;
    const gone = () => {
      if (Date.now() - last < 5000) return;
      last = Date.now();
      try {
        const i = frames.findIndex((f, k) => f && screens[k] && screens[k].contains(w));
        if (i >= 0 && slots[i]) setTimeout(() => { try { if (screens[i].contains(w) || !fsgPlayerEl(i)) { errorLine.textContent = 'Slot ' + (i + 1) + ': the page player stopped — reloading.'; slotRetry(i); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:181', e); } }, 400);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:182', e); }
    };
    ['crashed', 'render-process-gone', 'destroyed'].forEach(ev => { try { w.addEventListener(ev, gone); } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:184', e); } });
  }
  try {
    document.querySelectorAll('webview').forEach(fsgWireWebview);
    deckBodyObserve((ms) => ms.forEach(m => m.addedNodes.forEach(n => {
      try { if (n.nodeType === 1) { if (n.tagName === 'WEBVIEW') fsgWireWebview(n); else if (n.querySelectorAll) n.querySelectorAll('webview').forEach(fsgWireWebview); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:189', e); }
    })));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:191', e); }
  try {
    Object.assign(window.__deck25, {
      fsGuard: () => ({ repairs: FSG.repairs, gen: FSG.gen }),
      fsBlankFrac: (i) => fsgBlank(i),
      fsCheckNow: (i) => { const fe = document.fullscreenElement; fsgRun(i, fe && fe.classList && fe.classList.contains('screen-frame') ? fe : null); return true; },
      fsFrozen: (i) => fsgFrozen(i), fsPos: (i) => fsgPos(i)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('51-fullscreen-guard:199', e); }
