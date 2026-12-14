  // ═══ Batch favorites ops ═══
  // Multi-select favorite chips, then tag, queue, playlist or delete them in
  // one pass. Selection is by canonical URL so re-renders (live badges,
  // avatars) never lose it.
  const deckBatch = { on: false, sel: new Set() };
  const favoriteRange = window.DeckRangeSelection.create();
  function batchCanon(u) { try { return deckCanonUrl(u); } catch (e) { return String(u || ''); } }
  function batchItems() {
    try {
      return (favorites || []).filter(f => deckBatch.sel.has(batchCanon(f.url)));
    } catch (e) { return []; }
  }
  function batchBar() {
    let bar = document.getElementById('favBatchBar');
    if (bar) return bar;
    const label = document.querySelector('#favReel .reel-label');
    if (!label) return null;
    bar = document.createElement('span');
    bar.id = 'favBatchBar';
    bar.style.cssText = 'margin-left:8px;display:inline-flex;gap:4px;align-items:center;flex-wrap:wrap;';
    bar.innerHTML = '<button type="button" class="library-toggle" data-b="sel">Select</button>' +
      '<span data-bacts hidden><button type="button" class="library-toggle" data-b="tag">Tag…</button>' +
      '<button type="button" class="library-toggle" data-b="queue">Queue</button>' +
      '<button type="button" class="library-toggle" data-b="pl">Playlist…</button>' +
      '<button type="button" class="library-toggle" data-b="del">Delete…</button>' +
      '<span class="hint" data-bcount style="margin:0"></span></span>';
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-b]');
      if (!b) return;
      e.stopPropagation();
      const act = b.dataset.b;
      if (act === 'sel') batchToggleMode();
      else if (act === 'tag') batchTag();
      else if (act === 'queue') batchQueue(b);
      else if (act === 'pl') batchPlaylist();
      else if (act === 'del') batchDelete();
    });
    label.appendChild(bar);
    return bar;
  }
  function batchToggleMode(force) {
    deckBatch.on = typeof force === 'boolean' ? force : !deckBatch.on;
    if (!deckBatch.on) { deckBatch.sel.clear(); favoriteRange.reset(); }
    try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:44', e); }
  }
  function batchPaint() {
    try {
      if (!deckBatch.sel.size) favoriteRange.reset();
      const bar = batchBar();
      if (!bar) return;
      const acts = bar.querySelector('[data-bacts]');
      if (acts) acts.hidden = !deckBatch.on;
      const selBtn = bar.querySelector('[data-b="sel"]');
      if (selBtn) selBtn.classList.toggle('active', deckBatch.on);
      const c = bar.querySelector('[data-bcount]');
      if (c) c.textContent = deckBatch.on ? deckBatch.sel.size + ' selected' : '';
      const chips = document.querySelectorAll('#favChips .chip');
      chips.forEach((chip) => {
        const url = chip.dataset.url;
        if (!url) return;
        let cb = chip.querySelector('.batch-sel');
        if (deckBatch.on && !cb) {
          cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.className = 'batch-sel';
          cb.title = 'Select for batch ops';
          cb.addEventListener('click', (e) => {
            e.stopPropagation();
            const keys = [...document.querySelectorAll('#favChips .batch-sel')].filter(window.DeckRangeSelection.visible).map(n => batchCanon(n.closest('.chip').dataset.url));
            deckBatch.sel = favoriteRange.apply(keys, deckBatch.sel, batchCanon(url), cb.checked, e.shiftKey).selected;
            batchPaint();
          });
          cb.addEventListener('change', () => {
            const k = batchCanon(url);
            if (cb.checked) deckBatch.sel.add(k); else deckBatch.sel.delete(k);
            batchPaint();
          });
          chip.insertBefore(cb, chip.firstChild);
        } else if (!deckBatch.on && cb) cb.remove();
        if (cb) cb.checked = deckBatch.sel.has(batchCanon(url));
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:82', e); }
  }
  try {
    const __rfBatch = renderFavorites;
    renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return; const r = __rfBatch.apply(this, arguments); try { batchBar(); batchPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:86', e); } return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:87', e); }
  setTimeout(() => { try { batchBar(); batchPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:88', e); } }, 1200);
  async function batchNeedSel() {
    const items = batchItems();
    if (!items.length) errorLine.textContent = 'Select favorites first (FAVORITES → Select, then tick chips).';
    return items;
  }
  async function batchTag() {
    const items = await batchNeedSel();
    if (!items.length) return false;
    const v = await askText('Add #tags to ' + items.length + ' favorite' + (items.length === 1 ? '' : 's'), '');
    if (v == null) return false;
    const tags = String(v).split(/[\s,]+/).map(t => t.replace(/^#/, '').toLowerCase().replace(/[^a-z0-9_-]/g, '')).filter(Boolean).filter((t, j, a) => a.indexOf(t) === j).slice(0, 8);
    if (!tags.length) { errorLine.textContent = 'No usable tags typed.'; return false; }
    items.forEach((f) => {
      try {
        const cur = Array.isArray(f.tags) ? f.tags.map(String) : [];
        tags.forEach(t => { if (cur.indexOf(t) < 0) cur.push(t); });
        f.tags = cur;
        if (typeof getNote === 'function' && typeof setNote === 'function') {
          const note = String(getNote(f.url) || '');
          const add = tags.filter(t => new RegExp('#' + t + '(?![a-z0-9_-])', 'i').test(note) === false).map(t => '#' + t).join(' ');
          if (add) setNote(f.url, (note + ' ' + add).trim());
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:111', e); }
    });
    try { saveFavorites(); renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:113', e); }
    errorLine.textContent = 'Tagged ' + items.length + ' favorite' + (items.length === 1 ? '' : 's') + ' #' + tags.join(' #') + '.';
    return true;
  }
  function batchQueue(anchor) {
    const items = batchItems();
    if (!items.length) { errorLine.textContent = 'Select favorites first (FAVORITES → Select, then tick chips).'; return false; }
    if (anchor && typeof deckAddManyMenuOpen === 'function') {
      deckAddManyMenuOpen(anchor, items.map(f => ({ url: f.url, label: f.label })), { emptyText: 'Select favorites first (FAVORITES → Select, then tick chips).' });
      return true;
    }
    let res = [];
    try { res = items.map(f => deckQueueAddItem(f.url, f.label)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:121', e); }
    try { deckQueueReport(res, ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:122', e); }
    return true;
  }
  async function batchPlaylist() {
    const items = batchItems();
    if (!items.length) { errorLine.textContent = 'Select favorites first (FAVORITES → Select, then tick chips).'; return false; }
    const name = await askText('Playlist name', 'Batch ' + deckDate(new Date()));
    if (!name) return false;
    let n = 0;
    try { n = deckPlAddItems(String(name).slice(0, 60), items.map(f => ({ url: f.url, label: f.label || f.url }))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:131', e); }
    errorLine.textContent = n ? ('Added ' + n + ' to playlist “' + name.slice(0, 40) + '”.') : 'Already in that playlist.';
    return true;
  }
  async function batchDelete() {
    const items = batchItems();
    if (!items.length) { errorLine.textContent = 'Select favorites first (FAVORITES → Select, then tick chips).'; return false; }
    if (!(await deckConfirm('Delete ' + items.length + ' favorite' + (items.length === 1 ? '' : 's') + '?', 'They leave your favorites, groups and tags.', 'Delete'))) return false;
    const kill = new Set(items.map(f => batchCanon(f.url)));
    try {
      favorites = favorites.filter(f => !kill.has(batchCanon(f.url)));
      saveFavorites(); renderFavorites(); renderChips();
      try { refreshLiveBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:143', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:144', e); }
    deckBatch.sel.clear();
    try { batchPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:146', e); }
    errorLine.textContent = 'Deleted ' + items.length + ' favorite' + (items.length === 1 ? '' : 's') + '.';
    return true;
  }
  (function() {
    try {
      deckPaletteExtra.push({ label: 'Batch favorites: select mode on / off…', run: () => batchToggleMode(), hay: 'batch select favorites multi tag delete' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:153', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      batchMode: (v) => { if (v !== undefined) batchToggleMode(!!v); return deckBatch.on; },
      batchSel: (urls) => {
        deckBatch.on = true;
        deckBatch.sel = new Set((urls || []).map(batchCanon));
        try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:161', e); }
        return batchItems().length;
      },
      batchSelected: () => batchItems().map(f => f.url),
      batchTag: (tags) => {
        const items = batchItems();
        const list = (Array.isArray(tags) ? tags : []).map(t => String(t).toLowerCase().replace(/[^a-z0-9_-]/g, '')).filter(Boolean);
        items.forEach(f => {
          const c = Array.isArray(f.tags) ? f.tags : (f.tags = []);
          list.forEach(t => { if (c.indexOf(t) < 0) c.push(t); });
          try {
            if (typeof getNote === 'function' && typeof setNote === 'function') {
              const note = String(getNote(f.url) || '');
              const add = list.filter(t => new RegExp('#' + t + '(?![a-z0-9_-])', 'i').test(note) === false).map(t => '#' + t).join(' ');
              if (add) setNote(f.url, (note + ' ' + add).trim());
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:177', e); }
        });
        try { saveFavorites(); renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:179', e); }
        return items.length;
      },
      batchDeleteNow: () => {
        const items = batchItems();
        const kill = new Set(items.map(f => batchCanon(f.url)));
        favorites = favorites.filter(f => !kill.has(batchCanon(f.url)));
        try { saveFavorites(); renderFavorites(); renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:186', e); }
        deckBatch.sel.clear();
        return items.length;
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('78-batch-fav:191', e); }
