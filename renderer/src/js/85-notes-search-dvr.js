  // ═══ Full-text note search ═══
  // Every timestamped note, every video: one search box, results seek (and
  // load) on click, moment links copyable.
  function noteSearchAll() {
    let m = {};
    try { m = JSON.parse(localStorage.getItem('deck_time_notes_v1') || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:6', e); }
    const out = [];
    Object.keys(m).forEach(k => {
      (m[k] || []).forEach(n => {
        if (n && (n.text || n.label)) out.push({ key: k, t: n.t || 0, text: n.text || '', url: n.url || '', label: n.label || n.url || k, ts: n.ts || 0, frame: !!n.frame });
      });
    });
    out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return out;
  }
  async function noteSearchOpen(prefill) {
    try {
      const q = prefill != null ? prefill : await askText('Search all timestamped notes', '');
      if (q == null) return false;
      const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
      const all = noteSearchAll();
      const hits = words.length ? all.filter(n => {
        const hay = (n.text + ' ' + n.label).toLowerCase();
        return words.every(w => hay.indexOf(w) >= 0);
      }) : all.slice(0, 60);
      const bd = msModal('noteSearchModal', '<h2>Notes matching "' + escHtml(String(q).slice(0, 50)) + '"</h2>' +
        (hits.length ? hits.slice(0, 80).map((n, j) => '<div class="nch-row" data-j="' + j + '"><span class="lp-m"></span>' +
          '<button type="button" data-a="seek" title="Open + seek">' + escHtml(fmtTime(n.t)) + '</button>' +
          '<button type="button" data-a="link" title="Copy moment link">🔗</button></div>').join('')
          : '<div class="ms-empty">No notes match.</div>') +
        '<div class="actions"><button type="button" class="primary" id="nsClose">Done</button></div>', 'ms-modal');
      bd.querySelectorAll('.nch-row .lp-m').forEach(el => {
        const n = hits[+el.closest('.nch-row').dataset.j];
        el.textContent = (n.text || '(no text)') + ' — ' + String(n.label).slice(0, 50);
      });
      bd._rows = hits;
      bd.querySelector('#nsClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:37', e); } });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const n = bd._rows[+b.closest('.nch-row').dataset.j];
        if (!n) return;
        if (b.dataset.a === 'link') { try { tNoteCopy(deckMomentUrl(n.url, n.t)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:43', err); } return; }
        try { bd.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:44', err); }
        try { tNoteSeekOrLoad(n); } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:45', err); }
      });
      return true;
    } catch (e) { return false; }
  }
  // ═══ Disk-backed DVR buffer ═══
  // While a native live stream timeshifts, the live edge is also recorded to
  // disk (MediaRecorder of the element). Jumping back to live (or the slot
  // changing) stops the recorder and saves the buffer as a TIMESHIFT file, so
  // pausing for hours survives evicted memory buffers and restarts. YouTube
  // live relies on the platform DVR window; its paused state is persisted so
  // resume-behind-live survives a reload.
  const DVRDISK_KEY = 'deck_dvr_v1';
  function dvrDiskSaveRec(st, label) {
    try {
      const rec = st && st.disk && st.disk.rec;
      const chunks = st && st.disk && st.disk.chunks;
      if (st && st.disk) { try { st.disk.done = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:62', e); } st.disk = null; }
      if (!rec || !chunks || !chunks.length) return;
      try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:64', e); }
      const mime = (st && st.diskMime) || 'video/webm';
      setTimeout(() => {
        try {
          if (!chunks.length) return;
          const blob = new Blob(chunks, { type: mime });
          if (blob.size < 50000) return; // blip, not a buffer
          blob.arrayBuffer().then(async (ab) => {
            try {
              const bytes = new Uint8Array(ab);
              const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(/:/g, '-');
              const res = await window.deck.saveRecording({ data: bytes, name: 'TIMESHIFT ' + String(label || 'live').slice(0, 40) + ' ' + stamp, ext: '.webm' });
              errorLine.textContent = res && res.ok ? ('Timeshift buffer saved (' + Math.round(blob.size / 1048576) + ' MB).') : 'Timeshift buffer could not be saved.';
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:77', e); }
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:79', e); }
      }, 400);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:81', e); }
  }
  function dvrRecStart(i, st) {
    try {
      if (!st || st.kind !== 'native' || st.disk) return false;
      const v = (typeof dvrVideo === 'function') ? dvrVideo(i) : null;
      if (!v || typeof v.captureStream !== 'function') return false;
      const stream = v.captureStream();
      if (!stream || !stream.getTracks().length) return false;
      const mime = (window.MediaRecorder && MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) ? 'video/webm;codecs=vp9,opus'
        : (window.MediaRecorder && MediaRecorder.isTypeSupported('video/webm')) ? 'video/webm' : '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2500000 }) : new MediaRecorder(stream);
      st.disk = { rec, chunks: [], started: Date.now(), done: false, mime: mime || 'video/webm' };
      st.diskMime = st.disk.mime;
      rec.ondataavailable = (e) => {
        try {
          if (e.data && e.data.size) st.disk.chunks.push(e.data);
          let total = 0;
          st.disk.chunks.forEach(c => { total += c.size || 0; });
          if (total > 400 * 1048576) { errorLine.textContent = 'Timeshift buffer capped at 400 MB — saved now.'; dvrDiskSaveRec(st, (slots[i] || {}).label); }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:101', err); }
      };
      rec.onstop = () => { try { if (st.disk && !st.disk.done) { /* finalized by dvrDiskSaveRec */ } } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:103', e); } };
      rec.start(2000);
      return true;
    } catch (e) { return false; }
  }
  function dvrDiskSync() {
    try {
      const o = {};
      Object.keys(DVR.st || {}).forEach(i => {
        const st = DVR.st[i];
        if (st && st.url && (st.kind === 'youtube' || st.kind === 'native') && !st.resumed) o[i] = { url: st.url, w0: st.w0, kind: st.kind };
      });
      localStorage.setItem(DVRDISK_KEY, JSON.stringify(o));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:116', e); }
  }
  try {
    const __dvrPauseDisk = dvrPause;
    dvrPause = function(i) {
      const r = __dvrPauseDisk.apply(this, arguments);
      try {
        if (r) {
          const si = (typeof i === 'number') ? i : activeSlot;
          const st = (typeof dvrSt === 'function') ? dvrSt(si) : (DVR.st && DVR.st[si]);
          if (st && dvrRecStart(si, st)) errorLine.textContent += ' Live edge is being recorded to disk.';
          dvrDiskSync();
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:129', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:132', e); }
  try {
    const __dvrLiveDisk = dvrLive;
    dvrLive = function(i) {
      let st = null, label = '';
      try {
        const si = (typeof i === 'number') ? i : activeSlot;
        st = (typeof dvrSt === 'function') ? dvrSt(si) : (DVR.st && DVR.st[si]);
        label = (slots[si] || {}).label || '';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:141', e); }
      const r = __dvrLiveDisk.apply(this, arguments);
      try { if (st && st.disk) { errorLine.textContent = 'Back at the live edge — saving the timeshift buffer…'; dvrDiskSaveRec(st, label); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:143', e); }
      try { dvrDiskSync(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:144', e2); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:147', e); }
  setInterval(() => {
    // Orphaned recorders (slot closed / URL changed) get finalized, and the
    // persisted paused state from before a restart is restored for YouTube.
    try {
      Object.keys(DVR.st || {}).forEach(i => {
        const st = DVR.st[i];
        if (st && st.disk && (!slots[i] || slots[i].url !== st.url)) {
          dvrDiskSaveRec(st, st.url);
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:158', e); }
  }, 30000);
  setTimeout(() => {
    try {
      const o = JSON.parse(localStorage.getItem(DVRDISK_KEY) || '{}') || {};
      Object.keys(o).forEach(k => {
        try {
          const i = +k, sv = o[k];
          const s = slots[i];
          if (!s || s.url !== sv.url || DVR.st[i]) { delete o[k]; return; }
          if (sv.kind === 'youtube') {
            DVR.st[i] = { url: sv.url, kind: 'youtube', v0: 0, w0: sv.w0, resumed: null };
            try { dvrPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:170', e); }
            errorLine.textContent = 'Slot ' + (i + 1) + ': resumed timeshift from before the restart (' + Math.max(0, Math.round((Date.now() - sv.w0) / 1000)) + 's behind).';
          }
          delete o[k];
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:174', e); }
      });
      localStorage.setItem(DVRDISK_KEY, JSON.stringify(o));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:177', e); }
  }, 6000);
  // ═══ Chapter upgrades ═══
  // Hover thumbnails on the strip (YouTube via storyboards), and
  // silence-split auto-chapters for local files. The chapter browser owns search.
  document.addEventListener('mouseover', (e) => {
    try {
      const b = e.target && e.target.closest ? e.target.closest('.deck-chapters button[data-t]') : null;
      if (!b || !b.dataset.t) return;
      const fr = b.closest('.screen-frame');
      const i = fr ? +(fr.dataset.slot || -1) : -1;
      const s = (i >= 0 && slots[i]) ? slots[i] : null;
      if (!s || !s.url) return;
      const t = parseFloat(b.dataset.t) || 0;
      let vid = null;
      try { vid = (typeof sbYtId === 'function') ? sbYtId(s.url, s.parsed) : null; } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:192', err); }
      if (!vid) {
        try { sbPreviewShow(null, t, e.clientX, e.clientY); setTimeout(() => { try { sbPreviewHideSoon(); } catch (x) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:194', x); } }, 900); } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:194', err); }
        return;
      }
      window.__deck25.sbSpecFor(vid).then(sb => {
        try {
          if (!sb || !document.contains(b)) return;
          const pick = (function() {
            const timed = sb.boards.map((x, j) => ({ x, j })).filter(z => z.x.iv > 0);
            const pool = timed.length ? timed : sb.boards.map((x, j) => ({ x, j }));
            pool.sort((a, c) => a.x.w - c.x.w);
            for (const z of pool) if (z.x.w >= 160) return z;
            return pool[pool.length - 1];
          })();
          const tile=sbTile(sb,pick.j,t);
          if(slots[i]!==s||!document.contains(b)||!b.matches(':hover'))return;
          sbPreviewShow(tile,t,e.clientX,e.clientY);
          setTimeout(() => { try { sbPreviewHideSoon(); } catch (x) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:214', x); } }, 1200);
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:215', err); }
      }).catch(() => {});
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:217', err); }
  });
  document.addEventListener('mouseout', (e) => {
    try { if (e.target && e.target.closest && e.target.closest('.deck-chapters button[data-t]')) sbPreviewHideSoon(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:220', err); }
  });
  // Silence-split: local/direct files → chapters at 2s+ silences.
  const SIL_KEY = 'deck_silchapters_v1';
  function silAll() { try { return JSON.parse(localStorage.getItem(SIL_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function silKeyFor(s) {
    try { return resumeKeyFor(s.url, s.parsed); } catch (e) { return String((s && s.url) || ''); }
  }
  async function silSplit(i) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    const k = (s.parsed && s.parsed.kind) || '';
    const fetchable = /^(local|local-direct|direct)/.test(k) || /^file:/i.test(s.url) || /\.(mp3|m4a|ogg|opus|wav|flac|mp4|m4v|webm|mkv)(\?|#|$)/i.test(s.url);
    if (!fetchable) { errorLine.textContent = 'Silence-split works on local and direct files (embeds are not downloadable).'; return false; }
    errorLine.textContent = 'Analyzing audio for silences… (up to a minute for large files)';
    try {
      const res = await fetch(s.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const ab = await res.arrayBuffer();
      if (!ab || ab.byteLength > 250 * 1048576) throw new Error('file too large (250 MB cap)');
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('no Web Audio in this shell');
      const ac = new AC();
      let buf = null;
      try { buf = await ac.decodeAudioData(ab); } finally { try { ac.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:267', e); } }
      if (!buf || !buf.duration) throw new Error('could not decode audio');
      const ch0 = buf.getChannelData(0);
      const sr = buf.sampleRate, win = Math.floor(sr * 0.1);
      const bounds = [0];
      let silStart = -1;
      const SIL_DB = 0.015, MIN_SIL_S = 2, MIN_CH_S = 30, MAX_CH = 48;
      for (let p = 0; p < ch0.length; p += win) {
        let sum = 0, n = 0;
        for (let j = p; j < Math.min(p + win, ch0.length); j += 7) { const v = ch0[j]; sum += v * v; n++; }
        const rms = Math.sqrt(sum / Math.max(1, n));
        const t = p / sr;
        if (rms < SIL_DB) { if (silStart < 0) silStart = t; }
        else {
          if (silStart >= 0) {
            const dur = t - silStart;
            if (dur >= MIN_SIL_S && silStart - bounds[bounds.length - 1] >= MIN_CH_S && bounds.length < MAX_CH) bounds.push(Math.round(silStart * 10) / 10);
            silStart = -1;
          }
        }
      }
      if (bounds.length < 2) { errorLine.textContent = 'No clean silences found — nothing to split on.'; return false; }
      const list = bounds.map((t, j) => ({ t, title: 'Part ' + (j + 1) + ' · ' + fmtTime(t) }));
      const m = silAll(); m[silKeyFor(s)] = { at: Date.now(), label: s.label || s.url, list };
      try { localStorage.setItem(SIL_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:291', e); }
      // Attach to the live element too, so the chapter popup/steps see them.
      try {
        const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
        const v = fr && (fr.querySelector('.nv-main') || fr.querySelector('video, audio'));
        if (v) v._chapters = list.map(c => ({ t: c.t, title: c.title }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:297', e); }
      errorLine.textContent = 'Split into ' + list.length + ' chapters — opening them now.';
      silOpenFor(i);
      return true;
    } catch (err) {
      errorLine.textContent = 'Silence-split failed: ' + String((err && err.message) || err).slice(0, 120);
      return false;
    }
  }
  function silOpenFor(i) {
    try {
      const s = slots[i];
      if (!s) return false;
      const e = silAll()[silKeyFor(s)];
      if (!e || !e.list || !e.list.length) { errorLine.textContent = 'No auto-chapters for this file yet — run silence-split first.'; return false; }
      deckChaptersModal((s.label || 'Auto-chapters') + ' (' + e.list.length + ')', e.list, i);
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Search all timestamped notes…', run: () => noteSearchOpen(), hay: 'search notes timestamps find text' },
        { label: 'Silence-split the active file into chapters…', run: () => silSplit(activeSlot), hay: 'silence split auto chapters local file' },
        { label: 'Auto-chapters for the active file…', run: () => silOpenFor(activeSlot), hay: 'auto chapters silence split list' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:323', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      noteSearch: (q) => {
        const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
        const all = noteSearchAll();
        return (words.length ? all.filter(n => words.every(w => (n.text + ' ' + n.label).toLowerCase().indexOf(w) >= 0)) : all)
          .slice(0, 60).map(n => ({ t: n.t, text: n.text, label: n.label, url: n.url }));
      },
      noteCount: () => noteSearchAll().length,
      dvrDisk: (i) => {
        try {
          const st = DVR.st[(typeof i === 'number') ? i : activeSlot];
          return st && st.disk ? { started: st.disk.started, chunks: st.disk.chunks.length } : null;
        } catch (e) { return null; }
      },
      dvrPersisted: () => { try { return JSON.parse(localStorage.getItem(DVRDISK_KEY) || '{}') || {}; } catch (e) { return {}; } },
      silSplit: (i) => silSplit(typeof i === 'number' ? i : activeSlot),
      silGet: (url) => {
        try {
          const m = silAll();
          if (url) {
            const k = (typeof resumeKeyFor === 'function') ? resumeKeyFor(url) : url;
            return m[k] || null;
          }
          return m;
        } catch (e) { return null; }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('85-notes-search-dvr:353', e); }
