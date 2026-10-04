  // ═══ YouTube transcripts (videos only — livestreams have no track) ═══
  // Source chain: app transcript endpoint (direct → instance fallbacks), then
  // anything you paste (VTT/SRT/timestamped lines/plain text) stored per
  // video. Search box filters; every row seeks on click.
  const TR_KEY = 'deck_transcript_v1', TRC_KEY = 'deck_transcripts_custom_v1';
  function trCacheGet(vid) { try { const m = JSON.parse(localStorage.getItem(TR_KEY) || '{}') || {}; return m[vid] || null; } catch (e) { return null; } }
  // Long videos have thousands of caption lines: never head-truncate for the
  // cache — downsample evenly so the kept lines still span 0 → end (AI
  // chapters + search need full-video coverage, not just the first hour).
  function trDownsample(segs, cap) {
    try {
      const list = Array.isArray(segs) ? segs : [];
      cap = Math.max(100, cap | 0 || 1500);
      if (list.length <= cap) return list;
      const out = [];
      for (let k = 0; k < cap; k++) out.push(list[Math.floor((k * list.length) / cap)]);
      return out;
    } catch (e) { return Array.isArray(segs) ? segs : []; }
  }
  function trCachePut(vid, obj) {
    try {
      const m = JSON.parse(localStorage.getItem(TR_KEY) || '{}') || {};
      if (obj && Array.isArray(obj.segments)) obj = Object.assign({}, obj, { segments: trDownsample(obj.segments, 1500) });
      if (obj && !obj.ts) obj.ts = Date.now();
      if (!obj) return;
      m[vid] = obj;
      const ks = Object.keys(m);
      // Full-span transcripts are big: keep the newest few so one long video
      // can't blow the localStorage quota for everything else.
      if (ks.length > 12) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 12).forEach(k => delete m[k]); }
      localStorage.setItem(TR_KEY, JSON.stringify(m));
    } catch (e) {}
  }
  function trCustomGet(vid) { try { const m = JSON.parse(localStorage.getItem(TRC_KEY) || '{}') || {}; return m[vid] || null; } catch (e) { return null; } }
  function trParseText(raw) {
    const segs = [];
    try {
      const text = String(raw || '').replace(/\r\n?/g, '\n');
      const tss = (t) => {
        const m = String(t).match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/);
        if (!m) return null;
        return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]);
      };
      const clean = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const lines = text.split('\n').map(x => x.trim());
      let cur = null;
      const flush = () => {
        if (cur && cur.buf.length) {
          const joined = clean(cur.buf.join(' '));
          if (joined && joined.toUpperCase() !== 'WEBVTT' && !/^NOTE($|\s)/i.test(joined)) segs.push({ t: cur.t, d: 0, text: joined.slice(0, 300) });
        }
        cur = null;
      };
      lines.forEach(line => {
        if (!line || line.toUpperCase() === 'WEBVTT' || /^NOTE($|\s)/i.test(line)) return;
        const arrow = line.match(/(\S+)\s*-->\s*(\S+)/);
        if (arrow && tss(arrow[1]) != null) { flush(); cur = { t: tss(arrow[1]), buf: [] }; return; }
        const lm = line.match(/^\[?\(?(((?:\d+:)?\d{1,2}:\d{1,2})(?:[.,]\d{1,3})?)\]?\)?\s*[-–:]?\s*(.*)$/);
        if (lm && tss(lm[1]) != null) { flush(); cur = { t: tss(lm[1]), buf: lm[3] ? [lm[3]] : [] }; return; }
        if (cur) cur.buf.push(line);
        else segs.push({ t: -1, d: 0, text: clean(line).slice(0, 300) });
      });
      flush();
    } catch (e) {}
    return segs;
  }
  async function transcriptGet(vid, lang) {
    try {
      const custom = trCustomGet(vid);
      if (custom && custom.segments && custom.segments.length) return { ok: true, pasted: true, segments: custom.segments, lang: custom.lang || '' };
      const hit = trCacheGet(vid);
      if (hit && hit.segments && hit.segments.length && Date.now() - (hit.ts || 0) < 7 * 24 * 3600 * 1000) return { ok: true, cached: true, segments: hit.segments, lang: hit.lang || '', auto: !!hit.auto };
      if (!window.deck || !window.deck.ytTranscript) return { ok: false, error: 'Restart Deck for transcripts.' };
      const r = await window.deck.ytTranscript({ videoId: vid, lang: lang || 'en' });
      if (r && r.ok && r.segments && r.segments.length) {
        trCachePut(vid, { segments: r.segments, lang: r.lang || '', auto: !!r.auto, ts: Date.now() });
        return { ok: true, segments: r.segments, lang: r.lang || '', auto: !!r.auto, via: r.via || 'youtube' };
      }
      return r || { ok: false, error: 'failed' };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  }
  function transcriptVidFor(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.parsed || s.parsed.kind !== 'youtube' || !s.parsed.id) { errorLine.textContent = 'Transcripts work on YouTube videos (active slot).'; return null; }
      try { if (typeof liveStatus !== 'undefined' && liveStatus[s.url] === 'on') { errorLine.textContent = 'Livestreams have no transcript track.'; return null; } } catch (e) {}
      return { i, vid: s.parsed.id, label: s.label || s.url };
    } catch (e) { return null; }
  }
  async function transcriptOpen(i) {
    try {
      const t = transcriptVidFor(i);
      if (!t) return false;
      errorLine.textContent = 'Loading transcript…';
      const r = await transcriptGet(t.vid);
      if (!r.ok) {
        const why = r.error === 'live' ? 'Livestreams have no transcript track.'
          : r.error === 'no-captions' ? 'No captions on this video — paste one below.'
          : r.error === 'limited' || r.limited ? 'YouTube is rate-limiting Deck — paste a transcript instead.'
          : 'Transcript unavailable (' + (r.error || 'empty') + ') — paste one below.';
        errorLine.textContent = why;
        transcriptPaste(t.i, t.vid, why);
        return false;
      }
      errorLine.textContent = '';
      deckTranscriptShow(t, r.segments, r);
      return true;
    } catch (e) { return false; }
  }
  // Shared transcript body for the modal AND the pop-out panel window:
  // same lines, same search, same click-to-seek. In a panel the seek is
  // forwarded to the main window (deckSeekSlot wrapper in 52).
  function transcriptDocHtml(t, segs, r, isPanel) {
    const title = (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel('https://www.youtube.com/watch?v=' + t.vid, String(t.label).slice(0, 50)); } catch (e) {} return String(t.label).slice(0, 50); })();
    return '<h2>Transcript · ' + escHtml(title) + '</h2>' +
      '<p class="hint">' + segs.length + ' lines' + (r.auto ? ' (auto-captions)' : '') + (r.via && r.via !== 'youtube' ? ' via ' + escHtml(r.via) : '') + (r.pasted ? ' (pasted)' : '') + ' — click a time to jump.</p>' +
      '<input type="text" id="trQ" placeholder="Search within transcript…" style="width:100%;box-sizing:border-box;margin:6px 0;padding:6px 8px;">' +
      '<div class="ev-list" id="trList" style="max-height:46vh;overflow:auto;"></div>' +
      '<div class="actions"><button type="button" id="trPaste">Paste transcript</button><button type="button" id="trCopy">Copy all</button>' +
      (isPanel ? '' : '<button type="button" id="trPop">Pop out</button><button type="button" class="primary" id="trClose">Done</button>') + '</div>';
  }
  function transcriptWire(bd, t, segs) {
    const paint = (q) => {
      const qq = String(q || '').trim().toLowerCase();
      const hits = qq ? segs.map((s2, j) => ({ s: s2, j })).filter(x => x.s.text.toLowerCase().indexOf(qq) >= 0) : segs.map((s2, j) => ({ s: s2, j }));
      bd.querySelector('#trList').innerHTML = hits.length ? hits.slice(0, 300).map(x =>
        '<div class="nch-row" data-j="' + x.j + '"><button type="button" data-a="seek" title="Jump here">' + (x.s.t >= 0 ? escHtml(fmtTime(x.s.t)) : '—') + '</button><span class="lp-m"></span></div>'
      ).join('') : '<div class="ms-empty">No lines match.</div>';
      bd.querySelectorAll('#trList .nch-row .lp-m').forEach(el => {
        el.textContent = segs[+el.closest('.nch-row').dataset.j].text;
      });
      bd._hits = hits;
    };
    paint('');
    const q = bd.querySelector('#trQ');
    if (q) {
      q.addEventListener('input', (e) => paint(e.target.value));
      setTimeout(() => { try { q.focus(); } catch (e) {} }, 60);
    }
    const close = bd.querySelector('#trClose');
    if (close) close.addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
    const copy = bd.querySelector('#trCopy');
    if (copy) copy.addEventListener('click', () => {
      try {
        const all = segs.map(s2 => (s2.t >= 0 ? fmtTime(s2.t) + ' ' : '') + s2.text).join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(all);
        errorLine.textContent = 'Transcript copied (' + segs.length + ' lines).';
      } catch (e) {}
    });
    const paste = bd.querySelector('#trPaste');
    if (paste) paste.addEventListener('click', () => { try { if (bd.classList.contains('modal-backdrop')) bd.remove(); } catch (e) {} transcriptPaste(t.i, t.vid); });
    const pop = bd.querySelector('#trPop');
    if (pop) pop.addEventListener('click', () => {
      try {
        if (typeof deckOpenPanel === 'function') {
          Promise.resolve(deckOpenPanel('transcript', { slot: t.i })).then((ok) => {
            if (ok !== false) { try { bd.remove(); } catch (e) {} }
          }).catch(() => {});
          return;
        }
      } catch (e) {}
    });
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a="seek"]');
      if (!b) return;
      const s2 = segs[+b.closest('.nch-row').dataset.j];
      if (!s2 || s2.t < 0) return;
      try { deckSeekSlot(t.i, s2.t); } catch (err) {}
    });
  }
  function deckTranscriptShow(t, segs, r) {
    const bd = msModal('trModal', transcriptDocHtml(t, segs, r, false), 'ms-modal');
    transcriptWire(bd, t, segs);
    return true;
  }
  function transcriptPaste(i, vid, why) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      if (!vid) {
        const t = transcriptVidFor(i);
        if (!t) return false;
        i = t.i; vid = t.vid;
      }
      const bd = msModal('trPasteModal', '<h2>Paste transcript</h2>' +
        (why ? '<p class="hint">' + escHtml(why) + '</p>' : '') +
        '<p class="hint">VTT, SRT, "12:34 some text" lines, or plain paragraphs.</p>' +
        '<textarea id="trPasteText" rows="12" style="width:100%;box-sizing:border-box;"></textarea>' +
        '<div class="actions"><button type="button" class="primary" id="trPasteSave">Save</button><button type="button" id="trPasteCancel">Cancel</button></div>', 'ms-modal');
      bd.querySelector('#trPasteCancel').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      bd.querySelector('#trPasteSave').addEventListener('click', () => {
        const raw = bd.querySelector('#trPasteText').value;
        const segs = trParseText(raw);
        if (!segs.length) { errorLine.textContent = 'Nothing parseable in there.'; return; }
        try {
          const m = JSON.parse(localStorage.getItem(TRC_KEY) || '{}') || {};
          m[vid] = { segments: trDownsample(segs, 1500), ts: Date.now(), lang: '' };
          localStorage.setItem(TRC_KEY, JSON.stringify(m));
        } catch (e) {}
        try {
          const m2 = JSON.parse(localStorage.getItem(TR_KEY) || '{}') || {};
          delete m2[vid];
          localStorage.setItem(TR_KEY, JSON.stringify(m2));
        } catch (e) {}
        try { bd.remove(); } catch (e) {}
        errorLine.textContent = 'Transcript saved (' + segs.length + ' lines).';
        transcriptOpen(i);
      });
      return true;
    } catch (e) { return false; }
  }
  // ═══ File-watcher import → library ("New arrivals") ═══
  // Watched folders already feed the queue; this also files newcomers into a
  // playlist so they persist as library, not just queue.
  function arrivalsOn() { try { return localStorage.getItem('deck_watch_pl') !== '0'; } catch (e) { return true; } }
  try {
    const __watchTickArr = msWatchTick;
    msWatchTick = async function() {
      let before = null;
      try { before = new Set((typeof ytQueue !== 'undefined' && ytQueue ? ytQueue : []).map(q => q.url)); } catch (e) {}
      const r = await __watchTickArr.apply(this, arguments);
      try {
        if (arrivalsOn() && before) {
          const fresh = ytQueue.filter(q => !before.has(q.url)).map(q => ({ url: q.url, label: q.label || q.url }));
          if (fresh.length && typeof deckPlAddItems === 'function') {
            const n = deckPlAddItems('New arrivals', fresh);
            if (n) errorLine.textContent += ' Filed ' + n + ' into playlist "New arrivals".';
          }
        }
      } catch (e) {}
      return r;
    };
  } catch (e) {}
  // ═══ Recordings calendar ═══
  async function recCalOpen() {
    try {
      if (!window.deck || !window.deck.listRecordings) { errorLine.textContent = 'Restart Deck to browse recordings.'; return false; }
      errorLine.textContent = 'Listing recordings…';
      const r = await window.deck.listRecordings();
      if (!r || !r.ok) { errorLine.textContent = 'Recordings unavailable: ' + ((r && r.error) || '?'); return false; }
      errorLine.textContent = '';
      const files = r.files || [];
      const byDay = {};
      files.forEach(f => {
        const d = new Date(f.mtime);
        const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        (byDay[k] = byDay[k] || []).push(f);
      });
      const days = Object.keys(byDay).sort().reverse();
      const mb = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : Math.round(n / 1048576) + ' MB';
      const bd = msModal('recCalModal', '<h2>Recordings</h2><p class="hint">' + files.length + ' files · ' + escHtml(r.dir || '') + '</p>' +
        '<input type="text" id="recQ" placeholder="Search recordings…" style="width:100%;box-sizing:border-box;margin:6px 0;padding:6px 8px;">' +
        '<div class="ev-list" id="recList" style="max-height:46vh;overflow:auto;"></div>' +
        '<div class="actions"><button type="button" class="primary" id="recClose">Done</button></div>', 'ms-modal');
      const paint = (q) => {
        const qq = String(q || '').trim().toLowerCase();
        let html = '';
        days.forEach(k => {
          const list = byDay[k].filter(f => !qq || f.name.toLowerCase().indexOf(qq) >= 0);
          if (!list.length) return;
          html += '<div class="deck-cal-mon">' + k + ' · ' + list.length + '</div>' + list.map(f =>
            '<div class="nch-row" data-f="' + escHtml(f.name) + '"><span class="lp-m"></span><span class="tg-sp"></span>' +
            '<button type="button" data-a="play">Play</button><button type="button" data-a="reveal">Reveal</button></div>').join('');
        });
        bd.querySelector('#recList').innerHTML = html || '<div class="ms-empty">Nothing recorded yet.</div>';
        bd.querySelectorAll('#recList .nch-row .lp-m').forEach(el => {
          const nm = el.closest('.nch-row').dataset.f;
          const f = files.find(x => x.name === nm);
          el.textContent = nm + (f ? ' · ' + mb(f.size) : '');
        });
      };
      paint('');
      bd.querySelector('#recQ').addEventListener('input', (e) => paint(e.target.value));
      bd.querySelector('#recClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const nm = b.closest('.nch-row').dataset.f;
        if (b.dataset.a === 'reveal') {
          try { if (window.deck.revealRecording) window.deck.revealRecording((r.dir || '') + '/' + nm); } catch (err) {}
          return;
        }
        try {
          const full = (r.dir || '') + '/' + nm;
          const u = (typeof dirFileUrl === 'function') ? dirFileUrl(full) : ('file:///' + full.replace(/\\/g, '/'));
          try { bd.remove(); } catch (err) {}
          loadUrl(u, activeSlot);
        } catch (err) {}
      });
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Transcript for the active video…', run: () => transcriptOpen(activeSlot), hay: 'transcript captions subtitles search text' },
        { label: 'Paste a transcript for the active video…', run: () => transcriptPaste(activeSlot), hay: 'paste transcript vtt srt manual' },
        { label: 'New arrivals playlist: on / off', run: () => { const on = !arrivalsOn(); localStorage.setItem('deck_watch_pl', on ? '1' : '0'); errorLine.textContent = 'New arrivals playlist ' + (on ? 'on.' : 'off.'); }, hay: 'new arrivals playlist watched folder import' },
        { label: 'Recordings calendar…', run: () => recCalOpen(), hay: 'recordings calendar browse play reveal' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      transcriptGet: (vid, lang) => transcriptGet(vid, lang),
      transcriptOpen: (i) => transcriptOpen(typeof i === 'number' ? i : activeSlot),
      transcriptParse: (raw) => trParseText(raw),
      transcriptPasteSave: (vid, raw) => {
        const segs = trParseText(raw);
        if (!segs.length || !vid) return 0;
        try {
          const m = JSON.parse(localStorage.getItem(TRC_KEY) || '{}') || {};
          m[vid] = { segments: trDownsample(segs, 1500), ts: Date.now(), lang: '' };
          localStorage.setItem(TRC_KEY, JSON.stringify(m));
        } catch (e) {}
        return segs.length;
      },
      arrivals: (v) => { if (v !== undefined) localStorage.setItem('deck_watch_pl', v ? '1' : '0'); return arrivalsOn(); },
      recCal: () => recCalOpen()
    });
  } catch (e) {}
