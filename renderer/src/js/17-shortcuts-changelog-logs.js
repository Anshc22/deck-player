  // ═══ Fully remappable shortcuts ═══
  const DECK_SC = {
    defs: [
      { id: 'mute-slot', label: 'Mute / unmute active slot', def: 'm' },
      { id: 'mute-all', label: 'Mute all / unmute all', def: 'shift+m' },
      { id: 'solo-slot', label: 'Solo active slot', def: 's' },
      { id: 'fullscreen', label: 'Fullscreen active slot', def: 'f' },
      { id: 'focus', label: 'Focus active slot (dim others)', def: 'alt+d' },
      { id: 'theater', label: 'Theater mode (video only)', def: 't' },
      { id: 'theater-slot', label: 'Theater for active slot (keep library)', def: 'shift+t' },
      { id: 'captions-toggle', label: 'Subtitles / captions (active slot)', def: 'c' },
      { id: 'vol-down', label: 'Volume down 10%', def: '[' },
      { id: 'vol-up', label: 'Volume up 10%', def: ']' },
      { id: 'play-pause', label: 'Play / pause (synced slots)', def: 'space' },
      { id: 'video-toggle', label: 'Play / pause active slot video', def: 'k' },
      { id: 'video-play', label: 'Play active slot video', def: '' },
      { id: 'video-pause', label: 'Pause active slot video', def: '' },
      { id: 'seek-back', label: 'Back X seconds (2x tap = slower, shift = 60s)', def: 'j' },
      { id: 'seek-fwd', label: 'Forward X seconds (2x tap = faster, shift = 60s)', def: 'l' },
      { id: 'frame-back', label: 'Step back 1 frame (paused VOD)', def: ',' },
      { id: 'frame-fwd', label: 'Step forward 1 frame (paused VOD)', def: '.' },
      { id: 'speed-down', label: 'Slower playback (active slot)', def: 'shift+,' },
      { id: 'speed-up', label: 'Faster playback (active slot)', def: 'shift+.' },
      { id: 'chapter-prev', label: 'Previous chapter (active slot)', def: 'ctrl+arrowleft' },
      { id: 'chapter-next', label: 'Next chapter (active slot)', def: 'ctrl+arrowright' },
      { id: 'zoom-in', label: 'Zoom in active slot', def: '' },
      { id: 'zoom-out', label: 'Zoom out active slot', def: '' },
      { id: 'zoom-reset', label: 'Reset zoom active slot', def: '' },
      { id: 'palette', label: 'Command palette', def: 'ctrl+k', allowInInput: true },
      { id: 'settings-open', label: 'Settings', def: 'ctrl+,' },
      { id: 'close-slot', label: 'Close active slot', def: 'ctrl+w' },
      { id: 'mini', label: 'Mini player', def: 'i' },
      { id: 'pip', label: 'PiP active slot', def: 'alt+p' },
      { id: 'pip-chat', label: 'PiP active slot + chat', def: 'alt+shift+p' },
      { id: 'pip-follow', label: 'PiP follows active slot (toggle)', def: 'alt+f' },
      { id: 'retry-slot', label: 'Retry / reload active slot', def: 'r' },
      { id: 'cycle-theme', label: 'Cycle theme', def: 'alt+t' },
      { id: 'layout-cycle', label: 'Choose layout (slot count)', def: 'alt+l' },
      { id: 'swap-next', label: 'Swap active slot with the next one', def: 'alt+x' },
      { id: 'next-slot', label: 'Next slot', def: 'alt+arrowright' },
      { id: 'prev-slot', label: 'Previous slot', def: 'alt+arrowleft' },
      { id: 'hist-prev', label: 'Previous video in active slot', def: 'alt+shift+arrowleft' },
      { id: 'hist-next', label: 'Next video in active slot', def: 'alt+shift+arrowright' },
      { id: 'grid-reset', label: 'Reset custom grid splits', def: 'alt+g' },
      { id: 'grid-handles', label: 'Show / hide grid drag handles', def: 'alt+h' },
      { id: 'sleep-30', label: 'Sleep timer (asks minutes)', def: 'alt+s' },
      { id: 'sleep-slot', label: 'Sleep timer for active slot…', def: '' },
      { id: 'wall-window', label: 'Open video wall window', def: 'alt+w' },
      { id: 'control-window', label: 'Open control deck window', def: 'alt+c' },
      { id: 'shortcuts-page', label: 'Shortcuts page', def: 'ctrl+/' },
      { id: 'queue-next', label: 'Play next in queue', def: 'shift+n' },
      { id: 'queue-prev', label: 'Play previous in queue', def: 'shift+p' },
      { id: 'cheatsheet', label: 'Keyboard cheat sheet', def: 'shift+/' },
      { id: 'log-viewer', label: 'Log viewer', def: '' },
      { id: 'recap-slot', label: 'VOD recap (chat spikes) for active slot', def: '' },
      { id: 'audio-focus', label: 'Cycle audio focus rule', def: '' },
      { id: 'screenshot', label: 'Screenshot active slot to PNG', def: 'p' },
      { id: 'screenshot-burst', label: 'Screenshot burst (5 PNGs)', def: 'alt+shift+s' },
      { id: 'gif-capture', label: 'Capture GIF from active slot (3 s)', def: 'alt+shift+g' },
      { id: 'gif-capture-6', label: 'Capture GIF from active slot (6 s)', def: '' },
      { id: 'clip-save', label: 'Save clip (rolling buffer, last N seconds)', def: 'alt+shift+c' },
      { id: 'clip-buffer', label: 'Toggle clip buffer', def: 'alt+shift+b' },
      { id: 'rec-marker', label: 'Add video marker / drop recording marker', def: 'b' },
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
    for (let __sn = 1; __sn <= 16; __sn++) {
      DECK_SC.defs.push({ id: 'focus-slot-' + __sn, label: 'Focus / activate slot ' + __sn, def: __sn <= 9 ? ('alt+' + __sn) : '' });
    }
    for (let __rn = 1; __rn <= 6; __rn++) {
      DECK_SC.defs.push({ id: 'recent-active-' + __rn, label: 'Load Recent #' + __rn + ' into active slot', def: String(__rn) });
      DECK_SC.defs.push({ id: 'recent-next-' + __rn, label: 'Load Recent #' + __rn + ' into next slot', def: 'shift+' + __rn });
    }
    for (let __sn = 1; __sn <= 9; __sn++) {
      DECK_SC.defs.push({ id: 'mute-' + __sn, label: 'Mute / unmute slot ' + __sn, def: '' });
      DECK_SC.defs.push({ id: 'solo-' + __sn, label: 'Solo slot ' + __sn, def: '' });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:81', e); }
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
    // Normalize shifted punctuation so US/non-US layouts match canonical combos.
    if (k === '?') { if (parts.indexOf('shift') < 0) parts.push('shift'); parts.push('/'); return parts.join('+'); }
    if (k === '<') { if (parts.indexOf('shift') < 0) parts.push('shift'); parts.push(','); return parts.join('+'); }
    if (k === '>') { if (parts.indexOf('shift') < 0) parts.push('shift'); parts.push('.'); return parts.join('+'); }
    if (k === '+') { if (parts.indexOf('shift') < 0) parts.push('shift'); parts.push('='); return parts.join('+'); }
    const dm = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '');
    if (dm && (parts.indexOf('shift') >= 0 || /^Numpad/.test(e.code || ''))) { parts.push(dm[1]); return parts.join('+'); }
    // AltGr (Ctrl+Alt on international layouts) can map letters to non-ASCII
    // or Dead keys; fall back to e.code Key<X> so combos like Ctrl+Alt+G match.
    if ((e.ctrlKey || e.metaKey) && e.altKey && (k === 'Dead' || k === 'Unidentified' || k === 'Process' || !/^[\x20-\x7e]$/.test(k))) {
      const km = /^Key([A-Z])$/.exec(e.code || '');
      if (km) { parts.push(km[1].toLowerCase()); return parts.join('+'); }
    }
    parts.push(k === ' ' ? 'space' : String(k).toLowerCase());
    return parts.join('+');
  }
  function deckComboLabel(combo) {
    if (!combo) return '—';
    if (combo === 'shift+/') return '?';
    if (combo === 'shift+,') return 'Shift+, (<)';
    if (combo === 'shift+.') return 'Shift+. (>)';
    const pretty = { space: 'Space', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓' };
    return String(combo).split('+').map((p, idx) => {
      if (pretty[p]) return pretty[p];
      if (p.length === 1) return p.toUpperCase();
      return p.charAt(0).toUpperCase() + p.slice(1);
    }).join('+');
  }
  function deckCurrentCombo(id) {
    let c;
    if (DECK_SC.map[id] !== undefined) c = DECK_SC.map[id];
    else {
      const d = DECK_SC.defs.find(x => x.id === id);
      if (d) c = d.def;
      else { const g = DECK_SC.global.find(x => x.id === id); c = g ? g.acc : ''; }
    }
    return c === 'shift++' ? 'shift+=' : c;
  }
  function deckShortcutKey(id) {
    try {
      const c = deckCurrentCombo(id);
      return c ? deckComboLabel(c) : '';
    } catch (_) { return ''; }
  }
  function deckShortcutTitle(base, id) {
    const k = deckShortcutKey(id);
    return k ? (base + ' (' + k + ')') : base;
  }
  function deckSyncShortcutHints() {
    try {
      document.querySelectorAll('[data-sc-id]').forEach(el => {
        const id = el.getAttribute('data-sc-id');
        const base = el.getAttribute('data-sc-base');
        const mode = el.getAttribute('data-sc-mode');
        if (mode === 'text' && base) {
          el.textContent = deckShortcutTitle(base, id);
        } else if (base) {
          const title = deckShortcutTitle(base, id);
          if (el.title !== title) el.title = title;
          if (el.hasAttribute('data-sc-aria')) el.setAttribute('aria-label', title);
        }
      });
      document.querySelectorAll('[data-sc-kbd]').forEach(el => {
        const k = deckShortcutKey(el.getAttribute('data-sc-kbd'));
        el.textContent = k ? k.replace(/\+/g, ' ') : '';
        el.hidden = !k;
        const wrap = el.closest('[data-sc-wrap]');
        if (wrap) wrap.hidden = !k;
      });
      if (typeof deckBootDone === 'undefined' || deckBootDone) {
        if (typeof updateSlotChrome === 'function') updateSlotChrome();
        if (typeof deckUpdateFooterHint === 'function') deckUpdateFooterHint();
        if (window.__deck25 && typeof window.__deck25.tooltipsRefresh === 'function') window.__deck25.tooltipsRefresh();
      } else {
        if (typeof deckUpdateFooterHint === 'function') deckUpdateFooterHint();
      }
    } catch (_e) { deckDebugCatch('17-shortcuts-changelog-logs', _e); }
  }
  function deckRebuildShortcutIndex() {
    DECK_SC.byCombo = {};
    DECK_SC.byDefault = {};
    DECK_SC.defs.forEach(d => {
      const combo = deckCurrentCombo(d.id);
      if (combo) DECK_SC.byCombo[combo] = d;
      if (d.def) DECK_SC.byDefault[d.def] = d;
    });
    deckSyncShortcutHints();
    try { window.dispatchEvent(new CustomEvent('deck-shortcuts-changed')); } catch (_e) { deckDebugCatch('17-shortcuts-changelog-logs', _e); }
  }
  function deckAssignCombo(id, combo) {
    if (combo === undefined || combo === null || combo === '') delete DECK_SC.map[id];
    else DECK_SC.map[id] = combo;
    deckPersistShortcuts();
    deckRebuildShortcutIndex();
    deckRenderShortcutList();
    return deckCurrentCombo(id);
  }
  function deckUnbindCombo(id) {
    DECK_SC.map[id] = '';
    deckPersistShortcuts();
    deckRebuildShortcutIndex();
    deckRenderShortcutList();
    return '';
  }
  function deckPersistShortcuts() {
    try { deckLS('deck_shortcuts_v1', JSON.stringify(DECK_SC.map)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:133', e); }
    try { window.dispatchEvent(new CustomEvent('deck-collections-changed', { detail: { scopes: ['shortcuts'] } })); } catch (_) {}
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:158', e); }
  }
  function deckTogglePlayback() {
    pausedGlobal = !pausedGlobal;
    const wantPlay = !pausedGlobal;
    deckMarkUserPaused(pausedGlobal);
    const flashSlotOsd = (i) => {
      try {
        const sc = screens[i];
        const m = sc && sc.querySelector('video, audio');
        if (m && typeof plOsd === 'function') { plOsd(m, wantPlay ? '▶ Playing' : '⏸ Paused'); return; }
        const fr = frames[i];
        if (!fr) return;
        let osd = fr.querySelector('.dk-play-osd');
        if (!osd) {
          osd = document.createElement('div');
          osd.className = 'dk-play-osd';
          osd.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:8px 16px;border-radius:999px;background:rgba(12,14,18,.78);color:#fff;font:600 14px/1.2 var(--font-ui);pointer-events:none;z-index:20;opacity:0;transition:opacity .16s ease;';
          fr.appendChild(osd);
        }
        osd.textContent = wantPlay ? '▶ Playing' : '⏸ Paused';
        osd.style.opacity = '1';
        clearTimeout(osd._t);
        osd._t = setTimeout(() => { osd.style.opacity = '0'; }, 750);
      } catch (_) {}
    };
    const toggleOne = (i) => {
      if (typeof dkSlotPlay === 'function') {
        try { if (dkSlotPlay(i, wantPlay)) { flashSlotOsd(i); return; } } catch (_) {}
      }
      const sc = screens[i];
      if (!sc) return;
      const media = sc.querySelector('video, audio');
      if (media) {
        try {
          if (wantPlay) { const pr = media.play(); if (pr && pr.catch) pr.catch(() => {}); }
          else media.pause();
          flashSlotOsd(i);
        } catch (_) {}
        return;
      }
      const iframe = sc.querySelector('iframe');
      if (iframe && iframe.contentWindow) {
        try {
          iframe.contentWindow.postMessage(JSON.stringify({
            event: 'command', func: wantPlay ? 'playVideo' : 'pauseVideo', args: []
          }), '*');
          flashSlotOsd(i);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:172', e); }
      }
    };
    if (syncPlay) {
      for (let i = 0; i < layoutCount; i++) if (slots[i]) toggleOne(i);
    } else {
      toggleOne(activeSlot);
    }
    return wantPlay;
  }
  function deckRunAction(id) {
    try {
      let m = /^focus-slot-([1-9]|1[0-6])$/.exec(id || '');
      if (m) { const i = +m[1] - 1; if (i >= layoutCount) return false; setActiveSlot(i); if (focusMode) applyFocusMode(); return true; }
      m = /^recent-(active|next)-([1-6])$/.exec(id || '');
      if (m) {
        const idx = +m[2] - 1;
        if (typeof recent === 'undefined' || !recent[idx]) return false;
        if (typeof input !== 'undefined' && input) input.value = recent[idx].url;
        let targetSlot = activeSlot;
        if (m[1] === 'next') {
          if (layoutCount === 1 && slots[0] && typeof setLayoutCount === 'function') {
            setLayoutCount(2);
            targetSlot = 1;
          } else {
            targetSlot = (activeSlot + 1) % Math.max(1, layoutCount);
          }
        }
        loadUrl(recent[idx].url, targetSlot);
        return true;
      }
      m = /^mute-([1-9])$/.exec(id || '');
      if (m) { const i = +m[1] - 1; if (slots[i]) toggleMute(i); return true; }
      m = /^solo-([1-9])$/.exec(id || '');
      if (m) { const i = +m[1] - 1; if (slots[i]) toggleSolo(i); return true; }
      switch (id) {
        case 'mute-slot': toggleMute(activeSlot); break;
        case 'mute-all': toggleMuteAll(); break;
        case 'solo-slot': toggleSolo(activeSlot); break;
        case 'fullscreen': {
          const nowFs = Date.now();
          if (nowFs - (window.__deckFsAt || 0) < 250) break;
          window.__deckFsAt = nowFs;
          if (document.fullscreenElement) {
            window.__deckFsExitedAt = nowFs;
            if (typeof deckExitFullscreen === 'function') deckExitFullscreen();
            else document.exitFullscreen().catch(() => {});
          } else {
            const fsBtn = document.getElementById('fullscreenSlotBtn');
            if (fsBtn) fsBtn.click();
          }
          break;
        }
        case 'focus': focusToggle.click(); break;
        case 'theater': toggleTheater(); break;
        case 'theater-slot': deckToggleSlotTheater(activeSlot); break;
        case 'captions-toggle': {
          if (typeof plActive === 'function' && plActive() && typeof plCycleSub === 'function') {
            plCycleSub(activeSlot);
          } else {
            const fr = typeof screens !== 'undefined' && screens[activeSlot];
            const cc = fr && fr.querySelector('.nv-cc, .sub-btn, button[data-action="captions"]');
            if (cc) cc.click();
            else if (typeof plCycleSub === 'function') plCycleSub(activeSlot);
          }
          break;
        }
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
        case 'settings-open': { const b = document.getElementById('settingsBtn'); if (b) b.click(); break; }
        case 'close-slot': closeSlot(activeSlot); break;
        case 'mini': deckToggleMini(); break;
        case 'pip': deckPipSlot(activeSlot, false); break;
        case 'pip-chat': deckPipSlot(activeSlot, true); break;
        case 'pip-follow': deckTogglePipFollow(); break;
        case 'retry-slot': slotRetry(activeSlot); break;
        case 'cycle-theme': deckCycleTheme(); break;
        case 'layout-cycle': layoutToggle.click(); break;
        case 'swap-next': deckSwapSlots(activeSlot, (activeSlot + 1) % Math.max(layoutCount, 1)); break;
        case 'next-slot': deckStepActive(1); break;
        case 'prev-slot': deckStepActive(-1); break;
        case 'hist-prev': deckSlotHistoryStep(activeSlot, -1); break;
        case 'hist-next': deckSlotHistoryStep(activeSlot, 1); break;
        case 'grid-reset': deckGridReset(); break;
        case 'grid-handles': deckToggleGridHandles(); break;
        case 'sleep-30': deckAskSleep(); break;
        case 'sleep-slot': deckAskSlotSleep(activeSlot); break;
        case 'wall-window': deckOpenSecondWindow('wall'); break;
        case 'control-window': deckOpenSecondWindow('control'); break;
        case 'shortcuts-page': deckOpenShortcutsPage(); break;
        case 'queue-next': {
          const pq = window.DeckPlayQueue;
          if (pq && pq.state && pq.state().items.length && typeof pq.playNext === 'function') pq.playNext(activeSlot);
          else playQueueIndex(Math.min(ytQueueIndex + 1, Math.max(ytQueue.length - 1, 0)));
          break;
        }
        case 'queue-prev': {
          const pq = window.DeckPlayQueue;
          if (pq && pq.state && pq.state().items.length && typeof pq.playPrev === 'function') pq.playPrev(activeSlot);
          else playQueueIndex(Math.max(ytQueueIndex - 1, 0));
          break;
        }
        case 'cheatsheet': deckOpenCheatsheet(); break;
        case 'log-viewer': deckOpenLogViewer(); break;
        case 'recap-slot': deckOpenRecap(activeSlot); break;
        case 'audio-focus': deckCycleAudioFocus(); break;
        case 'screenshot': deckScreenshot(activeSlot, false); break;
        case 'screenshot-burst': deckScreenshot(activeSlot, true); break;
        case 'gif-capture': deckGif(activeSlot, 3); break;
        case 'gif-capture-6': deckGif(activeSlot, 6); break;
        case 'clip-save': deckClipSave(); break;
        case 'clip-buffer': deckClipToggle(); break;
        case 'rec-marker': if (deckRec.active) deckDropMarker(); else videoMarkerAdd(activeSlot); break;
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
        if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          deckEndRebind(false, null, true);
          return;
        }
        const combo = deckComboOf(e);
        if (!combo) return;
        deckEndRebind(false, combo);
        return;
      }
      const t = e.target;
      const tag = (t && t.tagName) || '';
      if (document.querySelector('.sp-menu, .deck-ctx-menu')) return;
      if (typeof t?.closest === 'function' && t.closest('button, summary, [role=button]') && (e.key === ' ' || e.key === 'Enter')) return;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!(t && t.isContentEditable);
      if (document.querySelector('.modal-backdrop.open, .palette-backdrop.open')) {
        if (inInput) return;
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
      if (inInput) {
        if (!hit || !hit.allowInInput || !(e.ctrlKey || e.metaKey || e.altKey)) return;
      }
      if (hit) {
        if (typeof hit.when === 'function' && !hit.when(e)) return;
        // The contextual guide owns the default held question-mark gesture.
        if (hit.id === 'cheatsheet' && (e.key === '?' || e.code === 'Slash' && e.shiftKey) && typeof duHelpClose === 'function') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat && hit.id === 'fullscreen') return;
        deckRunAction(hit.id);
        return;
      }
      const wasDefault = DECK_SC.byDefault[combo];
      if (wasDefault && deckCurrentCombo(wasDefault.id) !== combo && DECK_SC.map[wasDefault.id] !== '') {
        if (typeof wasDefault.when === 'function' && !wasDefault.when(e)) return;
        // This key used to do something; the user moved it to another combo. Stay quiet.
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
  }
  // Shared by the Settings list and the cheat sheet so both read the same.
  const DECK_SC_GROUPS = [
    ['Audio', ['mute-slot', 'mute-all', 'solo-slot', 'audio-focus', 'vol-down', 'vol-up']],
    ['Playback', ['play-pause', 'video-toggle', 'video-play', 'video-pause', 'seek-back', 'seek-fwd', 'frame-back', 'frame-fwd', 'speed-down', 'speed-up', 'captions-toggle', 'chapter-prev', 'chapter-next']],
    ['Slots & layout', ['fullscreen', 'theater', 'theater-slot', 'focus', 'next-slot', 'prev-slot', 'hist-prev', 'hist-next', 'swap-next', 'close-slot', 'retry-slot', 'layout-cycle', 'grid-reset', 'grid-handles', 'zoom-in', 'zoom-out', 'zoom-reset']],
    ['Number & slot keys', [
      ...Array.from({ length: 16 }, (_, i) => 'focus-slot-' + (i + 1)),
      ...Array.from({ length: 6 }, (_, i) => 'recent-active-' + (i + 1)),
      ...Array.from({ length: 6 }, (_, i) => 'recent-next-' + (i + 1))
    ]],
    ['Queue & recap', ['queue-next', 'queue-prev', 'recap-slot', 'sleep-30', 'sleep-slot', 'watch-later-add']],
    ['Capture', ['screenshot', 'screenshot-burst', 'gif-capture', 'gif-capture-6', 'clip-save', 'clip-buffer', 'rec-marker']],
    ['Windows & tools', ['palette', 'mini', 'pip', 'pip-chat', 'pip-follow', 'wall-window', 'control-window', 'cycle-theme', 'shortcuts-page', 'cheatsheet', 'log-viewer', 'settings-open', 'smart-grid']]
  ];
  const DECK_SC_BUILTIN = [
    { id: 'builtin-yt-seek', label: 'Seek to 0%–90% (when YouTube player has focus)', keys: '0–9' },
    { id: 'builtin-web-zoom-reset', label: 'Reset page zoom to 100% (Website slot / X feed)', keys: 'Ctrl+0' },
    { id: 'builtin-slot-picker-digit', label: 'Select slot 1–9 directly (when Slot Picker is open)', keys: '1–9' },
    { id: 'builtin-fav-tags', label: 'Edit a favorite’s tags (favorite chip focused)', keys: 'Alt+T' },
    { id: 'builtin-arrow-nav', label: 'Move between slots (when Arrow-key navigation is on)', keys: '← → ↑ ↓' },
    { id: 'builtin-vertical-feed', label: 'Step the vertical feed (feed active on the slot)', keys: '↑ / ↓' },
    { id: 'builtin-local-arrows', label: 'Seek ±10s / volume (local player focused)', keys: '← → ↑ ↓' },
    { id: 'builtin-context-menu', label: 'Open item actions (queue / continue / catalog card focused)', keys: 'Shift+F10 / Menu' }
  ];
  const DECK_SC_GROUP_ICONS = {
    'Audio': 'volume',
    'Playback': 'play',
    'Slots & layout': 'layout',
    'Number & slot keys': 'keyboard',
    'Queue & recap': 'queue',
    'Capture': 'camera',
    'Windows & tools': 'window',
    'Other': 'more',
    'Global (work outside Deck)': 'globe',
    'Built-in (number keys & contexts)': 'keyboard'
  };
  function deckScGroupIcon(name) {
    return typeof deckIcon === 'function' ? deckIcon(DECK_SC_GROUP_ICONS[name] || 'keyboard') : '';
  }
  function deckDefaultCombo(id) {
    const d = DECK_SC.defs.find(x => x.id === id);
    if (d) return d.def || '';
    const g = DECK_SC.global.find(x => x.id === id);
    return g ? (g.acc || '') : '';
  }
  function deckRenderShortcutList(force) {
    const host = deckEl('shortcutList');
    if (!host) return;
    const modal = document.getElementById('settingsModal');
    if (!force && modal && !modal.classList.contains('open')) {
      DECK_SC._listDirty = true;
      return;
    }
    DECK_SC._listDirty = false;
    const modalScroll = document.querySelector('#settingsModal .modal');
    const savedScrollTop = modalScroll ? modalScroll.scrollTop : 0;
    host.innerHTML = '';
    const sortAz = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
    const byLabel = (a, b) => String(a.label || '').localeCompare(String(b.label || ''), undefined, { sensitivity: 'base', numeric: true });
    const scSortBtn = deckEl('shortcutsSortAz');
    if (scSortBtn) {
      scSortBtn.classList.toggle('on', sortAz);
      scSortBtn.setAttribute('aria-pressed', String(sortAz));
      scSortBtn.title = sortAz ? 'Sorted A–Z within sections (click for default order)' : 'Sort shortcuts A–Z within each section';
      if (!scSortBtn._wired) {
        scSortBtn._wired = true;
        scSortBtn.addEventListener('click', () => {
          if (typeof deckActionsSortAzSet === 'function') deckActionsSortAzSet(!deckActionsSortAz());
        });
      }
    }
    const all = DECK_SC.defs.map(d => ({ id: d.id, label: d.label, kind: 'local' }));
    const seen = {};
    const rows = [];
    DECK_SC_GROUPS.forEach(([name, ids]) => {
      const inGroup = ids.map(id => all.find(r => r.id === id)).filter(Boolean);
      if (!inGroup.length) return;
      if (sortAz) inGroup.sort(byLabel);
      rows.push({ head: name });
      inGroup.forEach(r => { seen[r.id] = 1; rows.push(r); });
    });
    const rest = all.filter(r => !seen[r.id]);
    if (rest.length) {
      if (sortAz) rest.sort(byLabel);
      rows.push({ head: 'Other' });
      rest.forEach(r => rows.push(r));
    }
    rows.push({ head: 'Global (work outside Deck)' });
    const globals = DECK_SC.global.map(g => ({ id: g.id, label: g.label.replace(/^Global:\s*/, ''), kind: 'global' }));
    if (sortAz) globals.sort(byLabel);
    globals.forEach(g => rows.push(g));
    rows.push({ head: 'Built-in (number keys & contexts)' });
    const builtins = DECK_SC_BUILTIN.map(b => ({ id: b.id, label: b.label, keys: b.keys, kind: 'builtin' }));
    if (sortAz) builtins.sort(byLabel);
    builtins.forEach(b => rows.push(b));
    rows.forEach(r => {
      if (r.head) {
        const h = document.createElement('div');
        h.className = 'sc-group';
        h.textContent = r.head;
        const ic = deckScGroupIcon(r.head);
        if (ic) h.insertAdjacentHTML('afterbegin', ic);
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:347', e); }
      }
      label.textContent = labText;
      if (r.kind === 'builtin') {
        const keys = document.createElement('span');
        keys.className = 'sc-keys sc-fixed';
        keys.textContent = r.keys;
        keys.title = 'Built-in shortcut (fixed)';
        const spacer = document.createElement('span');
        spacer.className = 'sc-clear at-default';
        spacer.setAttribute('aria-hidden', 'true');
        row.appendChild(label);
        row.appendChild(keys);
        row.appendChild(spacer);
        host.appendChild(row);
        return;
      }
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
    // Rebuilt rows start visible: re-apply the Settings filter (and the
    // shortcut-group headings it drives) so searching then rebinding does
    // not dump every shortcut back into view.
    try { const fq = (((document.getElementById('settingsSearch') || {}).value) || '').trim(); if (fq && typeof deckFilterSettings === 'function') deckFilterSettings(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:render-filter', e); }
    try { if (modalScroll && modalScroll.scrollTop !== savedScrollTop) modalScroll.scrollTop = savedScrollTop; } catch (_) {}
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
      hint.textContent = 'Press the new combo for “' + ((d && d.label) || id) + '” — Backspace removes, Esc cancels.';
    }
  }
  async function deckEndRebind(cancel, combo, remove) {
    const id = DECK_SC.recording;
    DECK_SC.recording = null;
    if (!cancel && id && remove) {
      deckUnbindCombo(id);
      errorLine.textContent = 'Shortcut "' + id + '" removed.';
      if (String(id).indexOf('g-') === 0) deckApplyGlobalHotkeys(DECK25.globalHotkeys);
    } else if (!cancel && id && combo) {
      // A combo already used elsewhere would double-fire. Alert first and
      // only steal it (unbind the old action) after confirmation.
      const normG = (s) => String(s || '').toLowerCase().replace(/\bcontrol\b/g, 'ctrl');
      const owners = [];
      DECK_SC.defs.forEach(d => { if (d.id !== id && deckCurrentCombo(d.id) === combo) owners.push(d); });
      DECK_SC.global.forEach(g => { if (g.id !== id && normG(deckCurrentCombo(g.id)) === normG(combo)) owners.push(g); });
      let proceed = true;
      if (owners.length) {
        const selfDef = DECK_SC.defs.concat(DECK_SC.global).find(x => x.id === id);
        const names = owners.map(o => '“' + String(o.label || o.id).replace(/^Global:\s*/, '') + '”').join(', ');
        try {
          proceed = await deckConfirm('Key already in use', '“' + deckComboLabel(combo) + '” is already assigned to ' + names + '.\nReplace ' + (owners.length > 1 ? 'those bindings' : 'that binding') + ' with “' + ((selfDef && selfDef.label) || id) + '”? The old action' + (owners.length > 1 ? 's' : '') + ' will lose this key.', 'Replace key');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:rebind-confirm', e); proceed = false; }
      }
      if (!proceed) {
        deckRenderShortcutList();
      } else {
        if (owners.length) {
          owners.forEach(o => { DECK_SC.map[o.id] = ''; });
          if (owners.some(o => String(o.id).indexOf('g-') === 0)) deckApplyGlobalHotkeys(DECK25.globalHotkeys);
        }
        deckAssignCombo(id, combo);
        errorLine.textContent = 'Shortcut "' + id + '" is now ' + deckComboLabel(combo) + '.';
        if (String(id).indexOf('g-') === 0) deckApplyGlobalHotkeys(DECK25.globalHotkeys);
      }
    } else {
      deckRenderShortcutList();
    }
    const hint = deckEl('shortcutHint');
    if (hint) hint.textContent = 'Click a binding, then press the new key combo. Backspace removes, Esc cancels.';
  }
  function deckOpenShortcutsPage() {
    if (DECK_SC._listDirty) deckRenderShortcutList(true);
    if (typeof setxOpenAt === 'function') {
      setxOpenAt('Keyboard shortcuts');
      return;
    }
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
      const buildBody = () => {
        const sortAz = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
        let html = '';
        const seenCheat = {};
        groups.forEach(([name, ids]) => {
          const items = ids.map(id => {
            const d = byId[id];
            if (!d) return null;
            seenCheat[id] = 1;
            let lab = d.label;
            if (id === 'seek-back' || id === 'seek-fwd') {
              try { lab = lab.replace('X', String(id === 'seek-back' ? (appSettings.seekBackSeconds ?? appSettings.seekSeconds ?? 10) : (appSettings.seekFwdSeconds ?? appSettings.seekSeconds ?? 10))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:437', e); }
            }
            const combo = deckCurrentCombo(id);
            return { lab, combo };
          }).filter(Boolean);
          if (sortAz) items.sort((a, b) => a.lab.localeCompare(b.lab, undefined, { sensitivity: 'base', numeric: true }));
          const rows = items.map(({ lab, combo }) => '<div class="shortcut-row"><span class="sc-label">' + escHtml(lab) + '</span>' +
            '<span class="sc-keys' + (combo ? '' : ' unset') + '">' + escHtml(combo ? deckComboLabel(combo) : 'Not set') + '</span></div>').join('');
          if (rows) html += '<div class="settings-section">' + deckScGroupIcon(name) + escHtml(name) + '</div>' + rows;
        });
        const otherItems = DECK_SC.defs.filter(d => !seenCheat[d.id]).map(d => ({ lab: d.label, combo: deckCurrentCombo(d.id) }));
        if (sortAz) otherItems.sort((a, b) => a.lab.localeCompare(b.lab, undefined, { sensitivity: 'base', numeric: true }));
        if (otherItems.length) {
          html += '<div class="settings-section">' + deckScGroupIcon('Other') + 'Other</div>' +
            otherItems.map(({ lab, combo }) => '<div class="shortcut-row"><span class="sc-label">' + escHtml(lab) + '</span><span class="sc-keys' + (combo ? '' : ' unset') + '">' + escHtml(combo ? deckComboLabel(combo) : 'Not set') + '</span></div>').join('');
        }
        const globalItems = DECK_SC.global.map(g => ({ lab: g.label.replace(/^Global:\s*/, ''), combo: deckCurrentCombo(g.id) }));
        if (sortAz) globalItems.sort((a, b) => a.lab.localeCompare(b.lab, undefined, { sensitivity: 'base', numeric: true }));
        if (globalItems.length) {
          html += '<div class="settings-section">' + deckScGroupIcon('Global (work outside Deck)') + 'Global (work outside Deck)</div>' +
            globalItems.map(({ lab, combo }) => '<div class="shortcut-row"><span class="sc-label">' + escHtml(lab) + '</span><span class="sc-keys' + (combo ? '' : ' unset') + '">' + escHtml(combo ? deckComboLabel(combo) : 'Not set') + '</span></div>').join('');
        }
        const builtItems = DECK_SC_BUILTIN.map(b => ({ lab: b.label, combo: b.keys }));
        if (sortAz) builtItems.sort((a, b) => a.lab.localeCompare(b.lab, undefined, { sensitivity: 'base' }));
        const builtRows = builtItems.map(({ lab, combo }) => '<div class="shortcut-row"><span class="sc-label">' + escHtml(lab) + '</span>' +
          '<span class="sc-keys sc-fixed">' + escHtml(combo) + '</span></div>').join('');
        if (builtRows) html += '<div class="settings-section">' + deckScGroupIcon('Built-in (number keys & contexts)') + escHtml('Built-in (number keys & contexts)') + '</div>' + builtRows;
        return html;
      };
      const sortAz = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'cheatModal';
      bd.innerHTML = '<div class="modal"><div class="row set-info" style="margin:0 0 6px"><h2 style="margin:0">Keyboard shortcuts</h2>' +
        '<button type="button" class="pin-btn sc-sort-btn' + (sortAz ? ' on' : '') + '" id="cheatSortAz" aria-pressed="' + String(sortAz) + '" title="' + (sortAz ? 'Sorted A–Z within sections (click for default order)' : 'Sort shortcuts A–Z within each section') + '">Sort A–Z</button></div>' +
        '<p class="hint">Rebind any of these in Settings → Keyboard shortcuts.</p><div id="cheatBody">' + buildBody() + '</div>' +
        '<div class="actions"><button type="button" id="cheatClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const syncCheat = () => {
        if (!bd.isConnected) return;
        const on = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
        const sb = bd.querySelector('#cheatSortAz');
        if (sb) { sb.classList.toggle('on', on); sb.setAttribute('aria-pressed', String(on)); }
        const body = bd.querySelector('#cheatBody');
        if (body) body.innerHTML = buildBody();
      };
      bd.querySelector('#cheatSortAz').addEventListener('click', () => {
        if (typeof deckActionsSortAzSet === 'function') deckActionsSortAzSet(!deckActionsSortAz());
      });
      const onKey = (e) => {
        if (e && e.key === 'Escape') close();
      };
      const close = () => {
        try { document.removeEventListener('keydown', onKey, true); } catch (_e) {}
        try { window.removeEventListener('deck-actions-sort-changed', syncCheat); } catch (_e) { deckDebugCatch('17-shortcuts-changelog-logs', _e); }
        try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:452', e); }
      };
      window.addEventListener('deck-actions-sort-changed', syncCheat);
      bd.querySelector('#cheatClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      document.addEventListener('keydown', onKey, true);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:459', e); }
  }
  window.addEventListener('deck-actions-sort-changed', () => {
    try {
      const host = deckEl('shortcutList');
      if (host && host.childElementCount) deckRenderShortcutList(true);
      else DECK_SC._listDirty = true;
    } catch (_e) { deckDebugCatch('17-shortcuts-changelog-logs', _e); }
  });
  // Cancel shortcut recording & snapshot/revert shortcut edits with Settings open/Cancel/Save.
  (function() {
    const sm = document.getElementById('settingsModal');
    const cancelBtn = document.getElementById('settingsCancel');
    const saveBtn = document.getElementById('settingsSave');
    let wasOpen = !!(sm && sm.classList.contains('open'));
    const stopRec = () => { if (DECK_SC.recording) deckEndRebind(true); };
    if (sm) {
      new MutationObserver(() => {
        const isOpen = sm.classList.contains('open');
        if (isOpen && !wasOpen) {
          DECK_SC._snapshot = Object.assign({}, DECK_SC.map);
        } else if (!isOpen && wasOpen) {
          stopRec();
        }
        wasOpen = isOpen;
      }).observe(sm, { attributes: true, attributeFilter: ['class'] });
    }
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        stopRec();
        if (DECK_SC._snapshot) {
          DECK_SC.map = Object.assign({}, DECK_SC._snapshot);
          DECK_SC._snapshot = null;
          deckPersistShortcuts();
          deckRebuildShortcutIndex();
          deckRenderShortcutList();
          try { deckApplyGlobalHotkeys(DECK25.globalHotkeys); } catch (_e) {}
        }
      }, true);
    }
    if (saveBtn) {
      saveBtn.addEventListener('deck-settings-prepare', stopRec);
      saveBtn.addEventListener('deck-settings-saved', () => { DECK_SC._snapshot = null; });
    }
    window.addEventListener('blur', stopRec);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopRec(); });
  })();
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
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:472', e); } };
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
              '<div style="white-space:pre-wrap;font-size:calc(13px * var(--font-scale, 1) * var(--ui-scale, 1));color:var(--text-dim)">' + notes + '</div>';
          }).join('');
        } catch (e) {
          try { body.innerHTML = '<p class="hint">Could not load releases.</p>'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:494', err); }
        }
      })();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:497', e); }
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
        const t = deckTime(new Date(l.ts || Date.now()));
        const cls = (l.lvl === 'error') ? 'log-err' : (l.lvl === 'warn' ? 'log-warn' : '');
        return '<div class="log-row ' + cls + '"><span style="color:var(--text-faint)">' + escHtml(t) + '</span> ' +
          '<span>[' + escHtml(l.lvl || '?') + ']</span> <span>' + escHtml(l.src || '') + '</span>: ' + escHtml(l.msg || '') + '</div>';
      }).join('') : '<p class="hint">No log entries.</p>';
      box.scrollTop = box.scrollHeight;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:519', e); }
  }
  async function deckOpenLogViewer() {
    try {
      document.querySelectorAll('#logModal').forEach(m => m.remove());
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'logModal';
      bd.innerHTML = '<div class="modal" style="width:min(680px,100%)"><h2>Logs</h2>' +
        '<div class="row"><select id="logLevel" aria-label="Log level" style="max-width:130px"><option value="all">All levels</option><option value="error">Errors</option><option value="warn">Warnings</option><option value="info">Info</option></select>' +
        '<input type="search" id="logSearch" aria-label="Filter logs" placeholder="Filter…" autocomplete="off" style="flex:1"></div>' +
        '<div id="logList" class="log-list"></div>' +
        '<div class="actions"><button type="button" id="logCopy">Copy</button><button type="button" id="logClear">Clear</button><button type="button" class="primary" id="logClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:533', e); } };
      bd.querySelector('#logClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      const refresh = async () => {
        try {
          if (window.deck && window.deck.getLogs) {
            const r = await window.deck.getLogs();
            if (r && r.ok) deckLogCache = r.logs || [];
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:542', e); }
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:553', e); }
      });
      bd.querySelector('#logClear').addEventListener('click', async () => {
        try { if (window.deck && window.deck.clearLogs) await window.deck.clearLogs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:556', e); }
        deckLogCache = [];
        deckRenderLogs();
      });
      await refresh();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:561', e); }
  }
  // Forward renderer errors into the main log buffer (best effort).
  try {
    window.addEventListener('error', (e) => {
      try {
        if (window.deck && window.deck.sendLog) window.deck.sendLog({ lvl: 'error', msg: String((e && e.message) || 'window error').slice(0, 300) });
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:568', err); }
    });
    window.addEventListener('unhandledrejection', (e) => {
      try {
        const r = e && e.reason;
        if (window.deck && window.deck.sendLog) window.deck.sendLog({ lvl: 'error', msg: 'unhandled rejection: ' + String((r && (r.message || r)) || '?').slice(0, 300) });
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:574', err); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:576', e); }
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
  async function deckApplyGlobalHotkeys(enabled, throwOnError = false) {
    if (!window.deck || !window.deck.setGlobalHotkeys) return [];
    if (!enabled) {
      try { await window.deck.setGlobalHotkeys([]); } catch (e) { if (throwOnError) throw e; if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:605', e); }
      return [];
    }
    const list = DECK_SC.global
      .map(g => ({ id: g.id, accelerator: deckGlobalAccelFor(g.id) }))
      .filter(x => !!x.accelerator);
    let res = null;
    try { res = await window.deck.setGlobalHotkeys(list); } catch (e) { if (throwOnError) throw e; res = null; }
    DECK25.lastGlobalReport = (res && res.results) || [];
    return DECK25.lastGlobalReport;
  }
  function deckFillShortcutSettings() {
    if (deckEl('setGlobalHotkeys')) deckEl('setGlobalHotkeys').checked = !!DECK25.globalHotkeys;
    deckRenderShortcutList(true);
  }
  async function deckSaveShortcutSettings() {
    DECK25.globalHotkeys = !!(deckEl('setGlobalHotkeys') && deckEl('setGlobalHotkeys').checked);
    deckLS('deck_global_hotkeys', DECK25.globalHotkeys ? '1' : '0');
    const results = await deckApplyGlobalHotkeys(DECK25.globalHotkeys, true);
    if (DECK25.globalHotkeys) {
      const failed = (results || []).filter(r => !r.ok);
      if (failed.length) return { notice: 'Global hotkeys on — ' + failed.length + ' could not register (another app owns that key).' };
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:639', e); }
        deckResetAllShortcuts();
        deckApplyGlobalHotkeys(DECK25.globalHotkeys);
        errorLine.textContent = 'All shortcuts restored to defaults.';
      });
    }
    if (window.deck && window.deck.onGlobalHotkey) {
      window.deck.onGlobalHotkey((h) => {
        const g = DECK_SC.global.find(x => x.id === (h && h.id));
        if (g) deckRunAction(g.action);
      });
    }
    try {
      const scheduleScRender = () => {
        if (!DECK_SC._listDirty) return;
        if (DECK_SC._scTimer) return;
        DECK_SC._scTimer = setTimeout(() => {
          DECK_SC._scTimer = 0;
          if (DECK_SC._listDirty) deckRenderShortcutList(true);
        }, 40);
      };
      if (typeof settingsBtn !== 'undefined' && settingsBtn) {
        settingsBtn.addEventListener('click', scheduleScRender);
      }
      const sm = document.getElementById('settingsModal');
      if (sm && typeof MutationObserver === 'function') {
        new MutationObserver(() => {
          if (DECK_SC._listDirty && sm.classList.contains('open')) scheduleScRender();
        }).observe(sm, { attributes: true, attributeFilter: ['class'] });
      }
    } catch (_e) { deckDebugCatch('17-shortcuts-changelog-logs', _e); }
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('17-shortcuts-changelog-logs:670', e); }
  // ——— end: remappable shortcuts + global hotkeys ———
