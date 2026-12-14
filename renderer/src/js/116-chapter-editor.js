  // ═══ Chapter editor for local files ═══
  // Chapters live in a <video>.chapters.json sidecar (imported once from a
  // recording .markers.json when present). Create / rename / delete / seek,
  // save back to disk, apply to the live player, export .txt + ffmetadata.
  function chEdTarget(i) {
    const s = slots[i];
    if (!s || !s.url) return null;
    if (s.parsed && s.parsed.blobUrl && !s.parsed.file) return { url: s.url, alt: null, blob: true };
    return { url: s.url, alt: (s.parsed && s.parsed.file) || null, blob: false };
  }
  function chEdVideo(i) {
    try {
      const sc = screens[i];
      if (!sc) return null;
      return sc.querySelector('.nv-main') || sc.querySelector('video');
    } catch (e) { return null; }
  }
  function chEdApply(i, list) {
    const v = chEdVideo(i);
    if (!v) return false;
    try {
      if (typeof dmSetChapters === 'function') dmSetChapters(v, list);
      else v._chapters = (list || []).slice();
    } catch (e) { return false; }
    try {
      const s = slots[i];
      if (s && s.url && typeof dmSetMeta === 'function') dmSetMeta(s.url, { chapters: (list || []).slice() });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:28', e); }
    return true;
  }
  function chEdToText(list) {
    return (list || []).map(c => fmtTime(c.t || 0) + ' - ' + (c.title || 'Chapter')).join('\n');
  }
  function chEdToFFmeta(list) {
    const out = [';FFMETADATA1'];
    (list || []).forEach(c => {
      const t = Math.max(0, Math.round((+c.t || 0) * 1000));
      out.push('[CHAPTER]', 'TIMEBASE=1/1000', 'START=' + t, 'END=' + (t + 1), 'title=' + String(c.title || 'Chapter').replace(/\n/g, ' '));
    });
    return out.join('\n');
  }
  async function chEdSaveFile(name, ext, text) {
    try {
      if (!window.deck || !window.deck.saveRecording) { errorLine.textContent = 'Saving needs the Electron shell.'; return false; }
      const b64 = btoa(unescape(encodeURIComponent(String(text || ''))));
      const r = await window.deck.saveRecording({ data: b64, name, ext });
      if (r && r.ok) { errorLine.textContent = 'Exported: ' + (r.file || name + ext); return true; }
      errorLine.textContent = 'Export failed: ' + ((r && r.error) || 'unknown');
      return false;
    } catch (e) { errorLine.textContent = 'Export failed: ' + String((e && e.message) || e).slice(0, 80); return false; }
  }
  async function chEdOpen() {
    const i = activeSlot;
    const tgt = chEdTarget(i);
    if (!tgt) { errorLine.textContent = 'Nothing playing in slot ' + (i + 1) + '.'; return false; }
    if (tgt.blob) { errorLine.textContent = 'Chapters need the real file — reopen this video via folder / double-click, then edit chapters.'; return false; }
    if (!window.deck || !window.deck.chaptersRead) { errorLine.textContent = 'Chapter editing is unavailable in this build.'; return false; }
    let list = [], source = '';
    try {
      const r = await window.deck.chaptersRead(tgt.url, tgt.alt);
      if (r && r.ok) { list = r.chapters || []; source = r.imported ? 'imported from recording markers — save to keep' : (r.source || 'sidecar'); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:62', e); }
    const s = slots[i];
    const name = (s && s.label) || 'video';
    const bd = msModal('chEdModal', '<h2>Chapters — ' + '</h2>' +
      '<p class="hint" id="chEdSrc"></p>' +
      '<div class="ev-list" id="chEdList"></div>' +
      '<div class="row" style="gap:6px"><button type="button" id="chEdAdd">+ At current time</button>' +
      '<button type="button" id="chEdExportTxt">Export .txt</button>' +
      '<button type="button" id="chEdExportFf">Export ffmetadata</button></div>' +
      '<div class="actions"><button type="button" class="primary" id="chEdSave">Save</button><button type="button" id="chEdClose">Done</button></div>', 'ms-modal');
    try { bd.querySelector('h2').textContent = 'Chapters — ' + String(name).slice(0, 50); } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:72', e); }
    const srcEl = bd.querySelector('#chEdSrc');
    const box = bd.querySelector('#chEdList');
    const paintSrc = () => {
      try { srcEl.textContent = list.length ? (list.length + ' chapter' + (list.length === 1 ? '' : 's') + (source ? ' · ' + source : '')) : 'No chapters yet — add one at the current time.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:76', e); }
    };
    const paint = () => {
      box.innerHTML = '';
      list.forEach((c, j) => {
        const row = document.createElement('div');
        row.className = 'nch-row lk-row';
        row.tabIndex = 0;
        row.dataset.j = String(j);
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.title = 'Seek here';
        tb.textContent = fmtTime(c.t || 0);
        tb.addEventListener('click', (e) => { e.stopPropagation(); try { deckSeekSlot(i, +c.t || 0); } catch (err) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:89', err); } });
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = c.title || '';
        inp.placeholder = 'Chapter title';
        inp.setAttribute('aria-label', 'Chapter title');
        inp.addEventListener('change', () => { list[j].title = inp.value.slice(0, 120); });
        const del = document.createElement('button');
        del.type = 'button';
        del.title = 'Delete chapter';
        del.textContent = '×';
        del.addEventListener('click', (e) => { e.stopPropagation(); list.splice(j, 1); paint(); paintSrc(); });
        row.appendChild(tb); row.appendChild(inp); row.appendChild(del);
        box.appendChild(row);
      });
      paintSrc();
    };
    paint();
    try {
      deckListKeys(box, {
        itemSel: '.lk-row',
        onPick: (row) => { const c = list[+row.dataset.j]; if (c) { try { deckSeekSlot(i, +c.t || 0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:110', e); } } },
        onDelete: (row) => { list.splice(+row.dataset.j, 1); paint(); paintSrc(); const rows = box.querySelectorAll('.lk-row'); if (rows.length) rows[Math.min(+row.dataset.j, rows.length - 1)].focus(); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:113', e); }
    box.addEventListener('click', (e) => {
      const row = e.target.closest('.lk-row');
      if (!row || e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return;
      const c = list[+row.dataset.j];
      if (c) { try { deckSeekSlot(i, +c.t || 0); } catch (err) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:118', err); } }
    });
    bd.querySelector('#chEdAdd').addEventListener('click', () => {
      const v = chEdVideo(i);
      const t = v && isFinite(v.currentTime) ? Math.round(v.currentTime * 10) / 10 : 0;
      list.push({ t, title: 'Chapter ' + (list.length + 1) });
      list.sort((a, b) => a.t - b.t);
      paint();
      const rows = box.querySelectorAll('.lk-row');
      const at = list.findIndex(c => c.t === t);
      if (rows[at]) { rows[at].focus(); const inp = rows[at].querySelector('input'); if (inp) inp.select(); }
    });
    bd.querySelector('#chEdSave').addEventListener('click', async () => {
      try {
        const r = await window.deck.chaptersWrite(tgt.url, tgt.alt, list);
        if (!r || !r.ok) { errorLine.textContent = 'Save failed: ' + ((r && r.error) || 'unwritable'); return; }
        source = 'sidecar — saved just now';
        chEdApply(i, list);
        paintSrc();
        errorLine.textContent = 'Chapters saved (' + list.length + ') and applied to slot ' + (i + 1) + '.';
      } catch (e) { errorLine.textContent = 'Save failed: ' + String((e && e.message) || e).slice(0, 80); }
    });
    bd.querySelector('#chEdExportTxt').addEventListener('click', () => chEdSaveFile(String(name).replace(/\.[^.]+$/, '') + '.chapters', '.txt', chEdToText(list)));
    bd.querySelector('#chEdExportFf').addEventListener('click', () => chEdSaveFile(String(name).replace(/\.[^.]+$/, '') + '.ffmetadata', '.txt', chEdToFFmeta(list)));
    bd.querySelector('#chEdClose').addEventListener('click', () => bd.remove());
    return true;
  }
  (function() {
    try {
      deckPaletteExtra.push({ label: 'Chapter editor for the active local file…', run: () => chEdOpen(), hay: 'chapter editor markers rename sidecar ffmetadata' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:148', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      chEdOpen: () => chEdOpen(),
      chEdToText: (l) => chEdToText(l),
      chEdToFFmeta: (l) => chEdToFFmeta(l)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('116-chapter-editor:156', e); }
