  // Backup: export/import everything (settings + all deck_* localStorage).
  function buildBackupDump() {
    const local = {};
    try {
      for (let k = 0; k < localStorage.length; k++) {
        const key = localStorage.key(k);
        if (key && key.startsWith('deck_')) {
          try { local[key] = localStorage.getItem(key); } catch (e) {}
        }
      }
    } catch (e) {}
    let settingsSnap = null;
    try { settingsSnap = JSON.parse(JSON.stringify(appSettings)); } catch (e) {}
    return { settings: settingsSnap, local };
  }
  function applyBackupDump(dump, opts) {
    const d = (dump && dump.data) ? dump.data : dump;
    if (!d || typeof d !== 'object') return { ok: false, error: 'not a Deck backup' };
    let keys = 0;
    try {
      const local = d.local || {};
      Object.keys(local).forEach(k => {
        if (typeof k === 'string' && k.startsWith('deck_') && typeof local[k] === 'string') {
          try { localStorage.setItem(k, local[k]); keys++; } catch (e) {}
        }
      });
    } catch (e) {}
    if (d.settings && typeof d.settings === 'object') {
      try {
        Object.assign(appSettings, d.settings);
        if (window.deck && window.deck.setSettings) window.deck.setSettings(d.settings);
      } catch (e) {}
    }
    if (!opts || opts.reload !== false) {
      try { location.reload(); } catch (e) {}
    }
    return { ok: true, keys };
  }
  const backupExportBtn = document.getElementById('backupExportBtn');
  if (backupExportBtn) {
    backupExportBtn.addEventListener('click', () => {
      try {
        const dump = { app: 'deck', v: 1, at: Date.now(), data: buildBackupDump() };
        const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'deck-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 2000);
        errorLine.textContent = 'Backup exported — keep the JSON somewhere safe.';
      } catch (e) {
        errorLine.textContent = 'Export failed: ' + String((e && e.message) || e);
      }
    });
    tip(backupExportBtn, 'Download favorites, presets, queue, notes, resume as JSON');
  }
  const backupImportBtn = document.getElementById('backupImportBtn');
  const backupFileInput = document.getElementById('backupFileInput');
  if (backupImportBtn && backupFileInput) {
    backupImportBtn.addEventListener('click', () => { try { backupFileInput.click(); } catch (e) {} });
    tip(backupImportBtn, 'Restore from a backup JSON (reloads Deck)');
    backupFileInput.addEventListener('change', () => {
      const f = backupFileInput.files && backupFileInput.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const dump = JSON.parse(rd.result);
          const r = applyBackupDump(dump);
          if (!r.ok) errorLine.textContent = 'Import failed: ' + (r.error || 'bad file');
          // on success applyBackupDump reloads
        } catch (e) {
          errorLine.textContent = 'Import failed: not valid JSON';
        }
        try { backupFileInput.value = ''; } catch (e) {}
      };
      rd.readAsText(f);
    });
  }
  // Emergency auto-backup on quit (main keeps newest 5 in userData/backups).
  window.addEventListener('beforeunload', () => {
    try {
      if (window.deck && window.deck.saveBackup) window.deck.saveBackup(buildBackupDump());
    } catch (e) {}
  });
  // Test hooks (no reload variant for assertions).
  try {
    window.__deckBuildBackup = buildBackupDump;
    window.__deckApplyBackup = (d) => applyBackupDump(d, { reload: false });
  } catch (e) {}

  // Library search
  const librarySearch = document.getElementById('librarySearch');
  const historyReel = document.getElementById('historyReel');
  const historyChips = document.getElementById('historyChips');
  let libraryQuery = '';
  function matchesQuery(text) {
    if (!libraryQuery) return true;
    return (text || '').toLowerCase().includes(libraryQuery);
  }
  if (librarySearch) {
    librarySearch.addEventListener('input', () => {
      libraryQuery = librarySearch.value.trim().toLowerCase();
      renderChips();
      renderFavorites();
      renderHistoryMatches();
    });
  }
  function renderHistoryMatches() {
    if (!historyReel || !historyChips) return;
    if (!libraryQuery) { historyReel.style.display = 'none'; return; }
    const hits = (urlHistory || []).filter(u => { try { if (typeof deckMatchItem === 'function') return deckMatchItem({ label: u, url: u }); } catch (e) {} return matchesQuery(u); }).slice(0, 12);
    if (!hits.length) { historyReel.style.display = 'none'; return; }
    historyReel.style.display = 'block';
    historyChips.innerHTML = '';
    hits.forEach(u => {
      const chip = document.createElement('button');
      chip.type = 'button'; chip.className = 'chip';
      chip.dataset.url = u;
      chip.innerHTML = '<span class="label"></span>';
      chip.querySelector('.label').textContent = u;
      chip.addEventListener('click', () => { input.value = u; loadUrl(u); });
      historyChips.appendChild(chip);
    });
  }

  loadAppSettings();
  if (window.deck && window.deck.onSettingsChanged) {
    window.deck.onSettingsChanged((s) => { appSettings = Object.assign(appSettings, s); applyAppSettings(); });
  }
  // A completed sign-in popup shares this window's session cookies — rebuild the
  // chat panes so "Sign in to chat" turns into a usable chat immediately.
  try {
    if (window.deck && window.deck.onSignInDone) {
      window.deck.onSignInDone(() => {
        try { refreshChats(true); } catch (e) {}
        try { if (typeof deckRefreshSendBar === 'function') deckRefreshSendBar(); } catch (e) {}
        try { errorLine.textContent = 'Signed in — chat reloaded.'; } catch (e) {}
      });
    }
  } catch (e) {}

  settingsBtn.addEventListener('click', async () => {
    await loadAppSettings();
    document.getElementById('setAutoResume').checked = !!appSettings.autoResume;
    document.getElementById('setStartMin').checked = !!appSettings.startMinimized;
    document.getElementById('setStartBoot').checked = !!appSettings.startOnBoot;
    document.getElementById('setReadOnly').checked = !!appSettings.chatReadOnly;
    document.getElementById('setContrast').checked = !!appSettings.highContrast;
    document.getElementById('setLayout').value = String(appSettings.defaultLayout || 1);
    document.getElementById('setMax').value = String(appSettings.maxConcurrent || 4);
    try { document.getElementById('setAutoQuality').checked = appSettings.autoQuality !== false; } catch (e) {}
    try { document.getElementById('setBgMode').value = deckBgMode(); } catch (e) {}
    try { document.getElementById('setChatAutopause').checked = localStorage.getItem('deck_chat_autopause') === '1'; } catch (e) {}
    document.getElementById('setSeekBack').value = String(appSettings.seekBackSeconds ?? appSettings.seekSeconds ?? 10);
    document.getElementById('setSeekFwd').value = String(appSettings.seekFwdSeconds ?? appSettings.seekSeconds ?? 10);
    document.getElementById('setScale').value = String(appSettings.uiScale || 1);
    document.getElementById('setTwitch').value = appSettings.twitchClientId || '';
    document.getElementById('setYoutube').value = appSettings.youtubeApiKey || '';
    try { document.getElementById('setUpdateChannel').value = appSettings.updateChannel || 'stable'; } catch (e) {}
    try { document.getElementById('setUpdateRepo').value = appSettings.updateRepo || ''; } catch (e) {}
    try { document.getElementById('setMediaDir').value = appSettings.mediaSaveDir || ''; } catch (e) {}
    try { document.getElementById('setAskSave').checked = appSettings.askSaveLocation !== false; } catch (e) {}
    try { document.getElementById('setRecCodec').value = deckRecCodec(); } catch (e) {}
    try { document.getElementById('setChatMode').value = chatMode; } catch (e) {}
    settingsModal.classList.add('open');
  });
  try {
    const mdb = document.getElementById('mediaDirBtn');
    if (mdb && !mdb.dataset.wired) {
      mdb.dataset.wired = '1';
      mdb.addEventListener('click', async () => {
        try {
          if (!window.deck || !window.deck.chooseMediaDir) { errorLine.textContent = 'Folder picker needs the desktop build.'; return; }
          const r = await window.deck.chooseMediaDir();
          if (r && r.ok && r.dir) {
            document.getElementById('setMediaDir').value = r.dir;
            errorLine.textContent = 'Save folder picked — press Save to keep it.';
          }
        } catch (e) {}
      });
    }
  } catch (e) {}
  document.getElementById('settingsCancel').addEventListener('click', () => {
    try {
      if (deckThemePreviewState) { deckThemeRestoreVisual(deckThemePreviewState); deckThemePreviewState = null; }
    } catch (e) {}
    settingsModal.classList.remove('open');
  });
  settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) settingsModal.classList.remove('open'); });
  document.getElementById('settingsSave').addEventListener('click', async () => {
    const partial = {
      autoResume: document.getElementById('setAutoResume').checked,
      startMinimized: document.getElementById('setStartMin').checked,
      startOnBoot: document.getElementById('setStartBoot').checked,
      chatReadOnly: document.getElementById('setReadOnly').checked,
      highContrast: document.getElementById('setContrast').checked,
      defaultLayout: parseInt(document.getElementById('setLayout').value, 10) || 1,
      maxConcurrent: Math.min(9, Math.max(1, parseInt(document.getElementById('setMax').value, 10) || 4)),
      autoQuality: document.getElementById('setAutoQuality').checked,
      seekBackSeconds: Math.min(120, Math.max(1, parseInt(document.getElementById('setSeekBack').value, 10) || 10)),
      seekFwdSeconds: Math.min(120, Math.max(1, parseInt(document.getElementById('setSeekFwd').value, 10) || 10)),
      uiScale: parseFloat(document.getElementById('setScale').value) || 1,
      twitchClientId: document.getElementById('setTwitch').value.trim(),
      youtubeApiKey: document.getElementById('setYoutube').value.trim(),
      updateChannel: (document.getElementById('setUpdateChannel') || {}).value === 'beta' ? 'beta' : 'stable',
      updateRepo: ((document.getElementById('setUpdateRepo') || {}).value || '').trim(),
      mediaSaveDir: ((document.getElementById('setMediaDir') || {}).value || '').trim(),
      askSaveLocation: !!((document.getElementById('setAskSave') || {}).checked)
    };
    try {
      const bgm = document.getElementById('setBgMode');
      if (bgm) localStorage.setItem('deck_bg_mode', (bgm.value === 'pause-bg' || bgm.value === 'always') ? bgm.value : 'pause-all');
      const cap = document.getElementById('setChatAutopause');
      if (cap) localStorage.setItem('deck_chat_autopause', cap.checked ? '1' : '0');
      const rcodec = document.getElementById('setRecCodec');
      if (rcodec) localStorage.setItem('deck_rec_codec', ['h264', 'vp9', 'vp8'].indexOf(rcodec.value) >= 0 ? rcodec.value : 'auto');
    } catch (e) {}
    try {
      const cm = document.getElementById('setChatMode');
      if (cm && (cm.value === 'overlay' || cm.value === 'side')) {
        chatMode = cm.value;
        try { localStorage.setItem('deck_chat_mode', chatMode); } catch (e) {}
        applyChatMode();
      }
    } catch (e) {}
    if (window.deck && window.deck.setSettings) {
      appSettings = Object.assign(appSettings, await window.deck.setSettings(partial));
    } else {
      appSettings = Object.assign(appSettings, partial);
    }
    try {
      // Persist any theme previewed via the dropdown (accent follows theme).
      const sv = deckEl('setTheme') ? deckEl('setTheme').value : null;
      if (sv && sv !== (deckLS('deck_theme') || 'default')) {
        try { localStorage.setItem('deck_theme', sv); } catch (e) {}
        const t = DECK_THEME_CATALOG.find(x => x.id === sv) || {};
        DECK25.accent = t.accent || '';
        deckLS('deck_accent', DECK25.accent);
        if (deckEl('setAccent') && t.accent) deckEl('setAccent').value = t.accent;
        errorLine.textContent = 'Theme saved: ' + (t.label || sv) + '.';
      }
      deckThemePreviewState = null;
    } catch (e) {}
    applyAppSettings();
    refreshChats();
    settingsModal.classList.remove('open');
  });
  try {
    const sm = document.getElementById('settingsModal');
    if (sm && !sm.dataset.cancelWired) {
      sm.dataset.cancelWired = '1';
      sm.addEventListener('click', (e) => {
        try {
          if (e.target === sm && deckThemePreviewState) {
            deckThemeRestoreVisual(deckThemePreviewState);
            deckThemePreviewState = null;
          }
        } catch (err) {}
      });
    }
  } catch (e) {}
  // Updates & diagnostics buttons (bound once).
  try {
    const cb = document.getElementById('changelogBtn');
    if (cb && !cb.dataset.wired) { cb.dataset.wired = '1'; cb.addEventListener('click', () => deckOpenChangelog()); }
    const lb = document.getElementById('logViewerBtn');
    if (lb && !lb.dataset.wired) { lb.dataset.wired = '1'; lb.addEventListener('click', () => deckOpenLogViewer()); }
    const hb = document.getElementById('cheatBtn');
    if (hb && !hb.dataset.wired) { hb.dataset.wired = '1'; hb.addEventListener('click', () => deckOpenCheatsheet()); }
    const gb = document.getElementById('themeGalleryBtn');
    if (gb && !gb.dataset.wired) { gb.dataset.wired = '1'; gb.addEventListener('click', () => deckOpenThemeGallery()); }
  } catch (e) {}

  function minimalLayoutFor(n) {
    if (n <= 1) return 1;
    if (n <= 2) return 2;
    if (n <= 4) return 4;
    if (n <= 6) return 6;
    return 9;
  }
  // Auto-fit: pack loaded streams to the smallest layout so empty slots never
  // waste space. Turns itself off the moment the user picks a layout by hand.
  let layoutAutoFit = true;
  try { const s = localStorage.getItem('deck_layout_autofit'); if (s === '0') layoutAutoFit = false; } catch (e) {}
  function autoFitLayout() {
    if (!layoutAutoFit) return;
    // Required = enough slots for the highest occupied slot AND the slot the
    // user has selected (so picking slot 2 keeps a 2-slot grid open).
    let hi = -1;
    for (let i = 0; i < MAX_SLOTS; i++) if (slots[i]) hi = i;
    const need = Math.max(hi, activeSlot);
    const want = need < 0 ? 1 : minimalLayoutFor(need + 1);
    if (want !== layoutCount) { layoutCount = want; applyLayout(); }
  }
  function applyLayout() {
    playersEl.classList.remove('layout-2', 'layout-4', 'layout-6', 'layout-9');
    if (layoutCount === 2) playersEl.classList.add('layout-2');
    if (layoutCount === 4) playersEl.classList.add('layout-4');
    if (layoutCount === 6) playersEl.classList.add('layout-6');
    if (layoutCount === 9) playersEl.classList.add('layout-9');
    for (let i = 0; i < MAX_SLOTS; i++) frames[i].style.display = i < layoutCount ? 'flex' : 'none';
    layoutToggle.textContent = layoutCount + ' stream' + (layoutCount > 1 ? 's' : '');
    layoutToggle.classList.toggle('active', layoutCount > 1);
    if (activeSlot >= layoutCount) setActiveSlot(0);
    updateSlotPicker();
    updateSlotChrome();
    applyFocusMode();
  }
  // Slot picker shows the video TITLE, never a bare id/URL.
  function slotDisplayLabel(i) {
    const st = slots[i];
    if (!st) return '';
    try {
      const vi = (typeof deckVinfoGet === 'function') ? deckVinfoGet(st.url) : {};
      if (vi && vi.title) return String(vi.title).slice(0, 60);
      if (vi && vi.channel) return String(vi.channel).slice(0, 60);
    } catch (e) {}
    const lab = String(st.label || '');
    if (/^(YouTube|youtu\.be)[ ·\/]+[A-Za-z0-9_-]{6,}$/.test(lab) || /^[A-Za-z0-9_-]{11}$/.test(lab)) return 'YouTube video';
    if (/^https?:\/\//.test(lab)) {
      try {
        const u = new URL(lab);
        return (u.hostname.replace(/^www\./, '') + u.pathname).slice(0, 60);
      } catch (e) {}
    }
    return lab.slice(0, 60);
  }
  function updateSlotPicker() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      if (!slotPicker.options[i]) continue;
      // Always selectable: picking a slot beyond the current grid grows it
      // (auto-fit) instead of being blocked.
      slotPicker.options[i].disabled = false;
      slotPicker.options[i].textContent = 'Slot ' + (i+1) + (slots[i] ? ' · ' + slotDisplayLabel(i) : '');
    }
    slotPicker.value = String(activeSlot);
  }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      slotLabel: (i) => slotDisplayLabel(typeof i === 'number' ? i : activeSlot),
      slotPickerPaint: () => { updateSlotPicker(); return true; }
    });
  } catch (e) {}
  function setActiveSlot(i) {
    activeSlot = Math.max(0, Math.min(MAX_SLOTS - 1, i));
    // Grow the grid for the selected slot before anything can shrink it back.
    ensureLayoutForSlot(activeSlot);
    frames.forEach((f, idx) => f.classList.toggle('active-slot', idx === activeSlot));
    slotPicker.value = String(activeSlot);
  }
  frames.forEach((f, i) => {
    f.addEventListener('click', (e) => {
      if (e.target.closest('.slot-controls')) return;
      if (i < layoutCount) setActiveSlot(i);
    });
  });
  // Presses inside an embed never reach Deck (separate document), so the video
  // area could never engage its slot — only the thin frame chrome did. Track
  // player focus instead: when a slot's media takes focus the user just
  // pressed it, so engage that slot. This is also what every slot-targeted
  // action (shortcuts, fullscreen, mute…) needs to hit the touched slot.
  function deckEngageSlotFromFocus() {
    try {
      const ae = document.activeElement;
      if (!ae || ae === document.body || ae === document.documentElement) return;
      const fr = ae.closest ? ae.closest('.screen-frame') : null;
      if (!fr) return;
      const i = +(fr.getAttribute('data-slot') || -1);
      if (i >= 0 && i < MAX_SLOTS && i < layoutCount && i !== activeSlot) setActiveSlot(i);
    } catch (e) {}
  }
  document.addEventListener('focusin', (e) => {
    try {
      const t = e.target;
      if (!t || t === document || t === document.body || t === document.documentElement) return;
      const tag = ((t.tagName || '') + '').toUpperCase();
      if (tag !== 'IFRAME' && tag !== 'WEBVIEW' && tag !== 'VIDEO' && tag !== 'AUDIO' && tag !== 'EMBED' && tag !== 'OBJECT') return;
      deckEngageSlotFromFocus();
    } catch (err) {}
  });
  window.addEventListener('blur', () => { setTimeout(deckEngageSlotFromFocus, 0); });
  function ensureLayoutForSlot(i) {
    if (!layoutAutoFit) return;
    if (typeof i !== 'number' || i <= 0 || i >= MAX_SLOTS) return;
    if (i >= layoutCount) {
      layoutCount = minimalLayoutFor(i + 1);
      applyLayout();
    }
  }
  slotPicker.addEventListener('change', () => {
    setActiveSlot(parseInt(slotPicker.value, 10) || 0);
  });
  layoutToggle.addEventListener('click', (e) => {
    try { e.stopPropagation(); } catch (err) {}
    // Chooser popup instead of cycling: pick the slot count directly.
    const wasOpen = !!document.querySelector('.layout-popup');
    closeLayoutPopup();
    if (wasOpen) return;
    const pop = document.createElement('div');
    pop.className = 'slot-popup layout-popup';
    try {
      const r = layoutToggle.getBoundingClientRect();
      pop.style.width = '260px';
      if (r.width > 0 && r.height > 0) {
        pop.style.left = Math.max(8, Math.min(window.innerWidth - 272, r.left)) + 'px';
        pop.style.top = (r.bottom + 6) + 'px';
      } else {
        // Header hidden (mini player): open above the mini transport bar.
        const bar = document.querySelector('.mini-transport');
        const br = bar ? bar.getBoundingClientRect() : null;
        pop.style.left = Math.max(8, Math.round(window.innerWidth / 2 - 130)) + 'px';
        pop.style.top = Math.max(8, (br && br.height ? br.top : window.innerHeight) - 130) + 'px';
      }
    } catch (err) {}
    let html = '<div class="slot-popup-title">Streams</div><div class="slot-popup-opts">';
    [1, 2, 4, 6, 9].forEach(n => {
      html += '<button type="button" data-n="' + n + '"' + (n === layoutCount ? ' class="on"' : '') + '>' + n + '</button>';
    });
    html += '</div><div class="slot-popup-note">Picking a number turns off automatic slot count.</div>';
    pop.innerHTML = html;
    pop.querySelectorAll('button[data-n]').forEach(b => b.addEventListener('click', (ev) => {
      try { ev.stopPropagation(); } catch (err) {}
      // Manual layout choice ends auto-fit for this profile.
      layoutAutoFit = false;
      try { localStorage.setItem('deck_layout_autofit', '0'); } catch (err) {}
      layoutCount = parseInt(b.dataset.n, 10) || 1;
      applyLayout(); refreshChats();
      closeLayoutPopup();
    }));
    document.body.appendChild(pop);
    // Listeners belong to this popup only and are always removed with it — a
    // leftover "click away" listener used to close the next popup before the
    // chosen count could register, so every other pick did nothing.
    const away = (ev) => {
      try {
        if (!pop.contains(ev.target) && ev.target !== layoutToggle) closeLayoutPopup();
      } catch (err) {}
    };
    const onKey = (ev) => { if (ev && ev.key === 'Escape') closeLayoutPopup(); };
    const t = setTimeout(() => {
      try {
        document.addEventListener('pointerdown', away, true);
        document.addEventListener('keydown', onKey, true);
      } catch (err) {}
    }, 0);
    layoutPopupCleanup = () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', onKey, true);
    };
  });
  let layoutPopupCleanup = null;
  function closeLayoutPopup() {
    try { if (layoutPopupCleanup) layoutPopupCleanup(); } catch (e) {}
    layoutPopupCleanup = null;
    try { document.querySelectorAll('.layout-popup').forEach(p => p.remove()); } catch (e) {}
  }
  applyLayout();

  // Focus mode
  function applyFocusMode() {
    playersEl.classList.toggle('focus-mode', focusMode);
    frames.forEach((f, i) => f.classList.toggle('focus-main', focusMode && i === activeSlot));
    focusToggle.classList.toggle('active', focusMode);
    document.querySelectorAll('.focus-btn').forEach(b => {
      const i = +b.getAttribute('data-slot');
      b.classList.toggle('active', focusMode && i === activeSlot);
    });
  }
  focusToggle.addEventListener('click', () => { focusMode = !focusMode; applyFocusMode(); });
  document.querySelectorAll('.focus-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = +btn.getAttribute('data-slot');
      setActiveSlot(i);
      focusMode = true;
      applyFocusMode();
    });
  });

  // Close / undo
  document.querySelectorAll('.close-slot').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeSlot(+btn.getAttribute('data-slot'));
    });
  });
  function deckRefreshUndoBtn() {
    try {
      const n = closedStack.length;
      undoCloseBtn.style.display = n ? 'inline-block' : 'none';
      undoCloseBtn.textContent = n > 1 ? 'Undo (' + n + ')' : 'Undo';
      undoCloseBtn.title = n ? ('Reopen closed stream' + (n > 1 ? 's — ' + n + ' available' : '') + ' (/undo)') : 'Undo last closed stream';
    } catch (e) {}
  }
  function deckUndoClose() {
    const last = closedStack.pop();
    if (!last) { deckRefreshUndoBtn(); return false; }
    const i = last.index;
    if (i >= layoutCount) layoutCount = i >= 6 ? 9 : i >= 4 ? 6 : i >= 2 ? 4 : 2;
    applyLayout();
    const data = last.data || {};
    // Drop transient runtime flags so a restored slot never inherits a stale
    // pause/cap from before it was closed.
    ['_qCap', '_qCapAt', 'bwPaused', '_bgPaused', '_resumeSavedT', '_deckPlaying', '_twInit', '_twApiFailed'].forEach(k => { try { delete data[k]; } catch (e) {} });
    slots[i] = data;
    renderSlot(i);
    setActiveSlot(i);
    refreshChats();
    updateStatus();
    updateSlotPicker();
    updateSlotChrome();
    deckRefreshUndoBtn();
    try { errorLine.textContent = 'Reopened ' + (data.label || ('slot ' + (i + 1))) + (closedStack.length ? ' — ' + closedStack.length + ' more in undo.' : '.'); } catch (e) {}
    return true;
  }
  function deckClearChapterStrip(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (fr) {
        fr._chapToken = (fr._chapToken | 0) + 1;
        fr.querySelectorAll('.deck-chapters').forEach(el => el.remove());
      }
    } catch (e) {}
  }
  // Drop any stale chapter bar for a slot and fetch chapters for the new video.
  function deckChaptersRefresh(i) {
    try { deckClearChapterStrip(i); } catch (e) {}
    try { deckChapterStrip(i); } catch (e) {}
  }
  function closeSlot(i) {
    if (i < 0 || i >= MAX_SLOTS || !slots[i]) return;
    try { saveResumeForSlot(i); } catch (e) {}
    try { destroySlotMedia(i); } catch (e) {}
    closedStack.push({ index: i, data: JSON.parse(JSON.stringify(slots[i])) });
    if (closedStack.length > 10) closedStack.shift();
    deckRefreshUndoBtn();
    slots[i] = null;
    try { deckClearChapterStrip(i); } catch (e) {}
    screens[i].innerHTML = emptyHtml(i);
    setHealth(i, null);
    updateSlotChrome();
    refreshChats();
    try { deckRefreshMixerIfOpen(); } catch (e) {}
    updateStatus();
    updateSlotPicker();
    try { resumeBandwidthVictims(); } catch (e) {}
  }
  undoCloseBtn.addEventListener('click', () => { deckUndoClose(); });

