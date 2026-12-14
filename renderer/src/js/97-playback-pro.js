  // === Subtitle auto-sync (audio correlation, local/direct files) ===
  // Finds the first sustained speech in the audio and aligns the first cue
  // to it. Offset persists per video and re-applies on attach.
  const SUBOFF_KEY = 'deck_sub_offset_v1';
  function subOffGet(url) {
    try {
      const m = JSON.parse(localStorage.getItem(SUBOFF_KEY) || '{}') || {};
      let k = url;
      try { k = resumeKeyFor(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:9', e); }
      return (m[k] != null && isFinite(m[k])) ? m[k] : 0;
    } catch (e) { return 0; }
  }
  function subOffPut(url, ms) {
    try {
      const m = JSON.parse(localStorage.getItem(SUBOFF_KEY) || '{}') || {};
      let k = url;
      try { k = resumeKeyFor(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:17', e); }
      if (!ms) delete m[k]; else m[k] = Math.round(ms);
      localStorage.setItem(SUBOFF_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:20', e); }
  }
  function subTss(t) {
    const m = String(t || '').match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/);
    if (!m) return null;
    return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+('0.' + (m[4] || '0')));
  }
  function subFmt(t) {
    t = Math.max(0, t);
    const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = Math.floor(t % 60), ms = Math.floor((t % 1) * 1000);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(ms).padStart(3, '0');
  }
  function subParseCues(text) {
    const cues = [];
    String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).forEach(bl => {
      const lines = bl.split('\n').map(x => x.trim()).filter(Boolean);
      if (!lines.length) return;
      const ti = lines.findIndex(l => /-->/.test(l));
      if (ti < 0) return;
      const m = lines[ti].match(/(\S+)\s*-->\s*(\S+)/);
      if (!m) return;
      const a = subTss(m[1]), b = subTss(m[2]);
      if (a == null || b == null || b <= a) return;
      const body = lines.slice(ti + 1).join('\n').trim();
      if (!body || /^WEBVTT$/i.test(body)) return;
      cues.push({ start: a, end: b, text: body });
    });
    cues.sort((a, b) => a.start - b.start);
    return cues;
  }
  function subToVtt(cues) {
    return 'WEBVTT\n\n' + cues.map(c => subFmt(c.start) + ' --> ' + subFmt(c.end) + '\n' + c.text).join('\n\n') + '\n';
  }
  function subShowingTrackEl(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      const v = fr && (fr.querySelector('.nv-main') || fr.querySelector('video'));
      if (!v) return { v: null, el: null };
      const els = Array.from(v.querySelectorAll('track'));
      for (const el of els) {
        try { if (el.track && el.track.mode === 'showing') return { v, el }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:60', e); }
      }
      return { v, el: els[0] || null };
    } catch (e) { return { v: null, el: null }; }
  }
  function subApplyShift(i, offsetMs) {
    // Rewrites the showing sidecar track with shifted cues (blob URL swap).
    const { v, el } = subShowingTrackEl(i);
    if (!v || !el || !el.src) { errorLine.textContent = 'No subtitle track showing in slot ' + (i + 1) + '.'; return Promise.resolve(false); }
    return fetch(el.src).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(text => {
      const cues = subParseCues(text);
      if (!cues.length) throw new Error('no cues parsed');
      const off = (offsetMs || 0) / 1000;
      const shifted = cues.map(c => ({ start: Math.max(0, c.start + off), end: Math.max(0.2, c.end + off), text: c.text })).filter(c => c.end > c.start);
      const shiftedVtt = subToVtt(shifted);
      const blob = new Blob([shiftedVtt], { type: 'text/vtt' });
      const url = URL.createObjectURL(blob);
      const nv = document.createElement('track');
      nv.kind = 'subtitles'; nv.label = (el.label || 'subtitles') + (off >= 0 ? ' +' + Math.round(off * 10) / 10 + 's' : ' ' + Math.round(off * 10) / 10 + 's');
      nv.srclang = el.srclang || 'en'; nv.src = url;
      // The shifted copy replaces the original: keep it in the same shape as
      // every other Deck track so the fullscreen guard restores the SHIFTED
      // cues (not the old timing) if a media reload drops the selection.
      nv._deckSub = true;
      nv._deckKey = 'shift:' + (el._deckKey || el.label || 'subtitles') + ':' + Math.round(off * 1000);
      nv._deckKind = (el && el._deckKind) || 'file';
      nv._deckText = shiftedVtt;
      nv._deckFile = (el && el._deckFile) || '';
      nv._deckLabel = nv.label;
      nv._deckLang = (el && el._deckLang) || el.srclang || 'en';
      nv._deckDefault = false;
      el.remove();
      v.appendChild(nv);
      try { nv.track.mode = 'showing'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:84', e); }
      try { if (typeof subRememberModes === 'function') subRememberModes(v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:85', e); }
      try { if (typeof subWantSet === 'function') subWantSet(v, nv); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:want', e); }
      return true;
    }).catch(err => {
      errorLine.textContent = 'Subtitle shift failed: ' + String((err && err.message) || err).slice(0, 100);
      return false;
    });
  }
  async function subAutoSync(i) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    const { v } = subShowingTrackEl(i);
    if (!v) { errorLine.textContent = 'Attach subtitles first (palette → Subtitles & audio).'; return false; }
    errorLine.textContent = 'Auto-sync: listening for first speech…';
    try {
      const res = await fetch(s.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const ab = await res.arrayBuffer();
      if (!ab || ab.byteLength > 250 * 1048576) throw new Error('file too large (250 MB cap)');
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('no Web Audio');
      const ac = new AC();
      let buf = null;
      try { buf = await ac.decodeAudioData(ab); } finally { try { ac.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:108', e); } }
      if (!buf) throw new Error('could not decode audio');
      const ch0 = buf.getChannelData(0), sr = buf.sampleRate, win = Math.floor(sr * 0.1);
      let speechT = -1, hot = 0;
      for (let p = 0; p < ch0.length && p / sr < Math.min(buf.duration, 600); p += win) {
        let sum = 0, n = 0;
        for (let j = p; j < Math.min(p + win, ch0.length); j += 11) { const x = ch0[j]; sum += x * x; n++; }
        if (Math.sqrt(sum / Math.max(1, n)) > 0.02) { hot += 0.1; if (hot >= 0.5) { speechT = p / sr; break; } }
        else hot = 0;
      }
      if (speechT < 0) throw new Error('no sustained speech found in the first minutes');
      // First cue of the showing track.
      const { el } = subShowingTrackEl(i);
      if (!el || !el.src) throw new Error('subtitle track vanished');
      const text = await (await fetch(el.src)).text();
      const cues = subParseCues(text);
      if (!cues.length) throw new Error('no cues parsed');
      const offsetMs = Math.round((speechT - cues[0].start) * 1000);
      if (Math.abs(offsetMs) < 300) { errorLine.textContent = 'Subtitles already in sync (off by ' + offsetMs + ' ms).'; return true; }
      if (Math.abs(offsetMs) > 30000) throw new Error('offset ' + Math.round(offsetMs / 1000) + 's looks wrong — not applied');
      const ok = await subApplyShift(i, offsetMs);
      if (ok) {
        subOffPut(s.url, (subOffGet(s.url) || 0) + offsetMs);
        errorLine.textContent = 'Subtitles shifted ' + (offsetMs > 0 ? '+' : '') + (offsetMs / 1000).toFixed(1) + 's (saved for this video).';
      }
      return ok;
    } catch (err) {
      errorLine.textContent = 'Auto-sync failed: ' + String((err && err.message) || err).slice(0, 120);
      return false;
    }
  }
  try {
    // Every subtitle source (file, embedded track, download) lands in
    // subAttachText: re-apply this video's saved offset after it.
    const __subAttachOff = subAttachText;
    subAttachText = function(i) {
      const r = __subAttachOff.apply(this, arguments);
      try {
        const s = slots[i];
        const off = s && s.url ? subOffGet(s.url) : 0;
        if (r && off) setTimeout(() => { try { subApplyShift(i, off); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:148', e); } }, 1200);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:149', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:152', e); }
  // === Extended speed 0.1–8x (native caps differ from YouTube) ===
  function speedExact(i, rate) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.parsed) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    const k = s.parsed.kind || '';
    const isYt = k === 'youtube' || k === 'youtube-channel';
    let v = parseFloat(rate);
    if (!isFinite(v)) { errorLine.textContent = 'Not a number.'; return false; }
    if (isYt) {
      v = Math.max(0.25, Math.min(4, v));
      s.speed = Math.round(v * 100) / 100;
      try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:165', e); }
      errorLine.textContent = 'Slot ' + (i + 1) + ' speed ' + s.speed + 'x (embeds may snap to their own ladder).';
    } else {
      v = Math.max(0.1, Math.min(8, Math.round(v * 100) / 100));
      s.speed = v;
      try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:170', e); }
      try { if (typeof imemCapture === 'function') imemCapture(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:171', e); }
      errorLine.textContent = 'Slot ' + (i + 1) + ' speed ' + v + 'x.';
    }
    return true;
  }
  async function speedExactAsk(i) {
    if (typeof i !== 'number') i = activeSlot;
    const cur = (function() { try { return slotSpeed(i); } catch (e) { return 1; } })();
    const v = await askText('Exact speed (native 0.1–8x, embeds 0.25–4x)', String(cur));
    if (v == null) return false;
    return speedExact(i, v);
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Subtitles: auto-sync to speech (active slot)…', run: () => subAutoSync(activeSlot), hay: 'subtitle sync offset speech align sidecar' },
        { label: 'Speed: exact rate…', run: () => speedExactAsk(activeSlot), hay: 'speed exact rate 0.1 8x custom' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:189', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      subParse: (t) => subParseCues(t),
      subShift: (i, ms) => subApplyShift(typeof i === 'number' ? i : activeSlot, ms),
      subAutoSync: (i) => subAutoSync(typeof i === 'number' ? i : activeSlot),
      subOffset: (url, ms) => {
        const u = url || ((slots[activeSlot] || {}).url || '');
        if (ms !== undefined && u) subOffPut(u, ms);
        return u ? subOffGet(u) : 0;
      },
      speedExact: (i, r) => speedExact(typeof i === 'number' ? i : activeSlot, r),
      stepFrame: (i, d) => { try { return deckStepFrame(typeof i === 'number' ? i : activeSlot, d < 0 ? -1 : 1); } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('97-playback-pro:204', e); }
