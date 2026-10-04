  // ——— Workspaces ———
  // Presets become named workspaces: besides the slots and their volumes they
  // keep where the chat is (shown / width / side / tabs-stack-merged / which
  // tab), the grid splits, the slot arrangement, the active slot and theater.
  function deckWorkspaceState() {
    let snap = 'right';
    try { snap = localStorage.getItem('deck_chat_snap') || 'right'; } catch (e) {}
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
    try { setChatVisible(ws.chatVisible !== false); } catch (e) {}
    try { if (ws.chatWidth) { chatWidth = Math.min(720, Math.max(180, ws.chatWidth)); applyChatWidth(); localStorage.setItem('deck_chat_width', String(chatWidth)); } } catch (e) {}
    try { if (ws.chatSnap) applyChatSnap(ws.chatSnap); } catch (e) {}
    try {
      if (ws.chatView && ws.chatView !== chatStackAll) {
        chatStackAll = ws.chatView;
        localStorage.setItem('deck_chat_view', chatStackAll);
        const lab = { tabs: 'Chats: tabs', stack: 'Chats: stack', merged: 'Chats: merged' };
        if (chatAllToggle) { chatAllToggle.textContent = lab[chatStackAll] || lab.tabs; chatAllToggle.classList.toggle('active', chatStackAll !== 'tabs'); try { deckApplyIcons(); } catch (e) {} }
      }
      if (typeof ws.chatTab === 'number') activeChatTab = ws.chatTab;
    } catch (e) {}
    try {
      // Stack sizes and grid splits are stored apart; restore into the one this workspace uses.
      const key = ws.arrange === 'stack' && layoutCount > 1 ? 'stack-' + layoutCount : String(layoutCount);
      if (ws.splits) DECK_GRID.splits[key] = ws.splits; else delete DECK_GRID.splits[key];
      deckGridPersist(); deckGridApply();
    } catch (e) {}
    try { deckSetArrange(ws.arrange || 'grid'); } catch (e) {}
    try { if (typeof ws.activeSlot === 'number') setActiveSlot(ws.activeSlot); } catch (e) {}
    setTimeout(() => {
      try { refreshChats(); } catch (e) {}
      try { if (ws.slotTheater >= 0 && slots[ws.slotTheater]) deckSetSlotTheater(ws.slotTheater, true); } catch (e) {}
      try { if (ws.theater && !document.body.classList.contains('theater')) toggleTheater(); } catch (e) {}
    }, 1500);
  }
  function deckPresetStamp(name) {
    const p = name ? presets.find(x => x.name === name) : presets[presets.length - 1];
    if (!p) return;
    p.ws = deckWorkspaceState();
    p.savedAt = p.savedAt || Date.now();
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch (e) {}
  }
  try {
    const __savePreset = savePreset;
    savePreset = async function() {
      const before = presets.length ? presets[presets.length - 1] : null;
      const r = await __savePreset.apply(this, arguments);
      const last = presets.length ? presets[presets.length - 1] : null;
      if (last && last !== before) deckPresetStamp(last.name);
      try { renderPresets(); } catch (e) {}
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
      if (pr && pr.ws) deckWorkspaceApply(pr.ws);
      try { errorLine.textContent = 'Workspace “' + pr.name + '” loaded' + (pr.ws ? ' (slots, volumes, chat, layout)' : '') + '.'; } catch (e) {}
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
      } catch (e) {}
      return r;
    };
    if (presetsBtn) { presetsBtn.textContent = 'Workspaces'; presetsBtn.title = 'Workspaces: named sets of slots, volumes, chat position and layout'; }
  } catch (e) {}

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
    const sel = document.getElementById('setSlotArrange');
    if (sel && sel.value !== a) sel.value = a;
    // Stack and grid keep separate sizes and handles.
    try { deckGridApply(); } catch (e) {}
  }
  function deckSetArrange(a) {
    a = a === 'stack' || a === 'sidebar' ? a : 'grid';
    try { localStorage.setItem('deck_slot_arrange', a); } catch (e) {}
    deckApplyArrange();
  }
  try {
    const __applyLayoutArr = applyLayout;
    applyLayout = function() { const r = __applyLayoutArr.apply(this, arguments); deckApplyArrange(); return r; };
  } catch (e) {}
  deckApplyArrange();
  (function() {
    const sel = document.getElementById('setSlotArrange');
    if (sel) sel.addEventListener('change', () => deckSetArrange(sel.value));
  })();
  // The layout popup (header "N streams") gets an Arrangement row.
  new MutationObserver((ms) => {
    ms.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.nodeType !== 1 || !n.classList || !n.classList.contains('slot-popup') || !n.querySelector('button[data-n]') || n.querySelector('.lay-arrange')) return;
      const cur = deckArrange();
      const row = document.createElement('div');
      row.className = 'slot-popup-opts lay-arrange';
      row.innerHTML = [['grid', 'grid', 'Grid'], ['stack', 'text', 'Stack'], ['sidebar', 'layout', 'Sidebar']].map(([k, ic, lab]) =>
        '<button type="button" data-arr="' + k + '"' + (k === cur ? ' class="on"' : '') + ' title="' + { grid: 'Even grid', stack: 'All slots in one column (portrait monitors)', sidebar: 'Active slot big, the rest beside it' }[k] + '">' + deckIcon(ic) + ' ' + lab + '</button>').join('');
      const title = document.createElement('div');
      title.className = 'slot-popup-title lay-arrange-title';
      title.textContent = 'Arrangement';
      const note = n.querySelector('.slot-popup-note');
      n.insertBefore(title, note);
      n.insertBefore(row, note);
      row.querySelectorAll('button[data-arr]').forEach(b => b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deckSetArrange(b.dataset.arr);
        row.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      }));
    }));
  }).observe(document.body, { childList: true });
  // Sidebar: the active slot is the big one.
  try {
    const __setActiveArr = setActiveSlot;
    setActiveSlot = function(i) {
      const r = __setActiveArr.apply(this, arguments);
      try { frames.forEach((f, k) => f.classList.toggle('lay-main', k === activeSlot)); } catch (e) {}
      return r;
    };
    frames.forEach((f, k) => f.classList.toggle('lay-main', k === activeSlot));
  } catch (e) {}

  // ——— Touch mode ———
  function deckTouchPref() { try { return localStorage.getItem('deck_touch_mode') || 'auto'; } catch (e) { return 'auto'; } }
  function deckApplyTouch() {
    const p = deckTouchPref();
    let on = p === 'on';
    if (p === 'auto') { try { on = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1 && window.matchMedia('(hover: none)').matches; } catch (e) {} }
    document.documentElement.classList.toggle('touch-mode', !!on);
    const sel = document.getElementById('setTouchMode');
    if (sel && sel.value !== p) sel.value = p;
  }
  (function() {
    const sel = document.getElementById('setTouchMode');
    if (sel) sel.addEventListener('change', () => { try { localStorage.setItem('deck_touch_mode', sel.value); } catch (e) {} deckApplyTouch(); });
    try { window.matchMedia('(pointer: coarse)').addEventListener('change', deckApplyTouch); } catch (e) {}
  })();
  deckApplyTouch();

  try {
    deckPaletteExtra.push(
      { label: 'Arrangement: grid', run: () => deckSetArrange('grid'), icon: 'grid', hay: 'layout slots' },
      { label: 'Arrangement: vertical stack (portrait)', run: () => deckSetArrange('stack'), icon: 'text', hay: 'layout portrait column' },
      { label: 'Arrangement: sidebar (one big + the rest)', run: () => deckSetArrange('sidebar'), icon: 'layout', hay: 'layout portrait' },
      { label: 'Touch mode: toggle', run: () => { const on = document.documentElement.classList.contains('touch-mode'); try { localStorage.setItem('deck_touch_mode', on ? 'off' : 'on'); } catch (e) {} deckApplyTouch(); errorLine.textContent = 'Touch mode ' + (on ? 'off' : 'on') + '.'; }, icon: 'touch', hay: 'tablet bigger buttons' },
      { label: 'Save workspace…', run: () => savePreset(), icon: 'save', hay: 'preset layout' }
    );
    Object.assign(window.__deck25, {
      workspaceState: () => deckWorkspaceState(),
      saveWorkspace: (name) => deckSavePresetNamed(name),
      workspaces: () => JSON.parse(JSON.stringify(presets)),
      loadWorkspace: (name) => { const p = presets.find(x => x.name === name); if (p) loadPreset(p); return !!p; },
      arrange: (a) => { if (a) deckSetArrange(a); return deckArrange(); },
      chatSnap: (m) => { applyChatSnap(m); return m; },
      chatWidth: (w) => { chatWidth = Math.min(720, Math.max(180, w)); applyChatWidth(); return chatWidth; },
      touch: (v) => { if (v) { localStorage.setItem('deck_touch_mode', v); deckApplyTouch(); } return document.documentElement.classList.contains('touch-mode'); }
    });
  } catch (e) {}

  // Toggles that rewrite their own label (Hide chat, Chats: tabs, N streams…)
  // get their icon back at once, not on the next 5 s sweep.
  try {
    ['header', '.chat-head', '.chat-toolbar', '#queueTools', '.queue-head'].forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => new MutationObserver(() => deckApplyIconsSoon()).observe(el, { childList: true, subtree: true, characterData: true }));
    });
    if (chatAllToggle) new MutationObserver(() => deckApplyIconsSoon()).observe(chatAllToggle, { childList: true, characterData: true, subtree: true });
  } catch (e) {}
