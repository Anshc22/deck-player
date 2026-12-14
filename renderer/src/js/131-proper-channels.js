  // Proper Case channel names + icons everywhere, no raw URLs.
  function deckProperCase(s) {
    try {
      let t = String(s == null ? '' : s).trim();
      if (!t) return '';
      t = t.replace(/^(https?:\/\/)?(www\.)?(twitch\.tv\/|kick\.com\/|youtube\.com\/(@|channel\/|c\/|user\/)?)/i, '');
      t = t.replace(/^@/, '').split('/')[0].trim();
      if (!t) return '';
      return t.split(/[\s_-]+/).map(w => w ? (w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) : '').join(' ');
    } catch (e) { return String(s || ''); }
  }
  function deckChanBadge(plat, name, size) {
    try {
      const nm = deckProperCase(name);
      let icon = '';
      try { if (typeof deckPlatSvg === 'function') icon = deckPlatSvg(plat || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('131-proper-channels:16', e); }
      if (!icon) { try { icon = '<span class="dk-plat"></span>'; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('131-proper-channels:17', e2); } }
      return '<span class="deck-chan" title="' + escHtml(nm) + '">' + icon + '<span>' + escHtml(nm) + '</span></span>';
    } catch (e) { return ''; }
  }
  // Patch friendly label paths to Proper Case channel display names.
  try {
    if (typeof deckChanNameFor === 'function') {
      const __dcn = deckChanNameFor;
      deckChanNameFor = function(url, parsed) {
        try { const n = __dcn.apply(this, arguments); return deckProperCase(n); } catch (e) { return ''; }
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('131-proper-channels:29', e); }
  try {
    Object.assign(window.__deck25, {
      properCase: (s) => deckProperCase(s),
      chanBadge: (p, n, s) => deckChanBadge(p, n, s)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('131-proper-channels:35', e); }
