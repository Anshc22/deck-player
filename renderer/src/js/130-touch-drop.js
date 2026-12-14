  // ═══ Touch long-press drag + drop onto empty grid background ═══
  // HTML5 drag-and-drop never fires from touch, so touch users could never
  // drag favorites / queue / Up Next onto slots. A 450 ms press starts a
  // custom drag (ghost follows the finger); lifting over a slot performs the
  // same action a mouse drop would. Dropping onto the grid background (mouse
  // or touch) grows the layout with a fresh slot instead of needing one.
  const TD_ORDER = [1, 2, 4, 6, 9, 12, 16];
  function tdSource(el) {
    try {
      if (!el || !el.closest) return null;
      if (window.DeckDragControls.isControl(el)) return null;
      const chip = el.closest('.chip[data-url]');
      if (chip && chip.dataset.url) return { kind: 'fav', url: chip.dataset.url };
      const q = el.closest('.queue-item');
      if (q && q.dataset.url) return { kind: 'queue', url: q.dataset.url };
      const rel = el.closest('.rel-item');
      if (rel && rel.dataset.tipUrl) return { kind: 'rel', url: rel.dataset.tipUrl };
      const pl = el.closest('.pl-row');
      if (pl && pl.dataset.tipUrl) return { kind: 'pl', url: pl.dataset.tipUrl };
      const hs = el.closest('.hs-row');
      if (hs && hs.dataset.tipUrl) return { kind: 'hs', url: hs.dataset.tipUrl };
      const fr = el.closest('.screen-frame');
      if (fr && fr.dataset.slot != null) return { kind: 'slot', slot: +fr.dataset.slot };
      const any = el.closest('[data-drag-url]');
      if (any && any.dataset.dragUrl) return { kind: 'url', url: any.dataset.dragUrl };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:25', e); }
    return null;
  }
  function tdQueueIndex(url) {
    try {
      if (typeof ytQueue !== 'undefined' && ytQueue) {
        const at = ytQueue.findIndex(q => q && q.url === url);
        if (at >= 0) return at;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:34', e); }
    return -1;
  }
  async function tdDropToSlot(src, to) {
    if (!src || !(to >= 0) || to >= layoutCount) return false;
    try {
      if (src.kind === 'queue') {
        const qi = tdQueueIndex(src.url);
        if (qi >= 0) {
          // Confirm before replacing, same as mouse drops.
          if (typeof deckPlayQueueIndexInSlot === 'function') return await deckPlayQueueIndexInSlot(qi, to);
          try { setActiveSlot(to); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:45', e); }
          try {
            if (typeof playQueueIndex === 'function') { playQueueIndex(qi); return true; }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:48', e); }
        }
      }
      if (src.kind === 'slot') {
        const from = src.slot;
        if (from == null || isNaN(from) || from === to || from >= layoutCount) return false;
        const tmp = slots[from];
        slots[from] = slots[to];
        slots[to] = tmp;
        try { renderSlot(from); renderSlot(to); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:57', e); }
        try {
          if (activeSlot === from) setActiveSlot(to);
          else if (activeSlot === to) setActiveSlot(from);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:61', e); }
        try { refreshChats(); updateStatus(); updateSlotPicker(); updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:62', e); }
        return true;
      }
      if (src.url) {
        if (typeof deckDropUrlToSlot === 'function') return await deckDropUrlToSlot(src.url, to);
        try { setActiveSlot(to); loadUrl(src.url, to); return true; } catch (e) { return false; }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:69', e); }
    return false;
  }
  // Drop onto empty grid space: grow the layout and load there (or queue).
  async function tdDropToGrid(src) {
    if (!src || (!src.url && src.kind !== 'slot')) return false;
    if (src.kind === 'slot') return false;
    const url = src.url;
    try {
      let n = TD_ORDER.find(x => x > layoutCount);
      if (!n) {
        try {
          if (window.DeckPlayQueue && typeof window.DeckPlayQueue.add === 'function' && !window.DeckPlayQueue.has(url)) {
            window.DeckPlayQueue.add(url, url);
            errorLine.textContent = 'Grid is full — added to Media queue instead.';
            return true;
          }
          if (typeof deckQueueAddItem === 'function' && typeof deckInQueue === 'function' && deckInQueue(url) < 0) {
            deckQueueAddItem(url, url);
            try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:83', e); }
            errorLine.textContent = 'Grid is full — added to Media library instead.';
            return true;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:87', e); }
        try { errorLine.textContent = 'Grid is full — free a slot first.'; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:88', e2); }
        return false;
      }
      layoutCount = n;
      try { layoutAutoFit = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:92', e); }
      try { applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:93', e); }
      let to = -1;
      try {
        for (let k = 0; k < layoutCount; k++) { if (!slots[k]) { to = k; break; } }
        if (to < 0) to = layoutCount - 1;
      } catch (e) { to = layoutCount - 1; }
      if (src.kind === 'queue') {
        const qi = tdQueueIndex(url);
        if (qi >= 0) {
          if (typeof deckPlayQueueIndexInSlot === 'function') return await deckPlayQueueIndexInSlot(qi, to);
          try { setActiveSlot(to); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:102', e); }
          try { if (typeof playQueueIndex === 'function') playQueueIndex(qi); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:103', e); }
          return true;
        }
      }
      if (typeof deckDropUrlToSlot === 'function') return await deckDropUrlToSlot(url, to);
      try { setActiveSlot(to); loadUrl(url, to); return true; } catch (e) { return false; }
    } catch (e) { return false; }
  }
  // ——— Custom touch drag state ———
  let tdPress = null, tdDrag = null;
  function tdGhost(src) {
    try {
      const g = document.createElement('div');
      g.className = 'td-ghost';
      g.textContent = (src.url || ('Slot ' + ((src.slot | 0) + 1))).slice(0, 60);
      document.body.appendChild(g);
      return g;
    } catch (e) { return null; }
  }
  function tdTarget(x, y) {
    try {
      const el = document.elementFromPoint(x, y);
      if (!el) return null;
      const fr = el.closest ? el.closest('.screen-frame') : null;
      if (fr && +(fr.dataset.slot || 0) < layoutCount) return { frame: fr, slot: +fr.dataset.slot };
      const pl = el.closest ? el.closest('.players') : null;
      if (pl) return { grid: pl };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:130', e); }
    return null;
  }
  function tdPaintTarget(t) {
    try {
      document.querySelectorAll('.screen-frame.drag-over').forEach(f => f.classList.remove('drag-over'));
      const pg = document.querySelector('.players');
      if (pg) pg.classList.remove('td-grid-over');
      if (!t) return;
      if (t.frame) {
        t.frame.classList.add('drag-over');
        try { document.body.classList.add('deck-dragging'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:141', e); }
      } else if (t.grid) {
        t.grid.classList.add('td-grid-over');
        try { document.body.classList.add('deck-dragging'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:144', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:146', e); }
  }
  function tdAbort() {
    try { if (tdPress) { clearTimeout(tdPress.timer); tdPress = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:149', e); }
    if (!tdDrag) return;
    try { if (tdDrag.ghost) tdDrag.ghost.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:151', e); }
    try { document.body.classList.remove('deck-dragging'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:152', e); }
    try { document.querySelectorAll('.screen-frame.drag-over').forEach(f => f.classList.remove('drag-over')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:153', e); }
    try { const pg = document.querySelector('.players'); if (pg) pg.classList.remove('td-grid-over'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:154', e); }
    tdDrag = null;
  }
  try {
    document.addEventListener('pointerdown', (e) => {
      try {
        if (!e.isPrimary || e.pointerType === 'mouse') return;
        if (e.button !== undefined && e.button !== 0) return;
        const src = tdSource(e.target);
        if (!src) return;
        const x0 = e.clientX, y0 = e.clientY;
        tdAbort();
        tdPress = {
          src, x0, y0,
          timer: setTimeout(() => {
            tdPress = null;
            try { if (navigator.vibrate) navigator.vibrate(25); } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:170', err); }
            tdDrag = { src, ghost: tdGhost(src), x: x0, y: y0 };
            try { if (tdDrag.ghost) { tdDrag.ghost.style.left = (x0 + 14) + 'px'; tdDrag.ghost.style.top = (y0 - 10) + 'px'; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:172', err); }
            try { document.body.classList.add('deck-dragging'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:173', err); }
          }, 450)
        };
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:176', err); }
    }, { passive: true });
    document.addEventListener('pointermove', (e) => {
      try {
        if (tdPress && (Math.abs(e.clientX - tdPress.x0) > 10 || Math.abs(e.clientY - tdPress.y0) > 10)) {
          clearTimeout(tdPress.timer);
          tdPress = null;
        }
        if (!tdDrag) return;
        tdDrag.x = e.clientX; tdDrag.y = e.clientY;
        if (tdDrag.ghost) { tdDrag.ghost.style.left = (e.clientX + 14) + 'px'; tdDrag.ghost.style.top = (e.clientY - 10) + 'px'; }
        tdPaintTarget(tdTarget(e.clientX, e.clientY));
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:188', err); }
    }, { passive: true });
    const tdUp = async (e) => {
      try {
        if (tdPress) { clearTimeout(tdPress.timer); tdPress = null; }
        if (!tdDrag) return;
        const d = tdDrag;
        tdDrag = null;
        try { if (d.ghost) d.ghost.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:196', err); }
        const t = tdTarget(e.clientX, e.clientY);
        tdPaintTarget(null);
        try { document.body.classList.remove('deck-dragging'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:199', err); }
        if (!t) return;
        if (t.frame) await tdDropToSlot(d.src, t.slot);
        else if (t.grid) await tdDropToGrid(d.src);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:203', err); }
    };
    document.addEventListener('pointerup', (e) => { try { if (e.pointerType !== 'mouse') tdUp(e); } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:205', err); } });
    document.addEventListener('pointercancel', () => { try { tdAbort(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:206', e); } });
    document.addEventListener('contextmenu', (e) => { try { if (tdDrag) { e.preventDefault(); tdAbort(); } } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:207', err); } });
    // Mouse path onto empty grid space (frames keep their own drop handlers).
    document.addEventListener('dragover', (e) => {
      try {
        const pg = e.target && e.target.closest ? e.target.closest('.players') : null;
        if (!pg) return;
        if (e.target.closest && e.target.closest('.screen-frame')) return;
        const dt = e.dataTransfer;
        const types = dt && dt.types ? Array.from(dt.types) : [];
        if (!types.some(t => /x-deck-(fav|queue|recent|url|slot)|text\/plain|text\/uri-list/i.test(t))) return;
        e.preventDefault();
        pg.classList.add('td-grid-over');
        try { dt.dropEffect = types.indexOf('application/x-deck-slot') >= 0 ? 'move' : 'copy'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:219', err); }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:220', err); }
    });
    document.addEventListener('dragleave', (e) => {
      try {
        if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest('.players')) {
          document.querySelectorAll('.players.td-grid-over').forEach(p => p.classList.remove('td-grid-over'));
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:227', err); }
    });
    document.addEventListener('drop', async (e) => {
      try {
        const pg = e.target && e.target.closest ? e.target.closest('.players') : null;
        if (!pg || (e.target.closest && e.target.closest('.screen-frame'))) return;
        const dt = e.dataTransfer;
        if (!dt) return;
        const fav = dt.getData('application/x-deck-fav') || '';
        const q = dt.getData('application/x-deck-queue') || '';
        const r = dt.getData('application/x-deck-recent') || '';
        const u = dt.getData('application/x-deck-url') || '';
        const uriRaw = (dt.getData('text/uri-list') || '').split(/\r?\n/).map(s => s.trim()).find(s => s && !s.startsWith('#')) || '';
        const t = dt.getData('text/plain') || uriRaw || '';
        let url = fav || q || r || u;
        // Several dropped links: the first plays, the rest are queued.
        let rest = [];
        if (!url && (t.match(/https?:\/\//gi) || []).length > 1) {
          try { const links = deckUrlsFromText(t); url = links[0] || ''; rest = links.slice(1); } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:244', err); }
        }
        if (!url && /^(https?:|file:|spotify:)/i.test(t.trim())) url = t.trim();
        if (!url) return;
        e.preventDefault();
        e.stopPropagation();
        pg.classList.remove('td-grid-over');
        await tdDropToGrid({ kind: q ? 'queue' : 'url', url });
        if (rest.length) {
          try {
            if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') window.DeckPlayQueue.addMany(rest.map(u => ({ url: u, label: '' })));
            else deckQueueReport(rest.map(u => deckQueueAddItem(u, '')), '');
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:252', err); }
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:253', err); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:255', e); }
  try {
    Object.assign(window.__deck25, {
      touchDrop: () => !!document.documentElement.classList.contains('touch-mode'),
      gridDrop: (url) => tdDropToGrid({ kind: 'url', url }),
      slotDrop: (url, to) => tdDropToSlot({ kind: 'url', url }, to)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('130-touch-drop:262', e); }
