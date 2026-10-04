  try { window.__deckBootCount = (window.__deckBootCount || 0) + 1; } catch (e) {}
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
  } catch (e) {}
  // Memory caps for every hls.js player (Kick, Twitch VODs, direct streams):
  // the library default buffers up to 60 MB ahead per stream, which in a
  // 6–9 slot grid adds up to hundreds of MB. Call sites can still override.
  try {
    if (window.Hls && !window.Hls.__deckCapped) {
      const BaseHls = window.Hls;
      const DeckHls = class extends BaseHls {
        constructor(cfg) { super(Object.assign({ maxBufferLength: 20, maxMaxBufferLength: 60, maxBufferSize: 30 * 1000 * 1000, backBufferLength: 30 }, cfg || {})); }
      };
      DeckHls.__deckCapped = true;
      window.Hls = DeckHls;
    }
  } catch (e) {}
  const MAX_SLOTS = 9;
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
  try { if (layoutToggle) layoutToggle.title = 'Choose slot count (1/2/4/6/9)'; } catch (e) {}
  const focusToggle = document.getElementById('focusToggle');
  const syncToggle = document.getElementById('syncToggle');
  const detachChatBtn = document.getElementById('detachChatBtn');
  const liveDashBtn = document.getElementById('liveDashBtn');
  const liveDash = document.getElementById('liveDash');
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
  // Avatar store (declared here so early renders can use it safely).
  var AVATAR_MAP_KEY = 'deck_avatars_v2';
  var avatarMap = null;
  var avatarInflight = null;
  let closedStack = []; // recently closed for undo
  let appSettings = {
  startMinimized: false, startOnBoot: false, autoResume: true,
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
    } catch (e) {}
    applyAppSettings();
  }
  function applyAppSettings() {
    document.documentElement.style.setProperty('--ui-scale', String(appSettings.uiScale || 1));
    document.documentElement.classList.toggle('high-contrast', !!appSettings.highContrast);
    // The default layout applies at startup and when the default itself is
    // changed — not on every unrelated settings change (that used to snap a
    // hand-picked empty grid back to the default).
    const dl = +appSettings.defaultLayout;
    if (dl && [1, 2, 4, 6, 9].includes(dl) && dl !== deckAppliedDefaultLayout && !slots.some(Boolean)) {
      // A default above 1 is an explicit grid choice — auto-fit would shrink
      // the empty grid straight back to 1, so it is paused for this session.
      try {
        if (dl > 1) layoutAutoFit = false;
        else layoutAutoFit = localStorage.getItem('deck_layout_autofit') !== '0';
      } catch (e) {}
      layoutCount = dl;
      applyLayout();
    }
    if (dl) deckAppliedDefaultLayout = dl;
  }
  var deckAppliedDefaultLayout = 0;

  // More menu
  const moreBtn = document.getElementById('moreBtn');
  const moreMenu = document.getElementById('moreMenu');
  if (moreBtn && moreMenu) {
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try { updateSpotifyMenu(); } catch (err) {}
      moreMenu.classList.toggle('open');
    });
    document.addEventListener('click', () => moreMenu.classList.remove('open'));
    moreMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      // Picking an action closes the menu (group labels / padding keep it open).
      const b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (b && !b.disabled) setTimeout(() => moreMenu.classList.remove('open'), 0);
    });
  }
  const theaterBtn = document.getElementById('theaterBtn');
  if (theaterBtn) {
    theaterBtn.addEventListener('click', () => toggleTheater());
    tip(theaterBtn, 'Theater mode: video + chat only (T or Esc exits)');
  }

  // Updates: manual check + status from main
  let updateReady = false;
  const updateBtn = document.getElementById('updateBtn');
  async function runUpdateCheck() {
    if (!window.deck || !window.deck.checkUpdates) {
      errorLine.textContent = 'Updates unavailable in this build.';
      return;
    }
    if (updateReady && window.deck.quitAndInstall) {
      errorLine.textContent = 'Restarting to install update…';
      try { await window.deck.quitAndInstall(); } catch (e) {}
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
  if (window.deck && window.deck.onUpdateStatus) {
    window.deck.onUpdateStatus((s) => {
      if (!s) return;
      if (s.state === 'checking') errorLine.textContent = 'Checking for updates…';
      else if (s.state === 'available') errorLine.textContent = 'Update found (v' + (s.version || '?') + ') — downloading…';
      else if (s.state === 'downloaded') {
        updateReady = true;
        errorLine.textContent = 'Update v' + (s.version || '') + ' ready — click “Check for updates” to restart and install.';
        if (updateBtn) updateBtn.textContent = 'Restart to install update';
      } else if (s.state === 'error') errorLine.textContent = 'Update error: ' + (s.message || 'unknown');
    });
  }

  // Live watcher: notify on off→on transitions for favorites (any check path),
  // and keep the tray tooltip fresh. Interval-based so every updater benefits.
  let prevLiveSnapshot = null;
  function diffLiveNotify() {
    try {
      const cur = {};
      favorites.forEach(f => { cur[f.url] = liveStatus[f.url] || 'unk'; });
      if (!prevLiveSnapshot) { prevLiveSnapshot = cur; }
      else {
        if (appSettings.notifyLive !== false && typeof deckNotify === 'function') {
          favorites.forEach(f => {
            if (cur[f.url] === 'on' && prevLiveSnapshot[f.url] !== 'on') {
              let liveName = f.label || '';
              try { if (typeof deckFriendlyLabel === 'function') liveName = deckFriendlyLabel(f.url, liveName); } catch (e) {}
              // "xQc is live — Just Chatting" (not the name twice).
              let what = '';
              try { const m = (typeof liveMeta !== 'undefined' && liveMeta[f.url]) || {}; what = String(m.title || m.game || '').replace(/\s+/g, ' ').trim().slice(0, 80); } catch (e) {}
              deckNotify({ title: String(liveName).replace(/^(twitch|kick|youtube)\s*·\s*/i, '') + ' is live', body: what || 'Click to watch', url: f.url });
            }
          });
        }
        prevLiveSnapshot = cur;
      }
      const n = favorites.filter(f => liveStatus[f.url] === 'on').length;
      if (window.deck && window.deck.setTrayTip) {
        window.deck.setTrayTip(n ? ('Deck — ' + n + ' live') : 'Deck');
      }
    } catch (e) {}
  }
  setInterval(diffLiveNotify, 15000);
  setTimeout(diffLiveNotify, 20000);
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
  // YouTube embed link-outs: a suggestion for a DIFFERENT video plays inline
  // in the originating slot; the YouTube logo/title (same video) opens in
  // the system browser. Returns which path was taken (used by tests).
  function deckRouteEmbedLink(d) {
    const url = d && d.url, refVid = d && d.refVid, targetVid = d && d.targetVid;
    if (!url) return 'none';
    let slot = -1;
    try {
      for (let k = 0; k < MAX_SLOTS; k++) {
        const s = slots[k];
        if (s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') && s.parsed.id === refVid) { slot = k; break; }
      }
    } catch (e) {}
    if (slot >= 0 && targetVid && refVid && targetVid !== refVid) {
      try { errorLine.textContent = 'Playing suggestion in slot ' + (slot + 1) + '.'; } catch (e) {}
      try { loadUrl(url, slot); } catch (e) {}
      return 'inline';
    }
    try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); } catch (e) {}
    return 'external';
  }
  if (window.deck && window.deck.onOpenInSlot) {
    window.deck.onOpenInSlot((d) => { try { deckRouteEmbedLink(d); } catch (e) {} });
  }

