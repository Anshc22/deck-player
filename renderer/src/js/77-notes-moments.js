  // ═══ Timestamped notes with frames + shareable moment links ═══
  // N drops a note at the current position of the active slot's video; the
  // frame showing right then is captured automatically (256px JPEG thumbnail
  // stored with the note). Click a note's time to jump back to it.
  // Moment links: any highlight / marker / note copies a shareable URL with
  // the timestamp stamped (?t=Ns, Twitch VODs get 1h2m3s).
  const TNOTE_KEY = 'deck_time_notes_v1';
  function tNoteAll() { try { return JSON.parse(localStorage.getItem(TNOTE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function tNoteKey(url) { try { return window.DeckTorrentIdentity?.key(url)||deckCanonUrl(url); } catch (e) { return String(url || ''); } }
  function tNoteSave(m) {
    try {
      let total = 0;
      Object.keys(m).forEach(k => { total += m[k].length; });
      if (total > 120) {
        const flat = [];
        Object.keys(m).forEach(k => m[k].forEach(n => flat.push({ k, ts: n.ts || 0 })));
        flat.sort((a, b) => a.ts - b.ts);
        flat.slice(0, total - 120).forEach(x => { m[x.k] = m[x.k].filter(n => n.ts !== x.ts); if (!m[x.k].length) delete m[x.k]; });
      }
      localStorage.setItem(TNOTE_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:21', e); }
  }
  function tNotePos(i) {
    try {
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && isFinite(v.currentTime)) return v.currentTime;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:27', e); }
    try { const s = slots[i]; if (s && typeof s.ytTime === 'number' && isFinite(s.ytTime)) return s.ytTime; } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:28', e); }
    try { if (typeof deckTwApiPos === 'function') { const p = deckTwApiPos(i); if (p != null && isFinite(p)) return p; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:29', e); }
    return 0;
  }
  // Small JPEG of what's on screen now (native frame first, else a slot
  // capture). Null when nothing capturable — the note still saves.
  async function tNoteFrame(i) {
    const W = 256;
    const shrink = (cv) => {
      const out = document.createElement('canvas');
      const r = cv.width / cv.height;
      out.width = W; out.height = Math.max(1, Math.round(W / r));
      out.getContext('2d').drawImage(cv, 0, 0, out.width, out.height);
      return out.toDataURL('image/jpeg', 0.6);
    };
    try {
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && v.videoWidth) {
        const cv = document.createElement('canvas');
        cv.width = v.videoWidth; cv.height = v.videoHeight;
        cv.getContext('2d').drawImage(v, 0, 0);
        return shrink(cv);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:51', e); }
    try {
      if (window.deck && window.deck.captureSlot) {
        const host = screens[i];
        const box = host ? (host.classList && host.classList.contains('screen') ? host : host.querySelector('.screen')) : null;
        const r = box ? box.getBoundingClientRect() : null;
        if (r && r.width > 4 && r.height > 4) {
          const shot = await window.deck.captureSlot({ x: r.left, y: r.top, width: r.width, height: r.height });
          if (shot && shot.ok && shot.dataUrl) {
            const img = new Image();
            await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = shot.dataUrl; });
            const cv = document.createElement('canvas');
            cv.width = img.naturalWidth || img.width; cv.height = img.naturalHeight || img.height;
            cv.getContext('2d').drawImage(img, 0, 0);
            return shrink(cv);
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:69', e); }
    return null;
  }
  async function tNoteAdd(i) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    const pos = tNotePos(i);
    let frame = null;
    try { frame = await tNoteFrame(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:78', e); }
    const text = await askText('Note at ' + fmtTime(pos) + (frame ? ' (frame attached)' : ''), '');
    if (text == null) return false;
    const m = tNoteAll();
    const k = tNoteKey(s.url);
    const list = m[k] || (m[k] = []);
    list.push({ t: Math.round(pos * 10) / 10, text: String(text).slice(0, 200), frame, url: s.url, label: String(s.label || '').slice(0, 80), ts: Date.now() });
    while (list.length > 50) list.shift();
    tNoteSave(m);
    errorLine.textContent = 'Note saved at ' + fmtTime(pos) + (frame ? ' with frame.' : ' (no frame capturable).');
    return true;
  }
  function tNoteSeekOrLoad(n) {
    for (let k = 0; k < MAX_SLOTS; k++) {
      if (slots[k] && slots[k].url === n.url) {
        try { deckSeekSlot(k, n.t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:93', e); }
        return true;
      }
    }
    try {
      loadUrl(n.url, activeSlot);
      setTimeout(() => { try { for (let k = 0; k < MAX_SLOTS; k++) if (slots[k] && slots[k].url === n.url) { deckSeekSlot(k, n.t); break; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:99', e); } }, 2600);
      return true;
    } catch (e) { return false; }
  }
  function tNoteCopy(text) {
    try {
      if (typeof deckCopyUrl === 'function') { deckCopyUrl(text); return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:106', e); }
    try { navigator.clipboard.writeText(text); errorLine.textContent = 'Moment link copied.'; return true; } catch (e) { return false; }
  }
  // Pure (tested): stamp seconds onto a shareable URL per platform.
  function deckMomentUrl(url, sec) {
    sec = Math.max(0, Math.floor(+sec || 0));
    try {
      const u = String(url || '');
      if (!u) return u;
      const join = u.indexOf('?') >= 0 ? '&' : '?';
      if (/twitch\.tv\/videos\/\d+/.test(u)) {
        const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
        return u + join + 't=' + (h ? h + 'h' : '') + (m ? m + 'm' : '') + s + 's';
      }
      return u + join + 't=' + sec + 's';
    } catch (e) { return url; }
  }
  function tNotesOpen() {
    const s = slots[activeSlot];
    const m = tNoteAll();
    const rows = s && s.url ? (m[tNoteKey(s.url)] || []).slice().sort((a, b) => a.t - b.t) : [];
    const bd = msModal('tnModal', '<h2>Notes — ' + (s ? '' : '(empty slot)') + '</h2><p class="hint">' + (s ? 'Click a time to jump back. N adds one here with the current frame.' : 'Load a video first.') + '</p><div class="ev-list" id="tnList"></div><div class="actions"><button type="button" class="primary" id="tnAdd">Add note (N)</button><button type="button" id="tnClose">Done</button></div>', 'ms-modal');
    let tnTitle = String((s && s.label) || ('Slot ' + (activeSlot + 1)));
    try { if (s && s.url && typeof deckFriendlyLabel === 'function') tnTitle = deckFriendlyLabel(s.url, s.label || tnTitle); } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:129', e); }
    bd.querySelector('h2').textContent = 'Notes — ' + tnTitle.slice(0, 50);
    const paint = () => {
      const list = (s && s.url ? (tNoteAll()[tNoteKey(s.url)] || []) : []).slice().sort((a, b) => a.t - b.t);
      bd.querySelector('#tnList').innerHTML = list.length ? list.map((n, j) =>
        '<div class="nch-row" data-j="' + j + '">' + (n.frame ? '<img loading="lazy" alt="" src="' + String(n.frame).replace(/"/g, '&quot;') + '" style="width:64px;height:36px;object-fit:cover;border-radius:4px;flex-shrink:0">' : '') +
        '<button type="button" data-a="seek" title="Jump here">' + fmtTime(n.t) + '</button><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="link" title="Copy shareable link with timestamp">⧉ link</button><button type="button" data-a="del">×</button></div>').join('')
        : '<div class="ms-empty">No notes on this video yet — press N.</div>';
      bd.querySelectorAll('.nch-row .lp-m').forEach((el, j) => { el.textContent = String(list[j].text || '(no text)'); });
      bd.querySelector('#tnList')._rows = list;
    };
    paint();
    bd.querySelector('#tnList').addEventListener('click', (e) => {
      const row = e.target.closest('.nch-row');
      const b = e.target.closest('[data-a]');
      if (!row || !b) return;
      const list = bd.querySelector('#tnList')._rows;
      const n = list[+row.dataset.j];
      if (!n) return;
      if (b.dataset.a === 'seek') { bd.remove(); tNoteSeekOrLoad(n); }
      else if (b.dataset.a === 'link') tNoteCopy(deckMomentUrl(n.url, n.t));
      else if (b.dataset.a === 'del') {
        const all = tNoteAll();
        all[tNoteKey(s.url)] = (all[tNoteKey(s.url)] || []).filter(x => x !== n);
        tNoteSave(all); paint();
      }
    });
    if (!s || !s.url) { bd.querySelector('#tnAdd').disabled = true; bd.querySelector('#tnAdd').title = 'Load a video first'; }
    bd.querySelector('#tnAdd').addEventListener('click', async () => { bd.remove(); await tNoteAdd(activeSlot); });
    bd.querySelector('#tnClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  // Moment links on highlight rows (appended after the original render).
  try {
    const __hlOpenMom = hlHiOpen;
    hlHiOpen = function() {
      const bd = __hlOpenMom.apply(this, arguments);
      try {
        bd.querySelectorAll('#hlHiList .lp-series-row').forEach((row) => {
          if (row.querySelector('[data-moment]')) return;
          const b = document.createElement('button');
          b.type = 'button'; b.dataset.moment = '1'; b.title = 'Copy shareable link with timestamp';
          b.textContent = '⧉ link';
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            const r = bd.querySelector('#hlHiList')._rows[+row.dataset.j];
            if (r && r.url) tNoteCopy(deckMomentUrl(r.url, r.pos || 0));
          });
          row.appendChild(b);
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:179', e); }
      return bd;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:182', e); }
  // Moment links on recording-marker rows (same treatment).
  try {
    const __showMarkersMom = deckShowMarkers;
    deckShowMarkers = function() {
      const r = __showMarkersMom.apply(this, arguments);
      try {
        document.querySelectorAll('.fx-modal-list .fx-row').forEach((row) => {
          if (row.querySelector('[data-moment]') || !row.textContent.match(/\d+:\d{2}/)) return;
          const b = document.createElement('button');
          b.type = 'button'; b.dataset.moment = '1'; b.title = 'Copy shareable link with timestamp';
          b.textContent = '⧉ link';
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            const m = String(row.textContent.match(/(\d+:\d{2}(?::\d{2})?)/) || [,'0:00'])[1];
            const parts = m.split(':').map(Number);
            const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
            const s = slots[activeSlot];
            if (s && s.url) tNoteCopy(deckMomentUrl(s.url, sec));
            else { try { navigator.clipboard.writeText(m); } catch (err) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:201', err); } }
          });
          row.appendChild(b);
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:205', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:208', e); }
  (function() {
    try {
      if (!DECK_SC.defs.some(x => x.id === 'time-note')) DECK_SC.defs.push({ id: 'time-note', label: 'Add timestamped note with frame', def: 'alt+n' });
      deckRebuildShortcutIndex();
      const __runTn = deckRunAction;
      deckRunAction = function(id) {
        if (id === 'time-note') { tNoteAdd(activeSlot); return true; }
        return __runTn.apply(this, arguments);
      };
      [
        { label: 'Add timestamped note with frame (Alt+N)…', run: () => tNoteAdd(activeSlot), hay: 'note timestamp frame memo' },
        { label: 'Timestamped notes for this video…', run: () => tNotesOpen(), hay: 'notes list timestamps frames' }
      ].forEach(x => deckPaletteExtra.push(x));
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#tnBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'tnBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Timestamped notes…'; b.addEventListener('click', () => tNotesOpen()); menu.appendChild(b);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:227', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      momentUrl: (u, s) => deckMomentUrl(u, s),
      noteAdd: (i) => tNoteAdd(i == null ? activeSlot : i),
      noteList: (u) => { const m = tNoteAll(); return (m[tNoteKey(u)] || []).map(n => ({ t: n.t, text: n.text, frame: !!n.frame })); },
      noteClear: (u) => { const m = tNoteAll(); delete m[tNoteKey(u)]; tNoteSave(m); return true; },
      notesOpen: () => { tNotesOpen(); return true; },
      notePos: (i) => tNotePos(i),
      noteKey: (u) => tNoteKey(u)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('77-notes-moments:239', e); }
