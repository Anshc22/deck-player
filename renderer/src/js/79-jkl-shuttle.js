  // ═══ JKL shuttle ═══
  // Single J/L/K stay on the remappable shortcuts system (seek ∓Xs, play /
  // pause). This layer adds, in the capture phase so the single-press seek
  // does not also fire: double-tap J/L within 700ms steps the 0.5x–2x speed
  // ladder down/up, Shift+J/L seeks ∓60s. Live embeds stay player-controlled.
  const deckJkl = { lastJ: 0, lastL: 0 };
  function jklSpeedStep(dir) {
    try {
      const cur = (typeof slotSpeed === 'function') ? slotSpeed(activeSlot) : 1;
      let yt = true;
      try { const k = (slots[activeSlot] && slots[activeSlot].parsed || {}).kind || ''; yt = (k === 'youtube' || k === 'youtube-channel'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('79-jkl-shuttle:11', e); }
      const ladder = yt ? [0.5, 1, 1.5, 2] : [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
      let next;
      if (dir < 0) {
        next = ladder.filter(r => r < cur - 0.01).pop();
        if (next == null) next = 0.5;
      } else {
        next = ladder.find(r => r > cur + 0.01);
        if (next == null) next = 2;
      }
      return deckSpeedActive(next - cur);
    } catch (e) { return false; }
  }
  window.addEventListener('keydown', (e) => {
    try {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
      const k = String(e.key || '').toLowerCase();
      if (k !== 'j' && k !== 'l') return;
      const now = Date.now();
      if (e.shiftKey) {
        // Shift+J/L: long seek instead of the normal short one.
        e.preventDefault();
        e.stopPropagation();
        try { deckSeekActive(k === 'j' ? -60 : 60); } catch (err) { if (typeof deckWarn === 'function') deckWarn('79-jkl-shuttle:36', err); }
        deckJkl.lastJ = 0; deckJkl.lastL = 0;
        return;
      }
      const last = k === 'j' ? deckJkl.lastJ : deckJkl.lastL;
      if (now - last < 700) {
        // Double-tap: shuttle the speed ladder, swallow the second seek.
        e.preventDefault();
        e.stopPropagation();
        deckJkl.lastJ = 0; deckJkl.lastL = 0;
        jklSpeedStep(k === 'j' ? -1 : 1);
        return;
      }
      if (k === 'j') deckJkl.lastJ = now; else deckJkl.lastL = now;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('79-jkl-shuttle:50', e); }
  }, true);
  try {
    Object.assign(window.__deck25, {
      shuttleSpeed: (dir) => jklSpeedStep(dir < 0 ? -1 : 1),
      shuttleSeek: (d) => { try { return deckSeekActive(d); } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('79-jkl-shuttle:57', e); }
