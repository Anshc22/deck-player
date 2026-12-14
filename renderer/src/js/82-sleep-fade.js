  // ═══ Sleep at end of video + fade-out ═══
  // "Sleep at end" arms on the active slot's current video: when it ends the
  // volume ramps down over N seconds (Settings via palette, default 8s) and
  // then the normal sleep action fires (pause everything + mute). The plain
  // minute timer fades too. Mid-fade volumes never reach per-video memory
  // (guarded in imemSnap via s._sleepFading).
  // Shared state initializes before boot-time painters.
  function sleepFadeSecs() {
    try { const v = parseFloat(localStorage.getItem('deck_sleep_fade')); if (v >= 0 && v <= 120) return v; } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:9', e); }
    return 8;
  }
  function sleepFireAll(reason) {
    // Same visible outcome as the minute timer firing.
    try { if (!pausedGlobal) deckTogglePlayback(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:14', e); }
    try {
      slots.forEach(s => { if (s) { s.muted = true; try { delete s._sleepFading; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:16', e2); } } });
      applyAudioStates();
      updateSlotChrome();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:19', e); }
    try { if (window.deck && window.deck.setTrayTip) window.deck.setTrayTip('Deck — sleep timer paused playback'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:20', e); }
    try { DECK25.sleepUntil = 0; if (DECK25._sleepTimer) { clearTimeout(DECK25._sleepTimer); DECK25._sleepTimer = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:21', e); }
    // Same cleanup as the minute timer firing: drop the header countdown and
    // its ticker so nothing stale survives past zero.
    try { if (DECK25._sleepTick) { clearInterval(DECK25._sleepTick); DECK25._sleepTick = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:24', e); }
    try { const b = (typeof deckEl === 'function') ? deckEl('sleepBadge') : document.getElementById('sleepBadge'); if (b) { b.classList.remove('on'); b.textContent = ''; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:25', e); }
    try { if (typeof deckSleepTipSet === 'function') deckSleepTipSet(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:26', e); }
    try { if (typeof deckSleepLabel === 'function') deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:27', e); }
    errorLine.textContent = 'Sleep timer fired — every slot paused and muted' + (reason ? ' (' + reason + ')' : '') + '. Unmute / Space to resume.';
  }
  function sleepFadeLevel(base, elapsedMs, totalMs) {
    if (!(totalMs > 0)) return 0;
    const k = Math.max(0, Math.min(1, 1 - elapsedMs / totalMs));
    // Equal-power-ish curve so the tail stays audible, then drops.
    return Math.round(base * k * k);
  }
  function sleepFadeStart(reason) {
    if (DECK_SLEEPFADE.fading) return true;
    const secs = sleepFadeSecs();
    DECK_SLEEPFADE.orig = {};
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        s._sleepFading = true;
        DECK_SLEEPFADE.orig[i] = (typeof s.volume === 'number' && isFinite(s.volume)) ? s.volume : 100;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:47', e); }
    if (!(secs > 0)) { sleepFadeDone(reason); return true; }
    DECK_SLEEPFADE.fading = true;
    const t0 = Date.now();
    errorLine.textContent = 'Sleep timer: fading out…';
    DECK_SLEEPFADE.fadeT = setInterval(() => {
      try {
        const el = Date.now() - t0, total = secs * 1000;
        for (let i = 0; i < MAX_SLOTS; i++) {
          const s = slots[i];
          if (!s || !s.url || DECK_SLEEPFADE.orig[i] == null) continue;
          s.volume = sleepFadeLevel(DECK_SLEEPFADE.orig[i], el, total);
          try { applySlotVolume(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:59', e); }
        }
        if (el >= total) { clearInterval(DECK_SLEEPFADE.fadeT); DECK_SLEEPFADE.fadeT = null; sleepFadeDone(reason); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:62', e); }
    }, 250);
    return true;
  }
  function sleepFadeDone(reason) {
    try { if (DECK_SLEEPFADE.fadeT) clearInterval(DECK_SLEEPFADE.fadeT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:67', e); }
    DECK_SLEEPFADE.fadeT = null; DECK_SLEEPFADE.fading = false;
    DECK_SLEEPFADE.atEnd = null;
    sleepFireAll(reason);
  }
  function sleepFadeCancel(restore) {
    try { if (DECK_SLEEPFADE.fadeT) clearInterval(DECK_SLEEPFADE.fadeT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:73', e); }
    DECK_SLEEPFADE.fadeT = null; DECK_SLEEPFADE.fading = false; DECK_SLEEPFADE.atEnd = null;
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s) continue;
        try { delete s._sleepFading; } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:79', e); }
        if (restore && DECK_SLEEPFADE.orig[i] != null && s.url) {
          s.volume = DECK_SLEEPFADE.orig[i];
          try { applySlotVolume(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:82', e); }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:85', e); }
    DECK_SLEEPFADE.orig = {};
  }
  // Daily bedtime sleep: pause + mute everything at HH:MM every day.
  function sleepDailyGet() { try { return (localStorage.getItem('deck_sleep_daily') || '').trim(); } catch (e) { return ''; } }
  function sleepDailyYmd(d) {
    try { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); } catch (e) { return ''; }
  }
  function sleepDailyCheck() {
    try {
      const m = /^(\d{1,2}):(\d{2})$/.exec(sleepDailyGet() || '');
      if (!m) return;
      const now = new Date();
      if (now.getHours() * 60 + now.getMinutes() < (+m[1]) * 60 + (+m[2])) return;
      let fired = '';
      try { fired = localStorage.getItem('deck_sleep_daily_fired') || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:100', e); }
      if (fired === sleepDailyYmd(now)) return;
      try { localStorage.setItem('deck_sleep_daily_fired', sleepDailyYmd(now)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:102', e); }
      const anyLoaded = (typeof slots !== 'undefined' && slots.some(Boolean));
      if (anyLoaded) { try { sleepFadeStart('bedtime ' + m[0]); return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:104', e); } }
      try { sleepFireAll('bedtime ' + m[0]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:105', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:106', e); }
  }
  setInterval(() => { try { sleepDailyCheck(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:108', e); } }, 30000);
  async function sleepDailyAsk() {
    try {
      const cur = sleepDailyGet() || '23:30';
      const raw = await askText('Sleep daily at (HH:MM, empty = off)', cur, 'Pauses + mutes every slot at this time every day.');
      if (raw == null) return false;
      const v = String(raw).trim();
      if (!v) {
        try { localStorage.removeItem('deck_sleep_daily'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:116', e); }
        errorLine.textContent = 'Daily sleep off.';
        try { deckSleepLabel(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:118', e2); }
        return true;
      }
      if (!/^\d{1,2}:\d{2}$/.test(v)) { errorLine.textContent = 'Use HH:MM, e.g. 23:30.'; return false; }
      try { localStorage.setItem('deck_sleep_daily', v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:122', e); }
      errorLine.textContent = 'Daily sleep at ' + v + '.';
      try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:124', e); }
      return true;
    } catch (e) { return false; }
  }
  // End detection for the armed slot: 'ended' | 'playing' | 'no-dur' | 'empty' | 'changed'.
  function sleepEndCheck() {
    const a = DECK_SLEEPFADE.atEnd;
    if (!a) return 'empty';
    try {
      const s = slots[a.slot];
      if (!s || !s.url) return 'empty';
      if (s.url !== a.url) { DECK_SLEEPFADE.atEnd = null; errorLine.textContent = 'Sleep-at-end off — the video changed.'; return 'changed'; }
      const fr = document.querySelector('.screen-frame[data-slot="' + a.slot + '"]');
      const v = fr && (fr.querySelector('.nv-main') || fr.querySelector('video'));
      if (v && isFinite(v.duration) && v.duration > 0) {
        if (v.ended || (isFinite(v.currentTime) && v.currentTime >= v.duration - 1.5)) return 'ended';
        return 'playing';
      }
      const t = (typeof s.ytTime === 'number' && isFinite(s.ytTime)) ? s.ytTime : null;
      const d = (typeof s.ytDur === 'number' && isFinite(s.ytDur) && s.ytDur > 0) ? s.ytDur : null;
      if (t != null && d != null) return t >= d - 1.5 ? 'ended' : 'playing';
      return 'no-dur';
    } catch (e) { return 'empty'; }
  }
  function sleepAtEndArm(i) {
    if (typeof i !== 'number') i = activeSlot;
    try {
      const s = slots[i];
      if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      try { if (DECK25.sleepUntil) deckSetSleep(0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:153', e); }
      DECK_SLEEPFADE.atEnd = { slot: i, url: s.url };
      errorLine.textContent = 'Sleep timer: fires at the end of the video in slot ' + (i + 1) + ' (fade ' + sleepFadeSecs() + 's).';
      return true;
    } catch (e) { return false; }
  }
  setInterval(() => {
    try {
      if (!DECK_SLEEPFADE.atEnd || DECK_SLEEPFADE.fading) return;
      const st = sleepEndCheck();
      if (st === 'ended') sleepFadeStart('end of video');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:164', e); }
  }, 2000);
  // Minute timer fades its last seconds too; cancelling restores volumes.
  try {
    const __setSleepFade = deckSetSleep;
    deckSetSleep = function(minutes) {
      const mins = parseFloat(minutes) || 0;
      if (!(mins > 0)) { sleepFadeCancel(true); return __setSleepFade.apply(this, arguments); }
      const r = __setSleepFade.apply(this, arguments);
      try {
        const secs = sleepFadeSecs();
        const ms = mins * 60000;
        if (secs > 0 && ms > (secs + 5) * 1000) {
          setTimeout(() => {
            try { if (DECK25.sleepUntil && !DECK_SLEEPFADE.fading) sleepFadeStart('timer'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:178', e); }
          }, ms - secs * 1000);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:181', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:184', e); }
  // 'end' in the sleep prompt arms end-of-video mode.
  try {
    const __askSleepFade = deckAskSleep;
    deckAskSleep = async function() {
      let raw = null;
      try {
        if (DECK25.sleepUntil || DECK_SLEEPFADE.atEnd) { try { deckSetSleep(0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:191', e); } sleepFadeCancel(true); try { deckSleepLabel(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:191', e2); } return; }
        raw = await askText('Sleep timer (minutes, or "end" for end of video)', String(deckSleepDefault()), 'Pauses + mutes every slot when it fires. 0 cancels. Fade ' + sleepFadeSecs() + 's.');
      } catch (e) { return; }
      if (raw == null) return;
      if (String(raw).trim().toLowerCase() === 'end') { sleepAtEndArm(activeSlot); try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:195', e); } return; }
      const mins = parseFloat(raw);
      if (!(mins > 0)) { try { deckSetSleep(0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:197', e); } }
      else {
        try { localStorage.setItem('deck_sleep_mins', String(mins)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:199', e); }
        try { deckSetSleep(mins); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:200', e); }
      }
      try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:202', e); }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:204', e); }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Sleep at end of the active video', run: () => sleepAtEndArm(activeSlot), hay: 'sleep end video finish fade' },
        { label: 'Sleep daily at… (bedtime autopause)', run: () => sleepDailyAsk(), hay: 'sleep daily bedtime schedule night autopause' },
        { label: 'Sleep fade seconds…', run: async () => { const v = await askText('Fade-out seconds before sleep fires', String(sleepFadeSecs())); if (v == null) return; const n = Math.max(0, Math.min(120, parseFloat(v) || 0)); localStorage.setItem('deck_sleep_fade', String(n)); errorLine.textContent = 'Sleep fade: ' + n + 's.'; }, hay: 'sleep fade volume ramp seconds' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:212', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      sleepFadeSecs: (v) => { if (v !== undefined) localStorage.setItem('deck_sleep_fade', String(v)); return sleepFadeSecs(); },
      sleepFadeLevel: (b, e, t) => sleepFadeLevel(b, e, t),
      sleepAtEnd: (i) => { if (i === null) { sleepFadeCancel(true); return false; } return sleepAtEndArm(typeof i === 'number' ? i : activeSlot); },
      sleepDaily: (v) => {
        if (v !== undefined) {
          if (!v) { try { localStorage.removeItem('deck_sleep_daily'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:221', e); } }
          else if (/^\d{1,2}:\d{2}$/.test(String(v))) { try { localStorage.setItem('deck_sleep_daily', String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:222', e); } }
          try { deckSleepLabel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:223', e); }
        }
        try { return localStorage.getItem('deck_sleep_daily') || ''; } catch (e) { return ''; }
      },
      sleepDailyCheck: () => { try { sleepDailyCheck(); return true; } catch (e) { return false; } },
      sleepAtEndState: () => (DECK_SLEEPFADE.atEnd ? { slot: DECK_SLEEPFADE.atEnd.slot, url: DECK_SLEEPFADE.atEnd.url } : null),
      sleepEndCheck: () => sleepEndCheck(),
      sleepTestSlot: (i, obj) => {
        if (obj === null) { try { slots[i] = null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:231', e); } return true; }
        try { slots[i] = Object.assign(slots[i] || {}, obj); return true; } catch (e) { return false; }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('82-sleep-fade:235', e); }
