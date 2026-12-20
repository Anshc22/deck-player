  // ═══ Slot dock: Media queue / Up next / chat between stream slots ═══
  // The panels never leave .stage (moving a chat webview reloads it, and the
  // panel styling keys off `.stage > …`). Instead the grid gets an extra
  // column between two slot columns and docked panels are laid over it.
  const DOCK = {
    on: { queue: false, related: false, chat: false, xfeed: false },
    after: 1,
    w: 320,
    cell: null,
    active: false,
    drag: null
  };
  const DOCK_IDS = { queue: 'queuePanel', related: 'relatedPanel', chat: 'chatPanel', xfeed: 'xFeedHost' };
  const DOCK_NAMES = { queue: 'Media library', related: 'Up next', chat: 'Chat', xfeed: 'X feed' };
  const DOCK_WEIGHT = { queue: 1, related: 1, chat: 2, xfeed: 2 };
  const DOCK_MIN_W = 200;
  function dockLoad() {
    try {
      const d = JSON.parse(localStorage.getItem('deck_slot_dock_v1') || 'null');
      if (d && typeof d === 'object') {
        Object.keys(DOCK.on).forEach(k => { DOCK.on[k] = !!(d.on && d.on[k]); });
        if (isFinite(d.after) && d.after >= 1) DOCK.after = Math.floor(d.after);
        if (isFinite(d.w) && d.w >= DOCK_MIN_W) DOCK.w = Math.round(d.w);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:25', e); }
  }
  function dockSave() {
    try { localStorage.setItem('deck_slot_dock_v1', JSON.stringify({ on: DOCK.on, after: DOCK.after, w: DOCK.w })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:28', e); }
  }
  function dockPanel(k) { return document.getElementById(DOCK_IDS[k]); }
  function dockShown(k) {
    const p = dockPanel(k);
    if (!p) return false;
    if (k === 'queue') return !document.body.classList.contains('queue-hidden');
    if (k === 'related') return p.style.display !== 'none';
    if (k === 'chat') return !stage.classList.contains('chat-hidden');
    if (k === 'xfeed') return !p.hidden;
    return false;
  }
  // Layouts that already own the grid (focus, per-slot theater, sidebar,
  // audio strip) or the narrow stacked stage leave the panels where they were.
  function dockAllowed() {
    if (typeof deckSessionMainWindow === 'function' && !deckSessionMainWindow()) return false;
    if (playersEl.classList.contains('focus-mode') || playersEl.classList.contains('lay-sidebar') || playersEl.classList.contains('audio-only')) return false;
    if (document.body.classList.contains('slot-theater')) return false;
    try { if (getComputedStyle(stage).flexDirection.indexOf('column') === 0) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:46', e); }
    return true;
  }
  function dockGap(nc) {
    if (nc <= 1) return 1;
    return Math.max(1, Math.min(nc - 1, DOCK.after));
  }
  function dockClearPanel(p) {
    if (!p || !p.classList.contains('in-slot-dock')) return;
    p.classList.remove('in-slot-dock');
    if (p.id === 'queuePanel') dockRail();
    ['position', 'left', 'top', 'width', 'height', 'max-width', 'min-width', 'max-height', 'min-height', 'flex', 'margin', 'z-index'].forEach(prop => p.style.removeProperty(prop));
  }
  // The empty-queue rail yields to the dock (see cvQueueRail).
  function dockRail() { try { cvQueueRail(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:60', e); } }
  function dockClearGrid() {
    playersEl.style.removeProperty('grid-template-columns');
    playersEl.classList.remove('has-slot-dock');
    stage.classList.remove('has-slot-dock');
    frames.forEach(f => { if (f) { f.style.removeProperty('grid-column'); f.style.removeProperty('grid-row'); } });
    if (DOCK.cell && DOCK.cell.parentNode) DOCK.cell.parentNode.removeChild(DOCK.cell);
    Object.keys(DOCK_IDS).forEach(k => dockClearPanel(dockPanel(k)));
    DOCK.active = false;
  }
  function dockCell() {
    if (DOCK.cell) return DOCK.cell;
    const c = document.createElement('div');
    c.className = 'slot-dock-cell';
    c.setAttribute('aria-hidden', 'true');
    const h = document.createElement('div');
    h.className = 'slot-dock-handle';
    h.setAttribute('data-tip', 'Drag to resize the docked panels (double-click resets)');
    h.setAttribute('data-tip-pos', 'below');
    c.appendChild(h);
    dockWireHandle(h);
    DOCK.cell = c;
    return c;
  }
  // Grid columns + explicit slot placement, then overlay the panels.
  function dockApply() {
    DOCK.applies = (DOCK.applies || 0) + 1;
    const want = Object.keys(DOCK.on).filter(k => DOCK.on[k] && dockShown(k));
    // Keep the detached cell for reuse, but do not clear the grid again for
    // that cached node: removing absent classes also re-fires our observer.
    if (!want.length || !dockAllowed()) {
      if (DOCK.active || (DOCK.cell && DOCK.cell.parentNode)) dockClearGrid();
      return false;
    }
    const g = deckGridCurrent();
    const gap = dockGap(g.nc);
    const cols = g.cols.map(v => 'minmax(0, ' + v.toFixed(3) + 'fr)');
    cols.splice(gap, 0, 'minmax(' + DOCK_MIN_W + 'px, ' + DOCK.w + 'px)');
    const tpl = cols.join(' ');
    if (playersEl.style.getPropertyValue('grid-template-columns') !== tpl) playersEl.style.setProperty('grid-template-columns', tpl, 'important');
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (!f) continue;
      if (i >= layoutCount) { f.style.removeProperty('grid-column'); f.style.removeProperty('grid-row'); continue; }
      const col = i % g.nc;
      const row = Math.floor(i / g.nc);
      const gc = String(col + 1 + (col >= gap ? 1 : 0)), gr = String(row + 1);
      if (f.style.getPropertyValue('grid-column') !== gc) f.style.setProperty('grid-column', gc);
      if (f.style.getPropertyValue('grid-row') !== gr) f.style.setProperty('grid-row', gr);
    }
    const cell = dockCell();
    if (cell.parentNode !== playersEl) playersEl.appendChild(cell);
    if (cell.style.gridColumn !== String(gap + 1)) cell.style.gridColumn = String(gap + 1);
    if (cell.style.gridRow !== '1 / span ' + g.nr) cell.style.gridRow = '1 / span ' + g.nr;
    // classList.add rewrites the attribute even when the class is already
    // there, which re-fires the class observer: a dockApply every frame.
    if (!playersEl.classList.contains('has-slot-dock')) playersEl.classList.add('has-slot-dock');
    if (!stage.classList.contains('has-slot-dock')) stage.classList.add('has-slot-dock');
    Object.keys(DOCK_IDS).forEach(k => { if (want.indexOf(k) < 0) dockClearPanel(dockPanel(k)); });
    DOCK.active = true;
    dockPlace(want);
    return true;
  }
  function dockPlace(want) {
    const cell = DOCK.cell;
    if (!cell || !cell.parentNode) return;
    const sr = stage.getBoundingClientRect();
    const cr = cell.getBoundingClientRect();
    if (cr.width < 1 || cr.height < 1) return;
    const gapPx = 8;
    const total = want.reduce((a, k) => a + DOCK_WEIGHT[k], 0);
    const avail = cr.height - gapPx * (want.length - 1);
    let y = cr.top - sr.top - stage.clientTop;
    const x = cr.left - sr.left - stage.clientLeft;
    want.forEach(k => {
      const p = dockPanel(k);
      const h = Math.max(80, Math.floor(avail * DOCK_WEIGHT[k] / total));
      // Keep the cell reserved while X uses the full window. Inline dock
      // geometry must not override its temporary reading view.
      if (p.classList.contains('xf-expanded')) { y += h + gapPx; return; }
      if (!p.classList.contains('in-slot-dock')) {
        p.classList.add('in-slot-dock');
        if (k === 'queue') dockRail();
      }
      const set = (prop, v) => { if (p.style.getPropertyValue(prop) !== v) p.style.setProperty(prop, v, 'important'); };
      set('position', 'absolute');
      set('left', Math.round(x) + 'px');
      set('top', Math.round(y) + 'px');
      set('width', Math.round(cr.width) + 'px');
      set('min-width', '0px');
      set('max-width', 'none');
      set('height', h + 'px');
      set('min-height', '0px');
      set('max-height', 'none');
      set('margin', '0px');
      set('z-index', '7');
      y += h + gapPx;
    });
  }
  let dockRaf = 0;
  function dockSchedule() {
    if (dockRaf) return;
    dockRaf = requestAnimationFrame(() => { dockRaf = 0; try { dockApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:159', e); } });
  }
  // Right edge of the dock column = its width. (The slot edge on its left
  // keeps the grid's own handle, which now slides the dock between slots.)
  function dockWireHandle(h) {
    window.DeckDragControls.bind(h, { start: (e) => {
      e.preventDefault();
      e.stopPropagation();
      const startW = DOCK.cell ? DOCK.cell.getBoundingClientRect().width : DOCK.w;
      DOCK.drag = { x: e.clientX, w: startW };
      document.body.classList.add('grid-resizing');
      document.body.style.cursor = 'col-resize';
    }, move: (_context,ev) => {
        if (!DOCK.drag) return;
        const maxW = Math.max(DOCK_MIN_W, playersEl.getBoundingClientRect().width * 0.6);
        DOCK.w = Math.round(Math.max(DOCK_MIN_W, Math.min(maxW, DOCK.drag.w + (ev.clientX - DOCK.drag.x))));
        dockSchedule();
    }, end: () => {
        if (!DOCK.drag) return;
        DOCK.drag = null;
        document.body.classList.remove('grid-resizing');
        document.body.style.cursor = '';
        dockSave();
    } });
    h.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      DOCK.w = 320;
      dockSave();
      dockSchedule();
    });
  }
  function dockShowPanel(k) {
    try {
      if (k === 'queue') document.body.classList.remove('queue-hidden');
      if (k === 'related') { const p = dockPanel(k); if (p && p.style.display === 'none') { const b = document.getElementById('relatedBtn'); if (b) b.click(); else p.style.display = ''; } }
      if (k === 'chat' && stage.classList.contains('chat-hidden')) { const b = document.getElementById('chatToggle'); if (b) b.click(); }
      if (k === 'xfeed') xfShow();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:209', e); }
  }
  function dockToggle(k, force) {
    if (!DOCK_IDS[k]) return false;
    const on = typeof force === 'boolean' ? force : !DOCK.on[k];
    DOCK.on[k] = on;
    dockSave();
    if (on) dockShowPanel(k);
    dockApply();
    dockSyncButtons();
    const g = deckGridCurrent();
    let msg = DOCK_NAMES[k] + (on ? ' docked between the slots' : ' back in its usual place') + '.';
    if (on && !dockAllowed()) msg = DOCK_NAMES[k] + ' will dock between the slots once you leave focus / theater / sidebar view.';
    else if (on && g.nc < 2) msg = DOCK_NAMES[k] + ' docked beside the slot — it moves between slots once you have two or more side by side.';
    errorLine.textContent = msg;
    return on;
  }
  function dockMove(step) {
    const g = deckGridCurrent();
    if (g.nc < 3) { errorLine.textContent = 'Only one gap between slot columns in this layout.'; return DOCK.after; }
    let a = dockGap(g.nc) + (step || 1);
    if (a > g.nc - 1) a = 1;
    if (a < 1) a = g.nc - 1;
    DOCK.after = a;
    dockSave();
    dockApply();
    errorLine.textContent = 'Dock moved to the gap after slot column ' + a + '.';
    return a;
  }
  function dockSyncButtons() {
    document.querySelectorAll('[data-slot-dock]').forEach(b => {
      const k = b.getAttribute('data-slot-dock');
      const on = !!DOCK.on[k];
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.title = on ? 'Undock ' + DOCK_NAMES[k] + ' (back to its usual place)' : 'Dock ' + DOCK_NAMES[k] + ' between the stream slots';
    });
    Object.keys(DOCK_IDS).forEach(k => {
      const m = document.getElementById('slotDockMenu_' + k);
      if (m) m.textContent = (DOCK.on[k] ? 'Undock ' : 'Dock ') + DOCK_NAMES[k] + (DOCK.on[k] ? '' : ' between slots');
    });
  }
  function dockAddHeaderButton(k, head, before) {
    if (!head || head.querySelector('[data-slot-dock]')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'library-toggle slot-dock-btn';
    b.setAttribute('data-slot-dock', k);
    b.textContent = 'Dock';
    b.addEventListener('click', (e) => { e.stopPropagation(); dockToggle(k); });
    if (before && before.parentNode === head) head.insertBefore(b, before);
    else head.appendChild(b);
  }
  try {
    dockLoad();
    const qp = dockPanel('queue');
    if (qp) dockAddHeaderButton('queue', qp.querySelector('.q-head'), document.getElementById('queueToolsBtn'));
    const rp = dockPanel('related');
    if (rp) dockAddHeaderButton('related', rp.querySelector('.q-head'), document.getElementById('relatedClose'));
    const cp = dockPanel('chat');
    if (cp) dockAddHeaderButton('chat', cp.querySelector('.chat-header'), null);
    dockSyncButtons();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:271', e); }
  // Re-place on anything that moves the grid or shows/hides a panel.
  try {
    const __dockGridApply = deckGridApply;
    deckGridApply = function () {
      const r = __dockGridApply.apply(this, arguments);
      try { dockApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:277', e); }
      return r;
    };
    deckHookAfter('applyLayout', '179-slot-dock', () => {
      try { dockApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:283', e); }
    }, { order: 30 });
    const mo = new MutationObserver(dockSchedule);
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    mo.observe(stage, { attributes: true, attributeFilter: ['class'] });
    mo.observe(playersEl, { attributes: true, attributeFilter: ['class'] });
    const rp = dockPanel('related');
    if (rp) mo.observe(rp, { attributes: true, attributeFilter: ['style'] });
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => { if (DOCK.active) dockSchedule(); });
      ro.observe(playersEl);
      ro.observe(stage);
    }
    window.addEventListener('resize', dockSchedule);
    dockSchedule();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:299', e); }
  try {
    const menu = document.getElementById('moreMenu');
    const add = (id, text, title, fn, sec) => {
      if (!menu || document.getElementById(id)) return;
      const b = document.createElement('button');
      b.type = 'button'; b.id = id; b.textContent = text; b.title = title;
      b.addEventListener('click', fn);
      const s = (typeof deckMenuSection === 'function') ? deckMenuSection(sec) : null;
      (s || menu).appendChild(b);
    };
    add('slotDockMenu_queue', 'Dock Media library between slots', 'Show the Media library in a column between the stream slots', () => dockToggle('queue'), 'View');
    add('slotDockMenu_related', 'Dock Up next between slots', 'Show Up next in a column between the stream slots', () => dockToggle('related'), 'View');
    add('slotDockMenu_chat', 'Dock Chat between slots', 'Show chat in a column between the stream slots', () => dockToggle('chat'), 'View');
    add('slotDockMenu_xfeed', 'Dock X feed between slots', 'Show X feed independently in a column between the stream slots', () => dockToggle('xfeed'), 'View');
    add('slotDockMenu_move', 'Move slot dock to next gap', 'With 3+ slot columns, step the docked panels to the next gap between columns', () => dockMove(1), 'View');
    Object.assign(DECK_MENU_ICONS, { slotDockMenu_queue: 'dockLibrary', slotDockMenu_related: 'dockRelated', slotDockMenu_chat: 'dockChat', slotDockMenu_xfeed: 'dockFeed', slotDockMenu_move: 'dockSwap' });
    dockSyncButtons();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:317', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Dock / undock Media library between slots', run: () => dockToggle('queue'), hay: 'dock library queue between slots middle column panel undock' },
      { label: 'Dock / undock Up next between slots', run: () => dockToggle('related'), hay: 'dock up next related suggestions between slots middle column panel undock' },
      { label: 'Dock / undock Chat between slots', run: () => dockToggle('chat'), hay: 'dock chat between slots middle column panel undock center' },
      { label: 'Dock / undock X feed between slots', run: () => dockToggle('xfeed'), hay: 'dock x twitter feed between slots middle column panel undock center' },
      { label: 'Move slot dock to the next gap', run: () => dockMove(1), hay: 'dock move gap column between slots shift' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:326', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      slotDock: (k, on) => dockToggle(k, on),
      slotDockMove: (s) => dockMove(s),
      slotDockState: () => ({ on: Object.assign({}, DOCK.on), after: DOCK.after, w: DOCK.w, active: DOCK.active, applies: DOCK.applies || 0 })
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('179-slot-dock:333', e); }
  // ——— end: slot dock ———
