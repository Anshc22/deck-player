  // ═══ Subtitles + multi-audio for native players ═══
  // Sidecar auto-load (.srt/.vtt next to a local file, via subs-siblings),
  // manual subtitle picker, OpenSubtitles search (user API key; download needs
  // their login), and an audio-track picker where the container exposes
  // tracks. CC / AUD buttons join the native bar; full dialog in the palette.
  const SUB_KEY = 'deck_subs_v1';
  function subCfg() {
    try { return Object.assign({ auto: true, key: '', user: '', pass: '', lang: 'en', saveSidecar: true }, JSON.parse(localStorage.getItem(SUB_KEY) || '{}')); } catch (e) { return { auto: true, key: '', user: '', pass: '', lang: 'en', saveSidecar: true }; }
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
      for (let k = 0; tt && k < tt.length; k++) out.push({ i: k, label: tt[k].label || ('Track ' + (k + 1)), lang: tt[k].language || '', showing: tt[k].mode === 'showing' });
    } catch (e) {}
    return out;
  }
  function subSetTrack(i, idx) {
    const v = subSlotVideo(i);
    if (!v || !v.textTracks) return false;
    try {
      for (let k = 0; k < v.textTracks.length; k++) v.textTracks[k].mode = (k === idx) ? 'showing' : 'disabled';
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
    return t.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  }
  function srtToVtt(text) {
    let t = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (/^\s*WEBVTT/i.test(t)) return vttNormalize(t);
    const tsRe = /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})/;
    const dot = (s) => String(s).replace(',', '.');
    const out = ['WEBVTT', ''];
    const blocks = t.split(/\n{2,}/);
    for (const b of blocks) {
      const lines = b.split('\n');
      if (!lines.length) continue;
      let k = 0;
      if (lines.length > 1 && /^\d+$/.test(lines[0].trim()) && tsRe.test(lines[1])) k = 1;
      if (!lines[k]) continue;
      const m = lines[k].match(tsRe);
      if (!m) continue;
      const body = lines.slice(k + 1).map(l => String(l).replace(/\{[^}]*\}/g, '')).join('\n').trim();
      if (!body) continue;
      out.push(dot(m[1]) + ' --> ' + dot(m[2]));
      out.push(body, '');
    }
    return out.join('\n');
  }
  // Attach subtitle TEXT via a blob: VTT track (same-origin, no CORS/file://
  // issues). Old blob tracks we added are revoked first.
  function subAttachText(i, text, label, lang, isVtt) {
    const v = subSlotVideo(i);
    if (!v) { errorLine.textContent = 'Slot ' + (i + 1) + ' has no native player for subtitles.'; return false; }
    try {
      const vtt = isVtt ? vttNormalize(text) : srtToVtt(text);
      if (!/-->/.test(vtt)) { errorLine.textContent = 'Subtitle file has no usable cues.'; return false; }
      // Earlier tracks stay pickable (Off / embedded / downloaded…); the same
      // label replaces its old copy, and only the 6 newest are kept.
      try {
        const mine = Array.from(v.querySelectorAll('track')).filter(x => x._deckSub);
        const drop = mine.filter(x => x.label === (label || 'subtitles'));
        const rest = mine.filter(x => drop.indexOf(x) < 0);
        if (rest.length >= 6) drop.push(...rest.slice(0, rest.length - 5));
        drop.forEach((x) => { try { URL.revokeObjectURL(x.src); } catch (e) {} x.remove(); });
      } catch (e) {}
      const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      const t = document.createElement('track');
      t.kind = 'subtitles';
      t.label = label || 'subtitles';
      t.srclang = lang || 'en';
      t.src = url;
      t._deckSub = true;
      try {
        for (let k = 0; v.textTracks && k < v.textTracks.length; k++) v.textTracks[k].mode = 'disabled';
      } catch (e) {}
      v.appendChild(t);
      try { t.track.mode = 'showing'; } catch (e) {}
      errorLine.textContent = 'Subtitles on (slot ' + (i + 1) + '): ' + String(t.label).slice(0, 50);
      return true;
    } catch (e) { errorLine.textContent = 'Subtitle failed: ' + String((e && e.message) || e).slice(0, 80); return false; }
  }
  async function subAttachFile(i, file) {
    const v = subSlotVideo(i);
    if (!v) { errorLine.textContent = 'Slot ' + (i + 1) + ' has no native player for subtitles.'; return false; }
    try {
      if (!window.deck || !window.deck.subsRead) { errorLine.textContent = 'Subtitle read is unavailable in this build.'; return false; }
      const r = await window.deck.subsRead(file);
      if (!r || !r.ok) { errorLine.textContent = 'Subtitle failed: ' + ((r && r.error) || 'unreadable').slice(0, 80); return false; }
      const label = String(file).split(/[/\\]/).pop() || 'subtitles';
      return subAttachText(i, r.text, label, 'en', r.ext === '.vtt');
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
    if (subTracks(i).length) return true;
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
      for (let k = 0; k < list.length; k++) { try { if (await subAttachFile(i, list[k])) n++; } catch (e) {} }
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
        const ok = subAttachText(i, r.text, label, r.lang || 'en', false);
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
  function subSearchUrl(q, lang, season, episode) {
    let u = 'https://api.opensubtitles.com/api/v1/subtitles?query=' + encodeURIComponent(String(q || '').slice(0, 80).toLowerCase()) +
      '&languages=' + encodeURIComponent(String(lang || 'en').toLowerCase());
    if (season != null && episode != null) u += '&season_number=' + (season | 0) + '&episode_number=' + (episode | 0);
    return u;
  }
  async function subSearch(q, lang, season, episode) {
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
          r = await window.deck.fetchJson(subSearchUrl(q, lang || c.lang, season, episode), headers);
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
      }).filter(it => it.fileId)
        .sort((a, b) => (b.exact - a.exact) || (a.machine - b.machine) || (b.downloads - a.downloads))
        .slice(0, 25);
      return { ok: true, items };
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
    const ok = subAttachText(i, r.text, String(it.name).slice(0, 60), it.lang || 'en', /^\s*WEBVTT/.test(r.text));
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
      '<section class="sub-sec"><div class="sub-sec-t">On this video</div><div class="sub-tracks" id="subList"></div></section>' +
      '<section class="sub-sec"><div class="sub-sec-t">Add subtitles</div>' +
        '<div class="sub-actions">' +
          '<button type="button" id="subPick">' + ic('upload') + '<span><b>From a file</b><em>.srt or .vtt on disk</em></span></button>' +
          '<button type="button" id="subAuto"' + (hasPath ? '' : ' disabled') + '>' + ic('search') + '<span><b>Next to the video</b><em>Finds a matching .srt</em></span></button>' +
          '<button type="button" id="subEmbed"' + (hasPath ? '' : ' disabled') + '>' + ic('film') + '<span><b>Inside the file</b><em>Embedded MKV / MP4 tracks</em></span></button>' +
        '</div>' +
        '<div class="sub-embedded" id="subEmbList"></div>' +
      '</section>' +
      '<section class="sub-sec"><div class="sub-sec-t">Download from OpenSubtitles</div>' +
        (c0.key ? '' : '<div class="sub-note">Add your free OpenSubtitles API key in <a href="#" id="subOpenSettings">Settings ▸ Subtitles</a> to search and download here.</div>') +
        '<form class="sub-search" id="subSearchForm"><input type="search" id="subQ" placeholder="Title, e.g. Special Ops Lioness" autocomplete="off">' +
          '<input type="number" id="subSe" min="0" max="99" placeholder="S" title="Season (optional)"><input type="number" id="subEp" min="0" max="999" placeholder="E" title="Episode (optional)">' +
          '<select id="subLang" title="Language">' + SUB_LANGS.map(l => '<option value="' + l[0] + '">' + l[1] + '</option>').join('') + '</select>' +
          '<button type="submit" class="primary" id="subSearch">Search</button></form>' +
        (hasPath ? '<label class="sub-save"><input type="checkbox" id="subSave"' + (c0.saveSidecar !== false ? ' checked' : '') + '> Save a copy next to the video (loads automatically next time)</label>' : '') +
        '<div class="sub-results" id="subResults"></div>' +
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
    const paint = () => {
      const ts = subTracks(i);
      const list = bd.querySelector('#subList');
      const anyOn = ts.some(t => t.showing);
      list.innerHTML = ts.length
        ? '<button type="button" class="sub-track' + (anyOn ? '' : ' on') + '" data-i="-1"><span class="sub-radio"></span><b>Off</b></button>' +
          ts.map(t => '<button type="button" class="sub-track' + (t.showing ? ' on' : '') + '" data-i="' + t.i + '"><span class="sub-radio"></span><b></b>' + (t.lang ? '<em>' + subEsc(t.lang) + '</em>' : '') + '</button>').join('')
        : '<div class="sub-empty">No subtitles yet — add some below.</div>';
      list.querySelectorAll('.sub-track[data-i] b').forEach((b) => { const k = +b.parentElement.dataset.i; if (k >= 0) { const t = ts.find(x => x.i === k); b.textContent = t ? t.label : ''; } });
      const at = subAudioTracks(i);
      const aud = bd.querySelector('#subAud');
      aud.innerHTML = at.length > 1
        ? at.map(t => '<button type="button" class="sub-track' + (t.on ? ' on' : '') + '" data-i="' + t.i + '"><span class="sub-radio"></span><b></b>' + (t.lang ? '<em>' + subEsc(t.lang) + '</em>' : '') + '</button>').join('')
        : '<div class="sub-empty">' + (at.length ? 'One audio track.' : 'Single audio track (or the container hides them).') + '</div>';
      aud.querySelectorAll('.sub-track b').forEach((b, j) => { b.textContent = at[j].label; });
    };
    paint();
    bd.querySelector('#subList').addEventListener('click', (e) => {
      const b = e.target.closest('.sub-track');
      if (!b) return;
      subSetTrack(i, +b.dataset.i);
      paint();
    });
    bd.querySelector('#subAud').addEventListener('click', (e) => {
      const b = e.target.closest('.sub-track');
      if (!b) return;
      subAudioSet(i, +b.dataset.i);
      paint();
    });
    bd.querySelector('#subPick').addEventListener('click', async () => {
      const r = await window.deck.subsPick();
      if (r && r.ok) { const ok = await subAttachFile(i, r.file); echo(ok); paint(); }
    });
    bd.querySelector('#subAuto').addEventListener('click', async () => {
      status('Looking next to the video…');
      const ok = await subAuto(i);
      if (ok) errorLine.textContent = 'Sidecar subtitles attached.';
      else if (subAutoNote === 'blob') errorLine.textContent = 'Deck does not know where this file lives — open it with File, then try again.';
      else if (subAutoNote === 'none') errorLine.textContent = 'No .srt/.vtt next to this video.';
      else if (subAutoNote && subAutoNote.indexOf('unmatched:') === 0) errorLine.textContent = 'Found ' + subAutoNote.slice(10) + ' .srt/.vtt in the folder but none match this video — rename to match, or use From a file.';
      else if (subAutoNote && subAutoNote.indexOf('attached:') !== 0) errorLine.textContent = 'Sidecar lookup failed: ' + String(subAutoNote).slice(0, 90);
      echo(ok);
      paint();
    });
    // Embedded: list the tracks; a single text track is used straight away.
    bd.querySelector('#subEmbed').addEventListener('click', async () => {
      const box = bd.querySelector('#subEmbList');
      if (!window.deck || !window.deck.subsEmbeddedList || !tgt) { const ok = await subEmbedTrack(i); echo(ok); paint(); return; }
      status('Reading the tracks inside the file…');
      const r = await window.deck.subsEmbeddedList(tgt.url, tgt.alt);
      if (!r || !r.ok) {
        const e = (r && r.error) || 'failed';
        status(e === 'no-ffmpeg' ? 'ffmpeg is not installed (or not on PATH) — install it from ffmpeg.org and restart Deck.' : e === 'no-path' ? 'Deck does not know where this file lives — open it with File.' : 'Could not read the file: ' + String(e).slice(0, 90), 'err');
        return;
      }
      if (!r.streams.length) { status('This file has no embedded subtitle tracks. Try OpenSubtitles below.', 'err'); box.innerHTML = ''; return; }
      const text = r.streams.filter(x => x.text);
      if (r.streams.length === 1 && text.length === 1) { box.innerHTML = ''; status('Extracting…'); const ok = await subEmbedTrack(i, text[0].mapIndex); echo(ok); paint(); return; }
      box.innerHTML = r.streams.map(x => '<div class="sub-row' + (x.text ? '' : ' off') + '"><span class="sub-row-main"><b>Track ' + (x.mapIndex + 1) + (x.title ? ' · ' + subEsc(x.title) : '') + '</b><em>' + subEsc([x.lang, x.codec].filter(Boolean).join(' · ')) + '</em></span>' +
        (x.text ? '<button type="button" data-m="' + x.mapIndex + '">Use</button>' : '<span class="sub-tag" title="Picture-based subtitles (PGS / DVD) cannot be turned into text">image</span>') + '</div>').join('');
      status(text.length ? 'Pick a track.' : 'Only picture-based tracks here (PGS / DVD) — they cannot be shown as text. Try OpenSubtitles below.', text.length ? '' : 'err');
    });
    bd.querySelector('#subEmbList').addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-m]');
      if (!b) return;
      b.disabled = true; status('Extracting…');
      const ok = await subEmbedTrack(i, +b.dataset.m);
      b.disabled = false; echo(ok); paint();
    });
    const results = bd.querySelector('#subResults');
    let found = [];
    const runSearch = async () => {
      const c = subCfg();
      if (!c.key) { status('Add your OpenSubtitles API key in Settings ▸ Subtitles first.', 'err'); return; }
      const q = bd.querySelector('#subQ').value.trim();
      if (!q) { status('Type a title to search.', 'err'); return; }
      const lang = bd.querySelector('#subLang').value || 'en';
      const se = bd.querySelector('#subSe').value, ep = bd.querySelector('#subEp').value;
      if (c.lang !== lang) { c.lang = lang; subSaveCfg(c); }
      results.innerHTML = '<div class="sub-empty">Searching…</div>';
      status('');
      const r = await subSearch(q, lang, se !== '' ? +se : null, ep !== '' ? +ep : null);
      if (!r.ok) {
        results.innerHTML = '';
        status(r.error === 'need-key' ? 'Add your OpenSubtitles API key in Settings ▸ Subtitles first.' : r.error === 'bad-key' ? 'OpenSubtitles rejected the API key (401) — check Settings ▸ Subtitles.' : 'Search failed: ' + r.error, 'err');
        return;
      }
      found = r.items;
      if (!found.length) { results.innerHTML = '<div class="sub-empty">Nothing found. Try fewer words, or clear the season / episode.</div>'; return; }
      results.innerHTML = found.map((it, k) => '<div class="sub-row" data-k="' + k + '"><span class="sub-row-main"><b></b><em>' +
        subEsc(String(it.lang).toUpperCase()) + ' · ' + Number(it.downloads || 0).toLocaleString() + ' downloads' + (it.fps ? ' · ' + it.fps + ' fps' : '') + '</em></span>' +
        (it.exact ? '<span class="sub-tag good" title="Made for this exact file">exact</span>' : '') + (it.trusted ? '<span class="sub-tag" title="Trusted uploader">trusted</span>' : '') +
        (it.hi ? '<span class="sub-tag" title="Hearing impaired (sound descriptions)">HI</span>' : '') + (it.machine ? '<span class="sub-tag warn" title="Machine translated">MT</span>' : '') +
        '<button type="button" class="sub-dl" data-k="' + k + '">' + ic('download') + '<span>Use</span></button></div>').join('');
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
    const openSet = bd.querySelector('#subOpenSettings');
    if (openSet) openSet.addEventListener('click', (e) => {
      e.preventDefault();
      bd.remove();
      try { settingsBtn.click(); setTimeout(() => { const k = document.getElementById('setSubsKey'); if (k) { k.scrollIntoView({ block: 'center' }); k.focus(); } }, 250); } catch (err) {}
    });
    bd.querySelector('#subClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#subX').addEventListener('click', () => bd.remove());
    // Key set and nothing attached yet: search straight away.
    if (c0.key && !subTracks(i).length && guess.q) runSearch();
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
        const mk = (t, title, fn) => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = t; b.title = title;
          b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
          const full = bar.querySelector('button[title="Fullscreen"]');
          bar.insertBefore(b, full || null);
          return b;
        };
        mk('CC', 'Subtitles for this video (sidecar / file / search)', () => {
          let si = -1;
          for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && screens[k].contains(v)) { si = k; break; }
          if (si < 0) return;
          const cur = activeSlot;
          try {
            if (subTracks(si).some(t => t.showing)) { subSetTrack(si, -1); errorLine.textContent = 'Subtitles off.'; }
            else if (!subTracks(si).length) subAuto(si).then(ok => { if (!ok) subOpen(); });
            else subSetTrack(si, 0);
          } catch (e) {}
          void cur;
        });
        mk('AUD', 'Audio track', () => {
          let si = -1;
          for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && screens[k].contains(v)) { si = k; break; }
          if (si < 0) return;
          const at = subAudioTracks(si);
          if (at.length < 2) { errorLine.textContent = 'Single audio track (or the container hides them).'; return; }
          subAudioSet(si, (at.findIndex(t => t.on) + 1) % at.length);
        });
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
