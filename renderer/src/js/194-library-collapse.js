  // ═══ Library sections collapse / expand ═══
  // Every library section (Continue watching, Watch later, Playlists,
  // Favorites, Recent, History matches) gets a chevron in its header: click
  // it or the section title to fold the section down to its header line.
  // Alt+click a chevron folds / unfolds them all. Remembered per section.
  const LC_KEY = 'deck_reel_collapsed_v1';
  function lcAll() { try { return JSON.parse(localStorage.getItem(LC_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function lcSave(m) { try { localStorage.setItem(LC_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('194-library-collapse:8', e); } }
  function lcReels() {
    const body = document.getElementById('libraryBody');
    return body ? Array.from(body.querySelectorAll(':scope > .reel[id]')) : [];
  }
  function lcPaint(reel, closed) {
    reel.classList.toggle('reel-collapsed', !!closed);
    const b = reel.querySelector(':scope > .reel-label > .reel-chev');
    const t = reel.querySelector(':scope > .reel-label > .reel-title');
    const name = t ? t.textContent.trim() : 'section';
    if (b) {
      b.setAttribute('aria-expanded', String(!closed));
      b.title = (closed ? 'Expand ' : 'Collapse ') + name + ' · Alt+click: all sections';
    }
  }
  function lcSet(reel, closed) {
    const m = lcAll();
    if (closed) m[reel.id] = 1; else delete m[reel.id];
    lcSave(m);
    lcPaint(reel, closed);
  }
  function lcSetAll(closed) {
    const m = {};
    lcReels().forEach((r) => { if (closed) m[r.id] = 1; lcPaint(r, closed); });
    lcSave(m);
    return lcReels().length;
  }
  function lcToggle(reel, all) {
    const closed = !reel.classList.contains('reel-collapsed');
    if (all) lcSetAll(closed); else lcSet(reel, closed);
  }
  function lcWire() {
    const m = lcAll();
    lcReels().forEach((reel) => {
      const lab = reel.querySelector(':scope > .reel-label');
      if (!lab) return;
      if (!lab.querySelector(':scope > .reel-chev')) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'reel-chev';
        b.setAttribute('aria-controls', reel.id);
        b.innerHTML = '<span class="lg-chev" aria-hidden="true">▾</span>';
        // After the move grip (157), before the title.
        const title = lab.querySelector(':scope > .reel-title');
        lab.insertBefore(b, title || lab.firstChild);
        b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); lcToggle(reel, e.altKey); });
        if (title) {
          title.classList.add('reel-title-toggle');
          title.addEventListener('click', (e) => { e.preventDefault(); lcToggle(reel, e.altKey); });
        }
      }
      lcPaint(reel, !!m[reel.id]);
    });
  }
  lcWire();
  // The move grip (157) is added later and re-inserted first; re-wire is
  // idempotent, so a couple of passes after boot keep the order right.
  setTimeout(lcWire, 1500);
  setTimeout(lcWire, 5000);
  try {
    deckPaletteExtra.push(
      { label: 'Collapse all library sections', run: () => lcSetAll(true), hay: 'library sections fold collapse continue watching favorites playlists recent watch later' },
      { label: 'Expand all library sections', run: () => lcSetAll(false), hay: 'library sections unfold expand continue watching favorites playlists recent watch later' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('194-library-collapse:72', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      reelCollapse: (id, closed) => { const r = document.getElementById(id); if (!r) return null; if (closed == null) lcToggle(r, false); else lcSet(r, !!closed); return r.classList.contains('reel-collapsed'); },
      reelCollapseAll: (closed) => lcSetAll(!!closed),
      reelCollapsed: () => lcAll()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('194-library-collapse:79', e); }
