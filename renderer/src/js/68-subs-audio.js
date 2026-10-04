  // ═══ Subtitles + multi-audio for native players ═══
  // Sidecar auto-load (.srt/.vtt next to a local file, via subs-siblings),
  // manual subtitle picker, OpenSubtitles search (user API key; download needs
  // their login), and an audio-track picker where the container exposes
  // tracks. CC / AUD buttons join the native bar; full dialog in the palette.
  const SUB_KEY = 'deck_subs_v1';
  function subCfg() {
    try { return Object.assign({ auto: true, key: '', user: '', pass: '', lang: 'en', saveSidecar: true, limit: 10 }, JSON.parse(localStorage.getItem(SUB_KEY) || '{}')); } catch (e) { return { auto: true, key: '', user: '', pass: '', lang: 'en', saveSidecar: true, limit: 10 }; }
  }
  function subSaveCfg(o) { try { localStorage.setItem(SUB_KEY, JSON.stringify(o)); } catch (e) {} }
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
        out.push({ i: k, label: tt[k].label || ('Track ' + (k + 1)), lang: tt[k].language || '', showing: tt[k].mode === 'showing', key: (el && el._deckKey) || '', kind: (el && el._deckKind) || '' });
      }
    } catch (e) {}
    return out;
  }
  // The modes Deck chose, per track object: re-applied when Chromium's own
  // automatic track selection flips a track (see subAttachText).
  function subRememberModes(v) {
    try { v._subWant = new Map(Array.from(v.textTracks).map(x => [x, x.mode])); } catch (e) {}
  }
  function subSetTrack(i, idx) {
    const v = subSlotVideo(i);
    if (!v || !v.textTracks) return false;
    try {
      for (let k = 0; k < v.textTracks.length; k++) v.textTracks[k].mode = (k === idx) ? 'showing' : 'hidden';
      subRememberModes(v);
      return true;
    } catch (e) { return false; }
  }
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
        drop.forEach((x) => { try { URL.revokeObjectURL(x.src); } catch (e) {} x.remove(); });
      } catch (e) {}
      const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      const t = document.createElement('track');
      t.kind = 'subtitles';
      t.label = label || 'subtitles';
      t.srclang = lang || 'en';
      t.src = url;
      t._deckSub = true;
      t._deckKey = meta.key || ('lbl:' + t.label);
      t._deckKind = meta.kind || 'file';
      if (meta.show !== false) {
        try {
          for (let k = 0; v.textTracks && k < v.textTracks.length; k++) v.textTracks[k].mode = 'disabled';
        } catch (e) {}
      }
      v.appendChild(t);
      try { t.track.mode = meta.show === false ? 'hidden' : 'showing'; } catch (e) {}
      // Chromium's automatic track selection can switch a just-added track
      // on by itself: put back the modes we chose. Read the latest choice when
      // the timer fires (not a snapshot from now), so Off or another track
      // picked in the next 300 ms isn't undone, and match by track, not index.
      subRememberModes(v);
      try {
        const fix = () => { try { const want = v._subWant; if (!want) return; Array.from(v.textTracks).forEach((x) => { const m = want.get(x); if (m && x.mode !== m) x.mode = m; }); } catch (e) {} };
        setTimeout(fix, 0); setTimeout(fix, 300);
      } catch (e) {}
      try { if (typeof plSubTrackAdded === 'function') plSubTrackAdded(v, t); } catch (e) {}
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
      return subAttachText(i, r.text, label, (typeof plLangFromName === 'function' && plLangFromName(label)) || 'en', r.ext === '.vtt', Object.assign({ key: 'file:' + file, kind: 'file' }, meta || {}));
    } catch (e) { errorLine.textContent = 'Subtitle failed: ' + String((e && e.message) || e).slice(0, 80); return false; }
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
    if (subTracks(i).some(t => t.kind !== 'embedded')) return true;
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
      for (let k = 0; k < list.length; k++) { try { if (await subAttachFile(i, list[k], { show: n === 0 })) n++; } catch (e) {} }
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
  // Results to show (Settings ▸ Subtitles), 1–100, default 10.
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
          r = await window.deck.fetchJson(subSearchUrl(q, lang || c.lang, season, episode, page), headers);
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
  async function subDownload(i, it, save) {
    const c = subCfg();
    if (!c.key) return { ok: false, error: 'OpenSubtitles needs an API key — Settings ▸ Subtitles.' };
    if (!window.deck || !window.deck.subsOsDownload) return { ok: false, error: 'Download is unavailable in this build.' };
    const tgt = subLookupTarget(i);
    const savePath = (save && tgt && !tgt.blob) ? (tgt.alt || tgt.url) : null;
    const r = await window.deck.subsOsDownload({ fileId: it.fileId, key: String(c.key).trim(), user: c.user || '', pass: c.pass || '', saveNextTo: savePath, lang: it.lang });
    if (!r || !r.ok) {
      const e = (r && r.error) || 'failed';
      const msg = e === 'need-login' ? 'OpenSubtitles wants a login for downloads — add your username and password in Settings ▸ Subtitles (free account).'
        : e === 'bad-login' ? 'OpenSubtitles rejected the username / password — check Settings ▸ Subtitles.'
        : e === 'quota' ? 'Daily OpenSubtitles download limit reached' + (r && r.reset ? ' (resets ' + r.reset + ')' : '') + '. A logged-in account gets more.'
        : 'Download failed: ' + String(e).slice(0, 90);
      return { ok: false, error: msg };
    }
    const ok = subAttachText(i, r.text, String(it.name).slice(0, 60), it.lang || 'en', /^\s*WEBVTT/.test(r.text), { key: 'os:' + it.fileId, kind: 'download' });
    return { ok, saved: r.saved, saveError: r.saveError, remaining: r.remaining };
  }
  function subAudioTracks(i) {
    const v = subSlotVideo(i);
    const out = [];
    try {
      const at = v && v.audioTracks;
      for (let k = 0; at && k < at.length; k++) out.push({ i: k, label: at[k].label || ('Audio ' + (k + 1)), lang: at[k].language || '', on: !!at[k].enabled });
    } catch (e) {}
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
      '<section class="sub-sec"><div class="sub-sec-t">Subtitles</div><div class="sub-tracks sub-unified" id="subList"></div>' +
        '<div class="sub-tools"><button type="button" id="subPick">' + ic('upload') + '<span>Add from file…</span></button>' +
        '<span class="sub-tools-sp"></span>' +
        '<span class="sub-ctl" title="Subtitle delay (G / H)">Delay <button type="button" data-sd="-0.1">−</button><b id="subDelayV">0.0 s</b><button type="button" data-sd="0.1">+</button></span>' +
        '<span class="sub-ctl" title="Subtitle size">Size <select id="subSize"><option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option><option value="xl">Huge</option></select></span>' +
        '<label class="sub-ctl"><input type="checkbox" id="subBg"> Background</label></div>' +
      '</section>' +
      '<section class="sub-sec"><div class="sub-sec-t">Download from OpenSubtitles</div>' +
        '<div class="sub-sec-hint">No subtitles in the file? Search online, then press Use on a result: it loads straight away.</div>' +
        // No key yet: ask for it right here (Settings ▸ Subtitles keeps it too).
        '<form class="sub-keyrow" id="subKeyRow"' + (c0.key ? ' hidden' : '') + '><div class="sub-keytext"><b>Step 1: add your free OpenSubtitles API key</b>' +
          '<span>Sign in at opensubtitles.com, open <a href="#" id="subKeyGet">API consumers</a>, create one and paste its key. Deck only keeps it on this PC.</span></div>' +
          '<input type="password" id="subKeyIn" placeholder="Paste API key" autocomplete="off" spellcheck="false"><button type="submit" class="primary" id="subKeySave">Save key</button></form>' +
        '<form class="sub-search" id="subSearchForm"><input type="search" id="subQ" placeholder="Title, e.g. Special Ops Lioness" autocomplete="off">' +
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
    try { bd.querySelector('#subLang').value = c0.lang || 'en'; if (!bd.querySelector('#subLang').value) bd.querySelector('#subLang').value = 'en'; } catch (e) {}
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
    const paint = () => {
      const ts = subTracks(i);
      const list = bd.querySelector('#subList');
      const anyOn = ts.some(t => t.showing);
      const rows = [];
      const kindTag = (k) => k === 'embedded' ? 'In the file' : k === 'download' ? 'Downloaded' : k === 'file' ? 'File' : '';
      ts.forEach((t) => {
        const ln = t.lang ? (typeof plLangName === 'function' ? plLangName(t.lang) : t.lang) : '';
        rows.push({ id: 'a' + t.i, label: t.label, sub: ln && String(t.label).toLowerCase().indexOf(ln.toLowerCase()) < 0 ? ln : '', tag: kindTag(t.kind), on: t.showing, key: t.key });
      });
      const have = new Set(ts.map(t => t.key).filter(Boolean));
      const info = v0 && v0._deckInfo;
      if (info && info.subs) info.subs.forEach((x) => {
        if (have.has('emb:' + x.n)) return;
        rows.push({ id: 'e' + x.n, label: (typeof plSubLabel === 'function') ? plSubLabel(x) : ('Track ' + (x.n + 1)), sub: x.name, tag: x.text ? (v0._plSubsLoading ? 'Loading…' : 'In the file') : 'Picture', off: !x.text, title: x.text ? '' : 'Picture-based subtitles (PGS / VobSub) can\'t be shown yet. Pick a text track or search online.' });
      });
      sidecars.forEach((f) => {
        if (have.has('file:' + f.path)) return;
        rows.push({ id: 'f' + sidecars.indexOf(f), label: f.name.split(/[\\/]/).pop(), sub: f.match ? 'Matches this video' : 'In the same folder', tag: 'File' });
      });
      list.innerHTML = '<button type="button" class="sub-track' + (anyOn ? '' : ' on') + '" data-r="off"><span class="sub-radio"></span><b>Off</b></button>' +
        rows.map(r => '<button type="button" class="sub-track' + (r.on ? ' on' : '') + (r.off ? ' off' : '') + '" data-r="' + r.id + '"' + (r.off ? ' disabled' : '') + (r.title ? ' title="' + subEsc(r.title) + '"' : '') + '><span class="sub-radio"></span><b></b>' + (r.sub ? '<em></em>' : '') + (r.tag ? '<span class="sub-tag">' + subEsc(r.tag) + '</span>' : '') + '</button>').join('') +
        (rows.length ? '' : '<div class="sub-empty">Nothing in this file or its folder. Add a file or search online below.</div>');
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
        ? at.map(t => '<button type="button" class="sub-track' + (t.on ? ' on' : '') + '" data-i="' + t.i + '"><span class="sub-radio"></span><b></b>' + (t.sub ? '<em></em>' : '') + (t.tag ? '<span class="sub-tag' + (t.warn ? ' warn' : '') + '">' + subEsc(t.tag) + '</span>' : '') + '</button>').join('')
        : '<div class="sub-empty">' + (at.length ? 'One audio track' + (at[0].sub ? ': ' + subEsc(at[0].sub) : '') + '.' : 'Single audio track.') + '</div>';
      aud.querySelectorAll('.sub-track').forEach((b, j) => { b.querySelector('b').textContent = at[j].label; const em = b.querySelector('em'); if (em) em.textContent = at[j].sub; });
      try {
        const dv = bd.querySelector('#subDelayV');
        if (dv) dv.textContent = (typeof plSubDelayGet === 'function' ? (plSubDelayGet(v0) >= 0 ? '+' : '') + plSubDelayGet(v0).toFixed(1) : '0.0') + ' s';
        const st = typeof plCfg === 'function' ? plCfg() : {};
        bd.querySelector('#subSize').value = st.subSize || 'm';
        bd.querySelector('#subBg').checked = st.subBg !== false;
      } catch (e) {}
    };
    bd._paint = paint;
    if (v0) v0._subPaint = paint;
    paint();
    if (hasPath && window.deck && window.deck.subsSiblings) {
      window.deck.subsSiblings(tgt.url, tgt.alt).then((r) => { if (r && r.ok && r.all) { sidecars = r.all; paint(); } }).catch(() => {});
    }
    bd.querySelector('#subList').addEventListener('click', async (e) => {
      const b = e.target.closest('.sub-track');
      if (!b || b.disabled) return;
      const id = b.dataset.r;
      if (id === 'off') { subSetTrack(i, -1); try { plSubRemember(v0, 'off'); } catch (err) {} paint(); return; }
      if (id[0] === 'a') {
        subSetTrack(i, +id.slice(1));
        try { const t = subTracks(i).find(x => x.i === +id.slice(1)); plSubRemember(v0, t); } catch (err) {}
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
      try { const t = subTracks(i).find(x => x.showing); if (t) plSubRemember(v0, t); } catch (err) {}
      paint();
    });
    bd.querySelectorAll('[data-sd]').forEach(b => b.addEventListener('click', () => { try { plSubDelay(v0, +b.dataset.sd); } catch (e) {} paint(); }));
    bd.querySelector('#subSize').addEventListener('change', (e) => { try { plSubStyle({ subSize: e.target.value }); } catch (err) {} });
    bd.querySelector('#subBg').addEventListener('change', (e) => { try { plSubStyle({ subBg: e.target.checked }); } catch (err) {} });
    bd.querySelector('#subAud').addEventListener('click', (e) => {
      const b = e.target.closest('.sub-track');
      if (!b) return;
      subAudioSet(i, +b.dataset.i);
      paint();
    });
    bd.querySelector('#subPick').addEventListener('click', async () => {
      const r = await window.deck.subsPick();
      if (r && r.ok) { const ok = await subAttachFile(i, r.file); echo(ok); try { const t = subTracks(i).find(x => x.showing); if (t) plSubRemember(v0, t); } catch (err) {} paint(); }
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
    bd.querySelector('#subKeyGet').addEventListener('click', (e) => { e.preventDefault(); try { window.deck.openExternal('https://www.opensubtitles.com/en/consumers'); } catch (err) {} });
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
        ? 'Showing the ' + found.length + ' most relevant of ' + r.total + ' ' + what + '. Change how many in Settings ▸ Subtitles.'
        : 'OpenSubtitles has ' + r.total + ' ' + what + (r.total === 1 ? ' (that is every match, not a limit).' : ', most relevant first.');
      results.innerHTML = '<div class="sub-count"></div>' + found.map((it, k) => '<div class="sub-row" data-k="' + k + '"><span class="sub-row-main"><b></b><em>' +
        subEsc(String(it.lang).toUpperCase()) + ' · ' + Number(it.downloads || 0).toLocaleString() + ' downloads' + (it.fps ? ' · ' + it.fps + ' fps' : '') + '</em></span>' +
        (it.exact ? '<span class="sub-tag good" title="Made for this exact file">exact</span>' : '') + (it.trusted ? '<span class="sub-tag" title="Trusted uploader">trusted</span>' : '') +
        (it.hi ? '<span class="sub-tag" title="Hearing impaired (sound descriptions)">HI</span>' : '') + (it.machine ? '<span class="sub-tag warn" title="Machine translated">MT</span>' : '') +
        '<button type="button" class="sub-dl" data-k="' + k + '">' + ic('download') + '<span>Use</span></button></div>').join('');
      results.querySelector('.sub-count').textContent = head;
      results.querySelectorAll('.sub-row b').forEach((b, k) => { b.textContent = found[k].name; b.title = found[k].name; });
    };
    bd.querySelector('#subSearchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
    results.addEventListener('click', async (e) => {
      const b = e.target.closest('.sub-dl');
      if (!b) return;
      const it = found[+b.dataset.k];
      if (!it) return;
      const save = !!(bd.querySelector('#subSave') && bd.querySelector('#subSave').checked);
      try { const c = subCfg(); if (bd.querySelector('#subSave') && c.saveSidecar !== save) { c.saveSidecar = save; subSaveCfg(c); } } catch (err) {}
      results.querySelectorAll('.sub-dl').forEach(x => { x.disabled = true; });
      b.classList.add('busy');
      status('Downloading ' + String(it.name).slice(0, 60) + '…');
      const r = await subDownload(i, it, save);
      results.querySelectorAll('.sub-dl').forEach(x => { x.disabled = false; });
      b.classList.remove('busy');
      if (!r.ok) { status(r.error || errorLine.textContent, 'err'); return; }
      results.querySelectorAll('.sub-row').forEach(x => x.classList.toggle('used', x.dataset.k === b.dataset.k));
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
          try { if (si !== activeSlot) setActiveSlot(si); } catch (e) {}
          try { subOpen(); } catch (e) {}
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
      } catch (e) {}
      return wrap;
    };
  } catch (e) {}
  (function() {
    try {
      deckPaletteExtra.push({ label: 'Subtitles & audio for the active slot…', run: () => subOpen(), hay: 'subtitle srt vtt caption audio track cc' });
    } catch (e) {}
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
    } catch (e) {}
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
    } catch (e) {}
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(subSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) ssave.addEventListener('click', () => setTimeout(subSaveSettings, 0));
  } catch (e) {}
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
      subEmbed: (i) => subEmbedTrack(i == null ? activeSlot : i),
      srtToVtt: (t) => srtToVtt(t),
      subSearchUrl: (q, l, se, ep) => subSearchUrl(q, l, se, ep),
      subQueryFrom: (l) => subQueryFrom(l),
      subCfgSet: (o) => { const c = Object.assign(subCfg(), o || {}); subSaveCfg(c); return true; },
      subAudio: (i) => subAudioTracks(i == null ? activeSlot : i),
      subAudioSet: (i, t) => subAudioSet(i, t),
      subOpen: () => { subOpen(); return true; }
    });
  } catch (e) {}
