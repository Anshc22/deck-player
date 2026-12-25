  // ═══ Custom grid: drag slot edges for uneven splits ═══
  const DECK_GRID = { splits: {}, handles: true, drag: null, min: 0.35 };
  // Stack arrangement (one column): every slot is its own row, so each one
  // can be sized individually. Its sizes are kept apart from the grid's.
  function deckGridStack() {
    try { return layoutCount > 1 && localStorage.getItem('deck_slot_arrange') === 'stack'; } catch (e) { return false; }
  }
  function deckGridSidebar() {
    try { return layoutCount > 1 && localStorage.getItem('deck_slot_arrange') === 'sidebar'; } catch (e) { return false; }
  }
  function deckGridPortrait() { return matchMedia('(orientation: portrait)').matches; }
  try { matchMedia('(orientation: portrait)').addEventListener('change', () => { if (deckGridSidebar()) deckGridApply(); }); } catch (_e) { deckDebugCatch('19-grid-swap-slot-theater', _e); }
  function deckGridKey(arrange) {
    if (arrange === undefined) { try { arrange = localStorage.getItem('deck_slot_arrange'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:13', e); } }
    if (layoutCount > 1 && arrange === 'sidebar') return 'sidebar-' + (deckGridPortrait() ? 'portrait-' : 'landscape-') + layoutCount;
    return layoutCount > 1 && arrange === 'stack' ? 'stack-' + layoutCount : String(layoutCount);
  }
  function deckGridShape(count) {
    if (deckGridSidebar()) return deckGridPortrait() ? [count - 1, 2] : [2, count - 1];
    if (deckGridStack()) return [1, count];
    if (count === 2) return [2, 1];
    if (count === 4) return [2, 2];
    if (count === 6) return [3, 2];
    if (count === 9) return [3, 3];
    if (count > 1) return deckAutoShape(count);
    return [1, 1];
  }
  function deckGridNormalize(arr, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const v = parseFloat(arr && arr[i]);
      out.push(isFinite(v) && v > 0 ? v : 1);
    }
    if (n > 1) {
      const avg = out.reduce((a, b) => a + b, 0) / n;
      const floor = avg * DECK_GRID.min;
      for (let i = 0; i < n; i++) if (out[i] < floor) out[i] = floor;
    }
    return out;
  }
  function deckGridCurrent() {
    const shape = deckGridShape(layoutCount);
    const sp = DECK_GRID.splits[deckGridKey()] || {};
    return {
      nc: shape[0],
      nr: shape[1],
      cols: deckGridNormalize(sp.cols || null, shape[0]),
      rows: deckGridNormalize(sp.rows || null, shape[1]),
      custom: !!DECK_GRID.splits[deckGridKey()],
      stack: deckGridStack(), sidebar: deckGridSidebar()
    };
  }
  function deckGridPersist() {
    try { deckLS('deck_grid_splits_v1', JSON.stringify(DECK_GRID.splits)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:48', e); }
  }
  function deckGridLoad() {
    try {
      const raw = deckLS('deck_grid_splits_v1');
      DECK_GRID.splits = raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { DECK_GRID.splits = {}; }
    DECK_GRID.handles = deckLSBool('deck_grid_handles', true);
    document.documentElement.classList.toggle('grid-show-handles', !!DECK_GRID.handles);
  }
  function deckGridApply() {
    const g = deckGridCurrent();
    if (!g.custom) {
      playersEl.classList.remove('custom-grid');
      playersEl.style.removeProperty('--grid-cols');
      playersEl.style.removeProperty('--grid-rows');
    } else {
      playersEl.style.setProperty('--grid-cols', g.cols.map(v => 'minmax(0, ' + v.toFixed(3) + 'fr)').join(' '));
      playersEl.style.setProperty('--grid-rows', g.rows.map(v => 'minmax(0, ' + v.toFixed(3) + 'fr)').join(' '));
      playersEl.classList.add('custom-grid');
    }
    deckGridHandles();
    return g;
  }
  function deckGridHandles() {
    const g = deckGridCurrent();
    const main = Math.max(0, frames.findIndex(f => f && f.classList.contains('lay-main')));
    const portrait = g.sidebar && deckGridPortrait();
    for (let i = 0; i < MAX_SLOTS; i++) {
      const frame = frames[i];
      if (!frame) continue;
      if (i >= layoutCount) {
        const old = frame.querySelectorAll('.grid-handle');
        old.forEach(h => h.remove());
        continue;
      }
      const sideIndex = i < main ? i : i - 1;
      const row = g.sidebar ? (i === main || portrait ? 0 : sideIndex) : Math.floor(i / g.nc);
      const col = g.sidebar ? (i === main || !portrait ? 0 : sideIndex) : i % g.nc;
      const wantV = g.sidebar ? (portrait ? i !== main && col < g.nc - 1 : i === main) : col < g.nc - 1;
      const wantH = g.sidebar ? (portrait ? i === main : i !== main && row < g.nr - 1) : row < g.nr - 1;
      let hV = frame.querySelector('.grid-handle.v');
      let hH = frame.querySelector('.grid-handle.h');
      const clear = (h) => { if (h) h.remove(); };
      if (!wantV) clear(hV);
      if (!wantH) clear(hH);
      if (wantV && !hV) {
        hV = document.createElement('div');
        hV.className = 'grid-handle v';
        hV.draggable = false;
        hV.setAttribute('data-tip', 'Drag to split these two slots (double-click or Alt+G resets · Alt+H hides)');
        hV.setAttribute('data-tip-pos', 'below');
        frame.appendChild(hV);
      }
      if (wantH && !hH) {
        hH = document.createElement('div');
        hH.className = 'grid-handle h';
        hH.draggable = false;
        hH.setAttribute('data-tip', deckGridStack() ? 'Drag to resize the streams above and below (double-click or Alt+G resets · Alt+H hides)' : 'Drag to resize this row (double-click or Alt+G resets · Alt+H hides)');
        hH.setAttribute('data-tip-pos', 'below');
        frame.appendChild(hH);
      }
      if (wantV && hV) { hV.dataset.gridIndex = String(col); deckGridWireHandle(hV, i, 'col'); }
      if (wantH && hH) { hH.dataset.gridIndex = String(row); deckGridWireHandle(hH, i, 'row'); }
    }
  }
  function deckGridWireHandle(el, i, axis) {
    if (el.__deckGrid) return;
    el.__deckGrid = true;
    window.DeckDragControls.bind(el, { start: (e) => {
      e.preventDefault();
      e.stopPropagation();
      const g = deckGridCurrent();
      const idx = Number(el.dataset.gridIndex);
      const count = axis === 'col' ? g.nc : g.nr;
      if (idx >= count - 1) return false;
      const rect = playersEl.getBoundingClientRect();
      const cs = getComputedStyle(playersEl);
      const gap = parseFloat(axis === 'col' ? cs.columnGap : cs.rowGap) || 0;
      // A docked panel column (slot dock) is not part of the fr split.
      let dockPx = 0;
      try { const dc = axis === 'col' && playersEl.querySelector(':scope > .slot-dock-cell'); if (dc) dockPx = dc.getBoundingClientRect().width + gap; } catch (err) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:130', err); }
      const usable = Math.max(120, (axis === 'col' ? rect.width : rect.height) - gap * (count - 1) - dockPx);
      DECK_GRID.drag = {
        axis, idx, usable,
        base: { cols: g.cols.slice(), rows: g.rows.slice() },
        startX: e.clientX, startY: e.clientY
      };
      document.body.classList.add('grid-resizing');
      document.body.style.cursor = axis === 'col' ? 'col-resize' : 'row-resize';
    }, move: (_context,ev) => deckGridDragMove(ev), end: () => {
        if (!DECK_GRID.drag) return;
        document.body.classList.remove('grid-resizing');
        document.body.style.cursor = '';
        // Commit the last queued movement before clearing drag state.
        if (deckGridLastEv) { deckGridDragApply(deckGridLastEv); deckGridLastEv = null; }
        const wasDragging = !!DECK_GRID.drag;
        DECK_GRID.drag = null;
        deckGridPersist();
        if (wasDragging) errorLine.textContent = deckGridStack() ? ('Stream sizes saved for the ' + layoutCount + '-slot stack (Alt+G resets them).') : deckGridSidebar() ? ('Stream sizes saved for the ' + layoutCount + '-slot sidebar (Alt+G resets them).') : ('Custom grid saved for the ' + layoutCount + '-slot layout (Alt+G resets it).');
    } });
    // Clicking the seam must not select/drag the slot itself.
    el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
    // Double-clicking the seam resets to even sizes (same as Alt+G) —
    // the stacked-stream case the handle tip advertises.
    el.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try { deckGridReset(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:178', err); }
    });
  }
  // Coalesced to one layout apply per animation frame: raw mousemove
  // storms layout-thrash (read + write per event) and stutter.
  let deckGridRaf = 0, deckGridLastEv = null;
  function deckGridDragMove(e) {
    if (!DECK_GRID.drag) return;
    deckGridLastEv = e;
    if (deckGridRaf) return;
    deckGridRaf = requestAnimationFrame(() => {
      deckGridRaf = 0;
      const ev = deckGridLastEv; deckGridLastEv = null;
      if (ev) deckGridDragApply(ev);
    });
  }
  function deckGridDragApply(e) {
    const d = DECK_GRID.drag;
    if (!d) return;
    const px = d.axis === 'col' ? (e.clientX - d.startX) : (e.clientY - d.startY);
    const base = (d.axis === 'col' ? d.base.cols : d.base.rows).slice();
    const total = base.reduce((a, b) => a + b, 0);
    const floor = (total / Math.max(1, base.length)) * DECK_GRID.min;
    const delta = px / (d.usable / total);
    let a = base[d.idx] + delta;
    let b = base[d.idx + 1] - delta;
    if (a < floor) { b -= (floor - a); a = floor; }
    if (b < floor) { a -= (floor - b); b = floor; }
    base[d.idx] = Math.max(floor, a);
    base[d.idx + 1] = Math.max(floor, b);
    const key = deckGridKey();
    const sp = DECK_GRID.splits[key] || {};
    if (d.axis === 'col') sp.cols = base;
    else sp.rows = base;
    DECK_GRID.splits[key] = sp;
    deckGridApply();
  }
  function deckGridReset() {
    delete DECK_GRID.splits[deckGridKey()];
    deckGridPersist();
    deckGridApply();
    errorLine.textContent = deckGridSidebar() ? 'Sidebar sizes reset — drag the main divider or a smaller stream edge to resize it.' : 'Grid splits back to even — drag any slot edge to make them uneven again (Alt+H shows the handles).';
    return true;
  }
  function deckToggleGridHandles(force) {
    DECK_GRID.handles = typeof force === 'boolean' ? force : !DECK_GRID.handles;
    document.documentElement.classList.toggle('grid-show-handles', !!DECK_GRID.handles);
    deckLS('deck_grid_handles', DECK_GRID.handles ? '1' : '0');
    errorLine.textContent = DECK_GRID.handles
      ? 'Grid drag handles on — grab a slot edge to change the split.'
      : 'Grid drag handles hidden (Alt+H brings them back).';
    return DECK_GRID.handles;
  }
  // Keep the custom split in sync whenever the layout changes or slots swap.
  deckHookAfter('applyLayout', '19-grid-split', () => {
    try { deckGridApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:234', e); }
  }, { order: 20 });
  try { matchMedia('(orientation: portrait)').addEventListener('change', () => deckGridApply()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:237', e); }
  // ——— end: custom grid splits ———
  // ═══ Slot move / swap + per-slot theater ═══
  let deckSlotMenuEl = null;
  function deckSwapSlots(a, b) {
    if (!deckSlotReorderAllowed(a, b)) return false;
    const order = Array.from({ length: layoutCount }, (_, i) => i);
    [order[a], order[b]] = [order[b], order[a]];
    return deckReorderSlots(order);
  }
  // Move = shift the slot into position N and shove the rest along (swaps keep
  // both slots loaded; move preserves the viewing order of everything else).
  function deckMoveSlot(from, to) {
    if (!deckSlotReorderAllowed(from, to)) return false;
    if (!slots[from]) { errorLine.textContent = 'Load a stream in the source slot before moving it.'; return false; }
    const order = Array.from({ length: layoutCount }, (_, i) => i);
    order.splice(to, 0, order.splice(from, 1)[0]);
    return deckReorderSlots(order);
  }
  function deckCloseSlotMenu() {
    if (deckSlotMenuEl && deckSlotMenuEl.parentNode) deckSlotMenuEl.parentNode.removeChild(deckSlotMenuEl);
    deckSlotMenuEl = null;
  }
  function deckOpenSlotMenu(i, anchorBtn) {
    deckCloseSlotMenu();
    const pop = document.createElement('div');
    pop.className = 'slot-popup';
    let html = '<div class="slot-popup-title">Slot ' + (i + 1) + ' · ' + escHtml((slots[i] && slots[i].label) || 'empty') + '</div>';
    html += '<div class="slot-popup-row"><span>Swap ⇄</span><span class="slot-popup-opts">' +
      slots.slice(0, layoutCount).map((s, k) => k === i ? '' :
        '<button type="button" data-swap="' + k + '" title="Swap slot ' + (i + 1) + ' with slot ' + (k + 1) + (s ? '' : ' (empty — the streams trade places)') + '">' + (k + 1) + (s ? '' : '·') + '</button>').join('') +
      '</span></div>';
    html += '<div class="slot-popup-row"><span>Move →</span><span class="slot-popup-opts">' +
      slots.slice(0, layoutCount).map((s, k) => k === i ? '' :
        '<button type="button" data-move="' + k + '" title="Move slot ' + (i + 1) + ' to position ' + (k + 1) + ' (the rest of the grid slides along)">' + (k + 1) + '</button>').join('') +
      '</span></div>';
    html += '<div class="slot-popup-row"><span>Theater</span><span class="slot-popup-opts">' +
      '<button type="button" data-theater="' + i + '" class="' + (DECK_SLOT_THEATER.slot === i ? 'on' : '') + '">Full width</button>' +
      '<button type="button" data-theater="-1">Off</button></span></div>';
    html += '<div class="slot-popup-note">Swap exchanges streams and their settings · Move shifts the grid order. Players reconnect; videos resume at their current position.</div>';
    pop.innerHTML = html;
    const host=document.fullscreenElement;
    (host&&host.contains(anchorBtn||frames[i])?host:document.body).appendChild(pop);
    try {
      const r = (anchorBtn || frames[i]).getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(window.innerWidth - 300, r.left)) + 'px';
      pop.style.top = Math.max(8, Math.min(window.innerHeight - 280, r.bottom + 6)) + 'px';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:283', e); }
    pop.addEventListener('mousedown', (e) => e.stopPropagation());
    pop.addEventListener('click', (e) => e.stopPropagation());
    pop.querySelectorAll('button[data-swap]').forEach(b => b.addEventListener('click', () => {
      const to = parseInt(b.getAttribute('data-swap'), 10);
      deckCloseSlotMenu();
      if (deckSwapSlots(i, to)) errorLine.textContent = 'Swapped slots ' + (i + 1) + ' and ' + (to + 1) + '.';
    }));
    pop.querySelectorAll('button[data-move]').forEach(b => b.addEventListener('click', () => {
      const to = parseInt(b.getAttribute('data-move'), 10);
      deckCloseSlotMenu();
      if (deckMoveSlot(i, to)) errorLine.textContent = 'Moved slot ' + (i + 1) + ' to position ' + (to + 1) + '.';
    }));
    pop.querySelectorAll('button[data-theater]').forEach(b => b.addEventListener('click', () => {
      const v = parseInt(b.getAttribute('data-theater'), 10);
      deckCloseSlotMenu();
      deckSetSlotTheater(v, v >= 0);
    }));
    deckSlotMenuEl = pop;
    return pop;
  }
  document.addEventListener('mousedown', (e) => {
    if (deckSlotMenuEl && !deckSlotMenuEl.contains(e.target)) deckCloseSlotMenu();
    if (deckHelpPanelEl && !deckHelpPanelEl.contains(e.target)) deckCloseHelpPanel();
  }, true);
  // ——— Per-slot theater: fullscreen one slot, library stays visible ———
  const DECK_SLOT_THEATER = { slot: -1 };
  function deckSetSlotTheater(i, on) {
    if (!on || i < 0) {
      DECK_SLOT_THEATER.slot = -1;
      document.body.classList.remove('slot-theater');
      frames.forEach(f => f.classList.remove('theater-slot'));
      try { deckSlotTheaterChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:315', e); }
      if (on === false) errorLine.textContent = 'Slot theater off.';
      return false;
    }
    if (document.body.classList.contains('theater')) {
      // Global theater hides the library, which defeats the point. Exit via toggleTheater() so theater/home sizes stay in sync.
      if (typeof toggleTheater === 'function') toggleTheater();
      else {
        document.body.classList.remove('theater');
        const tb = document.getElementById('theaterBtn');
        if (tb) tb.classList.remove('active');
      }
    }
    if (!slots[i]) {
      // Otherwise the grid collapses onto an empty frame and hides every stream.
      errorLine.textContent = 'Slot ' + (i + 1) + ' is empty — load something there before using slot theater.';
      return false;
    }
    DECK_SLOT_THEATER.slot = i;
    document.body.classList.add('slot-theater');
    frames.forEach((f, k) => f.classList.toggle('theater-slot', k === i));
    try { deckSlotTheaterChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:333', e); }
    errorLine.textContent = 'Slot ' + (i + 1) + ' theater — library and chat stay visible (Shift+T or /theater off to exit).';
    return true;
  }
  function deckToggleSlotTheater(i) {
    return deckSetSlotTheater(i, DECK_SLOT_THEATER.slot !== i);
  }
  function deckSlotTheaterChrome() {
    document.querySelectorAll('.theater-slot-btn').forEach(b => {
      b.classList.toggle('active', DECK_SLOT_THEATER.slot === +b.getAttribute('data-slot'));
    });
  }
  // Extra per-slot chrome: ⇄ swap/move menu and ⛶ slot theater.
  function deckAddSlotChrome() { if(!DeckPanelRuntime.owns('players'))return;
    for (let i = 0; i < MAX_SLOTS; i++) {
      const bar = frames[i] && frames[i].querySelector('.slot-controls');
      if (!bar) continue;
      let swap = bar.querySelector('.swap-slot-btn');
      if (!swap) {
        swap = document.createElement('button');
        swap.type = 'button';
        swap.className = 'swap-slot-btn slot-extra';
        swap.setAttribute('data-slot', String(i));
        swap.textContent = '⇄';
        swap.addEventListener('click', (e) => { e.stopPropagation(); deckOpenSlotMenu(i, swap); });
        const anchor = bar.querySelector('.close-slot');
        if (anchor) bar.insertBefore(swap, anchor); else bar.appendChild(swap);
      }
      swap.style.visibility = slots[i] ? 'visible' : 'hidden';
      const swapKey = typeof deckShortcutKey === 'function' ? deckShortcutKey('swap-next') : '';
      const swapTitle = 'Swap / move slot ' + (i + 1) + (swapKey ? ' (' + swapKey + ' swaps with the next slot)' : ''); if (swap.title !== swapTitle) swap.title = swapTitle;
      deckAttr(swap,'aria-label',swap.title);
      let th = bar.querySelector('.theater-slot-btn');
      if (!th) {
        th = document.createElement('button');
        th.type = 'button';
        th.className = 'theater-slot-btn slot-extra';
        th.setAttribute('data-slot', String(i));
        th.textContent = '⛶';
        th.addEventListener('click', (e) => { e.stopPropagation(); deckToggleSlotTheater(i); });
        const anchor2 = bar.querySelector('.close-slot');
        if (anchor2) bar.insertBefore(th, anchor2); else bar.appendChild(th);
      }
      th.style.visibility = slots[i] ? 'visible' : 'hidden';
      const theaterTitle = DECK_SLOT_THEATER.slot === i
        ? (typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Leave slot theater', 'theater-slot') : 'Leave slot theater')
        : (typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Theater this slot — fullsize video, library stays', 'theater-slot') : 'Theater this slot — fullsize video, library stays');
      if(th.title!==theaterTitle)th.title=theaterTitle;
      th.classList.toggle('active', DECK_SLOT_THEATER.slot === i);
    }
  }
  const __deckUpdateSlotChrome = updateSlotChrome;
  updateSlotChrome = function () { if(!DeckPanelRuntime.owns('players'))return;
    const r = __deckUpdateSlotChrome.apply(this, arguments);
    try { deckAddSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:385', e); }
    // Cheap (signature-gated) state push so a video-wall window tracks every
    // mute / close / load / layout change without its own timer.
    try { deckPushState(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:388', e); }
    return r;
  };
  // A slot's media is rebuilt from scratch in several places (quality change,
  // watchdog retry, swap / move / undo). The rebuild only knows `s.muted`, so a
  // slot silenced by Solo, or one that should be audible while `muted` is set,
  // would come back wrong — and per-slot speed is applied via JS, so it resets.
  function deckReapplySlotMedia(i) {
    const s = slots[i];
    if (!s) return;
    try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:398', e); }
    try {
      const baked = !!s.muted;
      const want = effectiveMuted(i) || (typeof deckSlotAdMuted === 'function' && deckSlotAdMuted(i));
      if (want === baked) {
        // The fresh element already carries the right mute flag. Just resync the
        // cache (and local media volume, which has no URL flag).
        s._appliedMuted = want;
        const media = screens[i] && screens[i].querySelector('video, audio');
        if (media) { try { media.muted = want; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:407', e2); } }
      } else {
        s._appliedMuted = null;
        applyAudioState(i);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:412', e); }
  }
  const __deckRenderSlot = renderSlot;
  renderSlot = function (i) {
    const r = __deckRenderSlot.apply(this, arguments);
    try { deckReapplySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:417', e); }
    return r;
  };
  const __deckRebuildSlotMedia = rebuildSlotMedia;
  rebuildSlotMedia = function (i) {
    const r = __deckRebuildSlotMedia.apply(this, arguments);
    try { deckReapplySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:423', e); }
    return r;
  };
  // Swap/move actions also live inside the ⚙ popup so it is one click there.
  const __deckOpenSlotPopup = openSlotPopup;
  openSlotPopup = function (i, anchorBtn) {
    __deckOpenSlotPopup(i, anchorBtn);
    try {
      const pop = document.querySelector('.slot-popup');
      if (!pop || pop.getAttribute('data-deck-actions') === '1') return;
      pop.setAttribute('data-deck-actions', '1');
      const row = document.createElement('div');
      row.className = 'slot-popup-row';
      row.innerHTML = '<span>Slot</span><span class="slot-popup-opts">' +
        slots.slice(0, layoutCount).map((s, k) => k === i ? '' :
          '<button type="button" data-swap-to="' + k + '" title="Swap with slot ' + (k + 1) + '">⇄ ' + (k + 1) + '</button>').join('') +
        '<button type="button" data-open-menu="' + i + '" title="Swap / move / theater">More…</button>' +
        '</span>';
      const notes = pop.querySelector('.slot-popup-note');
      if (notes) pop.insertBefore(row, notes); else pop.appendChild(row);
      row.addEventListener('click', (e) => e.stopPropagation());
      row.querySelectorAll('button[data-swap-to]').forEach(b => b.addEventListener('click', () => {
        const to = parseInt(b.getAttribute('data-swap-to'), 10);
        closeSlotPopup();
        if (deckSwapSlots(i, to)) errorLine.textContent = 'Swapped slots ' + (i + 1) + ' and ' + (to + 1) + '.';
      }));
      const more = row.querySelector('button[data-open-menu]');
      if (more) more.addEventListener('click', () => {
        closeSlotPopup();
        deckOpenSlotMenu(i, frames[i]);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('19-grid-swap-slot-theater:454', e); }
  };
  // ——— end: slot swap/move + per-slot theater ———
