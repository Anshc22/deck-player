  // ——— Library & recommendation preferences (Settings) ———
  // Stored in localStorage; read through these helpers everywhere.
  const DECK_PREFS = {
    hideWatched: 'deck_hide_watched',        // '1' (default) / '0' (Up Next)
    hideWatchedVod: 'deck_hide_watched_vod', // '1' / '0' (VOD browser; falls back to hideWatched)
    showShorts: 'deck_show_shorts',          // '0' (default) / '1'
    rememberChannels: 'deck_remember_channels' // '1' (default) / '0'
  };
  function deckPrefOn(name, def) {
    try { const v = (typeof deckPrefGet === 'function') ? deckPrefGet(DECK_PREFS[name]) : localStorage.getItem(DECK_PREFS[name]); return v == null ? !!def : v === '1'; } catch (e) { return !!def; }
  }
  function deckHideWatched() { return deckPrefOn('hideWatched', true); }
  function deckHideWatchedVod() {
    try { const v = (typeof deckPrefGet === 'function') ? deckPrefGet(DECK_PREFS.hideWatchedVod) : localStorage.getItem(DECK_PREFS.hideWatchedVod); return v == null ? deckHideWatched() : v === '1'; } catch (e) { return deckHideWatched(); }
  }
  function deckShowShorts() { return deckPrefOn('showShorts', false); }
  function deckRememberChannels() { return deckPrefOn('rememberChannels', true); }
  // Fully watched by the user's threshold (watch log or resume point).
  function deckIsWatched(url, snapshot) {
    try {
      const w = deckWatchInfo(url, snapshot);
      if (w && w.done) return true;
      if (w && w.manualUnwatched) return false;
      const r = getResume(url, snapshot);
      if (r && r.dur && r.t / r.dur * 100 >= deckWatchedPct(url, snapshot)) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:21', e); }
    return false;
  }
  // A YouTube Shorts URL / item (explicit /shorts/ link or flagged item).
  function deckIsShortItem(it) {
    try { return !!(it && (it.short || /youtube\.com\/shorts\//.test(String(it.url || '')))); } catch (e) { return false; }
  }

  function deckPrefsFill() {
    try {
      const pct = document.getElementById('setWatchedPct');
      if (pct) pct.value = String(deckWatchedPct());
      const set = (id, on) => { const el = document.getElementById(id); if (el) el.checked = on; };
      set('setHideWatched', deckHideWatched());
      set('setHideWatchedVod', deckHideWatchedVod());
      set('setShowShorts', deckShowShorts());
      set('setRememberChannels', deckRememberChannels());
      const info = document.getElementById('setChannelsInfo');
      if (info) { let n = 0; try { n = Object.keys(deckViewedChannels()).length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:38', e); } info.textContent = n ? n + ' remembered' : 'none yet'; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:39', e); }
  }
  function deckPrefsChanged(what) {
    try { const rp = document.getElementById('relatedPanel'); if (rp && rp.style.display !== 'none') deckRelatedFetch(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:42', e); }
    try { if (typeof renderRelated === 'function') renderRelated(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:43', e); }
    try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:44', e); }
    try { if (typeof deckUploadsDecorate === 'function') deckUploadsDecorate(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:45', e); }
    try { document.dispatchEvent(new CustomEvent('deck-prefs', { detail: what })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:46', e); }
  }
  try {
    const pct = document.getElementById('setWatchedPct');
    if (pct) pct.addEventListener('change', () => {
      const v = Math.max(50, Math.min(100, parseFloat(pct.value) || 95));
      pct.value = String(v);
      localStorage.setItem('deck_watched_pct', String(v));
      errorLine.textContent = 'Videos now count as fully watched at ' + v + '%.';
      deckPrefsChanged('watchedPct');
    });
    [['setHideWatched', 'hideWatched'], ['setHideWatchedVod', 'hideWatchedVod'], ['setShowShorts', 'showShorts'], ['setRememberChannels', 'rememberChannels']].forEach(([id, name]) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', () => {
        if (name === 'hideWatched' && localStorage.getItem(DECK_PREFS.hideWatchedVod) == null) {
          localStorage.setItem(DECK_PREFS.hideWatchedVod, deckHideWatchedVod() ? '1' : '0');
        }
        localStorage.setItem(DECK_PREFS[name], el.checked ? '1' : '0');
        deckPrefsChanged(name);
      });
    });
    const forget = document.getElementById('setForgetChannels');
    if (forget) forget.addEventListener('click', () => {
      try { localStorage.removeItem('deck_viewed_channels_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:66', e); }
      deckPrefsFill();
      errorLine.textContent = 'Remembered channels cleared.';
    });
    settingsBtn.addEventListener('click', () => setTimeout(deckPrefsFill, 120));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:71', e); }

  // ——— Keep playing when minimized ———
  // The default used to be "Pause all"; you asked for playback to continue, so
  // the stored "Pause all" (saved as a default) switches once to "Keep
  // playing". Settings → "When window hidden" still offers pausing.
  try {
    if (!localStorage.getItem('deck_bg_mode_v2')) {
      if (localStorage.getItem('deck_bg_mode') === 'pause-all') localStorage.setItem('deck_bg_mode', 'always');
      localStorage.setItem('deck_bg_mode_v2', '1');
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:82', e); }

  // ——— Fullscreen: fill the screen, keep the slot controls usable ———
  // 1. The normal-window height cap no longer applies in fullscreen (it left
  //    the lower part of the screen black).
  // 2. The YouTube page player (webview) does not re-lay out by itself when
  //    its frame goes fullscreen: nudge it so it fills the new size.
  // 3. Popups (slot settings / speed, slot menu, tooltips, confirm dialogs)
  //    open outside the fullscreen element and so were invisible: they are
  //    moved into it while fullscreen is on, and back afterwards.
  // 4. Close / focus / swap / theater show with the rest of the slot chrome.
  const DECK_FS_FLOATERS = '.slot-popup, #deckFloatTip, #deckThumbWatchBtn, .deck-ctx-menu, .queue-tools-pop, .modal-backdrop.open, #fxModal.open, .palette-backdrop.open, .deck-toast';
  function deckFsNudgeWebviews(root) {
    try {
      (root || document).querySelectorAll('webview').forEach((w) => {
        const kick = () => {
          try { w.style.width = '99.9%'; requestAnimationFrame(() => { w.style.width = '100%'; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:98', e); }
          try { w.executeJavaScript('dispatchEvent(new Event("resize"))'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:99', e); }
        };
        kick(); setTimeout(kick, 350); setTimeout(kick, 1200);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:103', e); }
  }
  function deckFsAdopt(el) {
    const fe = document.fullscreenElement;
    if (!fe || !el || fe.contains(el) || el === fe) return;
    if (el.parentNode !== document.body) return;
    el.dataset.fsAdopted = '1';
    fe.appendChild(el);
  }
  function deckFsRelease() {
    document.querySelectorAll('[data-fs-adopted="1"]').forEach((el) => {
      try { delete el.dataset.fsAdopted; document.body.appendChild(el); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:114', e); }
    });
  }
  const deckFsObserver = (muts) => {
    if (!document.fullscreenElement) return;
    muts.forEach((m) => m.addedNodes.forEach((n) => { try { if (n.nodeType === 1 && n.matches && n.matches(DECK_FS_FLOATERS)) deckFsAdopt(n); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:119', e); } }));
  };
  try { deckBodyObserve(deckFsObserver, { subtree: false }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:121', e); }
  document.addEventListener('fullscreenchange', () => {
    try {
      const fe = document.fullscreenElement;
      document.documentElement.classList.toggle('deck-fs', !!fe);
      if (fe) {
        document.querySelectorAll(DECK_FS_FLOATERS).forEach(deckFsAdopt);
        deckFsNudgeWebviews(fe);
      } else {
        deckFsRelease();
        deckFsNudgeWebviews(document);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:133', e); }
  });
  // Closing the slot that is fullscreen also leaves fullscreen (else a blank
  // fullscreen frame stays up).
  document.addEventListener('click', (e) => {
    try {
      const b = e.target && e.target.closest ? e.target.closest('.close-slot') : null;
      const fe = document.fullscreenElement;
      if (b && fe && fe.contains(b)) document.exitFullscreen().catch(() => {});
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:142', err); }
  }, true);

  // ——— Live chats follow the theme ———
  // Twitch / YouTube / Kick chat panes are other sites; main injects a small
  // stylesheet into them built from these colours. Re-sent whenever the theme
  // or accent changes (class / inline variables on <html>).
  let deckChatThemeLast = '';
  function deckSendChatTheme() {
    try {
      if (!window.deck || !window.deck.setChatTheme) return;
      const cs = getComputedStyle(document.documentElement);
      const v = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
      const c = {
        bg: v('--bg', '#12151a'), raised: v('--bg-raised', '#1a1f26'), inset: v('--bg-inset', '#0c0e12'),
        text: v('--text', '#e9e7e0'), dim: v('--text-dim', '#8b93a1'), line: v('--line', '#2a3038'),
        accent: v('--focus', '#ffb64a'), onAccent: v('--on-accent', '#1a0d08')
      };
      const key = JSON.stringify(c);
      if (key === deckChatThemeLast) return;
      deckChatThemeLast = key;
      window.deck.setChatTheme(c);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:164', e); }
  }
  let deckChatThemeT = 0;
  try {
    new MutationObserver(() => { clearTimeout(deckChatThemeT); deckChatThemeT = setTimeout(deckSendChatTheme, 150); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('37-prefs-fullscreen-bg:170', e); }
  setTimeout(deckSendChatTheme, 500);
