  // ═══ Caption style everywhere ═══
  // One caption style (font, size, colour, edge, background, opacity,
  // spacing, position — 110's editor) now covers every caption Deck shows:
  //   • local files and sidecar .srt / .vtt (native players, as before),
  //   • YouTube's own captions inside YouTube embeds (CSS pushed into the
  //     embed frames by main-modules/embed-captions.js),
  //   • Deck's live captions (speech-to-text, 207) via deckCaptionBoxCss().
  // "Caption style…" opens the editor on its own (Settings ▸ Playback, the
  // palette), not only from a local file's subtitle panel.
  function capProps() {
    // 110's style as individual declarations (font-size handled separately).
    let s = { c: {}, css: '' };
    try { s = pxStyle(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('197-captions:13', e); }
    const props = String(s.css || '').split(';').map(x => x.trim()).filter(Boolean).map((d) => {
      const k = d.slice(0, d.indexOf(':')).trim(), v = d.slice(d.indexOf(':') + 1).trim();
      return [k, v];
    }).filter(([k]) => k && k !== 'font-size' && k !== 'line-height');
    const c = s.c || {};
    const scale = c.subScale || ({ s: 75, m: 100, l: 130, xl: 165 }[c.subSize] || 100);
    return { props, scale, up: +c.subUp || 0 };
  }
  // YouTube's caption DOM: .caption-window > .ytp-caption-segment.
  function capYouTubeCss() {
    const p = capProps();
    const decl = p.props.map(([k, v]) => k + ':' + v + ' !important').join(';');
    return '.ytp-caption-segment{' + decl + '}' +
      '.caption-window{zoom:' + (p.scale / 100).toFixed(2) + ' !important}' +
      (p.up ? '.caption-window.ytp-caption-window-bottom{margin-bottom:' + Math.min(40, p.up * 4) + '% !important}' : '');
  }
  // For Deck-drawn caption boxes (live captions): text + box styling.
  function deckCaptionBoxCss() {
    const p = capProps();
    return { decl: p.props.map(([k, v]) => k + ':' + v).join(';') + ';font-size:' + p.scale + '%', up: p.up };
  }
  let capLast = '';
  function capPush() {
    try {
      const css = capYouTubeCss();
      if (css === capLast || !window.deck || !window.deck.setCaptionCss) return;
      capLast = css;
      window.deck.setCaptionCss(css).catch(() => {});
      try { document.dispatchEvent(new CustomEvent('deck-caption-style')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('197-captions:42', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('197-captions:43', e); }
  }
  try { deckHookAfter('captionStyle', 'embeds', () => { capPush(); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('197-captions:45', e); }
  setTimeout(capPush, 1200);
  // ——— Standalone editor ———
  function deckCaptionStyleOpen() {
    try {
      const bd = msModal('capStyleModal', '<h2>Caption style</h2><p class="hint">Used for local files and subtitle files, YouTube’s captions in YouTube slots, and Deck’s live captions.</p>' +
        pxStyleHtml() + '<div class="actions"><button type="button" class="primary" id="capStyleClose">Done</button></div>', 'ms-modal cap-style-modal');
      pxStyleWire(bd.querySelector('.px-style'));
      bd.querySelector('#capStyleClose').addEventListener('click', () => bd.remove());
      return bd;
    } catch (e) { try { errorLine.textContent = 'Caption style editor unavailable: ' + String((e && e.message) || e).slice(0, 80); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('197-captions:55', e2); } return null; }
  }
  try {
    const row = deckSettingsRowEl({ id: 'setCaptionStyle', label: 'Caption style', hint: 'Font, size, colours, edge, background and position — for local files, subtitle files, YouTube captions and live captions.' },
      '<button type="button" class="pin-btn" id="setCaptionStyle">Edit…</button>');
    deckSettingsPlace({ id: 'setCaptionStyle', section: 'Playback' }, row);
    const b = document.getElementById('setCaptionStyle');
    if (b) b.addEventListener('click', () => deckCaptionStyleOpen());
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('197-captions:63', e); }
  try {
    deckPaletteExtra.push({ label: 'Caption style… (all captions)', run: () => deckCaptionStyleOpen(), hay: 'captions subtitles style font size color colour background outline position youtube cc' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('197-captions:66', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      captionYtCss: () => capYouTubeCss(),
      captionBoxCss: () => deckCaptionBoxCss(),
      captionStyleOpen: () => !!deckCaptionStyleOpen(),
      captionStyleSet: (patch) => { plSubStyle(patch); return capYouTubeCss(); },
      captionPush: () => { capLast = ''; capPush(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('197-captions:75', e); }
