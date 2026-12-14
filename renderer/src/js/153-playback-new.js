  // ═══ Playback batch 2: speed profiles, dub memory, slot badges,
  // sleep-with-sound, audio-background mode, loudness target ═══
  // ——— Speed profiles: podcasts / VODs / live each get a default rate ———
  // Rates start at 1× (nothing changes until you pick one): defaults of
  // 1.25× / 1.5× sped up every video unasked, and the per-video and channel
  // memories then saved that rate as if it had been chosen.
  function deckSpdProfiles() {
    try { return Object.assign({ on: true, podcast: 1, vod: 1, live: 1 }, JSON.parse(localStorage.getItem('deck_speed_profiles_v1') || '{}') || {}); } catch (e) { return { on: true, podcast: 1, vod: 1, live: 1 }; }
  }
  function deckSpdCat(url, kind) {
    try {
      let k = String(kind || '');
      if (!k) { try { const p = parseUrl(String(url || '')); if (p && p.kind) k = p.kind; } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:13', e); } }
      if (k === 'spotify' || k === 'local-audio' || /podcast/i.test(k)) return 'podcast';
      if (k === 'twitch' || k === 'kick') return 'live';
      if (k === 'youtube' || k === 'youtube-channel') {
        try { if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') return 'live'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:17', e); }
        return 'vod';
      }
      return 'vod';
    } catch (e) { return 'vod'; }
  }
  try {

    deckHook('loadUrl', '153-playback-new-__loadUrlSpd', function(next, args) { const __loadUrlSpd = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
      const r = await __loadUrlSpd.apply(this, arguments);
      try {
        const prof = deckSpdProfiles();
        if (!prof.on) return r;
        const i = (typeof targetSlot === 'number') ? targetSlot : activeSlot;
        const s = slots[i];
        if (!s || !s.url || typeof slotSpeed !== 'function' || typeof applySlotSpeed !== 'function') return r;
        if (imemOn() && typeof (imemGet(s.url) || {}).speed === 'number') return r;
        // Explicit memories win: only fill in the default 1×.
        if (Math.abs(slotSpeed(i) - 1) > 0.01) return r;
        const cat = deckSpdCat(s.url, (s.parsed && s.parsed.kind) || s.kind);
        const want = +prof[cat] || 1;
        if (want > 0 && Math.abs(want - 1) > 0.01) {
          s.speed = want;
          try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:39', e); }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:41', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:44', e); }
  async function deckSpdProfileSet(cat) {
    try {
      const prof = deckSpdProfiles();
      const raw = await askText('Default speed for ' + cat, String(prof[cat] == null ? 1 : prof[cat]), 'Applies to ' + cat + ' slots that have no saved speed (0.25 – 3).');
      if (raw == null) return false;
      const v = Math.max(0.25, Math.min(3, parseFloat(raw) || 1));
      prof[cat] = Math.round(v * 100) / 100;
      localStorage.setItem('deck_speed_profiles_v1', JSON.stringify(prof));
      errorLine.textContent = cat + ' slots now default to ' + prof[cat] + '×.';
      return true;
    } catch (e) { return false; }
  }
  // ——— Dub language memory per channel (native multi-audio slots) ———
  function deckDubAll() { try { return JSON.parse(localStorage.getItem('deck_dub_lang_v1') || '{}') || {}; } catch (e) { return {}; } }
  function deckDubApply(i) {
    try {
      const s = slots[i];
      if (!s || !s.url || typeof subAudioTracks !== 'function' || typeof subAudioSet !== 'function') return false;
      const k = (typeof deckCpKey === 'function') ? deckCpKey(s.url) : null;
      if (!k) return false;
      const want = deckDubAll()[k];
      if (!want) return false;
      let tracks = [];
      try { tracks = subAudioTracks(i) || []; } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:68', e); }
      if (!tracks.length) return false;
      const hit = tracks.find(t => String(t.lang || '').toLowerCase() === String(want).toLowerCase()) || tracks.find(t => String(t.label || '').toLowerCase().indexOf(String(want).toLowerCase()) >= 0);
      if (hit) { try { subAudioSet(i, hit.i); return true; } catch (e) { return false; } }
      return false;
    } catch (e) { return false; }
  }
  try {

    deckHook('loadUrl', '153-playback-new-__loadUrlDub', function(next, args) { const __loadUrlDub = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
      const r = await __loadUrlDub.apply(this, arguments);
      try {
        const i = (typeof targetSlot === 'number') ? targetSlot : activeSlot;
        [4000, 9000, 18000].forEach(ms => setTimeout(() => { try { deckDubApply(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:81', e); } }, ms));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:82', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:85', e); }
  async function deckDubRemember() {
    try {
      const s = slots[activeSlot];
      if (!s || !s.url) { errorLine.textContent = 'Active slot is empty.'; return false; }
      const k = (typeof deckCpKey === 'function') ? deckCpKey(s.url) : null;
      if (!k) { errorLine.textContent = 'No channel on this URL to remember.'; return false; }
      let cur = '';
      try {
        const tracks = (typeof subAudioTracks === 'function') ? subAudioTracks(activeSlot) || [] : [];
        const on = tracks.find(t => t.on) || tracks[0];
        if (on) cur = on.lang || on.label || '';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:97', e); }
      const raw = await askText('Dub language for ' + k, cur, 'Language code or track name (e.g. es, en, Japanese). Applies on every load.');
      if (raw == null || !String(raw).trim()) return false;
      const m = deckDubAll();
      m[k] = String(raw).trim();
      localStorage.setItem('deck_dub_lang_v1', JSON.stringify(m));
      deckDubApply(activeSlot);
      errorLine.textContent = 'Dub for ' + k + ': ' + m[k] + '.';
      return true;
    } catch (e) { return false; }
  }
  // ——— HDR / codec / dropped-frames badge per slot ———
  const deckQBadgeLast = {};
  setInterval(() => {
    try {
      const n = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
      for (let i = 0; i < n; i++) {
        const s = slots[i];
        const fr = (typeof frames !== 'undefined' && frames[i]) || null;
        if (!s || !s.url || !fr) continue;
        const v = screens[i] && (screens[i].querySelector('video'));
        if (!v || !v.videoWidth) { try { const old = fr.querySelector('.slot-codec'); if (old) old.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:118', e); } continue; }
        let badge = fr.querySelector('.slot-codec');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'slot-codec';
          fr.appendChild(badge);
        }
        let fps = null, drop = null;
        try {
          if (typeof v.getVideoPlaybackQuality === 'function') {
            const q = v.getVideoPlaybackQuality();
            const prev = deckQBadgeLast[i];
            const now = Date.now();
            if (prev && q.totalVideoFrames != null && now - prev.at > 2500) {
              const df = q.totalVideoFrames - prev.frames, dt = (now - prev.at) / 1000;
              if (df >= 0 && dt > 0) fps = Math.round(df / dt);
            }
            deckQBadgeLast[i] = { at: now, frames: q.totalVideoFrames || 0 };
            if (q.droppedVideoFrames != null) drop = q.droppedVideoFrames;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:138', e); }
        let codec = '';
        try {
          const u = String(s.url || '');
          const m = u.match(/\.([a-z0-9]+)(?:[?#]|$)/i);
          const ext = m ? m[1].toLowerCase() : '';
          if (ext === 'mp4' || ext === 'm4v' || ext === 'mov') codec = 'MP4';
          else if (ext === 'webm') codec = 'VP9';
          else if (ext === 'mkv') codec = 'MKV';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:147', e); }
        let hdr = '';
        try {
          if (v.videoHeight > 1080 && window.matchMedia && matchMedia('(color-gamut: p3)').matches) hdr = ' · HDR-ready';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:151', e); }
        const t = v.videoWidth + '×' + v.videoHeight + (fps != null ? '@' + fps : '') + (codec ? ' ' + codec : '') + hdr;
        badge.textContent = t;
        badge.title = t + (drop != null && drop > 0 ? ' · ' + drop + ' dropped frames (stutter source)' : ' · no dropped frames');
        badge.classList.toggle('bad', !!(drop != null && drop > 30));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:157', e); }
  }, 5000);
  // ——— Sleep with sound: rain fades in as the slot fades out ———
  async function deckSleepWithSound() {
    try {
      const i = activeSlot;
      if (!(slots[i] && slots[i].url)) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      const raw = await askText('Sleep slot ' + (i + 1) + ' with rain in…', '20', 'Minutes. Rain fades in over the last 90 seconds, then the slot sleeps.');
      if (raw == null) return false;
      const mins = Math.max(2, Math.min(480, Math.round(parseFloat(raw) || 0)));
      if (!mins) return false;
      try {
        deckSleepWithSound._t = deckSleepWithSound._t || {};
        deckSleepWithSound._f = deckSleepWithSound._f || {};
        if (deckSleepWithSound._t[i]) { clearInterval(deckSleepWithSound._t[i]); delete deckSleepWithSound._t[i]; }
        if (deckSleepWithSound._f[i]) { clearInterval(deckSleepWithSound._f[i]); delete deckSleepWithSound._f[i]; }
      } catch (_e) { deckDebugCatch('153-playback-new', _e); }
      const fadeMs = 90000, at = Date.now() + mins * 60000 - fadeMs;
      const iv = setInterval(() => {
        try {
          const left = at - Date.now();
          if (left > 0) return;
          clearInterval(iv);
          try { if (typeof sndStart === 'function') sndStart('rain'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:174', e); }
          const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
          const v0 = sl ? (parseInt(sl.value, 10) || 80) : 80;
          const t0 = Date.now();
          const fiv = setInterval(() => {
            try {
              const k = Math.min(1, (Date.now() - t0) / 45000);
              if (sl) { sl.value = String(Math.round(v0 * (1 - k))); sl.dispatchEvent(new Event('input', { bubbles: true })); }
              if (k >= 1) {
                clearInterval(fiv);
                try { if (deckSleepWithSound._f) delete deckSleepWithSound._f[i]; } catch (_e) { deckDebugCatch('153-playback-new', _e); }
                try { if (typeof slpSleep === 'function') slpSleep(i, 0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:184', e); }
                errorLine.textContent = 'Slot ' + (i + 1) + ' slept with rain on.';
              }
            } catch (e) { clearInterval(fiv); }
          }, 1000);
          try { (deckSleepWithSound._f = deckSleepWithSound._f || {})[i] = fiv; } catch (_e) { deckDebugCatch('153-playback-new', _e); }
        } catch (e) { clearInterval(iv); }
      }, 5000);
      try {
        (deckSleepWithSound._t = deckSleepWithSound._t || {})[i] = iv;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:193', e); }
      errorLine.textContent = 'Slot ' + (i + 1) + ' sleeps with rain in ' + mins + ' min.';
      return true;
    } catch (e) { return false; }
  }
  // ——— Audio-background mode: audio keeps playing, video unloads ———
  function deckAudioBg(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      if (s._audioBg) {
        delete s._audioBg;
        try { if (typeof renderSlot === 'function') renderSlot(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:206', e); }
        errorLine.textContent = 'Slot ' + (i + 1) + ' video restored.';
        return true;
      }
      const v = screens[i] && screens[i].querySelector('video');
      if (!v || !v.currentSrc) { errorLine.textContent = 'Audio-background needs a native player (embeds cannot split audio from video).'; return false; }
      const src = v.currentSrc, t = v.currentTime || 0, rate = v.playbackRate || 1;
      const a = document.createElement('audio');
      a.src = src;
      a.controls = false;
      a.autoplay = true;
      try { a.playbackRate = rate; } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:217', e); }
      const screen = screens[i].querySelector('.screen') || screens[i];
      try {
        screens[i].querySelectorAll('video').forEach(x => { try { x.pause(); x.removeAttribute('src'); x.load(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:220', e); } });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:221', e); }
      const wrap = document.createElement('div');
      wrap.className = 'screen-empty';
      wrap.innerHTML = '<p>Audio background — video unloaded to save battery</p><p class="hint">Toggle again to restore video</p>';
      screen.appendChild(wrap);
      screen.appendChild(a);
      a.currentTime = Math.max(0, t - 0.5);
      try { const pr = a.play(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:228', e); }
      s._audioBg = { t };
      errorLine.textContent = 'Slot ' + (i + 1) + ' audio-only (video unloaded).';
      return true;
    } catch (e) { return false; }
  }
  // ——— One loudness target across slots ———
  async function deckLufsTarget() {
    try {
      const cur = (typeof AP !== 'undefined' && AP.m && isFinite(+AP.m.target)) ? +AP.m.target : -14;
      const raw = await askText('Loudness target (LUFS)', String(cur), 'All leveled slots aim here. Quieter number = quieter. Typical: -14.');
      if (raw == null) return false;
      const v = Math.max(-30, Math.min(-6, parseFloat(raw) || cur));
      try {
        if (typeof AP !== 'undefined' && AP.m) {
          AP.m.target = v;
          try { if (typeof apSave === 'function') apSave(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:244', e); }
          try { if (typeof deckRunAction === 'function') deckRunAction('level-slots'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:245', e); }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:247', e); }
      errorLine.textContent = 'Loudness target ' + v + ' LUFS (leveling toggled — run again if it turned off).';
      return true;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Speed profile: podcasts rate…', run: () => deckSpdProfileSet('podcast'), icon: 'music', hay: 'speed profile podcast default rate' },
      { label: 'Speed profile: VODs rate…', run: () => deckSpdProfileSet('vod'), icon: 'film', hay: 'speed profile vod default rate' },
      { label: 'Speed profile: live rate…', run: () => deckSpdProfileSet('live'), icon: 'live', hay: 'speed profile live default rate' },
      { label: 'Speed profiles: on / off', run: () => { try { const p = deckSpdProfiles(); p.on = !p.on; localStorage.setItem('deck_speed_profiles_v1', JSON.stringify(p)); errorLine.textContent = 'Speed profiles ' + (p.on ? 'on.' : 'off.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:257', e); } }, icon: 'zap', hay: 'speed profile default on off' },
      { label: 'Remember dub language for this channel…', run: () => deckDubRemember(), icon: 'captions', hay: 'dub language audio track remember channel' },
      { label: 'Sleep this slot with rain…', run: () => deckSleepWithSound(), icon: 'music', hay: 'sleep rain sound fade timer slot' },
      { label: 'Audio-background mode (active slot)', run: () => deckAudioBg(activeSlot), icon: 'headphones', hay: 'audio background battery video unload' },
      { label: 'Loudness target LUFS…', run: () => deckLufsTarget(), icon: 'volume', hay: 'loudness normalize lufs target level' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:263', e); }
  try {
    Object.assign(window.__deck25, {
      spdProfile: (c, v) => { try { if (v !== undefined) { const p = deckSpdProfiles(); p[c] = v; localStorage.setItem('deck_speed_profiles_v1', JSON.stringify(p)); } return deckSpdProfiles()[c]; } catch (e) { return null; } },
      audioBg: (i) => deckAudioBg(typeof i === 'number' ? i : activeSlot)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('153-playback-new:269', e); }
