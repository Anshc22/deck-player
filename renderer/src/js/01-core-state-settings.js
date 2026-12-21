  const DECK_PANELS = {
    xfeed: { label: 'X feed' },
    vod: { label: 'VOD browser' },
    related: { label: 'Up next' },
    history: { label: 'History & stats' },
    aiusage: { label: 'AI usage & statistics' },
    playlists: { label: 'Playlists' },
    queue: { label: 'Media library' },
    library: { label: 'Library' },
    transcript: { label: 'Transcript' },
    airecap: { label: 'AI recap' },
    mem: { label: 'Memory usage' }
  };
  let hpTimer = 0, hpSeq = 0, hpActive = null, hpPendingCard = null, hpInStop = false;
  const DECK_SLEEPFADE = { atEnd: null, fading: false, fadeT: null, pollT: null, orig: {} };
  let audioOnly = false;
  const deckPaletteExtra = [];
  try { window.__deckBootCount = (window.__deckBootCount || 0) + 1; } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:1', e); }
  // Skip identical DOM writes. Dozens of periodic painters re-assign the same
  // title / class / text every tick; each write still invalidates style,
  // re-triggers hover tooltips and resets text selection. Unchanged values
  // are now no-ops. innerHTML and src are deliberately NOT guarded (re-setting
  // them is how callers rebind handlers or reload frames).
  try {
    if (!window.__deckSameWriteGuard) {
      window.__deckSameWriteGuard = true;
      const guardProp = (proto, prop, same) => {
        const d = Object.getOwnPropertyDescriptor(proto, prop);
        if (!d || !d.set || !d.get) return;
        Object.defineProperty(proto, prop, { configurable: true, enumerable: d.enumerable, get: d.get,
          set(v) { if (same(this, v, d.get)) return; d.set.call(this, v); } });
      };
      guardProp(HTMLElement.prototype, 'title', (el, v, get) => get.call(el) === String(v));
      guardProp(Element.prototype, 'className', (el, v, get) => typeof v === 'string' && get.call(el) === v);
      // Plain-text elements only: textContent='x' on an element with child
      // elements must still strip those children.
      guardProp(Node.prototype, 'textContent', (el, v, get) => el.nodeType === 1 && !el.firstElementChild && v != null && get.call(el) === String(v));
      const SA = Element.prototype.setAttribute, NOGUARD = { src: 1, srcdoc: 1, data: 1, href: 1 };
      Element.prototype.setAttribute = function(k, v) {
        if (!NOGUARD[String(k).toLowerCase()] && this.getAttribute(k) === String(v)) return;
        return SA.call(this, k, v);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:27', e); }
  // Memory caps for every hls.js player (Kick, Twitch VODs, direct streams):
  // the library default buffers up to 60 MB ahead per stream, which in a
  // 6–9 slot grid adds up to hundreds of MB. Call sites can still override.
  function deckCapHls() {
  try {
    if (window.Hls && !window.Hls.__deckCapped) {
      const BaseHls = window.Hls;
      const DeckHls = class extends BaseHls {
        constructor(cfg) { super(Object.assign({ maxBufferLength: 20, maxMaxBufferLength: 60, maxBufferSize: 30 * 1000 * 1000, backBufferLength: 30 }, cfg || {})); }
      };
      DeckHls.__deckCapped = true;
      window.Hls = DeckHls;
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:41', e); }
  }
  const MAX_SLOTS = 16;
  const playersEl = document.getElementById('players');
  const stage = document.getElementById('stage');
  const form = document.getElementById('loadForm');
  const input = document.getElementById('urlInput');
  const errorLine = document.getElementById('errorLine');
  const tallyLight = document.getElementById('tallyLight');
  const statusReadout = document.getElementById('statusReadout');
  const reel = document.getElementById('reel');
  const chips = document.getElementById('chips');
  const favReel = document.getElementById('favReel');
  const favChips = document.getElementById('favChips');
  const chatToggle = document.getElementById('chatToggle');
  const chatAllToggle = document.getElementById('chatAllToggle');
  const layoutToggle = document.getElementById('layoutToggle');
  try { if (layoutToggle) layoutToggle.title = 'Choose slot count (1/2/4/6/9)'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:58', e); }
  const focusToggle = document.getElementById('focusToggle');
  const syncToggle = document.getElementById('syncToggle');
  const detachChatBtn = document.getElementById('detachChatBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const chatBody = document.getElementById('chatBody');
  const chatTabs = document.getElementById('chatTabs');
  const pinToggle = document.getElementById('pinToggle');
  const miniToggle = document.getElementById('miniToggle');
  const pasteBtn = document.getElementById('pasteBtn');
  const stopBtn = document.getElementById('stopBtn');
  const undoCloseBtn = document.getElementById('undoCloseBtn');
  const favAddBtn = document.getElementById('favAddBtn');
  const resizer = document.getElementById('resizer');
  const vResizer = document.getElementById('vResizer');
  const chatPanel = document.getElementById('chatPanel');
  const chatOpacity = document.getElementById('chatOpacity');
  const slotPicker = document.getElementById('slotPicker');
  const urlHistoryList = document.getElementById('urlHistory');
  const settingsModal = document.getElementById('settingsModal');

  const slots = [null, null, null, null, null, null, null, null, null];
  let activeSlot = 0;
  let layoutCount = 1;
  let chatMode = 'side';
  let chatStackAll = false;
  let activeChatTab = 0;
  let focusMode = false;
  let syncPlay = true;
  let pausedGlobal = false;
  const liveStatus = {};
  const ytLiveVideo = {};  // channel URL -> current live videoId (key-free detect)
  // Session floor: Windows notifications (and automatic queue adds) only cover
  // content from while the app is open — never backlog from before launch.
  var deckSessionBootTs = Date.now();
  try { window.__deckBootTs = deckSessionBootTs; } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:93', e); }
  var deckSessionBootSkew = 5 * 60 * 1000;
  // Avatar store (declared here so early renders can use it safely).
  var AVATAR_MAP_KEY = 'deck_avatars_v2';
  var avatarMap = null;
  var avatarInflight = null;
  let closedStack = []; // recently closed for undo
  let appSettings = {
  startMinimized: false, minimizeToTray: false, startOnBoot: false, autoResume: true,
  defaultLayout: 1, maxConcurrent: 4, autoQuality: true, uiScale: 1, highContrast: false,
  twitchClientId: '', youtubeApiKey: '', chatReadOnly: false, seekSeconds: 10,
  seekBackSeconds: 10, seekFwdSeconds: 10
  };

  const frames = Array.from({ length: MAX_SLOTS }, (_, i) => document.querySelector('.screen-frame[data-slot="'+i+'"]'));
  const screens = Array.from({ length: MAX_SLOTS }, (_, i) => document.getElementById('screen'+i));

  function emptyHtml(n) {
    return '<div class="screen-empty"><p>Slot '+(n+1)+' empty</p><p class="hint">Paste a link below or drop a favorite / queue item · Alt+'+(n+1)+'</p></div>';
  }

  // ——— Settings ———
  async function loadAppSettings() {
    try {
      if (window.deck && window.deck.getSettings) {
        appSettings = Object.assign(appSettings, await window.deck.getSettings());
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:120', e); }
    applyAppSettings();
  }
  function applyAppSettings() {
    document.documentElement.style.setProperty('--ui-scale', String(appSettings.uiScale || 1));
    document.documentElement.classList.toggle('high-contrast', !!appSettings.highContrast);
    // The default layout applies at startup and when the default itself is
    // changed — not on every unrelated settings change (that used to snap a
    // hand-picked empty grid back to the default).
    const dl = +appSettings.defaultLayout;
    if (dl >= 1 && dl <= MAX_SLOTS && dl !== deckAppliedDefaultLayout && !slots.some(Boolean)) {
      // A default above 1 is an explicit grid choice — auto-fit would shrink
      // the empty grid straight back to 1, so it is paused for this session.
      try {
        if (dl > 1) layoutAutoFit = false;
        else layoutAutoFit = localStorage.getItem('deck_layout_autofit') !== '0';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:136', e); }
      layoutCount = dl;
      applyLayout();
    }
    if (dl) deckAppliedDefaultLayout = dl;
    try { if (typeof spdSyncPlatFromApp === 'function') spdSyncPlatFromApp(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:spdSync', e); }
  }
  var deckAppliedDefaultLayout = 0;

  // More menu
  const moreBtn = document.getElementById('moreBtn');
  const moreMenu = document.getElementById('moreMenu');
  if (moreBtn && moreMenu) {
    const syncMoreAria = () => moreBtn.setAttribute('aria-expanded', String(moreMenu.classList.contains('open')));
    syncMoreAria();
    try { new MutationObserver(syncMoreAria).observe(moreMenu, { attributes: true, attributeFilter: ['class'] }); } catch (_) {}
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try { updateSpotifyMenu(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:150', err); }
      moreMenu.classList.toggle('open');
      syncMoreAria();
    });
    document.addEventListener('click', () => moreMenu.classList.remove('open'));
    moreMenu.addEventListener('click', (e) => { e.stopPropagation(); });
    // Picking an action closes the menu (group labels / padding / the pin
    // toggle keep it open). Capture phase: actions that stop propagation
    // (Mixer…) still close it.
    moreMenu.addEventListener('click', (e) => {
      const t = e.target;
      if (!t || !t.closest || t.closest('.menu-pin, .more-sort-btn')) return;
      const b = t.closest('button');
      if (b && !b.disabled) setTimeout(() => moreMenu.classList.remove('open'), 0);
    }, true);
  }
  const theaterBtn = document.getElementById('theaterBtn');
  if (theaterBtn) {
    theaterBtn.addEventListener('click', () => toggleTheater());
    tip(theaterBtn, 'Theater mode: video + chat only (T or Esc exits)');
  }

  // Updates: manual check + status from main
  let updateReady = false;
  let updateReadyVersion = '';
  let updateBusy = false;
  const updateBtn = document.getElementById('updateBtn');
  // Update #updateBtn's label in place without replacing its <svg class="dk-action-icon">,
  // preventing DeckActionIcons from tearing down / re-inserting icons and flickering the top bar.
  function setUpdateBtnLabel(text, iconName) {
    if (!updateBtn) return;
    if (iconName && updateBtn.getAttribute('data-action-icon') !== iconName) {
      updateBtn.setAttribute('data-action-icon', iconName);
    }
    let textNode = null;
    for (const n of updateBtn.childNodes) {
      if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim()) { textNode = n; break; }
    }
    if (textNode) {
      if (textNode.nodeValue !== text) textNode.nodeValue = text;
    } else {
      updateBtn.appendChild(document.createTextNode(text));
    }
    if (updateBtn.getAttribute('aria-label') !== text) updateBtn.setAttribute('aria-label', text);
    try { tip(updateBtn, text); } catch (_) {}
  }
  async function confirmAndInstallUpdate(ver) {
    const label = ver ? 'v' + ver : 'the new version';
    const msg = `Deck will close, silently install ${label}, and restart automatically. Your settings, library, and logins are kept.\n\nInstall and restart now?`;
    let ok = false;
    try {
      if (typeof deckConfirm === 'function') {
        ok = await deckConfirm(`Install Deck ${label} and restart?`, msg, 'Install & restart');
      } else {
        ok = window.confirm(msg);
      }
    } catch (_) { ok = false; }
    if (!ok) {
      errorLine.textContent = `Update ${label} ready — click “Restart to install” whenever you’re ready.`;
      return;
    }
    errorLine.textContent = `Closing Deck to install ${label} and restart…`;
    try {
      const r = await window.deck.quitAndInstall();
      if (r && r.ok === false && r.busy) {
        if (r.supersededBy) {
          updateReady = false;
          updateReadyVersion = '';
        }
        errorLine.textContent = r.error || 'A newer update is downloading…';
      } else if (r === false || (r && r.ok === false)) {
        // The downloaded-file record can outlive its file (cleanup tool, app
        // restart). Reset the ready state so the next click re-checks and
        // re-downloads instead of retrying an install that cannot start.
        updateReady = false;
        updateReadyVersion = '';
        setUpdateBtnLabel('Retry update', 'download');
        errorLine.textContent = 'Could not start installer: ' + ((r && r.error) || 'unknown error');
        if (r && r.retry) setTimeout(() => { runUpdateCheck().catch(() => {}); }, 400);
      }
    } catch (e) {
      updateReady = false;
      updateReadyVersion = '';
      setUpdateBtnLabel('Retry update', 'download');
      errorLine.textContent = 'Could not start installer: ' + String((e && e.message) || e);
      if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:181', e);
    }
  }
  async function runUpdateCheck() {
    if (updateBusy) return;
    updateBusy = true;
    // A second click while a check/download is in flight used to start a second
    // check, replacing the pending record the download fills in.
    try { await runUpdateCheckBody(); } finally { updateBusy = false; }
  }
  async function runUpdateCheckBody() {
    if (!window.deck || !window.deck.checkUpdates) {
      errorLine.textContent = 'Updates unavailable in this build.';
      return;
    }
    if (updateReady && window.deck.quitAndInstall) {
      await confirmAndInstallUpdate(updateReadyVersion);
      return;
    }
    errorLine.textContent = 'Checking for updates…';
    try {
      const res = await window.deck.checkUpdates();
      if (!res || !res.ok) {
        errorLine.textContent = (res && res.reason === 'dev')
          ? 'Update check runs in packaged builds — see README packaging.'
          : (res && res.reason === 'unconfigured')
            ? 'Updates aren’t set up for this build — add your GitHub owner/repo in Settings ▸ Update feed repo.'
            : 'Update check failed: ' + ((res && res.error) || 'unknown');
      } else if (!res.hasUpdate) {
        errorLine.textContent = 'Deck is up to date (v' + (res.version || '?') + ').';
      }
      // when an update exists, main sends update-status → available/downloaded
    } catch (e) {
      errorLine.textContent = 'Update check failed: ' + String((e && e.message) || e);
    }
  }
  if (updateBtn) {
    updateBtn.addEventListener('click', runUpdateCheck);
    tip(updateBtn, 'Check for Deck updates');
  }
  let updateDownloadStarted = false;
  function setUpdateProgressCircle(pct, version, active) {
    try {
      let el = document.getElementById('updateProgressRing');
      if (!active) {
        if (el) el.remove();
        return;
      }
      if (!el) {
        el = document.createElement('button');
        el.id = 'updateProgressRing';
        el.type = 'button';
        el.className = 'upd-ring';
        el.setAttribute('data-no-action-icon', '');
        el.innerHTML = '<span class="upd-ring-disc" aria-hidden="true"></span><span class="upd-ring-tip" role="tooltip"></span>';
        el.addEventListener('click', () => { try { runUpdateCheck(); } catch (_e) {} });
        const moreWrap = document.querySelector('.header-actions .more-wrap');
        const hdrActs = document.querySelector('.header-actions');
        if (moreWrap && moreWrap.parentNode) moreWrap.parentNode.insertBefore(el, moreWrap);
        else if (hdrActs) hdrActs.appendChild(el);
        else document.body.appendChild(el);
      }
      const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      const disc = el.querySelector('.upd-ring-disc');
      const tipEl = el.querySelector('.upd-ring-tip');
      if (disc) disc.style.setProperty('--upd-pct', String(clamped));
      const label = 'Updating' + (version ? ' v' + version : '') + ' · ' + clamped + '%';
      if (tipEl) tipEl.textContent = clamped + '%';
      el.title = label;
      el.setAttribute('aria-label', label);
      el.dataset.percent = String(clamped);
    } catch (_e) {}
  }
  function handleUpdateStatus(s) {
    if (!s) return;
    if (s.state === 'checking') {
      updateDownloadStarted = false;
      setUpdateProgressCircle(0, '', false);
      errorLine.textContent = 'Checking for updates…';
    } else if (s.state === 'available') {
      updateDownloadStarted = false;
      setUpdateProgressCircle(0, '', false);
      if (s.supersedes) {
        updateReady = false;
        updateReadyVersion = '';
      }
      errorLine.textContent = s.supersedes
        ? 'Newer update v' + (s.version || '?') + ' available (replaces v' + s.supersedes + ') — click to download & install.'
        : 'Update v' + (s.version || '?') + ' available — click “Check for updates” to download & install.';
      if (updateBtn && !updateReady) setUpdateBtnLabel('Download update v' + (s.version || ''), 'download');
    } else if (s.state === 'downloading') {
      if (updateReady && s.version && s.version !== updateReadyVersion) {
        updateReady = false;
        updateReadyVersion = '';
      }
      const hasPct = typeof s.percent === 'number' && Number.isFinite(s.percent);
      const pctNum = hasPct ? Math.max(0, Math.min(100, Math.round(s.percent))) : 0;
      const pctText = hasPct ? ' (' + pctNum + '%)' : '';
      setUpdateProgressCircle(pctNum, s.version || '', true);
      if (updateBtn && !updateReady) {
        const hoverLabel = 'Downloading update' + (s.version ? ' v' + s.version : '') + pctText + '…';
        updateBtn.title = hoverLabel;
        updateBtn.setAttribute('aria-label', hoverLabel);
        document.querySelectorAll('[data-pin-for="updateBtn"]').forEach((p) => {
          p.title = hoverLabel;
          p.setAttribute('aria-label', hoverLabel);
        });
      }
      if (!updateDownloadStarted) {
        updateDownloadStarted = true;
        errorLine.textContent = 'Downloading update v' + (s.version || '?') + '…';
      }
    } else if (s.state === 'downloaded') {
      updateDownloadStarted = false;
      setUpdateProgressCircle(100, s.version || '', false);
      updateReady = true;
      updateReadyVersion = s.version || '';
      errorLine.textContent = 'Update v' + (s.version || '') + ' verified & ready — click to install and restart.';
      if (updateBtn) setUpdateBtnLabel('Restart to install v' + (s.version || ''), 'refresh');
      confirmAndInstallUpdate(updateReadyVersion).catch(() => {});
    } else if (s.state === 'error') {
      updateDownloadStarted = false;
      setUpdateProgressCircle(0, '', false);
      errorLine.textContent = 'Update error: ' + (s.message || 'unknown');
    }
  }
  if (window.deck && window.deck.onUpdateStatus) {
    window.deck.onUpdateStatus(handleUpdateStatus);
  }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      updateStatus: handleUpdateStatus
    });
  } catch (_e) {}

  // Live watcher: notify on off→on transitions for favorites (any check path),
  // and keep the tray tooltip fresh. Interval-based so every updater benefits.
  // Session floor: only a channel seen OFF this session going ON notifies —
  // lives already running at boot (prev unk/undefined) never toast.
  let prevLiveSnapshot = null;
  // One "is live" alert per live session. A previously live channel re-arms
  // after a sustained OFF run while the network was up. A reconnect or a
  // stream that drops for a few seconds is not a new go-live. Shared by
  // both favorite-live watchers.
  const LIVE_GATE = { rec: {}, onlineAt: 0 };
  const LIVE_GATE_GRACE = 90000;
  try {
    const reset = at => {
      LIVE_GATE.onlineAt = at;
      Object.keys(LIVE_GATE.rec).forEach(url => { LIVE_GATE.rec[url].off = 0; });
    };
    window.addEventListener('online', () => { reset(Date.now()); });
    window.addEventListener('offline', () => { reset(Infinity); });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:236', e); }
  // ——— One live alert per channel per live session, app-wide ———
  // Every path that announces a go-live (favorite watcher, went-live notice,
  // automation rules, minimized pop, schedule "starting now") claims the
  // channel here first; only the first claim alerts (toast + Windows
  // notification). Stored in localStorage, so detached windows and restarts
  // share it. A channel re-arms only after it was seen OFF, with the network
  // up, for LIVE_ALERT_REARM straight — a reconnect, a dropped stream or a
  // checker that briefly disagrees is the same live session.
  const LIVE_ALERT_KEY = 'deck_live_alerts_v1';
  const LIVE_ALERT_REARM = 10 * 60000, LIVE_ALERT_KEEP = 3 * 86400000;
  function deckLiveAlertK(url) {
    try { return String(deckCanonUrl(url) || url || '').toLowerCase(); } catch (e) { return String(url || '').toLowerCase(); }
  }
  function deckLiveAlertsLoad() { try { return JSON.parse(localStorage.getItem(LIVE_ALERT_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function deckLiveAlertsSave(m) {
    try {
      const now = Date.now();
      Object.keys(m).forEach(k => { if (!m[k] || now - (m[k].at || 0) > LIVE_ALERT_KEEP) delete m[k]; });
      localStorage.setItem(LIVE_ALERT_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:256', e); }
  }
  // May this channel alert now? (read-only)
  function deckLiveAlertCan(url) {
    try {
      const r = deckLiveAlertsLoad()[deckLiveAlertK(url)];
      return !r || !!(r.offAt && Date.now() - r.offAt >= LIVE_ALERT_REARM);
    } catch (e) { return true; }
  }
  // Claim the alert: true once per live session, false for every repeat.
  function deckLiveAlertClaim(url) {
    try {
      if (!url) return true;
      const m = deckLiveAlertsLoad(), k = deckLiveAlertK(url), r = m[k];
      if (r && !(r.offAt && Date.now() - r.offAt >= LIVE_ALERT_REARM)) return false;
      m[k] = { at: Date.now() };
      deckLiveAlertsSave(m);
      return true;
    } catch (e) { return true; }
  }
  // Fed by the live sampler: OFF (network up) starts the re-arm clock, ON
  // before it runs out keeps the session going.
  function deckLiveAlertSeen(url, st) {
    try {
      const m = deckLiveAlertsLoad(), k = deckLiveAlertK(url), r = m[k];
      if (!r) return;
      if (st === 'off' && !r.offAt) { r.offAt = Date.now(); deckLiveAlertsSave(m); }
      else if (st === 'on' && r.offAt) { delete r.offAt; deckLiveAlertsSave(m); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:284', e); }
  }
  function deckLiveGateSample() {
    try {
      if (!navigator.onLine || Date.now() - LIVE_GATE.onlineAt < LIVE_GATE_GRACE) return;
      favorites.forEach(f => {
        const r = LIVE_GATE.rec[f.url] || (LIVE_GATE.rec[f.url] = { off: 0, notified: 0 });
        const st = liveStatus[f.url];
        if (st === 'off') r.off++;
        else if (st === 'on') { r.off = 0; r.seenLive = true; }
        else r.off = 0;
        // Two OFF samples in a row (~30 s) before the re-arm clock starts.
        if (st === 'on' || (st === 'off' && r.off >= 2)) deckLiveAlertSeen(f.url, st);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:298', e); }
  }
  function deckLiveNotifyGate(url) {
    try {
      const r = LIVE_GATE.rec[url] || (LIVE_GATE.rec[url] = { off: 0, notified: 0 });
      // Both watchers call here: enforce reconnect suppression at delivery,
      // not just while sampling. Old OFF samples cannot survive a reconnect.
      if (!navigator.onLine || Date.now() - LIVE_GATE.onlineAt < LIVE_GATE_GRACE) { r.off = 0; return false; }
      // First observed offline -> live needs one sample; previously live
      // channels need a longer offline run (~1 minute), even if live at boot.
      const need = r.notified || r.seenLive ? 4 : 1;
      if (r.off < need) return false;
      // Already announced this live session (any window, any path).
      if (!deckLiveAlertCan(url)) { r.off = 0; return false; }
      r.off = 0; r.notified = Date.now();
      return true;
    } catch (e) { return false; }
  }
  function diffLiveNotify() {
    try {
      // Offline: statuses are stale or unknown — no transitions to report.
      if (!navigator.onLine) return;
      const cur = {};
      favorites.forEach(f => { cur[f.url] = liveStatus[f.url] || 'unk'; });
      if (!prevLiveSnapshot) { prevLiveSnapshot = cur; }
      else {
        if (appSettings.notifyLive !== false && typeof deckNotify === 'function') {
          favorites.forEach(f => {
            if (cur[f.url] === 'on' && prevLiveSnapshot[f.url] !== 'on' && deckLiveNotifyGate(f.url)) {
              const identity = deckChannelNoticeIdentity(f.url, f);
              // "xQc is live — Just Chatting" (not the name twice).
              let what = '';
              try { const m = (typeof liveMeta !== 'undefined' && liveMeta[f.url]) || {}; what = String(m.title || m.game || '').replace(/\s+/g, ' ').trim().slice(0, 80); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:330', e); }
              deckNotify({ title: identity.name + ' is live', body: what || 'Click to watch', url: f.url,
                avatar: identity.avatar, channelName: identity.name, liveKey: f.url });
            }
          });
        }
        prevLiveSnapshot = cur;
      }
      deckLiveGateSample();
      const n = favorites.filter(f => liveStatus[f.url] === 'on').length;
      if (window.deck && window.deck.setTrayTip) {
        window.deck.setTrayTip(n ? ('Deck — ' + n + ' live') : 'Deck');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:343', e); }
  }
  setInterval(diffLiveNotify, 15000);
  setTimeout(diffLiveNotify, 20000);
  // QA hooks (test/qa/qa-live-alert-once.js): drive the watcher and the
  // alert record without waiting for the 15 s interval.
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      liveDiffTick: () => { diffLiveNotify(); return true; },
      liveAlerts: () => deckLiveAlertsLoad(),
      liveAlertsSet: (m) => { localStorage.setItem(LIVE_ALERT_KEY, JSON.stringify(m || {})); return true; },
      liveNotify: (p) => (typeof deckNotify === 'function' ? deckNotify(p) : null),
      liveWentLive: (url) => { const f = favorites.find(x => x.url === url); if (f && typeof deckOnFavWentLive === 'function') deckOnFavWentLive(f); return !!f; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:357', e); }
  if (window.deck && window.deck.onOpenLiveUrl) {
    window.deck.onOpenLiveUrl((d) => {
      const url = d && d.url;
      if (!url) return;
      // Clicking the notification focuses the exact slot when we know it.
      if (d && typeof d.slot === 'number' && d.slot >= 0 && d.slot < MAX_SLOTS &&
          slots[d.slot] && slots[d.slot].url === url) {
        setActiveSlot(d.slot);
        return;
      }
      let target = activeSlot;
      for (let k = 0; k < layoutCount; k++) {
        if (!slots[k]) { target = k; break; }
      }
      loadUrl(url, target);
    });
  }
  // Match an embed referrer URL back to the slot displaying that iframe/webview.
  function deckFindSlotForEmbedRef(refUrl, targetUrl) {
    try {
      const ref = String(refUrl || '');
      if (ref) {
        const refBase = ref.split('#')[0];
        const refPath = ref.split(/[?#]/)[0];
        // 1) Exact or origin+path match against a slot's iframe / webview src.
        for (let k = 0; k < MAX_SLOTS; k++) {
          const sc = screens[k];
          if (!sc) continue;
          const el = sc.querySelector('iframe, webview');
          const src = el && (el.getAttribute('src') || el.src || '');
          if (!src) continue;
          const srcBase = src.split('#')[0];
          const srcPath = src.split(/[?#]/)[0];
          if (srcBase === refBase || (refPath && srcPath === refPath)) {
            // For Twitch player.twitch.tv/?channel=..., distinguish slots by channel/video query param.
            if (/^https:\/\/player\.twitch\.tv\//i.test(refPath)) {
              try {
                const ru = new URL(ref), su = new URL(src);
                const rKey = (ru.searchParams.get('channel') || ru.searchParams.get('video') || '').toLowerCase();
                const sKey = (su.searchParams.get('channel') || su.searchParams.get('video') || '').toLowerCase();
                if (rKey && sKey && rKey !== sKey) continue;
              } catch (_) {}
            }
            return k;
          }
        }
        // 2) Channel / ID fallback for Kick, Twitch, YouTube, Rumble.
        const kChan = (ref.match(/player\.kick\.com\/([^/?#]+)/i) || String(targetUrl || '').match(/kick\.com\/([^/?#]+)/i) || [])[1];
        if (kChan) {
          const want = kChan.toLowerCase();
          for (let k = 0; k < MAX_SLOTS; k++) {
            const s = slots[k];
            if (s && s.parsed && s.parsed.kind === 'kick' && String(s.parsed.channel || '').toLowerCase() === want) return k;
          }
        }
        const twChan = (ref.match(/[?&]channel=([^&#]+)/i) || String(targetUrl || '').match(/twitch\.tv\/([^/?#]+)/i) || [])[1];
        if (twChan) {
          const want = decodeURIComponent(twChan).toLowerCase();
          for (let k = 0; k < MAX_SLOTS; k++) {
            const s = slots[k];
            if (s && s.parsed && s.parsed.kind === 'twitch' && String(s.parsed.channel || '').toLowerCase() === want) return k;
          }
        }
        const ytId = (ref.match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{6,})/i) || [])[1];
        if (ytId) {
          for (let k = 0; k < MAX_SLOTS; k++) {
            const s = slots[k];
            if (s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') && s.parsed.id === ytId) return k;
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:embed-slot', e); }
    return activeSlot;
  }
  // Embed link-outs: YouTube suggestions for a DIFFERENT video play inline
  // in the originating slot; "Watch on <Platform>" / "Visit KICK for HD quality"
  // and other player embed link-outs open inside Deck's integrated browser in
  // that slot. Returns which path was taken (used by tests).
  function deckRouteEmbedLink(d) {
    const url = d && d.url, refVid = d && d.refVid, targetVid = d && d.targetVid;
    if (!url) return 'none';
    if (d && (d.kind === 'embed-website' || d.kind === 'kick-website')) {
      const targetSlot = deckFindSlotForEmbedRef(d.refUrl, url);
      if (typeof deckWebsiteOpen === 'function') {
        let host = 'website';
        try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (_) {}
        try { errorLine.textContent = 'Opening ' + host + ' in Deck browser (slot ' + (targetSlot + 1) + ').'; } catch (_) {}
        try { deckWebsiteOpen(url, targetSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:embed-web-open', e); }
        return 'website';
      }
    }
    let slot = -1;
    try {
      for (let k = 0; k < MAX_SLOTS; k++) {
        const s = slots[k];
        if (s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') && s.parsed.id === refVid) { slot = k; break; }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:387', e); }
    if (slot >= 0 && targetVid && refVid && targetVid !== refVid) {
      try { errorLine.textContent = 'Playing suggestion in slot ' + (slot + 1) + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:389', e); }
      try { loadUrl(url, slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:390', e); }
      return 'inline';
    }
    if (slot >= 0 && typeof deckWebsiteOpen === 'function') {
      try { errorLine.textContent = 'Opening YouTube in Deck browser (slot ' + (slot + 1) + ').'; } catch (_) {}
      try { deckWebsiteOpen(url, slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:yt-web-open', e); }
      return 'website';
    }
    try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:393', e); }
    return 'external';
  }
  if (window.deck && window.deck.onOpenInSlot) {
    window.deck.onOpenInSlot((d) => { try { deckRouteEmbedLink(d); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01-core-state-settings:397', e); } });
  }

