  // ═══ Custom grid: drag slot edges for uneven splits ═══
  const DECK_GRID = { splits: {}, handles: true, drag: null, min: 0.15 };
  // Stack arrangement (one column): every slot is its own row, so each one
  // can be sized individually. Its sizes are kept apart from the grid's.
  function deckGridStack() {
    try { return layoutCount > 1 && localStorage.getItem('deck_slot_arrange') === 'stack'; } catch (e) { return false; }
  }
  function deckGridKey() { return deckGridStack() ? 'stack-' + layoutCount : String(layoutCount); }
  function deckGridShape(count) {
    if (deckGridStack()) return [1, count];
    if (count === 2) return [2, 1];
    if (count === 4) return [2, 2];
    if (count === 6) return [3, 2];
    if (count === 9) return [3, 3];
    return [1, 1];
  }
  function deckGridNormalize(arr, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const v = parseFloat(arr && arr[i]);
      out.push(isFinite(v) && v > 0 ? v : 1);
    }
    return out;
  }
  function deckGridCurrent() {
    const shape = deckGridShape(layoutCount);
    const sp = DECK_GRID.splits[deckGridKey()] || {};
    return {
      nc: shape[0],
      nr: shape[1],
      cols: deckGridNormalize(sp.cols, shape[0]),
      rows: deckGridNormalize(sp.rows, shape[1]),
      custom: !!DECK_GRID.splits[deckGridKey()],
      stack: deckGridStack()
    };
  }
  function deckGridPersist() {
    try { deckLS('deck_grid_splits_v1', JSON.stringify(DECK_GRID.splits)); } catch (e) {}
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
      playersEl.style.setProperty('--grid-cols', g.cols.map(v => v.toFixed(3) + 'fr').join(' '));
      playersEl.style.setProperty('--grid-rows', g.rows.map(v => v.toFixed(3) + 'fr').join(' '));
      playersEl.classList.add('custom-grid');
    }
    deckGridHandles();
    return g;
  }
  function deckGridHandles() {
    const g = deckGridCurrent();
    for (let i = 0; i < MAX_SLOTS; i++) {
      const frame = frames[i];
      if (!frame) continue;
      if (i >= layoutCount) {
        const old = frame.querySelectorAll('.grid-handle');
        old.forEach(h => h.remove());
        continue;
      }
      const row = Math.floor(i / g.nc);
      const col = i % g.nc;
      const wantV = col < g.nc - 1;
      const wantH = row < g.nr - 1;
      let hV = frame.querySelector('.grid-handle.v');
      let hH = frame.querySelector('.grid-handle.h');
      const clear = (h) => { if (h) h.remove(); };
      if (!wantV) clear(hV);
      if (!wantH) clear(hH);
      if (wantV && !hV) {
        hV = document.createElement('div');
        hV.className = 'grid-handle v';
        hV.draggable = false;
        hV.setAttribute('data-tip', 'Drag to split these two slots (Alt+G resets · Alt+H hides)');
        hV.setAttribute('data-tip-pos', 'below');
        frame.appendChild(hV);
      }
      if (wantH && !hH) {
        hH = document.createElement('div');
        hH.className = 'grid-handle h';
        hH.draggable = false;
        hH.setAttribute('data-tip', deckGridStack() ? 'Drag to resize the streams above and below (Alt+G resets · Alt+H hides)' : 'Drag to resize this row (Alt+G resets · Alt+H hides)');
        hH.setAttribute('data-tip-pos', 'below');
        frame.appendChild(hH);
      }
      if (hV) deckGridWireHandle(hV, i, 'col');
      if (hH) deckGridWireHandle(hH, i, 'row');
    }
  }
  function deckGridWireHandle(el, i, axis) {
    if (el.__deckGrid) return;
    el.__deckGrid = true;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const g = deckGridCurrent();
      const idx = axis === 'col' ? (i % g.nc) : Math.floor(i / g.nc);
      const count = axis === 'col' ? g.nc : g.nr;
      if (idx >= count - 1) return;
      const rect = playersEl.getBoundingClientRect();
      const cs = getComputedStyle(playersEl);
      const gap = parseFloat(axis === 'col' ? cs.columnGap : cs.rowGap) || 0;
      const usable = Math.max(120, (axis === 'col' ? rect.width : rect.height) - gap * (count - 1));
      DECK_GRID.drag = {
        axis, idx, usable,
        base: { cols: g.cols.slice(), rows: g.rows.slice() },
        startX: e.clientX, startY: e.clientY
      };
      // Pointer capture: without it every crossing over a video iframe
      // swallows mousemove (it goes to the video document), so the split
      // stalls until the pointer leaves the video — the back-and-forth.
      // Captured, moves keep flowing to us across any iframe.
      try { if (el.setPointerCapture && e.pointerId != null) el.setPointerCapture(e.pointerId); } catch (err) {}
      document.body.classList.add('grid-resizing');
      document.body.style.cursor = axis === 'col' ? 'col-resize' : 'row-resize';
      const move = (ev) => deckGridDragMove(ev);
      const up = (ev) => {
        if (!DECK_GRID.drag) return;
        try { if (el.releasePointerCapture && ev && ev.pointerId != null) el.releasePointerCapture(ev.pointerId); } catch (err) {}
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('blur', upBlur);
        document.body.classList.remove('grid-resizing');
        document.body.style.cursor = '';
        const wasDragging = !!DECK_GRID.drag;
        DECK_GRID.drag = null;
        deckGridPersist();
        if (wasDragging) errorLine.textContent = deckGridStack() ? 'Stream sizes saved for the ' + layoutCount + '-slot stack (Alt+G resets them).' : 'Custom grid saved for the ' + layoutCount + '-slot layout (Alt+G resets it).';
      };
      // pointerup mirrors mouseup (a release over an iframe or outside the
      // window can otherwise leave a drag stuck); blur is the last resort.
      // The drag-null guard at the top makes double delivery harmless.
      const upBlur = () => { if (DECK_GRID.drag) up(); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      window.addEventListener('pointerup', up);
      window.addEventListener('blur', upBlur);
    });
    // Clicking the seam must not select/drag the slot itself.
    el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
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
    const delta = px / (d.usable / total);
    let a = base[d.idx] + delta;
    let b = base[d.idx + 1] - delta;
    if (a < DECK_GRID.min) { b -= (DECK_GRID.min - a); a = DECK_GRID.min; }
    if (b < DECK_GRID.min) { a -= (DECK_GRID.min - b); b = DECK_GRID.min; }
    base[d.idx] = Math.max(DECK_GRID.min, a);
    base[d.idx + 1] = Math.max(DECK_GRID.min, b);
    const key = deckGridKey();
    const sp = DECK_GRID.splits[key] || {};
    if (d.axis === 'col') sp.cols = base;
    else sp.rows = base;
    DECK_GRID.splits[key] = sp;
    deckGridApply();
  }
  function deckGridReset() {
    if (DECK_GRID.splits[deckGridKey()]) delete DECK_GRID.splits[deckGridKey()];
    else DECK_GRID.splits = {};
    deckGridPersist();
    deckGridApply();
    errorLine.textContent = 'Grid splits back to even — drag any slot edge to make them uneven again (Alt+H shows the handles).';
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
  const __deckApplyLayout = applyLayout;
  applyLayout = function () {
    const r = __deckApplyLayout.apply(this, arguments);
    try { deckGridApply(); } catch (e) {}
    return r;
  };
  // ——— end: custom grid splits ———
  // ═══ Slot move / swap + per-slot theater ═══
  let deckSlotMenuEl = null;
  function deckSwapSlots(a, b) {
    if (a === b) return false;
    if (a < 0 || b < 0 || a >= MAX_SLOTS || b >= MAX_SLOTS) return false;
    if (a >= layoutCount || b >= layoutCount) return false;
    const tmp = slots[a];
    slots[a] = slots[b];
    slots[b] = tmp;
    renderSlot(a);
    renderSlot(b);
    if (activeSlot === a) setActiveSlot(b);
    else if (activeSlot === b) setActiveSlot(a);
    if (activeChatTab === a) activeChatTab = b;
    else if (activeChatTab === b) activeChatTab = a;
    WD.slots[a] = null;
    WD.slots[b] = null;
    refreshChats();
    updateStatus();
    updateSlotPicker();
    updateSlotChrome();
    deckPushState();
    return true;
  }
  // Move = shift the slot into position N and shove the rest along (swaps keep
  // both slots loaded; move preserves the viewing order of everything else).
  function deckMoveSlot(from, to) {
    if (from === to) return false;
    if (from < 0 || to < 0 || from >= layoutCount || to >= layoutCount) return false;
    if (!slots[from]) return false;
    const region = slots.slice(0, layoutCount);
    const moved = region.splice(from, 1)[0];
    region.splice(to, 0, moved);
    for (let i = 0; i < layoutCount; i++) slots[i] = region[i];
    for (let i = 0; i < MAX_SLOTS; i++) {
      WD.slots[i] = null;
      renderSlot(i);
    }
    setActiveSlot(to);
    activeChatTab = to;
    refreshChats();
    updateStatus();
    updateSlotPicker();
    updateSlotChrome();
    deckPushState();
    return true;
  }
  function deckCloseSlotMenu() {
    if (deckSlotMenuEl && deckSlotMenuEl.parentNode) deckSlotMenuEl.parentNode.removeChild(deckSlotMenuEl);
    deckSlotMenuEl = null;
  }
  function deckOpenSlotMenu(i, anchorBtn) {
    deckCloseSlotMenu();
    const pop = document.createElement('div');
    pop.className = 'slot-popup';
    let html = '<div class="slot-popup-title">Slot ' + (i + 1) + ' · ' + ((slots[i] && slots[i].label) || 'empty') + '</div>';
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
    html += '<div class="slot-popup-note">Swap keeps both streams loaded · Move shifts the rest of the grid along.</div>';
    pop.innerHTML = html;
    document.body.appendChild(pop);
    try {
      const r = (anchorBtn || frames[i]).getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(window.innerWidth - 300, r.left)) + 'px';
      pop.style.top = Math.max(8, Math.min(window.innerHeight - 280, r.bottom + 6)) + 'px';
    } catch (e) {}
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
      try { deckSlotTheaterChrome(); } catch (e) {}
      if (on === false) errorLine.textContent = 'Slot theater off.';
      return false;
    }
    if (document.body.classList.contains('theater')) {
      // Global theater hides the library, which defeats the point.
      document.body.classList.remove('theater');
      const tb = document.getElementById('theaterBtn');
      if (tb) tb.classList.remove('active');
    }
    if (!slots[i]) {
      // Otherwise the grid collapses onto an empty frame and hides every stream.
      errorLine.textContent = 'Slot ' + (i + 1) + ' is empty — load something there before using slot theater.';
      return false;
    }
    DECK_SLOT_THEATER.slot = i;
    document.body.classList.add('slot-theater');
    frames.forEach((f, k) => f.classList.toggle('theater-slot', k === i));
    try { deckSlotTheaterChrome(); } catch (e) {}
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
  function deckAddSlotChrome() {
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
      swap.title = 'Swap / move slot ' + (i + 1) + ' (Alt+X swaps with the next slot)';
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
      th.title = DECK_SLOT_THEATER.slot === i
        ? 'Leave slot theater (Shift+T)'
        : 'Theater this slot — fullsize video, library stays (Shift+T)';
      th.classList.toggle('active', DECK_SLOT_THEATER.slot === i);
    }
  }
  const __deckUpdateSlotChrome = updateSlotChrome;
  updateSlotChrome = function () {
    const r = __deckUpdateSlotChrome.apply(this, arguments);
    try { deckAddSlotChrome(); } catch (e) {}
    // Cheap (signature-gated) state push so a video-wall window tracks every
    // mute / close / load / layout change without its own timer.
    try { deckPushState(false); } catch (e) {}
    return r;
  };
  // A slot's media is rebuilt from scratch in several places (quality change,
  // watchdog retry, swap / move / undo). The rebuild only knows `s.muted`, so a
  // slot silenced by Solo, or one that should be audible while `muted` is set,
  // would come back wrong — and per-slot speed is applied via JS, so it resets.
  function deckReapplySlotMedia(i) {
    const s = slots[i];
    if (!s) return;
    try { applySlotSpeed(i); } catch (e) {}
    try {
      const baked = !!s.muted;
      const want = effectiveMuted(i);
      if (want === baked) {
        // The fresh element already carries the right mute flag. Just resync the
        // cache (and local media volume, which has no URL flag).
        s._appliedMuted = want;
        const media = screens[i] && screens[i].querySelector('video, audio');
        if (media) { try { media.muted = want; } catch (e2) {} }
      } else {
        s._appliedMuted = null;
        applyAudioState(i);
      }
    } catch (e) {}
  }
  const __deckRenderSlot = renderSlot;
  renderSlot = function (i) {
    const r = __deckRenderSlot.apply(this, arguments);
    try { deckReapplySlotMedia(i); } catch (e) {}
    return r;
  };
  const __deckRebuildSlotMedia = rebuildSlotMedia;
  rebuildSlotMedia = function (i) {
    const r = __deckRebuildSlotMedia.apply(this, arguments);
    try { deckReapplySlotMedia(i); } catch (e) {}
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
    } catch (e) {}
  };
  // ——— end: slot swap/move + per-slot theater ———
