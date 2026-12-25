  // ═══ Feature pack v26 — shared helpers ═══
  function deck26Slug(s) {
    return String(s || 'clip').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'clip';
  }
  function deck26FreeSlot() {
    for (var i = 0; i < layoutCount; i++) if (!slots[i]) return i;
    return -1;
  }
  function deck26ModalClose() {
    try {
      const back = document.getElementById('fxModal');
      if (back) back.classList.remove('open');
      if (document.body.classList.contains('panelwin')) {
        try { window.close(); } catch (_) {}
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:10', e); }
  }
  function deck26Modal(title, widthPx) {
    var back = document.getElementById('fxModal');
    if (!back) {
      back = document.createElement('div');
      back.className = 'modal-backdrop';
      back.id = 'fxModal';
      back.innerHTML = '<div class="modal"><h2 id="fxModalTitle"></h2><div id="fxModalBody"></div>' +
        '<div class="actions"><button type="button" id="fxModalClose" data-keep-action-label="">Close</button></div></div>';
      document.body.appendChild(back);
      back.addEventListener('click', function(e) { if (e.target === back) deck26ModalClose(); });
      back.querySelector('#fxModalClose').addEventListener('click', function() { deck26ModalClose(); });
    }
    back.classList.remove('history-stats-dialog','ai-usage-dialog');
    back.querySelector('.modal').setAttribute('aria-label', title);
    back.querySelector('.modal').style.width = 'min(' + (widthPx || 680) + 'px, 100%)';
    back.querySelector('#fxModalTitle').textContent = title;
    var body = back.querySelector('#fxModalBody');
    body.innerHTML = '';
    back.classList.add('open');
    return body;
  }
  // Media blobs go over IPC as raw bytes (base64 strings blow up on long captures).
  async function deck26BlobBytes(blob) {
    return new Uint8Array(await blob.arrayBuffer());
  }
  async function deck26BlobToB64(blob) {
    var buf = await blob.arrayBuffer();
    var bytes = new Uint8Array(buf);
    var bin = '';
    var CH = 0x8000;
    for (var o = 0; o < bytes.length; o += CH) bin += String.fromCharCode.apply(null, bytes.subarray(o, o + CH));
    return btoa(bin);
  }
  // Short chime for live/scheduler alerts (WebAudio, no asset needed).
  function deck26Beep() {
    try {
      var ac = deckEnsureAC();
      if (!ac) return;
      var o = ac.createOscillator();
      var g = ac.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.35);
      o.connect(g);
      g.connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + 0.4);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:61', e); }
  }
  // Capture Deck's own window (main answers the picker with it). Returns a stream.
  async function deck26RequestCapture(wantAudio) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error('getDisplayMedia unavailable');
    try {
      return await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: !!wantAudio
      });
    } catch (err1) {
      var list = window.deck && window.deck.listCaptureSources ? await window.deck.listCaptureSources() : null;
      var src = list && list.ok && list.sources && (list.sources.find(function(s) { return /Deck/i.test(s.name); }) || list.sources[0]);
      if (!src) throw err1;
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: src.id, maxFrameRate: 30 } }
      });
    }
  }

  // ——— Instant clip: rolling capture of the last N seconds → MP4 (C to save) ———
  var deckClip = { on: false, cap: null, rec: null, init: null, chunks: [], slot: -1, ext: '.mp4', mime: '', label: '' };
  function deckClipSeconds() {
    var n = parseInt(localStorage.getItem('deck_clip_secs') || '30', 10);
    return (n >= 5 && n <= 600) ? n : 30;
  }
  function deckClipUi() {
    var b = document.getElementById('clipBufferBtn');
    if (b) b.textContent = deckClip.on ? ('Clip buffer: on (' + deckClipSeconds() + 's)') : 'Clip buffer: off';
    var s = document.getElementById('clipSaveBtn');
    if (s) s.style.opacity = deckClip.on ? '1' : '0.55';
  }
  function deckClipStop() {
    try { if (deckClip.rec && deckClip.rec.state !== 'inactive') deckClip.rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:95', e); }
    try { if (deckClip.cap) deckClip.cap.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:96', e); }
    deckClip.on = false; deckClip.rec = null; deckClip.cap = null; deckClip.init = null; deckClip.chunks = [];
    deckClipUi();
  }
  async function deckClipToggle(slotArg) {
    if (deckClip.on) { deckClipStop(); errorLine.textContent = 'Clip buffer off.'; return; }
    var s = (typeof slotArg === 'number') ? slotArg : (slots[activeSlot] ? activeSlot : slots.findIndex(Boolean));
    if (s < 0) { errorLine.textContent = 'Clip buffer needs a loaded slot.'; return; }
    try {
      errorLine.textContent = 'Clip buffer: pick the Deck window to capture…';
      var cap = await deck26CaptureWindow(s, true);
      var picked = deckRecPickRecorder(cap.recStream, function(d) {
        var now = Date.now();
        if (!deckClip.init) { deckClip.init = d; return; }
        deckClip.chunks.push({ d: d, t: now });
        var win = (deckClipSeconds() + 2) * 1000;
        while (deckClip.chunks.length && now - deckClip.chunks[0].t > win) deckClip.chunks.shift();
      });
      deckClip.rec = picked.rec;
      deckClip.ext = picked.ext;
      deckClip.mime = picked.mime;
      deckClip.cap = cap;
      deckClip.slot = s;
      deckClip.init = null;
      deckClip.chunks = [];
      deckClip.label = (slots[s] && slots[s].label) || ('slot ' + (s + 1));
      try {
        picked.rec.onerror = function(ev) {
          errorLine.textContent = 'Clip buffer recorder error: ' + String((ev && ev.error && (ev.error.name || ev.error.message)) || 'unknown');
        };
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:126', e); }
      picked.rec.start(1000);
      deckClip.on = true;
      deckClipUi();
      errorLine.textContent = 'Clip buffer running — C (or More ▸ Save clip) keeps the last ' + deckClipSeconds() + 's.';
    } catch (e) {
      errorLine.textContent = 'Clip buffer failed: ' + String((e && e.message) || e).slice(0, 100);
    }
  }
  var deckClipTrimOnce = null;
  async function deckClipTrimSave() {
    if (!deckClip.on || !deckClip.init) {
      errorLine.textContent = 'Clip buffer is off — enable it first (More ▸ Clip buffer).';
      return;
    }
    try {
      const span = deckClip.chunks.length
        ? Math.round((deckClip.chunks[deckClip.chunks.length - 1].t - deckClip.chunks[0].t) / 1000)
        : deckClipSeconds();
      const a = await askText('Trim clip — keep from second (0–' + span + ')', '0');
      if (a === null) return;
      const b = await askText('Trim clip — keep to second (blank = end, max ' + span + ')', '');
      if (b === null) return;
      const from = Math.max(0, parseFloat(a) || 0);
      const to = String(b).trim() === '' ? null : Math.max(from, parseFloat(b) || 0);
      deckClipTrimOnce = { from, to };
      await deckClipSave();
    } catch (e) {
      errorLine.textContent = 'Trim failed: ' + String((e && e.message) || e).slice(0, 100);
    }
  }
  async function deckClipSave() {
    if (!deckClip.on || !deckClip.init) {
      errorLine.textContent = 'Clip buffer is off — enable it first (More ▸ Clip buffer).';
      return;
    }
    try {
      // One-shot trim window (seconds from the buffer start), set by Trim & save.
      let chunks = deckClip.chunks;
      const trim = deckClipTrimOnce;
      deckClipTrimOnce = null;
      if (trim && (trim.from != null || trim.to != null)) {
        const t0 = deckClip.chunks.length ? deckClip.chunks[0].t : Date.now();
        const from = (trim.from != null) ? t0 + trim.from * 1000 : -Infinity;
        const to = (trim.to != null) ? t0 + trim.to * 1000 : Infinity;
        const kept = chunks.filter(c => c.t >= from && c.t <= to);
        if (!kept.length) { errorLine.textContent = 'Trim window is empty — nothing in those seconds.'; return; }
        chunks = kept;
      }
      var parts = [deckClip.init].concat(chunks.map(function(c) { return c.d; }));
      if (parts.length < 2) { errorLine.textContent = 'Buffer too short — let it run a few more seconds.'; return; }
      var blob = new Blob(parts, { type: deckClip.mime || 'video/mp4' });
      var bytes = await deck26BlobBytes(blob);
      var secs = Math.min(deckClipSeconds(), deckClip.chunks.length);
      var name = 'slot' + (deckClip.slot + 1) + '-' + deck26Slug(deckClip.label) + '-clip-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      errorLine.textContent = 'Saving clip (last ~' + secs + 's)…';
      var res = await window.deck.saveRecording({ data: bytes, name: name, ext: deckClip.ext });
      if (res && res.ok) {
        errorLine.textContent = 'Clip saved (last ~' + secs + 's): ' + res.file;
        try { window.deck.revealRecording(res.file); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:185', e); }
      } else {
        errorLine.textContent = 'Clip save failed: ' + ((res && res.error) || 'unknown');
      }
    } catch (e) {
      errorLine.textContent = 'Clip save failed: ' + String((e && e.message) || e).slice(0, 100);
    }
  }
  try {
    var cbBtn = document.getElementById('clipBufferBtn');
    if (cbBtn) cbBtn.addEventListener('click', async function(e) {
      if (e.shiftKey) {
        var n = await askText('Clip buffer length (seconds, 5–600)', String(deckClipSeconds()));
        if (n === null) return;
        var v = parseInt(n, 10);
        if (v >= 5 && v <= 600) localStorage.setItem('deck_clip_secs', String(v));
        deckClipUi();
        errorLine.textContent = 'Clip length: ' + deckClipSeconds() + 's.';
        return;
      }
      deckClipToggle();
    });
    var csBtn = document.getElementById('clipSaveBtn');
    if (csBtn) csBtn.addEventListener('click', function(e) { if (e && e.shiftKey) deckClipTrimSave(); else deckClipSave(); });
    deckClipUi();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:210', e); }

  async function deckStartAudioRecord(slotArg) {
    if (deckAudioRec.active) { deckStopAudioRecord(); errorLine.textContent = 'Audio recording stopped — saving…'; return true; }
    var slot = (typeof slotArg === 'number') ? slotArg : (slots[activeSlot] ? activeSlot : slots.findIndex(Boolean));
    var stream = null;
    try {
      if (slot >= 0 && deckNativeMedia(slot)) {
        // Native player: tap the slot's own mixer chain (post-EQ/compressor).
        if (!deckAttachSlotAudio(slot) || !deckAudioNodes[slot]) { errorLine.textContent = 'Audio tap failed for this slot.'; return false; }
        var ac = deckEnsureAC();
        var dest = ac.createMediaStreamDestination();
        deckAudioNodes[slot].gain.connect(dest);
        deckAudioRec.dest = dest;
        stream = dest.stream;
      } else {
        // Embed slot: try the capture's audio (loopback when the platform allows it).
        var cap = await deck26CaptureWindow(slot >= 0 ? slot : -1, true);
        var at = cap.stream.getAudioTracks();
        if (!at.length) {
          cap.stop();
          errorLine.textContent = 'That embed exposes no audio track — podcast mode works for local files and Kick/Twitch VODs.';
          return false;
        }
        deckAudioRec.cap = cap;
        stream = new MediaStream(at);
      }
      var pick = deckPickAudioMime();
      var rec = pick.t ? new MediaRecorder(stream, { mimeType: pick.t, audioBitsPerSecond: 192000 }) : new MediaRecorder(stream);
      deckAudioRec.chunks = [];
      rec.ondataavailable = function(e) { if (e.data && e.data.size) deckAudioRec.chunks.push(e.data); };
      rec.onstop = async function() {
        try {
          var blob = new Blob(deckAudioRec.chunks, { type: pick.t || 'audio/webm' });
          deckAudioRec.chunks = [];
          var bytes = await deck26BlobBytes(blob);
          var label = (slot >= 0 && slots[slot] && slots[slot].label) || 'audio';
          var name = 'podcast-' + deck26Slug(label) + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          var res = await window.deck.saveRecording({ data: bytes, name: name, ext: pick.ext });
          errorLine.textContent = (res && res.ok) ? ('Audio saved (' + pick.ext + '): ' + res.file) : ('Save failed: ' + ((res && res.error) || 'unknown'));
          if (res && res.ok) { try { window.deck.revealRecording(res.file); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:250', e); } }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:251', e); }
        try { if (deckAudioRec.dest) { deckAudioRec.dest.disconnect(); deckAudioRec.dest = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:252', e); }
        try { if (deckAudioRec.cap) { deckAudioRec.cap.stop(); deckAudioRec.cap = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:253', e); }
      };
      deckAudioRec.rec = rec;
      deckAudioRec.slot = slot;
      deckAudioRec.active = true;
      rec.start(1000);
      var btn = document.getElementById('recordSlotBtn');
      if (btn) btn.textContent = 'Stop audio rec';
      errorLine.textContent = 'Audio-only recording (podcast mode) — Record again to stop.';
      return true;
    } catch (e) {
      errorLine.textContent = 'Audio record failed: ' + String((e && e.message) || e).slice(0, 100);
      return false;
    }
  }
  function deckStopAudioRecord() {
    deckAudioRec.active = false;
    try { if (deckAudioRec.rec && deckAudioRec.rec.state !== 'inactive') deckAudioRec.rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:270', e); }
    var btn = document.getElementById('recordSlotBtn');
    if (btn) btn.textContent = 'Record';
  }
  try {
    var rab = document.getElementById('recAudioBtn');
    if (rab) rab.addEventListener('click', function() {
      deckRecAudioOnly = !deckRecAudioOnly;
      deckLS('deck_rec_audio_only', deckRecAudioOnly ? '1' : '0');
      deckRecAudioUi();
      errorLine.textContent = deckRecAudioOnly
        ? 'Podcast mode on — Record now captures audio only (native slots tap the mixer).'
        : 'Podcast mode off — Record captures video + audio.';
    });
    deckRecAudioUi();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:285', e); }

  // ——— Recording markers (chapters): drop with B, saved as a .markers.json sidecar ———
  var deckLastMarkers = { file: '', markers: [] };
  var __deckStartRecordV26 = deckStartRecord;
  deckStartRecord = async function(slotArg) {
    if (deckRecAudioOnly && !deckRec.active) return deckStartAudioRecord(slotArg);
    if (deckAudioRec.active) { deckStopAudioRecord(); return true; }
    if (!deckRec.active) deckRec.markers = [];
    return __deckStartRecordV26(slotArg);
  };
  function deckDropMarker() {
    if (!deckRec.active || !deckRec.startedAt) { errorLine.textContent = 'Start a recording first, then drop markers (B).'; return; }
    deckRec.markers = deckRec.markers || [];
    var t = (Date.now() - deckRec.startedAt) / 1000;
    deckRec.markers.push({ t: Math.round(t * 10) / 10, label: 'Marker ' + (deckRec.markers.length + 1) });
    errorLine.textContent = '⏺ Marker ' + deckRec.markers.length + ' at ' + fmtTime(t);
  }
  function deckShowMarkers() {
    var cur = (deckRec.active && deckRec.markers && deckRec.markers.length) ? { file: '(recording now)', markers: deckRec.markers } : deckLastMarkers;
    var body = deck26Modal('Recording markers', 460);
    if (!cur.markers.length) {
      body.innerHTML = '<p class="hint">No markers yet — press B while recording to drop one. They are saved next to the video as a .markers.json jump list.</p>';
      return;
    }
    var list = document.createElement('div');
    list.className = 'fx-modal-list';
    cur.markers.forEach(function(m) {
      var row = document.createElement('div');
      row.className = 'fx-row';
      row.innerHTML = '<span class="fx-grow"></span><button type="button">Copy time</button>';
      row.querySelector('.fx-grow').textContent = fmtTime(m.t) + ' · ' + (m.label || 'marker');
      row.querySelector('button').addEventListener('click', function() {
        try { navigator.clipboard.writeText(fmtTime(m.t)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:318', e); }
      });
      list.appendChild(row);
    });
    body.appendChild(list);
    var p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'File: ' + (cur.file || '—');
    body.appendChild(p);
  }
  try {
    var rmb = document.getElementById('recMarkerBtn');
    if (rmb) rmb.addEventListener('click', deckDropMarker);
    var rms = document.getElementById('recMarkersBtn');
    if (rms) rms.addEventListener('click', deckShowMarkers);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:333', e); }

  // ——— Audio-only recording (podcast mode): mixer tap for native slots ———
  var deckRecAudioOnly = deckLSBool('deck_rec_audio_only', false);
  var deckAudioRec = { active: false, rec: null, chunks: [], dest: null, cap: null, slot: -1 };
  function deckRecAudioUi() {
    var b = document.getElementById('recAudioBtn');
    if (b) b.textContent = deckRecAudioOnly ? 'Record: AUDIO-ONLY' : 'Record: audio-only off';
  }
  function deckPickAudioMime() {
    var prefer = [
      { t: 'audio/mp4', ext: '.m4a' },
      { t: 'audio/webm;codecs=opus', ext: '.webm' },
      { t: 'audio/webm', ext: '.webm' }
    ];
    for (var i = 0; i < prefer.length; i++) {
      try { if (MediaRecorder.isTypeSupported(prefer[i].t)) return prefer[i]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:349', e); }
    }
    return { t: '', ext: '.webm' };
  }

  // ——— GIF capture from a native player (G = 3 s, Shift+G = 6 s) ———
  // Embeds (YouTube/Twitch iframes) can't be frame-captured without a picker,
  // so GIF is native players only (local files, direct VODs); the message says so.
  async function deckGif(slot, secs) {
    slot = (typeof slot === 'number') ? slot : activeSlot;
    secs = Math.max(1, Math.min(6, +secs || 3));
    if (!slots[slot]) { errorLine.textContent = 'Active slot is empty — nothing to capture.'; return; }
    var media = null;
    try { media = deckNativeMedia(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:362', e); }
    if (!media || media.tagName !== 'VIDEO' || !media.videoWidth) {
      errorLine.textContent = 'GIF needs a native video player (local file or direct VOD) — embeds can\u2019t be frame-captured. Use Record instead.';
      return;
    }
    if (!window.deck || !window.deck.gifMake) { errorLine.textContent = 'GIF needs the Electron shell (restart Deck).'; return; }
    var fps = 8, n = Math.min(48, Math.max(8, Math.round(secs * fps)));
    var scale = Math.min(1, 480 / (media.videoWidth || 480));
    var w = Math.max(2, Math.round(media.videoWidth * scale / 2) * 2);
    var h = Math.max(2, Math.round(media.videoHeight * scale / 2) * 2);
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d');
    var frames = [];
    errorLine.textContent = 'Capturing GIF (' + secs + ' s)…';
    for (var k = 0; k < n; k++) {
      try { ctx.drawImage(media, 0, 0, w, h); frames.push(cv.toDataURL('image/png').split(',')[1]); }
      catch (e) { break; }
      await new Promise(function(r) { setTimeout(r, Math.round(1000 / fps)); });
    }
    if (!frames.length) { errorLine.textContent = 'GIF failed: no frames captured.'; return; }
    var r = null;
    try { r = await window.deck.gifMake({ frames: frames, fps: fps }); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    if (!r || !r.ok) {
      errorLine.textContent = 'GIF failed: ' + ((r && r.error === 'no-ffmpeg') ? 'ffmpeg is missing from PATH.' : ((r && r.error) || 'encode error')) + '.';
      return;
    }
    try {
      var label = (slots[slot] && slots[slot].label) || ('slot ' + (slot + 1));
      var name = 'gif-slot' + (slot + 1) + '-' + deck26Slug(label) + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      var res = await window.deck.saveRecording({ data: r.data, name: name, ext: '.gif' });
      if (res && res.ok) errorLine.textContent = 'GIF saved (' + frames.length + ' frames) → ' + (res.file || res.dir || '') + '.';
      else if (res && res.cancelled) errorLine.textContent = 'GIF not saved (cancelled).';
      else errorLine.textContent = 'GIF save failed: ' + ((res && res.error) || 'unknown');
    } catch (e) { errorLine.textContent = 'GIF save failed: ' + String((e && e.message) || e).slice(0, 100); }
  }
  // ——— Screenshot slot → PNG (P; Shift+P = 5-frame burst) ———
  async function deckScreenshot(slot, burst) {
    slot = (typeof slot === 'number') ? slot : activeSlot;
    if (!slots[slot]) { errorLine.textContent = 'Active slot is empty — nothing to screenshot.'; return; }
    var shots = burst ? 5 : 1;
    var ok = 0, where = '';
    for (var k = 0; k < shots; k++) {
      try {
        var r = await deckScreenshotOnce(slot, burst ? k : -1);
        if (r && r.ok) { ok++; where = r.dir || where; }
        if (r && r.cancelled) { errorLine.textContent = 'Screenshot not saved (cancelled).'; break; }
      }
      catch (e) { errorLine.textContent = 'Screenshot failed: ' + String((e && e.message) || e).slice(0, 100); break; }
      if (k < shots - 1) await new Promise(function(r) { setTimeout(r, 400); });
    }
    if (ok) errorLine.textContent = (burst ? ('Burst saved: ' + ok + ' PNGs') : 'Screenshot saved') + (where ? (' → ' + where + '.') : '.');
  }
  var deckShotAnnotateNext = false;
  // Screenshot annotation: arrows + text on the captured frame. Redraws base
  // + strokes so Undo/Clear are trivial. Resolves with the canvas (annotated
  // or original) or null when cancelled.
  function deckAnnotateShot(base) {
    return new Promise(function(resolve) {
      try {
        var bd = deck26Modal('Annotate screenshot', 860);
        var bar = document.createElement('div');
        bar.className = 'dash-toolbar';
        var tool = 'arrow', color = '#ff5a36', strokes = [];
        var mkBtn = function(t, title, fn) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'fx-modal-btn'; b.textContent = t; b.title = title;
          b.addEventListener('click', function() { fn(); paintTools(); });
          bar.appendChild(b); return b;
        };
        var arrowB = mkBtn('Arrow', 'Drag to draw an arrow', function() { tool = 'arrow'; });
        var textB = mkBtn('Text', 'Click to place text', function() { tool = 'text'; });
        var paintTools = function() {
          try { arrowB.classList.toggle('on', tool === 'arrow'); textB.classList.toggle('on', tool === 'text'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:435', e); }
        };
        ['#ff5a36', '#ffd23f', '#53fc18', '#ffffff'].forEach(function(c) {
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'fx-modal-btn'; b.title = c;
          b.style.cssText = 'min-width:26px;background:' + c + '33;border-color:' + c;
          b.textContent = 'o';
          b.addEventListener('click', function() { color = c; });
          bar.appendChild(b);
        });
        mkBtn('Undo', 'Remove last stroke', function() { strokes.pop(); redraw(); });
        mkBtn('Clear', 'Remove all strokes', function() { strokes = []; redraw(); });
        bd.appendChild(bar);
        var wrap = document.createElement('div');
        wrap.style.cssText = 'max-height:56vh;overflow:auto;background:#000;border-radius:8px;';
        var cv = document.createElement('canvas');
        cv.style.cssText = 'display:block;max-width:100%;cursor:crosshair;';
        var scale = Math.min(1, 820 / (base.width || 820));
        cv.width = Math.max(1, Math.round(base.width * scale));
        cv.height = Math.max(1, Math.round(base.height * scale));
        wrap.appendChild(cv);
        bd.appendChild(wrap);
        var ctx = cv.getContext('2d');
        function redraw() {
          ctx.clearRect(0, 0, cv.width, cv.height);
          ctx.drawImage(base, 0, 0, cv.width, cv.height);
          strokes.forEach(function(s) {
            ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
            ctx.lineWidth = Math.max(2, cv.width / 400); ctx.lineCap = 'round';
            if (s.kind === 'arrow') {
              var dx = s.x1 - s.x0, dy = s.y1 - s.y0;
              ctx.beginPath(); ctx.moveTo(s.x0, s.y0); ctx.lineTo(s.x1, s.y1); ctx.stroke();
              var a = Math.atan2(dy, dx), hs = Math.max(8, cv.width / 60);
              ctx.beginPath();
              ctx.moveTo(s.x1, s.y1);
              ctx.lineTo(s.x1 - hs * Math.cos(a - 0.5), s.y1 - hs * Math.sin(a - 0.5));
              ctx.moveTo(s.x1, s.y1);
              ctx.lineTo(s.x1 - hs * Math.cos(a + 0.5), s.y1 - hs * Math.sin(a + 0.5));
              ctx.stroke();
            } else if (s.kind === 'text') {
              ctx.font = '600 ' + Math.max(12, Math.round(cv.width / 40)) + 'px system-ui,sans-serif';
              ctx.fillText(s.text, s.x0, s.y0);
            }
          });
        }
        redraw(); paintTools();
        var drawing = null;
        function pos(e) {
          var r = cv.getBoundingClientRect();
          return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
        }
        cv.addEventListener('mousedown', async function(e) {
          var p = pos(e);
          if (tool === 'text') {
            var t = await askText('Annotation text', '');
            if (t) { strokes.push({ kind: 'text', x0: p.x, y0: p.y, text: String(t).slice(0, 120), color: color }); redraw(); }
          } else { drawing = { kind: 'arrow', x0: p.x, y0: p.y, x1: p.x, y1: p.y, color: color }; }
        });
        cv.addEventListener('mousemove', function(e) {
          if (!drawing) return;
          var p = pos(e);
          drawing.x1 = p.x; drawing.y1 = p.y; redraw();
          ctx.strokeStyle = drawing.color; ctx.lineWidth = Math.max(2, cv.width / 400);
          ctx.beginPath(); ctx.moveTo(drawing.x0, drawing.y0); ctx.lineTo(drawing.x1, drawing.y1); ctx.stroke();
        });
        cv.addEventListener('mouseup', function() {
          if (drawing) { strokes.push(drawing); drawing = null; redraw(); }
        });
        var row = document.createElement('div');
        row.className = 'dash-toolbar';
        row.style.marginTop = '10px';
        var done = function(canvasOrNull) {
          try { deck26ModalClose(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:507', e); }
          resolve(canvasOrNull);
        };
        var saveB = document.createElement('button');
        saveB.type = 'button'; saveB.className = 'fx-modal-btn primary'; saveB.textContent = 'Save annotated';
        saveB.addEventListener('click', function() {
          var out = document.createElement('canvas');
          out.width = base.width; out.height = base.height;
          var octx = out.getContext('2d');
          octx.drawImage(base, 0, 0);
          var k = base.width / cv.width;
          strokes.forEach(function(s) {
            octx.strokeStyle = s.color; octx.fillStyle = s.color;
            octx.lineWidth = Math.max(3, base.width / 400); octx.lineCap = 'round';
            if (s.kind === 'arrow') {
              octx.beginPath(); octx.moveTo(s.x0 * k, s.y0 * k); octx.lineTo(s.x1 * k, s.y1 * k); octx.stroke();
              var dx = (s.x1 - s.x0) * k, dy = (s.y1 - s.y0) * k;
              var a = Math.atan2(dy, dx), hs = Math.max(12, base.width / 60);
              var ex = s.x1 * k, ey = s.y1 * k;
              octx.beginPath();
              octx.moveTo(ex, ey);
              octx.lineTo(ex - hs * Math.cos(a - 0.5), ey - hs * Math.sin(a - 0.5));
              octx.moveTo(ex, ey);
              octx.lineTo(ex - hs * Math.cos(a + 0.5), ey - hs * Math.sin(a + 0.5));
              octx.stroke();
            } else if (s.kind === 'text') {
              octx.font = '600 ' + Math.max(16, Math.round(base.width / 40)) + 'px system-ui,sans-serif';
              octx.fillText(s.text, s.x0 * k, s.y0 * k);
            }
          });
          done(out);
        });
        var origB = document.createElement('button');
        origB.type = 'button'; origB.className = 'fx-modal-btn'; origB.textContent = 'Save original';
        origB.addEventListener('click', function() { done(base); });
        var cancelB = document.createElement('button');
        cancelB.type = 'button'; cancelB.className = 'fx-modal-btn'; cancelB.textContent = 'Cancel';
        cancelB.addEventListener('click', function() { done(null); });
        row.appendChild(saveB); row.appendChild(origB); row.appendChild(cancelB);
        bd.appendChild(row);
      } catch (e) { resolve(base); }
    });
  }
  async function deckScreenshotOnce(slot, seq) {
    var canvas = null;
    var media = null;
    try { media = deckNativeMedia(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:553', e); }
    if (media && media.tagName === 'VIDEO' && media.videoWidth) {
      // Native player (local file, Kick/Twitch VOD HLS): grab the real frame.
      canvas = document.createElement('canvas');
      canvas.width = media.videoWidth; canvas.height = media.videoHeight;
      canvas.getContext('2d').drawImage(media, 0, 0);
    } else {
      // Embed (YouTube/Twitch iframe): Element Capture of the player only —
      // menus, tooltips or slot buttons over the video are not in the image.
      try {
        var ec = await deck26RequestCapture(false);
        if (await deckRestrictStream(ec, slot)) {
          var ev = document.createElement('video');
          ev.muted = true; ev.playsInline = true; ev.srcObject = ec;
          try { await ev.play(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:567', e); }
          var t0 = Date.now();
          while ((ev.readyState < 2 || !ev.videoWidth) && Date.now() - t0 < 3000) await new Promise(function(r) { setTimeout(r, 50); });
          await new Promise(function(r) { setTimeout(r, 250); });
          if (ev.videoWidth) {
            canvas = document.createElement('canvas');
            canvas.width = ev.videoWidth; canvas.height = ev.videoHeight;
            canvas.getContext('2d').drawImage(ev, 0, 0);
          }
        }
        try { ec.getTracks().forEach(function(t) { t.stop(); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:577', e); }
      } catch (e) { canvas = null; }
      // Fallback: capturePage on the .screen box (overlays may show).
      var shot = null;
      if (!canvas) try {
        if (window.deck && window.deck.captureSlot) {
          const host = screens[slot];
          const box = host ? (host.classList && host.classList.contains('screen') ? host : host.querySelector('.screen')) : null;
          const r = box ? box.getBoundingClientRect() : null;
          if (r && r.width > 4 && r.height > 4) {
            shot = await window.deck.captureSlot({ x: r.left, y: r.top, width: r.width, height: r.height });
          }
        }
      } catch (e) { shot = null; }
      if (canvas) {
        // captured above
      } else if (shot && shot.ok && shot.dataUrl) {
        canvas = document.createElement('canvas');
        const img = new Image();
        await new Promise(function(res, rej) {
          img.onload = res; img.onerror = rej;
          img.src = shot.dataUrl;
        });
        canvas.width = img.naturalWidth || img.width; canvas.height = img.naturalHeight || img.height;
        canvas.getContext('2d').drawImage(img, 0, 0);
      } else {
        var cap = await deck26CaptureWindow(slot, false);
        await new Promise(function(r) { setTimeout(r, 500); });
        if (!cap.canvas) { cap.stop(); throw new Error('no crop canvas'); }
        var copy = document.createElement('canvas');
        copy.width = cap.canvas.width; copy.height = cap.canvas.height;
        copy.getContext('2d').drawImage(cap.canvas, 0, 0);
        cap.stop();
        canvas = copy;
      }
    }
    // Alt flow annotates instead of saving directly (set by the button/shortcut).
    try {
      if (deckShotAnnotateNext) {
        deckShotAnnotateNext = false;
        var ann = await deckAnnotateShot(canvas);
        if (ann === null) throw new Error('annotation cancelled');
        if (ann) canvas = ann;
      }
    } catch (e) { if (String((e && e.message) || e).indexOf('cancelled') >= 0) throw e; }
    var dataUrl = canvas.toDataURL('image/png');
    var b64 = String(dataUrl.split(',')[1] || '');
    if (!b64) throw new Error('empty frame');
    var label = (slots[slot] && slots[slot].label) || ('slot ' + (slot + 1));
    var name = 'shot-slot' + (slot + 1) + '-' + deck26Slug(label) + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + (seq >= 0 ? '-' + (seq + 1) : '');
    var res = await window.deck.saveRecording({ data: b64, name: name, ext: '.png' });
    return (res && res.ok) ? { ok: true, dir: res.dir || '' } : (res && res.cancelled ? { cancelled: true } : null);
  }
  try {
    var ssb = document.getElementById('screenshotBtn');
    if (ssb) {
      ssb.title = 'Screenshot active slot to PNG (P · Alt+Shift+S burst · Alt+click annotates)';
      ssb.addEventListener('click', function(e) {
        if (e && e.altKey) { deckShotAnnotateNext = true; }
        deckScreenshot(activeSlot, !!e.shiftKey);
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:639', e); }

  function deckSchedOpen() {
    var body = deck26Modal('Recording scheduler', 720);
    var intro = document.createElement('p');
    intro.className = 'hint';
    intro.textContent = 'Auto-records a channel when it is live inside the time window (local time). Arm capture once per session — the picker asks which window to share; pick Deck. Twitch checks need a Client-ID in Settings.';
    body.appendChild(intro);
    var armRow = document.createElement('div');
    armRow.className = 'fx-row';
    var armBtn = document.createElement('button');
    armBtn.type = 'button';
    armBtn.textContent = deckSchedArm.stream ? 'Disarm capture' : 'Arm capture';
    var armState = document.createElement('span');
    armState.className = 'fx-grow';
    armState.textContent = deckSchedArm.stream
      ? (deckSchedRec.active ? 'Armed · recording "' + (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(deckSchedRec.entry.url, deckSchedRec.entry.label || deckSchedRec.entry.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:655', e); } return deckSchedRec.entry.label || deckSchedRec.entry.url; })() + '" now' : 'Armed — scheduled recordings can start.')
      : 'Not armed — nothing records until you arm.';
    armBtn.addEventListener('click', async function() {
      if (deckSchedArm.stream) {
        try { deckSchedArm.stream.getTracks().forEach(function(t) { t.stop(); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:659', e); }
        deckSchedArm.stream = null;
      } else {
        try { deckSchedArm.stream = await deck26RequestCapture(true); }
        catch (e) { errorLine.textContent = 'Arm failed: ' + String((e && e.message) || e).slice(0, 100); }
      }
      deckSchedOpen();
    });
    armRow.appendChild(armBtn); armRow.appendChild(armState);
    body.appendChild(armRow);
    var list = document.createElement('div');
    list.className = 'fx-modal-list';
    if (!deckSched.length) list.innerHTML = '<p class="hint">No schedules yet — add one below.</p>';
    deckSched.forEach(function(e, idx) {
      var row = document.createElement('div');
      row.className = 'fx-row';
      var en = document.createElement('input');
      en.type = 'checkbox'; en.checked = e.enabled !== false; en.title = 'Enabled';
      en.addEventListener('change', function() { e.enabled = en.checked; deckSchedSave(); });
      var lab = document.createElement('span');
      lab.className = 'fx-grow';
      var dayNames = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
      var daysTxt = (e.days && e.days.length) ? e.days.map(function(d) { return dayNames[d]; }).join(' ') : 'every day';
      lab.textContent = (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(e.url, e.label || e.url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:682', err); } return e.label || e.url; })() + ' · ' + deckSchedFmtMin(e.startMin) + '–' + deckSchedFmtMin(e.endMin) + ' · ' + daysTxt;
      lab.title = e.url;
      var del = document.createElement('button');
      del.type = 'button'; del.textContent = '×'; del.title = 'Delete schedule';
      del.addEventListener('click', function() {
        if (deckSchedRec.entry === e) deckSchedStopRec('schedule deleted');
        deckSched.splice(idx, 1); deckSchedSave(); deckSchedOpen();
      });
      row.appendChild(en); row.appendChild(lab); row.appendChild(del);
      list.appendChild(row);
    });
    body.appendChild(list);
    var form = document.createElement('div');
    form.className = 'fx-row';
    form.innerHTML = '<input type="text" id="schedUrl" placeholder="Channel URL (twitch/kick/youtube)" title="Channel URL — twitch.tv/…, kick.com/… or a YouTube channel" style="flex:1 1 100%;min-width:260px">' +
      '<input type="time" id="schedStart" value="00:00"><input type="time" id="schedEnd" value="23:59">' +
      '<span id="schedDays"></span><button type="button" id="schedAdd">Add</button>';
    body.appendChild(form);
    var dayNames2 = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    var dayHost = form.querySelector('#schedDays');
    dayNames2.forEach(function(nm, di) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = nm; b.setAttribute('data-day', String(di));
      b.className = 'mix-chan on';
      b.title = 'Toggle day (all on = every day)';
      b.addEventListener('click', function() { b.classList.toggle('on'); });
      dayHost.appendChild(b);
    });
    form.querySelector('#schedAdd').addEventListener('click', function() {
      var url = form.querySelector('#schedUrl').value.trim();
      if (!url || !parseUrl(url)) { errorLine.textContent = 'That channel URL does not parse.'; return; }
      var days = [];
      dayHost.querySelectorAll('button').forEach(function(b) { if (b.classList.contains('on')) days.push(+b.getAttribute('data-day')); });
      var p = parseUrl(url);
      deckSched.push({
        url: url, label: (p && p.label) || url,
        startMin: deckSchedParseTime(form.querySelector('#schedStart').value) || 0,
        endMin: deckSchedParseTime(form.querySelector('#schedEnd').value) != null ? deckSchedParseTime(form.querySelector('#schedEnd').value) : 1439,
        days: days.length === 7 ? [] : days,
        enabled: true
      });
      deckSchedSave(); deckSchedOpen();
      errorLine.textContent = 'Schedule added for ' + ((p && p.label) || url) + '.';
    });
  }
  function deckSchedFmtMin(m) {
    if (m == null) return '--:--';
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }
  try {
    var rsb = document.getElementById('recSchedBtn');
    if (rsb) rsb.addEventListener('click', deckSchedOpen);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:734', e); }

  async function deckSchedStartRec(e) {
    var schedName = e.label || e.url;
    try { if (typeof deckFriendlyLabel === 'function') schedName = deckFriendlyLabel(e.url, schedName); } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:738', err); }
    if (!deckSchedArm.stream) {
      errorLine.textContent = 'Scheduler: ' + schedName + ' is live, but capture is not armed (More ▸ Recording scheduler ▸ Arm capture).';
      return;
    }
    var vt = deckSchedArm.stream.getVideoTracks()[0];
    if (!vt || vt.readyState === 'ended') {
      deckSchedArm.stream = null;
      errorLine.textContent = 'Scheduler: the armed capture ended — re-arm it in the scheduler.';
      return;
    }
    var slot = -1;
    for (var i = 0; i < MAX_SLOTS; i++) if (slots[i] && slots[i].url === e.url) { slot = i; break; }
    if (slot < 0) {
      slot = deck26FreeSlot();
      if (slot < 0) { errorLine.textContent = 'Scheduler: no free slot for ' + schedName; return; }
      try { ensureLayoutForSlot(slot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:754', err); }
      loadUrl(e.url, slot);
      await new Promise(function(r) { setTimeout(r, 9000); });
    }
    try {
      var schedStream = deckSchedArm.stream;
      try {
        var vt0 = deckSchedArm.stream.getVideoTracks()[0];
        if (vt0 && vt0.clone) {
          var cl = new MediaStream([vt0.clone()]);
          if (await deckRestrictStream(cl, slot)) schedStream = cl;
          else cl.getTracks().forEach(function(t) { t.stop(); });
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:767', err); }
      var crop = deck26CropStream(schedStream, slot);
      try { if (typeof deckComAttach === 'function') await deckComAttach(crop.recStream, e.label || e.url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:769', err); }
      var picked = deckRecPickRecorder(crop.recStream, function(d) { deckSchedRec.chunks.push(d); });
      var rec = picked.rec;
      deckSchedRec.ext = picked.ext; deckSchedRec.mime = picked.mime;
      rec.onstop = async function() {
        try {
          var blob = new Blob(deckSchedRec.chunks, { type: picked.mime });
          deckSchedRec.chunks = [];
          var bytes = await deck26BlobBytes(blob);
          var name = 'sched-' + deck26Slug(e.label || e.url) + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          var res = await window.deck.saveRecording({ data: bytes, name: name, ext: picked.ext });
          errorLine.textContent = res && res.ok ? ('Scheduled recording saved: ' + res.file) : ('Scheduled save failed: ' + ((res && res.error) || 'unknown'));
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:781', err); }
        try { if (deckSchedRec.crop) deckSchedRec.crop.stop(); deckSchedRec.crop = null; } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:782', err); }
      };
      deckSchedRec.rec = rec; deckSchedRec.crop = crop; deckSchedRec.slot = slot; deckSchedRec.entry = e; deckSchedRec.active = true;
      rec.start(1000);
      deck26Beep();
      try { if (typeof deckFriendlyLabel === 'function') schedName = deckFriendlyLabel(e.url, schedName); } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:787', err); }
      try { if (typeof deckNotify === 'function') deckNotify({ title: 'Recording started', body: schedName + ' is live — scheduler is recording.', slot, channelUrl: e.url }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:788', err); }
      errorLine.textContent = '⏺ Scheduler recording ' + schedName + ' (slot ' + (slot + 1) + ').';
    } catch (err) {
      errorLine.textContent = 'Scheduler record failed: ' + String((err && err.message) || err).slice(0, 100);
    }
  }
  function deckSchedStopRec(reason) {
    if (!deckSchedRec.active) return;
    deckSchedRec.active = false;
    try { if (deckSchedRec.rec && deckSchedRec.rec.state !== 'inactive') deckSchedRec.rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('30-v26-clips-markers-screenshots:797', e); }
    errorLine.textContent = 'Scheduler stopped recording (' + (reason || 'done') + ') — saving…';
  }

