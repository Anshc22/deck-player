  // ═══ Audio pro ═══
  //   • Master bus: 5-band EQ, stereo width + balance, K-weighted loudness meter
  //     (momentary / short-term / integrated LUFS, true-ish peak, limiter
  //     reduction), spectrum + loudness history in the mixer
  //   • Per-slot: EQ presets (Voice / Bass boost / Night / Flat + your own,
  //     shareable as a code), stereo width, output device
  //   • Auto-ducking: other slots drop when the active slot has speech
  //   • Slot leveling (ReplayGain-style): measured loudness → one target
  //   • Master output device (and per-slot routing to another device)
  const AP_KEY = 'deck_master_pro_v1';
  const AP = { m: null, km: {}, duck: {}, duckT: {}, hang: {}, rg: {}, rgDb: {}, hist: [], histAt: 0, src: 'master', specPeak: [], lvl: {}, vad: {} };
  const EQ_SPEC = [
    { type: 'lowshelf', frequency: 105 }, { type: 'peaking', frequency: 400, Q: 1 }, { type: 'peaking', frequency: 1500, Q: 1 },
    { type: 'peaking', frequency: 4000, Q: 1 }, { type: 'highshelf', frequency: 10000 }
  ];
  function apLoad() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(AP_KEY) || '{}') || {}; } catch (e) {}
    return Object.assign({ eq: [0, 0, 0, 0, 0], eqOn: true, width: 100, bal: 0, target: -14 }, o);
  }
  AP.m = apLoad();
  function apSave() { try { localStorage.setItem(AP_KEY, JSON.stringify(AP.m)); } catch (e) {} }
  const apGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const apPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) {} };
  const apLufs = (ms) => ms > 0 ? -0.691 + 10 * Math.log10(ms) : -Infinity;

  // ——— Stereo stage (width + balance) ———
  function apMakeStage(ac) {
    const input = ac.createGain(), split = ac.createChannelSplitter(2), merge = ac.createChannelMerger(2);
    const g = { LL: ac.createGain(), RL: ac.createGain(), LR: ac.createGain(), RR: ac.createGain() };
    input.connect(split);
    split.connect(g.LL, 0); split.connect(g.LR, 0); split.connect(g.RL, 1); split.connect(g.RR, 1);
    g.LL.connect(merge, 0, 0); g.RL.connect(merge, 0, 0); g.LR.connect(merge, 0, 1); g.RR.connect(merge, 0, 1);
    const st = {
      input, output: merge, w: 1, b: 0,
      set(w, bal, fast) {
        st.w = w; st.b = bal;
        const a = (1 + w) / 2, b = (1 - w) / 2;
        const gl = bal > 0 ? 1 - bal : 1, gr = bal < 0 ? 1 + bal : 1;
        const t = ac.currentTime, tc = fast ? 0.001 : 0.04;
        g.LL.gain.setTargetAtTime(a * gl, t, tc); g.RL.gain.setTargetAtTime(b * gl, t, tc);
        g.LR.gain.setTargetAtTime(b * gr, t, tc); g.RR.gain.setTargetAtTime(a * gr, t, tc);
      },
      dispose() { [input, split, merge, g.LL, g.RL, g.LR, g.RR].forEach(n => { try { n.disconnect(); } catch (e) {} }); }
    };
    st.set(1, 0, true);
    return st;
  }

  // ——— K-weighted loudness meter (ITU-R BS.1770 shape: shelf + high-pass, gated) ———
  function apKMeter(ac, src) {
    const hs = ac.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = 1500; hs.gain.value = 4;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = 0.5;
    const sp = ac.createChannelSplitter(2);
    const aL = ac.createAnalyser(), aR = ac.createAnalyser();
    aL.fftSize = aR.fftSize = 8192; aL.smoothingTimeConstant = aR.smoothingTimeConstant = 0;
    const sink = ac.createGain(); sink.gain.value = 0;
    src.connect(hs); hs.connect(hp); hp.connect(sp); sp.connect(aL, 0); sp.connect(aR, 1);
    aL.connect(sink); aR.connect(sink); sink.connect(ac.destination);
    const bufL = new Float32Array(8192), bufR = new Float32Array(8192);
    const km = {
      blocks: [], n: new Float64Array(800), p: new Float64Array(800), active: 0, src,
      tick() {
        const N = Math.round(ac.sampleRate * 0.1);
        aL.getFloatTimeDomainData(bufL); aR.getFloatTimeDomainData(bufR);
        let sl = 0, sr = 0;
        for (let k = 8192 - N; k < 8192; k++) { sl += bufL[k] * bufL[k]; sr += bufR[k] * bufR[k]; }
        const ms = (sl + sr) / N;
        km.blocks.push(ms);
        if (km.blocks.length > 300) km.blocks.shift();
        if (km.blocks.length >= 4) {
          const b = km.blocks.slice(-4), m4 = (b[0] + b[1] + b[2] + b[3]) / 4;
          const l = apLufs(m4);
          if (l > -70) { const idx = Math.min(799, Math.floor((l + 70) * 10)); km.n[idx]++; km.p[idx] += m4; km.active++; }
        }
      },
      mean(k) { const b = km.blocks.slice(-k); if (!b.length) return 0; return b.reduce((a, x) => a + x, 0) / b.length; },
      momentary() { return apLufs(km.mean(4)); },
      short() { return apLufs(km.mean(30)); },
      integrated() {
        let n = 0, p = 0;
        for (let k = 0; k < 800; k++) { n += km.n[k]; p += km.p[k]; }
        if (!n) return -Infinity;
        const gate = apLufs(p / n) - 10;
        n = 0; p = 0;
        for (let k = Math.max(0, Math.floor((gate + 70) * 10)); k < 800; k++) { n += km.n[k]; p += km.p[k]; }
        return n ? apLufs(p / n) : -Infinity;
      },
      reset() { km.blocks = []; km.n.fill(0); km.p.fill(0); km.active = 0; },
      dispose() { [hs, hp, sp, aL, aR, sink].forEach(n => { try { n.disconnect(); } catch (e) {} }); try { src.disconnect(hs); } catch (e) {} }
    };
    return km;
  }

  // ——— Master bus: EQ + stage + meters, spliced into the existing chain ———
  function apRewireMaster() {
    const m = deckMaster;
    if (!m || m.pro || !deckAC) return;
    const ac = deckAC;
    try { m.gain.disconnect(); } catch (e) {}
    const eq = EQ_SPEC.map((sp) => { const b = ac.createBiquadFilter(); b.type = sp.type; b.frequency.value = sp.frequency; if (sp.Q) b.Q.value = sp.Q; b.gain.value = 0; return b; });
    let prev = m.gain;
    eq.forEach((b) => { prev.connect(b); prev = b; });
    const stage = apMakeStage(ac);
    prev.connect(stage.input);
    stage.output.connect(m.comp || m.lim || ac.destination);
    const tapSrc = m.lim || m.comp || stage.output;
    const spec = ac.createAnalyser(); spec.fftSize = 4096; spec.smoothingTimeConstant = 0.75;
    tapSrc.connect(spec);
    const sinkG = ac.createGain(); sinkG.gain.value = 0; spec.connect(sinkG); sinkG.connect(ac.destination);
    m.pro = { eq, stage, spec, km: apKMeter(ac, tapSrc) };
    apApplyMaster();
  }
  function apApplyMaster() {
    const p = deckMaster && deckMaster.pro;
    if (!p || !deckAC) return;
    const t = deckAC.currentTime;
    p.eq.forEach((b, k) => b.gain.setTargetAtTime(AP.m.eqOn ? Math.max(-12, Math.min(12, +AP.m.eq[k] || 0)) : 0, t, 0.03));
    p.stage.set(Math.max(0, Math.min(2, AP.m.width / 100)), Math.max(-1, Math.min(1, AP.m.bal / 100)));
  }
  const __ensureMasterAp = deckEnsureMaster;
  deckEnsureMaster = function() {
    const g = __ensureMasterAp.apply(this, arguments);
    try { apRewireMaster(); } catch (e) {}
    return g;
  };

  // ——— Per-slot: apg (duck × leveling) → width stage before the pan ———
  const __attachAp = deckAttachSlotAudio;
  deckAttachSlotAudio = function(i) {
    const r = __attachAp.apply(this, arguments);
    try {
      const n = deckAudioNodes && deckAudioNodes[i];
      if (n && !n.apg && n.analyser && n.pan && deckAC) {
        const ac = deckAC;
        n.apg = ac.createGain();
        n.aps = apMakeStage(ac);
        try { n.analyser.disconnect(n.pan); } catch (e) {}
        n.analyser.connect(n.apg); n.apg.connect(n.aps.input); n.aps.output.connect(n.pan);
        apApplySlot(i, true);
      }
    } catch (e) {}
    return r;
  };
  const __teardownAp = deckTeardownSlotAudio;
  deckTeardownSlotAudio = function(i) {
    try {
      const n = deckAudioNodes && deckAudioNodes[i];
      if (n) {
        if (n.apg) { try { n.apg.disconnect(); } catch (e) {} }
        if (n.aps) n.aps.dispose();
        if (n.route) { try { n.route.el.pause(); n.route.el.srcObject = null; n.route.dest.disconnect(); } catch (e) {} n.route = null; }
      }
      if (AP.km[i]) { AP.km[i].dispose(); delete AP.km[i]; }
    } catch (e) {}
    delete AP.duck[i]; delete AP.rgDb[i];
    return __teardownAp.apply(this, arguments);
  };
  function apApplySlot(i, fast) {
    const n = deckAudioNodes && deckAudioNodes[i];
    if (!n || !n.apg || !deckAC) return;
    const lin = (AP.duck[i] == null ? 1 : AP.duck[i]) * Math.pow(10, (AP.rgDb[i] || 0) / 20);
    n.apg.gain.setTargetAtTime(lin, deckAC.currentTime, fast ? 0.005 : 0.12);
    const st = deckSlotAudio(i);
    if (n.aps) n.aps.set(Math.max(0, Math.min(2, (st.width == null ? 100 : st.width) / 100)), 0, fast);
  }
  // Embeds duck through their volume API (native slots through apg above).
  const __focusScaleAp = deckFocusScale;
  deckFocusScale = function(i) {
    const base = __focusScaleAp.apply(this, arguments);
    if (deckAudioNodes && deckAudioNodes[i]) return base;
    return base * (AP.duck[i] == null ? 1 : AP.duck[i]);
  };
  const __applySlotAudioAp = deckApplySlotAudio;
  deckApplySlotAudio = function(i) {
    const r = __applySlotAudioAp.apply(this, arguments);
    try { apApplySlot(i, false); apRoute(i); } catch (e) {}
    return r;
  };

  // ——— Output routing ———
  async function apDevices(unlock) {
    try {
      let l = await navigator.mediaDevices.enumerateDevices();
      let outs = l.filter(d => d.kind === 'audiooutput');
      if (unlock && outs.some(d => !d.label)) {
        try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); l = await navigator.mediaDevices.enumerateDevices(); outs = l.filter(d => d.kind === 'audiooutput'); } catch (e) {}
      }
      return outs.map((d, k) => ({ id: d.deviceId, label: d.label || ('Output ' + (k + 1)) }));
    } catch (e) { return []; }
  }
  function apRoute(i) {
    const n = deckAudioNodes && deckAudioNodes[i];
    if (!n || !deckAC) return;
    const want = deckSlotAudio(i).out || '';
    if (want && want !== 'default' && 'setSinkId' in HTMLMediaElement.prototype) {
      if (n.route && n.route.id === want) { try { n.gain.disconnect(); } catch (e) {} n.gain.connect(n.route.dest); return; }
      if (n.routing) return;
      n.routing = true;
      (async () => {
        try {
          if (!n.route) { const dest = deckAC.createMediaStreamDestination(); const el = new Audio(); el.srcObject = dest.stream; n.route = { dest, el, id: '' }; }
          await n.route.el.setSinkId(want);
          n.route.id = want;
          await n.route.el.play().catch(() => {});
          try { n.gain.disconnect(); } catch (e) {}
          n.gain.connect(n.route.dest);
          errorLine.textContent = 'Slot ' + (i + 1) + ' audio → ' + (AP.devLabel && AP.devLabel[want] || 'selected output') + '.';
        } catch (e) { errorLine.textContent = 'Could not use that output device: ' + String((e && e.message) || e).slice(0, 80); deckSaveSlotAudio(i, { out: '' }); }
        n.routing = false;
      })();
    } else if (n.route) {
      try { n.route.el.pause(); n.route.el.srcObject = null; n.route.dest.disconnect(); } catch (e) {}
      n.route = null;
      __applySlotAudioAp(i);
    }
  }
  async function apMasterOut(id) {
    try {
      if (!deckAC) deckEnsureAC();
      if (deckAC && deckAC.setSinkId) { await deckAC.setSinkId(id && id !== 'default' ? id : ''); apPut('deck_master_out', id || ''); errorLine.textContent = 'Master output: ' + (AP.devLabel && AP.devLabel[id] || 'system default') + '.'; return true; }
    } catch (e) { errorLine.textContent = 'Could not switch the output: ' + String((e && e.message) || e).slice(0, 80); }
    return false;
  }
  setTimeout(() => { const id = apGet('deck_master_out', ''); if (id) apMasterOut(id); }, 2500);

  // ——— EQ presets (with share codes) ———
  const EQ_BUILTIN = {
    'Flat': { eq: [0, 0, 0, 0, 0], comp: false },
    'Voice': { eq: [-6, -2, 3, 4, -3], comp: true },
    'Bass boost': { eq: [8, 4, 0, 0, 1], comp: false },
    'Night mode': { eq: [-2, 0, 0, -3, -5], comp: true }
  };
  function eqCustom() { try { return JSON.parse(apGet('deck_eq_presets_v1', '{}')) || {}; } catch (e) { return {}; } }
  function eqAll() { return Object.assign({}, EQ_BUILTIN, eqCustom()); }
  function eqEncode(name, p) {
    const j = JSON.stringify({ n: String(name).slice(0, 30), e: p.eq.map(x => Math.max(-12, Math.min(12, x | 0))), c: p.comp ? 1 : 0 });
    return 'deckeq1.' + btoa(unescape(encodeURIComponent(j))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function eqDecode(code) {
    try {
      const m = /deckeq1\.([A-Za-z0-9_-]+)/.exec(String(code || ''));
      if (!m) return null;
      const b = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const j = JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))));
      if (!Array.isArray(j.e) || j.e.length !== 5) return null;
      return { name: String(j.n || 'Imported'), preset: { eq: j.e.map(x => Math.max(-12, Math.min(12, +x || 0))), comp: !!j.c } };
    } catch (e) { return null; }
  }
  function eqApplySlot(i, name) {
    const p = eqAll()[name];
    if (!p || !slots[i]) return false;
    deckSaveSlotAudio(i, { eq: p.eq.slice(), comp: !!p.comp });
    try { deckAttachSlotAudio(i); deckApplySlotAudio(i); } catch (e) {}
    try { renderMixer(); } catch (e) {}
    errorLine.textContent = 'Slot ' + (i + 1) + ' EQ: ' + name + '.';
    return true;
  }
  async function eqCopy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
  }
  const __mixEqRowAp = deckMixEqRow;
  deckMixEqRow = function(idx, st) {
    const row = __mixEqRowAp.apply(this, arguments);
    try {
      const extra = document.createElement('div');
      extra.className = 'ap-eqx';
      extra.innerHTML = '<span class="ap-lab">Preset</span><span class="ap-pre"></span>' +
        '<button type="button" class="mix-chan" data-a="save" title="Save the current curve as a preset">Save…</button><button type="button" class="mix-chan" data-a="share" title="Copy a share code for the current curve">Share</button><button type="button" class="mix-chan" data-a="import" title="Paste a deckeq1.… code">Import…</button>' +
        '<span class="ap-lab">Width</span><input type="range" class="ap-w" min="0" max="200" step="5" value="' + (st.width == null ? 100 : st.width) + '" title="Stereo width: 0 = mono, 100 = as recorded, 200 = extra wide"><span class="ap-wv">' + (st.width == null ? 100 : st.width) + '%</span>' +
        '<span class="ap-lab">Output</span><select class="ap-out" title="Send this slot to another audio device"><option value="">System default</option></select>';
      const pre = extra.querySelector('.ap-pre');
      const paintPre = () => { pre.innerHTML = Object.keys(eqAll()).map(n => '<button type="button" class="mix-chan" data-p="' + escHtml(n) + '">' + escHtml(n) + '</button>').join(''); };
      paintPre();
      pre.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) eqApplySlot(idx, b.dataset.p); });
      extra.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const cur = deckSlotAudio(idx);
        if (b.dataset.a === 'save') {
          const name = window.prompt('Name this EQ preset:', 'My preset');
          if (!name || !name.trim()) return;
          const c = eqCustom(); c[name.trim().slice(0, 30)] = { eq: cur.eq.slice(), comp: !!cur.comp }; apPut('deck_eq_presets_v1', JSON.stringify(c));
          paintPre(); errorLine.textContent = 'Saved EQ preset “' + name.trim() + '”.';
        } else if (b.dataset.a === 'share') {
          const code = eqEncode('Shared EQ', { eq: cur.eq, comp: cur.comp });
          errorLine.textContent = (await eqCopy(code)) ? 'EQ code copied — paste it into another Deck (Import…).' : code;
        } else if (b.dataset.a === 'import') {
          const dec = eqDecode(window.prompt('Paste an EQ code (deckeq1.…):', ''));
          if (!dec) { errorLine.textContent = 'That is not a Deck EQ code.'; return; }
          const c = eqCustom(); c[dec.name] = dec.preset; apPut('deck_eq_presets_v1', JSON.stringify(c));
          paintPre(); eqApplySlot(idx, dec.name);
        }
      });
      const w = extra.querySelector('.ap-w'), wv = extra.querySelector('.ap-wv');
      w.addEventListener('input', () => { wv.textContent = w.value + '%'; deckSaveSlotAudio(idx, { width: +w.value }); try { deckAttachSlotAudio(idx); } catch (err) {} apApplySlot(idx, true); });
      const sel = extra.querySelector('.ap-out');
      const fill = async (unlock) => {
        const devs = await apDevices(unlock);
        AP.devLabel = AP.devLabel || {}; devs.forEach(d => { AP.devLabel[d.id] = d.label; });
        const cur = deckSlotAudio(idx).out || '';
        sel.innerHTML = '<option value="">System default</option>' + devs.filter(d => d.id !== 'default').map(d => '<option value="' + escHtml(d.id) + '"' + (d.id === cur ? ' selected' : '') + '>' + escHtml(d.label) + '</option>').join('');
      };
      fill(false);
      sel.addEventListener('focus', () => fill(true));
      sel.addEventListener('change', () => { deckSaveSlotAudio(idx, { out: sel.value }); try { deckAttachSlotAudio(idx); deckApplySlotAudio(idx); } catch (err) {} });
      row.appendChild(extra);
    } catch (e) {}
    return row;
  };

  // ——— Per-slot meters, leveling, speech ducking ———
  const apNativeSlots = () => { const out = []; for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && deckAudioNodes && deckAudioNodes[i] && deckAudioNodes[i].analyser) out.push(i); return out; };
  function apKm(i) {
    const n = deckAudioNodes && deckAudioNodes[i];
    if (!n || !n.analyser || !deckAC) return null;
    if (AP.km[i] && AP.km[i].src === n.analyser) return AP.km[i];
    if (AP.km[i]) AP.km[i].dispose();
    AP.km[i] = apKMeter(deckAC, n.analyser);
    return AP.km[i];
  }
  const levelOn = () => apGet('deck_level_on', '0') === '1';
  const levelTarget = () => parseFloat(apGet('deck_level_target', '-16')) || -16;
  const levelMinBlocks = () => Math.max(20, Math.round((parseFloat(apGet('deck_level_min_s', '10')) || 10) * 10));
  const duckOn = () => apGet('deck_autoduck', '0') === '1';
  const duckDb = () => Math.max(3, Math.min(30, parseFloat(apGet('deck_duck_db', '12')) || 12));
  function apVad(i) {
    // Speech = quiet floor cleared, energy concentrated in the voice band, and
    // syllable-like bursts (loudness that keeps rising and falling).
    const n = deckAudioNodes && deckAudioNodes[i];
    if (!n || !n.analyser) return null;
    const v = AP.vad[i] || (AP.vad[i] = { fr: [], fb: new Float32Array(n.analyser.frequencyBinCount), tb: new Float32Array(n.analyser.fftSize) });
    n.analyser.getFloatTimeDomainData(v.tb);
    let ms = 0; for (let k = 0; k < v.tb.length; k++) ms += v.tb[k] * v.tb[k];
    ms /= v.tb.length;
    const db = ms > 0 ? 10 * Math.log10(ms) : -120;
    v.fr.push(ms); if (v.fr.length > 12) v.fr.shift();
    n.analyser.getFloatFrequencyData(v.fb);
    const bw = deckAC.sampleRate / 2 / v.fb.length;
    let voice = 0, all = 0;
    for (let k = 1; k < v.fb.length; k++) { const f = k * bw; const e = Math.pow(10, Math.max(-140, v.fb[k]) / 10); all += e; if (f >= 150 && f <= 3800) voice += e; }
    const ratio = all > 0 ? voice / all : 0;
    const mean = v.fr.reduce((a, x) => a + x, 0) / v.fr.length;
    const sd = Math.sqrt(v.fr.reduce((a, x) => a + (x - mean) * (x - mean), 0) / v.fr.length);
    const cv = mean > 0 ? sd / mean : 0;
    return { db, ratio, cv, speech: db > -50 && ratio > 0.5 && cv > 0.2 };
  }
  function apSpeechIn(i) {
    const s = slots[i];
    if (!s || effectiveMuted(i) || s.userPaused) return false;
    const n = deckAudioNodes && deckAudioNodes[i];
    if (n && n.analyser) { const r = apVad(i); return !!(r && r.speech); }
    // Embeds expose no audio: a talking stream counts as speech (Settings).
    if (apGet('deck_duck_embeds', '1') !== '1') return false;
    const k = s.parsed && s.parsed.kind;
    return k === 'twitch' || k === 'kick' || k === 'youtube' || k === 'youtube-channel' || k === 'twitch-vod' && !n;
  }
  function apAudioTick() {
    const ac = deckAC;
    // Meters for the slots being looked at or leveled.
    const wantSlots = levelOn() ? apNativeSlots() : (AP.src !== 'master' && deckMixerIsOpen() ? [+AP.src] : []);
    wantSlots.forEach((i) => { const k = apKm(i); if (k) k.tick(); });
    Object.keys(AP.km).forEach((i) => { if (wantSlots.indexOf(+i) < 0 || !slots[i]) { AP.km[i].dispose(); delete AP.km[i]; } });
    // Leveling
    for (let i = 0; i < MAX_SLOTS; i++) {
      const km = AP.km[i], s = slots[i];
      if (!levelOn() || !km || !s || (deckSlotAudio(i).norm)) { if (AP.rgDb[i]) { AP.rgDb[i] = 0; apApplySlot(i, false); } continue; }
      if (km.active < levelMinBlocks()) continue;
      const I = km.integrated();
      if (!isFinite(I)) continue;
      const want = Math.max(-14, Math.min(10, levelTarget() - I));
      const cur = AP.rgDb[i] || 0;
      const step = Math.max(-0.05, Math.min(0.05, want - cur));   // ≈0.5 dB/s
      if (Math.abs(want - cur) > 0.1) { AP.rgDb[i] = cur + step; apApplySlot(i, false); }
    }
    // Auto-duck
    if (!duckOn()) { Object.keys(AP.duck).forEach((k) => { if (AP.duck[k] !== 1) { AP.duck[k] = 1; apApplySlot(+k, false); AP.duckDirty = true; } }); if (AP.duckDirty) { AP.duckDirty = false; try { deckApplyAudioFocus(); } catch (e) {} } return; }
    const speech = slots[activeSlot] ? apSpeechIn(activeSlot) : false;
    const now = Date.now();
    if (speech) AP.speechAt = now;
    const ducking = speech || (AP.speechAt && now - AP.speechAt < 900);
    const lin = Math.pow(10, -duckDb() / 20);
    let embedChanged = false;
    for (let i = 0; i < layoutCount; i++) {
      if (!slots[i] || i === activeSlot) { if (AP.duck[i] != null && AP.duck[i] !== 1) { AP.duck[i] = 1; apApplySlot(i, false); embedChanged = true; } continue; }
      const target = ducking ? lin : 1;
      if (AP.duck[i] !== target) {
        AP.duck[i] = target;
        apApplySlot(i, false);
        if (!(deckAudioNodes && deckAudioNodes[i])) embedChanged = true;
      }
    }
    if (embedChanged) { try { deckApplyAudioFocus(); } catch (e) {} }
    AP.ducking = !!ducking;
  }
  setInterval(() => { try { apAudioTick(); } catch (e) {} }, 100);
  const __loadUrlAp = loadUrl;
  loadUrl = async function(raw, targetSlot) {
    const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
    try { if (AP.km[slot]) AP.km[slot].reset(); AP.rgDb[slot] = 0; delete AP.vad[slot]; } catch (e) {}
    return __loadUrlAp.apply(this, arguments);
  };

  // ——— Master loudness tick + history ———
  setInterval(() => {
    try {
      const p = deckMaster && deckMaster.pro;
      if (!p) return;
      p.km.tick();
      const now = Date.now();
      if (now - AP.histAt >= 1000) {
        AP.histAt = now;
        const sHist = p.km.short();
        AP.hist.push({ t: now, s: sHist, m: p.km.momentary() });
        if (AP.hist.length > 600) AP.hist.shift();
        const src = AP.src !== 'master' ? AP.km[AP.src] : null;
        if (src) { const arr = AP.lvl[AP.src] || (AP.lvl[AP.src] = []); arr.push({ t: now, s: src.short() }); if (arr.length > 600) arr.shift(); }
      }
    } catch (e) {}
  }, 100);
  function apPeakDb() {
    const p = deckMaster && deckMaster.pro;
    if (!p) return -Infinity;
    const buf = AP._pk || (AP._pk = new Float32Array(2048));
    p.spec.getFloatTimeDomainData(buf);
    let pk = 0; for (let k = 0; k < buf.length; k++) { const a = Math.abs(buf[k]); if (a > pk) pk = a; }
    return pk > 0 ? 20 * Math.log10(pk) : -Infinity;
  }

  // ——— Mixer UI ———
  const fmtL = (x) => isFinite(x) ? x.toFixed(1) : '−∞';
  function apBuildUi() {
    const panel = document.getElementById('mixerPanel'), after = document.getElementById('mixMasterRow');
    if (!panel || !after || document.getElementById('mixPro')) return;
    const box = document.createElement('div');
    box.id = 'mixPro';
    box.className = 'mix-pro';
    box.innerHTML =
      '<div class="mp-line">' +
      '<label class="mp-t" data-tip="EQ on the master bus (after every slot is summed)" data-tip-pos="below"><input type="checkbox" id="mpEqOn"> EQ</label>' +
      '<span class="mp-bands" id="mpBands"></span>' +
      '<select id="mpPreset" data-tip="Master EQ preset" data-tip-pos="below"><option value="">Preset…</option></select></div>' +
      '<div class="mp-line"><span class="mp-lab">Width</span><input type="range" id="mpWidth" min="0" max="200" step="5"><span class="mp-v" id="mpWidthV"></span>' +
      '<span class="mp-lab">Balance</span><input type="range" id="mpBal" min="-100" max="100" step="5"><span class="mp-v" id="mpBalV"></span>' +
      '<span class="mp-lab">Output</span><select id="mpOut" data-tip="Send the whole mix to another audio device" data-tip-pos="below"><option value="">System default</option></select></div>' +
      '<div class="mp-line mp-meters"><span class="mp-lu"><em>M</em><b id="mpM">−∞</b></span><span class="mp-lu"><em>S</em><b id="mpS">−∞</b></span><span class="mp-lu big"><em>INT LUFS</em><b id="mpI">−∞</b></span><span class="mp-lu"><em>PEAK dB</em><b id="mpP">−∞</b></span><span class="mp-lu"><em>LIM GR</em><b id="mpGR">0.0</b></span>' +
      '<select id="mpTarget" data-tip="Target loudness line" data-tip-pos="below"><option value="-14">−14 streaming</option><option value="-16">−16 podcast</option><option value="-23">−23 broadcast</option></select><button type="button" id="mpReset" class="mix-chan" data-tip="Restart the integrated measurement" data-tip-pos="below">Reset</button></div>' +
      '<div class="mp-line"><label class="mp-t" data-tip="When the active slot has speech, the other slots drop" data-tip-pos="below"><input type="checkbox" id="mpDuck"> Auto-duck others</label><select id="mpDuckDb"><option value="6">−6 dB</option><option value="9">−9 dB</option><option value="12">−12 dB</option><option value="18">−18 dB</option></select>' +
      '<label class="mp-t" data-tip="Live embeds (YouTube / Twitch / Kick) expose no audio: treat them as speech" data-tip-pos="below"><input type="checkbox" id="mpDuckEmb"> embeds count as speech</label>' +
      '<label class="mp-t" data-tip="Measure each slot’s loudness and level them to one target (ReplayGain-style)" data-tip-pos="below"><input type="checkbox" id="mpLevel"> Level slots to</label><select id="mpLevelT"><option value="-14">−14</option><option value="-16">−16</option><option value="-18">−18</option><option value="-23">−23</option></select><span class="mp-lab">LUFS</span></div>' +
      '<div class="mp-line"><span class="mp-lab">Analyzer</span><select id="mpSrc"></select><span class="mp-hint" id="mpHint"></span></div>' +
      '<div class="mp-cvs"><canvas id="mpSpec" width="520" height="96"></canvas><canvas id="mpHist" width="520" height="96"></canvas></div>';
    after.insertAdjacentElement('afterend', box);
    // Collapsible MASTER PRO (default collapsed): the full EQ/loudness
    // board hides behind one header row until opened.
    try {
      const open0 = (function() { try { return localStorage.getItem('deck_mixpro_open') === '1'; } catch (e) { return false; } })();
      const body = document.createElement('div');
      body.className = 'mix-pro-body';
      while (box.firstChild) body.appendChild(box.firstChild);
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'mix-pro-head';
      head.innerHTML = '<b>MASTER PRO</b><span>EQ · loudness · ducking · output</span><em></em>';
      const paintHead = () => { try { head.querySelector('em').textContent = box.classList.contains('open') ? '▾' : '▸'; } catch (e) {} };
      head.addEventListener('click', () => {
        const on = !box.classList.contains('open');
        box.classList.toggle('open', on);
        try { localStorage.setItem('deck_mixpro_open', on ? '1' : '0'); } catch (e) {}
        paintHead();
      });
      box.appendChild(head);
      box.appendChild(body);
      if (open0) box.classList.add('open');
      paintHead();
    } catch (e) {}
    const bands = box.querySelector('#mpBands');
    ['Bass', 'Low', 'Mid', 'High', 'Air'].forEach((nm, k) => {
      const s = document.createElement('span');
      s.className = 'eq-band';
      s.innerHTML = '<label>' + nm + '</label><input type="range" class="eq-slider" min="-12" max="12" step="1" value="' + (AP.m.eq[k] || 0) + '"><span class="eq-val">' + (AP.m.eq[k] || 0) + '</span>';
      s.querySelector('input').addEventListener('input', (e) => { AP.m.eq[k] = +e.target.value; s.querySelector('.eq-val').textContent = e.target.value; apSave(); try { deckEnsureMaster(); } catch (err) {} apApplyMaster(); });
      bands.appendChild(s);
    });
    const $ = (id) => box.querySelector('#' + id);
    const paintPresets = () => { $('mpPreset').innerHTML = '<option value="">Preset…</option>' + Object.keys(eqAll()).map(n => '<option value="' + escHtml(n) + '">' + escHtml(n) + '</option>').join('') + '<option value="__share">Share current…</option><option value="__import">Import code…</option>'; };
    paintPresets();
    $('mpPreset').addEventListener('change', async (e) => {
      const v = e.target.value; e.target.value = '';
      if (!v) return;
      if (v === '__share') { const code = eqEncode('Master EQ', { eq: AP.m.eq, comp: false }); errorLine.textContent = (await eqCopy(code)) ? 'Master EQ code copied.' : code; return; }
      if (v === '__import') { const dec = eqDecode(window.prompt('Paste an EQ code (deckeq1.…):', '')); if (!dec) { errorLine.textContent = 'That is not a Deck EQ code.'; return; } const c = eqCustom(); c[dec.name] = dec.preset; apPut('deck_eq_presets_v1', JSON.stringify(c)); paintPresets(); AP.m.eq = dec.preset.eq.slice(); }
      else AP.m.eq = eqAll()[v].eq.slice();
      apSave(); bands.querySelectorAll('.eq-slider').forEach((s, k) => { s.value = AP.m.eq[k]; s.parentElement.querySelector('.eq-val').textContent = AP.m.eq[k]; });
      try { deckEnsureMaster(); } catch (err) {} apApplyMaster();
      errorLine.textContent = 'Master EQ: ' + v + '.';
    });
    const eqOn = $('mpEqOn'); eqOn.checked = !!AP.m.eqOn;
    eqOn.addEventListener('change', () => { AP.m.eqOn = eqOn.checked; apSave(); try { deckEnsureMaster(); } catch (e) {} apApplyMaster(); });
    const w = $('mpWidth'), b = $('mpBal');
    w.value = AP.m.width; b.value = AP.m.bal;
    const paintWB = () => { $('mpWidthV').textContent = AP.m.width + '%'; $('mpBalV').textContent = AP.m.bal === 0 ? 'C' : (AP.m.bal < 0 ? 'L' + (-AP.m.bal) : 'R' + AP.m.bal); };
    paintWB();
    w.addEventListener('input', () => { AP.m.width = +w.value; paintWB(); apSave(); try { deckEnsureMaster(); } catch (e) {} apApplyMaster(); });
    b.addEventListener('input', () => { AP.m.bal = +b.value; paintWB(); apSave(); try { deckEnsureMaster(); } catch (e) {} apApplyMaster(); });
    const out = $('mpOut');
    const fillOut = async (unlock) => {
      const devs = await apDevices(unlock);
      AP.devLabel = AP.devLabel || {}; devs.forEach(d => { AP.devLabel[d.id] = d.label; });
      const cur = apGet('deck_master_out', '');
      out.innerHTML = '<option value="">System default</option>' + devs.filter(d => d.id !== 'default').map(d => '<option value="' + escHtml(d.id) + '"' + (d.id === cur ? ' selected' : '') + '>' + escHtml(d.label) + '</option>').join('');
    };
    // Listing devices spins up Chromium's audio + camera services (~200 MB
    // that never shut down again), so only list them once someone opens the
    // picker — or at launch when a saved output must be shown.
    if (apGet('deck_master_out', '')) fillOut(false);
    else out.innerHTML = '<option value="">System default</option>';
    out.addEventListener('pointerdown', () => { if (!out._filled) { out._filled = true; fillOut(true); } });
    out.addEventListener('focus', () => fillOut(true));
    out.addEventListener('change', () => apMasterOut(out.value));
    const tg = $('mpTarget'); tg.value = String(AP.m.target); tg.addEventListener('change', () => { AP.m.target = +tg.value; apSave(); });
    $('mpReset').addEventListener('click', () => { const p = deckMaster && deckMaster.pro; if (p) p.km.reset(); AP.hist = []; Object.keys(AP.km).forEach(k => AP.km[k].reset()); AP.lvl = {}; });
    const chk = (id, key, def) => { const el = $(id); el.checked = apGet(key, def) === '1'; el.addEventListener('change', () => { apPut(key, el.checked ? '1' : '0'); if (key === 'deck_autoduck' && !el.checked) apAudioTick(); if (key === 'deck_level_on') errorLine.textContent = el.checked ? 'Leveling slots to ' + levelTarget() + ' LUFS once each has ' + (levelMinBlocks() / 10) + ' s of program.' : 'Leveling off.'; }); };
    chk('mpDuck', 'deck_autoduck', '0'); chk('mpDuckEmb', 'deck_duck_embeds', '1'); chk('mpLevel', 'deck_level_on', '0');
    const dd = $('mpDuckDb'); dd.value = String(duckDb()); dd.addEventListener('change', () => apPut('deck_duck_db', dd.value));
    const lt = $('mpLevelT'); lt.value = String(levelTarget()); lt.addEventListener('change', () => apPut('deck_level_target', lt.value));
    $('mpSrc').addEventListener('change', (e) => { AP.src = e.target.value; });
    box._paintSrc = () => {
      const sel = $('mpSrc');
      const opts = ['<option value="master">Master mix</option>'];
      for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && deckAudioNodes && deckAudioNodes[i]) opts.push('<option value="' + i + '">Slot ' + (i + 1) + ' · ' + escHtml(String(slots[i].label || '').slice(0, 26)) + '</option>');
      const html = opts.join('');
      if (sel._html !== html) { sel._html = html; sel.innerHTML = html; }
      if (AP.src !== 'master' && !(slots[AP.src] && deckAudioNodes && deckAudioNodes[AP.src])) AP.src = 'master';
      sel.value = String(AP.src);
    };
  }
  function apDraw() {
    const box = document.getElementById('mixPro');
    if (!box) return;
    box._paintSrc && box._paintSrc();
    const p = deckMaster && deckMaster.pro;
    const $ = (id) => box.querySelector('#' + id);
    const master = AP.src === 'master';
    const km = master ? (p && p.km) : AP.km[AP.src];
    if (p) {
      $('mpM').textContent = fmtL(p.km.momentary()); $('mpS').textContent = fmtL(p.km.short());
      const I = p.km.integrated(); $('mpI').textContent = fmtL(I);
      const tgt = AP.m.target;
      $('mpI').className = isFinite(I) ? (Math.abs(I - tgt) <= 1 ? 'ok' : (I > tgt + 1 ? 'hot' : 'low')) : '';
      const pk = apPeakDb(); $('mpP').textContent = fmtL(pk); $('mpP').className = pk > -1 ? 'hot' : '';
      $('mpGR').textContent = fmtL(deckMaster.lim ? deckMaster.lim.reduction : 0);
    } else { $('mpHint').textContent = 'Play something on a native player (local / direct / Kick VOD) to see the master meters.'; }
    // Spectrum (log frequency).
    const cs = $('mpSpec'), sctx = cs.getContext('2d');
    sctx.fillStyle = '#10141a'; sctx.fillRect(0, 0, cs.width, cs.height);
    let an = null, sr = deckAC ? deckAC.sampleRate : 48000;
    if (master) an = p && p.spec; else { const n = deckAudioNodes && deckAudioNodes[AP.src]; an = n && n.analyser; }
    if (an) {
      const fb = new Uint8Array(an.frequencyBinCount);
      an.getByteFrequencyData(fb);
      const bars = 80, lo = Math.log(30), hi = Math.log(Math.min(18000, sr / 2));
      if (AP.specPeak.length !== bars) AP.specPeak = new Array(bars).fill(0);
      for (let k = 0; k < bars; k++) {
        const f0 = Math.exp(lo + (hi - lo) * k / bars), f1 = Math.exp(lo + (hi - lo) * (k + 1) / bars);
        const b0 = Math.floor(f0 / (sr / 2) * fb.length), b1 = Math.max(b0 + 1, Math.ceil(f1 / (sr / 2) * fb.length));
        let mx = 0; for (let b = b0; b < b1 && b < fb.length; b++) if (fb[b] > mx) mx = fb[b];
        const v = mx / 255;
        AP.specPeak[k] = Math.max(v, AP.specPeak[k] - 0.012);
        const bw = cs.width / bars, h = Math.round(v * (cs.height - 12));
        sctx.fillStyle = v > 0.9 ? '#ff5a36' : '#37c871';
        sctx.fillRect(Math.floor(k * bw), cs.height - 12 - h, Math.max(1, Math.floor(bw) - 1), h);
        sctx.fillStyle = 'rgba(255,255,255,.55)';
        sctx.fillRect(Math.floor(k * bw), cs.height - 12 - Math.round(AP.specPeak[k] * (cs.height - 12)), Math.max(1, Math.floor(bw) - 1), 1);
      }
      sctx.fillStyle = '#6b7482'; sctx.font = '10px Inter, sans-serif';
      [100, 1000, 10000].forEach((f) => { const x = (Math.log(f) - lo) / (hi - lo) * cs.width; sctx.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x, cs.height - 2); sctx.fillRect(x, cs.height - 12, 1, 3); });
    } else { sctx.fillStyle = '#6b7482'; sctx.font = '11px sans-serif'; sctx.fillText('No native audio to analyse yet.', 12, 20); }
    // Loudness history (short-term), target line, integrated.
    const ch = $('mpHist'), hctx = ch.getContext('2d');
    hctx.fillStyle = '#10141a'; hctx.fillRect(0, 0, ch.width, ch.height);
    const hist = master ? AP.hist.map(h => h.s) : (AP.lvl[AP.src] || []).map(h => h.s);
    const yOf = (l) => ch.height - 14 - Math.max(0, Math.min(1, (l + 50) / 45)) * (ch.height - 20);
    hctx.strokeStyle = '#2a3038'; hctx.lineWidth = 1;
    [-40, -30, -20, -10].forEach((l) => { hctx.beginPath(); hctx.moveTo(0, yOf(l)); hctx.lineTo(ch.width, yOf(l)); hctx.stroke(); hctx.fillStyle = '#6b7482'; hctx.font = '10px Inter, sans-serif'; hctx.fillText(String(l), 2, yOf(l) - 2); });
    hctx.strokeStyle = 'rgba(255,182,74,.8)'; hctx.setLineDash([4, 3]);
    const ty = yOf(master ? AP.m.target : levelTarget()); hctx.beginPath(); hctx.moveTo(0, ty); hctx.lineTo(ch.width, ty); hctx.stroke(); hctx.setLineDash([]);
    hctx.strokeStyle = '#4fc3ff'; hctx.lineWidth = 1.6; hctx.beginPath();
    let started = false;
    hist.forEach((l, k) => { const x = ch.width - (hist.length - 1 - k) * (ch.width / 600); const y = yOf(isFinite(l) ? l : -50); if (!started) { hctx.moveTo(x, y); started = true; } else hctx.lineTo(x, y); });
    hctx.stroke();
    hctx.fillStyle = '#9aa3b2'; hctx.font = '10px sans-serif';
    hctx.fillText((master ? 'Short-term loudness, last ' : 'Slot loudness, last ') + Math.round(hist.length / 60 * 10) / 10 + ' min · dashed = target ' + (master ? AP.m.target : levelTarget()) + ' LUFS', 30, 10);
    if (km && !master) { const I = km.integrated(); hctx.fillText('integrated ' + fmtL(I), ch.width - 100, 10); }
    $('mpHint').textContent = master ? '' : (levelOn() ? 'leveling gain ' + ((AP.rgDb[AP.src] || 0) >= 0 ? '+' : '') + (AP.rgDb[AP.src] || 0).toFixed(1) + ' dB' : '');
    if (AP.ducking) $('mpHint').textContent += (master ? '' : ' · ') + 'ducking others';
  }
  setInterval(() => { try { if (deckMixerIsOpen()) { apBuildUi(); apDraw(); } } catch (e) {} }, 100);
  try { apBuildUi(); } catch (e) {}
  const __setMixerOpenAp = setMixerOpen;
  setMixerOpen = function(open) {
    const r = __setMixerOpenAp.apply(this, arguments);
    if (open) { try { deckEnsureMaster(); } catch (e) {} }
    return r;
  };
  // The Reset button also resets the pro stage.
  (function() {
    const mr = document.getElementById('mixerReset');
    if (mr) mr.addEventListener('click', () => {
      AP.m = { eq: [0, 0, 0, 0, 0], eqOn: true, width: 100, bal: 0, target: AP.m.target }; apSave(); apApplyMaster();
      const box = document.getElementById('mixPro'); if (box) { box.remove(); apBuildUi(); }
      for (let i = 0; i < MAX_SLOTS; i++) { try { deckSaveSlotAudio(i, { width: 100, out: '' }); apApplySlot(i, false); } catch (e) {} }
    });
  })();

  // ——— Shortcuts / palette ———
  (function() {
    try {
      [
        { id: 'auto-duck', label: 'Auto-duck other slots on speech: on / off', def: '' },
        { id: 'level-slots', label: 'Level slots to one loudness: on / off', def: '' },
        { id: 'lufs-reset', label: 'Reset the loudness measurement', def: '' }
      ].forEach(d => { if (!DECK_SC.defs.some(x => x.id === d.id)) DECK_SC.defs.push(d); });
      deckRebuildShortcutIndex();
      const toggle = (key, name) => { const on = apGet(key, '0') !== '1'; apPut(key, on ? '1' : '0'); errorLine.textContent = name + (on ? ' on.' : ' off.'); const box = document.getElementById('mixPro'); if (box) { box.remove(); apBuildUi(); } };
      const resetL = () => { const p = deckMaster && deckMaster.pro; if (p) p.km.reset(); AP.hist = []; errorLine.textContent = 'Loudness measurement reset.'; };
      const __runAp = deckRunAction;
      deckRunAction = function(id) {
        if (id === 'auto-duck') { toggle('deck_autoduck', 'Auto-duck'); return true; }
        if (id === 'level-slots') { toggle('deck_level_on', 'Slot leveling'); return true; }
        if (id === 'lufs-reset') { resetL(); return true; }
        return __runAp.apply(this, arguments);
      };
      [
        { label: 'Auto-duck other slots on speech: on / off', run: () => deckRunAction('auto-duck'), hay: 'duck speech lower background' },
        { label: 'Level slots to one loudness (ReplayGain-style): on / off', run: () => deckRunAction('level-slots'), hay: 'normalize replaygain loudness level' },
        { label: 'Mixer: master EQ, loudness meter, output devices…', run: () => setMixerOpen(true), hay: 'lufs master eq limiter output device router spectrum' }
      ].forEach(x => deckPaletteExtra.push(x));
    } catch (e) {}
  })();
  try {
    Object.assign(window.__deck25, {
      apMaster: () => { const p = deckMaster && deckMaster.pro; return p ? { eq: AP.m.eq.slice(), width: AP.m.width, bal: AP.m.bal, short: p.km.short(), mom: p.km.momentary(), int: p.km.integrated(), peak: apPeakDb(), blocks: p.km.blocks.length } : null; },
      apSetMaster: (o) => { Object.assign(AP.m, o); apSave(); deckEnsureMaster(); apApplyMaster(); return AP.m; },
      apReset: () => { const p = deckMaster && deckMaster.pro; if (p) p.km.reset(); return true; },
      apSlot: (i) => { const n = deckAudioNodes && deckAudioNodes[i]; const k = AP.km[i]; return n ? { apg: n.apg ? n.apg.gain.value : null, duck: AP.duck[i], rgDb: AP.rgDb[i] || 0, lufs: k ? k.integrated() : null, active: k ? k.active : 0, width: n.aps ? n.aps.w : null, route: n.route ? n.route.id : null } : null; },
      apVad: (i) => apVad(i),
      apPreset: (i, name) => eqApplySlot(i, name),
      apEncode: (name, p) => eqEncode(name, p), apDecode: (c) => eqDecode(c),
      apDevices: (u) => apDevices(u),
      apDucking: () => !!AP.ducking,
      apUi: () => !!document.getElementById('mixPro'),
      loadInto: (u, s) => loadUrl(u, s),
      apSpecMax: () => { const p = deckMaster && deckMaster.pro; if (!p) return null; const fb = new Uint8Array(p.spec.frequencyBinCount); p.spec.getByteFrequencyData(fb); let mx = 0, at = 0; fb.forEach((v, k) => { if (v > mx) { mx = v; at = k; } }); return { mx, at, hz: at * deckAC.sampleRate / p.spec.fftSize, state: deckAC.state }; },
      apDraw: () => { try { apDraw(); return 'ok'; } catch (e) { return String(e && e.stack || e); } }
    });
  } catch (e) {}
