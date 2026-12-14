  // ═══ Commentary mic track ═══
  // Record your microphone alongside a slot: the mic track is mixed into the
  // main recording when the container allows it, and ALWAYS saved as an
  // isolated `-commentary.webm` next to it (an editor-ready second track).
  // Applies to manual video recordings and scheduled recordings (both build
  // a crop.recStream before their MediaRecorder — one hook line each).
  // Audio-only slot recordings are slot-audio taps, not mic paths: skipped.
  const deckCom = { armed: false, deviceId: '', mic: null, solo: null, soloChunks: [], stopping: false };
  function deckComArmed() { try { return localStorage.getItem('deck_com_armed') === '1'; } catch (e) { return false; } }
  function deckComDevice() { try { return localStorage.getItem('deck_com_dev') || ''; } catch (e) { return ''; } }
  // Pure (tested): getUserMedia audio constraints for an optional device.
  function deckComConstraints(deviceId) {
    const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (deviceId) base.deviceId = { exact: deviceId };
    return { audio: base, video: false };
  }
  // Pure (tested): `-commentary` file stem from a recording label.
  function deckComStem(label) {
    const slug = String(label || 'deck').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'deck';
    return slug + '-commentary-' + Date.now();
  }
  async function deckComMicStream() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no microphone API in this shell');
    return navigator.mediaDevices.getUserMedia(deckComConstraints(deckComDevice()));
  }
  async function deckComDevices() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
      return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    } catch (e) { return []; }
  }
  // Attach mic to a recording stream + start the isolated mic capture.
  // Returns the mic stream (caller stops it via deckComStop).
  async function deckComAttach(recStream, label) {
    if (!deckComArmed() || !recStream || typeof recStream.addTrack !== 'function') return null;
    const mic = await deckComMicStream();
    const tracks = mic.getAudioTracks();
    if (!tracks.length) { try { mic.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:38', e); } throw new Error('microphone gave no audio track'); }
    try { recStream.addTrack(tracks[0]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:39', e); }
    deckCom.mic = mic;
    // Isolated commentary file (the editor-ready second track).
    try {
      const mime = (window.MediaRecorder && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) ? 'audio/webm;codecs=opus' : '';
      const solo = mime ? new MediaRecorder(mic, { mimeType: mime }) : new MediaRecorder(mic);
      const stem = deckComStem(label);
      deckCom.soloChunks = [];
      deckCom.stopping = false;
      solo.ondataavailable = (e) => { if (e.data && e.data.size) deckCom.soloChunks.push(e.data); };
      solo.onstop = async () => {
        try {
          if (!deckCom.soloChunks.length) return;
          const blob = new Blob(deckCom.soloChunks, { type: mime || 'audio/webm' });
          deckCom.soloChunks = [];
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const res = await window.deck.saveRecording({ data: bytes, name: stem, ext: '.webm' });
          errorLine.textContent += res && res.ok ? (' + commentary: ' + res.file) : ' (commentary save failed)';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:57', e); }
      };
      deckCom.solo = solo;
      solo.start(1000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:61', e); }
    try { errorLine.textContent += ' 🎙 commentary on.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:62', e); }
    return mic;
  }
  function deckComStop() {
    try {
      deckCom.stopping = true;
      if (deckCom.solo && deckCom.solo.state !== 'inactive') { try { deckCom.solo.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:68', e); } }
      deckCom.solo = null;
      if (deckCom.mic) { try { deckCom.mic.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:70', e); } }
      deckCom.mic = null;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:72', e); }
  }
  // Wrap the stops so the mic never outlives its recording.
  try {
    const __deckRecStopCom = deckRecStop;
    deckRecStop = function() { try { deckComStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:77', e); } return __deckRecStopCom.apply(this, arguments); };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:78', e); }
  try {
    const __deckSchedStopCom = deckSchedStopRec;
    deckSchedStopRec = function(r) { try { deckComStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:81', e); } return __deckSchedStopCom.apply(this, arguments); };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:82', e); }
  // Arm dialog: device picker (needs one mic permission for labels), live
  // level test, arm toggle. Monitoring is off by design (feedback).
  async function deckComOpen() {
    const bd = msModal('comModal', '<h2>Commentary mic</h2><p class="hint">Your mic is mixed into video recordings and also saved as a separate <b>-commentary.webm</b> file.</p>' +
      '<div class="row"><label for="comDev">Microphone</label><select id="comDev" style="flex:1;min-width:160px"></select><button type="button" id="comPerm">Allow access</button></div>' +
      '<div class="row"><button type="button" id="comTest">Test level</button><span class="hint" id="comLevel" style="margin:0"></span></div>' +
      '<div class="row"><label class="mp-t"><input type="checkbox" id="comArm"> Record my mic with video recordings</label></div>' +
      '<div class="actions"><button type="button" id="comClose">Done</button></div>', 'ms-modal');
    const sel = bd.querySelector('#comDev');
    const paintDevs = async () => {
      const ds = await deckComDevices();
      const cur = deckComDevice();
      sel.innerHTML = ds.length ? ds.map((d, j) => '<option value="' + String(d.deviceId || '').replace(/"/g, '&quot;') + '">' + escHtml(d.label || ('Microphone ' + (j + 1))) + '</option>').join('') : '<option value="">Default microphone</option>';
      if (cur) sel.value = cur;
      if (!ds.length || !ds.some(d => d.label)) bd.querySelector('#comLevel').textContent = 'Allow microphone access to see device names.';
    };
    paintDevs();
    bd.querySelector('#comPerm').addEventListener('click', async () => {
      try {
        const s = await deckComMicStream();
        s.getTracks().forEach(t => t.stop());
        errorLine.textContent = 'Mic access granted — pick a device.';
      } catch (e) { errorLine.textContent = 'Mic denied: ' + String((e && e.message) || e).slice(0, 80); }
      paintDevs();
    });
    sel.addEventListener('change', () => { try { localStorage.setItem('deck_com_dev', sel.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:108', e); } });
    bd.querySelector('#comTest').addEventListener('click', async () => {
      const lab = bd.querySelector('#comLevel');
      let s = null;
      try {
        s = await deckComMicStream();
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        const src = ac.createMediaStreamSource(s);
        const an = ac.createAnalyser();
        an.fftSize = 256;
        src.connect(an);
        const buf = new Uint8Array(an.frequencyBinCount);
        for (let k = 0; k < 20; k++) {
          await new Promise(r => setTimeout(r, 100));
          if (!bd.isConnected) break;
          an.getByteFrequencyData(buf);
          const lvl = Math.max.apply(null, Array.from(buf));
          lab.textContent = 'level ' + '▮'.repeat(Math.round(lvl / 255 * 12)) + '▯'.repeat(12 - Math.round(lvl / 255 * 12)) + ' — speak now';
        }
        if (bd.isConnected && !/▮/.test(lab.textContent)) lab.textContent += ' (quiet — check the device)';
        try { ac.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:129', e); }
      } catch (e) { lab.textContent = 'Mic failed: ' + String((e && e.message) || e).slice(0, 80); }
      try { if (s) s.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:131', e); }
    });
    const arm = bd.querySelector('#comArm');
    arm.checked = deckComArmed();
    arm.addEventListener('change', () => {
      try { localStorage.setItem('deck_com_armed', arm.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:136', e); }
      errorLine.textContent = arm.checked ? 'Commentary armed — next video recording gets a mic track.' : 'Commentary off.';
    });
    bd.querySelector('#comClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#comBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'comBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Commentary mic…'; b.addEventListener('click', () => deckComOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'Commentary mic: arm microphone for recordings…', run: () => deckComOpen(), hay: 'commentary mic microphone voiceover narration' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:150', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      comArmed: (v) => { if (v !== undefined) { try { localStorage.setItem('deck_com_armed', v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:154', e); } } return deckComArmed(); },
      comDevices: () => deckComDevices(),
      comConstraints: (d) => deckComConstraints(d),
      comStem: (l) => deckComStem(l),
      comAttach: (s, l) => deckComAttach(s, l),
      comStop: () => { deckComStop(); return true; },
      comOpen: () => { deckComOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('76-commentary:162', e); }
