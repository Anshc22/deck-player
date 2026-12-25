  // Feature collectors contribute data; the palette commits one DOM tree.
  // Keep typing, composition and async refreshes out of the collection stack.
  const PAL_RENDER = { timer: 0, pending: false, lastInput: -Infinity, composing: false, query: null, focus: null, renders: 0, lastMs: 0 };
  const palIdentity = item => String(item?.url || '') + '\n' + String(item?.label || '');
  function deckPaletteSchedule(delay = 160) {
    if (!palette?.classList.contains('open') || PAL_RENDER.composing) return;
    const now = performance.now();
    if (!arguments.length) PAL_RENDER.lastInput = now;
    PAL_RENDER.pending = true;
    clearTimeout(PAL_RENDER.timer);
    paletteList.setAttribute('aria-busy', 'true');
    // Async results must respect the same typing quiet period. Otherwise a
    // 16 ms remote refresh can force a full collection between keystrokes.
    // A forced maximum wait still ran expensive searches in the middle of
    // continuous typing. Wait for a pause; keyboard navigation flushes now.
    const quiet = Math.max(delay, 160 - (now - PAL_RENDER.lastInput));
    PAL_RENDER.timer = setTimeout(() => deckPaletteFlush(), Math.max(0, quiet));
  }
  function deckPaletteFlush() {
    if (!PAL_RENDER.pending || PAL_RENDER.composing) return;
    clearTimeout(PAL_RENDER.timer); PAL_RENDER.timer = 0; PAL_RENDER.pending = false;
    if (palette.classList.contains('open')) buildPaletteItems(paletteInput.value);
  }
  function deckPaletteCommit(raw, previous, oldScroll = 0) {
    const query = String(raw || ''), parsed = /^https?:|^slot:|^=/i.test(query.trim()) ? { scope: 'all', q: query } : gsParse(query), seen = new Set();
    const validAll = [];
    const tabCounts = { all: 0 };
    const seenAll = new Set();
    paletteItems.forEach(it => {
      if (!it || typeof it.run !== 'function' || !it.label) return;
      const key = palIdentity(it); if (seenAll.has(key)) return; seenAll.add(key);
      const sec = gsSec(it);
      tabCounts.all++;
      (tabCounts[sec] ||= []).push(it);
      if (parsed.scope === 'all' || sec === parsed.scope) validAll.push(it);
    });
    paletteItems = validAll.slice(0, parsed.scope === 'all' && query.trim() ? Math.min(DECK_PAL_MAX, 18) : DECK_PAL_MAX);
    const wantsSlash = /^\s*\//.test(query);
    if (!wantsSlash) {
      // Keep raw /slash URL commands below regular actions unless the user types "/".
      const isSlash = (it) => /^\s*\//.test(String((it && it.label) || ''));
      const sortAz = !query.trim() && typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      const azKey = (it) => String((it && it.label) || '').replace(/^[^A-Za-z0-9]+/, '').trim();
      const buckets = new Map();
      paletteItems.forEach((it) => {
        const sec = gsSec(it);
        if (!buckets.has(sec)) buckets.set(sec, []);
        buckets.get(sec).push(it);
      });
      const sorted = [];
      buckets.forEach((arr) => {
        const regular = arr.filter(it => !isSlash(it));
        const slashes = arr.filter(isSlash);
        if (sortAz) {
          regular.sort((a, b) => azKey(a).localeCompare(azKey(b), undefined, { sensitivity: 'base' }));
          slashes.sort((a, b) => azKey(a).localeCompare(azKey(b), undefined, { sensitivity: 'base' }));
        }
        regular.forEach(it => sorted.push(it));
        slashes.forEach(it => sorted.push(it));
      });
      paletteItems = sorted;
    }
    const same = PAL_RENDER.query === query;
    const at = same && previous ? paletteItems.findIndex(it => palIdentity(it) === previous) : -1;
    paletteIndex = Math.max(0, at); PAL_RENDER.query = query;
    const fragment = document.createDocumentFragment(), sections = {};
    const names = Object.fromEntries(GS_SECS); let lastSection = '';
    const palSecIcons = { channels: 'user', videos: 'play', vods: 'film', library: 'playlist', settings: 'gear', commands: 'zap' };
    paletteItems.forEach((it, index) => {
      const section = gsSec(it); (sections[section] ||= []).push(it);
      if (section !== lastSection && names[section]) {
        const heading = document.createElement('div'); heading.className = 'pal-sec'; heading.setAttribute('role', 'presentation'); heading.textContent = names[section];
        if (typeof deckIcon === 'function' && palSecIcons[section]) heading.insertAdjacentHTML('afterbegin', deckIcon(palSecIcons[section]));
        fragment.appendChild(heading); lastSection = section;
      }
      const row = document.createElement('button'); row.type = 'button'; row.className = 'palette-item'; row.tabIndex = -1; row.setAttribute('data-no-action-icon', '');
      row.id = 'paletteOption-' + index; row.setAttribute('role', 'option'); row.title = it.label; row._paletteItem = it;
      if (it.thumb && /^https?:\/\//i.test(it.thumb)) {
        const image = document.createElement('img'); image.className = 'pal-th' + (it.__ch ? ' pal-av' : ''); image.width = it.__ch ? 24 : 64; image.height = it.__ch ? 24 : 36; image.alt = ''; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer'; image.src = it.thumb;
        const chPlat = it.__ch ? ((it.icon && String(it.icon).indexOf('plat:') === 0 ? String(it.icon).slice(5) : '') || (it.url && typeof deckPlatOf === 'function' ? deckPlatOf(it.url) : '')) : '';
        if (it.__ch && chPlat && typeof deckPlatSvg === 'function') {
          const wrap = document.createElement('span'); wrap.className = 'dk-avp pal-avp'; wrap.dataset.plat = chPlat;
          wrap.appendChild(image);
          wrap.insertAdjacentHTML('beforeend', deckPlatSvg(chPlat, 'dk-plat-badge').replace('<svg ', '<svg style="width:12px;height:12px" '));
          image.addEventListener('error', () => { wrap.replaceWith(Object.assign(document.createElement('span'), { innerHTML: deckPlatSvg(chPlat, 'dk-pal-plat') }).firstChild); }, { once: true });
          row.appendChild(wrap);
        } else {
          image.addEventListener('error', () => image.remove(), { once: true });
          row.appendChild(image);
        }
        row.classList.add('has-thumb');
      }
      const body = document.createElement('span'); body.className = 'pal-row-body';
      const label = document.createElement('span'); label.className = 'pal-row-label'; label.textContent = (!query.trim() && deckRecentCmds.includes(it.label) ? '↻ ' : '') + it.label; body.appendChild(label);
      if (it.sub) { const sub = document.createElement('span'); sub.className = 'pal-row-sub'; sub.textContent = it.sub; body.appendChild(sub); }
      row.appendChild(body); fragment.appendChild(row);
    });
    const remoteAllowed = !/\btype:/i.test(query) && ['all', 'channels', 'videos', 'vods'].includes(parsed.scope) && !/^https?:|^slot:|^=/i.test(query.trim());
    const remote = DC.remote[parsed.q.trim().toLowerCase()];
    const searching = remoteAllowed && parsed.q.trim().length >= 3 && (!remote || remote.pending);
    const savedQuery = dwSearchQuery(query), savedKey = savedQuery.type+'|'+savedQuery.platform+'|'+savedQuery.q, saved = DW.searchCache.get(savedKey);
    const savedSearching = savedQuery.type === 'chat' && savedQuery.q.length >= 2 && (!saved || dwSearchPending.has(savedKey));
    if (!paletteItems.length || searching || savedSearching || remoteAllowed && remote?.failed) {
      const info = document.createElement('div'); info.className = 'pal-empty'; info.setAttribute('role', 'presentation');
      info.textContent = searching ? 'Searching videos and live channels…' : savedSearching ? 'Searching saved chat…' : savedQuery.type === 'chat' && saved?.failed ? 'Saved chat search is unavailable. Try again shortly.' : remoteAllowed && remote?.failed ? 'Some sites could not be searched. Try again shortly.' : /^slot:/i.test(query.trim()) ? 'No loaded slot matches.' : /\btype:(chat|transcript|history|library)\s*$/i.test(query.trim()) ? 'Type at least two characters to search saved content.' : 'No results. Try another search or category.';
      fragment.appendChild(info);
    }
    deckPalRowIcons(fragment);
    paletteList.replaceChildren(fragment);
    gsChips(tabCounts, parsed.scope);
    paletteInput.setAttribute('aria-expanded', 'true');
    paletteList.setAttribute('aria-busy', 'false');
    if (paletteItems.length) deckPalSetActive(paletteIndex, true); else paletteInput.removeAttribute('aria-activedescendant');
    paletteList.scrollTop = same ? oldScroll : 0;
    const status = document.getElementById('paletteStatus');
    if (status) status.textContent = paletteItems.length + (paletteItems.length === 1 ? ' result' : ' results');
    PAL_RENDER.renders++;
  }
  const palCollectItems = buildPaletteItems;
  buildPaletteItems = function(raw) {
    if (!palette?.classList.contains('open')) return;
    clearTimeout(PAL_RENDER.timer); PAL_RENDER.timer = 0; PAL_RENDER.pending = false;
    const started = performance.now(), previous = palIdentity(paletteItems[paletteIndex]), scroll = paletteList.scrollTop;
    const outerCollecting = !!deckPaletteCollecting;
    deckPaletteCollecting = true;
    let result;
    try { result = palCollectItems.call(this, raw); }
    finally { deckPaletteCollecting = outerCollecting; }
    if (!outerCollecting) deckPaletteCommit(raw, previous, scroll);
    PAL_RENDER.lastMs = performance.now() - started;
    return result;
  };
  deckPaletteRefreshSoon = function(q) {
    if (!palette.classList.contains('open') || q !== paletteInput.value) return false;
    if (paletteHover) { palettePendingQ = q; return true; }
    deckPaletteSchedule(16); return true;
  };
  const palOpen = openPalette, palClose = closePalette;
  openPalette = function() {
    if (!palette.classList.contains('open')) PAL_RENDER.focus = document.activeElement;
    // Dismiss open popovers/menus so nothing floats behind the palette.
    try {
      document.querySelectorAll('#moreMenu.open, .chat-layout-menu.open, .du-menu.open').forEach(el => el.classList.remove('open'));
      document.querySelectorAll('.slot-popup, .deck-copy-menu').forEach(el => el.remove());
      document.querySelectorAll('.queue-tools-pop').forEach(el => { el.style.display = 'none'; });
      if (typeof deckCtxClose === 'function') deckCtxClose();
    } catch (e) {}
    PAL_RENDER.query = null; PAL_RENDER.composing = false; paletteHover = false; palettePendingQ = null;
    const savedSig = typeof deckStoreRev === 'function'
      ? [deckStoreRev('deck_transcript_v1'), deckStoreRev('deck_favs_v1'), deckStoreRev('deck_watch_log_v1'), deckStoreRev('deck_resume_v1'), deckStoreRev('deck_wl_v1'), deckStoreRev('deck_recent_v1'), typeof deckHistRev === 'number' ? deckHistRev : 0].join(':')
      : String(Date.now());
    if (PAL_RENDER.savedSig !== savedSig) {
      PAL_RENDER.savedSig = savedSig;
      deckPaletteSavedDataChanged();
    }
    return palOpen.apply(this, arguments);
  };
  // Never leave the command palette open on top of a modal that just opened.
  try {
    new MutationObserver((records) => {
      if (!palette?.classList.contains('open')) return;
      for (const r of records) {
        const el = r.target;
        if (el && el.nodeType === 1 && el.classList.contains('modal-backdrop') && el.classList.contains('open')) {
          closePalette();
          break;
        }
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  } catch (e) {}
  closePalette = function() {
    clearTimeout(PAL_RENDER.timer); clearTimeout(gsTimer); clearTimeout(dwSearchT);
    PAL_RENDER.pending = false; palettePendingQ = null; DW.searchSeq++;
    if (deckCtxEl?.classList.contains('pal-ctx')) deckCtxClose();
    paletteInput.setAttribute('aria-expanded', 'false'); paletteInput.removeAttribute('aria-activedescendant');
    const restore = palette.contains(document.activeElement) || document.activeElement === document.body;
    const result = palClose.apply(this, arguments);
    if (restore && PAL_RENDER.focus?.isConnected && !PAL_RENDER.focus.closest('#palette')) PAL_RENDER.focus.focus({ preventScroll: true });
    return result;
  };
  paletteInput.addEventListener('compositionstart', () => { PAL_RENDER.composing = true; clearTimeout(PAL_RENDER.timer); });
  paletteInput.addEventListener('compositionend', () => { PAL_RENDER.composing = false; deckPaletteSchedule(0); });
  paletteList.addEventListener('click', e => {
    const row = e.target.closest('.palette-item'); if (!row?._paletteItem) return;
    const item = row._paletteItem, key = palIdentity(item);
    deckPaletteFlush();
    if (!paletteItems.some(it => palIdentity(it) === key)) return;
    try { item.run(); } catch (error) { deckWarn('palette.action', error); }
    closePalette();
  });
  document.getElementById('paletteClose')?.addEventListener('click', () => closePalette());
  palette.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closePalette(); }
    if (e.key !== 'Tab' || e.defaultPrevented || e.target === paletteInput) return;
    const focusable = Array.from(palette.querySelectorAll('input,button:not([tabindex="-1"])'));
    const next = (focusable.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length;
    e.preventDefault(); focusable[next]?.focus();
  });
  Object.assign(window.__deck25, { palettePerf: () => ({ renders: PAL_RENDER.renders, lastMs: PAL_RENDER.lastMs, pending: PAL_RENDER.pending, rows: paletteItems.length }) });
