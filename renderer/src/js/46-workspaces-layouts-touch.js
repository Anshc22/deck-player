  // ——— Workspaces ———
  // Presets become named workspaces: besides the slots and their volumes they
  // keep where the chat is (shown / width / side / tabs-stack-merged / which
  // tab), the grid splits, the slot arrangement, the active slot and theater.
  function deckWorkspaceState() {
    let snap = 'right';
    try { snap = localStorage.getItem('deck_chat_snap') || 'right'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:7', e); }
    return {
      chatVisible: !!chatVisible, chatWidth: Math.round(chatWidth), chatSnap: snap,
      chatView: chatStackAll || 'tabs', chatTab: activeChatTab,
      splits: DECK_GRID.splits[deckGridKey()] ? JSON.parse(JSON.stringify(DECK_GRID.splits[deckGridKey()])) : null,
      arrange: deckArrange(), activeSlot,
      theater: document.body.classList.contains('theater'),
      slotTheater: DECK_SLOT_THEATER.slot
    };
  }
  function deckWorkspaceApply(ws) {
    if (!ws) return;
    try { setChatVisible(ws.chatVisible !== false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:19', e); }
    try { if (ws.chatWidth) { chatWidth = Math.min(DECK_PANEL_W_CAP, Math.max(180, ws.chatWidth)); applyChatWidth(); localStorage.setItem('deck_chat_width', String(chatWidth)); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:20', e); }
    try { if (ws.chatSnap) applyChatSnap(ws.chatSnap); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:21', e); }
    try {
      if (ws.chatView && ws.chatView !== chatStackAll) {
        chatStackAll = ws.chatView;
        localStorage.setItem('deck_chat_view', chatStackAll);
        const lab = { tabs: 'Chat layout: tabs', stack: 'Chat layout: stack', grid: 'Chat layout: grid', merged: 'Chat layout: merged' };
        if (chatAllToggle) { chatAllToggle.textContent = lab[chatStackAll] || lab.tabs; chatAllToggle.classList.toggle('active', chatStackAll !== 'tabs'); try { deckApplyIcons(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:27', e); } }
      }
      if (typeof ws.chatTab === 'number') activeChatTab = ws.chatTab;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:30', e); }
    try {
      // Stack sizes and grid splits are stored apart; restore into the one this workspace uses.
      const key = deckGridKey(ws.arrange || 'grid');
      if (ws.splits) DECK_GRID.splits[key] = ws.splits; else delete DECK_GRID.splits[key];
      deckGridPersist(); deckGridApply();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:36', e); }
    try { deckSetArrange(ws.arrange || 'grid'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:37', e); }
    try { if (typeof ws.activeSlot === 'number') setActiveSlot(ws.activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:38', e); }
    {
      try { refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:40', e); }
      try { if (ws.slotTheater >= 0 && slots[ws.slotTheater]) deckSetSlotTheater(ws.slotTheater, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:41', e); }
      try { if (!(ws.slotTheater >= 0)) deckSetSlotTheater(-1, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:42', e); }
      try { if (!!ws.theater !== document.body.classList.contains('theater')) toggleTheater(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:43', e); }
    }
  }
  function deckPresetStamp(name) {
    const p = name ? presets.find(x => x.name === name) : presets[presets.length - 1];
    if (!p) return;
    p.ws = p.ws || deckWorkspaceState();
    p.savedAt = p.savedAt || Date.now();
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:51', e); }
  }
  try {
    const __savePreset = savePreset;
    savePreset = async function() {
      const before = presets.length ? presets[presets.length - 1] : null;
      const r = await __savePreset.apply(this, arguments);
      const last = presets.length ? presets[presets.length - 1] : null;
      if (last && last !== before) deckPresetStamp(last.name);
      try { renderPresets(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:60', e); }
      return r;
    };
    const __savePresetNamed = deckSavePresetNamed;
    deckSavePresetNamed = async function(name) {
      const r = await __savePresetNamed.apply(this, arguments);
      deckPresetStamp(String(name || '').trim() || null);
      return r;
    };
    const __loadPreset = loadPreset;
    loadPreset = function(pr) {
      const r = __loadPreset.apply(this, arguments);
      // Session restore applies workspace state after its players are ready.
      try { errorLine.textContent = 'Workspace “' + pr.name + '” loaded' + (pr.ws ? ' (slots, volumes, chat, layout)' : '') + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:73', e); }
      return r;
    };
    // Row labels: "Workspaces", "Save current" → "Save workspace…".
    const __renderPresets = renderPresets;
    renderPresets = function() {
      const r = __renderPresets.apply(this, arguments);
      try {
        if (!presetRow) return r;
        const first = presetRow.querySelector('button');
        if (first) { first.innerHTML = deckIcon('save') + ' Save workspace…'; first.title = 'Save the slots, volumes, chat position and layout as a named workspace'; }
        presetRow.querySelectorAll('button').forEach((b, i) => {
          if (i === 0) return;
          const pr = presets[i - 1];
          if (pr) b.title = 'Load “' + pr.name + '” — ' + ((pr.slots || []).filter(Boolean).length) + ' slot(s)' + (pr.ws ? ', chat ' + (pr.ws.chatVisible ? pr.ws.chatSnap + ' ' + pr.ws.chatWidth + 'px' : 'hidden') + ', ' + (pr.ws.arrange || 'grid') : '') + ' · right-click to delete';
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:89', e); }
      return r;
    };
    if (presetsBtn) { presetsBtn.textContent = 'Workspaces'; presetsBtn.title = 'Workspaces: named sets of slots, volumes, chat position and layout'; }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:93', e); }

  // ——— Slot arrangement: grid · vertical stack · sidebar ———
  // For portrait monitors. Stack = one column; sidebar = the active slot big
  // with the rest beside it (below it when the window is taller than wide).
  function deckArrange() { try { return localStorage.getItem('deck_slot_arrange') || 'grid'; } catch (e) { return 'grid'; } }
  function deckApplyArrange() {
    const a = deckArrange();
    playersEl.classList.toggle('lay-stack', a === 'stack' && layoutCount > 1);
    playersEl.classList.toggle('lay-sidebar', a === 'sidebar' && layoutCount > 1);
    playersEl.style.setProperty('--lay-n', String(layoutCount));
    playersEl.style.setProperty('--side-n', String(Math.max(1, layoutCount - 1)));
    // Keep Slot 1 in the primary position; activating another slot never moves it to 1st place.
    try { frames.forEach((f, k) => f.classList.toggle('lay-main', k === 0)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:main', e); }
    const sel = document.getElementById('setSlotArrange');
    if (sel && sel.value !== a) sel.value = a;
    // Clear/recompute grid-only last-row fill and aspect spans when arrangement changes.
    try { if (typeof deckApplyLastRowFill === 'function') deckApplyLastRowFill(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:fill', e); }
    try { if (typeof autoLayoutApply === 'function') autoLayoutApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:al', e); }
    // Stack and grid keep separate sizes and handles.
    try { deckGridApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:108', e); }
  }
  function deckSetArrange(a) {
    a = a === 'stack' || a === 'sidebar' ? a : 'grid';
    try { localStorage.setItem('deck_slot_arrange', a); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:112', e); }
    deckApplyArrange();
  }
  try {
    deckHookAfter('applyLayout', '46-arrange', () => { deckApplyArrange(); }, { order: 10 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:118', e); }
  deckApplyArrange();
  (function() {
    const sel = document.getElementById('setSlotArrange');
    if (sel) sel.addEventListener('change', () => deckSetArrange(sel.value));
  })();
  // The layout popup (header "N streams") gets an Arrangement row.
  deckBodyObserve((ms) => {
    ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.nodeType !== 1 || !n.classList || !n.classList.contains('slot-popup') || !n.querySelector('button[data-n]') || n.querySelector('.lay-arrange')) return;
      const cur = deckArrange();
      const row = document.createElement('div');
      row.className = 'slot-popup-opts lay-arrange';
      row.innerHTML = [['grid', 'grid', 'Grid'], ['stack', 'text', 'Stack'], ['sidebar', 'layout', 'Sidebar']].map(([k, ic, lab]) =>
        '<button type="button" data-arr="' + k + '"' + (k === cur ? ' class="on"' : '') + ' title="' + { grid: 'Equal grid — drag edges to resize', stack: 'Equal vertical stack — drag edges to resize', sidebar: 'Slot 1 beside the rest — drag edges to resize' }[k] + '">' + deckIcon(ic) + ' ' + lab + '</button>').join('') +
        '<button type="button" data-arr-reset="1" title="Reset custom slot sizes to default (Alt+G)">' + deckIcon('refresh') + ' Reset</button>';
      const title = document.createElement('div');
      title.className = 'slot-popup-title lay-arrange-title';
      title.textContent = 'Arrangement';
      const note = n.querySelector('.slot-popup-note');
      n.insertBefore(title, note);
      n.insertBefore(row, note);
      row.querySelectorAll('button[data-arr]').forEach(b => b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deckSetArrange(b.dataset.arr);
        row.querySelectorAll('button[data-arr]').forEach(x => x.classList.toggle('on', x === b));
      }));
      const rst = row.querySelector('button[data-arr-reset]');
      if (rst) rst.addEventListener('click', (ev) => {
        ev.stopPropagation();
        try { if (typeof deckGridReset === 'function') deckGridReset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:reset', e); }
      });
    }));
  }, { subtree: false });
  // Sidebar: Slot 1 stays in the primary position; activating another slot
  // highlights it in place without reordering it to 1st place.
  try {
    frames.forEach((f, k) => f.classList.toggle('lay-main', k === 0));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:156', e); }

  // ——— Touch mode ———
  function deckTouchPref() { try { return localStorage.getItem('deck_touch_mode') || 'auto'; } catch (e) { return 'auto'; } }
  function deckApplyTouch() {
    const p = deckTouchPref();
    let on = p === 'on';
    if (p === 'auto') { try { on = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1 && window.matchMedia('(hover: none)').matches; } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:163', e); } }
    document.documentElement.classList.toggle('touch-mode', !!on);
    const sel = document.getElementById('setTouchMode');
    if (sel && sel.value !== p) sel.value = p;
  }
  (function() {
    const sel = document.getElementById('setTouchMode');
    if (sel) sel.addEventListener('change', () => { try { localStorage.setItem('deck_touch_mode', sel.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:170', e); } deckApplyTouch(); });
    try { window.matchMedia('(pointer: coarse)').addEventListener('change', deckApplyTouch); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:171', e); }
  })();
  deckApplyTouch();

  try {
    deckPaletteExtra.push(
      { label: 'Arrangement: grid', run: () => deckSetArrange('grid'), icon: 'grid', hay: 'layout slots' },
      { label: 'Arrangement: vertical stack (portrait)', run: () => deckSetArrange('stack'), icon: 'text', hay: 'layout portrait column' },
      { label: 'Arrangement: sidebar (one big + the rest)', run: () => deckSetArrange('sidebar'), icon: 'layout', hay: 'layout portrait' },
      { label: 'Touch mode: toggle', run: () => { const on = document.documentElement.classList.contains('touch-mode'); try { localStorage.setItem('deck_touch_mode', on ? 'off' : 'on'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:180', e); } deckApplyTouch(); errorLine.textContent = 'Touch mode ' + (on ? 'off' : 'on') + '.'; }, icon: 'touch', hay: 'tablet bigger buttons' },
      { label: 'Save workspace…', run: () => savePreset(), icon: 'save', hay: 'preset layout' }
    );
    Object.assign(window.__deck25, {
      workspaceState: () => deckWorkspaceState(),
      saveWorkspace: (name) => deckSavePresetNamed(name),
      workspaces: () => JSON.parse(JSON.stringify(presets)),
      loadWorkspace: (name) => { const p = presets.find(x => x.name === name); if (p) loadPreset(p); return !!p; },
      arrange: (a) => { if (a) deckSetArrange(a); return deckArrange(); },
      chatSnap: (m) => { applyChatSnap(m); return m; },
      chatWidth: (w) => { chatWidth = Math.min(DECK_PANEL_W_CAP, Math.max(180, w)); applyChatWidth(); return chatWidth; },
      touch: (v) => { if (v) { localStorage.setItem('deck_touch_mode', v); deckApplyTouch(); } return document.documentElement.classList.contains('touch-mode'); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:193', e); }

  // Toggles that rewrite their own label (Hide chat, Chats: tabs, N streams…)
  // get their icon back at once, not on the next 5 s sweep.
  try {
    ['header', '.chat-head', '.chat-toolbar', '#queueTools', '.queue-head'].forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => new MutationObserver(() => deckApplyIconsSoon()).observe(el, { childList: true, subtree: true, characterData: true }));
    });
    if (chatAllToggle) new MutationObserver(() => deckApplyIconsSoon()).observe(chatAllToggle, { childList: true, characterData: true, subtree: true });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('46-workspaces-layouts-touch:202', e); }
