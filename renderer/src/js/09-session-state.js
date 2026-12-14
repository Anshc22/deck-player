  // One owner for launch recovery and session checkpoints. Capture before any
  // launch action can change the last URL or the stored layout.
  const LAYOUT_CRASH_KEY = 'deck_crash_layout_v1';
  function deckSessionMainWindow() {
    try { const q = new URLSearchParams(location.search || ''); return !q.get('deckwindow') && !q.get('pip') && !q.get('workspace'); } catch (e) { return true; }
  }
  function deckWorkspacePlaybackWindow() { return !!new URLSearchParams(location.search).get('workspace'); }
  function deckSessionRead(raw) {
    try {
      const s = JSON.parse(raw || 'null');
      if (!s || !Array.isArray(s.slots)) return null;
      const savedSlots = Array.from({ length: MAX_SLOTS }, (_, i) => {
        const d = s.slots[i];
        return d && typeof d.url === 'string' && d.url.trim() ? Object.assign({}, d, { url: d.url.trim() }) : null;
      });
      const highest = savedSlots.reduce((n, d, i) => d ? i + 1 : n, 1);
      return Object.assign({}, s, { slots: savedSlots, layoutCount: Math.max(highest, Math.min(MAX_SLOTS, Math.max(1, Number(s.layoutCount) | 0))) });
    } catch (e) { return null; }
  }
  var deckSessionState = { main: deckSessionMainWindow(), phase: 'waiting', epoch: 0, internal: 0, requests: [], pending: {}, target: null, boot: null, last: '', safe: false };
  try {
    deckSessionState.boot = deckSessionRead(localStorage.getItem(LAYOUT_CRASH_KEY));
    deckSessionState.last = localStorage.getItem('deck_last_url') || '';
    deckSessionState.safe = new URLSearchParams(location.search || '').get('safe') === '1';
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:24', e); }
  var deckSessionStartupReady = new Promise(resolve => { deckSessionState.resolveStartup = resolve; });
  function deckSessionSlot(s) {
    if (!s || !s.url || s.private) return null;
    const d = {};
    ['url', 'label', 'kind', 'userPaused', 'solo', 'muted', 'volume', 'spotifyFull', 'quality', 'speed', 'cc', 'autoNext', 'autoClose', 'loopMode', 'shuffle', 'codec', 'pitch', 'note', 'tags', 'duckLevel', 'zoom', 'hist', 'hpos'].forEach(k => {
      if (s[k] !== undefined) d[k] = s[k];
    });
    return d;
  }
  function persistLayoutCrash() {
    const st = deckSessionState;
    if (!st || !st.main || st.phase === 'waiting' || st.phase === 'safe' || st.phase === 'idle') return;
    try {
      const snap = {
        version: 2, layoutCount, autoFit: st.target ? !!st.target.autoFit : layoutAutoFit,
        slots: Array.from({ length: MAX_SLOTS }, (_, i) => st.pending[i] || deckSessionSlot(slots[i])),
        ws: st.target ? st.target.ws : (typeof deckWorkspaceState === 'function' ? deckWorkspaceState() : { activeSlot, chatVisible, chatTab: activeChatTab })
      };
      snap.resume = Object.fromEntries(Object.entries(st.resume || {}).filter(([, r]) => r && snap.slots.some(s => s && s.url === r.u)));
      const payload = JSON.stringify(snap);
      if (st.lastPayload === payload) return;
      snap.savedAt = Date.now();
      const raw = JSON.stringify(snap);
      try { localStorage.setItem(LAYOUT_CRASH_KEY, raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:48', e); }
      if (!window.deck || !window.deck.saveSession || window.deck.saveSession(snap).ok) {
        st.lastPayload = payload; st.saveErrorShown = false;
      } else if (!st.saveErrorShown) {
        st.saveErrorShown = true; errorLine.textContent = 'Session could not be saved to disk; retrying.';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:54', e); }
  }
  function deckSessionUserEdit() {
    const st = deckSessionState;
    if ((!st.main && !deckWorkspacePlaybackWindow()) || st.internal) return;
    st.epoch++; st.phase = 'ready'; st.safe = false;
    st.pending = {}; st.target = null; st.boot = null; st.lastPayload = null;
  }
  function deckSessionAdoptBackup(raw) {
    const snap = deckSessionRead(raw);
    if (!snap || !deckSessionState.main) return;
    snap.savedAt = Date.now();
    deckSessionState.epoch++; deckSessionState.phase = 'idle';
    deckSessionState.pending = {}; deckSessionState.target = null;
    localStorage.setItem(LAYOUT_CRASH_KEY, JSON.stringify(snap));
    if (window.deck && window.deck.saveSession) window.deck.saveSession(snap);
  }
  function deckSessionCheckpointProgress() {
    if (!deckSessionState.main || !['ready', 'restoring'].includes(deckSessionState.phase)) return;
    const resume = {};
    Object.entries(deckSessionState.resume || {}).forEach(([key, r]) => {
      if (Object.values(deckSessionState.pending).some(s => s && s.url === r.u)) resume[key] = r;
    });
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = slots[i];
      if (!s || s.private || !s.url) continue;
      try {
        saveResumeForSlot(i, true);
        const r = getResume(s.url);
        if (r) resume[resumeKeyFor(s.url)] = Object.assign({}, r, { u: s.url });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:84', e); }
    }
    deckSessionState.resume = resume;
    persistLayoutCrash();
  }
  function deckSessionRequestCurrent(request) {
    return !request || (request.epoch === deckSessionState.epoch && request.seq === deckSessionState.requests[request.slot]);
  }
  async function deckSessionRestore(saved) {
    const snap = deckSessionRead(JSON.stringify(saved));
    if (!snap || (!deckSessionState.main && !new URLSearchParams(location.search).get('workspace'))) return false;
    const st = deckSessionState, epoch = ++st.epoch;
    st.phase = 'restoring'; st.safe = false; st.target = snap; st.pending = {};
    st.resume = snap.resume || {};
    try {
      if (snap.resume && typeof loadResumeMap === 'function') {
        const map = loadResumeMap();
        Object.entries(snap.resume).forEach(([key, r]) => {
          if (r && Number.isFinite(r.t) && (!map[key] || (r.ts || 0) > (map[key].ts || 0))) map[key] = r;
        });
        saveResumeMap(map);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:106', e); }
    snap.slots.forEach((d, i) => { if (d) st.pending[i] = d; });
    st.internal++;
    try {
      // Clear every old player, including occupied slots outside this layout.
      for (let i = 0; i < MAX_SLOTS; i++) {
        try { saveResumeForSlot(i, true); destroySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:112', e); }
        slots[i] = null;
        if (screens[i]) screens[i].innerHTML = emptyHtml(i);
        delete pendingSlotFlagsMap[i]; delete pendingSpotifyFull[i];
      }
      layoutAutoFit = false; layoutCount = snap.layoutCount;
      activeSlot = Math.max(0, Math.min(layoutCount - 1, Number(snap.ws && snap.ws.activeSlot) || 0));
      applyLayout();
      if (snap.ws && typeof deckWorkspaceApply === 'function') deckWorkspaceApply(snap.ws);
      else if (snap.chat) {
        if (typeof setChatVisible === 'function') setChatVisible(snap.chat.visible !== false); else chatVisible = snap.chat.visible !== false;
        activeChatTab = Math.max(0, Math.min(layoutCount - 1, Number(snap.chat.tab) || 0));
      }
      persistLayoutCrash();
    } finally { st.internal--; }
    // Restore media slots normally, and stagger website slots (max 2 concurrent)
    // so restoring many browser slots does not spike renderer CPU/RAM at boot (ID 33).
    const restoreOne = async (d, i) => {
      if (epoch !== st.epoch) return;
      const previous = slots[i];
      pendingSlotFlagsMap[i] = {};
      ['userPaused', 'solo', 'muted', 'volume', 'quality', 'speed', 'cc', 'autoNext', 'autoClose', 'loopMode', 'shuffle', 'codec', 'pitch', 'note', 'tags', 'duckLevel', 'zoom', 'hist', 'hpos'].forEach(k => {
        if (d[k] !== undefined) pendingSlotFlagsMap[i][k] = d[k];
      });
      if (d.spotifyFull) pendingSpotifyFull[i] = true;
      if (d.kind === 'website' && typeof deckWebsiteMode === 'function') deckWebsiteMode(d.url, 'website');
      try { await loadUrl(d.url, i, { restoreEpoch: epoch }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:136', e); }
      if (epoch === st.epoch) {
        if (slots[i] && slots[i] !== previous) delete st.pending[i];
        persistLayoutCrash();
      }
    };
    const webJobs = [], mediaJobs = [];
    snap.slots.forEach((d, i) => {
      if (!d) return;
      if (d.kind === 'website') webJobs.push([d, i]);
      else mediaJobs.push([d, i]);
    });
    const runMedia = Promise.all(mediaJobs.map(([d, i], k) => new Promise(resolve => {
      setTimeout(() => restoreOne(d, i).finally(resolve), 80 + k * 120);
    })));
    const runWeb = (async () => {
      const conc = 2;
      let cursor = 0;
      const worker = async (lane) => {
        if (lane > 0) await new Promise(r => setTimeout(r, 180));
        while (cursor < webJobs.length && epoch === st.epoch) {
          const [d, i] = webJobs[cursor++];
          await restoreOne(d, i);
          if (cursor < webJobs.length && epoch === st.epoch) await new Promise(r => setTimeout(r, 180));
        }
      };
      if (webJobs.length) await Promise.all(Array.from({ length: Math.min(conc, webJobs.length) }, (_, lane) => worker(lane)));
    })();
    await Promise.all([runMedia, runWeb]);
    if (epoch !== st.epoch) return false;
    st.internal++;
    try {
      layoutCount = snap.layoutCount;
      if (snap.ws && typeof deckWorkspaceApply === 'function') deckWorkspaceApply(snap.ws);
      else {
        setActiveSlot(activeSlot);
        if (snap.chat) activeChatTab = Math.max(0, Math.min(layoutCount - 1, Number(snap.chat.tab) || 0));
        refreshChats();
      }
      applyLayout();
      layoutAutoFit = typeof snap.autoFit === 'boolean' ? snap.autoFit : false;
      st.phase = 'ready'; st.target = null;
      persistLayoutCrash();
    } finally { st.internal--; }
    return true;
  }
  function deckSessionInstallHooks() {
    if (!deckSessionState.main && !deckWorkspacePlaybackWindow()) return;
    
    deckHook('loadUrl', '09-session-state-originalLoad', function(next, args) { const originalLoad = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot, options) {
      const st = deckSessionState;
      if (options && options.restoreEpoch !== undefined) {
        if (options.restoreEpoch !== st.epoch) return;
      } else if (st.phase !== 'ready') deckSessionUserEdit();
      const slot = Math.max(0, Math.min(MAX_SLOTS - 1, Number.isFinite(targetSlot) ? Math.trunc(targetSlot) : activeSlot));
      if (!options || options.restoreEpoch === undefined) {
        delete st.pending[slot]; delete pendingSlotFlagsMap[slot]; delete pendingSpotifyFull[slot];
      }
      const request = { epoch: st.epoch, slot, seq: (st.requests[slot] || 0) + 1, restoring: options?.restoreEpoch !== undefined };
      st.requests[slot] = request.seq;
      return Promise.resolve(originalLoad.call(this, raw, slot, request)).finally(() => {
        if (deckSessionRequestCurrent(request)) persistLayoutCrash();
      });
    }).apply(this, args); }, { order: deckWrapperOrder() });
    const originalClose = closeSlot;
    closeSlot = function(i) {
      deckSessionUserEdit(); const old = slots[i], r = originalClose.apply(this, arguments);
      if (!deckSessionState.main) return r;
      try {
        const last = localStorage.getItem('deck_last_url');
        if (!slots.some(s => s && !s.private)) localStorage.removeItem('deck_last_url');
        else if (old && last === old.url) {
          const next = slots[activeSlot] && !slots[activeSlot].private ? slots[activeSlot] : slots.find(s => s && !s.private);
          if (next && !next.private) localStorage.setItem('deck_last_url', next.url);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:189', e); }
      persistLayoutCrash(); return r;
    };
    const originalChrome = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return; const r = originalChrome.apply(this, arguments); persistLayoutCrash(); return r; };
    deckHookAfter('applyLayout', '09-session-state', () => { persistLayoutCrash(); }, { order: 80 });
    deckHookAfter('setActiveSlot', '09-session-state', () => { persistLayoutCrash(); }, { order: 80 });
    document.addEventListener('click', e => {
      if (e.target && e.target.closest && e.target.closest('.layout-popup [data-n], #stopBtn')) deckSessionUserEdit();
    }, true);
    window.addEventListener('beforeunload', deckSessionCheckpointProgress);
    setInterval(deckSessionCheckpointProgress, 5000);
  }
  setTimeout(deckSessionInstallHooks, 0);

  // Session startup: wait for stored settings, then choose exactly one action.
  setTimeout(async () => {
    const st = deckSessionState;
    try {
      await deckSettingsReady;
      if (!st.main || st.phase !== 'waiting') return;
      try {
        const disk = window.deck && window.deck.readSession && deckSessionRead(JSON.stringify(window.deck.readSession()));
        if (disk && (!st.boot || (disk.savedAt || 0) >= (st.boot.savedAt || 0))) st.boot = disk;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:215', e); }
      // Actual renderer crashes are counted by main.js, not by normal launches.
      try { localStorage.removeItem('deck_boot_hist_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-session-state:217', e); }
      if (st.safe) { st.phase = 'safe'; errorLine.textContent = 'Safe mode — session kept; reopen streams manually.'; return; }
      if (appSettings.restoreLayout !== false && st.boot) { await deckSessionRestore(st.boot); return; }
      if (appSettings.autoStartIfLive) {
        const epoch = st.epoch;
        await refreshLiveBadgesBatched();
        if (epoch !== st.epoch || st.phase !== 'waiting') return;
        const live = favorites.find(f => liveStatus[f.url] === 'on');
        if (live) { st.phase = 'ready'; await loadUrl(live.url, 0); return; }
      }
      if (appSettings.autoResume !== false && st.last.trim()) {
        st.phase = 'ready'; input.value = st.last.trim(); await loadUrl(st.last.trim(), 0);
      } else st.phase = 'idle';
    } finally { st.resolveStartup(); }
  }, 1800);
