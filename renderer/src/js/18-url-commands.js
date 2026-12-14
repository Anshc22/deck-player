  // ═══ URL-bar commands: /mute 2, /solo 1, /theater, /sleep 30 … ═══
  function deckSleepBadge() {    let el = deckEl('sleepBadge');
    if (!el) {
      el = document.createElement('span');
      el.id = 'sleepBadge';
      el.className = 'sleep-badge';
      el.setAttribute('data-tip', 'Sleep timer — pauses every slot when it fires · /sleep off to cancel');
      el.setAttribute('data-tip-pos', 'below');
      const host = document.querySelector('header .header-actions');
      if (host) host.insertBefore(el, host.firstChild);
    }
    return el;
  }
  function deckSleepDefault() {
    try {
      const v = parseFloat(localStorage.getItem('deck_sleep_mins'));
      if (v > 0 && v <= 480) return v;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:18', e); }
    return 30;
  }
  // Wall-clock time the timer fires, for "ends 9:45 PM" labels.
  function deckSleepClock(until) {
    try {
      const d = new Date(until || DECK25.sleepUntil || 0);
      if (!d || !isFinite(d.getTime())) return '';
      return deckTime(d);
    } catch (e) { return ''; }
  }
  // Badge tooltip follows the timer: fire time while armed, default when idle.
  function deckSleepTipSet() {
    try {
      const b = deckEl('sleepBadge');
      if (!b) return;
      const t = deckSleepClock();
      b.setAttribute('data-tip', t
        ? 'Sleep timer ends ' + t + ' — pauses + mutes every slot · /sleep off to cancel'
        : 'Sleep timer — pauses every slot when it fires · /sleep off to cancel');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:38', e); }
  }
  function deckSleepLabel() {
    try {
      const b = document.getElementById('sleepBtn');
      if (!b) return;
      if (DECK25.sleepUntil) b.textContent = 'Sleep timer: off' + (deckSleepClock() ? ' (ends ' + deckSleepClock() + ')' : '');
      else if (typeof DECK_SLEEPFADE !== 'undefined' && DECK_SLEEPFADE.atEnd) b.textContent = 'Sleep timer: off (end of video)';
      else {
        let t = 'Sleep timer… (' + deckSleepDefault() + 'm)';
        try { const d = (typeof sleepDailyGet === 'function') ? sleepDailyGet() : ''; if (d) t += ' · daily ' + d; } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:48', e); }
        b.textContent = t;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:51', e); }
  }
  async function deckAskSleep() {
    try {
      if (DECK25.sleepUntil) { deckSetSleep(0); deckSleepLabel(); return; }
      const raw = await askText('Sleep timer (minutes)', String(deckSleepDefault()), 'Pauses + mutes every slot when it fires. 0 cancels.');
      if (raw === null) return;
      const mins = parseFloat(raw);
      if (!(mins > 0)) { deckSetSleep(0); }
      else {
        try { localStorage.setItem('deck_sleep_mins', String(mins)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:61', e); }
        deckSetSleep(mins);
      }
      deckSleepLabel();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:65', e); }
  }
  function deckSetSleep(minutes) {
    if (DECK25._sleepTimer) { clearTimeout(DECK25._sleepTimer); DECK25._sleepTimer = null; }
    if (DECK25._sleepTick) { clearInterval(DECK25._sleepTick); DECK25._sleepTick = null; }
    const badge = deckSleepBadge();
    const mins = parseFloat(minutes) || 0;
    if (!(mins > 0)) {
      DECK25.sleepUntil = 0;
      if (badge) { badge.classList.remove('on'); badge.textContent = ''; }
      try { deckSleepTipSet(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:75', e); }
      try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:76', e); }
      errorLine.textContent = 'Sleep timer off.';
      return false;
    }
    const until = Date.now() + mins * 60000;
    DECK25.sleepUntil = until;
    if (badge) { badge.classList.add('on'); badge.textContent = '⏱ ' + fmtTime(Math.round(mins * 60)); }
    try { deckSleepTipSet(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:83', e); }
    DECK25._sleepTick = setInterval(() => {
      const b = deckEl('sleepBadge');
      if (b) b.textContent = '⏱ ' + fmtTime(Math.max(0, Math.round((until - Date.now()) / 1000)));
    }, 1000);
    DECK25._sleepTimer = setTimeout(() => {
      DECK25._sleepTimer = null;
      if (DECK25._sleepTick) { clearInterval(DECK25._sleepTick); DECK25._sleepTick = null; }
      DECK25.sleepUntil = 0;
      const b = deckEl('sleepBadge');
      if (b) { b.classList.remove('on'); b.textContent = ''; }
      try { deckSleepTipSet(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:94', e); }
      try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:95', e); }
      // Hard stop: pause what can pause, mute everything else (Twitch/Kick
      // live embeds expose no pause API, so silence is the guarantee).
      try {
        if (!pausedGlobal) deckTogglePlayback();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:100', e); }
      try {
        slots.forEach(s => { if (s) s.muted = true; });
        applyAudioStates();
        updateSlotChrome();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:105', e); }
      errorLine.textContent = 'Sleep timer fired — every slot paused and muted. Unmute / Space to resume.';
      try { if (window.deck && window.deck.setTrayTip) window.deck.setTrayTip('Deck — sleep timer paused playback'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:107', e); }
    }, mins * 60000);
    errorLine.textContent = 'Sleep timer: pausing every slot in ' + mins + ' minute' + (mins === 1 ? '' : 's') + ' — ends ' + deckSleepClock(until) + ' (/sleep off to cancel).';
    try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:110', e); }
    return true;
  }
  // Per-slot sleep: pause + mute ONE slot after N minutes (session-only).
  function deckSlotSleepLabel(i) {
    try {
      const s = slots[i];
      if (!s || !s.slotSleepUntil) return '';
      const left = Math.max(0, Math.round((s.slotSleepUntil - Date.now()) / 1000));
      return '⏱ ' + fmtTime(left);
    } catch (e) { return ''; }
  }
  function deckPauseSlot(i) {
    try {
      const s = slots[i];
      if (!s) return false;
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
      if (v && !v.paused) { try { v.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:127', e); } }
      const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
      if (f && f.contentWindow) {
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:130', e); }
      }
      s.muted = true;
      try { applyAudioStates(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:133', e); }
      try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:134', e); }
      return true;
    } catch (e) { return false; }
  }
  function deckSetSlotSleep(i, minutes) {
    try {
      const s = slots[i];
      if (!s) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      if (s._slotSleepTimer) { clearTimeout(s._slotSleepTimer); s._slotSleepTimer = null; }
      const mins = parseFloat(minutes) || 0;
      s.slotSleepUntil = 0;
      if (!(mins > 0)) {
        errorLine.textContent = 'Slot ' + (i + 1) + ' sleep off.';
        try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:147', e); }
        return false;
      }
      s.slotSleepUntil = Date.now() + mins * 60000;
      s._slotSleepTimer = setTimeout(() => {
        if (slots[i] !== s) return; // slot was closed/reloaded since arming
        s._slotSleepTimer = null;
        s.slotSleepUntil = 0;
        deckPauseSlot(i);
        errorLine.textContent = 'Slot ' + (i + 1) + ' sleep fired — paused and muted.';
        try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:157', e); }
        try { if (typeof openSlotPopupRefresh === 'function') openSlotPopupRefresh(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:158', e); }
      }, mins * 60000);
      errorLine.textContent = 'Slot ' + (i + 1) + ' sleeps in ' + mins + ' minute' + (mins === 1 ? '' : 's') + '.';
      try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:161', e); }
      return true;
    } catch (e) { return false; }
  }
  async function deckAskSlotSleep(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const raw = await askText('Sleep timer for slot ' + (i + 1) + ' (minutes, 0 = off)', '30');
      if (raw === null) return;
      deckSetSlotSleep(i, parseFloat(raw));
      try { openSlotPopupRefresh(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:171', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:172', e); }
  }
    function deckSlotArg(v, dflt) {    const n = parseInt(v, 10);
    if (!n || isNaN(n)) return typeof dflt === 'number' ? dflt : activeSlot;
    return Math.min(MAX_SLOTS - 1, Math.max(0, n - 1));
  }
  function deckCommandHelp() {
    return [
      '/mute N · /unmute N · /mute-all · /unmute-all',
      '/solo N · /solo off · /focus N · /focus off',
      '/theater [N] · /theater off · /layout 4 · /grid reset|handles',
      '/swap A B · /move A B · /retry N · /undo · /clear · /mini',
      '/pip [N] [chat] · /pip-follow on|off|auto · /pip-close · /syncseek 120 · /dvr pause|resume|live',
      '/theme next|<name>|new · /density compact|auto · /font 110 · /accent #ff8844|reset',
      '/sleep 30 · /sleep off · /preset save NAME · /preset NAME',
      '/wall · /control · /window left|right|center|maximize|restore · /shortcuts · /help',
      '/private [N|off] · no history/resume/stats for that slot'
    ].join('\n');
  }
  // The command list needs real estate — a one-line status dump used to scroll
  // the whole layout. Shown in a centred, scrollable panel instead.
  let deckHelpPanelEl = null;
  function deckCloseHelpPanel() {
    try { if (deckHelpPanelEl) deckHelpPanelEl.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:195', e); }
    deckHelpPanelEl = null;
  }
  // One row per command: [syntax, what it does].
  const DECK_CMD_ROWS = [
    ['/mute N', 'Mute slot N'], ['/unmute N', 'Unmute slot N'],
    ['/mute-all · /unmute-all', 'Mute or unmute every slot'],
    ['/solo N · /solo off', 'Hear only slot N'],
    ['/focus N · /focus off', 'Make slot N big'],
    ['/theater [N] · /theater off', 'Theater mode for a slot'],
    ['/layout 4', 'Set the number of slots'],
    ['/grid reset|handles', 'Reset the grid or show resize handles'],
    ['/swap A B · /move A B', 'Swap or move streams between slots'],
    ['/retry N', 'Reload slot N'], ['/undo', 'Reopen the last closed stream'],
    ['/clear', 'Stop every slot'], ['/mini', 'Toggle the mini player'],
    ['/pip [N] [chat]', 'Picture-in-picture for slot N (or its chat)'],
    ['/pip-follow on|off|auto', 'PiP follows the active (or loudest) slot'],
    ['/pip-close', 'Close every PiP window'],
    ['/syncseek 120', 'Seek every slot to 120 s'],
    ['/dvr pause|resume|live', 'Pause, resume or jump to live'],
    ['/theme next|<name>|new|edit', 'Change the theme, or open the theme editor'],
    ['/density compact|auto', 'Interface density'],
    ['/font 110', 'Interface text size in %'],
    ['/accent #ff8844|reset', 'Accent color'],
    ['/sleep 30 · /sleep off', 'Sleep timer in minutes'],
    ['/preset save NAME · /preset NAME', 'Save or load a slot preset'],
    ['/wall · /control', 'Video wall or control window'],
    ['/window left|right|center', 'Snap the window'],
    ['/window maximize|restore', 'Maximize or restore the window'],
    ['/shortcuts · /help', 'Shortcuts page or this list'],
    ['/private [N|off]', 'No history, resume or stats for that slot']
  ];
  function deckShowHelpPanel() {
    deckCloseHelpPanel();
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const bd = msModal('deckHelpPanel', '<h2>URL-bar commands</h2><p class="hint">Type any of these in the URL bar (or ' + escHtml(deckComboLabel(deckCurrentCombo('palette'))) + ') and press Play. ' + escHtml(deckComboLabel(deckCurrentCombo('shortcuts-page'))) + ' opens the shortcuts page.</p>' +
      '<div class="cmd-list">' + DECK_CMD_ROWS.map(([c, d]) => '<code>' + esc(c) + '</code><span>' + esc(d) + '</span>').join('') + '</div>' +
      '<div class="actions"><button type="button" id="deckHelpClose">Close</button></div>', 'ms-modal cmd-modal');
    bd.querySelector('#deckHelpClose').addEventListener('click', deckCloseHelpPanel);
    deckHelpPanelEl = bd;
    return bd;
  }
  function deckRunCommand(raw) {
    const line = String(raw || '').trim();
    const parts = line.slice(1).split(/\s+/).filter(Boolean);
    const cmd = (parts.shift() || '').toLowerCase();
    const a1 = parts[0];
    const a2 = parts[1];
    const say = (msg) => { if (msg) errorLine.textContent = msg; return true; };
    switch (cmd) {
      case 'help': case '?':
        DECK25.lastHelp = deckCommandHelp();
        deckShowHelpPanel();
        return true;
      case 'mute': {
        const i = deckSlotArg(a1);
        if (!slots[i]) return say('Slot ' + (i + 1) + ' is empty.');
        if (!effectiveMuted(i)) toggleMute(i);
        return say('Slot ' + (i + 1) + ' muted.');
      }
      case 'unmute': {
        const i = deckSlotArg(a1);
        if (!slots[i]) return say('Slot ' + (i + 1) + ' is empty.');
        if (slots[i].muted) toggleMute(i);
        if (slots[i].solo) toggleSolo(i);
        return say('Slot ' + (i + 1) + ' unmuted.');
      }
      case 'mute-all': {
        if (slots.some((s, k) => s && !effectiveMuted(k))) toggleMuteAll();
        return say('Every loaded slot muted.');
      }
      case 'unmute-all': {
        if (!slots.some((s, k) => s && !effectiveMuted(k))) toggleMuteAll();
        return say('Every loaded slot audible.');
      }
      case 'solo': {
        if (String(a1).toLowerCase() === 'off') {
          slots.forEach((s, k) => { if (s && s.solo) toggleSolo(k); });
          return say('Solo cleared.');
        }
        const i = deckSlotArg(a1);
        if (!slots[i]) return say('Slot ' + (i + 1) + ' is empty.');
        if (!slots[i].solo) toggleSolo(i);
        return say('Solo on slot ' + (i + 1) + '.');
      }
      case 'focus': {
        if (String(a1).toLowerCase() === 'off') { focusMode = false; applyFocusMode(); return say('Focus off.'); }
        const i = deckSlotArg(a1);
        setActiveSlot(i);
        focusMode = true;
        applyFocusMode();
        return say('Focused slot ' + (i + 1) + '.');
      }
      case 'theater': {
        if (String(a1).toLowerCase() === 'off') { deckSetSlotTheater(-1, false); return say('Slot theater off.'); }
        if (a1) { const i = deckSlotArg(a1); deckSetSlotTheater(i, true); return say('Slot ' + (i + 1) + ' in theater.'); }
        toggleTheater();
        return true;
      }
      case 'layout': {
        if (String(a1).toLowerCase() === 'next' || !a1) { layoutToggle.click(); return true; }
        const n = parseInt(a1, 10);
        if (!(n >= 1 && n <= MAX_SLOTS)) return say('Layout must be 1–' + MAX_SLOTS + ' (or /layout next).');
        // Manual layout choice ends auto-fit (mirrors the layout picker popup);
        // otherwise applyLayout -> updateSlotChrome -> autoFitLayout reverts it.
        layoutAutoFit = false;
        try { localStorage.setItem('deck_layout_autofit', '0'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:301', err); }
        layoutCount = n;
        applyLayout(); refreshChats();
        return say(n + '-slot layout.');
      }
      case 'grid': {
        if (String(a1).toLowerCase() === 'handles') { deckToggleGridHandles(); return true; }
        deckGridReset();
        return true;
      }
      case 'swap': {
        const from = deckSlotArg(a1), to = deckSlotArg(a2, -1);
        if (to < 0) return say('Usage: /swap 1 2 (slot numbers).');
        if (deckSwapSlots(from, to)) return say('Swapped slots ' + (from + 1) + ' and ' + (to + 1) + '.');
        return true;
      }
      case 'move': {
        const from = deckSlotArg(a1), to = deckSlotArg(a2, -1);
        if (to < 0) return say('Usage: /move 1 3 (slot numbers).');
        if (deckMoveSlot(from, to)) return say('Moved slot ' + (from + 1) + ' to position ' + (to + 1) + '.');
        return true;
      }
      case 'retry': case 'reload': {
        slotRetry(deckSlotArg(a1));
        return true;
      }
      case 'undo': {
        if (!deckUndoClose()) return say('Nothing to undo — no recently closed streams.');
        return true;
      }
      case 'syncseek': {
        const sec = parseFloat(a1);
        if (isNaN(sec)) return say('Usage: /syncseek 120 (seconds).');
        document.querySelectorAll('iframe[src*="youtube.com/embed"]').forEach(f => {
          try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [sec, true] }), '*'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:335', e); }
        });
        const n = (typeof deckSyncSeekLocal === 'function') ? deckSyncSeekLocal(sec) : 0;
        return say('Seek to ' + sec + 's' + (n ? ' — ' + n + ' native slot' + (n === 1 ? '' : 's') + ' frame-accurate.' : '.'));
      }
      case 'cliptrim': {
        deckClipTrimSave();
        return true;
      }
      case 'syncwatch': {
        const on = String(a1 || '').toLowerCase();
        const cur = (typeof deckSyncWatchOn === 'function') ? deckSyncWatchOn() : false;
        const next = (on === 'on') ? true : (on === 'off' ? false : !cur);
        try { localStorage.setItem('deck_syncwatch', next ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:348', e); }
        return say('Sync-watch ' + (next ? 'on — native VODs follow the active slot.' : 'off.'));
      }
      case 'transcript': {
        deckDownloadTranscript(deckSlotArg(a1));
        return true;
      }
      case 'private': {
        if (String(a1).toLowerCase() === 'off') {
          slots.forEach((s, k) => { if (s && s.private && typeof lfPrivateSet === 'function') lfPrivateSet(k, false); });
          return say('Private mode off everywhere.');
        }
        const i = deckSlotArg(a1);
        if (!slots[i]) return say('Slot ' + (i + 1) + ' is empty.');
        if (typeof lfPrivateSet !== 'function') return say('Private mode unavailable.');
        lfPrivateSet(i, !slots[i].private);
        return say('Slot ' + (i + 1) + (slots[i].private ? ' is private — no history, resume or stats.' : ' is no longer private.'));
      }
      case 'dvr': {
        if (typeof dvrPause !== 'function') return say('DVR unavailable.');
        const sub = String(a1 || '').toLowerCase();
        if (sub === 'resume') { dvrResume(deckSlotArg(a2)); return true; }
        if (sub === 'live' || sub === 'edge') { dvrLive(deckSlotArg(a2)); return true; }
        if (sub === 'status') { const b = dvrBehind(activeSlot); return say(b > 1 ? ('Slot ' + (activeSlot + 1) + ' is ' + Math.round(b) + 's behind live.') : 'Slot ' + (activeSlot + 1) + ' is at the live edge.'); }
        dvrPause(deckSlotArg(a1)); return true;
      }
      case 'clear': stopBtn.click(); return say('All slots stopped.');
      case 'mini': deckToggleMini(); return say('Mini player toggled.');
      case 'pip': {
        deckPipSlot(deckSlotArg(a1), String(a2 || a1).toLowerCase() === 'chat');
        return true;
      }
      case 'pip-follow': {
        const on = String(a1 || '').toLowerCase();
        if (on === 'off') { deckSetPipFollow(false); return say('PiP follow off.'); }
        if (on === 'on') { deckSetPipFollowAuto(false); deckSetPipFollow(true); return say('PiP now follows the active slot.'); }
        if (on === 'auto') { deckSetPipFollow(true); deckSetPipFollowAuto(true); return say('PiP auto-follows the loudest live slot.'); }
        deckTogglePipFollow();
        return true;
      }
      case 'pip-close': deckCloseAllPip(); return say('Closed every PiP window.');
      case 'theme': {
        const want0 = String(a1 || '').toLowerCase();
        if (!want0 || want0 === 'next') { const n = deckCycleTheme(); return say('Theme: ' + n + '.'); }
        if (want0 === 'edit' || want0 === 'custom' || want0 === 'new') { deckOpenThemeEditor({ from: deckEffectiveTheme(), edit: want0 === 'edit' }); return say('Theme editor open.'); }
        // Ids or names ("tokyo-storm", "Tokyo Night Storm", or a theme of yours).
        const all = deckAllThemes();
        const rest = String(raw || '').replace(/^\/\S+\s*/, '').trim().toLowerCase();
        const hit = all.find(t => t.label.toLowerCase() === rest) || all.find(t => t.id === rest.replace(/\s+/g, '-')) || all.find(t => t.id === want0 && rest === want0) ||
          all.find(t => t.label.toLowerCase().indexOf(rest) === 0);
        if (!hit) return say('No theme "' + rest + '". Themes (' + all.length + '): ' + all.map(t => t.id).join(', ') + ' — or /theme next, /theme new.');
        const want = hit.id;
        applyTheme(want);
        return say('Theme: ' + deckEffectiveTheme() + '.');
      }
      case 'density': {
        const v = String(a1 || '').toLowerCase();
        if (['comfortable', 'compact', 'ultra', 'auto'].indexOf(v) < 0) return say('Density: comfortable, compact, ultra or auto.');
        DECK25.density = v;
        deckLS('deck_density', v);
        const eff = deckApplyDensity(v);
        return say('Density: ' + eff + (v === 'auto' ? ' (auto under 1000px)' : '') + '.');
      }
      case 'font': {
        const n = parseFloat(a1);
        if (!n) return say('Usage: /font 85–135 (percent).');
        const scale = Math.max(0.7, Math.min(1.6, n / 100));
        DECK25.fontScale = deckApplyFontScale(scale);
        deckLS('deck_font_scale', DECK25.fontScale);
        return say('Font size: ' + Math.round(scale * 100) + '%.');
      }
      case 'accent': {
        if (!a1 || String(a1).toLowerCase() === 'reset') {
          DECK25.accent = '';
          deckLS('deck_accent', '');
          deckApplyAccent('');
          return say('Accent reset to the theme default.');
        }
        if (!/^#?[0-9a-f]{3,8}$/i.test(a1)) return say('Usage: /accent #ff8844 or /accent reset.');
        const hex = a1.charAt(0) === '#' ? a1 : '#' + a1;
        DECK25.accent = deckApplyAccent(hex);
        deckLS('deck_accent', DECK25.accent);
        return say('Accent: ' + DECK25.accent + '.');
      }
      case 'resume': {
        const n = deckResumeAllSlots();
        return say('Resumed ' + n + ' slot' + (n === 1 ? '' : 's') + '.');
      }
      case 'sleep': {
        if (!a1) {
          if (!DECK25.sleepUntil) return say('No sleep timer running — /sleep 30 to start one.');
          const left = Math.max(0, Math.round((DECK25.sleepUntil - Date.now()) / 1000));
          const ends = (typeof deckSleepClock === 'function') ? deckSleepClock() : '';
          return say('Sleep timer: ' + fmtTime(left) + ' left' + (ends ? ' (ends ' + ends + ')' : '') + '.');
        }
        if (String(a1).toLowerCase() === 'off' || a1 === '0') { deckSetSleep(0); try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:443', e); } return true; }
        const mins = parseFloat(a1);
        if (!mins) return say('Usage: /sleep 30 (minutes) or /sleep off.');
        deckSetSleep(mins);
        try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:447', e); }
        return true;
      }
      case 'preset': {
        if (!a1) return say('Usage: /preset save NAME · /preset NAME · /preset list');
        const kind = String(a1).toLowerCase();
        if (kind === 'list') return say('Presets: ' + (presets.map(p => p.name).join(', ') || 'none saved yet.'));
        if (kind === 'save') {
          const name = parts.slice(1).join(' ').trim();
          if (!name) return say('Usage: /preset save NAME');
          deckSavePresetNamed(name);
          return say('Preset "' + name + '" saved (layout, slots and window position).');
        }
        const name = [a1].concat(parts.slice(1)).join(' ');
        const pr = presets.find(p => p.name.toLowerCase() === name.toLowerCase());
        if (!pr) return say('No preset called "' + name + '" — /preset list shows them.');
        loadPreset(pr);
        return say('Loaded preset "' + pr.name + '".');
      }
      case 'wall': deckOpenSecondWindow('wall'); return true;
      case 'control': deckOpenSecondWindow('control'); return true;
      case 'window': {
        const mode = String(a1 || '').toLowerCase();
        const okModes = ['left', 'right', 'center', 'maximize', 'restore', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
        if (okModes.indexOf(mode) < 0) return say('Usage: /window left|right|center|maximize|restore');
        deckSnapWindow(mode);
        return true;
      }
      case 'shortcuts':
        deckOpenShortcutsPage();
        return say('Shortcuts page opened — click any binding, then press the new combo.');
      default:
        errorLine.textContent = 'Unknown command "/' + cmd + '" — try /help.';
        return true;
    }
  }

  // Any /command typed into the URL bar (or the palette) runs instead of loading.

  deckHook('loadUrl', '18-url-commands-__deckLoadUrl', function(next, args) { const __deckLoadUrl = function() { return next(Array.from(arguments)); }; return (function (raw, targetSlot) {
    const s = String(raw === undefined || raw === null ? '' : raw).trim();
    if (s.charAt(0) === '/' && s.length > 1) {
      try { input.value = s; } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:489', e); }
      deckRunCommand(s);
      // Recognized commands leave the box; unknown ones stay for editing.
      try {
        if (!/^Unknown command "/.test(errorLine.textContent || '')) input.value = '';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:494', e); }
      return;
    }
    const r = __deckLoadUrl(raw, targetSlot, arguments[2]);
    try { deckPushState(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('18-url-commands:498', e); }
    return r;
  }).apply(this, args); }, { order: deckWrapperOrder() });

  // Palette gets the commands too (prepended so /… is one Enter away).
  const __deckBuildPaletteItems = buildPaletteItems;
  buildPaletteItems = function (q) {
    __deckBuildPaletteItems(q);
    const qq = String(q || '').trim().toLowerCase();
    const extra = [
      { label: '/help — list every URL-bar command', run: () => deckRunCommand('/help') },
      { label: '/mute <n> — mute a slot', run: () => deckRunCommand('/mute ' + (activeSlot + 1)) },
      { label: '/solo <n> — solo a slot', run: () => deckRunCommand('/solo ' + (activeSlot + 1)) },
      { label: '/solo off — clear solo', run: () => deckRunCommand('/solo off') },
      { label: '/theater <n> — theater one slot, keep library', run: () => deckRunCommand('/theater ' + (activeSlot + 1)) },
      { label: '/theater off — leave slot theater', run: () => deckRunCommand('/theater off') },
      { label: '/retry — reload the active slot', run: () => deckRunCommand('/retry ' + (activeSlot + 1)) },
      { label: '/undo — reopen the last closed stream', run: () => deckRunCommand('/undo') },
      { label: '/pip-follow auto — PiP tracks the loudest live slot', run: () => deckRunCommand('/pip-follow auto') },
      { label: '/syncseek 120 — seek all VODs to 120s', run: () => deckRunCommand('/syncseek 120') },
      { label: '/cliptrim — trim start/end, then save the clip', run: () => deckRunCommand('/cliptrim') },
      { label: '/syncwatch — native VODs follow the active slot', run: () => deckRunCommand('/syncwatch') },
      { label: '/sleep 30 — pause everything in 30 min', run: () => deckRunCommand('/sleep 30') },
      { label: '/sleep off — cancel the sleep timer', run: () => deckRunCommand('/sleep off') },
      { label: '/swap 1 2 — swap two slots', run: () => deckRunCommand('/swap 1 2') },
      { label: '/theme next — cycle themes', run: () => deckRunCommand('/theme next') },
      { label: '/theme new — make your own theme', run: () => deckRunCommand('/theme new') },
      { label: '/window left — snap the Deck window', run: () => deckRunCommand('/window left') },
      { label: '/wall — open the video wall window', run: () => deckRunCommand('/wall') },
      { label: '/control — open the control deck window', run: () => deckRunCommand('/control') }
    ].filter(it => !qq || it.label.toLowerCase().indexOf(qq) >= 0);
    if (!extra.length) return;
    paletteItems = extra.concat(paletteItems);
    paletteIndex = 0;
    if (deckPaletteCollecting) return;
    paletteList.innerHTML = '';
    paletteItems.slice(0, 14).forEach((it, idx) => {
      const div = document.createElement('div');
      div.className = 'palette-item' + (idx === paletteIndex ? ' active' : '');
      div.textContent = it.label;
      div.addEventListener('click', () => { it.run(); closePalette(); });
      paletteList.appendChild(div);
    });
  };
  // ——— end: URL-bar commands + palette commands ———
