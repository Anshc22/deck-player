  // ——— Ctrl+K palette: keyboard navigation ———
  // ↑ / ↓ move the highlight (wrapping at the ends), PgUp / PgDn jump 8,
  // the list scrolls to keep it in view and Enter runs the highlighted
  // entry. Moving the mouse over a row highlights it too. Up to 60 matches
  // are listed (was 14), so everything is reachable from the keyboard.
  const DECK_PAL_MAX = 60;
  function deckPalSetActive(i, noScroll) {
    const rows = paletteList.querySelectorAll('.palette-item');
    const n = rows.length;
    if (!n) return;
    i = ((i % n) + n) % n;
    paletteIndex = i;
    rows.forEach((r, k) => {
      r.classList.toggle('active', k === i);
      r.setAttribute('aria-selected', k === i ? 'true' : 'false');
    });
    if (rows[i].id) paletteInput.setAttribute('aria-activedescendant', rows[i].id);
    if (!noScroll) { try { rows[i].scrollIntoView({ block: 'nearest' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:17', e); } }
  }
  try {
    const __bpiMore = buildPaletteItems;
    buildPaletteItems = function(q) {
      const r = __bpiMore.apply(this, arguments);
      if (deckPaletteCollecting) return r;
      try {
        const have = paletteList.querySelectorAll('.palette-item').length;
        paletteItems.slice(have, DECK_PAL_MAX).forEach((it) => {
          const div = document.createElement('div');
          div.className = 'palette-item';
          div.textContent = it.label;
          div.addEventListener('click', () => { it.run(); closePalette(); });
          paletteList.appendChild(div);
        });
        deckPalRowIcons();
        paletteList.setAttribute('role', 'listbox');
        paletteList.querySelectorAll('.palette-item').forEach((row) => row.setAttribute('role', 'option'));
        paletteList.scrollTop = 0;
        deckPalSetActive(0, true);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:37', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:40', e); }
  if (paletteInput) {
    // Capture phase: runs before the original handler, which rebuilt the
    // list on every arrow press (and so reset the highlight to the top).
    paletteInput.addEventListener('keydown', (e) => {
      const k = e.key;
      const d = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : k === 'PageDown' ? 8 : k === 'PageUp' ? -8 : 0;
      if (!d || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (typeof deckPaletteFlush === 'function') deckPaletteFlush();
      const n = paletteList.querySelectorAll('.palette-item').length;
      if (!n) return;
      let i = paletteIndex + d;
      if (Math.abs(d) > 1) i = Math.max(0, Math.min(n - 1, i));
      deckPalSetActive(i);
    }, true);
  }
  if (paletteList) {
    // Only a real pointer move counts: Chrome also sends mousemove when the
    // list scrolls under a resting pointer, which would steal the highlight.
    let lastXY = '', moved = false;
    window.addEventListener('mousemove', (e) => { const xy = e.screenX + ',' + e.screenY; moved = xy !== lastXY; lastXY = xy; }, true);
    paletteList.addEventListener('mousemove', (e) => {
      if (!moved) return;
      const row = e.target && e.target.closest ? e.target.closest('.palette-item') : null;
      if (!row) return;
      const i = Array.prototype.indexOf.call(paletteList.querySelectorAll('.palette-item'), row);
      if (i >= 0 && i !== paletteIndex) deckPalSetActive(i, true);
    });
  }

  // ——— YouTube / Twitch / Kick marks throughout the app ———
  // Every profile picture (queue, Continue watching, Watch later, live
  // dashboard, chat tabs, URL suggestions, history, live cards) gets a small
  // platform badge; rows without a picture get the mark inline.
  // That picture + badge is the one platform mark a row needs: rows that
  // show it skip their separate platform icon (deckAvHasPlat).
  function deckAvBadge(h, plat, size) {
    if (!h || !plat) return h || '';
    const svg = deckPlatSvg(plat, 'dk-plat-badge');
    if (!svg) return h;
    const bs = Math.max(8, Math.round((size || 16) * 0.6));
    return '<span class="dk-avp" data-plat="' + plat + '">' + h +
      svg.replace('<svg ', '<svg style="width:' + bs + 'px;height:' + bs + 'px" ') + '</span>';
  }
  function deckAvHasPlat(h) { return /dk-plat-badge/.test(String(h || '')); }
  try {
    const __deckAvatarTag = deckAvatarTag;
    deckAvatarTag = function(url, size) {
      return deckAvBadge(__deckAvatarTag(url, size), deckPlatOf(url), size);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:89', e); }
  // [row selector, row → url, row → where the mark goes]
  const DECK_PLAT_ROWS = [
    ['#relatedList .rel-item[data-tip-url]', (el) => el.getAttribute('data-tip-url'), (el) => el.querySelector('.rel-sub')],
    ['.mix-row[data-slot]', (el) => { const s = slots[+el.getAttribute('data-slot')]; return s && s.url; }, (el) => el.querySelector('.mix-label')],
    ['.pl-row[data-tip-url]', (el) => el.getAttribute('data-tip-url'), (el) => el.querySelector('.pl-r-main b')]
  ];
  function deckPlatDecorate() {
    DECK_PLAT_ROWS.forEach(([sel, urlOf, spotOf]) => {
      let rows;
      try { rows = document.querySelectorAll(sel); } catch (e) { return; }
      rows.forEach((row) => {
        try {
          const spot = spotOf(row);
          if (!spot) return;
          const plat = deckPlatOf(urlOf(row) || '');
          const cur = spot.querySelector(':scope > .dk-plat-inline');
          const have = cur ? cur.getAttribute('data-plat') : '';
          if (have === plat) return;   // already right: no DOM write (no observer loop)
          if (cur) cur.remove();
          if (plat) spot.insertAdjacentHTML('afterbegin', deckPlatSvg(plat, 'dk-plat-inline').replace('<svg ', '<svg data-plat="' + plat + '" '));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:110', e); }
      });
    });
  }
  let deckPlatDecoT = 0;
  deckBodyObserve(() => {
    if (deckPlatDecoT) return;
    deckPlatDecoT = setTimeout(() => { deckPlatDecoT = 0; deckPlatDecorate(); }, 90);
  });
  setTimeout(deckPlatDecorate, 500);
  // Lists drawn before this point pick up the avatar badges.
  try { deckRefreshAvatars(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:121', e); }
  try { window.__deck25.platOf = (u) => deckPlatOf(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:122', e); }
  try { window.__deck25.platSvg = (p, cls) => deckPlatSvg(p, cls); } catch (e) { if (typeof deckWarn === 'function') deckWarn('43-palette-keys-platform-icons:123', e); }
