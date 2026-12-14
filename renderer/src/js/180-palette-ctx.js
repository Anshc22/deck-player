  // ═══ Right-click menu for Ctrl+K rows ═══
  // Anything that plays (videos, live streams, channels, favorites, recents,
  // VODs, loaded slots) gets the same menu as everywhere else in Deck, with
  // Open / Open and keep searching on top. Commands and settings get a short
  // menu of their own. The palette stays open unless the choice plays.
  function palCtxItemAt(row) {
    try {
      const rows = Array.prototype.slice.call(paletteList.querySelectorAll('.palette-item'));
      const i = rows.indexOf(row);
      return i >= 0 ? { it: paletteItems[i], i } : null;
    } catch (e) { return null; }
  }
  function palCtxRun(it, keep) {
    try { it.run(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:14', e); }
    if (keep) { try { deckPaletteCatalogEpoch++; buildPaletteItems(paletteInput.value); paletteInput.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:15', e); } }
    else closePalette();
  }
  function palCtxName(it) {
    return String(it.title || it.label || '').replace(/^(★ |Recent: |Continue: |Play channel: |VOD browser: |Settings: )/, '').trim();
  }
  function palCtxButton(m, icon, label, fn, hintText, before) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ctx-item';
    b.innerHTML = deckIcon(icon) + '<span></span>';
    b.querySelector('span').textContent = label;
    if (hintText) { const e = document.createElement('em'); e.textContent = hintText; b.appendChild(e); }
    b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); fn(); });
    if (before) m.insertBefore(b, before); else m.appendChild(b);
    return b;
  }
  function palCtxSep(m, before) {
    const d = document.createElement('div');
    d.className = 'ctx-sep';
    if (before) m.insertBefore(d, before); else m.appendChild(d);
  }
  function palCtxPlace(m, x, y) {
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
  }
  function palCtxEmptySlot() {
    for (let n = 0; n < layoutCount; n++) if (!(slots[n] && slots[n].url)) return n;
    return -1;
  }
  function palCtxOpen(x, y, it) {
    deckCtxClose();
    const url = it.url && /^(https?:|file:|blob:)/.test(String(it.url)) ? String(it.url) : '';
    const name = palCtxName(it);
    if (url) {
      // The shared media menu, then palette rows on top of it.
      deckCtxOpen(x, y, it.slot != null ? { url, title: name, slot: it.slot } : { url, title: name });
      const m = deckCtxEl;
      if (!m) return null;
      m.classList.add('pal-ctx');
      const first = m.querySelector(':scope > .ctx-head') ? m.querySelector(':scope > .ctx-head').nextSibling : m.firstChild;
      palCtxButton(m, 'play', it.slot != null ? 'Go to slot ' + (it.slot + 1) : 'Open', () => palCtxRun(it, false), 'Enter', first);
      palCtxButton(m, 'search', 'Open and keep searching', () => palCtxRun(it, true), '', first);
      if (it.slot == null) {
        const free = palCtxEmptySlot();
        if (free >= 0) palCtxButton(m, 'grid', 'Play in empty slot ' + (free + 1), () => { try { setActiveSlot(free); loadUrl(url, free); } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:61', e); } closePalette(); }, '', first);
        else if (layoutCount < MAX_SLOTS && typeof deckOpenInNewSlot === 'function') palCtxButton(m, 'grid', 'Open in new slot', () => { try { deckOpenInNewSlot(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:61-new', e); } closePalette(); }, '', first);
      }
      palCtxSep(m, first);
      // Picking a slot from "Play in slot…" or "Open in new slot" plays it: the palette is done.
      m.addEventListener('click', (e) => {
        try {
          const itemBtn = e.target.closest && e.target.closest('.ctx-item');
          if (!itemBtn) return;
          const sub = e.target.closest && e.target.closest('.ctx-submenu');
          if (sub && sub._anchor && /Play in slot/.test(sub._anchor.textContent || '')) setTimeout(closePalette, 0);
          else if (/Open in new slot/.test(itemBtn.textContent || '')) setTimeout(closePalette, 0);
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:69', err); }
      }, true);
      palCtxPlace(m, x, y);
      return m;
    }
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu pal-ctx';
    const head = document.createElement('div');
    head.className = 'ctx-head';
    head.innerHTML = deckIcon(/^Settings: /.test(it.label) ? 'gear' : /^VOD browser: /.test(it.label) ? 'film' : 'zap') + '<span></span>';
    head.querySelector('span').textContent = String(it.label || '').slice(0, 70);
    m.appendChild(head);
    const isSetting = /^Settings: /.test(it.label);
    palCtxButton(m, isSetting ? 'gear' : /^VOD browser: /.test(it.label) ? 'film' : 'play', isSetting ? 'Open setting' : /^VOD browser: /.test(it.label) ? 'Open VOD browser' : 'Run', () => palCtxRun(it, false), 'Enter');
    palCtxButton(m, 'search', (isSetting ? 'Open' : 'Run') + ' and keep searching', () => palCtxRun(it, true));
    palCtxSep(m);
    palCtxButton(m, 'copy', isSetting ? 'Copy setting name' : 'Copy name', () => { try { deckCopyUrl(name, name); } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:85', e); } });
    // Show every row of this kind: the scope chip for its section.
    try {
      const sec = typeof gsSec === 'function' ? gsSec(it) : '';
      const names = { commands: 'commands', settings: 'settings', library: 'library items', vods: 'VODs', channels: 'channels' };
      if (sec && names[sec] && DC.scope !== sec) palCtxButton(m, 'search', 'Show only ' + names[sec], () => { DC.scope = sec; try { buildPaletteItems(paletteInput.value); paletteInput.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:90', e); } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:91', e); }
    document.body.appendChild(m);
    palCtxPlace(m, x, y);
    deckCtxEl = m;
    m._openedAt = performance.now();
    return m;
  }
  if (paletteList) {
    paletteList.addEventListener('contextmenu', (e) => {
      try {
        const row = e.target && e.target.closest ? e.target.closest('.palette-item') : null;
        if (!row) return;
        const hit = palCtxItemAt(row);
        if (!hit || !hit.it) return;
        e.preventDefault();
        e.stopPropagation();
        try { deckPalSetActive(hit.i, false); } catch (err) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:107', err); }
        palCtxOpen(e.clientX, e.clientY, hit.it);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:109', err); }
    });
  }
  // Esc closes the menu first, not the palette under it.
  if (paletteInput) {
    paletteInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !deckCtxEl || !deckCtxEl.classList.contains('pal-ctx')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      deckCtxClose();
    }, true);
  }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      palCtxOpenRow: (i) => {
        const row = paletteList.querySelectorAll('.palette-item')[i];
        if (!row) return null;
        const r = row.getBoundingClientRect();
        const m = palCtxOpen(r.left + 20, r.top + 10, paletteItems[i]);
        return m ? Array.from(m.querySelectorAll(':scope > .ctx-item span')).map(s => s.textContent) : null;
      },
      palRows: () => Array.from(paletteList.querySelectorAll('.palette-item')).map((r, i) => ({ text: r.textContent, url: (paletteItems[i] && paletteItems[i].url) || '' })),
      palSecs: () => Array.from(paletteList.children).map(c => c.classList.contains('pal-sec') ? '# ' + c.textContent : (paletteItems[Array.from(paletteList.querySelectorAll('.palette-item')).indexOf(c)] || {}).icon || '')
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('180-palette-ctx:133', e); }
