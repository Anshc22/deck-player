  // ═══ Theme editor (lazy-loaded on demand from shared/lazy/theme-studio.js) ═══
  // UI font applies at boot; the 20 KB Theme Studio editor + palette generator
  // only loads when the user opens it (Settings ▸ Appearance, gallery, palette).
  const DECK_UI_FONTS = [
    ['', 'Default (Inter / Segoe UI)'],
    ["'Segoe UI', system-ui, sans-serif", 'Segoe UI'],
    ["'Segoe UI Variable Display', 'Segoe UI', sans-serif", 'Segoe UI Variable'],
    ["system-ui, sans-serif", 'System font'],
    ["Calibri, 'Segoe UI', sans-serif", 'Calibri'],
    ["Verdana, 'Segoe UI', sans-serif", 'Verdana (wide, easy to read)'],
    ["Tahoma, 'Segoe UI', sans-serif", 'Tahoma'],
    ["'Trebuchet MS', 'Segoe UI', sans-serif", 'Trebuchet'],
    ["Georgia, 'Times New Roman', serif", 'Georgia (serif)'],
    ["Cambria, Georgia, serif", 'Cambria (serif)'],
    ["'Cascadia Code', Consolas, monospace", 'Cascadia Code (mono)'],
    ["Consolas, 'Courier New', monospace", 'Consolas (mono)'],
    ["'Comic Sans MS', 'Segoe UI', sans-serif", 'Comic Sans']
  ];
  function deckUiFontApply(v) {
    const ok = DECK_UI_FONTS.some(f => f[0] === v) ? v : '';
    if (ok) document.documentElement.style.setProperty('--font-ui', ok);
    else document.documentElement.style.removeProperty('--font-ui');
    return ok;
  }
  try { deckUiFontApply(localStorage.getItem('deck_ui_font') || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:29', e); }
  try {
    window.addEventListener('storage', (e) => { if (e && e.key === 'deck_ui_font') deckUiFontApply(e.newValue || ''); });
    const sel = document.getElementById('setUiFont');
    if (sel) {
      sel.innerHTML = DECK_UI_FONTS.map(f => '<option value="' + escHtml(f[0]) + '">' + escHtml(f[1]) + '</option>').join('');
      sel.value = localStorage.getItem('deck_ui_font') || '';
      sel.addEventListener('change', () => { deckUiFontApply(sel.value); });
      deckSettingsOnCommit(document.getElementById('settingsSave'), () => {
        try { localStorage.setItem('deck_ui_font', deckUiFontApply(sel.value)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:fontSave', e); }
      });
      document.getElementById('settingsCancel')?.addEventListener('click', () => {
        try { sel.value = deckUiFontApply(localStorage.getItem('deck_ui_font') || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:fontCancel', e); }
      });
      const sb = document.getElementById('settingsBtn');
      if (sb) sb.addEventListener('click', () => setTimeout(() => { try { sel.value = localStorage.getItem('deck_ui_font') || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:42', e); } }, 100));
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:44', e); }

  function deckThemeStudioCtx() {
    return {
      DECK_CUSTOM_THEMES_KEY, DECK25, DECK25_THEMES, DECK_THEME_CATALOG,
      escHtml, deckEl, deckLS, deckConfirm,
      deckThemeFind, deckCustomThemes, deckAllThemes, deckEffectiveTheme,
      deckThemeSnapshot, deckThemePreviewVisual, deckThemeRestoreVisual,
      deckHexLum, deckHexRgba, deckApplyAccent, deckThemeDropAccent,
      deckApplyEffectiveTheme, deckFillThemeSelects,
      clearThemePreviewState: () => { try { deckThemePreviewState = null; } catch (_e) { deckDebugCatch('182-theme-studio', _e); } },
      setErrorLine: (msg) => { try { if (errorLine) errorLine.textContent = msg; } catch (_e) { deckDebugCatch('182-theme-studio', _e); } },
      deckWarn: (tag, err) => { if (typeof deckWarn === 'function') deckWarn(tag, err); }
    };
  }
  function deckLoadThemeStudio() {
    return window.DeckLazy.load('theme-studio', deckThemeStudioCtx());
  }
  function deckOpenThemeEditor(opts) {
    return deckLoadThemeStudio().then(m => m.open(opts || {})).catch(e => {
      if (typeof deckWarn === 'function') deckWarn('182-theme-studio:lazy', e);
      return false;
    });
  }
  try {
    const b = document.getElementById('themeEditorBtn');
    if (b) b.addEventListener('click', () => deckOpenThemeEditor({ from: deckEffectiveTheme(), edit: !!(deckThemeFind(deckEffectiveTheme()) || {}).custom }));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:289', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Theme editor: make your own theme…', run: () => deckOpenThemeEditor({ from: deckEffectiveTheme() }), hay: 'theme custom colors colours create design editor palette appearance' },
      { label: 'Theme editor: edit the current theme…', run: () => deckOpenThemeEditor({ from: deckEffectiveTheme(), edit: !!(deckThemeFind(deckEffectiveTheme()) || {}).custom }), hay: 'theme customize colors colours appearance' },
      { label: 'Theme gallery…', run: () => deckOpenThemeGallery(), hay: 'theme gallery colors appearance dark light' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:296', e); }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      themeEditor: (o) => deckOpenThemeEditor(o || {}),
      themeGallery: () => deckOpenThemeGallery(),
      themesAll: () => deckAllThemes().map(t => ({ id: t.id, label: t.label, light: !!t.light, custom: !!t.custom, vars: !!t.vars })),
      themeCustom: () => deckCustomThemes(),
      themeGenerate: (accent, mode) => deckLoadThemeStudio().then(m => m.generate(accent, mode)),
      themeParse: (txt) => deckLoadThemeStudio().then(m => m.parseImport(txt)),
      themeEffective: () => deckEffectiveTheme(),
      uiFont: (v) => { if (v !== undefined) { localStorage.setItem('deck_ui_font', deckUiFontApply(v)); } return localStorage.getItem('deck_ui_font') || ''; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-theme-studio:308', e); }
