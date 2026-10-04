  // ═══ Live DVR ═══
  // Pause and rewind live streams mid-show, then catch up at >1x or jump
  // straight back to the live edge. Timeshift state lives per slot and dies
  // with the slot (released on close / load).
  //   • Native live players (<video> with an open-ended seekable buffer,
  //     e.g. native YouTube live, direct HLS): exact — pause/resume/seek
  //     on the element, behind-live read from the seekable end.
  //   • YouTube live embeds: pause/resume/rate/seek through the iframe API;
  //     behind-live tracked against the wall clock from the pause moment.
  //   • Twitch / Kick live embeds expose no player API to us: Deck cannot
  //     pause or seek them, so DVR says so instead of pretending.
  const DVR = { st: {}, catchRate: 1.25 };
  const dvrGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const dvrPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) {} };
  DVR.catchRate = parseFloat(dvrGet('deck_dvr_rate', '1.25')) || 1.25;
  function dvrVideo(i) {
    try { return screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video')); } catch (e) { return null; }
  }
  function dvrYtFrame(i) {
    try { return screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]'); } catch (e) { return null; }
  }
  function dvrYtCmd(i, func, args) {
    try {
      const f = dvrYtFrame(i);
      if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*');
      return !!f;
    } catch (e) { return false; }
  }
  function dvrIsYtLive(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return false;
      const k = s.parsed.kind || '';
      if (k !== 'youtube' && k !== 'youtube-channel') return false;
      if (typeof deckYtSlotLive === 'function' && deckYtSlotLive(s)) return true;
    } catch (e) {}
    try { if (slots[i] && liveStatus[slots[i].url] === 'on') return true; } catch (e) {}
    return false;
  }
  // Slot supports DVR, and how: 'native' | 'youtube' | null.
  function dvrKind(i) {
    try {
      const s = slots[i];
      if (!s || !s.url) return null;
      const v = dvrVideo(i);
      if (v && v.duration != null && !isFinite(v.duration)) return 'native';
      if (dvrYtFrame(i) && dvrIsYtLive(i)) return 'youtube';
      if (v && dvrIsYtLive(i)) return 'native';
    } catch (e) {}
    return null;
  }
  // Pure behind-live math (tested): seconds behind the live edge at nowMs.
  function dvrBehindCalc(st, nowMs) {
    if (!st) return 0;
    if (!st.resumed) return Math.max(0, (nowMs - st.w0) / 1000);
    const b = st.resumed.behind1 - (st.resumed.rate - 1) * (nowMs - st.resumed.w1) / 1000;
    return Math.max(0, b);
  }
  function dvrSt(i) {
    const s = slots[i];
    const st = DVR.st[i];
    if (!st || !s || st.url !== s.url) { delete DVR.st[i]; return null; }
    return st;
  }
  function dvrBehind(i, nowMs) {
    const st = dvrSt(i);
    if (!st) return 0;
    // Native exact reading wins when available.
    try {
      const v = dvrVideo(i);
      if (v && v.seekable && v.seekable.length && isFinite(v.currentTime)) {
        const end = v.seekable.end(v.seekable.length - 1);
        if (isFinite(end)) return Math.max(0, end - v.currentTime);
      }
    } catch (e) {}
    return dvrBehindCalc(st, nowMs || Date.now());
  }
  function dvrPause(i) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    const kind = dvrKind(i);
    if (!kind) { errorLine.textContent = 'DVR needs a live stream here (YouTube live or a native live player) — Twitch / Kick live embeds expose no pause API.'; return false; }
    if (dvrSt(i) && !dvrSt(i).resumed) { errorLine.textContent = 'Slot ' + (i + 1) + ' is already timeshifting (' + Math.round(dvrBehind(i)) + 's behind live).'; return true; }
    const now = Date.now();
    if (kind === 'native') {
      const v = dvrVideo(i);
      try { v.pause(); } catch (e) {}
      DVR.st[i] = { url: s.url, kind, v0: v.currentTime || 0, w0: now, resumed: null };
    } else {
      dvrYtCmd(i, 'pauseVideo');
      let v0 = 0;
      try { v0 = (typeof s.ytTime === 'number' && isFinite(s.ytTime)) ? s.ytTime : 0; } catch (e) {}
      DVR.st[i] = { url: s.url, kind, v0, w0: now, resumed: null };
      try { s._dvrPaused = true; } catch (e) {}
    }
    errorLine.textContent = 'Slot ' + (i + 1) + ': timeshifting — resume to play delayed, or jump straight back to live.';
    try { dvrPaint(); } catch (e) {}
    return true;
  }
  function dvrResume(i, rate) {
    if (typeof i !== 'number') i = activeSlot;
    const st = dvrSt(i);
    const s = slots[i];
    if (!s) return false;
    const r = rate || DVR.catchRate;
    const now = Date.now();
    if (st && !st.resumed) {
      st.resumed = { w1: now, behind1: (now - st.w0) / 1000, rate: r };
    } else if (!st) {
      const kind = dvrKind(i);
      if (!kind) return false;
      DVR.st[i] = { url: s.url, kind, v0: 0, w0: now, resumed: { w1: now, behind1: 0, rate: r } };
    }
    if (st && st.kind === 'native') {
      const v = dvrVideo(i);
      try { if (v) { v.playbackRate = r; const p = v.play(); if (p && p.catch) p.catch(() => {}); } } catch (e) {}
    } else {
      dvrYtCmd(i, 'playVideo');
      if (r !== 1) dvrYtCmd(i, 'setPlaybackRate', [r]);
      try { s._dvrPaused = false; } catch (e) {}
    }
    const b = Math.round(dvrBehind(i, now));
    errorLine.textContent = b > 2 ? ('Slot ' + (i + 1) + ': resuming ' + b + 's behind live at ' + r + '×.') : ('Slot ' + (i + 1) + ': resuming at the live edge.');
    try { dvrPaint(); } catch (e) {}
    return true;
  }
  function dvrLive(i) {
    if (typeof i !== 'number') i = activeSlot;
    const st = dvrSt(i);
    const s = slots[i];
    if (!s) return false;
    const now = Date.now();
    if (st && st.kind === 'native') {
      const v = dvrVideo(i);
      try {
        if (v && v.seekable && v.seekable.length) v.currentTime = Math.max(0, v.seekable.end(v.seekable.length - 1) - 0.5);
        v.playbackRate = 1;
        const p = v.play(); if (p && p.catch) p.catch(() => {});
      } catch (e) {}
    } else if ((st && st.kind === 'youtube') || dvrYtFrame(i)) {
      const edge = st ? (st.v0 + (now - st.w0) / 1000) : null;
      if (edge != null && edge > 0) dvrYtCmd(i, 'seekTo', [edge, true]);
      else dvrYtCmd(i, 'seekTo', [1e7, true]);
      dvrYtCmd(i, 'setPlaybackRate', [1]);
      dvrYtCmd(i, 'playVideo');
      try { s._dvrPaused = false; } catch (e) {}
    } else { errorLine.textContent = 'Nothing timeshifted in slot ' + (i + 1) + '.'; return false; }
    delete DVR.st[i];
    errorLine.textContent = 'Slot ' + (i + 1) + ': back at the live edge.';
    try { dvrPaint(); } catch (e) {}
    return true;
  }
  // −Xs · LIVE pill on timeshifting slots (click = jump to live).
  function dvrPaint() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const fr = frames[i];
        if (!fr) continue;
        const b = dvrBehind(i);
        let pill = fr.querySelector('.dvr-pill');
        if (b > 5) {
          if (!pill) {
            pill = document.createElement('button');
            pill.type = 'button'; pill.className = 'dvr-pill';
            pill.title = 'Behind live — click to jump to the live edge';
            pill.addEventListener('click', (e) => { e.stopPropagation(); dvrLive(i); });
            fr.appendChild(pill);
          }
          const txt = '−' + Math.round(b) + 's · LIVE';
          if (pill.textContent !== txt) pill.textContent = txt;
        } else if (pill) pill.remove();
      }
    } catch (e) {}
  }
  // Native auto-arm: a live native player paused outside DVR (or resumed)
  // is picked up here; catch-up completion restores 1x.
  setInterval(() => {
    try {
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url || s.private) continue;
        const v = dvrVideo(i);
        if (!v || v.duration == null || isFinite(v.duration)) { if (DVR.st[i] && DVR.st[i].kind === 'native') delete DVR.st[i]; continue; }
        const st = DVR.st[i] && DVR.st[i].url === s.url ? DVR.st[i] : null;
        if (v.paused && !v.ended && !st) {
          DVR.st[i] = { url: s.url, kind: 'native', v0: v.currentTime || 0, w0: Date.now(), resumed: null };
        } else if (!v.paused && st && !st.resumed) {
          st.resumed = { w1: Date.now(), behind1: 0, rate: v.playbackRate || 1 };
          try {
            const end = v.seekable && v.seekable.length ? v.seekable.end(v.seekable.length - 1) : null;
            if (end != null && isFinite(end)) st.resumed.behind1 = Math.max(0, end - v.currentTime);
          } catch (e) {}
        }
        if (st && st.resumed && dvrBehind(i) < 2) {
          try { if (v && v.playbackRate !== 1) v.playbackRate = 1; } catch (e) {}
          delete DVR.st[i];
        }
      }
      dvrPaint();
    } catch (e) {}
  }, 2000);

  // ——— Menu, palette, shortcuts, /dvr ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#dvrBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'dvrBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'DVR: pause / resume live…'; b.addEventListener('click', () => dvrPause(activeSlot)); menu.appendChild(b);
      }
      [
        { label: 'DVR: pause live (start timeshifting)…', run: () => dvrPause(activeSlot), hay: 'dvr pause timeshift live delay' },
        { label: 'DVR: resume behind live…', run: () => dvrResume(activeSlot), hay: 'dvr resume catch up behind' },
        { label: 'DVR: jump back to the live edge', run: () => dvrLive(activeSlot), hay: 'dvr live edge jump now' },
        { label: 'DVR catch-up rate: cycle 1.25 / 1.5 / 2', run: () => {
          DVR.catchRate = DVR.catchRate >= 2 ? 1.25 : (DVR.catchRate >= 1.5 ? 2 : 1.5);
          dvrPut('deck_dvr_rate', String(DVR.catchRate));
          errorLine.textContent = 'DVR catch-up rate: ' + DVR.catchRate + '×.';
        }, hay: 'dvr rate speed catch up' }
      ].forEach(x => deckPaletteExtra.push(x));
      if (!DECK_SC.defs.some(x => x.id === 'dvr-pause')) DECK_SC.defs.push(
        { id: 'dvr-pause', label: 'DVR: pause live (timeshift)', def: '' },
        { id: 'dvr-resume', label: 'DVR: resume behind live', def: '' },
        { id: 'dvr-live', label: 'DVR: jump to live edge', def: '' });
      deckRebuildShortcutIndex();
      const __runDvr = deckRunAction;
      deckRunAction = function(id) {
        if (id === 'dvr-pause') { dvrPause(activeSlot); return true; }
        if (id === 'dvr-resume') { dvrResume(activeSlot); return true; }
        if (id === 'dvr-live') { dvrLive(activeSlot); return true; }
        return __runDvr.apply(this, arguments);
      };
    } catch (e) {}
  })();
  try {
    Object.assign(window.__deck25, {
      dvrBehindCalc: (st, now) => dvrBehindCalc(st, now),
      dvrKind: (i) => dvrKind(i),
      dvrPause: (i) => dvrPause(i), dvrResume: (i, r) => dvrResume(i, r), dvrLive: (i) => dvrLive(i),
      dvrBehind: (i) => dvrBehind(i),
      dvrRate: (v) => { if (v !== undefined) { DVR.catchRate = v; dvrPut('deck_dvr_rate', String(v)); } return DVR.catchRate; },
      dvrState: (i) => { const st = dvrSt(i); return st ? { kind: st.kind, resumed: !!st.resumed } : null; }
    });
  } catch (e) {}
