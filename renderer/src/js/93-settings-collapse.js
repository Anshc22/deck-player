  // ═══ Collapsible Settings sections (state remembered) ═══
  // Click any section header to collapse/expand the rows beneath it, down to
  // the next header. Collapsed sections persist across restarts. While the
  // settings search has text, filtering wins (matches stay visible).
  const SETCOL_KEY = 'deck_settings_collapsed_v1';
  function setColAll() { try { return JSON.parse(localStorage.getItem(SETCOL_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function setColName(sec) {
    try { return (sec.textContent || '').replace(/[\s\u25b8\u25be]+/g, ' ').trim().slice(0, 80); } catch (e) { return ''; }
  }
  function setColBoundary(el) {
    try {
      return el && (el.classList.contains('settings-section') || el.tagName === 'HR' || el.classList.contains('actions'));
    } catch (e) { return false; }
  }
  function setColApply() {
    try {
      const modal = document.getElementById('settingsModal');
      if (!modal) return false;
      if (modal.classList.contains('settings-pages')) return true;
      const collapsed = setColAll();
      modal.querySelectorAll('.settings-section').forEach(sec => {
        const name = setColName(sec);
        const isCol = !!collapsed[name];
        sec.classList.toggle('collapsed', isCol);
        sec.title = isCol ? 'Expand section' : 'Collapse section';
        let el = sec.nextElementSibling;
        while (el && !setColBoundary(el)) {
          if (isCol) el.style.display = 'none';
          else if (el.dataset.setcolHidden === '1') { /* left to the search filter */ }
          else el.style.display = '';
          el = el.nextElementSibling;
        }
      });
      return true;
    } catch (e) { return false; }
  }
  function setColToggle(sec) {
    try {
      const name = setColName(sec);
      if (!name) return false;
      const m = setColAll();
      if (m[name]) delete m[name]; else m[name] = 1;
      try { localStorage.setItem(SETCOL_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('93-settings-collapse:42', e); }
      setColApply();
      return !!m[name];
    } catch (e) { return false; }
  }
  document.addEventListener('click', (e) => {
    try {
      const sec = e.target && e.target.closest ? e.target.closest('#settingsModal .settings-section') : null;
      if (!sec) return;
      if (sec.closest('.settings-pages')) return;
      e.stopPropagation();
      setColToggle(sec);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('93-settings-collapse:53', err); }
  }, true);
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(setColApply, 160));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('93-settings-collapse:58', e); }
  // Settings search wins while it has text; re-apply collapse when cleared.
  try {
    const __filterSettings = deckFilterSettings;
    deckFilterSettings = function() {
      const r = __filterSettings.apply(this, arguments);
      try {
        const inp = document.getElementById('settingsSearch');
        if (inp && !inp.value.trim()) setColApply();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('93-settings-collapse:67', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('93-settings-collapse:70', e); }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      setCollapse: (name, col) => {
        const m = setColAll();
        if (col) m[name] = 1; else delete m[name];
        try { localStorage.setItem(SETCOL_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('93-settings-collapse:76', e); }
        setColApply();
        return !!col;
      },
      setCollapsed: () => setColAll(),
      setApply: () => setColApply()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('93-settings-collapse:83', e); }
