  // ═══ Fully remappable shortcuts ═══
  const DECK_SC = {
    defs: [
      { id: 'mute-slot', label: 'Mute / unmute active slot', def: 'm' },
      { id: 'mute-all', label: 'Mute all / unmute all', def: 'shift+m' },
      { id: 'solo-slot', label: 'Solo active slot', def: 's' },
      { id: 'focus', label: 'Focus active slot (dim others)', def: 'f' },
      { id: 'theater', label: 'Theater mode (video only)', def: 't' },
      { id: 'theater-slot', label: 'Theater for active slot (keep library)', def: 'shift+t' },
      { id: 'vol-down', label: 'Volume down 10%', def: '[' },
      { id: 'vol-up', label: 'Volume up 10%', def: ']' },
      { id: 'play-pause', label: 'Play / pause (synced slots)', def: 'space' },
      { id: 'video-toggle', label: 'Play / pause active slot video', def: 'k' },
      { id: 'video-play', label: 'Play active slot video', def: '' },
      { id: 'video-pause', label: 'Pause active slot video', def: '' },
      { id: 'seek-back', label: 'Back X seconds (2x tap = slower, shift = 60s)', def: 'j' },
      { id: 'seek-fwd', label: 'Forward X seconds (2x tap = faster, shift = 60s)', def: 'l' },
      { id: 'speed-down', label: 'Slower playback (active slot)', def: ',' },
      { id: 'speed-up', label: 'Faster playback (active slot)', def: '.' },
      { id: 'frame-back', label: 'Step back 1 frame (paused VOD)', def: 'shift+,' },
      { id: 'frame-fwd', label: 'Step forward 1 frame (paused VOD)', def: 'shift+.' },
      { id: 'chapter-prev', label: 'Previous chapter (active slot)', def: 'ctrl+arrowleft' },
      { id: 'chapter-next', label: 'Next chapter (active slot)', def: 'ctrl+arrowright' },
      { id: 'zoom-in', label: 'Zoom in active slot', def: '' },
      { id: 'zoom-out', label: 'Zoom out active slot', def: '' },
      { id: 'zoom-reset', label: 'Reset zoom active slot', def: '' },
      { id: 'palette', label: 'Command palette', def: 'ctrl+k' },
      { id: 'close-slot', label: 'Close active slot', def: 'ctrl+w' },
      { id: 'mini', label: 'Mini player', def: 'alt+m' },
      { id: 'pip', label: 'PiP active slot', def: 'alt+p' },
      { id: 'pip-chat', label: 'PiP active slot + chat', def: 'alt+shift+p' },
      { id: 'pip-follow', label: 'PiP follows active slot (toggle)', def: 'alt+f' },
      { id: 'retry-slot', label: 'Retry / reload active slot', def: 'r' },
      { id: 'cycle-theme', label: 'Cycle theme', def: 'alt+t' },
      { id: 'layout-cycle', label: 'Choose layout (slot count)', def: 'alt+l' },
      { id: 'swap-next', label: 'Swap active slot with the next one', def: 'alt+x' },
      { id: 'next-slot', label: 'Next slot', def: 'alt+arrowright' },
      { id: 'prev-slot', label: 'Previous slot', def: 'alt+arrowleft' },
      { id: 'grid-reset', label: 'Reset custom grid splits', def: 'alt+g' },
      { id: 'grid-handles', label: 'Show / hide grid drag handles', def: 'alt+h' },
      { id: 'sleep-30', label: 'Sleep timer (asks minutes)', def: 'alt+s' },
      { id: 'sleep-slot', label: 'Sleep timer for active slot…', def: '' },
      { id: 'wall-window', label: 'Open video wall window', def: 'alt+w' },
      { id: 'control-window', label: 'Open control deck window', def: 'alt+c' },
      { id: 'shortcuts-page', label: 'Shortcuts page', def: 'ctrl+/' },
      { id: 'queue-next', label: 'Play next in queue', def: '' },
      { id: 'queue-prev', label: 'Play previous in queue', def: '' },
      { id: 'cheatsheet', label: 'Keyboard cheat sheet', def: 'shift+/' },
      { id: 'log-viewer', label: 'Log viewer', def: '' },
      { id: 'recap-slot', label: 'VOD recap (chat spikes) for active slot', def: '' },
      { id: 'audio-focus', label: 'Cycle audio focus rule', def: '' },
      { id: 'screenshot', label: 'Screenshot active slot to PNG', def: 'p' },
      { id: 'screenshot-burst', label: 'Screenshot burst (5 PNGs)', def: 'shift+p' },
      { id: 'clip-save', label: 'Save clip (rolling buffer, last N seconds)', def: 'c' },
      { id: 'clip-buffer', label: 'Toggle clip buffer', def: 'shift+c' },
      { id: 'rec-marker', label: 'Drop recording marker (chapter)', def: 'b' },
      { id: 'watch-later-add', label: 'Add active slot to Watch Later', def: 'alt+b' }
    ],
    // Per-slot direct mute/solo (bindable; unbound by default). Generated so
    // the shortcuts page lists all nine without hand-writing each row.
    // Global (OS-level) hotkeys — only active while the toggle is on.
    global: [
      { id: 'g-playpause', label: 'Global: play / pause', acc: 'MediaPlayPause', action: 'play-pause' },
      { id: 'g-next', label: 'Global: next track', acc: 'MediaNextTrack', action: 'next-slot' },
      { id: 'g-prev', label: 'Global: previous track', acc: 'MediaPreviousTrack', action: 'prev-slot' },
      { id: 'g-mute', label: 'Global: mute all', acc: 'Control+Alt+M', action: 'mute-all' },
      { id: 'g-mute-slot', label: 'Global: mute active slot', acc: 'Control+Alt+Shift+M', action: 'mute-slot' }
    ],
    map: {},
    byCombo: {},
    byDefault: {},
    recording: null
  };
  try {
    for (let __sn = 1; __sn <= 9; __sn++) {
      DECK_SC.defs.push({ id: 'mute-' + __sn, label: 'Mute / unmute slot ' + __sn, def: '' });
      DECK_SC.defs.push({ id: 'solo-' + __sn, label: 'Solo slot ' + __sn, def: '' });
    }
  } catch (e) {}
  function deckComboOf(e) {
    const k = e.key;
    if (!k) return null;
    if (k === 'Escape') return 'escape';
    const modOnly = ['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph'];
    if (modOnly.indexOf(k) >= 0) return null;
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('ctrl');
    if (e.altKey) parts.push('alt');
    if (e.shiftKey) parts.push('shift');
    // "?" is Shift+/ on US keyboards but sits elsewhere on other layouts:
    // whatever produces it is one combo, so the cheat sheet key always works.
    if (k === '?') { if (parts.indexOf('shift') < 0) parts.push('shift'); parts.push('/'); return parts.join('+'); }
    parts.push(k === ' ' ? 'space' : String(k).toLowerCase());
    return parts.join('+');
  }
  function deckComboLabel(combo) {
    if (!combo) return '—';
    if (combo === 'shift+/') return '?';
    const pretty = { space: 'Space', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓' };
    return String(combo).split('+').map((p, idx) => {
      if (pretty[p]) return pretty[p];
      if (p.length === 1) return p.toUpperCase();
      return p.charAt(0).toUpperCase() + p.slice(1);
    }).join('+');
  }
  function deckCurrentCombo(id) {
    if (DECK_SC.map[id] !== undefined) return DECK_SC.map[id];
    const d = DECK_SC.defs.find(x => x.id === id);
    if (d) return d.def;
    const g = DECK_SC.global.find(x => x.id === id);
    return g ? g.acc : '';
  }
  function deckRebuildShortcutIndex() {
    DECK_SC.byCombo = {};
    DECK_SC.byDefault = {};
    DECK_SC.defs.forEach(d => {
      const combo = deckCurrentCombo(d.id);
      if (combo) DECK_SC.byCombo[combo] = d;
      if (d.def) DECK_SC.byDefault[d.def] = d;
    });
  }
  function deckAssignCombo(id, combo) {
    if (combo === undefined || combo === null || combo === '') delete DECK_SC.map[id];
    else DECK_SC.map[id] = combo;
    deckPersistShortcuts();
    deckRebuildShortcutIndex();
    deckRenderShortcutList();
    return deckCurrentCombo(id);
  }
  function deckPersistShortcuts() {
    try { deckLS('deck_shortcuts_v1', JSON.stringify(DECK_SC.map)); } catch (e) {}
  }
  function deckLoadShortcuts() {
    try {
      const raw = deckLS('deck_shortcuts_v1');
      DECK_SC.map = raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { DECK_SC.map = {}; }
    deckRebuildShortcutIndex();
  }
  function deckResetAllShortcuts() {
    DECK_SC.map = {};
    DECK_SC.global.forEach(g => delete DECK_SC.map[g.id]);
    deckPersistShortcuts();
    deckRebuildShortcutIndex();
    deckRenderShortcutList();
  }
  function deckStepActive(delta) {
    if (layoutCount <= 1) return;
    const n = ((activeSlot + delta) % layoutCount + layoutCount) % layoutCount;
    setActiveSlot(n);
    if (focusMode) applyFocusMode();
  }
  function deckMarkUserPaused(v) {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) if (slots[i]) slots[i].userPaused = !!v;
    } catch (e) {}
  }
  function deckTogglePlayback() {
    pausedGlobal = !pausedGlobal;
    deckMarkUserPaused(pausedGlobal);
    if (syncPlay) {
      postToAll(pausedGlobal ? 'pauseVideo' : 'playVideo');
    } else {
      const iframe = screens[activeSlot] && screens[activeSlot].querySelector('iframe');
      if (iframe) {
        try {
          iframe.contentWindow.postMessage(JSON.stringify({
            event: 'command', func: pausedGlobal ? 'pauseVideo' : 'playVideo', args: []
          }), '*');
        } catch (e) {}
      }
    }
    return !pausedGlobal;
  }
  function deckRunAction(id) {
    try {
      let m = /^mute-([1-9])$/.exec(id || '');
      if (m) { const i = +m[1] - 1; if (slots[i]) toggleMute(i); return; }
      m = /^solo-([1-9])$/.exec(id || '');
      if (m) { const i = +m[1] - 1; if (slots[i]) toggleSolo(i); return; }
      switch (id) {
        case 'mute-slot': toggleMute(activeSlot); break;
        case 'mute-all': toggleMuteAll(); break;
        case 'solo-slot': toggleSolo(activeSlot); break;
        case 'focus': focusToggle.click(); break;
        case 'theater': toggleTheater(); break;
        case 'theater-slot': deckToggleSlotTheater(activeSlot); break;
        case 'vol-down': bumpVolume(activeSlot, -10); break;
        case 'vol-up': bumpVolume(activeSlot, 10); break;
        case 'play-pause': deckTogglePlayback(); break;
        case 'video-toggle': deckPlayActive('toggle'); break;
        case 'video-play': deckPlayActive('play'); break;
        case 'video-pause': deckPlayActive('pause'); break;
        case 'seek-back': deckSeekActive(-(appSettings.seekBackSeconds ?? appSettings.seekSeconds ?? 10)); break;
        case 'seek-fwd': deckSeekActive(appSettings.seekFwdSeconds ?? appSettings.seekSeconds ?? 10); break;
        case 'speed-down': deckSpeedActive(-0.25); break;
        case 'speed-up': deckSpeedActive(0.25); break;
        case 'frame-back': deckStepFrame(activeSlot, -1); break;
        case 'frame-fwd': deckStepFrame(activeSlot, 1); break;
        case 'chapter-prev': deckChapterStep(activeSlot, -1); break;
        case 'chapter-next': deckChapterStep(activeSlot, 1); break;
        case 'zoom-in': deckZoomStep(activeSlot, 0.1); break;
        case 'zoom-out': deckZoomStep(activeSlot, -0.1); break;
        case 'zoom-reset': deckZoomReset(activeSlot); break;
        case 'palette': openPalette(); break;
        case 'close-slot': closeSlot(activeSlot); break;
        case 'mini': deckToggleMini(); break;
        case 'pip': deckPipActive(false); break;
        case 'pip-chat': deckPipActive(true); break;
        case 'pip-follow': deckTogglePipFollow(); break;
        case 'retry-slot': slotRetry(activeSlot); break;
        case 'cycle-theme': deckCycleTheme(); break;
        case 'layout-cycle': layoutToggle.click(); break;
        case 'swap-next': deckSwapSlots(activeSlot, (activeSlot + 1) % Math.max(layoutCount, 1)); break;
        case 'next-slot': deckStepActive(1); break;
        case 'prev-slot': deckStepActive(-1); break;
        case 'grid-reset': deckGridReset(); break;
        case 'grid-handles': deckToggleGridHandles(); break;
        case 'sleep-30': deckAskSleep(); break;
        case 'sleep-slot': deckAskSlotSleep(activeSlot); break;
        case 'wall-window': deckOpenSecondWindow('wall'); break;
        case 'control-window': deckOpenSecondWindow('control'); break;
        case 'shortcuts-page': deckOpenShortcutsPage(); break;
        case 'queue-next': playQueueIndex(Math.min(ytQueueIndex + 1, Math.max(ytQueue.length - 1, 0))); break;
        case 'queue-prev': playQueueIndex(Math.max(ytQueueIndex - 1, 0)); break;
        case 'cheatsheet': deckOpenCheatsheet(); break;
        case 'log-viewer': deckOpenLogViewer(); break;
        case 'recap-slot': deckOpenRecap(activeSlot); break;
        case 'audio-focus': deckCycleAudioFocus(); break;
        case 'screenshot': deckScreenshot(activeSlot, false); break;
        case 'screenshot-burst': deckScreenshot(activeSlot, true); break;
        case 'clip-save': deckClipSave(); break;
        case 'clip-buffer': deckClipToggle(); break;
        case 'rec-marker': deckDropMarker(); break;
        case 'watch-later-add': deckWLAddActive(); break;
        default: return false;
      }
      return true;
    } catch (e) {
      errorLine.textContent = 'Shortcut failed: ' + String((e && e.message) || e);
      return false;
    }
  }
  // Capture-phase handler: runs before the built-in listener, so a remapped
  // shortcut never fires twice (the old default key is swallowed instead).
  function deckInstallShortcutCapture() {
    window.addEventListener('keydown', (e) => {
      if (DECK_SC.recording) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Escape') { deckEndRebind(true); return; }
        const combo = deckComboOf(e);
        if (!combo) return;
        deckEndRebind(false, combo);
        return;
      }
      const t = e.target;
      const tag = (t && t.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      if (document.querySelector('.modal-backdrop.open')) {
        // While a dialog is up, swallow the combos this page owns: the legacy
        // listener would otherwise still run them behind the modal (pressing
        // "m" inside Settings used to mute a slot).
        const insideModal = deckComboOf(e);
        if (insideModal && insideModal !== 'escape' &&
            (DECK_SC.byCombo[insideModal] || DECK_SC.byDefault[insideModal])) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      const combo = deckComboOf(e);
      if (!combo || combo === 'escape') return;
      const hit = DECK_SC.byCombo[combo];
      if (hit) {
        e.preventDefault();
        e.stopImmediatePropagation();
        deckRunAction(hit.id);
        return;
      }
      const wasDefault = DECK_SC.byDefault[combo];
      if (wasDefault && deckCurrentCombo(wasDefault.id) !== combo) {
        // This key used to do something; the user moved it. Stay quiet.
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
  }
  // Shared by the Settings list and the cheat sheet so both read the same.
  const DECK_SC_GROUPS = [
    ['Audio', ['mute-slot', 'mute-all', 'solo-slot', 'audio-focus', 'vol-down', 'vol-up']],
    ['Playback', ['play-pause', 'video-toggle', 'video-play', 'video-pause', 'seek-back', 'seek-fwd', 'speed-down', 'speed-up', 'frame-back', 'frame-fwd', 'chapter-prev', 'chapter-next']],
    ['Slots & layout', ['focus', 'next-slot', 'prev-slot', 'swap-next', 'close-slot', 'retry-slot', 'layout-cycle', 'grid-reset', 'grid-handles', 'theater', 'theater-slot', 'zoom-in', 'zoom-out', 'zoom-reset']],
    ['Queue & recap', ['queue-next', 'queue-prev', 'recap-slot', 'sleep-30', 'sleep-slot', 'watch-later-add']],
    ['Capture', ['screenshot', 'screenshot-burst', 'clip-save', 'clip-buffer', 'rec-marker']],
    ['Windows & tools', ['palette', 'mini', 'pip', 'pip-chat', 'pip-follow', 'wall-window', 'control-window', 'cycle-theme', 'shortcuts-page', 'cheatsheet', 'log-viewer']]
  ];
  function deckDefaultCombo(id) {
    const d = DECK_SC.defs.find(x => x.id === id);
    if (d) return d.def || '';
    const g = DECK_SC.global.find(x => x.id === id);
    return g ? (g.acc || '') : '';
  }
  function deckRenderShortcutList() {
    const host = deckEl('shortcutList');
    if (!host) return;
    host.innerHTML = '';
    const all = DECK_SC.defs.map(d => ({ id: d.id, label: d.label, kind: 'local' }));
    const seen = {};
    const rows = [];
    DECK_SC_GROUPS.forEach(([name, ids]) => {
      const inGroup = ids.map(id => all.find(r => r.id === id)).filter(Boolean);
      if (!inGroup.length) return;
      rows.push({ head: name });
      inGroup.forEach(r => { seen[r.id] = 1; rows.push(r); });
    });
    const rest = all.filter(r => !seen[r.id]);
    if (rest.length) { rows.push({ head: 'Other' }); rest.forEach(r => rows.push(r)); }
    rows.push({ head: 'Global (work outside Deck)' });
    DECK_SC.global.forEach(g => rows.push({ id: g.id, label: g.label.replace(/^Global:\s*/, ''), kind: 'global' }));
    rows.forEach(r => {
      if (r.head) {
        const h = document.createElement('div');
        h.className = 'sc-group';
        h.textContent = r.head;
        host.appendChild(h);
        return;
      }
      const row = document.createElement('div');
      row.className = 'shortcut-row';
      row.dataset.id = r.id;
      const label = document.createElement('span');
      label.className = 'sc-label';
      let labText = r.label;
      if (r.id === 'seek-back' || r.id === 'seek-fwd') {
        try {
          const v = r.id === 'seek-back'
            ? (appSettings.seekBackSeconds ?? appSettings.seekSeconds ?? 10)
            : (appSettings.seekFwdSeconds ?? appSettings.seekSeconds ?? 10);
          labText = labText.replace('X', String(v));
        } catch (e) {}
      }
      label.textContent = labText;
      const keys = document.createElement('button');
      keys.type = 'button';
      keys.className = 'sc-keys';
      const cur = deckCurrentCombo(r.id);
      keys.textContent = cur ? deckComboLabel(cur) : 'Set key';
      if (!cur) keys.classList.add('unset');
      keys.title = cur ? 'Click, then press the new key combo' : 'No key yet — click, then press a key combo';
      keys.addEventListener('click', () => deckBeginRebind(r.id));
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'sc-clear';
      clear.textContent = '↺';
      const atDefault = cur === deckDefaultCombo(r.id);
      clear.disabled = atDefault;
      if (atDefault) clear.classList.add('at-default');
      clear.title = atDefault ? 'Already the default' : 'Reset to ' + (deckDefaultCombo(r.id) ? deckComboLabel(deckDefaultCombo(r.id)) : 'no key') + ' (the default)';
      clear.setAttribute('aria-label', clear.title);
      clear.addEventListener('click', () => {
        delete DECK_SC.map[r.id];
        deckPersistShortcuts();
        deckRebuildShortcutIndex();
        deckRenderShortcutList();
        deckApplyGlobalHotkeys(DECK25.globalHotkeys);
      });
      row.appendChild(label);
      row.appendChild(keys);
      row.appendChild(clear);
      host.appendChild(row);
    });
  }
  function deckBeginRebind(id) {
    DECK_SC.recording = id;
    deckRenderShortcutList();
    const host = deckEl('shortcutList');
    if (host) {
      const row = Array.from(host.querySelectorAll('.shortcut-row')).find(r => r.dataset.id === id);
      if (row) {
        const keys = row.querySelector('.sc-keys');
        if (keys) {
          keys.classList.add('rec');
          keys.textContent = 'press keys…';
        }
      }
    }
    const hint = deckEl('shortcutHint');
    if (hint) {
      const d = DECK_SC.defs.concat(DECK_SC.global).find(x => x.id === id);
      hint.textContent = 'Press the new combo for “' + ((d && d.label) || id) + '” — Esc cancels.';
    }
  }
  function deckEndRebind(cancel, combo) {
    const id = DECK_SC.recording;
    DECK_SC.recording = null;
    if (!cancel && id && combo) {
      // A combo already used elsewhere would double-fire — steal it instead.
      const owner = DECK_SC.defs.find(d => d.id !== id && deckCurrentCombo(d.id) === combo);
      if (owner) { delete DECK_SC.map[owner.id]; }
      deckAssignCombo(id, combo);
      errorLine.textContent = 'Shortcut "' + id + '" is now ' + deckComboLabel(combo) + '.';
      if (String(id).indexOf('g-') === 0) deckApplyGlobalHotkeys(DECK25.globalHotkeys);
    } else {
      deckRenderShortcutList();
    }
    const hint = deckEl('shortcutHint');
    if (hint) hint.textContent = 'Click a binding, then press the new key combo. Esc cancels.';
  }
  function deckOpenShortcutsPage() {
    settingsBtn.click();
    setTimeout(() => {
      const host = deckEl('shortcutList');
      if (host && host.scrollIntoView) host.scrollIntoView({ block: 'center' });
    }, 150);
  }
  // ——— Keyboard cheat sheet (read-only view of every binding) ———
  function deckOpenCheatsheet() {
    try {
      document.querySelectorAll('#cheatModal').forEach(m => m.remove());
      const groups = DECK_SC_GROUPS;
      const byId = {};
      DECK_SC.defs.forEach(d => { byId[d.id] = d; });
      let html = '';
      groups.forEach(([name, ids]) => {
        const rows = ids.map(id => {
          const d = byId[id];
          if (!d) return '';
          let lab = d.label;
          if (id === 'seek-back' || id === 'seek-fwd') {
            try { lab = lab.replace('X', String(id === 'seek-back' ? (appSettings.seekBackSeconds ?? appSettings.seekSeconds ?? 10) : (appSettings.seekFwdSeconds ?? appSettings.seekSeconds ?? 10))); } catch (e) {}
          }
          const combo = deckCurrentCombo(id);
          return '<div class="shortcut-row"><span class="sc-label">' + escHtml(lab) + '</span>' +
            '<span class="sc-keys' + (combo ? '' : ' unset') + '">' + escHtml(combo ? deckComboLabel(combo) : 'Not set') + '</span></div>';
        }).join('');
        if (rows) html += '<div class="settings-section">' + escHtml(name) + '</div>' + rows;
      });
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'cheatModal';
      bd.innerHTML = '<div class="modal"><h2>Keyboard shortcuts</h2>' +
        '<p class="hint">Rebind any of these in Settings → Keyboard shortcuts.</p>' + html +
        '<div class="actions"><button type="button" id="cheatClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#cheatClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      const onKey = (e) => {
        if (e && e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey, true); }
      };
      document.addEventListener('keydown', onKey, true);
    } catch (e) {}
  }
  // ——— Changelog viewer (GitHub releases for the configured feed repo) ———
  function deckOpenChangelog() {
    try {
      document.querySelectorAll('#changelogModal').forEach(m => m.remove());
      const repo = String((appSettings && appSettings.updateRepo) || '').trim().replace(/^\//, '');
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'changelogModal';
      bd.innerHTML = '<div class="modal"><h2>Changelog</h2><div id="changelogBody"><p class="hint">Loading…</p></div>' +
        '<div class="actions"><button type="button" class="primary" id="changelogClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#changelogClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      const body = bd.querySelector('#changelogBody');
      (async () => {
        try {
          if (!repo || !/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.test(repo)) {
            body.innerHTML = '<p class="hint">Set the update feed repo (owner/repo) in Settings → Updates &amp; diagnostics to load release notes.</p>';
            return;
          }
          if (!window.deck || !window.deck.fetchText) { body.innerHTML = '<p class="hint">Bridge unavailable.</p>'; return; }
          const r = await window.deck.fetchText('https://api.github.com/repos/' + repo + '/releases?per_page=10');
          let list = null; try { list = r && r.text ? JSON.parse(r.text) : null; } catch (e) { list = null; }
          if (!Array.isArray(list) || !list.length) { body.innerHTML = '<p class="hint">No releases found.</p>'; return; }
          body.innerHTML = list.map(rel => {
            const name = escHtml(rel.name || rel.tag_name || 'Release');
            const date = escHtml(String(rel.published_at || '').slice(0, 10));
            const notes = escHtml(String(rel.body || 'No notes.').slice(0, 800));
            return '<div class="settings-section" style="margin-top:10px">' + name + ' <span style="color:var(--text-faint)">· ' + date + '</span></div>' +
              '<div style="white-space:pre-wrap;font-size:13px;color:var(--text-dim)">' + notes + '</div>';
          }).join('');
        } catch (e) {
          try { body.innerHTML = '<p class="hint">Could not load releases.</p>'; } catch (err) {}
        }
      })();
    } catch (e) {}
  }
  // ——— Log viewer (main + renderer ring buffer) ———
  let deckLogCache = [];
  function deckRenderLogs() {
    try {
      const box = document.getElementById('logList');
      if (!box) return;
      const lvl = (document.getElementById('logLevel') || {}).value || 'all';
      const q = ((document.getElementById('logSearch') || {}).value || '').toLowerCase();
      const rows = deckLogCache.filter(l => {
        if (lvl !== 'all' && (l.lvl || '') !== lvl) return false;
        if (q && ((l.src || '') + ' ' + (l.msg || '')).toLowerCase().indexOf(q) < 0) return false;
        return true;
      }).slice(-200);
      box.innerHTML = rows.length ? rows.map(l => {
        const t = new Date(l.ts || Date.now()).toLocaleTimeString();
        const cls = (l.lvl === 'error') ? 'log-err' : (l.lvl === 'warn' ? 'log-warn' : '');
        return '<div class="log-row ' + cls + '"><span style="color:var(--text-faint)">' + escHtml(t) + '</span> ' +
          '<span>[' + escHtml(l.lvl || '?') + ']</span> <span>' + escHtml(l.src || '') + '</span>: ' + escHtml(l.msg || '') + '</div>';
      }).join('') : '<p class="hint">No log entries.</p>';
      box.scrollTop = box.scrollHeight;
    } catch (e) {}
  }
  async function deckOpenLogViewer() {
    try {
      document.querySelectorAll('#logModal').forEach(m => m.remove());
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'logModal';
      bd.innerHTML = '<div class="modal" style="width:min(680px,100%)"><h2>Logs</h2>' +
        '<div class="row"><select id="logLevel" style="max-width:130px"><option value="all">All levels</option><option value="error">Errors</option><option value="warn">Warnings</option><option value="info">Info</option></select>' +
        '<input type="search" id="logSearch" placeholder="Filter…" autocomplete="off" style="flex:1"></div>' +
        '<div id="logList" class="log-list"></div>' +
        '<div class="actions"><button type="button" id="logCopy">Copy</button><button type="button" id="logClear">Clear</button><button type="button" class="primary" id="logClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#logClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      const refresh = async () => {
        try {
          if (window.deck && window.deck.getLogs) {
            const r = await window.deck.getLogs();
            if (r && r.ok) deckLogCache = r.logs || [];
          }
        } catch (e) {}
        deckRenderLogs();
      };
      bd.querySelector('#logLevel').addEventListener('change', deckRenderLogs);
      bd.querySelector('#logSearch').addEventListener('input', deckRenderLogs);
      bd.querySelector('#logCopy').addEventListener('click', async () => {
        try {
          const txt = deckLogCache.map(l => new Date(l.ts || 0).toISOString() + ' [' + (l.lvl || '?') + '] ' + (l.src || '') + ': ' + (l.msg || '')).join('\n');
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(txt);
          else { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
          errorLine.textContent = 'Logs copied (' + deckLogCache.length + ' entries).';
        } catch (e) {}
      });
      bd.querySelector('#logClear').addEventListener('click', async () => {
        try { if (window.deck && window.deck.clearLogs) await window.deck.clearLogs(); } catch (e) {}
        deckLogCache = [];
        deckRenderLogs();
      });
      await refresh();
    } catch (e) {}
  }
  // Forward renderer errors into the main log buffer (best effort).
  try {
    window.addEventListener('error', (e) => {
      try {
        if (window.deck && window.deck.sendLog) window.deck.sendLog({ lvl: 'error', msg: String((e && e.message) || 'window error').slice(0, 300) });
      } catch (err) {}
    });
    window.addEventListener('unhandledrejection', (e) => {
      try {
        const r = e && e.reason;
        if (window.deck && window.deck.sendLog) window.deck.sendLog({ lvl: 'error', msg: 'unhandled rejection: ' + String((r && (r.message || r)) || '?').slice(0, 300) });
      } catch (err) {}
    });
  } catch (e) {}
  // ——— Global (OS-level) hotkeys ———
  function deckGlobalAccelFor(id) {
    if (DECK_SC.map[id] !== undefined && DECK_SC.map[id]) return deckComboToAccelerator(DECK_SC.map[id]);
    const g = DECK_SC.global.find(x => x.id === id);
    return g ? g.acc : '';
  }
  function deckComboToAccelerator(combo) {
    if (!combo) return '';
    const named = {
      space: 'Space', arrowleft: 'Left', arrowright: 'Right', arrowup: 'Up', arrowdown: 'Down',
      enter: 'Return', escape: 'Escape', tab: 'Tab', backspace: 'Backspace', delete: 'Delete',
      comma: 'Comma', period: 'Period', slash: '/', minus: '-', equal: '=',
      mediaplaypause: 'MediaPlayPause', medianexttrack: 'MediaNextTrack',
      mediaprevioustrack: 'MediaPreviousTrack', mediastop: 'MediaStop'
    };
    return String(combo).split('+').map(p => {
      if (p === 'ctrl') return 'Control';
      if (p === 'alt') return 'Alt';
      if (p === 'shift') return 'Shift';
      if (p === 'meta') return 'Super';
      if (named[p]) return named[p];
      if (p.length === 1) return p.toUpperCase();
      return p.charAt(0).toUpperCase() + p.slice(1);
    }).join('+');
  }
  async function deckApplyGlobalHotkeys(enabled) {
    if (!window.deck || !window.deck.setGlobalHotkeys) return [];
    if (!enabled) {
      try { await window.deck.setGlobalHotkeys([]); } catch (e) {}
      return [];
    }
    const list = DECK_SC.global
      .map(g => ({ id: g.id, accelerator: deckGlobalAccelFor(g.id) }))
      .filter(x => !!x.accelerator);
    let res = null;
    try { res = await window.deck.setGlobalHotkeys(list); } catch (e) { res = null; }
    DECK25.lastGlobalReport = (res && res.results) || [];
    return DECK25.lastGlobalReport;
  }
  function deckFillShortcutSettings() {
    if (deckEl('setGlobalHotkeys')) deckEl('setGlobalHotkeys').checked = !!DECK25.globalHotkeys;
    deckRenderShortcutList();
  }
  async function deckSaveShortcutSettings() {
    DECK25.globalHotkeys = !!(deckEl('setGlobalHotkeys') && deckEl('setGlobalHotkeys').checked);
    deckLS('deck_global_hotkeys', DECK25.globalHotkeys ? '1' : '0');
    const results = await deckApplyGlobalHotkeys(DECK25.globalHotkeys);
    if (DECK25.globalHotkeys) {
      const failed = (results || []).filter(r => !r.ok);
      errorLine.textContent = failed.length
        ? 'Global hotkeys on — ' + failed.length + ' could not register (another app owns that key).'
        : 'Global hotkeys on — play/pause, next and mute work even when Deck is behind a game.';
    }
  }
  function deckWireShortcuts() {
    deckLoadShortcuts();
    deckInstallShortcutCapture();
    if (deckEl('shortcutsReset')) {
      deckEl('shortcutsReset').addEventListener('click', async () => {
        try {
          if (!Object.keys(DECK_SC.map || {}).length) { errorLine.textContent = 'Every shortcut is already at its default.'; return; }
          if (typeof deckConfirm === 'function' && !(await deckConfirm('Reset all shortcuts?', 'Every key you changed goes back to its default.', 'Reset all'))) return;
        } catch (e) {}
        deckResetAllShortcuts();
        deckApplyGlobalHotkeys(DECK25.globalHotkeys);
        errorLine.textContent = 'All shortcuts restored to defaults.';
      });
    }
    if (deckEl('setGlobalHotkeys')) {
      deckEl('setGlobalHotkeys').addEventListener('change', () => {
        DECK25.globalHotkeys = !!deckEl('setGlobalHotkeys').checked;
        deckLS('deck_global_hotkeys', DECK25.globalHotkeys ? '1' : '0');
        deckApplyGlobalHotkeys(DECK25.globalHotkeys);
      });
    }
    if (window.deck && window.deck.onGlobalHotkey) {
      window.deck.onGlobalHotkey((h) => {
        const g = DECK_SC.global.find(x => x.id === (h && h.id));
        if (g) deckRunAction(g.action);
      });
    }
    deckRenderShortcutList();
  }
  // Test hooks (drive the shortcuts page from the e2e suite without real keys).
  try {
    window.__deckShortcuts = {
      list: () => DECK_SC.defs.concat(DECK_SC.global).map(d => ({ id: d.id, combo: deckCurrentCombo(d.id) })),
      rebind: (id, combo) => deckAssignCombo(id, combo),
      reset: () => deckResetAllShortcuts(),
      run: (id) => deckRunAction(id),
      globals: () => DECK_SC.global.map(g => ({ id: g.id, accelerator: deckGlobalAccelFor(g.id) })),
      recording: () => DECK_SC.recording
    };
  } catch (e) {}
  // ——— end: remappable shortcuts + global hotkeys ———
