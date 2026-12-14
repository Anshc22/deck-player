  // ═══ Arrow-key grid navigation ═══
  // Arrow keys move the active slot to the nearest slot in that direction
  // (by on-screen position, so custom grids and theater layouts work too).
  // Alt+Arrow always does; plain arrows only when nothing else wants them —
  // no text field, list, menu or dialog has focus, two or more slots are on
  // screen, and the active slot isn't a local file (its player keeps arrows
  // for seek / volume). The moved-to slot flashes a focus ring + its number.
  // Settings ▸ Layout & behavior ▸ "Arrow keys move between slots".
  function gnOn() { try { return localStorage.getItem('deck_arrow_nav') !== '0'; } catch (e) { return true; } }
  function gnVisible() {
    const n = typeof layoutCount === 'number' ? layoutCount : MAX_SLOTS;
    const out = [];
    for (let i = 0; i < Math.min(n, MAX_SLOTS); i++) {
      const fr = frames[i];
      if (!fr || fr.offsetParent === null) continue;
      const r = fr.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) continue;
      out.push({ i, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2 });
    }
    return out;
  }
  // Nearest slot whose centre lies in the direction (overlapping rows /
  // columns preferred), or -1.
  function gnPick(from, dir, all) {
    const me = all.find(x => x.i === from);
    if (!me) return all.length ? all[0].i : -1;
    let best = -1, bestScore = Infinity;
    all.forEach((o) => {
      if (o.i === from) return;
      const dx = o.cx - me.cx, dy = o.cy - me.cy;
      const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
      if (along <= 4) return;
      const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
      // Same row / column (overlapping span) beats a closer diagonal.
      const overlap = dir === 'left' || dir === 'right'
        ? Math.min(me.r.bottom, o.r.bottom) - Math.max(me.r.top, o.r.top) > 4
        : Math.min(me.r.right, o.r.right) - Math.max(me.r.left, o.r.left) > 4;
      const score = along + across * 2 + (overlap ? 0 : 100000);
      if (score < bestScore) { bestScore = score; best = o.i; }
    });
    return best;
  }
  function gnFlash(i) {
    const fr = frames[i];
    if (!fr) return;
    fr.classList.remove('kb-nav');
    void fr.offsetWidth;
    fr.classList.add('kb-nav');
    let b = fr.querySelector(':scope > .kb-nav-badge');
    if (!b) { b = document.createElement('div'); b.className = 'kb-nav-badge'; b.setAttribute('aria-hidden', 'true'); fr.appendChild(b); }
    b.textContent = String(i + 1);
    clearTimeout(fr._kbNavT);
    fr._kbNavT = setTimeout(() => { fr.classList.remove('kb-nav'); }, 1400);
  }
  function gnMove(dir) {
    const all = gnVisible();
    if (all.length < 2) return false;
    const to = gnPick(typeof activeSlot === 'number' ? activeSlot : 0, dir, all);
    if (to < 0) return false;
    try { setActiveSlot(to); } catch (e) { return false; }
    gnFlash(to);
    try {
      const s = slots[to];
      let name = '';
      try { name = s ? String(deckFriendlyLabel(s.url, s.label || s.url)).slice(0, 60) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('195-grid-nav:65', e); }
      const live = document.getElementById('gnLive') || (() => { const d = document.createElement('div'); d.id = 'gnLive'; d.className = 'sr-only'; d.setAttribute('aria-live', 'polite'); document.body.appendChild(d); return d; })();
      live.textContent = 'Slot ' + (to + 1) + (name ? ': ' + name : ' (empty)');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('195-grid-nav:68', e); }
    return true;
  }
  // Does something focused own the arrow keys?
  function gnBusy(t) {
    if (document.querySelector('.modal-backdrop.open, .palette-backdrop.open, .deck-ctx-menu, .slot-popup, .sp-menu, .menu.open, #moreMenu.open')) return true;
    if (!t || t === document.body || t === document.documentElement) return false;
    const tag = t.tagName || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return true;
    if (t.closest('[role=listbox], [role=menu], [role=grid], [role=tree], [role=tablist], [role=slider], [role=scrollbar], .queue-item, .ls-list, .ev-list, .hist-stats, .chips, #favChips, .lg-head, .settings, #library, .library, #queuePanel, #chatPanel, .chat-list')) return true;
    // A focused slot (or its player chrome) is fine; any other focused control keeps its keys.
    if (t.closest('.screen-frame')) return false;
    return !!t.closest('button, a, [tabindex]') && !t.closest('#players');
  }
  function gnLocalActive() {
    try { const sc = screens[activeSlot]; return !!(sc && sc.querySelector('video.nv-main') && slots[activeSlot] && /^(file:|local)/.test(String((parseUrl(slots[activeSlot].url) || {}).kind || slots[activeSlot].url))); } catch (e) { return false; }
  }
  window.addEventListener('keydown', (e) => {
    try {
      const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
      if (!dir || e.ctrlKey || e.metaKey || e.shiftKey || !gnOn()) return;
      if (e.altKey) {
        if (gnBusy(e.target) && /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
      } else {
        if (gnBusy(e.target) || gnLocalActive()) return;
      }
      if (gnMove(dir)) { e.preventDefault(); e.stopPropagation(); }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('195-grid-nav:95', err); }
  }, true);
  try {
    deckPaletteExtra.push(
      { label: 'Arrow keys move between slots: on / off', run: () => { const on = !gnOn(); try { localStorage.setItem('deck_arrow_nav', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('195-grid-nav:99', e); } errorLine.textContent = 'Arrow-key slot navigation ' + (on ? 'on' : 'off') + '.'; }, hay: 'arrow keys navigate slots grid move focus keyboard' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('195-grid-nav:101', e); }
  // Settings row (Layout & behavior).
  deckSettingsToggle({ id: 'setArrowNav', key: 'deck_arrow_nav', def: true, section: 'Layout & behavior',
    label: 'Arrow keys move between slots', hint: 'Alt+Arrow always does; plain arrows when no list, field or menu has focus. Local files keep arrows for seek / volume.' });
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      gridNav: (dir) => gnMove(dir),
      gridActive: () => activeSlot,
      gridPick: (from, dir) => gnPick(from, dir, gnVisible())
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('195-grid-nav:111', e); }
