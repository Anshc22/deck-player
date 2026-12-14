  // ═══ Lip-sync + routing shortcuts (engine + mixer UI already exist) ═══
  // Palette and keys for the per-slot delay (0–500 ms) and channel mode.
  // Native players only — embeds expose no audio tap.
  function lipsNative(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      return !!(fr && (fr.querySelector('.nv-main') || fr.querySelector('video, audio')));
    } catch (e) { return false; }
  }
  function lipsDelaySet(i, ms) {
    if (typeof i !== 'number') i = activeSlot;
    if (!lipsNative(i)) { errorLine.textContent = 'Lip-sync needs a native player (local file, Kick/Twitch VOD).'; return false; }
    try { deckSetSlotDelay(i, ms); errorLine.textContent = 'Slot ' + (i + 1) + ' audio delay: ' + (deckSlotAudio(i).delayMs || 0) + ' ms.'; return true; } catch (e) { return false; }
  }
  function lipsChanCycle(i) {
    if (typeof i !== 'number') i = activeSlot;
    if (!lipsNative(i)) { errorLine.textContent = 'Channel routing needs a native player.'; return false; }
    const order = ['stereo', 'mono', 'left', 'right'];
    let cur = 'stereo';
    try { cur = deckSlotAudio(i).ch || 'stereo'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:20', e); }
    const next = order[(order.indexOf(cur) + 1) % order.length];
    try { deckSetSlotChan(i, next); errorLine.textContent = 'Slot ' + (i + 1) + ' channels: ' + next + '.'; return next; } catch (e) { return false; }
  }
  // ═══ Night mode (gentle per-slot compression for late hours) ═══
  // A slot-audio flag; the apply wrapper below voices the compressor for it.
  function nightGet(i) { try { return !!deckSlotAudio(i).night; } catch (e) { return false; } }
  function nightSet(i, on) {
    if (typeof i !== 'number') i = activeSlot;
    try {
      deckSaveSlotAudio(i, { night: !!on });
      deckAttachSlotAudio(i);
      deckApplySlotAudio(i);
      try { renderMixer(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:33', e); }
      errorLine.textContent = 'Slot ' + (i + 1) + ' night mode ' + (on ? 'on (soft compression).' : 'off.');
      return !!on;
    } catch (e) { return false; }
  }
  try {
    const __applyAudioNight = deckApplySlotAudio;
    deckApplySlotAudio = function(i) {
      const r = __applyAudioNight.apply(this, arguments);
      try {
        const nodes = deckAudioNodes[i];
        const st = deckSlotAudio(i);
        if (nodes && nodes.comp && st && st.night && deckAC) {
          const t = deckAC.currentTime;
          nodes.comp.threshold.setTargetAtTime(-26, t, 0.05);
          nodes.comp.knee.setTargetAtTime(18, t, 0.05);
          nodes.comp.ratio.setTargetAtTime(6, t, 0.05);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:51', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:54', e); }
  // ═══ Background audio (keep playing when hidden) ═══
  function bgAudioMode(v) {
    try {
      if (v !== undefined) localStorage.setItem('deck_bg_mode', v ? 'always' : 'pause');
      return (localStorage.getItem('deck_bg_mode') || 'always') === 'always';
    } catch (e) { return true; }
  }
  // ═══ Hearing test → personal EQ ═══
  // Six tones; rate each 0–10 for loudness. Bands you hear quietly get a
  // gentle lift (max ±6 dB) applied as an offset on top of slot EQ.
  const HEAR_KEY = 'deck_hearing_v1';
  const HEAR_FREQS = [250, 500, 1000, 2000, 4000, 8000];
  const HEAR_BANDS = [105, 400, 1500, 4000, 10000];
  function hearGet() { try { return JSON.parse(localStorage.getItem(HEAR_KEY) || 'null') || { on: false, ratings: {} }; } catch (e) { return { on: false, ratings: {} }; } }
  function hearOffsets(ratings) {
    const off = [0, 0, 0, 0, 0];
    HEAR_BANDS.forEach((bf, b) => {
      let best = null, bd = 1e9;
      HEAR_FREQS.forEach(f => {
        if (ratings[f] == null) return;
        const d = Math.abs(Math.log2(f / bf));
        if (d < bd) { bd = d; best = +ratings[f]; }
      });
      if (best != null) off[b] = Math.max(-6, Math.min(6, Math.round((5 - best) * 1.2 * 10) / 10));
    });
    return off;
  }
  function hearApply() {
    try {
      const h = hearGet();
      const off = (h && h.on) ? hearOffsets(h.ratings || {}) : [0, 0, 0, 0, 0];
      for (let i = 0; i < MAX_SLOTS; i++) {
        try {
          const nodes = deckAudioNodes[i];
          if (!nodes || !nodes.eq || nodes.eq.length !== 5 || !deckAC) continue;
          const st = deckSlotAudio(i);
          const t = deckAC.currentTime;
          for (let b = 0; b < 5; b++) {
            const base = Math.max(-12, Math.min(12, +((st.eq || [])[b]) || 0));
            nodes.eq[b].gain.setTargetAtTime(Math.max(-12, Math.min(12, base + off[b])), t, 0.05);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:96', e); }
      }
      return off;
    } catch (e) { return [0, 0, 0, 0, 0]; }
  }
  setInterval(() => { try { hearApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:101', e); } }, 5000);
  let hearCtx = null;
  function hearTone(freq) {
    try {
      if (!hearCtx) hearCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (hearCtx.state === 'suspended') hearCtx.resume();
      const o = hearCtx.createOscillator(), g = hearCtx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      const t = hearCtx.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.05);
      g.gain.setValueAtTime(0.18, t + 0.9);
      g.gain.linearRampToValueAtTime(0, t + 1.1);
      o.connect(g); g.connect(hearCtx.destination);
      o.start(t); o.stop(t + 1.2);
      return true;
    } catch (e) { errorLine.textContent = 'Tone failed: no Web Audio.'; return false; }
  }
  function hearOpen() {
    try {
      const h = hearGet();
      const bd = msModal('hearModal', '<h2>Hearing test → personal EQ</h2>' +
        '<p class="hint">Play each tone, rate how loud it sounds (5 = normal). Quiet bands get a small lift on every slot. Max ±6 dB.</p>' +
        '<div class="ev-list">' + HEAR_FREQS.map(f =>
          '<div class="nch-row"><span class="lp-m">' + f + ' Hz</span><span class="tg-sp"></span>' +
          '<button type="button" data-a="play" data-f="' + f + '">Play</button>' +
          '<input type="range" min="0" max="10" step="1" value="' + ((h.ratings || {})[f] != null ? h.ratings[f] : 5) + '" data-r="' + f + '" style="width:110px" title="Loudness 0–10"></div>'
        ).join('') + '</div>' +
        '<div class="actions"><label><input type="checkbox" id="hearOn"' + (h.on ? ' checked' : '') + '> Personal EQ on</label>' +
        '<button type="button" class="primary" id="hearSave">Save</button><button type="button" id="hearClose">Close</button></div>', 'ms-modal');
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a="play"]');
        if (b) hearTone(+b.dataset.f);
      });
      bd.querySelector('#hearSave').addEventListener('click', () => {
        const ratings = {};
        bd.querySelectorAll('[data-r]').forEach(el => { ratings[el.dataset.r] = +el.value; });
        const on = bd.querySelector('#hearOn').checked;
        try { localStorage.setItem(HEAR_KEY, JSON.stringify({ on, ratings })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:139', e); }
        hearApply();
        errorLine.textContent = on ? ('Personal EQ on: ' + hearOffsets(ratings).map((o, i) => HEAR_BANDS[i] + 'Hz ' + (o > 0 ? '+' : '') + o + 'dB').join(', ') + '.') : 'Personal EQ off.';
        try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:142', e); }
      });
      bd.querySelector('#hearClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:144', e); } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:145', e); }
  }
  // ═══ Pro scopes overlay (spectrum + vectorscope per slot) ═══
  const deckScopes = {};
  function scopeToggle(i) {
    if (typeof i !== 'number') i = activeSlot;
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr) return false;
      const old = fr.querySelector('.deck-scope');
      if (old) { old.remove(); delete deckScopes[i]; return false; }
      const nodes = deckAudioNodes[i];
      if (!nodes || !nodes.analyser) { errorLine.textContent = 'Scopes need a native player with an audio tap.'; return false; }
      const box = document.createElement('div');
      box.className = 'deck-scope';
      box.innerHTML = '<canvas class="deck-scope-spec" width="220" height="64"></canvas><canvas class="deck-scope-vec" width="64" height="64" title="Vectorscope (L vs R)"></canvas>';
      box.addEventListener('click', (e) => { e.stopPropagation(); scopeToggle(i); });
      box.title = 'Click to close scopes';
      fr.appendChild(box);
      let anL = null, anR = null;
      try {
        const ac = nodes.analyser.context;
        if (nodes.split) {
          anL = ac.createAnalyser(); anL.fftSize = 256;
          anR = ac.createAnalyser(); anR.fftSize = 256;
          nodes.split.connect(anL, 0); nodes.split.connect(anR, 1);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:172', e); }
      deckScopes[i] = { box, anL, anR };
      scopeLoop();
      return true;
    } catch (e) { return false; }
  }
  let scopeRaf = 0;
  function scopeLoop() {
    try { cancelAnimationFrame(scopeRaf); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:180', e); }
    const step = () => {
      try {
        const ids = Object.keys(deckScopes);
        if (!ids.length) return;
        ids.forEach(k => {
          const sc = deckScopes[k];
          if (!sc || !sc.box.isConnected) { delete deckScopes[k]; return; }
          const nodes = deckAudioNodes[k];
          if (!nodes || !nodes.analyser) return;
          const cv = sc.box.querySelector('.deck-scope-spec');
          const spec=DeckCharts.surface(cv),g=spec.ctx,sw=spec.w,sh=spec.h;if(cv.getAttribute('role')!=='img'){cv.setAttribute('role','img');cv.setAttribute('aria-label','Slot audio frequency spectrum');}
          const buf = new Uint8Array(nodes.analyser.frequencyBinCount);
          nodes.analyser.getByteFrequencyData(buf);
          g.clearRect(0, 0, sw, sh);
          const n = 48, bw = sw / n;
          for (let j = 0; j < n; j++) {
            const v = buf[Math.floor(j / n * buf.length)] / 255;
            g.fillStyle = spec.accent;
            g.fillRect(j * bw + 1, sh - v * sh, bw - 2, v * sh);
          }
          const vc = sc.box.querySelector('.deck-scope-vec');
          const vector=DeckCharts.surface(vc),vg=vector.ctx,vw=vector.w,vh=vector.h;if(vc.getAttribute('role')!=='img'){vc.setAttribute('role','img');vc.setAttribute('aria-label','Stereo vectorscope, left versus right signal');}
          vg.clearRect(0, 0, vw, vh);
          vg.strokeStyle = vector.grid;
          vg.strokeRect(0.5, 0.5, vw - 1, vh - 1);vg.beginPath();vg.moveTo(vw/2,1);vg.lineTo(vw/2,vh-1);vg.moveTo(1,vh/2);vg.lineTo(vw-1,vh/2);vg.stroke();
          if (sc.anL && sc.anR) {
            const tL = new Float32Array(sc.anL.fftSize), tR = new Float32Array(sc.anR.fftSize);
            sc.anL.getFloatTimeDomainData(tL); sc.anR.getFloatTimeDomainData(tR);
            vg.strokeStyle = vector.signal;
            vg.beginPath();
            for (let j = 0; j < tL.length; j += 4) {
              const x = (tL[j] * 0.5 + 0.5) * vw, y = (tR[j] * 0.5 + 0.5) * vh;
              if (j === 0) vg.moveTo(x, y); else vg.lineTo(x, y);
            }
            vg.stroke();
          } else {
            vg.fillStyle = vector.text;
            vg.font = '9px sans-serif';
            vg.fillText('mono', 20, 36);
          }
        });
        scopeRaf = requestAnimationFrame(step);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:223', e); }
    };
    scopeRaf = requestAnimationFrame(step);
  }
  // ═══ Sleep sounds (generated rain / brown noise, dies with the timer) ═══
  const SND_KEY = 'deck_sleepsounds_v1';
  const deckSnd = { ctx: null, nodes: null, mode: null };
  function sndPrefs() { try { return JSON.parse(localStorage.getItem(SND_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function sndNoiseBuffer(ctx, brown) {
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let j = 0; j < len; j++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[j] = last * 3.2; }
      else d[j] = w;
    }
    return buf;
  }
  function sndStart(mode) {
    try {
      sndStop(true);
      if (!mode) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { errorLine.textContent = 'Sleep sounds need Web Audio.'; return false; }
      if (!deckSnd.ctx) deckSnd.ctx = new AC();
      if (deckSnd.ctx.state === 'suspended') deckSnd.ctx.resume();
      const ctx = deckSnd.ctx;
      const src = ctx.createBufferSource();
      src.buffer = sndNoiseBuffer(ctx, mode === 'brown');
      src.loop = true;
      const g = ctx.createGain();
      const prefs = sndPrefs();
      g.gain.value = (prefs.vol != null ? prefs.vol : 25) / 100 * 0.5;
      if (mode === 'rain') {
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.45;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
        const rumble = ctx.createGain(); rumble.gain.value = 0.25;
        src.connect(bp); bp.connect(g);
        src.connect(lp); lp.connect(rumble); rumble.connect(g);
      } else {
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
        src.connect(lp); lp.connect(g);
      }
      g.connect(ctx.destination);
      src.start();
      deckSnd.nodes = { src, g }; deckSnd.mode = mode;
      errorLine.textContent = 'Sleep sounds: ' + mode + ' (stops with the sleep timer).';
      return true;
    } catch (e) { errorLine.textContent = 'Sleep sounds failed.'; return false; }
  }
  function sndStop(silent) {
    try {
      if (deckSnd.nodes) {
        try { deckSnd.nodes.src.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:278', e); }
        try { deckSnd.nodes.g.disconnect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:279', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:281', e); }
    deckSnd.nodes = null; deckSnd.mode = null;
    if (!silent) errorLine.textContent = 'Sleep sounds off.';
    return true;
  }
  try {
    const __sleepFireSnd = sleepFireAll;
    sleepFireAll = function(reason) {
      try { sndStop(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:289', e); }
      return __sleepFireSnd.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:292', e); }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Lip-sync: +10 ms (active slot)', run: () => { try { deckNudgeDelay(activeSlot, 10); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:296', e); } }, hay: 'lip sync delay audio offset later' },
        { label: 'Lip-sync: −10 ms (active slot)', run: () => { try { deckNudgeDelay(activeSlot, -10); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:297', e); } }, hay: 'lip sync delay audio offset earlier' },
        { label: 'Lip-sync: set exact ms…', run: async () => { const v = await askText('Audio delay ms (0–500)', String(deckSlotAudio(activeSlot).delayMs || 0)); if (v != null) lipsDelaySet(activeSlot, parseInt(v, 10) || 0); }, hay: 'lip sync delay set exact' },
        { label: 'Channels: stereo / mono / left / right (active slot)', run: () => lipsChanCycle(activeSlot), hay: 'channel routing mono stereo left right' },
        { label: 'Night mode: on / off (active slot)', run: () => nightSet(activeSlot, !nightGet(activeSlot)), hay: 'night mode compression quiet loud' },
        { label: 'Background audio: keep playing when hidden', run: () => { const on = bgAudioMode(!bgAudioMode()); errorLine.textContent = 'Background audio ' + (on ? 'on — playback continues when minimized.' : 'off — hidden window pauses.') + ' (Settings → When window hidden agrees).'; }, hay: 'background audio minimize hidden screen off' },
        { label: 'Hearing test → personal EQ…', run: () => hearOpen(), hay: 'hearing test personal eq calibration' },
        { label: 'Personal EQ: on / off', run: () => { const h = hearGet(); h.on = !h.on; try { localStorage.setItem(HEAR_KEY, JSON.stringify(h)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:303', e); } hearApply(); errorLine.textContent = 'Personal EQ ' + (h.on ? 'on.' : 'off.'); }, hay: 'personal eq hearing toggle' },
        { label: 'Scopes: spectrum + vectorscope (active slot)', run: () => scopeToggle(activeSlot), hay: 'scopes spectrum vectorscope analyser overlay' },
        { label: 'Sleep sounds: rain', run: () => sndStart('rain'), hay: 'sleep sounds rain noise' },
        { label: 'Sleep sounds: brown noise', run: () => sndStart('brown'), hay: 'sleep sounds brown noise' },
        { label: 'Sleep sounds: off', run: () => sndStop(), hay: 'sleep sounds off stop' },
        { label: 'Sleep sounds: volume…', run: async () => { const v = await askText('Sleep sounds volume 0–100', String(sndPrefs().vol != null ? sndPrefs().vol : 25)); if (v == null) return; const p = sndPrefs(); p.vol = Math.max(0, Math.min(100, parseInt(v, 10) || 0)); localStorage.setItem(SND_KEY, JSON.stringify(p)); if (deckSnd.nodes) { try { deckSnd.nodes.g.gain.value = p.vol / 100 * 0.5; } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:308', e); } } }, hay: 'sleep sounds volume' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:310', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      lipDelay: (i, ms) => lipsDelaySet(typeof i === 'number' ? i : activeSlot, ms),
      lipNudge: (i, d) => { try { const si = typeof i === 'number' ? i : activeSlot; if (!lipsNative(si)) return null; deckNudgeDelay(si, d); return deckSlotAudio(si).delayMs; } catch (e) { return null; } },
      chanMode: (i, m) => { if (typeof i !== 'number') i = activeSlot; if (m) { try { deckSetSlotChan(i, m); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:316', e); } } try { return deckSlotAudio(i).ch; } catch (e) { return null; } },
      nightMode: (i, v) => { if (typeof i !== 'number') i = activeSlot; if (v !== undefined) nightSet(i, !!v); return nightGet(i); },
      bgAudio: (v) => bgAudioMode(v),
      hearOffsets: (r) => hearOffsets(r || {}),
      hearSet: (ratings, on) => { try { localStorage.setItem(HEAR_KEY, JSON.stringify({ on: !!on, ratings: ratings || {} })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:320', e); } return hearApply(); },
      scopes: (i) => scopeToggle(typeof i === 'number' ? i : activeSlot),
      sleepSounds: (m) => { if (m === null || m === undefined) return deckSnd.mode; if (!m) { sndStop(true); return null; } sndStart(m); return deckSnd.mode; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('87-audio-suite:324', e); }
