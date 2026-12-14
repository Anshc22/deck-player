  // ═══ Skip "Starting soon" ═══
  // A YouTube upcoming video or premiere opens on a waiting slate. When Deck
  // knows the slot is a waiting room (upcoming flag from the status check, or
  // armed by hand), it polls the video and reloads the slot the moment the
  // slate is gone — live or published VOD — so playback starts by itself.
  // Settings ▸ Playback ▸ "Skip 'Starting soon'" (on by default).
  function skipIntroPref() {
    try { return localStorage.getItem('deck_skip_intro') !== '0'; } catch (e) { return true; }
  }
  try {
    deckSettingsToggle({ id: 'setSkipIntro', key: 'deck_skip_intro', def: true, section: 'Playback',
      label: 'Skip “Starting soon”', hint: 'Waiting rooms auto-play when the stream starts.' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:13', e); }
  const SI_ARMED = {};   // si -> { url, since }
  let siStatusStub = null, siCap = null, siTimer = 0;
  function skipIntroArmed(si) { try { const a = SI_ARMED[si]; return (a && a.url) || null; } catch (e) { return null; } }
  function skipIntroArm(si, why) {
    try {
      const s = slots[si];
      if (!s) return false;
      SI_ARMED[si] = { url: s.url, since: Date.now(), why: why || 'manual' };
      return true;
    } catch (e) { return false; }
  }
  function skipIntroDisarm(si) { try { delete SI_ARMED[si]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:25', e); } }
  function skipIntroDoLoad(url, si) {
    if (siCap) { try { siCap.push([url, si]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:27', e); } return; }
    try { loadUrl(url, si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:28', e); }
  }
  // One status check (override map in tests: url -> { live, upcoming }).
  async function skipIntroFetchStatus(url) {
    try {
      if (siStatusStub && Object.prototype.hasOwnProperty.call(siStatusStub, url)) return siStatusStub[url];
      let p = null;
      try { p = parseUrl(String(url || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:35', e); }
      if (!p || p.kind !== 'youtube' || !p.id || !window.deck || !window.deck.ytVideoLive) return null;
      const r = await window.deck.ytVideoLive(p.id);
      if (!r || !r.ok) return null;
      return { live: !!(r.live || r.liveContent), upcoming: !!r.upcoming };
    } catch (e) { return null; }
  }
  // Pure transition for one armed slot; returns what happened.
  async function skipIntroOnStatus(si, st) {
    let armed = null;
    try { armed = SI_ARMED[si]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:45', e); }
    if (!armed) return 'ignore';
    let s = null;
    try { s = slots[si]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:48', e); }
    if (!s || s.url !== armed.url) { skipIntroDisarm(si); return 'gone'; }
    if (!st) return 'wait';
    if (st.live) {
      skipIntroDisarm(si);
      try { errorLine.textContent = 'It started — playing now (slot ' + (si + 1) + ').'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:53', e); }
      skipIntroDoLoad(s.url, si);
      return 'started';
    }
    // Still a waiting room → keep watching. A successful check that is
    // neither live nor upcoming means the slate is gone (e.g. a premiere
    // turned into a regular video): reload so it plays.
    if (st.upcoming) return 'wait';
    skipIntroDisarm(si);
    try { errorLine.textContent = 'It started — playing now (slot ' + (si + 1) + ').'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:62', e); }
    skipIntroDoLoad(s.url, si);
    return 'started';
  }
  async function skipIntroCheckSlot(si) {
    let armed = null;
    try { armed = SI_ARMED[si]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:68', e); }
    if (!armed) return 'ignore';
    if (Date.now() - (armed.since || 0) > 6 * 3600e3) { skipIntroDisarm(si); return 'expired'; }
    const st = await skipIntroFetchStatus(armed.url);
    return skipIntroOnStatus(si, st);
  }
  async function skipIntroCheckNow() {
    const out = {};
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        if (!SI_ARMED[i]) continue;
        try { out[i] = await skipIntroCheckSlot(i); } catch (e) { out[i] = 'error'; }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:81', e); }
    return out;
  }
  function skipIntroKick() {
    try { clearTimeout(siTimer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:85', e); }
    siTimer = setTimeout(() => { skipIntroCheckNow().catch(() => {}); }, 30000);
  }
  // Auto-arm shortly after a YouTube video loads, when it reports upcoming.
  try {
    if (typeof loadUrl === 'function' && !loadUrl._siWrapped) {
      const __siLoadUrl = loadUrl;
      const siWrapped = function(raw, targetSlot) {
        const r = __siLoadUrl.apply(this, arguments);
        try {
          if (!skipIntroPref()) return r;
          const si = typeof targetSlot === 'number' ? targetSlot : activeSlot;
          const s = slots[si];
          let p = null;
          try { p = parseUrl(String(raw || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:99', e); }
          if (!s || !p || p.kind !== 'youtube' || !p.id) return r;
          const token = s;
          setTimeout(async () => {
            try {
              if (slots[si] !== token) return;
              if (SI_ARMED[si]) return;
              const st = await skipIntroFetchStatus(token.url);
              if (slots[si] !== token) return;
              if (st && st.upcoming && !st.live) {
                skipIntroArm(si, 'auto');
                try { errorLine.textContent = 'Starting soon — slot ' + (si + 1) + ' will auto-play when it’s live.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:110', e); }
                skipIntroKick();
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:113', e); }
          }, 5000);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:115', e); }
        return r;
      };
      siWrapped._siWrapped = true;
      loadUrl = siWrapped;
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:121', e); }
  setInterval(() => { try { if (Object.keys(SI_ARMED).length) skipIntroCheckNow().catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:122', e); } }, 45000);
  try {
    deckPaletteExtra.push({ label: 'Watch for it going live (arm this slot)', run: () => {
      const si = activeSlot | 0;
      if (!slots[si]) { try { errorLine.textContent = 'Slot ' + (si + 1) + ' is empty.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:126', e); } return; }
      skipIntroArm(si, 'manual');
      skipIntroKick();
      try { errorLine.textContent = 'Slot ' + (si + 1) + ' will auto-play when it starts.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:129', e); }
    }, hay: 'starting soon waiting room premiere upcoming arm watch auto-play' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:131', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      skipIntroPref: () => skipIntroPref(),
      skipIntroSet: (v) => { try { localStorage.setItem('deck_skip_intro', v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:135', e); } return skipIntroPref(); },
      skipIntroArm: (si, w) => skipIntroArm(si, w), skipIntroDisarm: (si) => skipIntroDisarm(si),
      skipIntroArmed: (si) => skipIntroArmed(si),
      skipIntroOnStatus: (si, st) => skipIntroOnStatus(si, st),
      skipIntroCheckNow: () => skipIntroCheckNow(),
      skipIntroStub: (m) => { siStatusStub = m || null; return true; },
      skipIntroCapture: (on) => { if (on) siCap = []; const out = siCap || []; if (!on) siCap = null; return out; },
      skipIntroTestSlot: (i, o) => { try { slots[i] = o || null; return true; } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('201-skip-intro:144', e); }
