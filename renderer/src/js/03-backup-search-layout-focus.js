  // Backup: export/import everything (settings + all deck_* localStorage, minus sensitive credentials).
  const BACKUP_SECRET_LOCAL_KEYS = new Set(['deck_ai_key', 'deck_ai_vault_v1', 'deck_rest_token']);
  const BACKUP_SECRET_SETTINGS_KEYS = ['twitchClientSecret', 'youtubeApiKey', 'youtubeClientSecret', 'spotifyClientSecret', 'kickClientSecret', 'restApiToken', 'aiKey', 'aiVaultJson'];
  const BACKUP_LITE_SKIP_KEYS = new Set([
    'deck_watched_v1', 'deck_recent_v1', 'deck_last_url', 'deck_viewed_channels_v1',
    'deck_play_queue_v1', 'deck_yt_queue_v1', 'deck_dir_meta_v1', 'deck_series_pos_v1',
    'deck_ai_chapters_local_v1', 'deck_speed_mem_v1', 'deck_vinfo_v1',
    'deck_crash_layout_v1', 'deck_resident_workspaces_v2', 'deck_layout_presets_v1',
    'deck_watchlater_v1', 'deck_playlists_v1', 'deck_resume_v1'
  ]);
  const BACKUP_LITE_SETTINGS_STRIP_KEYS = ['mediaSaveDir', 'mediaAskLastDir', 'localFolders', 'watchedFolders'];
  function buildBackupDump(lite) {
    deckPrefsFlush();
    const local = {};
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k);
      if (!key || !key.startsWith('deck_') || BACKUP_SECRET_LOCAL_KEYS.has(key)) continue;
      if (lite && (BACKUP_LITE_SKIP_KEYS.has(key) || /(^|_)hist|resume|local_v1/i.test(key))) continue;
      const raw = localStorage.getItem(key);
      if (key === 'deck_subs_v1') {
        try {
          const parsed = JSON.parse(raw || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            delete parsed.pass;
            delete parsed.key;
            local[key] = JSON.stringify(parsed);
          }
        } catch (_e) { deckDebugCatch('03-backup-search-layout-focus', _e); }
        continue;
      }
      if (lite && key === 'deck_favorites_v1') {
        try {
          const favs = JSON.parse(raw || '[]');
          const isLocal = (u) => /^(file:|\/|[a-z]:[\\/])/i.test(String(u || '').trim());
          if (Array.isArray(favs)) { local[key] = JSON.stringify(favs.filter(f => !(f && typeof f === 'object' && isLocal(f.url)) && !(typeof f === 'string' && isLocal(f)))); continue; }
        } catch (_e) { deckDebugCatch('03-backup-search-layout-focus', _e); }
      }
      if (lite && key === 'deck_speed_defaults_v1') {
        try {
          const parsed = JSON.parse(raw || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.chan && typeof parsed.chan === 'object') {
            const cleanChan = {};
            for (const [ck, cv] of Object.entries(parsed.chan)) {
              if (/^(series:|folder:)/i.test(ck)) continue;
              cleanChan[ck] = cv;
            }
            parsed.chan = cleanChan;
            local[key] = JSON.stringify(parsed);
            continue;
          }
        } catch (_e) { deckDebugCatch('03-backup-search-layout-focus', _e); }
      }
      local[key] = raw;
    }
    const settingsSnap = JSON.parse(JSON.stringify(appSettings || {}));
    BACKUP_SECRET_SETTINGS_KEYS.forEach((k) => { delete settingsSnap[k]; });
    if (lite) BACKUP_LITE_SETTINGS_STRIP_KEYS.forEach((k) => { delete settingsSnap[k]; });
    return { settings: settingsSnap, local };
  }
  async function applyBackupDump(dump, opts) {
    deckPrefsFlush();
    const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
    const wrapped = record(dump) && Object.prototype.hasOwnProperty.call(dump, 'data');
    const d = wrapped ? dump.data : dump;
    if ((wrapped && (dump.app !== 'deck' || dump.v !== 1)) || !record(d) ||
        !record(d.local) || (d.settings != null && !record(d.settings))) {
      return { ok: false, error: 'not a supported Deck backup' };
    }
    const entries = Object.entries(d.local);
    if (entries.some(([k, v]) => !k.startsWith('deck_') || typeof v !== 'string') ||
        (d.settings && Object.keys(d.settings).some(k => ['__proto__', 'constructor', 'prototype'].includes(k)))) {
      return { ok: false, error: 'invalid backup contents' };
    }
    const previous = new Map();
    try {
      // Snapshot before writing; a quota or disk error must not leave half a restore.
      for (const [k] of entries) previous.set(k, localStorage.getItem(k));
      for (const [k, v] of entries) {
        if (k === 'deck_subs_v1') {
          try {
            const incoming = JSON.parse(v || '{}');
            const current = JSON.parse(previous.get(k) || '{}');
            if (incoming && typeof incoming === 'object' && !Array.isArray(incoming) && current && typeof current === 'object') {
              if (!incoming.key && current.key) incoming.key = current.key;
              if (!incoming.pass && current.pass) incoming.pass = current.pass;
              localStorage.setItem(k, JSON.stringify(incoming));
              continue;
            }
          } catch (_e) { deckDebugCatch('03-backup-search-layout-focus', _e); }
        }
        localStorage.setItem(k, v);
      }
      if (d.settings) {
        if (!window.deck || !window.deck.setSettings) throw new Error('Settings service unavailable');
        const saved = await window.deck.setSettings(d.settings);
        if (saved && saved.ok === false) throw new Error(saved.error || 'Settings could not be saved');
        Object.assign(appSettings, d.settings);
      }
    } catch (e) {
      let rolledBack = true;
      for (const [k, v] of previous) {
        try {
          if (localStorage.getItem(k) === v) continue;
          if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
        } catch (_) { rolledBack = false; }
      }
      return { ok: false, error: String(e.message || e) + (rolledBack ? '' : ' (some previous values could not be restored)') };
    }
    if (Object.prototype.hasOwnProperty.call(d.local, 'deck_crash_layout_v1') && typeof deckSessionAdoptBackup === 'function') {
      try { deckSessionAdoptBackup(d.local.deck_crash_layout_v1); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:48', e); }
    }
    if (!opts || opts.reload !== false) {
      try { location.reload(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:51', e); }
    }
    return { ok: true, keys: entries.length };
  }
  const backupExportBtn = document.getElementById('backupExportBtn');
  if (backupExportBtn) {
    backupExportBtn.addEventListener('click', () => {
      try {
        const lite = !!((document.getElementById('setBackupLite') || {}).checked);
        const dump = { app: 'deck', v: 1, at: Date.now(), data: buildBackupDump(lite) };
        const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'deck-backup-' + (lite ? 'lite-' : '') + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:66', e); } }, 2000);
        errorLine.textContent = lite ? 'Privacy-lite backup exported (no history, resume, queues or local paths) — keep the JSON somewhere safe.' : 'Backup exported — keep the JSON somewhere safe.';
      } catch (e) {
        errorLine.textContent = 'Export failed: ' + String((e && e.message) || e);
      }
    });
    tip(backupExportBtn, 'Download favorites, presets, queue, notes, resume as JSON');
  }
  const backupImportBtn = document.getElementById('backupImportBtn');
  const backupFileInput = document.getElementById('backupFileInput');
  if (backupImportBtn && backupFileInput) {
    backupImportBtn.addEventListener('click', () => { try { backupFileInput.click(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:77', e); } });
    tip(backupImportBtn, 'Restore from a backup JSON (reloads Deck)');
    backupFileInput.addEventListener('change', () => {
      const f = backupFileInput.files && backupFileInput.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = async () => {
        try {
          const dump = JSON.parse(rd.result);
          const r = await applyBackupDump(dump);
          if (!r.ok) errorLine.textContent = 'Import failed: ' + (r.error || 'bad file');
          // on success applyBackupDump reloads
        } catch (e) {
          errorLine.textContent = 'Import failed: not valid JSON';
        }
        try { backupFileInput.value = ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:92', e); }
      };
      rd.onerror = () => { errorLine.textContent = 'Import failed: could not read the backup file'; backupFileInput.value = ''; };
      rd.readAsText(f);
    });
  }
  // Emergency auto-backup on quit (main keeps newest 5 in userData/backups).
  window.addEventListener('beforeunload', () => {
    try {
      if (typeof deckSessionMainWindow === 'function' && !deckSessionMainWindow()) return;
      if (window.deck && window.deck.saveBackup) window.deck.saveBackup(buildBackupDump());
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:102', e); }
  });
  // Test hooks (no reload variant for assertions).
  try {
    window.__deckBuildBackup = buildBackupDump;
    window.__deckApplyBackup = (d) => applyBackupDump(d, { reload: false });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:108', e); }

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
    const hits = (urlHistory || []).filter(u => { try { if (typeof deckMatchItem === 'function') return deckMatchItem({ label: u, url: u }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:130', e); } return matchesQuery(u); }).slice(0, 12);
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

  var deckSettingsReady = loadAppSettings();
  if (window.deck && window.deck.onSettingsChanged) {
    window.deck.onSettingsChanged((s) => { appSettings = Object.assign(appSettings, s); applyAppSettings(); });
  }
  // A completed sign-in popup shares this window's session cookies — rebuild the
  // chat panes so "Sign in to chat" turns into a usable chat immediately.
  try {
    if (window.deck && window.deck.onSignInDone) {
      window.deck.onSignInDone(() => {
        try { refreshChats(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:154', e); }
        try { if (typeof deckRefreshSendBar === 'function') deckRefreshSendBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:155', e); }
        try { errorLine.textContent = 'Signed in — chat reloaded.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:156', e); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:159', e); }

  settingsBtn.addEventListener('click', async () => {
    await loadAppSettings();
    try {
      const nd = document.getElementById('setNotifyDeck');
      if (nd) nd.checked = appSettings.notifyDeck !== false;
      const ns = document.getElementById('setNotifySystem');
      if (ns) ns.checked = appSettings.notifySystem === true;
      const np = document.getElementById('setNotifPosition');
      if (np) np.value = ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'bottom-center', 'top-center'].includes(appSettings.notifPosition) ? appSettings.notifPosition : 'bottom-right';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:160', e); }
    try { document.getElementById('setToastSecs').value = String(deckToastSecs()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:164', e); }
    try { document.getElementById('setPopupSecs').value = String(deckPopupSecs()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:165', e); }
    document.getElementById('setAutoResume').checked = !!appSettings.autoResume;
    document.getElementById('setStartMin').checked = !!appSettings.startMinimized;
    document.getElementById('setMinTray').checked = !!appSettings.minimizeToTray;
    document.getElementById('setStartBoot').checked = !!appSettings.startOnBoot;
    document.getElementById('setReadOnly').checked = !!appSettings.chatReadOnly;
    document.getElementById('setContrast').checked = !!appSettings.highContrast;
    document.getElementById('setLayout').value = String(appSettings.defaultLayout || 1);
    document.getElementById('setMax').value = String(appSettings.maxConcurrent || 4);
    try { document.getElementById('setAutoQuality').checked = appSettings.autoQuality !== false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:174', e); }
    try {
      const qy = document.getElementById('setDefaultQualityYoutube');
      const qt = document.getElementById('setDefaultQualityTwitch');
      const qk = document.getElementById('setDefaultQualityKick');
      if (qy) qy.value = String(appSettings.defaultQualityYoutube || 'auto');
      if (qt) qt.value = String(appSettings.defaultQualityTwitch || 'auto');
      if (qk) qk.value = String(appSettings.defaultQualityKick || 'auto');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:174b', e); }
    try { document.getElementById('setBgMode').value = deckBgMode(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:175', e); }
    try { document.getElementById('setChatAutopause').checked = localStorage.getItem('deck_chat_autopause') === '1'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:176', e); }
    document.getElementById('setSeekBack').value = String(appSettings.seekBackSeconds ?? appSettings.seekSeconds ?? 10);
    document.getElementById('setSeekFwd').value = String(appSettings.seekFwdSeconds ?? appSettings.seekSeconds ?? 10);
    document.getElementById('setScale').value = String(appSettings.uiScale || 1);
    document.getElementById('setTwitch').value = appSettings.twitchClientId || '';
    document.getElementById('setYoutube').value = appSettings.youtubeApiKey || '';
    try { document.getElementById('setUpdateChannel').value = appSettings.updateChannel || 'stable'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:182', e); }
    try { document.getElementById('setUpdateRepo').value = appSettings.updateRepo || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:183', e); }
    try { document.getElementById('setMediaDir').value = appSettings.mediaSaveDir || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:184', e); }
    try { document.getElementById('setAskSave').checked = appSettings.askSaveLocation !== false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:185', e); }
    try { document.getElementById('setRecCodec').value = deckRecCodec(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:186', e); }
    try { document.getElementById('setChatMode').value = chatMode; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:187', e); }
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:202', e); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:205', e); }
  document.getElementById('notificationTestBtn').addEventListener('click', async () => {
    const deck = document.getElementById('setNotifyDeck').checked;
    const system = document.getElementById('setNotifySystem').checked;
    const position = document.getElementById('setNotifPosition').value;
    if (!deck && !system) { errorLine.textContent = 'Turn on Deck notifications or Windows notifications first.'; return; }
    const body = deck && system ? 'Deck and Windows are both showing this notification.'
      : deck ? 'This notification follows Deck on its display.'
      : 'Windows chooses the display for this notification.';
    try {
      const ok = await window.deck.notifyLive({ title: 'Deck notification test', body, preview: true, previewChannels: { deck, system }, previewPosition: position });
      if (!ok) errorLine.textContent = 'Notification could not be shown.';
    } catch (e) { errorLine.textContent = 'Notification could not be shown.'; }
  });
  let deckSettingsStatusTimer = 0;
  function deckClearSettingsStatus() {
    clearTimeout(deckSettingsStatusTimer);
    deckSettingsStatusTimer = 0;
    const st = document.getElementById('settingsSaveStatus');
    if (st) st.textContent = '';
  }
  document.getElementById('settingsCancel').addEventListener('click', () => {
    deckClearSettingsStatus();
    try {
      // Nested appearance dialogs can have their own previews or an explicit
      // Apply. Cancel returns to the latest committed appearance preferences.
      deckThemeRestoreVisual({ accent: deckLS('deck_accent') || '' });
      deckThemePreviewState = null;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:216', e); }
    settingsModal.classList.remove('open');
  });
  const resetAllSettings = document.getElementById('settingsResetAll');
  if (resetAllSettings) resetAllSettings.addEventListener('click', () => {
    try { if (typeof deckConfigReset === 'function') deckConfigReset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:resetAll', e); }
  });
  settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) document.getElementById('settingsCancel').click(); });
  function deckSettingsNativeValues() {
    const partial = {
      notifyDeck: document.getElementById('setNotifyDeck').checked,
      notifySystem: document.getElementById('setNotifySystem').checked,
      notifPosition: document.getElementById('setNotifPosition').value,
      notifToastSecs: deckToastSecs(document.getElementById('setToastSecs').value),
      notifPopupSecs: deckPopupSecs(document.getElementById('setPopupSecs').value),
      autoResume: document.getElementById('setAutoResume').checked,
      startMinimized: document.getElementById('setStartMin').checked,
      minimizeToTray: document.getElementById('setMinTray').checked,
      startOnBoot: document.getElementById('setStartBoot').checked,
      chatReadOnly: document.getElementById('setReadOnly').checked,
      highContrast: document.getElementById('setContrast').checked,
      defaultLayout: parseInt(document.getElementById('setLayout').value, 10) || 1,
      maxConcurrent: Math.min(MAX_SLOTS, Math.max(1, parseInt(document.getElementById('setMax').value, 10) || 4)),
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
    for (const read of DECK_SETTINGS_READERS) Object.assign(partial, read());
    return partial;
  }
  function deckSaveSettings() {
    if (deckSettingsTask) return deckSettingsTask;
    deckSettingsTask = (async () => {
      const save = document.getElementById('settingsSave');
      const cancel = document.getElementById('settingsCancel');
      const failure = document.getElementById('settingsSaveError');
      const status = document.getElementById('settingsSaveStatus');
      const controls = [save, cancel].filter(Boolean);
      const disabled = controls.map(control => control.disabled);
      let persisted = false;
      let succeeded = false;
      let savedNotice = '';
      clearTimeout(deckSettingsStatusTimer);
      deckSettingsStatusTimer = 0;
      failure.hidden = true;
      failure.textContent = '';
      status.textContent = 'Saving settings…';
      save.textContent = 'Saving…';
      settingsModal.setAttribute('aria-busy', 'true');
      try {
        save.dispatchEvent(new CustomEvent('deck-settings-prepare'));
        const partial = deckSettingsNativeValues();
        controls.forEach(control => { control.disabled = true; });
        const saved = window.deck?.setSettings ? await window.deck.setSettings(partial) : partial;
        persisted = true;
        Object.assign(appSettings, saved);
        const notice = await deckSettingsApplyFeatures();
        savedNotice = notice || '';
        applyAppSettings();
        refreshChats();
        save.dispatchEvent(new CustomEvent('deck-settings-saved', { bubbles: true }));
        deckThemePreviewState = null;
        succeeded = true;
        errorLine.textContent = notice ? 'Settings saved. ' + notice : 'Settings saved — your choices apply immediately.';
        return true;
      } catch (error) {
        const detail = String(error?.message || error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
        failure.textContent = (persisted ? 'Some preferences could not be applied. ' : 'Settings could not be saved. ')
          + 'Your edits are still here. Try Save again. ' + detail;
        failure.hidden = false;
        failure.focus();
        failure.scrollIntoView({ block: 'nearest' });
        return false;
      } finally {
        controls.forEach((control, index) => { control.disabled = disabled[index]; });
        settingsModal.removeAttribute('aria-busy');
        save.textContent = 'Save';
        if (succeeded) {
          status.textContent = savedNotice ? 'Saved — ' + savedNotice : 'Saved — changes applied.';
          clearTimeout(deckSettingsStatusTimer);
          deckSettingsStatusTimer = setTimeout(() => {
            deckSettingsStatusTimer = 0;
            if (status && !deckSettingsTask) status.textContent = '';
          }, 3200);
          try { save.focus({ preventScroll: true }); } catch (_) {}
        } else {
          status.textContent = '';
        }
      }
    })().finally(() => { deckSettingsTask = null; });
    return deckSettingsTask;
  }
  document.getElementById('settingsSave').addEventListener('click', () => { void deckSaveSettings(); });
  // Finish the pending write before another action can close or change this draft.
  window.addEventListener('keydown', event => {
    if (deckSettingsTask && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('click', event => {
    if (deckSettingsTask && event.target.closest?.('#settingsModal')) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  document.getElementById('settingsBtn').addEventListener('click', () => {
    document.getElementById('settingsSaveError').hidden = true;
    deckClearSettingsStatus();
  });
  deckSettingsOnCommit(document.getElementById('settingsSave'), () => {
    const themeBefore = deckLS('deck_theme') || 'default';
    try {
      const bgm = document.getElementById('setBgMode');
      if (bgm) localStorage.setItem('deck_bg_mode', (bgm.value === 'pause-bg' || bgm.value === 'always') ? bgm.value : 'pause-all');
      const cap = document.getElementById('setChatAutopause');
      if (cap) localStorage.setItem('deck_chat_autopause', cap.checked ? '1' : '0');
      const rcodec = document.getElementById('setRecCodec');
      if (rcodec) localStorage.setItem('deck_rec_codec', ['h264', 'vp9', 'vp8'].indexOf(rcodec.value) >= 0 ? rcodec.value : 'auto');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:251', e); }
    try {
      const cm = document.getElementById('setChatMode');
      if (cm && (cm.value === 'overlay' || cm.value === 'side')) {
        chatMode = cm.value;
        try { localStorage.setItem('deck_chat_mode', chatMode); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:256', e); }
        applyChatMode();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:259', e); }
    try {
      // Persist any theme previewed via the dropdown (accent follows theme).
      const sv = deckEl('setTheme') ? deckEl('setTheme').value : null;
      if (sv && sv !== themeBefore) {
        try { localStorage.setItem('deck_theme', sv); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:273', e); }
        // Accent follows the theme unless one was picked in this session.
        if (deckThemeDropAccent()) { deckApplyEffectiveTheme(); if (deckEl('setAccent')) deckEl('setAccent').value = deckThemeAccentNow(); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:281', e); }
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
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:296', err); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:299', e); }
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:310', e); }

  function minimalLayoutFor(n) {
    if (n <= 1) return 1;
    if (n <= 2) return 2;
    if (n <= 4) return 4;
    if (n <= 6) return 6;
    if (n <= 9) return 9;
    return Math.min(MAX_SLOTS, n);   // past nine: exactly as many as needed
  }
  // Auto-fit: pack loaded streams to the smallest layout so empty slots never
  // waste space. Turns itself off the moment the user picks a layout by hand.
  let layoutAutoFit = true;
  try { const s = localStorage.getItem('deck_layout_autofit'); if (s === '0') layoutAutoFit = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:323', e); }
  // A slot something is loading into right now (Play in slot N, rules, remote
  // commands). Auto-fit keeps it open until it fills, or briefly if the load fails.
  const deckSlotReserve = { slot: -1, until: 0 };
  function deckReserveSlot(i) {
    if (typeof i !== 'number' || i < 0 || i >= MAX_SLOTS) return;
    deckSlotReserve.slot = Math.max(i, Date.now() < deckSlotReserve.until ? deckSlotReserve.slot : -1);
    deckSlotReserve.until = Date.now() + 15000;
  }
  function deckReservedSlot() {
    if (deckSlotReserve.slot < 0 || Date.now() >= deckSlotReserve.until) return -1;
    if (slots[deckSlotReserve.slot]) { deckSlotReserve.slot = -1; return -1; }
    return deckSlotReserve.slot;
  }
  function autoFitLayout() {
    if (!layoutAutoFit) return;
    // Required = enough slots for the highest occupied slot, the slot the user
    // has selected (so picking slot 2 keeps a 2-slot grid open), and any slot
    // a load is targeting right now.
    let hi = -1;
    for (let i = 0; i < MAX_SLOTS; i++) if (slots[i]) hi = i;
    const need = Math.max(hi, activeSlot, deckReservedSlot());
    const want = need < 0 ? 1 : minimalLayoutFor(need + 1);
    if (want !== layoutCount) { layoutCount = want; applyLayout(); }
  }
  // 2 / 4 / 6 / 9 keep their fixed grids (css layout-N). Any other count
  // gets the column count that gives the biggest 16:9 tiles in the stage
  // (fewest empty cells on a tie): 3 → 3×1 on a wide stage, 12 → 4×3, 16 → 4×4.
  const DECK_PRESET_LAYOUTS = [2, 4, 6, 9];
  // A single stream sizes the stage by its video; grids fill the stage. Use
  // the last grid-mode height so a preview from 1 stream matches the result.
  let deckMultiH = 0;
  function deckAutoShape(n) {
    n = Math.max(1, Math.min(MAX_SLOTS, n | 0));
    const w = playersEl.clientWidth || 1600;
    if (layoutCount > 1 && playersEl.clientHeight > 200) deckMultiH = playersEl.clientHeight;
    else if (layoutCount <= 1) {
      const stageH = (playersEl.parentElement && playersEl.parentElement.clientHeight) || (window.innerHeight - 90);
      if (stageH > 200) deckMultiH = stageH;
    }
    const h = deckMultiH || w * 0.45;
    let best = [n, 1], bestA = -1, bestWaste = 1e9;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      const tileW = Math.min(w / c, (h / r) * 16 / 9);
      const waste = c * r - n;
      if (tileW > bestA + 0.5 || (Math.abs(tileW - bestA) <= 0.5 && waste < bestWaste)) { bestA = tileW; best = [c, r]; bestWaste = waste; }
    }
    return best;
  }
  function deckApplyAutoShape() {
    if (!playersEl.classList.contains('layout-n')) { deckApplyLastRowFill(); return; }
    const [c, r] = deckAutoShape(layoutCount);
    playersEl.style.setProperty('--auto-cols', String(c));
    playersEl.style.setProperty('--auto-rows', String(r));
    deckApplyLastRowFill();
  }
  // Odd stream counts leave the last grid cell empty. Stretch the final slot
  // across the remaining columns so a 5/7/… stream layout has no dead hole.
  // Docked panels and aspect-ratio spans own their placement, so skip then.
  function deckApplyLastRowFill() {
    try {
      let cols = parseInt(playersEl.style.getPropertyValue('--auto-cols'), 10) || 0;
      if (!cols) cols = parseInt(getComputedStyle(playersEl).getPropertyValue('--auto-cols'), 10) || 0;
      frames.forEach(f => { if (f) { f.classList.remove('deck-last-frame'); f.style.removeProperty('--deck-last-span'); } });
      const fill = playersEl.classList.contains('layout-n') && !playersEl.classList.contains('lay-sidebar') && !playersEl.classList.contains('lay-stack') && !playersEl.classList.contains('du-smart-grid') && !playersEl.classList.contains('has-slot-dock') && !playersEl.classList.contains('has-aspect-span') && layoutCount > 1 && cols > 0 && layoutCount % cols !== 0;
      playersEl.classList.toggle('deck-fill-last', fill);
      if (!fill) return;
      const last = frames[layoutCount - 1];
      if (!last) return;
      last.classList.add('deck-last-frame');
      last.style.setProperty('--deck-last-span', ((((layoutCount - 1) % cols) + 1)) + ' / -1');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:fill', e); }
  }
  let deckAutoShapeT = 0;
  function deckScheduleAutoShape() {
    clearTimeout(deckAutoShapeT);
    deckAutoShapeT = setTimeout(deckApplyAutoShape, 80);
  }
  window.addEventListener('resize', () => {
    if (layoutCount <= 1) deckMultiH = 0;
    deckScheduleAutoShape();
  });
  document.addEventListener('fullscreenchange', () => {
    if (layoutCount <= 1) deckMultiH = 0;
    deckScheduleAutoShape();
  });
  // No ResizeObserver-driven re-shape: automatic per-channel chat visibility
  // on slot activation (91-chat-memory) must not flip the grid under the
  // pointer. Re-shape on applyLayout, window resize, fullscreen changes, and
  // explicit user sidebar toggles or sidebar resize drags.
  const DECK_SIDEBAR_TOGGLE_SEL = '#chatToggle, #queueToggleBtn, #libraryToggle, #relatedToggleBtn, #relatedToggle, #xFeedToggle, #redditFeedToggle, #bskyFeedToggle, .q-rail, .du-drawer-close, [data-xf="close"], [data-xf="hide"], [data-xf="expand"], [data-sf="close"], [data-sf="hide"], [data-sf="expand"], [data-pin-for="chatToggle"], [data-pin-for="queueToggleBtn"], [data-pin-for="libraryToggle"], [data-pin-for="xFeedToggle"], [data-pin-for="redditFeedToggle"], [data-pin-for="bskyFeedToggle"]';
  const DECK_SIDEBAR_RESIZER_SEL = '#resizer, #vResizer, #qResizer, #relResizer, #xFeedResizer, #redditFeedResizer, #bskyFeedResizer, .resizer, .v-resizer, .xf-resizer, .sf-resizer';
  let deckSidebarDragging = false;
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest(DECK_SIDEBAR_TOGGLE_SEL) : null;
    if (!t) return;
    if (layoutCount <= 1) deckMultiH = 0;
    deckScheduleAutoShape();
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && e.target.closest(DECK_SIDEBAR_RESIZER_SEL)) deckSidebarDragging = true;
  }, true);
  const deckSidebarDragEnd = () => {
    if (!deckSidebarDragging) return;
    deckSidebarDragging = false;
    if (layoutCount <= 1) deckMultiH = 0;
    deckScheduleAutoShape();
  };
  window.addEventListener('pointerup', deckSidebarDragEnd, true);
  window.addEventListener('pointercancel', deckSidebarDragEnd, true);
  document.addEventListener('dblclick', (e) => {
    if (!e.target || !e.target.closest || !e.target.closest(DECK_SIDEBAR_RESIZER_SEL)) return;
    if (layoutCount <= 1) deckMultiH = 0;
    deckScheduleAutoShape();
  });
  window.addEventListener('deck-sidebar-resized', () => {
    if (layoutCount <= 1) deckMultiH = 0;
    deckScheduleAutoShape();
  });
  let deckFramesWired = false, deckFramesWireScheduled = false;
  function applyLayout() {
    // Detachment (111) must wait until every part's boot wiring has run:
    // wiring loops query the live DOM for slot buttons, so frames detached
    // during initial bundle execution would never get their listeners.
    if (!deckFramesWireScheduled) {
      deckFramesWireScheduled = true;
      setTimeout(() => { deckFramesWired = true; try { applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:late-mount', e); } }, 0);
    }
    // Remember a fullscreen slot across the relayout: hiding its frame
    // (display:none) drops fullscreen, so put it back when it survives.
    let fsSlot = -1;
    try {
      const fe = document.fullscreenElement;
      if (fe && fe.classList && fe.classList.contains('screen-frame')) fsSlot = +(fe.getAttribute('data-slot') || -1);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:384', e); }
    playersEl.classList.remove('layout-2', 'layout-4', 'layout-6', 'layout-9', 'layout-n');
    if (DECK_PRESET_LAYOUTS.indexOf(layoutCount) >= 0) playersEl.classList.add('layout-' + layoutCount);
    else if (layoutCount > 1) { playersEl.classList.add('layout-n'); deckApplyAutoShape(); }
    // On-demand slot DOM (111): frames past the layout with nothing loaded
    // leave the document entirely (detached nodes keep their boot-wired
    // listeners and screens[] refs); they reattach in slot order on grow.
    for (let i = 0; i < MAX_SLOTS; i++) {
      const f = frames[i];
      if (i < layoutCount) {
        if (!f.isConnected) {
          const next = frames.slice(i + 1).find(x => x && x.isConnected);
          if (next) playersEl.insertBefore(f, next); else playersEl.appendChild(f);
        }
        f.style.display = 'flex';
      } else if (!slots[i] && deckFramesWired) {
        f.style.display = 'none';
        if (f.isConnected) f.remove();
      } else {
        f.style.display = 'none';
      }
    }
    layoutToggle.textContent = layoutCount + ' stream' + (layoutCount > 1 ? 's' : '');
    layoutToggle.classList.toggle('active', layoutCount > 1);
    if (activeSlot >= layoutCount) setActiveSlot(0);
    updateSlotPicker();
    updateSlotChrome();
    applyFocusMode();
    // The first pass runs before the browser has laid out the new grid, so its
    // height can be the old one-slot stage. Re-shape once the real grid height
    // is known; otherwise an odd count picks too few columns and leaves a hole.
    if (playersEl.classList.contains('layout-n')) {
      requestAnimationFrame(() => { try { if (playersEl.classList.contains('layout-n')) deckApplyAutoShape(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:shape', e); } });
    }
    if (fsSlot >= 0 && fsSlot < layoutCount && slots[fsSlot]) {
      setTimeout(() => {
        try {
          if (document.fullscreenElement) return;
          if (Date.now() - (window.__deckFsExitedAt || 0) < 1000) return;
          if (frames[fsSlot].style.display === 'none') return;
          const el = frames[fsSlot];
          if (el && el.requestFullscreen) el.requestFullscreen().catch(() => {
            try { if (window.deck && window.deck.fsFrame) window.deck.fsFrame(fsSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:402', e); }
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:404', e); }
      }, 60);
    }
  }
  try { applyLayout = deckHookable('applyLayout', applyLayout); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:408', e); }   // hooks: 01a
  // Slot picker shows the video TITLE, never a bare id/URL.
  function slotDisplayLabel(i) {
    const st = slots[i];
    if (!st) return '';
    try {
      const vi = (typeof deckVinfoGet === 'function') ? deckVinfoGet(st.url) : {};
      if (vi && vi.title) return String(vi.title).slice(0, 60);
      if (vi && vi.channel) return String(vi.channel).slice(0, 60);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:417', e); }
    const lab = String(st.label || '');
    if (/^(YouTube|youtu\.be)[ ·\/]+[A-Za-z0-9_-]{6,}$/.test(lab) || /^[A-Za-z0-9_-]{11}$/.test(lab)) return 'YouTube video';
    if (/^https?:\/\//.test(lab)) {
      try {
        const u = new URL(lab);
        return (u.hostname.replace(/^www\./, '') + u.pathname).slice(0, 60);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:424', e); }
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:443', e); }
  function setActiveSlot(i) {
    activeSlot = Math.max(0, Math.min(MAX_SLOTS - 1, i));
    // Grow the grid for the selected slot before anything can shrink it back.
    ensureLayoutForSlot(activeSlot);
    frames.forEach((f, idx) => f.classList.toggle('active-slot', idx === activeSlot));
    slotPicker.value = String(activeSlot);
  }
  try { setActiveSlot = deckHookable('setActiveSlot', setActiveSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:456', e); }   // hooks: 01a
  // A single click anywhere on a slot makes it active (except the close button / drag handles).
  let lastFrameHoverAt = 0, lastFrameHoverIdx = -1;
  frames.forEach((f, i) => {
    f.addEventListener('pointerenter', () => { lastFrameHoverAt = Date.now(); lastFrameHoverIdx = i; });
    f.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || i === activeSlot) return;
      const t = e.target;
      if (t && t.closest && t.closest('.close-slot, .grid-handle, .slot-resizer, .dk-home-arrow')) return;
      setActiveSlot(i);
    }, true);
    f.addEventListener('focusin', (e) => {
      if (i === activeSlot) return;
      const t = e.target;
      if (t && t.closest && t.closest('.close-slot, .grid-handle, .slot-resizer, .dk-home-arrow')) return;
      setActiveSlot(i);
    });
  });
  // Cross-origin <iframe> / <webview> clicks don't fire host pointerdown;
  // Chromium moves document.activeElement to the clicked frame and fires window blur.
  // Ignore app-level Alt-Tab blurs when the pointer wasn't recently inside that frame.
  window.addEventListener('blur', () => {
    try {
      if (document.hidden) return;
      const ae = document.activeElement;
      if (!ae || (ae.tagName !== 'IFRAME' && ae.tagName !== 'WEBVIEW')) return;
      const fr = ae.closest && ae.closest('.screen-frame[data-slot]');
      if (!fr) return;
      const idx = parseInt(fr.getAttribute('data-slot') || '-1', 10);
      if (idx >= 0 && idx < MAX_SLOTS && idx !== activeSlot && (lastFrameHoverIdx === idx || Date.now() - lastFrameHoverAt < 2500)) {
        setActiveSlot(idx);
      }
    } catch (_e) { deckDebugCatch('03-backup-search-layout-focus', _e); }
  });
  function ensureLayoutForSlot(i) {
    if (typeof i !== 'number' || i <= 0 || i >= MAX_SLOTS) return;
    if (i >= layoutCount) {
      deckReserveSlot(i);
      layoutCount = layoutAutoFit ? minimalLayoutFor(i + 1) : Math.max(layoutCount, i + 1);
      applyLayout();
      if (typeof refreshChats === 'function') try { refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:ensure-chats', e); }
    }
  }
  slotPicker.addEventListener('change', () => {
    setActiveSlot(parseInt(slotPicker.value, 10) || 0);
  });
  layoutToggle.addEventListener('click', (e) => {
    try { e.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:495', err); }
    // Chooser popup instead of cycling: pick the slot count directly.
    const wasOpen = !!document.querySelector('.layout-popup');
    closeLayoutPopup();
    if (wasOpen) return;
    const pop = document.createElement('div');
    pop.className = 'slot-popup layout-popup';
    pop._mxAnchor = layoutToggle;
    try {
      const pin = document.querySelector('#pinnedBar [data-pin-for="layoutToggle"]');
      const anchor = layoutToggle.offsetParent ? layoutToggle : (pin && pin.offsetParent ? pin : moreBtn);
      const r = anchor.getBoundingClientRect();
      pop.style.width = '300px';
      if (r.width > 0 && r.height > 0) {
        pop.style.left = Math.max(8, Math.min(window.innerWidth - 312, r.left)) + 'px';
        pop.style.top = Math.max(8, Math.min(window.innerHeight - 200, r.bottom + 6)) + 'px';
      } else {
        // Header hidden (mini player): open above the mini transport bar.
        const bar = document.querySelector('.mini-transport');
        const br = bar ? bar.getBoundingClientRect() : null;
        pop.style.left = Math.max(8, Math.round(window.innerWidth / 2 - 150)) + 'px';
        pop.style.top = Math.max(8, (br && br.height ? br.top : window.innerHeight) - 190) + 'px';
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:518', err); }
    // Quick picks + a 1–16 slider. The label shows the grid each count
    // makes; the layout applies when the slider is released (dragging across
    // counts would otherwise re-lay out every live embed on the way).
    const shapeOf = (n) => n === 1 ? '' : n === 2 ? '2 × 1' : n === 4 ? '2 × 2' : n === 6 ? '3 × 2' : n === 9 ? '3 × 3' : deckAutoShape(n).join(' × ');
    const sayN = (n) => n + ' stream' + (n > 1 ? 's' : '') + (n > 1 ? ' · ' + shapeOf(n) + ' grid' : '');
    let html = '<div class="slot-popup-title lay-n-title">Streams <span class="lay-n-val">' + sayN(layoutCount) + '</span></div><div class="slot-popup-opts lay-n-quick">';
    [1, 2, 3, 4, 6, 9, 12, 16].forEach(n => {
      html += '<button type="button" data-n="' + n + '" title="' + sayN(n) + '" aria-label="' + sayN(n) + '"' + (n === layoutCount ? ' class="on"' : '') + '>' + n + '</button>';
    });
    html += '</div><div class="lay-n-slider"><input type="range" min="1" max="' + MAX_SLOTS + '" step="1" value="' + layoutCount + '" aria-label="Number of streams">' +
      '<div class="lay-n-ticks">' + [1, 4, 8, 12, MAX_SLOTS].map(v => '<span style="left:' + ((v - 1) / (MAX_SLOTS - 1) * 100).toFixed(2) + '%">' + v + '</span>').join('') + '</div></div>' +
      '<div class="slot-popup-note">Picking a number turns off automatic slot count.</div>';
    pop.innerHTML = html;
    const pick = (n, keepOpen) => {
      n = Math.max(1, Math.min(MAX_SLOTS, n | 0));
      // Manual layout choice ends auto-fit for this profile.
      layoutAutoFit = false;
      try { localStorage.setItem('deck_layout_autofit', '0'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:536', err); }
      layoutCount = n;
      applyLayout(); refreshChats();
      if (!keepOpen) closeLayoutPopup();
    };
    const range = pop.querySelector('.lay-n-slider input');
    const showN = (n) => {
      pop.querySelector('.lay-n-val').textContent = sayN(n);
      pop.querySelectorAll('button[data-n]').forEach(x => x.classList.toggle('on', +x.dataset.n === n));
    };
    pop.querySelectorAll('button[data-n]').forEach(b => b.addEventListener('click', (ev) => {
      try { ev.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:547', err); }
      pick(parseInt(b.dataset.n, 10) || 1);
    }));
    range.addEventListener('input', () => showN(+range.value));
    range.addEventListener('change', () => { showN(+range.value); pick(+range.value, true); });
    range.addEventListener('pointerdown', (ev) => { try { ev.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:552', err); } });
    document.body.appendChild(pop);
    // Listeners belong to this popup only and are always removed with it — a
    // leftover "click away" listener used to close the next popup before the
    // chosen count could register, so every other pick did nothing.
    const away = (ev) => {
      try {
        if (!pop.contains(ev.target) && !deckMenuAnchorContains(layoutToggle, ev.target) && !deckMenuAnchorContains(pop._mxAnchor, ev.target)) closeLayoutPopup();
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:560', err); }
    };
    const onKey = (ev) => { if (ev && ev.key === 'Escape') closeLayoutPopup(); };
    const t = setTimeout(() => {
      try {
        document.addEventListener('pointerdown', away, true);
        document.addEventListener('keydown', onKey, true);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:567', err); }
    }, 0);
    layoutPopupCleanup = () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', onKey, true);
    };
  });
  let layoutPopupCleanup = null;
  function closeLayoutPopup() {
    try { if (layoutPopupCleanup) layoutPopupCleanup(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:577', e); }
    layoutPopupCleanup = null;
    try { document.querySelectorAll('.layout-popup').forEach(p => p.remove()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:579', e); }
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:617', e); }
  }
  function deckUndoClose() {
    const last = closedStack.pop();
    if (!last) { deckRefreshUndoBtn(); return false; }
    const i = last.index;
    deckReserveSlot(i);
    if (i >= layoutCount) layoutCount = minimalLayoutFor(i + 1);
    applyLayout();
    const data = last.data || {};
    // Drop transient runtime flags so a restored slot never inherits a stale
    // pause/cap from before it was closed.
    ['_qCap', '_qCapAt', 'bwPaused', '_bgPaused', '_resumeSavedT', '_resumeSavedDur', '_deckPlaying', '_twInit', '_twApiFailed'].forEach(k => { try { delete data[k]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:629', e); } });
    slots[i] = data;
    renderSlot(i);
    setActiveSlot(i);
    refreshChats();
    updateStatus();
    updateSlotPicker();
    updateSlotChrome();
    deckRefreshUndoBtn();
    try { errorLine.textContent = 'Reopened ' + (data.label || ('slot ' + (i + 1))) + (closedStack.length ? ' — ' + closedStack.length + ' more in undo.' : '.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:638', e); }
    return true;
  }
  function deckClearChapterStrip(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (fr) {
        fr._chapToken = (fr._chapToken | 0) + 1;
        fr.querySelectorAll('.deck-chapters').forEach(el => el.remove());
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:648', e); }
  }
  // Drop any stale chapter bar for a slot and fetch chapters for the new video.
  function deckChaptersRefresh(i) {
    try { deckClearChapterStrip(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:652', e); }
    try { deckChapterStrip(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:653', e); }
  }
  function closeSlot(i) {
    if (i < 0 || i >= MAX_SLOTS || !slots[i]) return;
    try { if (typeof deckAutoplayCancel === 'function') deckAutoplayCancel(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:656', e); }
    try { saveResumeForSlot(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:657', e); }
    // A just-reordered slot carries a restore snapshot pointing back to its
    // owner. Runtime restore objects must not enter Undo's serialized state.
    const seen=new WeakSet(),data=JSON.parse(JSON.stringify(slots[i],(key,value)=>{
      if(key==='_slotRestore'||key==='_liveRestart')return undefined;
      if(value&&typeof value==='object'){if(seen.has(value))return undefined;seen.add(value);}return value;
    }));
    slots[i]._slotRestore?.cleanup?.();slots[i]._liveRestart?.cleanup?.();
    try { destroySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:658', e); }
    closedStack.push({ index: i, data });
    if (closedStack.length > 10) closedStack.shift();
    deckRefreshUndoBtn();
    slots[i] = null;
    if (activeSlot === i) {
      let nextActive = 0;
      for (let k = MAX_SLOTS - 1; k >= 0; k--) { if (slots[k]) { nextActive = k; break; } }
      try { setActiveSlot(nextActive); } catch (_) { activeSlot = nextActive; }
    }
    try { deckClearChapterStrip(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:663', e); }
    screens[i].innerHTML = emptyHtml(i);
    setHealth(i, null);
    updateSlotChrome();
    refreshChats();
    try { deckRefreshMixerIfOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:668', e); }
    updateStatus();
    updateSlotPicker();
    try { resumeBandwidthVictims(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:671', e); }
  }
  try { closeSlot = deckHookable('closeSlot', closeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('03-backup-search-layout-focus:673', e); }   // hooks: 01a
  undoCloseBtn.addEventListener('click', () => { deckUndoClose(); });

