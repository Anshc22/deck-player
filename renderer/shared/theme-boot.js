(function () {
  try {
    var cl = document.documentElement.classList;
    var t = localStorage.getItem('deck_theme') || 'default';
    if (t && t !== 'default' && /^[a-z0-9-]+$/i.test(t) && !/^my-/i.test(t)) cl.add('theme-' + t);
    if (localStorage.getItem('deck_theme_light') === '1') cl.add('theme-light');
    var raw = localStorage.getItem('deck_theme_palette_v1');
    if (raw && window.DeckThemePalette) {
      var pal = JSON.parse(raw);
      if (pal && typeof pal === 'object') {
        cl.add('theme-palette');
        window.DeckThemePalette.apply(pal);
      }
    }
    var acc = localStorage.getItem('deck_accent') || '';
    if (/^#[0-9a-f]{6}$/i.test(acc)) document.documentElement.style.setProperty('--focus', acc);
  } catch (_) {}
})();
