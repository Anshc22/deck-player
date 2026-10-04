  // ═══ Subtitles + multi-audio for native players ═══
  // Sidecar auto-load (.srt/.vtt next to a local file, via subs-siblings),
  // manual subtitle picker, OpenSubtitles search (user API key; download needs
  // their login), and an audio-track picker where the container exposes
  // tracks. CC / AUD buttons join the native bar; full dialog in the palette.
  const SUB_KEY = 'deck_subs_v1';
  function subCfg() {
    try { return Object.assign({ auto: true, key: '', user: '', pass: '' }, JSON.parse(localStorage.getItem(SUB_KEY) || '{}')); } catch (e) { return { auto: true, key: '', user: '', pass: '' }; }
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
      try {
        (v._deckSubUrls || []).forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
        v._deckSubUrls = [];
      } catch (e) {}
      const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      try { v._deckSubUrls.push(url); } catch (e) {}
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
  async function subEmbedTrack(i) {
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Nothing playing in slot ' + (i + 1) + '.'; return false; }
    const tgt = subLookupTarget(i);
    if (!tgt || tgt.blob) { errorLine.textContent = 'Embedded lookup needs the real file — reopen this video via folder / double-click, then Extract embedded.'; return false; }
    if (!window.deck || !window.deck.subsEmbedded) { errorLine.textContent = 'Embedded extraction is unavailable in this build.'; return false; }
    errorLine.textContent = 'Probing embedded subtitles…';
    try {
      const r = await window.deck.subsEmbedded(tgt.url, tgt.alt);
      if (r && r.ok) {
        const label = ('Embedded' + (r.lang ? ' [' + r.lang + ']' : '') + (r.title ? ' ' + r.title : '')).slice(0, 60);
        const ok = subAttachText(i, r.text, label, r.lang || 'en', false);
        if (ok && r.count > 1) errorLine.textContent += ' (' + r.count + ' embedded tracks; stream 1 shown.)';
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
  // OpenSubtitles search URL (key in Settings; download needs their login).
  function subSearchUrl(q) {
    return 'https://api.opensubtitles.com/api/v1/subtitles?query=' + encodeURIComponent(String(q || '').slice(0, 80)) + '&languages=en';
  }
  async function subSearch(q) {
    const c = subCfg();
    if (!c.key) return { ok: false, error: 'need-key' };
    try {
      // The v1 API requires the key as an Api-Key header (never a query param).
      // Cold-start connections can drop the first attempt: retry once on a
      // network-level failure (no HTTP status at all).
      const headers = { 'Api-Key': String(c.key).trim(), 'Content-Type': 'application/json' };
      let r = null, attempt = 0;
      while (attempt < 2) {
        attempt++;
        try {
          r = await window.deck.fetchJson(subSearchUrl(q), headers);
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
      const items = ((d && d.data) || []).slice(0, 20).map(x => ({
        name: (x.attributes && (x.attributes.release || (x.attributes.files || []).map(f => f.file_name).join(', '))) || 'subtitle',
        lang: ((x.attributes && x.attributes.language) || 'en'),
        downloads: (x.attributes && x.attributes.download_count) || 0,
        id: x.id
      }));
      return { ok: true, items };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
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
  function subOpen() {
    const i = activeSlot, s = slots[i];
    const bd = msModal('subModal', '<h2>Subtitles & audio — slot ' + (i + 1) + '</h2>' +
      '<div class="menu-group-label">Subtitles</div><div class="ev-list" id="subList"></div>' +
      '<div class="row" style="gap:6px"><button type="button" id="subPick">Choose file…</button><button type="button" id="subAuto">Auto-load sidecar</button><button type="button" id="subEmbed">Extract embedded</button><button type="button" id="subSearch">Search OpenSubtitles…</button></div>' +
      '<div class="ev-list" id="subResults" style="margin-top:6px"></div>' +
      '<div class="menu-group-label">Audio tracks</div><div class="ev-list" id="subAud"></div>' +
      '<div class="actions"><button type="button" class="primary" id="subClose">Done</button></div>', 'ms-modal');
    const paint = () => {
      const ts = subTracks(i);
      bd.querySelector('#subList').innerHTML = ts.length ? ts.map(t => '<div class="nch-row" data-i="' + t.i + '"><b></b><em class="lp-s">' + (t.lang || '') + '</em><span class="tg-sp"></span><button type="button" data-a="on">' + (t.showing ? 'Showing ✓' : 'Show') + '</button><button type="button" data-a="off">Hide</button></div>').join('') : '<div class="ms-empty">None attached. Auto-load finds .srt/.vtt next to the video. MKV-embedded tracks need Extract embedded (ffmpeg).</div>';
      bd.querySelectorAll('#subList .nch-row b').forEach((b, j) => { b.textContent = ts[j].label; });
      const at = subAudioTracks(i);
      bd.querySelector('#subAud').innerHTML = at.length ? at.map(t => '<div class="nch-row" data-i="' + t.i + '"><b></b><em class="lp-s">' + (t.lang || '') + '</em><span class="tg-sp"></span><button type="button">' + (t.on ? 'On ✓' : 'Use') + '</button></div>').join('') : '<div class="ms-empty">Single audio track (or the container hides them).</div>';
      bd.querySelectorAll('#subAud .nch-row b').forEach((b, j) => { b.textContent = at[j].label; });
    };
    paint();
    bd.querySelector('#subList').addEventListener('click', (e) => {
      const row = e.target.closest('.nch-row'), b = e.target.closest('[data-a]');
      if (!row || !b) return;
      subSetTrack(i, b.dataset.a === 'on' ? +row.dataset.i : -1);
      if (b.dataset.a === 'off') subSetTrack(i, -1);
      paint();
    });
    bd.querySelector('#subAud').addEventListener('click', (e) => {
      const row = e.target.closest('.nch-row');
      if (!row || e.target.tagName !== 'BUTTON') return;
      subAudioSet(i, +row.dataset.i);
      paint();
    });
    bd.querySelector('#subPick').addEventListener('click', async () => {
      const r = await window.deck.subsPick();
      if (r && r.ok) { await subAttachFile(i, r.file); paint(); }
    });
    bd.querySelector('#subAuto').addEventListener('click', async () => {
      const ok = await subAuto(i);
      if (ok) errorLine.textContent = 'Sidecar subtitles attached.';
      else if (subAutoNote === 'blob') errorLine.textContent = 'Sidecar needs the real file path — reopen this video via folder / double-click, then Auto-load sidecar.';
      else if (subAutoNote === 'none') errorLine.textContent = 'No .srt/.vtt next to this video.';
      else if (subAutoNote && subAutoNote.indexOf('unmatched:') === 0) errorLine.textContent = 'Found ' + subAutoNote.slice(10) + ' .srt/.vtt in the folder but none match this video — rename to match, or use Choose file….';
      else if (subAutoNote && subAutoNote.indexOf('attached:') !== 0) errorLine.textContent = 'Sidecar lookup failed: ' + String(subAutoNote).slice(0, 90);
      paint();
    });
    bd.querySelector('#subEmbed').addEventListener('click', async () => {
      await subEmbedTrack(i);
      paint();
    });
    bd.querySelector('#subSearch').addEventListener('click', async () => {
      const q = await askText('Search OpenSubtitles (needs an API key in Settings)', (s && s.label) || '');
      if (q == null) return;
      const box = bd.querySelector('#subResults');
      const r = await subSearch(q);
      if (!r.ok && r.error === 'need-key') { errorLine.textContent = 'OpenSubtitles needs an API key — Settings → Subtitles.'; return; }
      if (!r.ok && r.error === 'bad-key') { errorLine.textContent = 'OpenSubtitles rejected the API key (401) — check Settings → Subtitles.'; return; }
      if (!r.ok) { errorLine.textContent = 'Search failed: ' + r.error; return; }
      if (!r.items.length) {
        if (box) box.innerHTML = '<div class="ms-empty">No subtitles found.</div>';
        errorLine.textContent = 'No subtitles found.';
        return;
      }
      errorLine.textContent = r.items.length + ' subtitle(s) found — download needs an OpenSubtitles login; sidecar .srt files just work.';
      if (box) {
        box.innerHTML = r.items.slice(0, 8).map(it =>
          '<div class="nch-row"><b>' + subEsc(String(it.name).slice(0, 70)) + '</b><em class="lp-s">' + subEsc(it.lang || '') + '</em><span class="tg-sp"></span><span class="lp-s">' + (it.downloads || 0) + ' ⬇</span></div>'
        ).join('') + '<div class="ms-empty">To use one: grab it on opensubtitles.org (free login), place the .srt next to the video, then Auto-load sidecar.</div>';
      }
    });
    bd.querySelector('#subClose').addEventListener('click', () => bd.remove());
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
      const k = document.getElementById('setSubsKey');
      if (k) { k.value = ''; k.placeholder = subCfg().key ? 'saved (type to replace)' : 'optional'; }
    } catch (e) {}
  }
  function subSaveSettings() {
    try {
      const k = document.getElementById('setSubsKey');
      if (k && k.value) { const c = subCfg(); c.key = k.value.trim(); subSaveCfg(c); k.value = ''; }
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
      subSearchUrl: (q) => subSearchUrl(q),
      subAudio: (i) => subAudioTracks(i == null ? activeSlot : i),
      subAudioSet: (i, t) => subAudioSet(i, t),
      subOpen: () => { subOpen(); return true; }
    });
  } catch (e) {}
