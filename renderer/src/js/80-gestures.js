  // ═══ Mouse + touch gestures ═══
  // Mouse (right-drag on a slot, released past 12px so plain right-clicks
  // still open their menus): circle = PiP active slot, Z = sleep-timer
  // toggle, straight flicks = seek ∓60s / volume ±10.
  // Touch (on a slot): one-finger horizontal swipe switches the active slot,
  // two-finger tap toggles theater. Toggle: palette “Gestures on/off”.
  function deckGesturesOn() {
    try { return localStorage.getItem('deck_gestures') !== '0'; } catch (e) { return true; }
  }
  function deckGesturesSet(on) {
    try { localStorage.setItem('deck_gestures', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('80-gestures:11', e); }
    try { errorLine.textContent = 'Gestures ' + (on ? 'on (right-drag on a slot; swipe on touch).' : 'off.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('80-gestures:12', e); }
  }
  // ——— shared overlay trail ———
  let deckGestureCanvas = null;
  function deckGestureTrail(points, color) {
    try {
      if (!deckGestureCanvas) {
        deckGestureCanvas = document.createElement('canvas');
        deckGestureCanvas.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none;';
        document.body.appendChild(deckGestureCanvas);
      }
      const dpr = window.devicePixelRatio || 1;
      deckGestureCanvas.width = innerWidth * dpr;
      deckGestureCanvas.height = innerHeight * dpr;
      const g = deckGestureCanvas.getContext('2d');
      g.scale(dpr, dpr);
      g.clearRect(0, 0, innerWidth, innerHeight);
      if (!points || points.length < 2) return;
      g.strokeStyle = color || '#7fd4ff';
      g.lineWidth = 3;
      g.lineJoin = 'round';
      g.shadowColor = color || '#7fd4ff';
      g.shadowBlur = 8;
      g.beginPath();
      g.moveTo(points[0].x, points[0].y);
      points.forEach(p => g.lineTo(p.x, p.y));
      g.stroke();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('80-gestures:39', e); }
  }
  function deckGestureClear() {
    try { if (deckGestureCanvas) { const g = deckGestureCanvas.getContext('2d'); g.clearRect(0, 0, deckGestureCanvas.width, deckGestureCanvas.height); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('80-gestures:42', e); }
  }
  // ——— mouse: right-drag on a slot ———
  const deckMouseG = { down: false, moved: false, points: [], button: -1 };
  function deckMouseGPos(e) { return { x: e.clientX, y: e.clientY }; }
  function deckMouseGDist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  document.addEventListener('mousedown', (e) => {
    try {
      if (!deckGesturesOn()) return;
      if (e.button !== 2) return;
      const scr = e.target && e.target.closest ? e.target.closest('.screen') : null;
      if (!scr) return;
      deckMouseG.down = true;
      deckMouseG.moved = false;
      deckMouseG.points = [deckMouseGPos(e)];
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:57', err); }
  }, true);
  document.addEventListener('mousemove', (e) => {
    try {
      if (!deckMouseG.down) return;
      const p = deckMouseGPos(e);
      const last = deckMouseG.points[deckMouseG.points.length - 1];
      if (deckMouseGDist(p, last) < 4) return;
      deckMouseG.points.push(p);
      let total = 0;
      for (let i = 1; i < deckMouseG.points.length; i++) total += deckMouseGDist(deckMouseG.points[i], deckMouseG.points[i - 1]);
      if (total > 12) deckMouseG.moved = true;
      if (deckMouseG.moved) deckGestureTrail(deckMouseG.points);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:70', err); }
  }, true);
  document.addEventListener('mouseup', (e) => {
    try {
      if (!deckMouseG.down || e.button !== 2) return;
      deckMouseG.down = false;
      deckGestureClear();
      if (!deckMouseG.moved || !deckGesturesOn()) { deckMouseG.moved = false; deckMouseG.points = []; return; }
      deckMouseG.moved = false;
      const pts = deckMouseG.points;
      deckMouseG.points = [];
      deckMouseGestureRun(pts);
    } catch (err) { try { deckGestureClear(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('80-gestures:82', e2); } }
  }, true);
  document.addEventListener('contextmenu', (e) => {
    try {
      // A right-drag just ended: swallow the menu it would otherwise open.
      if (deckMouseG.down || deckMouseG._swallow) { e.preventDefault(); e.stopPropagation(); }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:88', err); }
  }, true);
  function deckMouseGestureRun(pts) {
    try {
      deckMouseG._swallow = true;
      setTimeout(() => { deckMouseG._swallow = false; }, 60);
      if (!pts || pts.length < 2) return;
      // path metrics
      let total = 0;
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      pts.forEach((p, i) => {
        if (i) total += deckMouseGDist(p, pts[i - 1]);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      });
      const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
      const closed = deckMouseGDist(pts[0], pts[pts.length - 1]);
      // circle: long closed loop, roughly square bounds
      if (total > 200 && closed < total * 0.3 && Math.min(bw, bh) > 80 && bw / bh > 0.55 && bw / bh < 1.8) {
        try { deckPipSlot(activeSlot, false); } catch (err) { try { errorLine.textContent = 'PiP failed here.'; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('80-gestures:107', e2); } }
        return;
      }
      // direction runs (resampled)
      const runs = [];
      let acc = pts[0], accLen = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = deckMouseGDist(pts[i], acc);
        accLen += deckMouseGDist(pts[i], pts[i - 1]);
        if (deckMouseGDist(pts[i], acc) >= 22 || i === pts.length - 1) {
          const ang = Math.atan2(pts[i].y - acc.y, pts[i].x - acc.x) * 180 / Math.PI;
          runs.push({ ang, len: accLen });
          acc = pts[i]; accLen = 0;
        }
      }
      const dirs = [];
      runs.forEach(r => { if (r.len > 26) dirs.push(r.ang); });
      const near = (a, t, tol) => { let d = Math.abs(a - t) % 360; if (d > 180) d = 360 - d; return d <= tol; };
      const isE = (a) => near(a, 0, 40) || near(a, 360, 40);
      const isDiag = (a) => near(a, 135, 45);
      // Z: → then ↙ then →
      let zi = -1;
      for (let i = 0; i + 2 < dirs.length + 1; i++) {
        const seq = dirs.slice(i, i + 3);
        if (seq.length === 3 && isE(seq[0]) && isDiag(seq[1]) && isE(seq[2]) && total > 150) { zi = i; break; }
      }
      if (zi >= 0) {
        try {
          if (DECK25.sleepUntil) { deckSetSleep(0); try { deckSleepLabel(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('80-gestures:135', e2); } }
          else { deckSetSleep(deckSleepDefault()); try { deckSleepLabel(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('80-gestures:136', e2); } }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:137', err); }
        return;
      }
      // single straight flick
      if (dirs.length >= 1 && total > 110) {
        const a = dirs[0];
        const allNear = dirs.every(d => near(d, a, 45));
        if (allNear) {
          if (near(a, 0, 45) || near(a, 360, 45)) { try { deckSeekActive(60); } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:145', err); } return; }
          if (near(a, 180, 45)) { try { deckSeekActive(-60); } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:146', err); } return; }
          if (near(a, -90, 45) || near(a, 270, 45)) { try { bumpVolume(activeSlot, 10); } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:147', err); } return; }
          if (near(a, 90, 45)) { try { bumpVolume(activeSlot, -10); } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:148', err); } return; }
        }
      }
      try { deckFlashMsg('Gesture? circle=PiP · Z=sleep · flick=seek/vol'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:151', err); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('80-gestures:152', e); }
  }
  // ——— touch: swipe switches slot, two-finger tap = theater ———
  const deckTouchG = { t1: null, t2: null, moved: false };
  document.addEventListener('touchstart', (e) => {
    try {
      if (!deckGesturesOn()) return;
      const scr = e.target && e.target.closest ? e.target.closest('.screen') : null;
      if (!scr) return;
      if (e.touches.length === 1) {
        const t = e.touches[0];
        deckTouchG.t1 = { x: t.clientX, y: t.clientY, t: Date.now() };
        deckTouchG.moved = false;
      } else if (e.touches.length === 2) {
        deckTouchG.t2 = { t: Date.now(), moved: false };
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:168', err); }
  }, { passive: true, capture: true });
  document.addEventListener('touchmove', (e) => {
    try {
      if (deckTouchG.t1 && e.touches.length === 1) {
        const t = e.touches[0];
        if (Math.abs(t.clientX - deckTouchG.t1.x) + Math.abs(t.clientY - deckTouchG.t1.y) > 10) deckTouchG.moved = true;
      }
      if (deckTouchG.t2 && e.touches.length === 2) {
        for (const t of e.touches) { /* any drift cancels the tap */ }
        deckTouchG.t2.moved = deckTouchG.t2.moved || false;
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:180', err); }
  }, { passive: true, capture: true });
  document.addEventListener('touchend', (e) => {
    try {
      if (!deckGesturesOn()) { deckTouchG.t1 = null; deckTouchG.t2 = null; return; }
      // two-finger tap → theater
      if (deckTouchG.t2 && e.touches.length === 0) {
        const dt = Date.now() - deckTouchG.t2.t;
        deckTouchG.t2 = null; deckTouchG.t1 = null;
        if (dt < 350) { try { toggleTheater(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:189', err); } }
        return;
      }
      if (deckTouchG.t1 && e.touches.length === 0) {
        const s = deckTouchG.t1;
        deckTouchG.t1 = null;
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        const dt = Date.now() - s.t;
        if (dt < 500 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) {
          const n = (typeof layoutCount === 'number') ? layoutCount : 6;
          if (dx < 0) setActiveSlot(Math.min(n - 1, activeSlot + 1));
          else setActiveSlot(Math.max(0, activeSlot - 1));
          try { deckFlashMsg('Slot ' + (activeSlot + 1)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:203', err); }
        }
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('80-gestures:206', err); }
  }, { passive: true, capture: true });
  (function() {
    try {
      deckPaletteExtra.push({ label: 'Gestures on / off…', run: () => deckGesturesSet(!deckGesturesOn()), hay: 'gestures mouse right drag touch swipe theater' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('80-gestures:211', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      gestures: (v) => { if (v !== undefined) deckGesturesSet(!!v); return deckGesturesOn(); },
      gestureRun: (pts) => deckMouseGestureRun(pts),
      paletteLabels: () => { try { return deckPaletteExtra.map(x => x && x.label).filter(Boolean); } catch (e) { return []; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('80-gestures:219', e); }
