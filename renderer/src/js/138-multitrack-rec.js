  // ═══ Multi-track audio recording: program + mic + slot stems ═══
  // One recording produces up to three files: the mixed program (as today),
  // an isolated mic stem, and an isolated slot-audio stem (native players).
  // Chat is text and has no audio — the slot stem is the isolated game/slot
  // audio editors can mix against the voice stem. Any stem that cannot be
  // captured is skipped with a notice; the program file always saves.
  const deckMt = { on: false, mic: null, slot: null };
  function deckMtOn() {
    try { return localStorage.getItem('deck_multitrack') === '1'; } catch (e) { return false; }
  }
  function deckMtStem(label, kind) {
    const slug = String(label || 'deck').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'deck';
    return slug + '-' + kind + '-' + Date.now();
  }
  function deckMtPickAudio() {
    try {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:18', e); }
    return '';
  }
  function deckMtStartRec(stream, store) {
    return new Promise((resolve) => {
      try {
        const mime = deckMtPickAudio();
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        const chunks = [];
        rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = async () => {
          try {
            if (!chunks.length) return;
            const blob = new Blob(chunks, { type: mime || 'audio/webm' });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const res = await window.deck.saveRecording({ data: bytes, name: store.stem, ext: '.webm' });
            store.file = res && res.ok ? res.file : null;
            errorLine.textContent += res && res.ok ? (' + ' + store.kind + ': ' + res.file) : (' (' + store.kind + ' save failed)');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:36', e); }
        };
        rec.start(1000);
        store.rec = rec;
        store.chunks = chunks;
        resolve(true);
      } catch (e) { resolve(false); }
    });
  }
  async function deckMtStart(slot, label) {
    deckMtStop(true);
    if (!deckMtOn()) return { mic: false, slot: false };
    const out = { mic: false, slot: false };
    // Mic stem (independent of the commentary arm switch).
    try {
      if (typeof deckComMicStream === 'function' && window.deck && window.deck.saveRecording) {
        const mic = await deckComMicStream();
        const tracks = mic.getAudioTracks();
        if (tracks.length) {
          deckMt.mic = { stream: mic, stem: deckMtStem(label, 'mic'), kind: 'mic', rec: null, chunks: [] };
          out.mic = await deckMtStartRec(mic, deckMt.mic);
          if (!out.mic) { try { mic.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:57', e); } deckMt.mic = null; }
        } else { try { mic.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:58', e); } }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:60', e); }
    // Slot-audio stem (native media elements only).
    try {
      const v = screens[slot] && (screens[slot].querySelector('.nv-main') || screens[slot].querySelector('video'));
      if (v && typeof v.captureStream === 'function' && window.deck && window.deck.saveRecording) {
        const at = v.captureStream().getAudioTracks();
        if (at.length) {
          const only = new MediaStream(at);
          deckMt.slot = { stream: only, stem: deckMtStem(label, 'slot-audio'), kind: 'slot-audio', rec: null, chunks: [] };
          out.slot = await deckMtStartRec(only, deckMt.slot);
          if (!out.slot) deckMt.slot = null;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:73', e); }
    return out;
  }
  function deckMtStop(quiet) {
    ['mic', 'slot'].forEach((k) => {
      try {
        const st = deckMt[k];
        deckMt[k] = null;
        if (!st) return;
        if (st.rec && st.rec.state !== 'inactive') { try { st.rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:82', e); } }
        setTimeout(() => { try { if (st.stream) st.stream.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:83', e); } }, 500);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:84', e); }
    });
    if (!quiet) { try { deckMt.on = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:86', e); } }
  }
  try {
    if (typeof deckStartRecord === 'function') {
      const __dsrMt = deckStartRecord;
      deckStartRecord = async function(slotArg) {
        const r = await __dsrMt.apply(this, arguments);
        try {
          if (r && deckMtOn() && typeof deckRec !== 'undefined' && deckRec.active) {
            const slot = (typeof slotArg === 'number') ? slotArg : deckRec.slot;
            const label = (slot >= 0 && slots[slot] && slots[slot].label) || 'window';
            const stems = await deckMtStart(slot, label);
            deckMt.on = true;
            const got = ['mic', 'slot-audio'].filter((k, j) => (j === 0 ? stems.mic : stems.slot));
            errorLine.textContent += got.length ? (' · multitrack: ' + got.join(' + ') + '.') : ' · multitrack: no extra stems capturable (embeds).';
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:102', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:106', e); }
  try {
    if (typeof deckRecStop === 'function') {
      const __drsMt = deckRecStop;
      deckRecStop = function() { try { deckMtStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:110', e); } return __drsMt.apply(this, arguments); };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:112', e); }
  try {
    deckPaletteExtra.push({ label: 'Multi-track recording: program + mic + slot stems on / off', run: () => { try { const on = !deckMtOn(); localStorage.setItem('deck_multitrack', on ? '1' : '0'); errorLine.textContent = 'Multi-track recording ' + (on ? 'on — next recording saves mic + slot-audio stems.' : 'off — program mix only.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:114', e); } }, hay: 'multitrack recording stems mic slot audio separate tracks' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:115', e); }
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !menu.querySelector('#mtRecBtn')) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'mtRecBtn'; b.setAttribute('data-dm', '1');
      // An on/off switch (✓ when on), not a dialog.
      b.textContent = 'Multi-track recording';
      const paint = () => { try { b.setAttribute('aria-pressed', deckMtOn() ? 'true' : 'false'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:122', e); } };
      paint();
      b.addEventListener('click', () => { try { const on = !deckMtOn(); localStorage.setItem('deck_multitrack', on ? '1' : '0'); paint(); errorLine.textContent = 'Multi-track recording ' + (on ? 'on.' : 'off.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:124', e); } }); menu.appendChild(b);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:126', e); }
  try {
    Object.assign(window.__deck25, {
      multitrackOn: () => deckMtOn(),
      multitrackSet: (on) => { try { localStorage.setItem('deck_multitrack', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:130', e); } return deckMtOn(); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('138-multitrack-rec:132', e); }
