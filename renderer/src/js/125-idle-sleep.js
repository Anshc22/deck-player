  // ═══ Automatic sleep for idle slots ═══
  // Manual sleep timers exist (/sleep, per-slot sleep, "put paused slots to
  // sleep now"). This arms one automatically: after N minutes without any
  // input, every slot is paused and muted — the same end state as the manual
  // sleep timer firing. Any input disarms it until the next idle episode.
  // Live streams are paused like everything else here (unlike idle auto-pause
  // which spares live): sleep means sleep. Default: Never (off).
  const ISL = { lastInput: Date.now(), fired: false };
  function islGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function islPut(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:10', e); } }
  function islMin() { return Math.max(0, parseInt(islGet('deck_idle_sleep_min', '0'), 10) || 0); }
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousedown'].forEach(ev => {
    try { window.addEventListener(ev, () => { ISL.lastInput = Date.now(); ISL.fired = false; }, { capture: true, passive: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:13', e); }
  });
  function islDue() {
    const m = islMin();
    if (!m) return false;
    return Date.now() - ISL.lastInput >= m * 60000;
  }
  function islFire() {
    let n = 0;
    try {
      for (let i = 0; i < layoutCount; i++) {
        if (!slots[i]) continue;
        try { if (typeof deckPauseSlot === 'function' && deckPauseSlot(i)) n++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:25', e); }
      }
      try { if (typeof deckTogglePlayback === 'function' && !pausedGlobal) deckTogglePlayback(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:27', e); }
      try {
        slots.forEach(s => { if (s) s.muted = true; });
        if (typeof applyAudioStates === 'function') applyAudioStates();
        if (typeof updateSlotChrome === 'function') updateSlotChrome();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:32', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:33', e); }
    ISL.fired = true;
    try {
      if (window.deck && window.deck.setTrayTip) window.deck.setTrayTip('Deck — idle sleep paused playback');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:37', e); }
    errorLine.textContent = 'Idle ' + islMin() + ' min — slept every slot (paused + muted). Press play to resume.';
    return n;
  }
  setInterval(() => {
    try { if (islDue() && !ISL.fired) islFire(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:42', e); }
  }, 30000);
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Idle auto-sleep now', run: () => islFire(), hay: 'idle sleep auto away afk pause mute' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:49', e); }
  })();
  (function() {
    try {
      const syncIsl = () => { try { const el = document.getElementById('setIdleSleep'); if (el) el.value = String(islMin()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:53', e); } };
      const saveIsl = () => { try { const el = document.getElementById('setIdleSleep'); if (el) islPut('deck_idle_sleep_min', el.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:54', e); } };
      const b = document.getElementById('settingsBtn'); if (b) b.addEventListener('click', () => setTimeout(syncIsl, 80));
      const s = document.getElementById('settingsSave'); if (s) deckSettingsOnCommit(s, saveIsl);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:57', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      idleSleepCfg: (v) => { if (v !== undefined) islPut('deck_idle_sleep_min', String(v)); return islMin(); },
      idleSleepDue: () => islDue(),
      idleSleepFire: () => islFire(),
      idleSleepTouch: (ts) => { ISL.lastInput = ts || Date.now(); ISL.fired = false; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('125-idle-sleep:66', e); }
