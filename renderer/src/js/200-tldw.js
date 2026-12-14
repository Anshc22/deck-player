  // ═══ TL;DW in hover cards ═══
  // Hovering a video you've already analysed shows its cached verdict (and/or
  // recap opening line) right in the card: the tldr verdict (98) with its
  // worth-it mark, else the AI recap's (52) first line. Reads the shared AI
  // cache, so it works for every model and needs no new storage.
  function tldwVidOf(url) {
    try {
      const p = (typeof parseUrl === 'function' && parseUrl(String(url || ''))) || null;
      if (p && p.kind === 'youtube' && p.id) return p.id;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('200-tldw:10', e); }
    return null;
  }
  function tldwFor(url) {
    const vid = tldwVidOf(url);
    if (!vid) return null;
    let m = null;
    try { m = JSON.parse(localStorage.getItem('deck_ai_cache_v1') || '{}') || {}; } catch (e) { return null; }
    const out = {};
    try {
      Object.keys(m).forEach((k) => {
        let mm = k.match(/^tldr:[^:]+:(.+)$/);
        if (mm && mm[1] === vid && m[k] && m[k].v) {
          if (!out.verdict) out.verdict = String(m[k].v.verdict || '').slice(0, 140);
          if (out.worth == null && m[k].v.worth != null) out.worth = !!m[k].v.worth;
          return;
        }
        mm = k.match(/^recap:[^:]+:(.+)$/);
        if (mm && mm[1] === vid && m[k] && typeof m[k].v === 'string') {
          if (!out.recap) out.recap = m[k].v.split('\n')[0].slice(0, 140);
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('200-tldw:32', e); }
    return (out.verdict || out.recap) ? out : null;
  }
  function tldwLine(t) {
    const bits = [];
    if (t.verdict) bits.push(t.verdict + (t.worth === true ? ' ✓' : t.worth === false ? ' ✗' : ''));
    else if (t.recap) bits.push(t.recap);
    return bits.join(' ');
  }
  try {
    if (typeof deckMediaTipHtml === 'function') {
      const __tldwTip = deckMediaTipHtml;
      deckMediaTipHtml = function(url, hint) {
        const html = __tldwTip.apply(this, arguments);
        try {
          const t = tldwFor(url);
          if (!t) return html;
          return html + '<div class="mt-line mt-tldw"><span class="mt-tldw-tag">TL;DW</span> ' + escHtml(tldwLine(t)) + '</div>';
        } catch (e) { return html; }
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('200-tldw:53', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      tldwFor: (u) => tldwFor(u),
      tldwTip: (u, h) => { try { return deckMediaTipHtml(u, h || ''); } catch (e) { return ''; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('200-tldw:59', e); }
