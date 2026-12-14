  // ═══ Sleep long-paused slots (memory) ═══
  // A paused slot still holds its whole player — an embedded YouTube or
  // Twitch page is 250–350 MB. After the chosen time paused, the player is
  // released and the slot shows a poster; one click resumes at the same spot.
  // Live streams and slots that never started are never put to sleep.
  const SLP = { since: {}, asleep: {} };
  function slpMin() { const v = parseInt(pbGet('deck_slot_sleep_min', '20'), 10); return isFinite(v) && v > 0 ? v : 0; }
  function slpEligible(i, manual) {
    const s = slots[i];
    if (!s || !s.parsed) return false;
    const k = s.parsed.kind || '';
    if (k === 'website') return !!(s.url && s.url !== 'about:blank');
    if (k === 'youtube-channel' || !/^(youtube|twitch-vod|kick-vod|local|direct|file)/.test(k)) return false;
    try { if (pbLive(i)) return false; } catch (e) { return false; }
    return true;
  }
  function slpThumb(s) {
    try {
      if (s.parsed.kind === 'youtube' && s.parsed.id) return 'https://i.ytimg.com/vi/' + encodeURIComponent(s.parsed.id) + '/hqdefault.jpg';
      if (s.parsed.kind === 'website' && typeof deckWebsiteIconSrc === 'function') return deckWebsiteIconSrc(s.url);
      if (s.thumb) return String(s.thumb);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:20', e); }
    return '';
  }
  function slpSleep(i, t) {
    const s = slots[i];
    if (!s) return;
    try { saveResumeForSlot(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:26', e); }
    try { destroySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:27', e); }
    SLP.asleep[i] = { url: s.url, t: Math.max(0, Math.floor(t || 0)) };
    delete SLP.since[i];
    const th = slpThumb(s);
    screens[i].innerHTML = '<div class="slot-sleep">' + (th ? '<img loading="lazy" alt="" src="' + escHtml(th) + '" data-remove-on-error="1">' : '') +
      '<button type="button" class="slot-sleep-btn">' + deckIcon('play') + '<span>Resume' + (t > 5 ? ' at ' + fmtTime(t) : '') + '</span></button>' +
      '<em>Asleep to save memory</em></div>';
    screens[i].querySelector('.slot-sleep-btn').addEventListener('click', (e) => { e.stopPropagation(); slpWake(i); });
    try { setHealth(i, null); } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:35', e); }
  }
  function slpWake(i) {
    const a = SLP.asleep[i];
    delete SLP.asleep[i];
    delete SLP.since[i];
    const s = slots[i];
    if (!a || !s || s.url !== a.url) return;
    try { if ((s.parsed.kind === 'youtube') && a.t > 5) s.parsed._resumeStart = a.t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:43', e); }
    try { rebuildSlotMedia(i); } catch (e) { try { renderSlot(i); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:44', e2); } }
    try { delete s.parsed._resumeStart; } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:45', e); }
    try { errorLine.textContent = 'Slot ' + (i + 1) + ' woke up' + (a.t > 5 ? ' at ' + fmtTime(a.t) : '') + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:46', e); }
  }
  function slpTick() {
    const min = slpMin();
    const now = Date.now();
    for (let i = 0; i < MAX_SLOTS; i++) {
      // Rebuilt / replaced / closed elsewhere: no longer asleep.
      if (SLP.asleep[i] && (!slots[i] || slots[i].url !== SLP.asleep[i].url || !screens[i].querySelector('.slot-sleep'))) delete SLP.asleep[i];
      if (SLP.asleep[i] || !min || i >= layoutCount || !slpEligible(i)) { delete SLP.since[i]; continue; }
      if (slots[i]?.parsed?.kind === 'website') {
        const wb = screens[i]?.querySelector('webview[data-website]');
        let audible = false;
        try { audible = !!(wb && typeof wb.isCurrentlyAudible === 'function' && wb.isCurrentlyAudible()); } catch (_) {}
        const focused = i === activeSlot && document.hasFocus() && !!frames[i]?.contains(document.activeElement);
        if (audible || focused) { delete SLP.since[i]; continue; }
        if (!SLP.since[i]) { SLP.since[i] = now; continue; }
        if (now - SLP.since[i] >= min * 60000) slpSleep(i, 0);
        continue;
      }
      let pos = null;
      try { pos = pbPos(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:56', e); }
      if (!pos || !pos.paused || !(pos.t > 3)) { delete SLP.since[i]; continue; }
      if (!SLP.since[i]) { SLP.since[i] = now; continue; }
      if (now - SLP.since[i] >= min * 60000) slpSleep(i, pos.t);
    }
  }
  setInterval(() => { try { slpTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:62', e); } }, 30000);
  (function() {
    const sel = document.getElementById('setSlotSleep');
    if (!sel) return;
    sel.value = String(slpMin());
    sel.addEventListener('change', () => { pbPut('deck_slot_sleep_min', sel.value); SLP.since = {}; });
  })();
  try {
    deckPaletteExtra.push(
      { label: 'Wake all sleeping slots', run: () => { Object.keys(SLP.asleep).forEach(k => slpWake(+k)); }, hay: 'sleep resume memory hibernate' },
      { label: 'Put paused / idle slots to sleep now (free memory)', run: () => { let n = 0; for (let i = 0; i < layoutCount; i++) { if (SLP.asleep[i] || !slpEligible(i, true)) continue; if (slots[i]?.parsed?.kind === 'website') { slpSleep(i, 0); n++; continue; } const p = pbPos(i); if (p && p.paused && p.t > 3) { slpSleep(i, p.t); n++; } } errorLine.textContent = n ? 'Put ' + n + ' slot' + (n === 1 ? '' : 's') + ' to sleep.' : 'No paused video or browser tab to put to sleep (live streams never sleep).'; }, hay: 'sleep memory ram hibernate free website browser' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:74', e); }
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { slotSleep: (i) => { const p = pbPos(i); slpSleep(i, p ? p.t : 0); }, slotSleepNow: (i) => { const p = pbPos(i); slpSleep(i, p ? p.t : 0); }, slotWake: (i) => slpWake(i), slotAsleep: () => Object.keys(SLP.asleep).map(Number) }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('101-slot-sleep:75', e); }
