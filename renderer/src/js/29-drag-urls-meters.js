  // ——— Drag any library URL onto a slot to play it ———
  // Chips set their own drag data; a transparent per-frame catcher makes the
  // whole slot a drop target (iframes normally swallow drag/drop).
  try {
    frames.forEach((f) => {
      if (!f.querySelector('.drop-catcher')) {
        const c = document.createElement('div');
        c.className = 'drop-catcher';
        f.appendChild(c);
      }
    });
    document.addEventListener('dragstart', (e) => {
      const dt = e.dataTransfer;
      let ok = false;
      try {
        ok = !!(dt && dt.types && (dt.types.indexOf('application/x-deck-fav') >= 0 ||
          dt.types.indexOf('application/x-deck-recent') >= 0 ||
          dt.types.indexOf('application/x-deck-queue') >= 0 ||
          dt.types.indexOf('text/plain') >= 0));
      } catch (err) { ok = true; }
      if (ok) document.body.classList.add('deck-dragging');
    }, true);
    const endDrag = () => {
      document.body.classList.remove('deck-dragging');
      document.querySelectorAll('.drop-catcher.drag-over').forEach(c => c.classList.remove('drag-over'));
    };
    document.addEventListener('dragend', endDrag, true);
    document.addEventListener('drop', endDrag, true);
    frames.forEach((f) => {
      const c = f.querySelector('.drop-catcher');
      if (!c) return;
      c.addEventListener('dragover', (e) => {
        e.preventDefault();
        c.classList.add('drag-over');
        // Same copy/move agreement as the frame handler below (this runs
        // first; the frame's bubble handler re-asserts it).
        try {
          const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
          e.dataTransfer.dropEffect = types.indexOf('application/x-deck-slot') >= 0 ? 'move' : 'copy';
        } catch (err) {}
      });
      c.addEventListener('dragleave', () => c.classList.remove('drag-over'));
    });
  } catch (e) {}
  // -- True per-slot audio: one shared AudioContext, per-slot chain --
  // media -> source -> delay (lip-sync) -> [mono fold-down] -> analyser
  //   -> pan (balance) -> gain (volume/mute) -> destination
  // Native media only (local files, Kick/Twitch VOD HLS). YouTube keeps its
  // iframe volume API; live embeds expose mute only.
  const AUDIO_KEY = 'deck_audio_v1';
  var deckAC = null;
  var deckAudioNodes = {}; // i -> { media, src, delay, split, gL, gR, merge, analyser, pan, gain, mono }
  function deckAudioSettings() {
    var m = {};
    try { m = JSON.parse(localStorage.getItem(AUDIO_KEY) || '{}') || {}; } catch (e) { m = {}; }
    return m;
  }
  // MIDI slot control: notes [base..base+8] toggle mute 1–9,
  // notes [base+16..base+24] toggle solo 1–9. Any MIDI controller works.
  var deckMidiAccess = null;
  function deckMidiBase() {
    try { const v = parseInt(localStorage.getItem('deck_midi_base'), 10); if (isFinite(v)) return Math.max(0, Math.min(100, v)); } catch (e) {}
    return 36;
  }
  function deckMidiStatus(msg) {
    try { const el = document.getElementById('midiStatus'); if (el) el.textContent = msg || ''; } catch (e) {}
  }
  function deckMidiMessage(e) {
    try {
      const d = e.data || [];
      if (d[0] === undefined) return;
      const cmd = d[0] & 0xf0, n = d[1], v = d[2];
      if (cmd !== 0x90 || v === 0) return;
      const base = deckMidiBase();
      if (n >= base && n < base + 9) {
        const i = n - base;
        if (slots[i]) toggleMute(i);
      } else if (n >= base + 16 && n < base + 25) {
        const i = n - base - 16;
        if (slots[i]) toggleSolo(i);
      }
    } catch (err) {}
  }
  async function deckMidiEnsure() {
    try {
      const on = localStorage.getItem('deck_midi') === '1';
      if (!on) { deckMidiStatus(''); return false; }
      if (!navigator.requestMIDIAccess) { deckMidiStatus('no Web MIDI in this build'); return false; }
      if (!deckMidiAccess) {
        deckMidiAccess = await navigator.requestMIDIAccess({ sysex: false });
        deckMidiAccess.inputs.forEach(port => {
          try { port.onmidimessage = deckMidiMessage; } catch (e) {}
        });
        try {
          deckMidiAccess.onstatechange = () => {
            try { deckMidiAccess.inputs.forEach(port => { port.onmidimessage = deckMidiMessage; }); } catch (e) {}
          };
        } catch (e) {}
      }
      let n = 0;
      try { deckMidiAccess.inputs.forEach(() => n++); } catch (e) {}
      deckMidiStatus(n ? n + ' controller' + (n === 1 ? '' : 's') + ' · base ' + deckMidiBase() : 'enabled — plug in a controller');
      return n > 0;
    } catch (e) {
      deckMidiStatus('MIDI unavailable');
      return false;
    }
  }
  try { setTimeout(() => { deckMidiEnsure(); }, 3000); } catch (e) {}
  function deckSlotAudio(i) {
    var all = deckAudioSettings();
    var st = Object.assign({ vol: 100, pan: 0, mono: false, delayMs: 0, eq: [0, 0, 0, 0, 0], comp: false, ch: '', norm: false }, all[i] || {});
    if (!Array.isArray(st.eq) || st.eq.length !== 5) st.eq = [0, 0, 0, 0, 0];
    if (!st.ch) st.ch = st.mono ? 'mono' : 'stereo';
    return st;
  }
  function deckSaveSlotAudio(i, patch) {
    try {
      var all = deckAudioSettings();
      all[i] = Object.assign(deckSlotAudio(i), patch);
      localStorage.setItem(AUDIO_KEY, JSON.stringify(all));
    } catch (e) {}
  }
  var deckMaster = null;
  function deckMasterVol() {
    try {
      var v = parseInt(localStorage.getItem('deck_master_vol'), 10);
      if (!isFinite(v)) return 1;
      return Math.max(0, Math.min(150, v)) / 100;
    } catch (e) { return 1; }
  }
  // Shared master bus: every slot gain feeds masterGain → clip-guard
  // compressor → brick-wall limiter → destination. Created lazily.
  function deckMasterLimiterOn() {
    try { const v = localStorage.getItem('deck_master_limiter'); return v === null || v !== '0'; } catch (e) { return true; }
  }
  function deckApplyMasterLimiter() {
    try {
      const m = deckMaster;
      if (!m || !m.lim || !deckAC) return;
      const on = deckMasterLimiterOn();
      m.lim.threshold.setTargetAtTime(on ? -1.5 : 0, deckAC.currentTime, 0.02);
      m.lim.knee.setTargetAtTime(0, deckAC.currentTime, 0.02);
      m.lim.ratio.setTargetAtTime(on ? 20 : 1, deckAC.currentTime, 0.02);
      m.lim.attack.setTargetAtTime(0.002, deckAC.currentTime, 0.02);
      m.lim.release.setTargetAtTime(0.1, deckAC.currentTime, 0.02);
      const btn = document.getElementById('mixLimiter');
      if (btn) btn.classList.toggle('on', !!on);
    } catch (e) {}
  }
  function deckEnsureMaster() {
    try {
      var ac = deckEnsureAC();
      if (!ac) return null;
      if (!deckMaster || deckMaster.ctx !== ac) {
        var mg = ac.createGain();
        var comp = null;
        try {
          comp = ac.createDynamicsCompressor();
          comp.threshold.value = -6; comp.knee.value = 4; comp.ratio.value = 12;
          comp.attack.value = 0.003; comp.release.value = 0.2;
        } catch (e) { comp = null; }
        var lim = null;
        try {
          lim = ac.createDynamicsCompressor();
          lim.threshold.value = -1.5; lim.knee.value = 0; lim.ratio.value = 20;
          lim.attack.value = 0.002; lim.release.value = 0.1;
        } catch (e) { lim = null; }
        mg.gain.value = deckMasterVol();
        if (comp && lim) { mg.connect(comp); comp.connect(lim); lim.connect(ac.destination); }
        else if (comp) { mg.connect(comp); comp.connect(ac.destination); }
        else if (lim) { mg.connect(lim); lim.connect(ac.destination); }
        else mg.connect(ac.destination);
        deckMaster = { ctx: ac, gain: mg, comp: comp, lim: lim };
        try { deckApplyMasterLimiter(); } catch (e) {}
      }
      return deckMaster.gain;
    } catch (e) { return null; }
  }
  function deckEnsureAC() {
  function deckApplyMasterVol() {
    try {
      var m = deckEnsureMaster();
      if (m && deckAC) m.gain.setTargetAtTime(deckMasterVol(), deckAC.currentTime, 0.03);
      for (var k = 0; k < MAX_SLOTS; k++) { try { deckApplySlotAudio(k); } catch (e) {} }
    } catch (e) {}
  }
    try {
      if (!deckAC) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        deckAC = new AC({ latencyHint: 'interactive' });
      }
      if (deckAC.state === 'suspended') deckAC.resume().catch(function() {});
      return deckAC;
    } catch (e) { return null; }
  }
  try {
    document.addEventListener('pointerdown', function() { deckEnsureAC(); }, true);
    document.addEventListener('keydown', function() { deckEnsureAC(); }, true);
  } catch (e) {}
  function deckNativeMedia(i) {
    try {
      var s = slots[i];
      if (!s || !s.parsed) return null;
      var k = s.parsed.kind || '';
      if (!(k.indexOf('local') === 0 || k === 'kick-vod' || k === 'twitch-vod')) return null;
      return screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
    } catch (e) { return null; }
  }
  // Channel matrix: 'stereo' (pass-through) | 'mono' (fold-down) | 'left' / 'right'
  // (isolate one side to both ears — for language-split streams).
  function deckWireChan(i, nodes, mode) {
    var ac = deckAC;
    mode = (mode === 'mono' || mode === 'left' || mode === 'right') ? mode : 'stereo';
    try {
      if (nodes.split) { try { nodes.split.disconnect(); } catch (e) {} nodes.split = null; }
      if (nodes.gL) { try { nodes.gL.disconnect(); } catch (e) {} nodes.gL = null; }
      if (nodes.gR) { try { nodes.gR.disconnect(); } catch (e) {} nodes.gR = null; }
      if (nodes.merge) { try { nodes.merge.disconnect(); } catch (e) {} nodes.merge = null; }
      var head = nodes.matrixSrc || nodes.delay;
      try { head.disconnect(); } catch (e) {}
      if (mode !== 'stereo') {
        nodes.split = ac.createChannelSplitter(2);
        nodes.merge = ac.createChannelMerger(2);
        nodes.gL = ac.createGain();
        nodes.gR = ac.createGain();
        if (mode === 'mono') { nodes.gL.gain.value = 0.5; nodes.gR.gain.value = 0.5; }
        else if (mode === 'left') { nodes.gL.gain.value = 1; nodes.gR.gain.value = 0; }
        else { nodes.gL.gain.value = 0; nodes.gR.gain.value = 1; }
        head.connect(nodes.split);
        nodes.split.connect(nodes.gL, 0);
        nodes.split.connect(nodes.gR, 1);
        nodes.gL.connect(nodes.merge, 0, 0);
        nodes.gL.connect(nodes.merge, 0, 1);
        nodes.gR.connect(nodes.merge, 0, 0);
        nodes.gR.connect(nodes.merge, 0, 1);
        nodes.merge.connect(nodes.analyser);
      } else {
        head.connect(nodes.analyser);
      }
    } catch (e) {}
  }
  function deckWireMono(i, nodes, on) { deckWireChan(i, nodes, on ? 'mono' : 'stereo'); }
  function deckAttachSlotAudio(i) {
    try {
      var media = deckNativeMedia(i);
      if (!media) return false;
      if (media._deckSrc) {
        deckApplySlotAudio(i);
        return true;
      }
      var ac = deckEnsureAC();
      if (!ac) return false;
      var src = ac.createMediaElementSource(media);
      media._deckSrc = src;
      var delay = ac.createDelay(1.0);
      // Per-slot 5-band EQ (bass / low-mid / mid / high-mid / treble) + loudness compressor.
      var eq = [];
      try {
        [
          { type: 'lowshelf', frequency: 105 },
          { type: 'peaking', frequency: 400, Q: 1 },
          { type: 'peaking', frequency: 1500, Q: 1 },
          { type: 'peaking', frequency: 4000, Q: 1 },
          { type: 'highshelf', frequency: 10000 }
        ].forEach(function(sp) {
          var b = ac.createBiquadFilter();
          b.type = sp.type;
          b.frequency.value = sp.frequency;
          if (sp.Q) b.Q.value = sp.Q;
          b.gain.value = 0;
          eq.push(b);
        });
      } catch (e) { eq = []; }
      var comp = null;
      try {
        comp = ac.createDynamicsCompressor();
        // Passthrough until enabled: 0 dB threshold with 1:1 ratio does nothing.
        comp.threshold.value = 0; comp.knee.value = 0; comp.ratio.value = 1;
        comp.attack.value = 0.004; comp.release.value = 0.18;
      } catch (e) { comp = null; }
      var analyser = ac.createAnalyser();
      analyser.fftSize = 256;
      var pan = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
      var gain = ac.createGain();
      analyser.connect(pan);
      pan.connect(gain);
      try {
        // Swap-audio: this slot's video, another slot's sound. The gain
        // follows the SOURCE slot's mute/volume so M/S still behave.
        var af = deckAudioFrom(i);
        if (af >= 0 && deckAudioNodes[af] && deckAudioNodes[af].analyser) {
          try { gain.disconnect(); } catch (e) {}
          gain.connect(deckAudioNodes[af].analyser);
        } else {
          var bus = deckEnsureMaster();
          if (bus) gain.connect(bus);
          else gain.connect(ac.destination);
        }
      } catch (e) { try { gain.connect(ac.destination); } catch (err) {} }
      src.connect(delay);
      var matrixSrc = delay;
      eq.forEach(function(b) { matrixSrc.connect(b); matrixSrc = b; });
      if (comp) { matrixSrc.connect(comp); matrixSrc = comp; }
      var nodes = { media: media, src: src, delay: delay, eq: eq, comp: comp, matrixSrc: matrixSrc, analyser: analyser, pan: pan, gain: gain, mono: false, ch: 'stereo', split: null, gL: null, gR: null, merge: null };
      deckAudioNodes[i] = nodes;
      try { media.muted = false; if (media.volume !== 1) media.volume = 1; } catch (e) {}
      var st = deckSlotAudio(i);
      nodes.ch = st.ch || (st.mono ? 'mono' : 'stereo');
      deckWireChan(i, nodes, nodes.ch);
      nodes.mono = nodes.ch === 'mono';
      deckApplySlotAudio(i);
      return true;
    } catch (e) { return false; }
  }
  function deckTeardownSlotAudio(i) {
    try {
      var nodes = deckAudioNodes[i];
      if (nodes) {
        ['src', 'delay', 'split', 'gL', 'gR', 'merge', 'analyser', 'pan', 'gain', 'comp'].forEach(function(k) {
          try { if (nodes[k] && nodes[k].disconnect) nodes[k].disconnect(); } catch (e) {}
        });
        try { (nodes.eq || []).forEach(function(b) { try { b.disconnect(); } catch (e) {} }); } catch (e) {}
        delete deckAudioNodes[i];
      }
    } catch (e) {}
    try {
      var m = screens[i] && screens[i].querySelector('video, audio');
      if (m && m._deckSrc) { try { delete m._deckSrc; } catch (e) {} }
    } catch (e) {}
  }
  function deckApplySlotAudio(i) {
    try {
      var s = slots[i];
      var nodes = deckAudioNodes[i];
      if (!s || !nodes) return false;
      // Swap-audio may have been set/changed after attach: re-point the gain
      // at the source analyser (or back to the master bus).
      try {
        var af = deckAudioFrom(i);
        if (af >= 0 && deckAudioNodes[af] && deckAudioNodes[af].analyser) {
          try { nodes.gain.disconnect(); } catch (e) {}
          try { nodes.gain.connect(deckAudioNodes[af].analyser); } catch (e) {}
        } else {
          var wantBus = null;
          try { wantBus = deckEnsureMaster() || (deckAC && deckAC.destination); } catch (e) {}
          try { nodes.gain.disconnect(); } catch (e) {}
          if (wantBus) { try { nodes.gain.connect(wantBus); } catch (e) {} }
        }
      } catch (e) {}
      var st = deckSlotAudio(i);
      var t = deckAC ? deckAC.currentTime : 0;
      var muted = effectiveMuted(i);
      var vol = Math.max(0, Math.min(100, (typeof st.vol === 'number') ? st.vol : 100)) / 100;
      try { vol = vol * (typeof deckFocusScale === 'function' ? deckFocusScale(i) : 1); } catch (e) {}
      try { vol = vol * deckMasterVol(); } catch (e) {}
      try { nodes.gain.gain.setTargetAtTime(muted ? 0 : vol * vol, t, 0.03); } catch (e) {}
      try {
        if (nodes.pan && nodes.pan.pan) nodes.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, (st.pan || 0) / 100)), t, 0.03);
      } catch (e) {}
      try { nodes.delay.delayTime.setTargetAtTime(Math.max(0, Math.min(500, st.delayMs || 0)) / 1000, t, 0.03); } catch (e) {}
      // 5-band EQ gains (dB, clamped ±12).
      try {
        if (nodes.eq && nodes.eq.length === 5) {
          for (var b = 0; b < 5; b++) {
            nodes.eq[b].gain.setTargetAtTime(Math.max(-12, Math.min(12, +((st.eq || [])[b]) || 0)), t, 0.03);
          }
        }
      } catch (e) {}
      // Loudness compressor: passthrough (0 dB / 1:1) until enabled.
      try {
        if (nodes.comp) {
          var compOn = !!st.comp;
          nodes.comp.threshold.setTargetAtTime(compOn ? -18 : 0, t, 0.05);
          nodes.comp.knee.setTargetAtTime(compOn ? 12 : 0, t, 0.05);
          nodes.comp.ratio.setTargetAtTime(compOn ? 8 : 1, t, 0.05);
        }
      } catch (e) {}
      var wantCh = st.ch || (st.mono ? 'mono' : 'stereo');
      if (wantCh !== (nodes.ch || 'stereo')) {
        deckWireChan(i, nodes, wantCh);
        nodes.ch = wantCh;
        nodes.mono = wantCh === 'mono';
      }
      return true;
    } catch (e) { return false; }
  }
  // Per-channel volume memory: returning to a streamer restores its volume.
  // Slot notes/tags are keyed by canonical URL (not slot index) so they
  // survive reloads and are searchable anywhere — including scopes where the
  // live slots array isn't directly visible.
  const SLOT_NOTES_KEY = 'deck_slot_notes_v1';
  function deckSlotNoteKey(url) {
    try {
      if (typeof deckCanonUrl === 'function') { const c = deckCanonUrl(url); if (c) return String(c); }
    } catch (e) {}
    return String(url || '');
  }
  function deckSlotNoteGet(url) {
    try {
      const all = JSON.parse(localStorage.getItem(SLOT_NOTES_KEY) || '{}') || {};
      return all[deckSlotNoteKey(url)] || null;
    } catch (e) { return null; }
  }
  function deckSlotNoteSet(url, note, tags, label) {
    try {
      const key = deckSlotNoteKey(url);
      if (!key) return;
      let all = {};
      try { all = JSON.parse(localStorage.getItem(SLOT_NOTES_KEY) || '{}') || {}; } catch (e) {}
      const n = String(note || '').slice(0, 120), t = String(tags || '').slice(0, 120);
      if (!n && !t) { delete all[key]; }
      else all[key] = { note: n, tags: t, label: String(label || '').slice(0, 80), ts: Date.now() };
      const keys = Object.keys(all);
      if (keys.length > 300) {
        keys.sort((a, b) => (all[a].ts || 0) - (all[b].ts || 0));
        keys.slice(0, keys.length - 300).forEach(k => delete all[k]);
      }
      localStorage.setItem(SLOT_NOTES_KEY, JSON.stringify(all));
    } catch (e) {}
  }
  function deckVolMemKey(i, parsed) {    try {
      var p = parsed || (slots[i] && slots[i].parsed);
      if (!p) return null;
      var k = p.kind || '';
      var id = p.channel || p.video || p.id || p.clip || '';
      if (!id) return null;
      return k + ':' + String(id).toLowerCase();
    } catch (e) { return null; }
  }
  function deckVolMemSave(i, v) {
    try {
      var key = deckVolMemKey(i);
      if (!key) return;
      v = Math.max(0, Math.min(100, parseInt(v, 10) || 0));
      var all = JSON.parse(localStorage.getItem('deck_volmem_v1') || '{}') || {};
      all[key] = v;
      localStorage.setItem('deck_volmem_v1', JSON.stringify(all));
    } catch (e) {}
  }
  function deckVolMemApply(slot, parsed) {
    // Called right after a slot loads: pre-seed the audio store + slider so
    // later native attach picks the remembered level up automatically.
    try {
      var all = JSON.parse(localStorage.getItem('deck_volmem_v1') || '{}') || {};
      var key = deckVolMemKey(slot, parsed);
      if (!key || !(key in all)) return;
      var v = Math.max(0, Math.min(100, parseInt(all[key], 10)));
      if (!isFinite(v)) return;
      try { deckSaveSlotAudio(slot, { vol: v }); } catch (e) {}
      try { if (slots[slot]) slots[slot].volume = v; } catch (e) {}
      try {
        var sl = document.querySelector('.vol-slider[data-slot="' + slot + '"]');
        if (sl) {
          sl.value = v;
          var lab = sl.parentElement && sl.parentElement.querySelector('.vol-val');
          if (lab) lab.textContent = String(v);
        }
      } catch (e) {}
      // YouTube embeds need the value pushed once the player is up.
      setTimeout(function() {
        try {
          var f = screens[slot] && screens[slot].querySelector('iframe[src*="youtube.com"]');
          if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [v] }), '*');
        } catch (e) {}
      }, 4000);
    } catch (e) {}
  }
  function deckSetSlotVol(i, v) {
    v = Math.max(0, Math.min(100, parseInt(v, 10) || 0));
    deckSaveSlotAudio(i, { vol: v });
    try { deckVolMemSave(i, v); } catch (e) {}
    if (slots[i]) slots[i].volume = v;
    var native = deckAttachSlotAudio(i);
    if (native) {
      if (slots[i]) { slots[i].muted = (v === 0); }
      deckApplySlotAudio(i);
      updateSlotChrome();
      renderMixer();
      return true;
    }
    var s = slots[i];
    if (s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
      var iframe = screens[i] && screens[i].querySelector('iframe');
      if (iframe) {
        try {
          iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [v] }), '*');
          iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: v === 0 ? 'mute' : 'unMute', args: [] }), '*');
        } catch (e) {}
      }
      return true;
    }
    return false;
  }
  function deckSetSlotPan(i, v) {
    v = Math.max(-100, Math.min(100, parseInt(v, 10) || 0));
    deckSaveSlotAudio(i, { pan: v });
    deckAttachSlotAudio(i);
    deckApplySlotAudio(i);
    renderMixer();
  }
  function deckSetSlotMono(i, on) {
    deckSaveSlotAudio(i, { mono: !!on, ch: on ? 'mono' : 'stereo' });
    deckAttachSlotAudio(i);
    deckApplySlotAudio(i);
    renderMixer();
    updateSlotChrome();
  }
  function deckSetSlotDelay(i, ms) {
    ms = Math.max(0, Math.min(500, parseInt(ms, 10) || 0));
    deckSaveSlotAudio(i, { delayMs: ms });
    deckAttachSlotAudio(i);
    deckApplySlotAudio(i);
    renderMixer();
  }
  // Channel mode: stereo / mono / left / right (language-split isolate).
  function deckSetSlotChan(i, mode) {
    mode = (mode === 'mono' || mode === 'left' || mode === 'right') ? mode : 'stereo';
    deckSaveSlotAudio(i, { ch: mode, mono: mode === 'mono' });
    deckAttachSlotAudio(i);
    deckApplySlotAudio(i);
    renderMixer();
    updateSlotChrome();
  }
  // 5-band EQ: band 0..4 (bass, low-mid, mid, high-mid, treble), dB clamped ±12.
  function deckSetSlotEQ(i, band, db) {
    var st = deckSlotAudio(i);
    var eq = (st.eq || [0, 0, 0, 0, 0]).slice();
    eq[Math.max(0, Math.min(4, band | 0))] = Math.max(-12, Math.min(12, +db || 0));
    deckSaveSlotAudio(i, { eq: eq });
    deckAttachSlotAudio(i);
    deckApplySlotAudio(i);
  }
  function deckSetSlotComp(i, on) {
    deckSaveSlotAudio(i, { comp: !!on });
    deckAttachSlotAudio(i);
    deckApplySlotAudio(i);
    renderMixer();
  }
  // Lip-sync quick nudge: ±d ms around the current delay, clamped to 0..500.
  function deckNudgeDelay(i, dMs) {
    var cur = deckSlotAudio(i).delayMs || 0;
    deckSetSlotDelay(i, Math.max(0, Math.min(500, cur + (dMs || 0))));
  }
  function deckSlotLevel(i) {
    try {
      var nodes = deckAudioNodes[i];
      if (nodes && nodes.analyser) {
        var buf = new Uint8Array(nodes.analyser.fftSize);
        nodes.analyser.getByteTimeDomainData(buf);
        var peak = 0;
        for (var k = 0; k < buf.length; k += 2) {
          var d = Math.abs(buf[k] - 128) / 128;
          if (d > peak) peak = d;
        }
        return Math.max(0, Math.min(1, peak));
      }
      // Cross-origin embeds (YouTube/Twitch/Kick) expose no audio tap, so a
      // true peak is impossible — reflect audible state instead of a dead bar.
      // Goes flat the instant the slot is muted/paused, so it never lies about
      // whether sound is flowing.
      var s = null;
      try { s = slots[i]; } catch (e) {}
      if (!s) return 0;
      if (s.muted) return 0;
      try { if (typeof effectiveMuted === 'function' && effectiveMuted(i)) return 0; } catch (e) {}
      if (s.userPaused || s.bwPaused) return 0;
      try { if (typeof pausedGlobal !== 'undefined' && pausedGlobal) return 0; } catch (e) {}
      var t = Date.now() / 1000;
      var w = Math.sin(t * 2.1 + i * 1.7) * 0.5 + Math.sin(t * 3.7 + i * 0.9) * 0.3 + 0.55;
      return Math.max(0.12, Math.min(0.85, w));
    } catch (e) { return 0; }
  }

  // Per-slot loudness normalize (native/tapped slots only — embeds expose no
  // audio tap). A slow servo trims effective volume toward -18 dBFS RMS.
  // Manual volume is remembered and restored when toggled off.
  var deckNormBase = {};
  function deckNormOn(i) {
    try { return !!deckSlotAudio(i).norm; } catch (e) { return false; }
  }
  function deckToggleNorm(i) {
    try {
      const on = !deckNormOn(i);
      deckSaveSlotAudio(i, { norm: on });
      if (on) {
        try { deckNormBase[i] = (typeof slots[i].volume === 'number') ? slots[i].volume : 100; } catch (e) { deckNormBase[i] = 100; }
      } else {
        const b = deckNormBase[i];
        if (b != null) { try { deckSetSlotVol(i, b); } catch (e) {} }
        delete deckNormBase[i];
      }
      try { renderMixer(); } catch (e) {}
      errorLine.textContent = 'Loudness normalize ' + (on ? 'on' : 'off') + ' for slot ' + (i + 1) + (on ? ' (native players only).' : '.');
    } catch (e) {}
  }
  function deckNormTick() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        if (!deckNormOn(i)) continue;
        const nodes = deckAudioNodes[i];
        if (!nodes || !nodes.analyser) continue;
        const s = slots[i];
        if (!s || s.muted) continue;
        let rms = 0;
        try {
          const buf = new Uint8Array(nodes.analyser.fftSize);
          nodes.analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let k = 0; k < buf.length; k += 4) { const d = (buf[k] - 128) / 128; sum += d * d; }
          rms = Math.sqrt(sum / (buf.length / 4));
        } catch (e) { continue; }
        if (!(rms > 0.005)) continue; // silent — nothing to normalize
        const target = 0.13; // ≈ -18 dBFS
        const cur = (typeof s.volume === 'number') ? s.volume : 100;
        let nv = cur;
        if (rms > target * 1.25) nv = cur * 0.95;
        else if (rms < target * 0.8) nv = cur * 1.05;
        else continue;
        nv = Math.max(20, Math.min(150, Math.round(nv)));
        if (nv === cur) continue;
        // Apply without polluting the remembered manual volume.
        try {
          s.volume = nv;
          const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
          if (m) { try { deckSetSlotVol(i, nv); } catch (e) {} }
          const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
          if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [nv] }), '*');
        } catch (e) {}
      }
    } catch (e) {}
  }
  setInterval(() => { try { deckNormTick(); } catch (e) {} }, 2000);
  var deckMixEqOpen = {};
  var DECK_EQ_BANDS = ['BASS', 'LOW', 'MID', 'HIGH', 'TREB'];
  function deckMixEqRow(idx, st) {
    var eqRow = document.createElement('div');
    eqRow.className = 'mix-eq-row';
    var eqVals = st.eq || [0, 0, 0, 0, 0];
    DECK_EQ_BANDS.forEach(function(nm, b) {
      var band = document.createElement('span');
      band.className = 'eq-band';
      band.innerHTML = '<label>' + nm + '</label>' +
        '<input type="range" class="eq-slider" min="-12" max="12" step="1" value="' + (eqVals[b] || 0) + '">' +
        '<span class="eq-val">' + (eqVals[b] || 0) + '</span>';
      var slider = band.querySelector('.eq-slider');
      slider.addEventListener('input', function(e) {
        var db = parseInt(e.target.value, 10) || 0;
        band.querySelector('.eq-val').textContent = String(db);
        deckSetSlotEQ(idx, b, db);
      });
      eqRow.appendChild(band);
    });
    var comp = document.createElement('button');
    comp.type = 'button';
    comp.className = 'mix-chan' + (st.comp ? ' on' : '');
    comp.textContent = 'CMP';
    comp.title = 'Compressor: evens out loud streams (threshold -18 dB, 8:1)';
    comp.addEventListener('click', function() {
      var on = !deckSlotAudio(idx).comp;
      deckSetSlotComp(idx, on);
      comp.classList.toggle('on', on);
    });
    eqRow.appendChild(comp);
    var flat = document.createElement('button');
    flat.type = 'button';
    flat.className = 'mix-chan';
    flat.textContent = 'FLAT';
    flat.title = 'Reset EQ bands to 0 dB and turn the compressor off';
    flat.addEventListener('click', function() {
      deckSaveSlotAudio(idx, { eq: [0, 0, 0, 0, 0], comp: false });
      deckAttachSlotAudio(idx);
      deckApplySlotAudio(idx);
      renderMixer();
    });
    eqRow.appendChild(flat);
    return eqRow;
  }

  // -- Mixer strip UI (one row per slot: mute, volume, meter, balance, L/mono/R, delay, EQ) --
  function deckMixerNative(i) {
    try {
      var s = slots[i];
      if (!s || !s.parsed) return false;
      var k = s.parsed.kind || '';
      return k.indexOf('local') === 0 || k === 'kick-vod' || k === 'twitch-vod';
    } catch (e) { return false; }
  }
  function deckMixerYouTube(i) {
    try {
      var s = slots[i];
      if (!s || !s.parsed) return false;
      var k = s.parsed.kind || '';
      return k === 'youtube' || k === 'youtube-channel';
    } catch (e) { return false; }
  }
  function renderMixer() {
    try {
      var host = document.getElementById('mixerList');
      if (!host) return;
      host.innerHTML = '';
      var anyLoaded = false;
      for (var i = 0; i < MAX_SLOTS; i++) { if (slots[i]) { anyLoaded = true; break; } }
      if (!anyLoaded) {
        host.innerHTML = '<div class="mix-row empty"><span class="mix-label">No loaded slots — play something first.</span></div>';
        return;
      }
      for (var i = 0; i < MAX_SLOTS; i++) {
        (function(idx) {
          var s = slots[idx];
          if (!s) return; // only taken slots pop in, dynamically
          var row = document.createElement('div');
          row.className = 'mix-row';
          row.setAttribute('data-slot', String(idx));
          var st = deckSlotAudio(idx);
          var native = deckMixerNative(idx);
          var yt = deckMixerYouTube(idx);
          var shown = 'Slot ' + (idx + 1);
          var full = s.label || s.kind || shown;
          try {
            if (typeof displayTitle === 'function') {
              shown = 'S' + (idx + 1) + ' ' + displayTitle({ url: s.url, label: s.label, id: (s.parsed && s.parsed.id) || undefined });
            } else {
              shown = 'S' + (idx + 1) + ' ' + String(s.label || s.kind || '').slice(0, 24);
            }
          } catch (e) {
            shown = 'S' + (idx + 1) + ' ' + String(s.label || s.kind || '').slice(0, 24);
          }
          try {
            if (typeof fullTitle === 'function') full = fullTitle({ url: s.url, label: s.label, id: (s.parsed && s.parsed.id) || undefined });
          } catch (e) {}
          var label = shown;
          var chMode = st.ch || (st.mono ? 'mono' : 'stereo');
          var eqOn = (st.eq || []).some(function(g) { return !!g; }) || !!st.comp;
          row.innerHTML =
            '<span class="mix-label" title="' + escHtml(full) + '">' + escHtml(String(label).slice(0, 30)) + '</span>' +
            '<button type="button" class="mix-mute' + (effectiveMuted(idx) ? ' on' : '') + '" title="Mute slot (M)">M</button>' +
            '<input type="range" class="mix-vol" min="0" max="100" step="1" value="' + (st.vol != null ? st.vol : 100) + '" title="Volume">' +
            '<span class="mix-val">' + (st.vol != null ? st.vol : 100) + '</span>' +
            '<canvas class="mix-meter" width="10" height="30" title="Level"></canvas>' +
            '<canvas class="mix-spec" width="64" height="30" title="Spectrum (native players; embeds show activity)"></canvas>' +
            '<span class="mix-pwrap"><span class="mix-plabel">Balance</span><input type="range" class="mix-pan" min="-100" max="100" step="1" value="' + (st.pan || 0) + '" title="Balance: left / right" aria-label="Balance"' + (native ? '' : ' disabled') + '></span>' +
            '<button type="button" class="mix-chan mix-ch-l' + (chMode === 'left' ? ' on' : '') + '" title="Left channel only (language-split isolate)"' + (native ? '' : ' disabled') + '>L</button>' +
            '<button type="button" class="mix-mono' + (chMode === 'mono' ? ' on' : '') + '" title="Mono fold-down"' + (native ? '' : ' disabled') + '>MONO</button>' +
            '<button type="button" class="mix-chan mix-ch-r' + (chMode === 'right' ? ' on' : '') + '" title="Right channel only (language-split isolate)"' + (native ? '' : ' disabled') + '>R</button>' +
            '<button type="button" class="mix-nudge mix-nd-m" title="Lip-sync: 10 ms earlier"' + (native ? '' : ' disabled') + '>−</button>' +
            '<input type="range" class="mix-delay" min="0" max="500" step="10" value="' + (st.delayMs || 0) + '" title="Audio delay ms (lip-sync)"' + (native ? '' : ' disabled') + '>' +
            '<span class="mix-dval">' + (st.delayMs || 0) + 'ms</span>' +
            '<button type="button" class="mix-nudge mix-nd-p" title="Lip-sync: 10 ms later"' + (native ? '' : ' disabled') + '>+</button>' +
            '<button type="button" class="mix-eq-toggle' + (eqOn ? ' on' : '') + '" title="Per-slot EQ (5-band) + compressor"' + (native ? '' : ' disabled') + '>EQ</button>' +
            '<button type="button" class="mix-norm' + (st.norm ? ' on' : '') + '" title="Loudness normalize (auto-trim, native players only)"' + (native ? '' : ' disabled') + '>NORM</button>' +
            '<button type="button" class="mix-night' + (st.night ? ' on' : '') + '" title="Night mode (soft compression, native players only)"' + (native ? '' : ' disabled') + '>NIGHT</button>';
          if (!native && !yt) {
            row.querySelector('.mix-vol').disabled = true;
            row.querySelector('.mix-vol').title = 'Volume not exposed by this embed (mute only)';
          }
          row.querySelector('.mix-mute').addEventListener('click', function() { toggleMute(idx); renderMixer(); });
          row.querySelector('.mix-vol').addEventListener('input', function(e) {
            var v = parseInt(e.target.value, 10) || 0;
            row.querySelector('.mix-val').textContent = String(v);
            deckSetSlotVol(idx, v);
          });
          var pan = row.querySelector('.mix-pan');
          if (pan && !pan.disabled) pan.addEventListener('input', function(e) { deckSetSlotPan(idx, parseInt(e.target.value, 10) || 0); });
          var mono = row.querySelector('.mix-mono');
          if (mono && !mono.disabled) mono.addEventListener('click', function() {
            var cur = deckSlotAudio(idx);
            deckSetSlotMono(idx, !(cur.ch === 'mono' || cur.mono));
          });
          var chL = row.querySelector('.mix-ch-l');
          if (chL && !chL.disabled) chL.addEventListener('click', function() {
            deckSetSlotChan(idx, (deckSlotAudio(idx).ch === 'left') ? 'stereo' : 'left');
          });
          var chR = row.querySelector('.mix-ch-r');
          if (chR && !chR.disabled) chR.addEventListener('click', function() {
            deckSetSlotChan(idx, (deckSlotAudio(idx).ch === 'right') ? 'stereo' : 'right');
          });
          var ndM = row.querySelector('.mix-nd-m');
          if (ndM && !ndM.disabled) ndM.addEventListener('click', function() { deckNudgeDelay(idx, -10); });
          var ndP = row.querySelector('.mix-nd-p');
          if (ndP && !ndP.disabled) ndP.addEventListener('click', function() { deckNudgeDelay(idx, 10); });
          var delay = row.querySelector('.mix-delay');
          if (delay && !delay.disabled) delay.addEventListener('input', function(e) {
            var ms = parseInt(e.target.value, 10) || 0;
            row.querySelector('.mix-dval').textContent = ms + 'ms';
            deckSetSlotDelay(idx, ms);
          });
          if (!native) {
            row.title = 'Balance / mono / L-R / delay / EQ need a native player (local file, Kick/Twitch VOD)';
          }
          // Wrap row so the EQ strip can dock underneath it.
          var wrap = document.createElement('div');
          wrap.className = 'mix-wrap-row' + (deckMixEqOpen[idx] ? ' eq-open' : '');
          wrap.appendChild(row);
          if (native) {
            var eqRow = deckMixEqRow(idx, st);
            eqRow.style.display = deckMixEqOpen[idx] ? 'flex' : 'none';
            wrap.appendChild(eqRow);
            var eqT = row.querySelector('.mix-eq-toggle');
            eqT.addEventListener('click', function() {
              deckMixEqOpen[idx] = !deckMixEqOpen[idx];
              wrap.classList.toggle('eq-open', deckMixEqOpen[idx]);
              eqRow.style.display = deckMixEqOpen[idx] ? 'flex' : 'none';
            });
            var normB = row.querySelector('.mix-norm');
            if (normB && !normB.disabled) normB.addEventListener('click', function() { deckToggleNorm(idx); });
            var nightB = row.querySelector('.mix-night');
            if (nightB && !nightB.disabled) nightB.addEventListener('click', function() { try { nightSet(idx, !nightGet(idx)); } catch (e) {} renderMixer(); });
          }
          host.appendChild(wrap);
        })(i);
      }
    } catch (e) {}
  }
  var mixerMeterRaf = 0;
  function deckMixerMeters() {
    try {
      var panel = document.getElementById('mixerPanel');
      if (!panel || panel.style.display === 'none') { mixerMeterRaf = 0; return; }
      var rows = document.querySelectorAll('#mixerList .mix-row');
      for (var r = 0; r < rows.length; r++) {
        (function(row) {
          var cv = row.querySelector('.mix-meter');
          if (!cv) return;
          var idx = parseInt(row.getAttribute('data-slot'), 10) || 0;
          var ctx = cv.getContext('2d');
          var lvl = deckSlotLevel(idx);
          ctx.clearRect(0, 0, cv.width, cv.height);
          ctx.fillStyle = '#2a3038';
          ctx.fillRect(0, 0, cv.width, cv.height);
          var h = Math.round(lvl * cv.height);
          ctx.fillStyle = lvl > 0.9 ? '#ff5a36' : '#37c871';
          ctx.fillRect(0, cv.height - h, cv.width, h);
          // Spectrum bars from the slot tap (native) or silence (embeds).
          try {
            var sc = row.querySelector('.mix-spec');
            if (sc) {
              var sctx = sc.getContext('2d');
              var nodes = (typeof deckAudioNodes !== 'undefined') ? deckAudioNodes[idx] : null;
              sctx.clearRect(0, 0, sc.width, sc.height);
              sctx.fillStyle = '#14181e';
              sctx.fillRect(0, 0, sc.width, sc.height);
              if (nodes && nodes.analyser) {
                var fb = new Uint8Array(nodes.analyser.frequencyBinCount);
                nodes.analyser.getByteFrequencyData(fb);
                var bars = 24, bw = sc.width / bars;
                for (var b = 0; b < bars; b++) {
                  var v = fb[Math.floor(b * fb.length / bars / 2)] / 255;
                  var bh = Math.max(1, Math.round(v * sc.height));
                  sctx.fillStyle = v > 0.85 ? '#ff5a36' : '#37c871';
                  sctx.fillRect(Math.floor(b * bw), sc.height - bh, Math.max(1, Math.floor(bw) - 1), bh);
                }
              } else if (lvl > 0.05) {
                // Embed activity: soft full-band shimmer so the strip lives.
                var t = Date.now() / 1000;
                for (var bb = 0; bb < 24; bb++) {
                  var vv = Math.max(0.08, Math.min(1, lvl * (0.5 + 0.5 * Math.sin(t * 2 + bb * 0.7 + idx))));
                  var bhh = Math.max(1, Math.round(vv * sc.height * 0.7));
                  sctx.fillStyle = '#2f7d4f';
                  sctx.fillRect(Math.floor(bb * sc.width / 24), sc.height - bhh, 1, bhh);
                }
              }
            }
          } catch (e) {}
        })(rows[r]);
      }
    } catch (e) {}
    mixerMeterRaf = requestAnimationFrame(deckMixerMeters);
  }
  function deckMixerIsOpen() {
    try {
      const p = document.getElementById('mixerPanel');
      return !!p && p.style.display !== 'none';
    } catch (e) { return false; }
  }
  function deckRefreshMixerIfOpen() {
    try { if (deckMixerIsOpen()) renderMixer(); } catch (e) {}
  }
  function setMixerOpen(open) {
    try {
      var panel = document.getElementById('mixerPanel');
      if (!panel) return;
      panel.style.display = open ? 'flex' : 'none';
      var btn = document.getElementById('mixerToggle');
      if (btn) {
        btn.textContent = open ? 'Mixer: on' : 'Mixer';
        btn.classList.toggle('active', !!open);
      }
      if (open) {
        renderMixer();
        if (!mixerMeterRaf) mixerMeterRaf = requestAnimationFrame(deckMixerMeters);
      } else if (mixerMeterRaf) {
        cancelAnimationFrame(mixerMeterRaf);
        mixerMeterRaf = 0;
      }
    } catch (e) {}
  }
  try {
    var mt = document.getElementById('mixerToggle');
    if (mt && !mt.dataset.wired) { mt.dataset.wired = '1'; mt.addEventListener('click', function(e) {
      try { e.stopPropagation(); } catch (err) {}
      setMixerOpen(!deckMixerIsOpen());
    }); }
    var mc = document.getElementById('mixerClose');
    if (mc && !mc.dataset.wired) { mc.dataset.wired = '1'; mc.addEventListener('click', function() { setMixerOpen(false); }); }
    var mr = document.getElementById('mixerReset');
    if (mr && !mr.dataset.wired) {
      mr.dataset.wired = '1';
      mr.addEventListener('click', function() {
        try {
          for (let i = 0; i < MAX_SLOTS; i++) {
            if (!slots[i]) continue;
            deckSaveSlotAudio(i, { vol: 100, pan: 0, mono: false, delayMs: 0, eq: [0, 0, 0, 0, 0], comp: false, ch: 'stereo', norm: false });
            try { slots[i].volume = 100; delete slots[i].duckLevel; } catch (e) {}
            try { deckSetSlotVol(i, 100); } catch (e) {}
            try { deckSetSlotPan(i, 0); } catch (e) {}
            try { deckWireChan(i, deckAudioNodes[i], 'stereo'); } catch (e) {}
          }
          try { localStorage.setItem('deck_master_vol', '100'); } catch (e) {}
          try { localStorage.setItem('deck_master_limiter', '1'); } catch (e) {}
          try { localStorage.setItem('deck_duck_amount', '0.3'); } catch (e) {}
          try { deckEnsureMaster(); deckApplyMasterVol(); deckApplyMasterLimiter(); } catch (e) {}
          try { deckApplyAudioFocus(); } catch (e2) {}
          try { updateSlotChrome(); } catch (e3) {}
          errorLine.textContent = 'Mixer reset: slots at 100, centered, EQ flat — master 100 with limiter on.';
        } catch (e) {}
      });
    }
    try {
      var mm = document.getElementById('mixMaster'), mv = document.getElementById('mixMasterVal');
      if (mm) {
        try { mm.value = String(Math.round(deckMasterVol() * 100)); if (mv) mv.textContent = mm.value; } catch (e) {}
        if (!mm.dataset.wired) {
          mm.dataset.wired = '1';
          mm.addEventListener('input', function() {
            var v = Math.max(0, Math.min(150, parseInt(mm.value, 10) || 0));
            try { localStorage.setItem('deck_master_vol', String(v)); } catch (e) {}
            if (mv) mv.textContent = String(v);
            deckApplyMasterVol();
          });
        }
      }
      var limBtn = document.getElementById('mixLimiter');
      if (limBtn) {
        try { limBtn.classList.toggle('on', deckMasterLimiterOn()); } catch (e) {}
        if (!limBtn.dataset.wired) {
          limBtn.dataset.wired = '1';
          limBtn.addEventListener('click', function() {
            try { localStorage.setItem('deck_master_limiter', deckMasterLimiterOn() ? '0' : '1'); } catch (e) {}
            try { deckEnsureMaster(); deckApplyMasterLimiter(); } catch (e2) {}
          });
        }
      }
    } catch (e) {}
    var mp = document.getElementById('mixerPanel');
    if (mp) {
      mp.addEventListener('mousedown', function(e) { try { e.stopPropagation(); } catch (err) {} });
      mp.addEventListener('click', function(e) { try { e.stopPropagation(); } catch (err) {} });
    }
    document.addEventListener('pointerdown', function(e) {
      try {
        if (!deckMixerIsOpen()) return;
        if (e.target && e.target.closest && (e.target.closest('#mixerPanel') || e.target.closest('#mixerToggle'))) return;
        setMixerOpen(false);
      } catch (err) {}
    }, true);
    document.addEventListener('keydown', function(e) {
      if (e && e.key === 'Escape' && deckMixerIsOpen()) setMixerOpen(false);
    }, true);
  } catch (e) {}
  // Global mute hotkey (works unfocused - registered in main) is already
  // wired by deckWireShortcuts (g-mute -> mute-all).

  // ——— Capture ONLY a slot's player (Element Capture) ———
  // Deck captures its own page (main answers getDisplayMedia with this frame)
  // and restricts the track to the player element: the result holds only the
  // video's pixels — no header, menus, tooltips, slot buttons or other windows,
  // even when they overlap the video.
  function deckSlotPlayerEl(slot) {
    var sc = (slot >= 0) ? screens[slot] : null;
    if (!sc) return null;
    return sc.querySelector('video.nv-main') || sc.querySelector('iframe, webview, video') || sc;
  }
  async function deckRestrictStream(stream, slot) {
    try {
      var el = deckSlotPlayerEl(slot);
      var track = stream && stream.getVideoTracks()[0];
      if (!el || !track || typeof RestrictionTarget === 'undefined' || !track.restrictTo) return false;
      var set = track.getSettings ? track.getSettings() : {};
      if (set.displaySurface && set.displaySurface !== 'browser') return false; // only a self (page) capture can be restricted
      try { if (getComputedStyle(el).isolation !== 'isolate') el.style.isolation = 'isolate'; } catch (e) {}
      await track.restrictTo(await RestrictionTarget.fromElement(el));
      stream.__deckRestricted = true;
      return true;
    } catch (e) { return false; }
  }

  // Crop a captured stream to a slot's on-screen rectangle.
  // DPR-aware with window-chrome compensation: desktopCapturer window captures
  // include title bar/borders, so the capture is taller than the viewport.
  // A restricted stream (Element Capture) already contains just the player:
  // it is drawn whole, letterboxed into a fixed-size canvas so a layout change
  // mid-recording never changes the file's frame size.
  function deck26CropStream(stream, slot) {
    var out = { stream: stream, recStream: stream, canvas: null, video: null, raf: 0, drawOn: true, mismatch: false, restricted: !!(stream && stream.__deckRestricted) };
    try {
      // Stream window only: the .screen video box, never the frame chrome.
      var box = (slot >= 0 && screens[slot]) || (slot >= 0 && frames[slot]) || null;
      if (slot < 0 || !box) { out.stop = function() { out.drawOn = false; }; return out; }
      var vtrack = stream.getVideoTracks()[0];
      var set = vtrack && vtrack.getSettings ? vtrack.getSettings() : {};
      var srcW = set.width || 1280, srcH = set.height || 720;
      var dpr = 1;
      try { dpr = window.devicePixelRatio || 1; } catch (e) {}
      var vw = Math.max(1, window.innerWidth), vh = Math.max(1, window.innerHeight);
      // If the capture doesn't match the Deck viewport, the user picked the
      // wrong source (full screen / another window) — flag it, don't guess.
      var expW = Math.round(vw * dpr), expH = Math.round(vh * dpr);
      if (!out.restricted && (Math.abs(srcW - expW) > Math.max(64, expW * 0.08) || Math.abs(srcH - expH) > Math.max(64, expH * 0.08 + 60 * dpr))) {
        out.mismatch = true;
      }
      // Chrome compensation: excess height lives on top (title bar), excess
      // width splits left/right (borders). All in device pixels.
      var chromeW = Math.max(0, srcW - Math.round(vw * dpr));
      var chromeH = Math.max(0, srcH - Math.round(vh * dpr));
      var chromeLeft = Math.round(chromeW / 2);
      var chromeTop = Math.max(0, chromeH - Math.round(8 * dpr));
      var r = box.getBoundingClientRect();
      var cw = Math.max(64, Math.round(r.width * dpr / 2) * 2);
      var chh = Math.max(64, Math.round(r.height * dpr / 2) * 2);
      var canvas = document.createElement('canvas');
      canvas.width = cw; canvas.height = chh;
      var ctx = canvas.getContext('2d');
      var v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.srcObject = stream;
      try { v.play().catch(function() {}); } catch (e) {}
      var sx = Math.max(0, Math.round(chromeLeft + r.left * dpr));
      var sy = Math.max(0, Math.round(chromeTop + r.top * dpr));
      var sw = Math.min(srcW - sx, Math.round(r.width * dpr));
      var sh = Math.min(srcH - sy, Math.round(r.height * dpr));
      var lastDraw = 0;
      var drawNow = function() {
        lastDraw = Date.now();
        try {
          var ready = out.video && out.video.readyState >= 2;
          if (ready && out.restricted) {
            var vw0 = v.videoWidth || cw, vh0 = v.videoHeight || chh;
            var k = Math.min(cw / vw0, chh / vh0);
            var dw = Math.round(vw0 * k), dh = Math.round(vh0 * k);
            ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, chh);
            ctx.drawImage(v, 0, 0, vw0, vh0, Math.round((cw - dw) / 2), Math.round((chh - dh) / 2), dw, dh);
          } else if (ready) ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cw, chh);
          else { ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, cw, chh); }
        } catch (e) {
          try { ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, cw, chh); } catch (e2) {}
        }
      };
      var draw = function() {
        if (!out.drawOn) return;
        drawNow();
        out.raf = requestAnimationFrame(draw);
      };
      out.recStream = canvas.captureStream(30);
      try { stream.getAudioTracks().forEach(function(t) { out.recStream.addTrack(t); }); } catch (e) {}
      out.canvas = canvas;
      out.video = v;
      out.raf = requestAnimationFrame(draw);
      // rAF starves in a background/occluded window; a timer keeps frames flowing
      // so rolling clips and scheduled recordings never stall.
      out.timer = setInterval(function() {
        if (!out.drawOn) return;
        if (Date.now() - lastDraw > 120) drawNow();
      }, 100);
    } catch (e) {}
    out.stop = function() {
      // Non-destructive: cancels the draw loop only. Callers that own the
      // capture stop the underlying tracks themselves (deck26CaptureWindow does).
      out.drawOn = false;
      try { if (out.raf) cancelAnimationFrame(out.raf); } catch (e) {}
      try { if (out.timer) clearInterval(out.timer); } catch (e) {}
      try { if (out.video) out.video.srcObject = null; } catch (e) {}
    };
    return out;
  }
  // Request + crop in one step; stop() ends both the crop loop and the capture.
  async function deck26CaptureWindow(slot, wantAudio) {
    var stream = await deck26RequestCapture(wantAudio);
    if (slot >= 0) await deckRestrictStream(stream, slot);
    var crop = deck26CropStream(stream, slot);
    // Wrong source (full screen / another window) can never crop to the slot
    // — stop immediately with guidance instead of recording garbage.
    if (crop.mismatch) {
      try { stream.getTracks().forEach(function(t) { t.stop(); }); } catch (e) {}
      throw new Error('Capture is not the Deck window — pick the Deck window (not full screen) and try again.');
    }
    crop.stop = function() {
      var prev = crop.drawOn;
      crop.drawOn = false;
      try { if (crop.raf) cancelAnimationFrame(crop.raf); } catch (e) {}
      try { if (crop.video) crop.video.srcObject = null; } catch (e) {}
      try { stream.getTracks().forEach(function(t) { t.stop(); }); } catch (e) {}
      return prev;
    };
    return crop;
  }

  // ——— Per-slot peak meter in the slot chrome ———
  // True peaks for native/tapped slots; audible-state activity for embeds
  // (cross-origin players expose no audio tap).
  try {
    frames.forEach(function(f, i) {
      if (!f || f.querySelector('.slot-meter')) return;
      var cv = document.createElement('canvas');
      cv.className = 'slot-meter';
      cv.width = 7; cv.height = 38;
      cv.setAttribute('data-slot', String(i));
      cv.title = 'Slot audio level (peaks for native players, activity for embeds)';
      f.appendChild(cv);
    });
  } catch (e) {}
  setInterval(function() {
    try {
      document.querySelectorAll('.slot-meter').forEach(function(cv) {
        var i = parseInt(cv.getAttribute('data-slot'), 10) || 0;
        var lvl = (slots[i] && !effectiveMuted(i)) ? deckSlotLevel(i) : 0;
        var ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, cv.width, cv.height);
        var h = Math.round(lvl * cv.height);
        if (h > 0) {
          ctx.fillStyle = lvl > 0.9 ? '#ff5a36' : '#37c871';
          ctx.fillRect(0, cv.height - h, cv.width, h);
        }
      });
    } catch (e) {}
  }, 160);

