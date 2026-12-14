  // ═══ Auto-director ═══
  // Opt-in: every few seconds the slot with the biggest chat spike (messages
  // since the last look, live or VOD chats) — or, when chat is quiet, the
  // biggest loudness jump on a native player — takes audio focus (it becomes
  // the active slot, so the solo/duck rule follows it). Never switches more
  // often than the minimum gap. Muted slots never win. Requires a solo/duck
  // audio-focus rule, otherwise switching the active slot changes nothing
  // audible. Settings ▸ Playback.
  function directorOn() { try { return localStorage.getItem('deck_auto_director') === '1'; } catch (e) { return false; } }
  function directorGapSec() {
    try {
      const v = parseInt(localStorage.getItem('deck_director_gap') || '30', 10);
      return isFinite(v) && v >= 0 ? Math.min(v, 600) : 30;
    } catch (e) { return 30; }
  }
  try {
    deckSettingsToggle({ id: 'setAutoDirector', key: 'deck_auto_director', def: false, section: 'Playback',
      label: 'Auto-director', hint: 'Move audio focus to the liveliest slot (needs a solo/duck rule).' });
    deckSettingsSelect({ id: 'setDirectorGap', key: 'deck_director_gap', def: '30', section: 'Playback',
      label: 'Auto-director minimum gap', hint: 'Shortest time between switches.',
      options: [['15', '15 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['120', '2 minutes']] });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:22', e); }
  const DIR = { chatBase: {}, loudBase: {}, last: 0, lastInfo: null, loudStub: null };
  function directorMsgCount(si) {
    let n = 0;
    try { const st = (typeof DECK_LC !== 'undefined' && DECK_LC) ? DECK_LC[si] : null; if (st && st.msgs) n += st.msgs.length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:26', e); }
    try { const st = (typeof vodChatState !== 'undefined') ? vodChatState[si] : null; if (st && st.msgs) n += st.msgs.length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:27', e); }
    return n;
  }
  function directorChatDelta(si) {
    const n = directorMsgCount(si);
    const base = DIR.chatBase[si] == null ? n : DIR.chatBase[si];
    DIR.chatBase[si] = n;
    return Math.max(0, n - base);
  }
  function directorRms(si) {
    try {
      if (DIR.loudStub && Object.prototype.hasOwnProperty.call(DIR.loudStub, si)) return DIR.loudStub[si];
      const nd = (typeof deckAudioNodes !== 'undefined' && deckAudioNodes) ? deckAudioNodes[si] : null;
      const an = nd && nd.analyser;
      if (!an || typeof an.getByteTimeDomainData !== 'function') return null;
      const buf = new Uint8Array(an.fftSize || 256);
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
      return Math.sqrt(sum / buf.length);
    } catch (e) { return null; }
  }
  function directorLoudJump(si) {
    const rms = directorRms(si);
    if (rms == null) return -1;
    const base = DIR.loudBase[si] == null ? rms : DIR.loudBase[si];
    DIR.loudBase[si] = base * 0.7 + rms * 0.3;
    return rms - base;
  }
  function directorEligible(si) {
    try {
      const s = slots[si];
      if (!s || s.muted) return false;
      return true;
    } catch (e) { return false; }
  }
  // Pure choice (baselines still advance). Returns { si, reason, chat, jump }.
  function directorPick() {
    let best = null, bestJump = null;
    try {
      for (let si = 0; si < MAX_SLOTS; si++) {
        if (!directorEligible(si)) continue;
        const c = directorChatDelta(si);
        if (c >= 3 && (!best || c > best.chat)) best = { si, reason: 'chat', chat: c, jump: 0 };
        const j = directorLoudJump(si);
        if (j > 0.12 && (!bestJump || j > bestJump.jump)) bestJump = { si, reason: 'loud', chat: c, jump: j };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:74', e); }
    if (best) return best;
    return bestJump;
  }
  function directorTick() {
    try {
      if (!directorOn()) return 'off';
      if (typeof deckAudioFocus === 'function' && deckAudioFocus() === 'off') return 'no-rule';
      const p = directorPick();
      if (!p) return 'quiet';
      DIR.lastInfo = p;
      const cur = (typeof activeSlot === 'number' ? activeSlot : 0);
      if (p.si === cur) return 'hold';
      const now = Date.now();
      if (now - DIR.last < directorGapSec() * 1000) return 'gap';
      DIR.last = now;
      try { setActiveSlot(p.si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:90', e); }
      try { errorLine.textContent = 'Auto-director: slot ' + (p.si + 1) + ' takes audio focus (' + (p.reason === 'chat' ? p.chat + ' new chat messages' : 'loudness jump') + ').'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:91', e); }
      return 'switched';
    } catch (e) { return 'error'; }
  }
  setInterval(() => { try { if (directorOn()) directorTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:95', e); } }, 5000);
  try {
    deckPaletteExtra.push({ label: 'Auto-director on/off', run: () => {
      try { localStorage.setItem('deck_auto_director', directorOn() ? '0' : '1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:98', e); }
      try { errorLine.textContent = 'Auto-director ' + (directorOn() ? 'on (needs a solo/duck rule)' : 'off') + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:99', e); }
    }, hay: 'auto director audio focus liveliest chat loudness switch' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:101', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      directorOn: () => directorOn(), directorSet: (v) => { try { localStorage.setItem('deck_auto_director', v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:104', e); } return directorOn(); },
      directorGap: () => directorGapSec(), directorSetGap: (s) => { try { localStorage.setItem('deck_director_gap', String(s)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:105', e); } return directorGapSec(); },
      directorPick: () => directorPick(), directorTick: () => directorTick(), directorLast: () => DIR.lastInfo,
      directorActive: () => { try { return activeSlot; } catch (e) { return -1; } },
      directorSetActive: (si) => { try { setActiveSlot(si); return true; } catch (e) { return false; } },
      directorSetLast: (ts) => { DIR.last = ts; return true; },
      directorSeedLoud: (m) => { DIR.loudStub = m || null; return true; },
      directorReset: () => { DIR.chatBase = {}; DIR.loudBase = {}; DIR.last = 0; DIR.lastInfo = null; return true; },
      directorTestSlot: (i, o) => { try { slots[i] = o || null; return true; } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('202-auto-director:114', e); }
