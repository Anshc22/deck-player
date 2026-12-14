  // ═══ Slot picker with faces ═══
  // The "Slot N · title" picker shows the channel's profile picture and the
  // platform's icon, closed and open. A native <select> can't hold images, so
  // a button + list sits in its place; the select stays (hidden) as the
  // source of truth, and picking still fires its change event.
  const SP = { face: null, menu: null };
  function spIcons(url, size) {
    let av = '', plat = '';
    try { av = deckAvatarTag(url, size); } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:9', e); }
    try {
      const p = parseUrl(String(url || ''));
      if (!deckAvHasPlat(av)) plat = deckSiteIcon(url, (p && p.kind) || '', 'sp-plat') || '';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:13', e); }
    return av + plat;
  }
  function spRowHtml(i, withIcons) {
    const s = slots[i];
    const lab = s ? slotDisplayLabel(i) : 'empty';
    return '<span class="sp-num">' + (i + 1) + '</span>' + (s && withIcons ? '<span class="sp-ic">' + spIcons(s.url, 18) + '</span>' : '') +
      '<span class="sp-tx">' + escHtml(s ? lab : 'Empty') + '</span>';
  }
  function spPaint() {
    try {
      const sel = slotPicker;
      if (!sel) return;
      if (!SP.face) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'slot-picker sp-face';
        b.setAttribute('aria-haspopup', 'listbox');
        sel.insertAdjacentElement('beforebegin', b);
        sel.classList.add('sp-hidden');
        sel.setAttribute('aria-hidden', 'true');
        sel.tabIndex = -1;
        b.addEventListener('click', (e) => { e.stopPropagation(); SP.menu ? spClose() : spOpen(); });
        b.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!SP.menu) spOpen(); }
        });
        SP.face = b;
      }
      const i = activeSlot, s = slots[i];
      SP.face.innerHTML = '<span class="sp-ic">' + (s ? spIcons(s.url, 20) : '') + '</span><span class="sp-tx">Slot ' + (i + 1) + (s ? ' · ' + escHtml(slotDisplayLabel(i)) : '') + '</span><span class="sp-caret" aria-hidden="true"></span>';
      SP.face.title = 'Slot ' + (i + 1) + (s ? ' · ' + (s.label || '') : ' (empty)') + ' — pick the slot links play in';
      if (SP.menu) spFill();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:45', e); }
  }
  function spRange() {
    let hi = -1;
    for (let k = 0; k < MAX_SLOTS; k++) if (slots[k]) hi = k;
    // Every slot in the grid, plus one more so a new slot is one click away.
    return Math.min(MAX_SLOTS, Math.max(layoutCount, hi + 1, activeSlot + 1) + 1);
  }
  function spFill() {
    const m = SP.menu;
    const n = spRange();
    let html = '';
    for (let k = 0; k < n; k++) {
      html += '<div class="sp-opt' + (k === activeSlot ? ' on' : '') + (slots[k] ? '' : ' empty') + (k >= layoutCount ? ' grows' : '') + '" role="option" data-i="' + k + '" aria-selected="' + (k === activeSlot) + '">' + spRowHtml(k, true) +
        (k >= layoutCount ? '<span class="sp-grow">adds a slot</span>' : '') + '</div>';
    }
    m.innerHTML = html;
    m.querySelectorAll('.sp-opt').forEach((o) => { if (+o.dataset.i === SP.hi) o.classList.add('hi'); });
  }
  function spPick(i) {
    spClose();
    try {
      const idx = Math.max(0, Math.min(MAX_SLOTS - 1, Number(i) || 0));
      if (typeof ensureLayoutForSlot === 'function') ensureLayoutForSlot(idx);
      slotPicker.value = String(idx);
      slotPicker.dispatchEvent(new Event('change', { bubbles: true }));
      spPaint();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:66', e); }
    try { SP.face.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:67', e); }
  }
  function spOpen() {
    spClose();
    const m = document.createElement('div');
    m.className = 'sp-menu';
    m.setAttribute('role', 'listbox');
    m.setAttribute('aria-label', 'Target stream slot');
    SP.menu = m; SP.hi = activeSlot;
    spFill();
    document.body.appendChild(m);
    const r = SP.face.getBoundingClientRect();
    m.style.minWidth = Math.max(260, r.width) + 'px';
    m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.left)) + 'px';
    const h = m.offsetHeight;
    m.style.top = (r.top - h - 6 >= 8 ? r.top - h - 6 : Math.min(window.innerHeight - h - 8, r.bottom + 6)) + 'px';
    SP.face.setAttribute('aria-expanded', 'true');
    m.addEventListener('click', (e) => { const o = e.target.closest('.sp-opt'); if (o) { e.stopPropagation(); spPick(+o.dataset.i); } });
    m.addEventListener('mousemove', (e) => { const o = e.target.closest('.sp-opt'); if (o && +o.dataset.i !== SP.hi) { SP.hi = +o.dataset.i; m.querySelectorAll('.sp-opt').forEach(x => x.classList.toggle('hi', x === o)); } });
    SP.away = (e) => { if (!m.contains(e.target) && e.target !== SP.face && !SP.face.contains(e.target)) spClose(); };
    SP.key = (e) => {
      const n = spRange();
      if (['Escape', 'ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) || (/^[1-9]$/.test(e.key) && +e.key <= n)) e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); spClose(); try { SP.face.focus(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:90', err); } return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); SP.hi = (SP.hi + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; spFill(); const o = m.querySelector('.sp-opt.hi'); if (o) o.scrollIntoView({ block: 'nearest' }); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); spPick(SP.hi); return; }
      if (e.key === 'Tab') { spClose(); return; }
      if (/^[1-9]$/.test(e.key) && +e.key <= n) { e.preventDefault(); spPick(+e.key - 1); }
    };
    setTimeout(() => { document.addEventListener('pointerdown', SP.away, true); document.addEventListener('keydown', SP.key, true); }, 0);
  }
  function spClose() {
    if (!SP.menu) return;
    try { SP.menu.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:100', e); }
    SP.menu = null;
    try { SP.face.setAttribute('aria-expanded', 'false'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:102', e); }
    document.removeEventListener('pointerdown', SP.away, true);
    document.removeEventListener('keydown', SP.key, true);
  }
  try {
    const __uspIcons = updateSlotPicker;
    updateSlotPicker = function() { const r = __uspIcons.apply(this, arguments); spPaint(); return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:109', e); }
  // Avatars arrive later: repaint when they land.
  try {
    const __refAvSp = deckRefreshAvatars;
    deckRefreshAvatars = function() { const r = __refAvSp.apply(this, arguments); setTimeout(spPaint, 350); return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:114', e); }
  setTimeout(spPaint, 0);
  try {
    Object.assign(window.__deck25, {
      slotPickerOpen: () => { spOpen(); return SP.menu ? SP.menu.querySelectorAll('.sp-opt').length : 0; },
      slotPickerPick: (i) => spPick(i),
      slotPickerFace: () => SP.face ? { html: SP.face.innerHTML, text: SP.face.textContent } : null
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('169-slot-picker-icons:122', e); }
