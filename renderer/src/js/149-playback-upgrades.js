  // ═══ Playback upgrades batch ═══
  // Channel presets (volume / mute / speed-note / chat-open per channel),
  // frame-step everywhere, per-slot sleep timers, EQ content presets,
  // auto-fallback when an embed dies, Kick VOD parity (speed memory +
  // spike chapters), AI-named spike chapters for Twitch/Kick VODs.
  // (Channel speed defaults already live in the slot popup — presets defer.)
  function deckCpKey(url) {
    try {
      if (typeof deckChannelOf === 'function') {
        const c = deckChannelOf(url);
        if (c && c.channel) return (c.platform || 'web') + ':' + String(c.channel).toLowerCase().replace(/^@/, '');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:13', e); }
    try {
      const p = parseUrl(String(url || ''));
      if (p && p.kind && (p.channel || p.channelId || p.handle)) return p.kind + ':' + String(p.channel || p.channelId || p.handle).toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:17', e); }
    return null;
  }
  function deckCpAll() { try { return JSON.parse(localStorage.getItem('deck_chan_preset_v1') || '{}') || {}; } catch (e) { return {}; } }
  function deckCpGet(k) { try { return deckCpAll()[k] || null; } catch (e) { return null; } }
  function deckCpPut(k, patch) {
    try {
      const m = deckCpAll();
      m[k] = Object.assign({}, m[k] || {}, patch || {});
      localStorage.setItem('deck_chan_preset_v1', JSON.stringify(m));
      return true;
    } catch (e) { return false; }
  }
  function deckCpForget(k) {
    try {
      const m = deckCpAll();
      if (m[k]) { delete m[k]; localStorage.setItem('deck_chan_preset_v1', JSON.stringify(m)); return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:34', e); }
    return false;
  }
  function deckCpVol(i) {
    try {
      const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
      return sl ? Math.max(0, Math.min(100, parseInt(sl.value, 10) || 0)) : null;
    } catch (e) { return null; }
  }
  function deckCpSetVol(i, v) {
    try {
      const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
      if (!sl) return false;
      sl.value = String(Math.max(0, Math.min(100, Math.round(v))));
      sl.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    } catch (e) { return false; }
  }
  function deckCpSaveActive() {
    try {
      const s = slots[activeSlot];
      if (!s || !s.url) { errorLine.textContent = 'Active slot is empty.'; return false; }
      const k = deckCpKey(s.url);
      if (!k) { errorLine.textContent = 'No channel on this URL to remember.'; return false; }
      const spd = (typeof slotSpeed === 'function') ? slotSpeed(activeSlot) : null;
      deckCpPut(k, { vol: deckCpVol(activeSlot), muted: !!s.muted, speedNote: spd, chat: !!(typeof chatVisible !== 'undefined' ? chatVisible : true) });
      errorLine.textContent = 'Remembered ' + k + ' (volume, mute, chat). Speed keeps its own channel default in slot ⚙.';
      return true;
    } catch (e) { return false; }
  }
  try {

    deckHook('loadUrl', '149-playback-upgrades-__loadUrlCp', function(next, args) { const __loadUrlCp = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
      const r = await __loadUrlCp.apply(this, arguments);
      try {
        const i = (typeof targetSlot === 'number') ? targetSlot : activeSlot;
        const s = slots[i];
        const p = (s && s.url) ? deckCpGet(deckCpKey(s.url)) : null;
        if (p && s) {
          if (typeof ptResolve !== 'function' && p.vol != null && isFinite(+p.vol)) deckCpSetVol(i, +p.vol);
          if (typeof ptResolve !== 'function' && p.muted != null && !!s.muted !== !!p.muted) { s.muted = !!p.muted; try { applyAudioStates(); updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:74', e); } }
          if (p.chat) {
            try {
              if (typeof chatVisible !== 'undefined' && !chatVisible) { const t = document.getElementById('chatToggle'); if (t) t.click(); }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:78', e); }
            try { activeChatTab = i; if (typeof refreshChats === 'function') refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:79', e); }
          }
        }
        // Per-URL speed memory (covers Kick VODs and everything else, never live streams).
        try {
          const isLiveSlot = typeof pbLive === 'function' && pbLive(i);
          const mem = JSON.parse(localStorage.getItem('deck_speed_mem_v1') || '{}') || {};
          const ck = (s && s.url) ? (function() { try { return deckCanonUrl(s.url); } catch (e) { return s.url; } })() : null;
          if (!isLiveSlot && ck && imemOn() && !(imemGet(s.url) || {}).speed && mem[ck] != null && isFinite(+mem[ck]) && +mem[ck] > 0 && typeof slotSpeed === 'function' && typeof applySlotSpeed === 'function') {
            if (Math.abs(slotSpeed(i) - (+mem[ck])) > 0.01) { s.speed = +mem[ck]; s._spdAuto = true; try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:87', e); } }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:89', e); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:90', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:93', e); }
  try {
    const __applySpdMem = applySlotSpeed;
    applySlotSpeed = function(i) {
      const r = __applySpdMem.apply(this, arguments);
      try {
        const s = slots[i];
        if (s && s.url && !s._defaultsApplying && !IMEM_LOADING[i] && !(typeof pbLive === 'function' && pbLive(i)) && imemOn() && typeof s.speed === 'number' && s._spdUser !== false && !s._spdAuto && typeof slotSpeed === 'function') {
          const mem = JSON.parse(localStorage.getItem('deck_speed_mem_v1') || '{}') || {};
          let ck = s.url;
          try { ck = deckCanonUrl(s.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:103', e); }
          mem[ck] = slotSpeed(i);
          const ks = Object.keys(mem);
          if (ks.length > 200) ks.slice(0, ks.length - 200).forEach(k => delete mem[k]);
          localStorage.setItem('deck_speed_mem_v1', JSON.stringify(mem));
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:109', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:112', e); }
  // ——— Frame step everywhere: generic media first, then the built-in path ———
  function deckStepAny(i, dir, n) {
    try {
      const s = slots[i];
      if (!s) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      const step = (1 / 30) * (Math.max(1, n | 0));
      const v = screens[i] && (screens[i].querySelector('video') || screens[i].querySelector('audio'));
      if (v && isFinite(v.duration) && v.duration > 0) {
        try { if (!v.paused) v.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:121', e); }
        try { v.currentTime = Math.max(0, Math.min(Math.max(0, v.duration - 0.1), v.currentTime + dir * step)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:122', e); }
        try { if (typeof deckVodChatNudge === 'function') deckVodChatNudge(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:123', e); }
        try { if (typeof deckFlashMsg === 'function') deckFlashMsg((dir < 0 ? '-' : '+') + (Math.max(1, n | 0)) + ' frame'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:124', e); }
        return true;
      }
      if (typeof deckStepFrame === 'function') return deckStepFrame(i, dir);
      errorLine.textContent = 'Frame step needs a seekable player (embeds of live streams cannot step).';
      return false;
    } catch (e) { return false; }
  }
  // ——— Per-slot sleep timer: puts the slot to sleep in N minutes ———
  const deckSlotTimers = {};
  function deckSlotSleepAt(i, mins) {
    try {
      if (!(slots[i] && slots[i].url)) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      mins = Math.max(1, Math.min(480, Math.round(+mins || 0)));
      if (!mins) return false;
      deckSlotSleepCancel(i, true);
      deckSlotTimers[i] = setTimeout(() => {
        try { delete deckSlotTimers[i]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:141', e); }
        try { if (typeof slpSleep === 'function' && slots[i] && slots[i].url) { slpSleep(i, 0); errorLine.textContent = 'Slot ' + (i + 1) + ' slept (timer). Click it to resume.'; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:142', e); }
      }, mins * 60000);
      errorLine.textContent = 'Slot ' + (i + 1) + ' sleeps in ' + mins + ' min.';
      return true;
    } catch (e) { return false; }
  }
  function deckSlotSleepCancel(i, quiet) {
    try {
      if (deckSlotTimers[i]) { clearTimeout(deckSlotTimers[i]); delete deckSlotTimers[i]; if (!quiet) errorLine.textContent = 'Slot ' + (i + 1) + ' sleep cancelled.'; return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:151', e); }
    return false;
  }
  async function deckSlotSleepAsk() {
    try {
      const raw = await askText('Sleep slot ' + (activeSlot + 1) + ' in…', '30', 'Minutes until the slot unloads to save memory (click resumes). Empty cancels.');
      if (raw == null) return false;
      if (!String(raw).trim()) { deckSlotSleepCancel(activeSlot); return true; }
      return deckSlotSleepAt(activeSlot, parseFloat(raw));
    } catch (e) { return false; }
  }
  // ——— EQ content presets on the master bus ———
  // Bands: lowshelf 105 / peak 400 / peak 1500 / peak 4000 / highshelf 10000.
  const DECK_EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0],
    voice: [-4, -1, 3, 4, 1],
    night: [-6, -2, 0, -2, -4],
    music: [4, 1, 0, 1, 2]
  };
  function deckEqPreset(name) {
    try {
      const p = DECK_EQ_PRESETS[String(name || '').toLowerCase()];
      if (!p) { errorLine.textContent = 'EQ presets: flat, voice, night, music.'; return false; }
      if (typeof AP === 'undefined' || !AP.m) { errorLine.textContent = 'Mixer audio is not running — play a native slot first.'; return false; }
      AP.m.eq = p.slice();
      AP.m.eqOn = true;
      try { if (typeof apSave === 'function') apSave(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:177', e); }
      try { if (typeof deckEnsureMaster === 'function') deckEnsureMaster(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:178', e); }
      try { if (typeof apApplyMaster === 'function') apApplyMaster(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:179', e); }
      errorLine.textContent = 'EQ preset: ' + String(name).toLowerCase() + ' (master bus).';
      return true;
    } catch (e) { return false; }
  }
  // ——— Auto-fallback: a dead embed retries itself once, with a note ———
  setInterval(() => {
    try {
      if (typeof wdSt !== 'function') return;
      for (let i = 0; i < (typeof layoutCount !== 'undefined' ? layoutCount : 0); i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        let st = null;
        try { st = wdSt(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:192', e); }
        if (!st || (st.state !== 'blocked' && st.state !== 'error')) continue;
        const k = (s.parsed && s.parsed.kind) || '';
        if (/^youtube/.test(k) && typeof deckYtRetryInApp === 'function') {
          try { deckYtRetryInApp(i, st.reason || 'no-response'); continue; } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:197', e); }
        }
        if (s._fbTried) continue;
        s._fbTried = true;
        try { if (typeof renderSlot === 'function') renderSlot(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:199', e); }
        errorLine.textContent = 'Slot ' + (i + 1) + ' failed (' + st.state + ') — retried once automatically.';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:202', e); }
  }, 12000);
  // ——— Spike chapters for Twitch/Kick VODs (chat density → chapters) ———
  function deckSpikeChapters(i, n) {
    try {
      const s = slots[i];
      if (!s || !s.url) return null;
      const st = (typeof vodChatState !== 'undefined' && vodChatState[i]) || null;
      const msgs = (st && (st.msgs || st.rows || st.items)) || [];
      if (!msgs.length) return null;
      const ts = msgs.map(m => (m && (m.t != null ? m.t : m.time)) ).filter(t => isFinite(+t)).map(t => +t).sort((a, b) => a - b);
      if (ts.length < 10) return null;
      const lo = ts[0], hi = ts[ts.length - 1];
      const span = Math.max(60, hi - lo);
      const buckets = Math.min(48, Math.max(8, Math.round(span / 120)));
      const counts = new Array(buckets).fill(0);
      ts.forEach(t => { const b = Math.min(buckets - 1, Math.floor((t - lo) / span * buckets)); counts[b]++; });
      const avg = counts.reduce((a, b) => a + b, 0) / buckets;
      const picks = [];
      counts.forEach((c, b) => { if (c >= Math.max(3, avg * 1.8)) picks.push({ b, c }); });
      picks.sort((a, b) => b.c - a.c);
      const keep = picks.slice(0, Math.max(3, Math.min(8, n | 0 || 6))).map(p => lo + (p.b + 0.5) / buckets * span).sort((a, b) => a - b);
      return keep.map((t, k) => ({ t: Math.round(t), title: 'Spike ' + (k + 1) }));
    } catch (e) { return null; }
  }
  async function deckSpikeChaptersOpen(i, ai) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const ch = deckSpikeChapters(i, 6);
      if (!ch || !ch.length) { errorLine.textContent = 'No chat replay loaded in slot ' + (i + 1) + ' — open its chat first.'; return false; }
      if (ai && typeof aiChat === 'function') {
        try {
          if (!(typeof aiKey === 'function' && aiKey())) throw new Error('no-key');
          const st = vodChatState[i];
          const msgs = (st && (st.msgs || st.rows || st.items)) || [];
          for (const c of ch) {
            try {
              const sample = msgs.filter(m => { const t = +(m.t != null ? m.t : m.time); return isFinite(t) && Math.abs(t - c.t) < 180; }).slice(0, 12).map(m => String(m.user || '?') + ': ' + String(m.text || '').slice(0, 120)).join('\n').slice(0, 1500);
              if (!sample) continue;
              const t = await aiChat([{ role: 'system', content: 'Name this stream moment in 4 words or fewer. Reply with ONLY the name.' }, { role: 'user', content: sample }], 60);
              const nm = String(t || '').trim().replace(/^["']+|["']+$/g, '').slice(0, 48);
              if (nm) c.title = nm;
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:244', e); }
          }
        } catch (e) { errorLine.textContent = 'AI naming needs a key (Settings ▸ AI) — showing spike times.'; }
      }
      if (typeof deckChaptersModal === 'function') deckChaptersModal('Chapters — slot ' + (i + 1) + ' chat spikes', ch, i);
      else errorLine.textContent = ch.map(c => fmtTime(c.t) + ' ' + c.title).join(' · ');
      return true;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Remember this channel (volume, mute, chat)…', run: () => deckCpSaveActive(), icon: 'save', hay: 'channel preset remember volume mute chat default' },
      { label: 'Forget this channel preset', run: () => { try { const s = slots[activeSlot]; const k = s && s.url ? deckCpKey(s.url) : null; errorLine.textContent = k && deckCpForget(k) ? 'Forgot ' + k + '.' : 'No preset on the active slot.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:256', e); } }, icon: 'trash', hay: 'channel preset forget reset default' },
      { label: 'Step 5 frames back (any source)', run: () => deckStepAny(activeSlot, -1, 5), icon: 'film', hay: 'frame step back seek precise' },
      { label: 'Step 5 frames forward (any source)', run: () => deckStepAny(activeSlot, 1, 5), icon: 'film', hay: 'frame step forward seek precise' },
      { label: 'Sleep this slot in…', run: () => deckSlotSleepAsk(), icon: 'moon', hay: 'sleep timer slot unload memory schedule' },
      { label: 'Cancel this slot sleep', run: () => deckSlotSleepCancel(activeSlot), icon: 'x', hay: 'sleep timer cancel slot' },
      { label: 'EQ preset: voice (talk, podcasts)', run: () => deckEqPreset('voice'), icon: 'mic', hay: 'eq preset voice talk podcast equalizer' },
      { label: 'EQ preset: music', run: () => deckEqPreset('music'), icon: 'music', hay: 'eq preset music equalizer bass' },
      { label: 'EQ preset: night (bass-cut)', run: () => deckEqPreset('night'), icon: 'moon', hay: 'eq preset night quiet bass cut equalizer' },
      { label: 'EQ preset: flat', run: () => deckEqPreset('flat'), icon: 'brush', hay: 'eq preset flat reset equalizer' },
      { label: 'Spike chapters for this VOD…', run: () => deckSpikeChaptersOpen(activeSlot, false), icon: 'bookmark', hay: 'chapters vod spikes chat density twitch kick' },
      { label: 'AI-named spike chapters for this VOD…', run: () => deckSpikeChaptersOpen(activeSlot, true), icon: 'sparkles', hay: 'ai chapters vod spikes names twitch kick' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:268', e); }
  try {
    Object.assign(window.__deck25, {
      chanPreset: (i) => { try { const s = slots[typeof i === 'number' ? i : activeSlot]; return s && s.url ? deckCpGet(deckCpKey(s.url)) : null; } catch (e) { return null; } },
      eqPreset: (n) => deckEqPreset(n), slotSleep: (i, m) => deckSlotSleepAt(typeof i === 'number' ? i : activeSlot, m)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('149-playback-upgrades:274', e); }
