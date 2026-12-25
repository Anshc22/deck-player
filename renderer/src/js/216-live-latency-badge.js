  // ═══ Live latency + Go live ═══
  // How far each live slot is behind the broadcaster (same measurement as
  // Live latency ▸ align) and behind its own live edge (paused, buffered,
  // seeked back). Shown in the slot's Stats card (217) with a Go live button;
  // also right-click / palette / shortcut "Go live". Alignment mode and a
  // timeshifting DVR slot keep their own pills.
  const LLB = { timer: 0, info: {} };
  function llbOn() { try { return localStorage.getItem('deck_lat_badge') !== '0'; } catch (e) { return true; } }
  // Seconds between where the player is and the newest moment it could
  // play (null when the player can't tell: Twitch / Kick embeds).
  function llbEdgeGap(i) {
    try {
      const m = pbMedia(i);
      if (m && m.tagName === 'VIDEO' && !isFinite(m.duration)) {
        const h = m._deckHls;
        let edge = null;
        if (h && isFinite(h.liveSyncPosition) && h.liveSyncPosition > 0) edge = h.liveSyncPosition;
        else if (m.seekable && m.seekable.length) edge = m.seekable.end(m.seekable.length - 1) - 3;
        if (edge != null) return Math.max(0, edge - (m.currentTime || 0));
      }
      const yf = pbYtFrame(i);
      if (yf) {
        const y = PB.yt[i] || {};
        if (typeof y.t === 'number' && y.dur > 0 && y.dur >= y.t) return Math.max(0, y.dur - y.t - 1);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:gap', e); }
    return null;
  }
  function llbTone(lat) { return lat <= 6 ? 'ok' : lat <= 15 ? 'warn' : 'bad'; }
  // "4.2 s", "57m 02s", "1h 05m": a delay of minutes must not read as 3422.4 s.
  function llbDur(sec) {
    if (sec == null || !isFinite(sec)) return '—';
    if (sec < 60) return sec.toFixed(1) + ' s';
    const s = Math.round(sec);
    if (s < 3600) return Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's';
    return Math.floor(s / 3600) + 'h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + 'm';
  }
  // Measures only: the numbers show in the slot's Stats card (217), the
  // right-click "Go live" row and the palette — no floating pill of its own.
  function llbTick() {
    const on = llbOn();
    for (let i = 0; i < MAX_SLOTS; i++) {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr) continue;
      const old = fr.querySelector(':scope > .llb-pill');
      if (old) old.remove();
      let e = null;
      try {
        if (on && !LAT.on && i < layoutCount && slots[i] && !(typeof dvrBehind === 'function' && dvrBehind(i) > 5)) e = latMeasure(i);
      } catch (err) { e = null; }
      if (!e) { delete LLB.info[i]; continue; }
      const gap = llbEdgeGap(i);
      const behind = gap != null && gap > 4;
      LLB.info[i] = { lat: e.lat, src: e.src, gap, behind, tone: llbTone(e.lat) };
    }
    try { if (typeof scPaint === 'function') scPaint(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:card', err); }
  }
  // Jump the slot to its live edge: DVR first (it tracks its own state),
  // native HLS / YouTube by seeking, embeds without a seek API by reloading.
  function llbGoLive(i) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    if (!pbLive(i)) { errorLine.textContent = 'Slot ' + (i + 1) + ' is not live.'; return false; }
    try { if (typeof dvrBehind === 'function' && dvrBehind(i) > 2 && typeof dvrLive === 'function') return dvrLive(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:dvr', e); }
    try {
      const m = pbMedia(i);
      if (m && m.tagName === 'VIDEO' && !isFinite(m.duration)) {
        const h = m._deckHls;
        let edge = null;
        if (h && isFinite(h.liveSyncPosition) && h.liveSyncPosition > 0) edge = h.liveSyncPosition;
        else if (m.seekable && m.seekable.length) edge = m.seekable.end(m.seekable.length - 1) - 1.5;
        if (edge != null) m.currentTime = Math.max(0, edge);
        m.playbackRate = 1;
        const pr = m.play(); if (pr && pr.catch) pr.catch(() => {});
        s.userPaused = false;
      } else if (pbYtFrame(i)) {
        const f = pbYtFrame(i), y = PB.yt[i] || {};
        s.speed = 1; applySlotSpeed(i);
        pbYtCmd(f, 'seekTo', [y.dur > 0 ? y.dur + 30 : 1e7, true]);
        pbYtCmd(f, 'setPlaybackRate', [1]);
        pbYtCmd(f, 'playVideo');
        s.userPaused = false;
      } else {
        // Twitch / Kick embeds: a fresh load starts at the live edge.
        loadUrl(s.url, i);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:go', e); errorLine.textContent = 'Could not jump to live in slot ' + (i + 1) + '.'; return false; }
    errorLine.textContent = 'Slot ' + (i + 1) + ': back at the live edge.';
    setTimeout(() => { try { llbTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:retick', e); } }, 900);
    return true;
  }
  function llbSet(on) {
    try { localStorage.setItem('deck_lat_badge', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:set', e); }
    llbTick();
    errorLine.textContent = on ? 'Live latency shows in slot Stats.' : 'Live latency hidden from slot Stats.';
    return on;
  }
  try { LLB.timer = setInterval(() => { try { llbTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:tick', e); } }, 2000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:timer', e); }

  // Settings row (Playback ▸ Player & audio section), palette, shortcut, menu.
  (function llbRows() {
    try {
      const anchor = document.getElementById('setSkipIntro') || document.getElementById('setAudioFollow');
      const row = anchor && anchor.closest('.row');
      if (!row || document.getElementById('setLatBadge')) return;
      const r = document.createElement('div');
      r.className = 'row';
      r.innerHTML = '<label for="setLatBadge">Live latency in slot Stats <small class="set-hint">With a slot’s Stats on: how far a live stream is behind the broadcaster, and a Go live button when it has fallen behind.</small></label><input type="checkbox" id="setLatBadge">';
      row.insertAdjacentElement('afterend', r);
      const sync = () => { try { document.getElementById('setLatBadge').checked = llbOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:sync', e); } };
      sync();
      settingsBtn.addEventListener('click', () => setTimeout(sync, 0));
      deckSettingsOnCommit(document.getElementById('settingsSave'), () => {
        try { const v = document.getElementById('setLatBadge').checked; if (v !== llbOn()) llbSet(v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:save', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:rows', e); }
  })();
  try {
    deckPaletteExtra.push(
      { label: 'Go live (active slot)', run: () => llbGoLive(activeSlot), hay: 'go live edge jump latest now catch up behind' },
      { label: 'Live latency in slot Stats on / off', run: () => llbSet(!llbOn()), hay: 'latency delay badge behind live seconds stats' }
    );
    if (!DECK_SC.defs.some(x => x.id === 'go-live')) DECK_SC.defs.push({ id: 'go-live', label: 'Go live (jump to the live edge)', def: 'alt+shift+l' });
    deckRebuildShortcutIndex();
    const __runLlb = deckRunAction;
    deckRunAction = function(id) {
      if (id === 'go-live') { llbGoLive(activeSlot); return true; }
      return __runLlb.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:palette', e); }
  // Right-click on a live slot: "Go live", with how far behind it is.
  try {
    const __ctxOpenLlb = deckCtxOpen;
    deckCtxOpen = function(x, y, tg) {
      const r = __ctxOpenLlb.apply(this, arguments);
      try {
        const m = deckCtxEl, i = tg && tg.slot;
        if (m && typeof i === 'number' && slots[i] && pbLive(i) && !m.querySelector('.ctx-golive')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctx-item ctx-golive';
          b.innerHTML = deckIcon('live') + '<span>Go live</span>';
          const inf = LLB.info[i];
          if (inf) { const em = document.createElement('em'); em.textContent = inf.behind && inf.gap != null ? '−' + llbDur(inf.gap) : llbDur(inf.lat); b.appendChild(em); }
          b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); llbGoLive(i); });
          // Right after Reload, with the other slot actions.
          const reload = Array.from(m.querySelectorAll(':scope > .ctx-item')).find(el => /^Reload slot/.test(el.textContent));
          if (reload) reload.insertAdjacentElement('afterend', b); else m.appendChild(b);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:ctx', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:ctx-wrap', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      llbInfo: () => JSON.parse(JSON.stringify(LLB.info)),
      llbTick: () => { llbTick(); return JSON.parse(JSON.stringify(LLB.info)); },
      goLive: (i) => llbGoLive(i)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('216-live-latency-badge:qa', e); }
