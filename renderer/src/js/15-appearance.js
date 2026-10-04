  // ——— Shared state (declared first so every later chunk can use it) ———
  const DECK25 = {
    themeAuto: 'off',
    themeDay: 'day',
    themeNight: 'default',
    density: 'comfortable',
    fontScale: 1,
    accent: '',
    watchdog: true,
    watchdogReload: true,
    globalHotkeys: false,
    rememberBounds: true,
    effectiveDensity: 'comfortable'
  };
  // true inside the second window (video wall / control deck) — read-only view
  const DECK25_SECONDARY = (() => {
    try { return !!(new URLSearchParams(location.search).get('deckwindow')); } catch (e) { return false; }
  })();
  // Theme catalog: single source for the gallery, the settings selects,
  // the auto day/night pairs and the per-theme matching accent.
  const DECK_THEME_CATALOG = [
    { id: 'default', label: 'Default', accent: '' },
    { id: 'midnight', label: 'Midnight', accent: '#6ea8fe' },
    { id: 'ember', label: 'Ember', accent: '#ff8a5b' },
    { id: 'forest', label: 'Forest', accent: '#5dca8a' },
    { id: 'mono', label: 'Mono', accent: '#dddddd' },
    { id: 'slate', label: 'Slate', accent: '#7cc7ff' },
    { id: 'sunset', label: 'Sunset', accent: '#ff9ecb' },
    { id: 'ocean', label: 'Ocean', accent: '#4fe3c1' },
    { id: 'rose', label: 'Rose', accent: '#ff8fa3' },
    { id: 'crimson', label: 'Crimson', accent: '#ff4d5e' },
    { id: 'violet', label: 'Violet', accent: '#a78bfa' },
    { id: 'teal', label: 'Teal', accent: '#2dd4bf' },
    { id: 'amber', label: 'Amber', accent: '#fbbf24' },
    { id: 'frost', label: 'Frost', accent: '#7cc7ff' },
    { id: 'sakura', label: 'Sakura', accent: '#ff9ecb' },
    { id: 'lime', label: 'Lime', accent: '#a3e635' },
    { id: 'copper', label: 'Copper', accent: '#e8935a' },
    { id: 'sand', label: 'Sand (light)', accent: '#d97706' },
    { id: 'mint', label: 'Mint (light)', accent: '#10b981' },
    { id: 'day', label: 'Day (light)', accent: '' },
    { id: 'paper', label: 'Paper (light)', accent: '' }
  ];
  const DECK25_THEMES = DECK_THEME_CATALOG.map(t => t.id).filter(id => id !== 'default');

  function deckLS(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, String(val));
    } catch (e) {}
    return null;
  }
  function deckLSBool(key, dflt) {
    const v = deckLS(key);
    return v === null ? dflt : v === '1';
  }
  function deckHexRgba(hex, a) {
    try {
      const h = String(hex).replace('#', '');
      const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
      const n = parseInt(full, 16);
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    } catch (e) { return hex; }
  }

  // ——— Themes + automatic day / night switching ———
  function deckIsDayNow() {
    const h = new Date().getHours();
    return h >= 7 && h < 19;
  }
  function deckSystemLight() {
    try { return window.matchMedia('(prefers-color-scheme: light)').matches; } catch (e) { return false; }
  }
  function deckEffectiveTheme() {
    const manual = deckLS('deck_theme') || 'default';
    if (DECK25.themeAuto === 'time') return deckIsDayNow() ? DECK25.themeDay : DECK25.themeNight;
    if (DECK25.themeAuto === 'system') return deckSystemLight() ? DECK25.themeDay : DECK25.themeNight;
    return manual;
  }
  function deckApplyEffectiveTheme() {
    const name = deckEffectiveTheme();
    const cl = document.documentElement.classList;
    DECK25_THEMES.forEach(t => cl.remove('theme-' + t));
    if (name && name !== 'default') cl.add('theme-' + name);
    DECK25.effectiveTheme = name;
    return name;
  }
  // Keep the existing applyTheme() contract (manual pick + persistence), but let
  // the auto switcher win while it is enabled.
  const __deckApplyTheme = applyTheme;
  applyTheme = function (name) {
    __deckApplyTheme(name);
    deckApplyEffectiveTheme();
    return deckEffectiveTheme();
  };
  function deckCycleTheme() {
    const pool = ['default'].concat(DECK25_THEMES);
    const cur = deckEffectiveTheme();
    const next = pool[(pool.indexOf(cur) + 1) % pool.length] || 'default';
    if (DECK25.themeAuto === 'off') {
      applyTheme(next);
    } else {
      // Auto mode: retune whichever half of the day/night pair is active.
      if (deckIsDayNow()) { DECK25.themeDay = next; deckLS('deck_theme_day', next); }
      else { DECK25.themeNight = next; deckLS('deck_theme_night', next); }
      deckApplyEffectiveTheme();
    }
    return next;
  }
  function deckWatchClock() {
    clearInterval(DECK25._clock);
    DECK25._clock = setInterval(() => {
      if (DECK25.themeAuto === 'time') deckApplyEffectiveTheme();
    }, 60000);
    try {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      const fn = () => { if (DECK25.themeAuto === 'system') deckApplyEffectiveTheme(); };
      if (mq.addEventListener) mq.addEventListener('change', fn);
      else if (mq.addListener) mq.addListener(fn);
    } catch (e) {}
  }
  // ——— Density (small windows) ———
  function deckApplyDensity(mode) {
    const cl = document.documentElement.classList;
    cl.remove('density-compact', 'density-ultra');
    let eff = mode;
    if (mode === 'auto') eff = window.innerWidth < 1000 ? 'compact' : 'comfortable';
    if (eff === 'compact') cl.add('density-compact');
    else if (eff === 'ultra') cl.add('density-ultra');
    DECK25.effectiveDensity = eff;
    return eff;
  }

  // ——— Font size, independent of the UI scale ———
  function deckApplyFontScale(v) {
    const n = Math.max(0.7, Math.min(1.6, parseFloat(v) || 1));
    document.documentElement.style.setProperty('--font-scale', String(n));
    return n;
  }

  // ——— Accent colour ———
  function deckApplyAccent(color) {
    const root = document.documentElement.style;
    if (!color) {
      root.removeProperty('--focus');
      root.removeProperty('--accent-soft');
      return '';
    }
    root.setProperty('--focus', color);
    root.setProperty('--accent-soft', deckHexRgba(color, 0.35));
    return color;
  }

  // ——— Settings modal wiring for the appearance block ———
  function deckEl(id) { return document.getElementById(id); }
  // Theme selects are rebuilt from the catalog (single source of truth).
  function deckFillThemeSelects() {
    try {
      [['setTheme', 'default'], ['setThemeDay', 'day'], ['setThemeNight', 'default']].forEach(([id, fb]) => {
        const sel = deckEl(id);
        if (!sel) return;
        const cur = sel.value || deckLS(id === 'setTheme' ? 'deck_theme' : (id === 'setThemeDay' ? 'deck_theme_day' : 'deck_theme_night')) || fb;
        sel.innerHTML = '';
        DECK_THEME_CATALOG.forEach(t => {
          const o = document.createElement('option');
          o.value = t.id; o.textContent = t.label;
          sel.appendChild(o);
        });
        sel.value = cur;
        if (!sel.value) sel.value = fb;
      });
    } catch (e) {}
  }
  // Theme gallery: click to PREVIEW (visual only), Save to remember.
  let deckThemePreviewState = null;  function deckThemeSnapshot() {
    return { theme: deckEffectiveTheme(), accent: DECK25.accent || '' };
  }
  function deckThemePreviewVisual(name, accent) {
    try {
      const cl = document.documentElement.classList;
      DECK25_THEMES.forEach(t => cl.remove('theme-' + t));
      if (name && name !== 'default') cl.add('theme-' + name);
      deckApplyAccent(accent || '');
      DECK25.effectiveTheme = name || 'default';
    } catch (e) {}
  }
  function deckThemeRestoreVisual(snap) {
    try {
      deckApplyAccent(snap.accent);
      deckApplyEffectiveTheme();
    } catch (e) {}
  }
  function deckOpenThemeGallery() {
    try {
      document.querySelectorAll('#themeGalleryModal').forEach(m => m.remove());
      if (!deckThemePreviewState) deckThemePreviewState = deckThemeSnapshot();
      const startTheme = deckEffectiveTheme();
      let pending = startTheme;
      let pendingAccent = (DECK_THEME_CATALOG.find(t => t.id === startTheme) || {}).accent || '';
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'themeGalleryModal';
      bd.innerHTML = '<div class="modal" style="width:min(640px,100%)"><h2>Theme gallery</h2>' +
        '<p class="hint">Click a theme to preview it (accent follows). Save changes to keep, × to revert.</p>' +
        '<div id="themeGrid" class="theme-grid"></div>' +
        '<div class="actions"><button type="button" id="themeGalCancel">× Revert</button>' +
        '<button type="button" class="primary" id="themeGalSave">Save changes</button></div></div>';
      document.body.appendChild(bd);
      const grid = bd.querySelector('#themeGrid');
      const paint = () => {
        grid.querySelectorAll('.theme-swatch').forEach(b => {
          b.classList.toggle('on', b.dataset.theme === pending);
        });
      };
      DECK_THEME_CATALOG.forEach(t => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'theme-swatch' + (t.id === 'default' ? '' : ' theme-' + t.id);
        b.dataset.theme = t.id;
        b.title = t.label + (t.accent ? ' · accent ' + t.accent : '');
        b.innerHTML = '<span class="ts-bg"></span><span class="ts-focus"></span><span class="ts-name"></span>';
        b.querySelector('.ts-name').textContent = t.label;
        b.addEventListener('click', () => {
          pending = t.id;
          pendingAccent = t.accent || '';
          deckThemePreviewVisual(pending, pendingAccent);
          paint();
        });
        grid.appendChild(b);
      });
      paint();
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#themeGalCancel').addEventListener('click', () => {
        try { if (deckThemePreviewState) deckThemeRestoreVisual(deckThemePreviewState); } catch (e) {}
        deckThemePreviewState = null;
        close();
      });
      bd.addEventListener('click', (e) => {
        if (e.target === bd) {
          try { if (deckThemePreviewState) deckThemeRestoreVisual(deckThemePreviewState); } catch (e) {}
          deckThemePreviewState = null;
          close();
        }
      });
      bd.querySelector('#themeGalSave').addEventListener('click', () => {
        try {
          try { localStorage.setItem('deck_theme', pending); } catch (e) {}
          DECK25.accent = pendingAccent;
          deckLS('deck_accent', pendingAccent);
          deckApplyEffectiveTheme();
          if (deckEl('setTheme')) deckEl('setTheme').value = pending;
          if (deckEl('setAccent') && pendingAccent) deckEl('setAccent').value = pendingAccent;
          errorLine.textContent = 'Theme saved: ' + ((DECK_THEME_CATALOG.find(t => t.id === pending) || {}).label || pending) + '.';
        } catch (e) {}
        deckThemePreviewState = null;
        close();
      });
    } catch (e) {}
  }
  function deckFillAppearanceSettings() {
    try { deckFillThemeSelects(); } catch (e) {}
    if (deckEl('setThemeAuto')) deckEl('setThemeAuto').value = DECK25.themeAuto;
    if (deckEl('setThemeDay')) deckEl('setThemeDay').value = DECK25.themeDay;
    if (deckEl('setThemeNight')) deckEl('setThemeNight').value = DECK25.themeNight;
    if (deckEl('setDensity')) deckEl('setDensity').value = DECK25.density;
    if (deckEl('setFontScale')) deckEl('setFontScale').value = String(DECK25.fontScale);
    if (deckEl('setAccent')) deckEl('setAccent').value = DECK25.accent || '#ffb64a';
    if (deckEl('setTheme')) {
      deckEl('setTheme').value = deckLS('deck_theme') || 'default';
      // Changing the dropdown previews instantly on the app; the choice is
      // only remembered when Settings is saved.
      if (!deckEl('setTheme').dataset.previewWired) {
        deckEl('setTheme').dataset.previewWired = '1';
        deckEl('setTheme').addEventListener('change', () => {
          try {
            const id = deckEl('setTheme').value || 'default';
            const t = DECK_THEME_CATALOG.find(x => x.id === id) || {};
            deckThemePreviewState = deckThemePreviewState || deckThemeSnapshot();
            deckThemePreviewVisual(id, t.accent || '');
          } catch (e) {}
        });
      }
    }
  }
  function deckSaveAppearanceSettings() {
    const val = (id, fb) => (deckEl(id) ? deckEl(id).value : fb);
    DECK25.themeAuto = val('setThemeAuto', 'off');
    DECK25.themeDay = val('setThemeDay', 'day');
    DECK25.themeNight = val('setThemeNight', 'default');
    DECK25.density = val('setDensity', 'comfortable');
    DECK25.fontScale = deckApplyFontScale(val('setFontScale', 1));
    DECK25.accent = deckApplyAccent(deckEl('setAccent') ? deckEl('setAccent').value : '');
    deckLS('deck_theme_auto', DECK25.themeAuto);
    deckLS('deck_theme_day', DECK25.themeDay);
    deckLS('deck_theme_night', DECK25.themeNight);
    deckLS('deck_density', DECK25.density);
    deckLS('deck_font_scale', DECK25.fontScale);
    deckLS('deck_accent', DECK25.accent);
    deckApplyDensity(DECK25.density);
    deckApplyEffectiveTheme();
  }
  function deckWireAppearanceAccent() {
    if (deckEl('setAccent')) {
      deckEl('setAccent').addEventListener('input', () => {
        DECK25.accent = deckApplyAccent(deckEl('setAccent').value);
        deckLS('deck_accent', DECK25.accent);
      });
    }
    if (deckEl('setAccentReset')) {
      deckEl('setAccentReset').addEventListener('click', () => {
        DECK25.accent = '';
        deckLS('deck_accent', '');
        deckApplyAccent('');
        if (deckEl('setAccent')) deckEl('setAccent').value = '#ffb64a';
        errorLine.textContent = 'Accent reset to the theme default.';
      });
    }
    // Density "auto" needs to react when the window is narrowed.
    window.addEventListener('resize', () => {
      if (DECK25.density === 'auto') deckApplyDensity('auto');
    });
  }
  // ——— end: appearance (themes, day/night, density, font, accent) ———
