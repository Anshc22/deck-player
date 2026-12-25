  // ═══ Subtitles + multi-audio for native players ═══
  // Sidecar auto-load (.srt/.vtt next to a local file, via subs-siblings),
  // manual subtitle picker, OpenSubtitles search (user API key; download needs
  // their login), and an audio-track picker where the container exposes
  // tracks. CC / AUD buttons join the native bar; full dialog in the palette.
  const SUB_KEY = 'deck_subs_v1';
  function subCfg() {
    try { return Object.assign({ auto: true, key: '', user: '', pass: '', lang: 'en', saveSidecar: true, limit: 10 }, JSON.parse(localStorage.getItem(SUB_KEY) || '{}')); } catch (e) { return { auto: true, key: '', user: '', pass: '', lang: 'en', saveSidecar: true, limit: 10 }; }
  }
  function subSaveCfg(o) { try { localStorage.setItem(SUB_KEY, JSON.stringify(o)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:10', e); } }
  function subSlotVideo(i) {
    try { return screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video')); } catch (e) { return null; }
  }
  function subTracks(i) {
    const v = subSlotVideo(i);
    const out = [];
    try {
      const tt = v && v.textTracks;
      const els = v ? Array.from(v.querySelectorAll('track')) : [];
      for (let k = 0; tt && k < tt.length; k++) {
        const el = els.find(x => x.track === tt[k]);
        out.push({ i: k, label: tt[k].label || ('Track ' + (k + 1)), lang: tt[k].language || '', showing: tt[k].mode === 'showing', key: (el && el._deckKey) || '', kind: (el && el._deckKind) || '', file: (el && el._deckFile) || '', cues: tt[k].cues?.length || 0, firstCue: tt[k].cues?.length ? tt[k].cues[0].startTime : null, loadState: el?.readyState });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:24', e); }
    return out;
  }
  // The modes Deck chose, per track object: re-applied when Chromium's own
  // automatic track selection flips a track (see subAttachText).
  function subRememberModes(v) {
    try { v._subWant = new Map(Array.from(v.textTracks).map(x => [x, x.mode])); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:30', e); }
  }
  // The one track the viewer wants on, kept on the video element itself so it
  // survives a fullscreen transition or a media reload. Chromium disables
  // every <track> without a `default` attribute when a media element reloads
  // its resource, and a fullscreen transition is one of the moments where
  // that selection can be re-evaluated: without this the subtitles silently
  // stop rendering even though the track is still attached.
  function subWantSet(v, el) {
    try {
      v._deckSubOff = false;
      v._deckSubWant = {
        key: el._deckKey, label: el._deckLabel, lang: el._deckLang,
        text: el._deckText, file: el._deckFile, kind: el._deckKind,
        isDefault: !!el._deckDefault
      };
      subHookReassert(v);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:want-set', e); }
  }
  function subWantClear(v) {
    try { v._deckSubWant = null; v._deckSubOff = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:want-clear', e); }
  }
  function subDeckTracks(v) {
    try { return Array.from(v.querySelectorAll('track')).filter(x => x._deckSub); } catch (e) { return []; }
  }
  // Build a blob-VTT track element. `text` is the untouched source (SRT or
  // VTT) so the element can be rebuilt from the wanted track's stored text.
  function subTrackEl(text, label, lang, meta) {
    const vtt = srtToVtt(text);
    const t = document.createElement('track');
    t.kind = 'subtitles';
    t.label = label || 'subtitles';
    t.srclang = lang || 'en';
    t.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
    t._deckSub = true;
    t._deckKey = (meta && meta.key) || ('lbl:' + t.label);
    t._deckKind = (meta && meta.kind) || 'file';
    t._deckText = String(text || '');
    t._deckFile = (meta && meta.file) || '';
    t._deckLabel = label || '';
    t._deckLang = lang || '';
    t._deckDefault = !!(meta && meta.default);
    return t;
  }
  // Turn `t` on and everything else off, then pin that choice against
  // Chromium's automatic selection (which can flip a fresh track on by itself).
  function subShowTrack(v, t) {
    try { for (let k = 0; v.textTracks && k < v.textTracks.length; k++) v.textTracks[k].mode = 'hidden'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:show-hide', e); }
    if (t.parentElement !== v) v.appendChild(t);
    try { t.track.mode = 'showing'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:show-mode', e); }
    subRememberModes(v);
    const fix = () => { try { const want = v._subWant; if (!want) return; Array.from(v.textTracks).forEach((x) => { const m = want.get(x); if (m && x.mode !== m) x.mode = m; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:127', e); } };
    try { setTimeout(fix, 0); setTimeout(fix, 300); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:129', e); }
    try { if (typeof plSubTrackAdded === 'function') plSubTrackAdded(v, t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:130', e); }
  }
  // Put the wanted subtitle back after a fullscreen transition, a media
  // reload or a rebuilt player. Re-creates the <track> from its stored text
  // when the element itself is gone. Never overrides the viewer's Off.
  function subReassert(i, why) {
    const v = subSlotVideo(i);
    if (!v || !v.textTracks) return false;
    try {
      if (v._deckSubOff) {
        for (let k = 0; k < v.textTracks.length; k++) if (v.textTracks[k].mode === 'showing') { v.textTracks[k].mode = 'hidden'; subRememberModes(v); }
        return false;
      }
      const want = v._deckSubWant;
      if (!want || !want.text) return false;
      // Something is already showing (a track the viewer just picked, a
      // shifted copy, another subtitle source): never replace a live choice.
      // The guard only puts back a selection that was dropped.
      try { for (let k = 0; k < v.textTracks.length; k++) if (v.textTracks[k].mode === 'showing') return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:reassert-showing', e); }
      let el = subDeckTracks(v).find(x => x._deckKey === want.key) || null;
      const fresh = !el;
      if (!el) {
        el = subTrackEl(want.text, want.label, want.lang, { key: want.key, kind: want.kind, file: want.file, default: want.isDefault });
        el._deckSubRebuilt = why || 'reassert';
      }
      subShowTrack(v, el);
      return fresh ? 'rebuilt' : 'shown';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:reassert', e); return false; }
  }
  function subReassertAll(why) {
    for (let k = 0; k < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 4); k++) { try { subReassert(k, why); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:reassert-all', e); } }
  }
  // A media reload can drop the modes without any fullscreen involved; hook
  // the element once so both paths are covered.
  function subHookReassert(v) {
    if (v._deckSubHooked) return;
    v._deckSubHooked = true;
    try {
      v.addEventListener('loadeddata', () => { setTimeout(() => subReassertAll('loadeddata'), 0); });
      v.addEventListener('loadedmetadata', () => { setTimeout(() => subReassertAll('loadedmetadata'), 120); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:hook', e); }
  }
  function subSetTrack(i, idx) {
    const v = subSlotVideo(i);
    if (!v || !v.textTracks) return false;
    try {
      for (let k = 0; k < v.textTracks.length; k++) v.textTracks[k].mode = (k === idx) ? 'showing' : 'hidden';
      subRememberModes(v);
      if (idx >= 0) {
        const el = subDeckTracks(v).find(x => x.track === v.textTracks[idx]);
        // A track Deck did not create (a subtitle source from another module):
        // leave it alone rather than recording it as Off.
        if (el) subWantSet(v, el); else { try { v._deckSubWant = null; v._deckSubOff = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:set-foreign', e); } }
      } else subWantClear(v);
      return true;
    } catch (e) { return false; }
  }
  // Fullscreen is the transition the viewer reported losing subtitles on:
  // re-apply the wanted track just after entering and leaving, twice, because
  // Chromium can settle the new track selection a moment later.
  try {
    document.addEventListener('fullscreenchange', () => {
      try { setTimeout(() => subReassertAll('fullscreen'), 80); setTimeout(() => subReassertAll('fullscreen'), 600); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:fs-hook', e); }
    });
    document.addEventListener('loadeddata', (e) => {
      const t = e && e.target;
      if (t && t.tagName === 'VIDEO') setTimeout(() => subReassertAll('media'), 0);
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:fs-listen', e); }
  function subEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  let subAutoNote = '';
  // Chromium <track> renders WebVTT only: convert SRT (commas, numeric ids,
  // SSA/ASS override tags) to VTT. Already-VTT input is just normalized.
  function vttNormalize(text) {
    let t = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!/^\s*WEBVTT/.test(t)) t = 'WEBVTT\n\n' + t;
    return t.replace(/^.*-->.*$/gm, (l) => l.replace(/(\d),(\d{1,3})\b/g, '$1.$2'));
  }
  // "1:02:03,4" / "02:03.45" (no hours, short fractions) → "01:02:03.400".
  function subTs(s) {
    const p = String(s).replace(',', '.').split(':');
    if (p.length === 2) p.unshift('0');
    const sec = p[2].split('.');
    return p[0].padStart(2, '0') + ':' + p[1].padStart(2, '0') + ':' + sec[0].padStart(2, '0') + '.' + ((sec[1] || '') + '000').slice(0, 3);
  }
  // Line by line, so a "blank" line holding spaces, a missing blank line
  // between cues or an extra blank line can't swallow every cue after it.
  function srtToVtt(text) {
    const t = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (/^\s*WEBVTT/i.test(t)) return vttNormalize(t);
    const tsRe = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{1,3})/;
    const cues = [];
    let cur = null;
    t.split('\n').forEach((line) => {
      const m = line.match(tsRe);
      if (m) {
        // A cue number with no blank line before it landed in the last cue's text.
        if (cur && !cur.closed && cur.body.length && /^\s*\d+\s*$/.test(cur.body[cur.body.length - 1])) cur.body.pop();
        cur = { a: subTs(m[1]), b: subTs(m[2]), body: [], closed: false };
        cues.push(cur);
        return;
      }
      if (!cur) return;
      if (!line.trim()) { if (cur.body.length) cur.closed = true; return; }
      if (!cur.closed) cur.body.push(line.replace(/\{[^}]*\}/g, ''));
    });
    const out = ['WEBVTT', ''];
    cues.forEach((c) => {
      const body = c.body.join('\n').replace(/-->/g, '\u2192').trim();
      if (body) out.push(c.a + ' --> ' + c.b, body, '');
    });
    return out.join('\n');
  }
  // Attach subtitle TEXT via a blob: VTT track (same-origin, no CORS/file://
  // issues). Old blob tracks we added are revoked first.
  // meta: { key, kind: 'embedded' | 'file' | 'download', show: false (attach
  // without switching to it), quiet }.
  function subAttachText(i, text, label, lang, isVtt, meta) {
    meta = meta || {};
    const v = subSlotVideo(i);
    if (!v) { errorLine.textContent = 'Slot ' + (i + 1) + ' has no native player for subtitles.'; return false; }
    try {
      const vtt = isVtt ? vttNormalize(text) : srtToVtt(text);
      if (!/-->/.test(vtt)) { errorLine.textContent = 'Subtitle file has no usable cues.'; return false; }
      // Earlier tracks stay pickable (Off / embedded / downloaded…); the same
      // label replaces its old copy, and only the 6 newest are kept.
      try {
        const mine = Array.from(v.querySelectorAll('track')).filter(x => x._deckSub);
        const drop = mine.filter(x => (meta.key ? x._deckKey === meta.key : x.label === (label || 'subtitles')));
        const rest = mine.filter(x => drop.indexOf(x) < 0 && x._deckKind !== 'embedded');
        if (rest.length >= 8) drop.push(...rest.slice(0, rest.length - 7));
        drop.forEach((x) => { try { URL.revokeObjectURL(x.src); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:103', e); } x.remove(); });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:104', e); }
      const t = subTrackEl(text, label, lang, { key: meta.key, kind: meta.kind, file: meta.file, default: meta.default });
      if (meta.show !== false) {
        subShowTrack(v, t);
        subWantSet(v, t);
      } else {
        v.appendChild(t);
        try { t.track.mode = 'hidden'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:120', e); }
        subRememberModes(v);
        try { if (typeof plSubTrackAdded === 'function') plSubTrackAdded(v, t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:130', e); }
      }
      if (!meta.quiet && meta.show !== false) errorLine.textContent = 'Subtitles on (slot ' + (i + 1) + '): ' + String(t.label).slice(0, 50);
      return true;
    } catch (e) { errorLine.textContent = 'Subtitle failed: ' + String((e && e.message) || e).slice(0, 80); return false; }
  }
  async function subAttachFile(i, file, meta) {
    const v = subSlotVideo(i);
    if (!v) { errorLine.textContent = 'Slot ' + (i + 1) + ' has no native player for subtitles.'; return false; }
    try {
      if (!window.deck || !window.deck.subsRead) { errorLine.textContent = 'Subtitle read is unavailable in this build.'; return false; }
      const r = await window.deck.subsRead(file);
      if (!r || !r.ok) { errorLine.textContent = 'Subtitle failed: ' + ((r && r.error) || 'unreadable').slice(0, 80); return false; }
      const label = String(file).split(/[/\\]/).pop() || 'subtitles';
      return subAttachText(i, r.text, label, (typeof plLangFromName === 'function' && plLangFromName(label)) || 'en', r.ext === '.vtt', Object.assign({ key: 'file:' + file, kind: 'file', file, default: !!(meta && meta.default) }, meta || {}));
    } catch (e) { errorLine.textContent = 'Subtitle failed: ' + String((e && e.message) || e).slice(0, 80); return false; }
  }
  // The subtitle that represents the viewer's chosen/default transcript for
  // AI chapters. Prefer the showing sidecar, then the remembered language,
  // then the first .srt (the default sidecar), then any other sidecar. Reads
  // the sidecar directly when it is not attached so generating chapters does
  // not turn subtitles on.
  function subAISegments(text, track) {
    let segs = [];
    try { if (text && typeof trParseText === 'function') segs = trParseText(text); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:ai-parse', e); }
    if (!segs.length) {
      try {
        const cues = track && track.cues;
        if (cues) for (let k = 0; k < cues.length; k++) { const c = cues[k], s = String(c.text || '').replace(/\s+/g, ' ').trim(); if (s) segs.push({ t: Math.max(0, c.startTime || 0), d: Math.max(0, (c.endTime || 0) - (c.startTime || 0)), text: s }); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:ai-cues', e); }
    }
    segs = segs.filter(s => s && Number.isFinite(s.t) && s.t >= 0 && String(s.text || '').trim()).sort((a, b) => a.t - b.t);
    const duration = segs.reduce((m, s) => Math.max(m, s.t + (s.d || 0)), 0);
    return { segments: segs, duration };
  }
  function subAIPick(list, pref, lang) {
    if (!list.length) return null;
    if (pref && pref !== 'off') {
      if (pref.title) {
        const hit = list.find(x => String(x._deckLabel || x._deckFile || '').toLowerCase().includes(String(pref.title).toLowerCase()));
        if (hit) return hit;
      }
      if (pref.lang) {
        const shown = list.find(x => x.track && x.track.mode === 'showing' && plLangMatch(x._deckLang || x.srclang, pref.lang));
        if (shown) return shown;
        const inPref = list.find(x => plLangMatch(x._deckLang || x.srclang, pref.lang));
        if (inPref) return inPref;
      }
    }
    const showing = list.find(x => x.track && x.track.mode === 'showing');
    if (showing) return showing;
    const inLang = list.find(x => plLangMatch(x._deckLang || x.srclang, lang));
    const srt = list.find(x => /\.srt$/i.test(String(x._deckFile || x._deckLabel || '')));
    return inLang || srt || list.find(x => x._deckDefault) || list[0];
  }
  function subAIFileLang(file) {
    try { return plLangFromName(String(file || '').split(/[/\\]/).pop()) || ''; } catch (e) { return ''; }
  }
  async function subAITranscript(i) {
    try {
      const v = subSlotVideo(i);
      if (!v) return null;
      const pref = (plCfg().subPref || {})[plDir(v._plFile)];
      const lang = (pref && pref !== 'off' && pref.lang) || subCfg().lang || 'en';
      const els = Array.from(v.querySelectorAll('track')).filter(x => x._deckSub && (x._deckText || x.track));
      const sidecars = els.filter(x => x._deckKind === 'file');
      let chosen = subAIPick(sidecars, pref, lang);
      if (chosen) {
        const parsed = subAISegments(chosen._deckText, chosen.track);
        if (parsed.segments.length) return { ...parsed, source: 'SRT/VTT sidecar', label: chosen._deckLabel || 'subtitles', file: chosen._deckFile || '', lang: chosen._deckLang || '' };
      }
      // Not attached yet: read the sidecar without showing it.
      const tgt = subLookupTarget(i);
      if (tgt && !tgt.blob && window.deck && window.deck.subsSiblings && window.deck.subsRead) {
        const found = await window.deck.subsSiblings(tgt.url, tgt.alt);
        let files = (found && found.files && found.files.length)
          ? found.files.slice()
          : ((found && found.all) || []).map(x => (typeof x === 'string' ? x : (x && x.path) || ''));
        files = files.filter(Boolean).sort((a, b) => (/\.srt$/i.test(a) ? 0 : 1) - (/\.srt$/i.test(b) ? 0 : 1));
        let file = '';
        if (pref && pref !== 'off' && pref.title) file = files.find(f => String(f).toLowerCase().includes(String(pref.title).toLowerCase())) || '';
        if (!file && (pref && pref !== 'off' && pref.lang || subCfg().lang)) file = files.find(f => plLangMatch(subAIFileLang(f), (pref && pref.lang) || subCfg().lang)) || '';
        if (!file) file = files.find(f => /\.srt$/i.test(f)) || files[0] || '';
        if (file) {
          const read = await window.deck.subsRead(file);
          if (read && read.ok) {
            const parsed = subAISegments(read.text, null);
            if (parsed.segments.length) return { ...parsed, source: /\.vtt$/i.test(file) ? 'VTT sidecar' : 'SRT sidecar', label: String(file).split(/[/\\]/).pop() || 'subtitles', file, lang: subAIFileLang(file) };
          }
        }
      }
      // Last resort: the showing text track (embedded, generated or downloaded).
      const any = els.find(x => x.track && x.track.mode === 'showing') || els[0];
      if (any) {
        const parsed = subAISegments(any._deckText, any.track);
        if (parsed.segments.length) return { ...parsed, source: any._deckKind === 'embedded' ? 'Embedded subtitles' : 'Subtitle track', label: any._deckLabel || 'subtitles', file: any._deckFile || '', lang: any._deckLang || '' };
      }
      return null;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:ai-transcript', e); return null; }
  }
  // Lookup key: the real file path when we have one (local-direct slots keep
  // it in parsed.file). Blob-URL slots (File picker) have no path on purpose,
  // so sidecar/embedded lookup is impossible for them by browser design.
  function subLookupTarget(i) {
    const s = slots[i];
    if (!s || !s.url) return null;
    if (s.parsed && s.parsed.blobUrl && !s.parsed.file) return { url: s.url, alt: null, blob: true };
    return { url: s.url, alt: (s.parsed && s.parsed.file) || null, blob: false };
  }
  async function subAuto(i) {
    const s = slots[i];
    subAutoNote = '';
    if (!s || !s.url || !subCfg().auto) return false;
    const kind = (s.parsed && s.parsed.kind) || s.kind || '';
    const isLocal = /^file:/i.test(s.url) || /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(s.url) || String(kind).indexOf('local') === 0 || String(kind) === 'direct';
    if (!isLocal) return false;
    if (subTracks(i).some(t => t.kind !== 'embedded' && (t.kind !== 'generated' || t.showing))) return true;
    const tgt = subLookupTarget(i);
    if (!tgt) return false;
    if (tgt.blob) { subAutoNote = 'blob'; return false; }
    try {
      if (!window.deck || !window.deck.subsSiblings) return false;
      const r = await window.deck.subsSiblings(tgt.url, tgt.alt);
      if (!r) return false;
      if (!r.ok) { subAutoNote = r.error || 'lookup failed'; return false; }
      if (!r.files || !r.files.length) { subAutoNote = (r.total > 0) ? ('unmatched:' + r.total) : 'none'; return false; }
      let n = 0;
      const list = r.files.slice(0, 4);
      for (let k = 0; k < list.length; k++) { try { if (await subAttachFile(i, list[k], { show: n === 0, default: n === 0 })) n++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:174', e); } }
      if (n) { subAutoNote = 'attached:' + n; return true; }
      subAutoNote = 'attach failed';
      return false;
    } catch (e) { subAutoNote = 'lookup failed'; }
    return false;
  }
  // Extract an embedded subtitle track (MKV etc.) with ffmpeg in main.
  async function subEmbedTrack(i, streamIndex) {
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Nothing playing in slot ' + (i + 1) + '.'; return false; }
    const tgt = subLookupTarget(i);
    if (!tgt || tgt.blob) { errorLine.textContent = 'Embedded lookup needs the real file — reopen this video via folder / double-click, then Extract embedded.'; return false; }
    if (!window.deck || !window.deck.subsEmbedded) { errorLine.textContent = 'Embedded extraction is unavailable in this build.'; return false; }
    errorLine.textContent = 'Probing embedded subtitles…';
    try {
      const r = await window.deck.subsEmbedded(tgt.url, tgt.alt, streamIndex == null ? null : streamIndex);
      if (r && r.ok) {
        const label = ('Embedded' + (r.lang ? ' [' + r.lang + ']' : '') + (r.title ? ' ' + r.title : '')).slice(0, 60);
        const ok = subAttachText(i, r.text, label, r.lang || 'en', false, { key: 'emb:' + r.mapIndex, kind: 'embedded' });
        if (ok && r.count > 1 && streamIndex == null) errorLine.textContent += ' (' + r.count + ' embedded tracks — pick another in Subtitles & audio.)';
        return ok;
      }
      const e = (r && r.error) || 'failed';
      if (e === 'no-ffmpeg') errorLine.textContent = 'ffmpeg not found on PATH — install it (ffmpeg.org), restart Deck, then Extract embedded. Search and sidecar .srt work without it.';
      else if (e === 'none') errorLine.textContent = 'No embedded subtitle tracks in this file. Use Search OpenSubtitles or place an .srt next to the video.';
      else if (e === 'image-subs') errorLine.textContent = 'Embedded subs here are images (PGS/DVD' + ((r && r.codecs) ? ': ' + String(r.codecs).slice(0, 40) : '') + ') — not convertible to text. Use Search OpenSubtitles or a sidecar .srt.';
      else if (e === 'no-path') errorLine.textContent = 'Embedded lookup needs the real file — reopen this video via folder / double-click, then Extract embedded.';
      else errorLine.textContent = 'Embedded subtitles failed: ' + String(e).slice(0, 100);
      return false;
    } catch (e) { errorLine.textContent = 'Embedded subtitles failed: ' + String((e && e.message) || e).slice(0, 80); return false; }
  }
  // "Special.Ops.Lioness.S01E07.1080p.x265-ELiTE[EZTVx.to].mkv" →
  // { q: 'Special Ops Lioness', season: 1, episode: 7 }.
  function subQueryFrom(label) {
    let t = String(label || '').split(/[/\\]/).pop().replace(/\.[a-z0-9]{2,4}$/i, '');
    t = t.replace(/\[[^\]]*\]|\([^)]*(?:rip|web|x26[45]|hevc|\d{3,4}p)[^)]*\)/gi, ' ').replace(/[._]+/g, ' ');
    const ep = t.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i) || t.match(/\b(\d{1,2})x(\d{2,3})\b/);
    let q = ep ? t.slice(0, ep.index) : t;
    q = q.replace(/\b(19|20)\d{2}\b.*$/, (m) => (ep ? m.slice(0, 4) : '')).replace(/\b(2160p|1080p|720p|480p|4k|x26[45]|h ?26[45]|hevc|web(-?dl|rip)?|blu-?ray|brrip|hdrip|dvdrip|amzn|nf|ddp?\d?(\s\d)?|aac|10bit|hdr)\b.*$/i, '');
    q = q.replace(/\s+-\s*$/, '').replace(/\s{2,}/g, ' ').trim();
    return { q: q || t.trim(), season: ep ? +ep[1] : null, episode: ep ? +ep[2] : null };
  }
  // OpenSubtitles search URL (key in Settings; downloads use it too, plus an
  // optional login for a bigger daily quota).
  function subSearchUrl(q, lang, season, episode, page) {
    let u = 'https://api.opensubtitles.com/api/v1/subtitles?query=' + encodeURIComponent(String(q || '').slice(0, 80).toLowerCase()) +
      '&languages=' + encodeURIComponent(String(lang || 'en').toLowerCase());
    if (season != null && episode != null) u += '&season_number=' + (season | 0) + '&episode_number=' + (episode | 0);
    if (page > 1) u += '&page=' + (page | 0);
    return u;
  }
  // Results to show (Settings ▸ Playback ▸ Subtitles), 1–100, default 10.
  function subLimit() { const n = parseInt(subCfg().limit, 10); return n >= 1 ? Math.min(100, n) : 10; }
  // How closely a release name matches the video's file name: shared
  // release words (resolution, codec, group, source) beyond the title.
  function subMatchScore(release, file) {
    const tok = (x) => String(x || '').toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').split(/[^a-z0-9]+/).filter(t => t && t.length > 1);
    const f = new Set(tok(file));
    if (!f.size) return 0;
    let n = 0;
    tok(release).forEach((t) => { if (f.has(t)) n++; });
    return n;
  }
  // Every page up to the limit (60 per page), most relevant first.
  async function subSearch(q, lang, season, episode, file) {
    const limit = subLimit();
    const all = [];
    let total = 0;
    for (let page = 1; page <= 2; page++) {
      const r = await subSearchPage(q, lang, season, episode, page);
      if (!r.ok) { if (page === 1) return r; break; }
      total = r.total || total;
      r.items.forEach((x) => all.push(x));
      if (all.length >= limit || !(r.pages > page)) break;
    }
    all.forEach((it, k) => { it.rank = k; it.match = file ? subMatchScore(it.name, file) : 0; });
    // Exact file match, then human-made, then closest release name, then OpenSubtitles' own order.
    all.sort((a, b) => (b.exact - a.exact) || (a.machine - b.machine) || (b.match - a.match) || (a.rank - b.rank));
    return { ok: true, items: all.slice(0, limit), total: Math.max(total, all.length), limit };
  }
  async function subSearchPage(q, lang, season, episode, page) {
    const c = subCfg();
    if (!c.key) return { ok: false, error: 'need-key' };
    try {
      // The v1 API requires the key as an Api-Key header (never a query param).
      // Cold-start connections can drop the first attempt: retry once on a
      // network-level failure (no HTTP status at all).
      const headers = { 'Api-Key': String(c.key).trim(), 'Content-Type': 'application/json', 'User-Agent': 'Deck v1.2' };
      let r = null, attempt = 0;
      while (attempt < 2) {
        attempt++;
        try {
          const url=subSearchUrl(q, lang || c.lang, season, episode, page);
          r = window.deck.subsOsSearch?await window.deck.subsOsSearch({url,headers}):await window.deck.fetchJson(url,headers);
        } catch (e) {
          r = { ok: false, error: String((e && e.message) || e).slice(0, 100) };
        }
        if (r && (r.ok || r.status)) break;
        if (attempt < 2) await new Promise(res => setTimeout(res, 1500));
      }
      const d = r && r.data;
      if (r && (r.status === 401 || r.status === 403)) return { ok: false, error: 'bad-key' };
      if (!r || r.ok !== true) {
        if (r && !r.status && r.error) {
          const net = /fetch failed|network|timeout|abort|econn|enotfound|socket/i.test(r.error)
            ? 'network error — check connection and retry' : r.error;
          return { ok: false, error: String(net).slice(0, 100) };
        }
        const msg = (d && (d.message || d.error)) ? (': ' + String(d.message || d.error).slice(0, 60)) : '';
        return { ok: false, error: 'http ' + ((r && r.status) || '?') + msg };
      }
      const items = ((d && d.data) || []).map(x => {
        const at = x.attributes || {};
        const f0 = (at.files || [])[0] || {};
        return {
          name: at.release || f0.file_name || 'subtitle',
          lang: at.language || 'en',
          downloads: at.download_count || 0,
          id: x.id,
          fileId: f0.file_id || null,
          hi: !!at.hearing_impaired,
          machine: !!(at.machine_translated || at.ai_translated),
          exact: !!at.moviehash_match,
          trusted: !!at.from_trusted,
          fps: at.fps || null
        };
      }).filter(it => it.fileId);
      return { ok: true, items, total: (d && d.total_count) || items.length, pages: (d && d.total_pages) || 1 };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  }
  const SUB_OS_DL_KEY = 'deck_os_downloaded_v1';
  function subOsDownloadedMap() {
    try { const v = JSON.parse(localStorage.getItem(SUB_OS_DL_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; }
  }
  function subOsRecordDownload(fileId, info) {
    if (!fileId) return;
    try {
      const m = subOsDownloadedMap();
      m[String(fileId)] = { saved: (info && info.saved) || '', name: String((info && info.name) || '').slice(0, 120), lang: String((info && info.lang) || ''), at: Date.now() };
      const keys = Object.keys(m);
      if (keys.length > 500) {
        keys.sort((a, b) => (m[a]?.at || 0) - (m[b]?.at || 0)).slice(0, keys.length - 500).forEach(k => { delete m[k]; });
      }
      localStorage.setItem(SUB_OS_DL_KEY, JSON.stringify(m));
    } catch (_) {}
  }
  async function subDownload(i, it, save) {
    const c = subCfg();
    if (!c.key) return { ok: false, error: 'OpenSubtitles needs an API key — Settings ▸ Playback ▸ Subtitles.' };
    if (!window.deck || !window.deck.subsOsDownload) return { ok: false, error: 'Download is unavailable in this build.' };
    const owner=slots[i],ownerUrl=owner?.url;
    const tgt = subLookupTarget(i);
    const savePath = (save && tgt && !tgt.blob) ? (tgt.alt || tgt.url) : null;
    if (c.user && !c.pass) return { ok: false, error: 'OpenSubtitles username is set without a password — add your OpenSubtitles password in Settings ▸ Playback ▸ Subtitles.' };
    const r = await window.deck.subsOsDownload({ fileId: it.fileId, key: String(c.key).trim(), user: c.user || '', pass: c.pass || '', saveNextTo: savePath, lang: it.lang });
    if (!r || !r.ok) {
      const e = (r && r.error) || 'failed';
      const loggedIn = !!(c.user && c.pass);
      const msg = e === 'need-login' ? 'OpenSubtitles wants a login for downloads — add your username and password in Settings ▸ Playback ▸ Subtitles (free account).'
        : e === 'bad-login' ? 'OpenSubtitles rejected the username / password — check Settings ▸ Playback ▸ Subtitles.'
        : e === 'quota' ? ('Daily OpenSubtitles download limit reached' + (loggedIn ? ' for ' + c.user : '') + (r && r.reset ? ' (resets ' + r.reset + ')' : '') + (loggedIn ? '.' : '. Add your free OpenSubtitles username & password in Settings ▸ Playback ▸ Subtitles for 20/day.'))
        : 'Download failed: ' + String(e).slice(0, 90);
      return { ok: false, error: msg };
    }
    if(slots[i]!==owner||slots[i]?.url!==ownerUrl)return {ok:false,error:'The video changed during the download. Reopen the original video to use its subtitles.',saved:r.saved};
    const ok = subAttachText(i, r.text, String(it.name).slice(0, 60), it.lang || 'en', /^\s*WEBVTT/.test(r.text), { key: 'os:' + it.fileId, kind: 'download', file: r.saved || '' });
    if (ok) subOsRecordDownload(it.fileId, { saved: r.saved || '', name: it.name, lang: it.lang });
    return { ok, saved: r.saved, saveError: r.saveError, remaining: r.remaining };
  }
  function subAudioTracks(i) {
    const v = subSlotVideo(i);
    const out = [];
    try {
      const at = v && v.audioTracks;
      for (let k = 0; at && k < at.length; k++) out.push({ i: k, label: at[k].label || ('Audio ' + (k + 1)), lang: at[k].language || '', on: !!at[k].enabled });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:328', e); }
    return out;
  }
  function subAudioSet(i, idx) {
    const v = subSlotVideo(i);
    if (!v || !v.audioTracks) return false;
    try {
      for (let k = 0; k < v.audioTracks.length; k++) v.audioTracks[k].enabled = (k === idx);
      errorLine.textContent = 'Slot ' + (i + 1) + ': audio track ' + (idx + 1) + '.';
      return true;
    } catch (e) { return false; }
  }
  const SUB_LANGS = [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt-br', 'Portuguese (BR)'], ['pt-pt', 'Portuguese'],
    ['nl', 'Dutch'], ['pl', 'Polish'], ['ru', 'Russian'], ['tr', 'Turkish'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['id', 'Indonesian'], ['ja', 'Japanese'], ['ko', 'Korean'],
    ['zh-cn', 'Chinese (simplified)'], ['zh-tw', 'Chinese (traditional)'], ['sv', 'Swedish'], ['da', 'Danish'], ['fi', 'Finnish'], ['no', 'Norwegian'], ['el', 'Greek'], ['he', 'Hebrew'],
    ['ro', 'Romanian'], ['hu', 'Hungarian'], ['cs', 'Czech'], ['uk', 'Ukrainian'], ['vi', 'Vietnamese'], ['th', 'Thai'], ['ms', 'Malay'], ['bn', 'Bengali'], ['ta', 'Tamil']];
  // Past this many choices the list groups itself and offers a filter.
  const SUB_GROUP_MIN = 8;
  function subIsKnownLang(code) {
    const c = String(code || '').trim().toLowerCase();
    return !!c && c !== 'und' && c !== 'zxx' && c !== 'mis' && c !== 'mul';
  }
  // Languages to surface first: the download language, the system's
  // languages and whatever is showing now (never undetermined 'und').
  function subPrefLangs(ts) {
    const out = [];
    try { const c = subCfg(); if (subIsKnownLang(c.lang)) out.push(c.lang); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:prefs', e); }
    (navigator.languages || [navigator.language]).forEach(l => { if (subIsKnownLang(l)) out.push(l); });
    ts.forEach(t => { if (t.showing && subIsKnownLang(t.lang)) out.push(t.lang); });
    return [...new Set(out.map(x => String(x).toLowerCase()))];
  }
  function subGroupOpen() { try { return JSON.parse(localStorage.getItem('deck_sub_groups') || '{}') || {}; } catch (e) { return {}; } }
  function subGroupSave(group, open) { const all = subGroupOpen(); all[group] = !!open; localStorage.setItem('deck_sub_groups', JSON.stringify(all)); }
  // Filtering opens every section with a match and hides the rest; clearing
  // it restores the sections the user had open.
  function subFilterApply(list, query) {
    if (!list || !list.classList.contains('sub-grouped')) return;
    const q = String(query || '').trim().toLowerCase();
    list.classList.toggle('sub-filtering', !!q);
    let hits = 0;
    list.querySelectorAll('.sub-track[data-r]').forEach((b) => {
      const yes = !q || (b.textContent + ' ' + (b.title || '')).toLowerCase().includes(q);
      b.hidden = !yes; if (yes && b.dataset.r !== 'off') hits++;
    });
    const open = subGroupOpen();
    list.querySelectorAll('.sub-group').forEach((g) => {
      const any = !!g.querySelector('.sub-track[data-r]:not([hidden])');
      g.hidden = !!q && !any;
      if (g.tagName === 'DETAILS') g.open = q ? any : (g.dataset.g === 'extras' ? open.extras !== false : !!open[g.dataset.g]);
    });
    const none = list.querySelector('.sub-nomatch'); if (none) none.hidden = !q || !!hits;
  }
  function subOpen() {
    const i = activeSlot, s = slots[i];
    const c0 = subCfg();
    const tgt = subLookupTarget(i);
    const hasPath = !!(tgt && !tgt.blob && (tgt.alt || /^file:/i.test(tgt.url)));
    const name = (s && (s.label || (s.parsed && s.parsed.label))) || '';
    const guess = subQueryFrom((tgt && tgt.alt) || name);
    const ic = (n) => { try { return deckIcon(n); } catch (e) { return ''; } };
    const bd = msModal('subModal',
      '<div class="sub-head"><div><h2>Subtitles &amp; audio</h2><div class="sub-file"></div></div><button type="button" class="sub-x" id="subX" title="Close">×</button></div>' +
      '<section class="sub-sec"><div class="sub-sec-t">Subtitles</div><input type="search" id="subFilter" class="sub-filter" placeholder="Filter subtitle tracks…" aria-label="Filter subtitle tracks" autocomplete="off" spellcheck="false" hidden><div class="sub-tracks sub-unified" id="subList"></div>' +
        '<div class="sub-tools"><button type="button" id="subPick">' + ic('upload') + '<span>Add from file…</span></button><button type="button" id="subGenerate"'+(hasPath?'':' hidden')+'>Generate / rebuild subtitles…</button>' +
        '<span class="sub-tools-sp"></span>' +
        '<span class="sub-ctl" title="Subtitle size">Size <select id="subSize"><option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option><option value="xl">Huge</option></select></span>' +
        '<label class="sub-ctl"><input type="checkbox" id="subBg"> Background</label></div>' +
        '<div class="sub-delay-row" id="subDelayRow">' +
          '<span class="sub-delay-label">Subtitle delay</span>' +
          '<div class="sub-delay-ctrls">' +
            '<button type="button" data-sd="-0.5" data-no-action-icon="" title="Show subtitles 0.5 s earlier">−0.5s</button>' +
            '<button type="button" data-sd="-0.1" data-no-action-icon="" title="Show subtitles 0.1 s earlier">−0.1s</button>' +
            '<input type="text" id="subDelayV" class="sub-delay-input" inputmode="decimal" aria-label="Custom subtitle delay in seconds or milliseconds" title="Type a custom delay in seconds (e.g. 2.5, -1.25) or ms (e.g. 350ms) and press Enter" autocomplete="off" spellcheck="false" value="0.0 s">' +
            '<button type="button" data-sd="0.1" data-no-action-icon="" title="Show subtitles 0.1 s later">+0.1s</button>' +
            '<button type="button" data-sd="0.5" data-no-action-icon="" title="Show subtitles 0.5 s later">+0.5s</button>' +
            '<button type="button" id="subDelayReset" data-no-action-icon="" title="Reset subtitle delay to 0.0 s">Reset</button>' +
          '</div>' +
          '<span class="sub-delay-keys" id="subDelayKeys"></span>' +
        '</div>' +
      '</section>' +
      '<section class="sub-sec"><div class="sub-sec-t">Download from OpenSubtitles</div>' +
        '<div class="sub-sec-hint">No subtitles in the file? Search online, then press Use on a result: it loads straight away.</div>' +
        // No key yet: ask for it right here (Settings ▸ Playback ▸ Subtitles keeps it too).
        '<form class="sub-keyrow" id="subKeyRow"' + (c0.key ? ' hidden' : '') + '><div class="sub-keytext"><b>Step 1: add your free OpenSubtitles API key</b>' +
          '<span>Sign in at opensubtitles.com, open <a href="#" id="subKeyGet">API consumers</a>, create one and paste its key. Deck only keeps it on this PC.</span></div>' +
          '<input type="password" id="subKeyIn" aria-label="OpenSubtitles API key" placeholder="Paste API key" autocomplete="off" spellcheck="false"><button type="submit" class="primary" id="subKeySave">Save key</button></form>' +
        '<form class="sub-search" id="subSearchForm"><input type="search" id="subQ" aria-label="Search subtitles by title" placeholder="Title, e.g. Special Ops Lioness" autocomplete="off">' +
          '<input type="number" id="subSe" min="0" max="99" placeholder="S" title="Season (optional)"><input type="number" id="subEp" min="0" max="999" placeholder="E" title="Episode (optional)">' +
          '<select id="subLang" title="Language">' + SUB_LANGS.map(l => '<option value="' + l[0] + '">' + l[1] + '</option>').join('') + '</select>' +
          '<button type="submit" class="primary" id="subSearch">Search</button></form>' +
        (hasPath ? '<label class="sub-save"><input type="checkbox" id="subSave"' + (c0.saveSidecar !== false ? ' checked' : '') + '> Save a copy next to the video (loads automatically next time)</label>' : '') +
        '<div class="sub-results" id="subResults"><div class="sub-empty" id="subIdle"></div></div>' +
      '</section>' +
      '<section class="sub-sec"><div class="sub-sec-t">Audio track</div><div class="sub-tracks" id="subAud"></div></section>' +
      '<div class="sub-status" id="subStatus" role="status"></div>' +
      '<div class="actions"><button type="button" class="primary" id="subClose">Done</button></div>', 'ms-modal sub-modal');
    bd.querySelector('.sub-file').textContent = name ? ('Slot ' + (i + 1) + ' · ' + name) : ('Slot ' + (i + 1));
    bd.querySelector('#subQ').value = guess.q;
    if (guess.season != null) bd.querySelector('#subSe').value = guess.season;
    if (guess.episode != null) bd.querySelector('#subEp').value = guess.episode;
    try { bd.querySelector('#subLang').value = c0.lang || 'en'; if (!bd.querySelector('#subLang').value) bd.querySelector('#subLang').value = 'en'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:381', e); }
    const status = (msg, kind) => {
      const el = bd.querySelector('#subStatus');
      if (!el) return;
      el.textContent = msg || '';
      el.className = 'sub-status' + (kind ? ' ' + kind : '');
    };
    // Actions report through the app's status line; mirror it here so the
    // answer shows next to the button that was pressed.
    const echo = (ok) => status(errorLine.textContent, ok ? 'ok' : 'err');
    // One list: what's attached (embedded tracks load on their own), plus
    // what could be: embedded tracks still loading, subtitle files in the
    // video's folder, picture-based tracks (listed, not usable).
    const v0 = subSlotVideo(i);
    let sidecars = [];
    let paintResults = () => {};
    const paint = () => {
      const ts = subTracks(i);
      const list = bd.querySelector('#subList');
      const anyOn = ts.some(t => t.showing);
      const rows = [];
      const kindTag = (k) => k === 'embedded' ? 'In the file' : k === 'download' ? 'Downloaded' : k === 'file' ? 'File' : k === 'generated' ? 'Generated' : '';
      const embIndexOf = (key) => {
        const m = /^emb:(\d+)$/.exec(String(key || ''));
        return m ? Number(m[1]) : 999999;
      };
      ts.forEach((t) => {
        const ln = subIsKnownLang(t.lang) ? (typeof plLangName === 'function' ? plLangName(t.lang) : t.lang) : '';
        const details = [ln && String(t.label).toLowerCase().indexOf(ln.toLowerCase()) < 0 ? ln : ''];
        if (t.loadState === 3) details.push('Could not load — re-add or rebuild');
        else if (t.firstCue != null && t.firstCue > (v0?.currentTime || 0) + 1) details.push('Starts at ' + fmtTime(t.firstCue));
        else if (t.loadState === 2 && !t.cues) details.push('No subtitle text');
        rows.push({
          id: 'a' + t.i, label: t.label, sub: details.filter(Boolean).join(' · '),
          tag: kindTag(t.kind), on: t.showing, key: t.key,
          src: t.kind === 'embedded' ? 'embedded' : 'other',
          lang: subIsKnownLang(t.lang) ? t.lang : '',
          order: embIndexOf(t.key)
        });
      });
      const have = new Set(ts.map(t => t.key).filter(Boolean));
      const info = v0 && v0._deckInfo;
      if (info && info.subs) info.subs.forEach((x) => {
        if (have.has('emb:' + x.n)) return;
        const subMeta = [x.name, x.sdh ? 'SDH' : ''].filter(Boolean).join(' · ');
        rows.push({
          id: 'e' + x.n, label: (typeof plSubLabel === 'function') ? plSubLabel(x) : ('Track ' + (x.n + 1)),
          sub: subMeta, tag: x.text ? (v0._plSubsLoading ? 'Loading…' : 'In the file') : 'Picture',
          off: !x.text, src: 'embedded',
          lang: subIsKnownLang(x.lang) ? x.lang : '',
          order: Number(x.n),
          title: x.text ? '' : 'Picture-based subtitles (PGS / VobSub) can\'t be shown yet. Pick a text track or search online.'
        });
      });
      sidecars.forEach((f) => {
        if (have.has('file:' + f.path)) return;
        rows.push({ id: 'f' + sidecars.indexOf(f), label: f.name.split(/[\\/]/).pop(), sub: f.match ? 'Matches this video' : 'In the same folder', tag: 'File', src: 'other', lang: (typeof plLangFromName === 'function' ? plLangFromName(f.name) : ''), order: -1 });
      });
      const btn = (r, showTag) => {
        const tagText = showTag && r.tag ? r.tag : (r.off && r.tag ? r.tag : '');
        return '<button type="button" class="sub-track' + (r.on ? ' on' : '') + (r.off ? ' off' : '') + '" data-r="' + r.id + '"' + (r.off ? ' disabled' : '') + (r.title ? ' title="' + subEsc(r.title) + '"' : '') + '>' +
          '<span class="sub-radio"></span>' +
          '<span class="sub-track-body"><b></b>' + (r.sub ? '<em></em>' : '') + '</span>' +
          (tagText ? '<span class="sub-tag">' + subEsc(tagText) + '</span>' : '') +
        '</button>';
      };
      const offBtn = '<button type="button" class="sub-track' + (anyOn ? '' : ' on') + '" data-r="off" title="Turn subtitles off"><span class="sub-radio"></span><span class="sub-track-body"><b>Off</b></span></button>';
      const filterBox = bd.querySelector('#subFilter');
      if (filterBox) filterBox.hidden = rows.length <= SUB_GROUP_MIN;
      if (rows.length <= SUB_GROUP_MIN) {
        list.classList.remove('sub-grouped');
        list.innerHTML = offBtn + rows.map(r => btn(r, true)).join('') +
          (rows.length ? '' : '<div class="sub-empty">Nothing in this file or its folder. Add a file or search online below.</div>');
      } else {
        // Many tracks: Off + active + genuine preferred languages at top,
        // transcripts/sidecar files next, then all remaining embedded tracks in a
        // tidy, natural-sorted, bounded scrollable grid (no repeated "IN THE FILE" spam).
        const prefs = subPrefLangs(ts);
        const inPref = r => subIsKnownLang(r.lang) && prefs.some(p => plLangMatch(p, r.lang));
        const hasNamedLangs = rows.some(r => r.src === 'embedded' && subIsKnownLang(r.lang));
        const byOrder = (a, b) => (Number(a.off) - Number(b.off))
          || (hasNamedLangs
            ? String(a.label).localeCompare(String(b.label), undefined, { numeric: true, sensitivity: 'base' })
            : ((a.order - b.order) || String(a.label).localeCompare(String(b.label), undefined, { numeric: true, sensitivity: 'base' })));
        const prefCandidates = rows.filter(r => r.src === 'embedded' && inPref(r)).sort(byOrder);
        const suggestedSet = new Set();
        rows.forEach(r => { if (r.on) suggestedSet.add(r); });
        prefCandidates.slice(0, 6).forEach(r => suggestedSet.add(r));
        const suggested = Array.from(suggestedSet).sort((a, b) => (Number(b.on) - Number(a.on)) || byOrder(a, b));
        const extras = rows.filter(r => !suggestedSet.has(r) && r.src !== 'embedded');
        const others = rows.filter(r => !suggestedSet.has(r) && r.src === 'embedded').sort(byOrder);
        const open = subGroupOpen();
        const othersDefaultOpen = !hasNamedLangs || open.others === true;
        const othersTitle = hasNamedLangs
          ? (suggested.some(r => r.src === 'embedded' && inPref(r)) ? 'Other embedded languages' : 'Embedded languages')
          : 'Embedded tracks in file';
        list.classList.add('sub-grouped');
        list.innerHTML =
          '<div class="sub-group sub-group-top" data-g="suggested"><div class="sub-tracks">' + offBtn + suggested.map(r => btn(r, false)).join('') + '</div></div>' +
          (extras.length ? '<details class="sub-group" data-g="extras"' + (open.extras !== false ? ' open' : '') + '><summary>Transcripts &amp; files <span class="sub-group-n">' + extras.length + '</span></summary><div class="sub-tracks sub-grid sub-grid-scroll">' + extras.map(r => btn(r, true)).join('') + '</div></details>' : '') +
          (others.length ? '<details class="sub-group" data-g="others"' + (othersDefaultOpen ? ' open' : '') + '><summary>' + othersTitle + ' <span class="sub-group-n">' + others.length + '</span></summary><div class="sub-tracks sub-grid sub-grid-scroll">' + others.map(r => btn(r, false)).join('') + '</div></details>' : '') +
          '<div class="sub-empty sub-nomatch" hidden>No subtitle tracks match.</div>';
        list.querySelectorAll('details.sub-group').forEach(d => d.addEventListener('toggle', () => { if (!list.classList.contains('sub-filtering')) subGroupSave(d.dataset.g, d.open); }));
        subFilterApply(list, filterBox ? filterBox.value : '');
      }
      list.querySelectorAll('.sub-track[data-r]').forEach((b) => {
        const r = rows.find(x => x.id === b.dataset.r);
        if (!r) return;
        b.querySelector('b').textContent = r.label;
        b.querySelector('b').title = r.label;
        const em = b.querySelector('em'); if (em) em.textContent = r.sub;
      });
      const at = subAudioTracks(i);
      const aud = bd.querySelector('#subAud');
      aud.innerHTML = at.length > 1
        ? at.map(t => '<button type="button" class="sub-track' + (t.on ? ' on' : '') + '" data-i="' + Number(t.i) + '"><span class="sub-radio"></span><b></b>' + (t.sub ? '<em></em>' : '') + (t.tag ? '<span class="sub-tag' + (t.warn ? ' warn' : '') + '">' + subEsc(t.tag) + '</span>' : '') + '</button>').join('')
        : '<div class="sub-empty">' + (at.length ? 'One audio track' + (at[0].sub ? ': ' + subEsc(at[0].sub) : '') + '.' : 'Single audio track.') + '</div>';
      aud.querySelectorAll('.sub-track').forEach((b, j) => { b.querySelector('b').textContent = at[j].label; const em = b.querySelector('em'); if (em) em.textContent = at[j].sub; });
      try {
        const curDelay = typeof plSubDelayGet === 'function' ? plSubDelayGet(v0) : 0;
        const dv = bd.querySelector('#subDelayV');
        if (dv && document.activeElement !== dv) {
          const fmt = (curDelay > 0 ? '+' : '') + curDelay.toFixed(3).replace(/\.?0+$/, (m) => (m.startsWith('.') ? '.0' : ''));
          dv.value = (/\./.test(fmt) ? fmt : fmt + '.0') + ' s';
        }
        const dr = bd.querySelector('#subDelayReset');
        if (dr) dr.disabled = Math.abs(curDelay) < 0.001;
        const dk = bd.querySelector('#subDelayKeys');
        if (dk && typeof deckShortcutKey === 'function') {
          const kDown = deckShortcutKey('local-sub-delay-down') || 'G';
          const kUp = deckShortcutKey('local-sub-delay-up') || 'H';
          const kReset = deckShortcutKey('local-sub-delay-reset') || 'Shift+G';
          dk.textContent = kDown + ' / ' + kUp + ' (±50 ms) · ' + kReset + ' reset';
        }
        const st = typeof plCfg === 'function' ? plCfg() : {};
        // The full appearance section replaces the quick Size control.
        const size = bd.querySelector('#subSize'), bg = bd.querySelector('#subBg');
        if (size) size.value = st.subSize || 'm';
        if (bg) bg.checked = st.subBg !== false;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:438', e); }
      try { if (typeof paintResults === 'function') paintResults(); } catch (_) {}
    };
    bd._paint = paint;
    if (v0) v0._subPaint = paint;
    paint();
    for(const delay of [200,800])setTimeout(()=>{if(bd.isConnected)paint();},delay);
    bd.querySelector('#subGenerate').onclick=()=>{bd.remove();window.__deck25.localTranscriptOpen(tgt.alt||tgt.url,i);};
    if (hasPath && window.deck && window.deck.subsSiblings) {
      window.deck.subsSiblings(tgt.url, tgt.alt).then((r) => { if (r && r.ok && r.all) { sidecars = r.all; paint(); } }).catch(() => {});
    }
    const filter = bd.querySelector('#subFilter');
    filter.addEventListener('input', () => subFilterApply(bd.querySelector('#subList'), filter.value));
    filter.addEventListener('keydown', (e) => { if (e.key === 'Escape' && filter.value) { e.stopPropagation(); filter.value = ''; subFilterApply(bd.querySelector('#subList'), ''); } });
    bd.querySelector('#subList').addEventListener('click', async (e) => {
      const b = e.target.closest('.sub-track');
      if (!b || b.disabled) return;
      const id = b.dataset.r;
      if (id === 'off') { subSetTrack(i, -1); try { plSubRemember(v0, 'off'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:450', err); } paint(); return; }
      if (id[0] === 'a') {
        subSetTrack(i, +id.slice(1));
        try { const t = subTracks(i).find(x => x.i === +id.slice(1)); plSubRemember(v0, t); } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:453', err); }
        paint(); return;
      }
      b.classList.add('busy');
      if (id[0] === 'e') {
        status('Loading the subtitle track from the file…');
        const ok = await plLoadEmbedded(i, +id.slice(1), true);
        status(ok ? '' : errorLine.textContent, ok ? '' : 'err');
      } else if (id[0] === 'f') {
        const f = sidecars[+id.slice(1)];
        const ok = f ? await subAttachFile(i, f.path) : false;
        if (!ok) echo(false);
      }
      try { const t = subTracks(i).find(x => x.showing); if (t) plSubRemember(v0, t); } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:466', err); }
      paint();
    });
    try {
      deckListKeys(bd.querySelector('#subList'), { itemSel: '.sub-track', onPick: (row) => row.click() });
      deckListKeys(bd.querySelector('#subResults'), { itemSel: '.sub-row', onPick: (row) => { const b = row.querySelector('.sub-dl'); if (b) b.click(); } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:472', e); }
    bd.querySelectorAll('[data-sd]').forEach(b => b.addEventListener('click', () => { try { plSubDelay(v0, +b.dataset.sd); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:473', e); } paint(); }));
    const delayIn = bd.querySelector('#subDelayV');
    if (delayIn) {
      const parseCustomDelay = (raw) => {
        const s = String(raw || '').trim().replace(/\u2212/g, '-');
        if (!s) return null;
        const mMs = s.match(/^([+-]?\d+(?:\.\d+)?)\s*ms$/i);
        if (mMs) return Number(mMs[1]) / 1000;
        const mSec = s.match(/^([+-]?\d+(?:\.\d+)?)\s*s?$/i);
        if (mSec) return Number(mSec[1]);
        return null;
      };
      const commitCustomDelay = () => {
        const parsed = parseCustomDelay(delayIn.value);
        if (parsed != null && isFinite(parsed)) {
          try { if (typeof plSubDelaySet === 'function') plSubDelaySet(v0, parsed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:473c', e); }
        }
        paint();
      };
      delayIn.addEventListener('focus', () => { try { delayIn.select(); } catch (_) {} });
      delayIn.addEventListener('change', commitCustomDelay);
      delayIn.addEventListener('blur', commitCustomDelay);
      delayIn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commitCustomDelay(); delayIn.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); delayIn.blur(); paint(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const step = e.shiftKey ? 0.5 : 0.1;
          try { plSubDelay(v0, e.key === 'ArrowUp' ? step : -step); } catch (_) {}
          const cur = typeof plSubDelayGet === 'function' ? plSubDelayGet(v0) : 0;
          const fmt = (cur > 0 ? '+' : '') + cur.toFixed(3).replace(/\.?0+$/, (m) => (m.startsWith('.') ? '.0' : ''));
          delayIn.value = (/\./.test(fmt) ? fmt : fmt + '.0') + ' s';
          delayIn.select();
        }
      });
    }
    const resetDelayBtn = bd.querySelector('#subDelayReset');
    if (resetDelayBtn) resetDelayBtn.addEventListener('click', () => { try { if (typeof plSubDelayReset === 'function') plSubDelayReset(v0); else if (typeof plSubDelay === 'function') plSubDelay(v0, -plSubDelayGet(v0)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:473r', e); } paint(); });
    bd.querySelector('#subSize').addEventListener('change', (e) => { try { plSubStyle({ subSize: e.target.value }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:474', err); } });
    bd.querySelector('#subBg').addEventListener('change', (e) => { try { plSubStyle({ subBg: e.target.checked }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:475', err); } });
    bd.querySelector('#subAud').addEventListener('click', (e) => {
      const b = e.target.closest('.sub-track');
      if (!b) return;
      subAudioSet(i, +b.dataset.i);
      paint();
    });
    bd.querySelector('#subPick').addEventListener('click', async () => {
      const r = await window.deck.subsPick();
      if (r && r.ok) { const ok = await subAttachFile(i, r.file); echo(ok); try { const t = subTracks(i).find(x => x.showing); if (t) plSubRemember(v0, t); } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:484', err); } paint(); }
    });
    const results = bd.querySelector('#subResults');
    let found = [];
    const idle = () => {
      const q = bd.querySelector('#subQ').value.trim(), se = bd.querySelector('#subSe').value, ep = bd.querySelector('#subEp').value;
      const ln = (bd.querySelector('#subLang').selectedOptions[0] || {}).textContent || 'English';
      const el = bd.querySelector('#subIdle');
      if (!el) return;
      el.textContent = !subCfg().key ? 'Add your API key above, then Search finds subtitles for this video.'
        : 'Press Search to find ' + ln + ' subtitles for ' + (q || 'this video') + (se !== '' && ep !== '' ? ' S' + se + ' E' + ep : '') + '.';
    };
    idle();
    ['#subQ', '#subSe', '#subEp', '#subLang'].forEach((sel) => bd.querySelector(sel).addEventListener('input', idle));
    const resultMsg = (msg, err) => { results.innerHTML = '<div class="sub-empty' + (err ? ' err' : '') + '"></div>'; results.firstChild.textContent = msg; };
    const keyRow = bd.querySelector('#subKeyRow');
    keyRow.addEventListener('submit', (e) => {
      e.preventDefault();
      const k = bd.querySelector('#subKeyIn').value.trim();
      if (!k) { bd.querySelector('#subKeyIn').focus(); return; }
      const c = subCfg(); c.key = k; subSaveCfg(c);
      keyRow.hidden = true;
      runSearch();
    });
    bd.querySelector('#subKeyGet').addEventListener('click', (e) => { e.preventDefault(); try { window.deck.openExternal('https://www.opensubtitles.com/en/consumers'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:508', err); } });
    const checkSvg = '<svg class="dk-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    const normPath = p => String(p || '').trim().toLowerCase().replace(/\\/g, '/');
    const resolveOsState = (it) => {
      const ts = subTracks(i);
      const osKey = 'os:' + it.fileId;
      const dlRec = subOsDownloadedMap()[String(it.fileId)] || null;
      const savedNorm = dlRec && dlRec.saved ? normPath(dlRec.saved) : '';
      const loaded = ts.find(t =>
        t.key === osKey ||
        (savedNorm && (normPath(t.file) === savedNorm || normPath(String(t.key || '').replace(/^file:/, '')) === savedNorm))
      ) || null;
      if (loaded) return { state: loaded.showing ? 'using' : 'ready', track: loaded, sidecar: null };
      if (savedNorm) {
        const sc = sidecars.find(f => normPath(f.path) === savedNorm) || null;
        if (sc) return { state: 'ready', track: null, sidecar: sc };
      }
      return { state: 'download', track: null, sidecar: null };
    };
    paintResults = () => {
      if (!found.length) return;
      results.querySelectorAll('.sub-row[data-k]').forEach((row) => {
        const it = found[+row.dataset.k];
        const btn = row.querySelector('.sub-dl');
        if (!it || !btn || btn.classList.contains('busy')) return;
        const st = resolveOsState(it);
        row.classList.toggle('used', st.state === 'using');
        row.classList.toggle('downloaded', st.state === 'ready');
        btn.classList.toggle('is-using', st.state === 'using');
        btn.classList.toggle('is-ready', st.state === 'ready');
        btn.dataset.subState = st.state;
        if (st.state === 'using') {
          btn.disabled = true;
          btn.setAttribute('aria-pressed', 'true');
          btn.title = 'Currently active subtitle track';
          btn.innerHTML = checkSvg + '<span>Currently using</span>';
        } else if (st.state === 'ready') {
          btn.disabled = false;
          btn.setAttribute('aria-pressed', 'false');
          btn.title = 'Already downloaded — click to switch to this subtitle without re-downloading';
          btn.innerHTML = checkSvg + '<span>Downloaded</span>';
        } else {
          btn.disabled = false;
          btn.removeAttribute('aria-pressed');
          btn.title = 'Download and use this subtitle';
          btn.innerHTML = ic('download') + '<span>Use</span>';
        }
      });
    };
    const runSearch = async () => {
      const c = subCfg();
      if (!c.key) { keyRow.hidden = false; resultMsg('Add your OpenSubtitles API key first (above).', true); bd.querySelector('#subKeyIn').focus(); return; }
      const q = bd.querySelector('#subQ').value.trim();
      if (!q) { resultMsg('Type a title to search.', true); return; }
      const lang = bd.querySelector('#subLang').value || 'en';
      const se = bd.querySelector('#subSe').value, ep = bd.querySelector('#subEp').value;
      if (c.lang !== lang) { c.lang = lang; subSaveCfg(c); }
      results.innerHTML = '<div class="sub-empty">Searching OpenSubtitles…</div>';
      status('');
      const r = await subSearch(q, lang, se !== '' ? +se : null, ep !== '' ? +ep : null, (tgt && (tgt.alt || tgt.url)) || name);
      if (!r.ok) {
        if (r.error === 'need-key' || r.error === 'bad-key') { keyRow.hidden = false; bd.querySelector('#subKeyIn').value = ''; }
        resultMsg(r.error === 'need-key' ? 'Add your OpenSubtitles API key first (above).' : r.error === 'bad-key' ? 'OpenSubtitles rejected that API key. Paste it again above (it is the key from API consumers, not your password).' : 'Search failed: ' + r.error + '. Press Search to try again.', true);
        return;
      }
      found = r.items;
      if (!found.length) { resultMsg('No ' + (((bd.querySelector('#subLang').selectedOptions[0] || {}).textContent) || '') + ' subtitles found for "' + q + '"' + (se !== '' && ep !== '' ? ' S' + se + ' E' + ep : '') + '. Try fewer words, another language, or clear the season / episode.', true); return; }
      const lnName = ((bd.querySelector('#subLang').selectedOptions[0] || {}).textContent) || '';
      const what = lnName + ' subtitle' + (r.total === 1 ? '' : 's') + ' for "' + q + '"' + (se !== '' && ep !== '' ? ' S' + se + ' E' + ep : '');
      const head = r.total > found.length
        ? 'Showing the ' + found.length + ' most relevant of ' + r.total + ' ' + what + '. Change how many in Settings ▸ Playback ▸ Subtitles.'
        : 'OpenSubtitles has ' + r.total + ' ' + what + (r.total === 1 ? ' (that is every match, not a limit).' : ', most relevant first.');
      results.innerHTML = '<div class="sub-count"></div>' + found.map((it, k) => '<div class="sub-row" data-k="' + k + '"><span class="sub-row-main"><b></b><em>' +
        subEsc(String(it.lang).toUpperCase()) + ' · ' + Number(it.downloads || 0).toLocaleString() + ' downloads' + (it.fps ? ' · ' + it.fps + ' fps' : '') + '</em></span>' +
        (it.exact ? '<span class="sub-tag good" title="Made for this exact file">exact</span>' : '') + (it.trusted ? '<span class="sub-tag" title="Trusted uploader">trusted</span>' : '') +
        (it.hi ? '<span class="sub-tag" title="Hearing impaired (sound descriptions)">HI</span>' : '') + (it.machine ? '<span class="sub-tag warn" title="Machine translated">MT</span>' : '') +
        '<button type="button" class="sub-dl" data-k="' + k + '">' + ic('download') + '<span>Use</span></button></div>').join('');
      results.querySelector('.sub-count').textContent = head;
      results.querySelectorAll('.sub-row b').forEach((b, k) => { b.textContent = found[k].name; b.title = found[k].name; });
      paintResults();
    };
    bd.querySelector('#subSearchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
    results.addEventListener('click', async (e) => {
      const b = e.target.closest('.sub-dl');
      if (!b || b.disabled) return;
      const it = found[+b.dataset.k];
      if (!it) return;
      // If already downloaded/present, activate without re-downloading.
      const st = resolveOsState(it);
      if (st.track) {
        if (!st.track.showing) {
          subSetTrack(i, st.track.i);
          try { plSubRemember(v0, st.track); } catch (_) {}
          status('Switched to downloaded subtitle: ' + String(it.name).slice(0, 60), 'ok');
          paint();
        }
        return;
      }
      if (st.sidecar) {
        b.classList.add('busy');
        const ok = await subAttachFile(i, st.sidecar.path);
        b.classList.remove('busy');
        if (ok) {
          status('Subtitles on (saved file): ' + String(it.name).slice(0, 60), 'ok');
          paint();
        } else {
          status(errorLine.textContent || 'Could not load saved subtitle file.', 'err');
        }
        return;
      }
      const save = !!(bd.querySelector('#subSave') && bd.querySelector('#subSave').checked);
      try { const c = subCfg(); if (bd.querySelector('#subSave') && c.saveSidecar !== save) { c.saveSidecar = save; subSaveCfg(c); } } catch (err) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:547', err); }
      results.querySelectorAll('.sub-dl').forEach(x => { x.disabled = true; });
      b.classList.add('busy');
      status('Downloading ' + String(it.name).slice(0, 60) + '…');
      let r;
      try{r=await subDownload(i,it,save);}catch(error){r={ok:false,error:String(error.message||error)};}
      finally{results.querySelectorAll('.sub-dl').forEach(x => { x.disabled = false; });b.classList.remove('busy');}
      if (!r.ok) { paint(); status(r.error || errorLine.textContent, 'err'); return; }
      status('Subtitles on: ' + String(it.name).slice(0, 60) + (r.saved ? ' — saved as ' + String(r.saved).split(/[/\\]/).pop() : '') + (r.saveError ? ' (could not save a copy: ' + r.saveError + ')' : '') + (r.remaining != null ? ' · ' + r.remaining + ' downloads left today' : ''), 'ok');
      paint();
    });
    bd.querySelector('#subClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#subX').addEventListener('click', () => bd.remove());
    // Key set and nothing attached yet: search straight away.
    const noneHere = !subTracks(i).length && !(v0 && v0._deckInfo && v0._deckInfo.subs && v0._deckInfo.subs.some(x => x.text));
    if (c0.key && noneHere && guess.q) setTimeout(() => { if (!subTracks(i).length && !sidecars.length) runSearch(); }, 400);
    return bd;
  }
  // CC / AUD buttons on every native bar.
  try {
    const __buildNvSub = deckBuildNativePlayer;
    deckBuildNativePlayer = function(opts) {
      const wrap = __buildNvSub.apply(this, arguments);
      try {
        const bar = wrap.querySelector('.nv-bar');
        const v = wrap.querySelector('.nv-main');
        if (!bar || !v) return wrap;
        const mk = (t, title, fn, icon, cls, name) => {
          const b = document.createElement('button');
          b.type = 'button'; b.title = title;
          // An icon with a spoken name reads better than "CC" / "AUD".
          const svg = icon && typeof deckIcon === 'function' ? deckIcon(icon) : '';
          if (svg) { b.innerHTML = svg; b.setAttribute('aria-label', name || t); } else b.textContent = t;
          if (cls) b.classList.add(cls);
          b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
          const full = bar.querySelector('button[title="Fullscreen"]');
          bar.insertBefore(b, full || null);
          return b;
        };
        mk('CC', 'Subtitles: pick a track, add a file or search online (V cycles)', () => {
          let si = -1;
          for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && screens[k].contains(v)) { si = k; break; }
          if (si < 0) return;
          const cur = activeSlot;
          // Opens the subtitle list for this slot (V cycles tracks, like VLC).
          try { if (si !== activeSlot) setActiveSlot(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:593', e); }
          try { subOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:594', e); }
          void cur;
        }, 'captions', 'nv-cc', 'Subtitles');
        const audBtn = mk('AUD', 'Audio: tracks, volume, delay', () => {
          let si = -1;
          for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && screens[k].contains(v)) { si = k; break; }
          if (si < 0) return;
          // Audio menu (110): tracks, volume, delay, mute.
          if (typeof plAudMenu === 'function') { const ex = document.querySelector('.px-aud'); if (ex && ex._pcAnchor === audBtn) { ex.remove(); return; } plAudMenu(v, audBtn); return; }
          const at = subAudioTracks(si);
          if (at.length < 2) { errorLine.textContent = 'Single audio track (or the container hides them).'; return; }
          subAudioSet(si, (at.findIndex(t => t.on) + 1) % at.length);
        }, 'volume', 'nv-aud', 'Audio');
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:607', e); }
      return wrap;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:610', e); }
  (function() {
    try {
      deckPaletteExtra.push({ label: 'Subtitles & audio for the active slot…', run: () => subOpen(), hay: 'subtitle srt vtt caption audio track cc' });
      Object.assign(window.__deck25 || (window.__deck25 = {}), { subOpen });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:614', e); }
  })();
  function subSyncSettings() {
    try {
      const c = subCfg();
      const k = document.getElementById('setSubsKey');
      if (k) { k.value = ''; k.placeholder = c.key ? 'saved (type to replace)' : 'optional'; }
      const u = document.getElementById('setSubsUser');
      if (u) u.value = c.user || '';
      const p = document.getElementById('setSubsPass');
      if (p) { p.value = ''; p.placeholder = c.pass ? 'saved (type to replace)' : 'optional'; }
      const l = document.getElementById('setSubsLimit');
      if (l) l.value = subLimit();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:627', e); }
  }
  function subSaveSettings() {
    try {
      const c = subCfg();
      const k = document.getElementById('setSubsKey');
      if (k && k.value) { c.key = k.value.trim(); k.value = ''; }
      const u = document.getElementById('setSubsUser');
      if (u) { const nu = u.value.trim(); if (nu !== (c.user || '')) { c.user = nu; if (!nu) c.pass = ''; } }
      const p = document.getElementById('setSubsPass');
      if (p && p.value) { c.pass = p.value; p.value = ''; }
      const l = document.getElementById('setSubsLimit');
      if (l && l.value !== '') c.limit = Math.max(1, Math.min(100, parseInt(l.value, 10) || 10));
      subSaveCfg(c);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:641', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(subSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, subSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:648', e); }
  try {
    Object.assign(window.__deck25, {
      subTracks: (i) => subTracks(i == null ? activeSlot : i),
      subSet: (i, t) => subSetTrack(i, t),
      subAttachTest: (i, label) => {
        const v = subSlotVideo(i);
        if (!v) return false;
        const t = document.createElement('track');
        t.kind = 'subtitles'; t.label = label || 'test';
        try { v.appendChild(t); return true; } catch (e) { return false; }
      },
      subAuto: (i) => subAuto(i == null ? activeSlot : i),
      subAITranscript: (i) => subAITranscript(i == null ? activeSlot : i),
      subReassert: (i, why) => subReassert(i == null ? activeSlot : i, why || 'manual'),
      subWant: (i) => {
        const v = subSlotVideo(i == null ? activeSlot : i);
        if (!v) return null;
        const w = v._deckSubWant;
        return { off: !!v._deckSubOff, key: w ? w.key : null, label: w ? w.label : null, text: w ? w.text.length : 0 };
      },
      subEmbed: (i) => subEmbedTrack(i == null ? activeSlot : i),
      srtToVtt: (t) => srtToVtt(t),
      subSearchUrl: (q, l, se, ep) => subSearchUrl(q, l, se, ep),
      subQueryFrom: (l) => subQueryFrom(l),
      subCfgSet: (o) => { const c = Object.assign(subCfg(), o || {}); subSaveCfg(c); return true; },
      subAudio: (i) => subAudioTracks(i == null ? activeSlot : i),
      subAudioSet: (i, t) => subAudioSet(i, t),
      subOpen: () => { subOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('68-subs-audio:670', e); }
