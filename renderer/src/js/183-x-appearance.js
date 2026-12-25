  // X renders its own colors inside a separate guest. Theme its neutral UI
  // surfaces without inverting photos, video, avatars or brand colors. This
  // is local presentation only: it never changes the user's X account.
  function xfTheme() {
    const t = xfGet('deck_xfeed_theme', 'auto');
    return t === 'dark' || t === 'light' ? t : 'auto';
  }
  function xfThemeResolved() {
    return xfTheme() === 'auto' ? (document.documentElement.classList.contains('theme-light') ? 'light' : 'dark') : xfTheme();
  }
  // Electron owns this stylesheet so X's CSP and head reconciliation cannot
  // reject or remove it. Scope every rule to our guest-document theme marker.
  const XF_THEME_CSS = `
      html[data-deck-x-theme="dark"]{color-scheme:dark!important;--dxf-base:#000;--dxf-raised:#16181c;--dxf-text:#e7e9ea;--dxf-muted:#8b98a5;--dxf-border:#2f3336}
      html[data-deck-x-theme="light"]{color-scheme:light!important;--dxf-base:#fff;--dxf-raised:#eff3f4;--dxf-text:#0f1419;--dxf-muted:#536471;--dxf-border:#cfd9de}
      html[data-deck-x-theme],html[data-deck-x-theme] body{background-color:var(--dxf-base)!important;color:var(--dxf-text)!important}
      [data-deck-x-bg="base"]{background-color:var(--dxf-base)!important}
      [data-deck-x-bg="raised"]{background-color:var(--dxf-raised)!important}
      [data-deck-x-bg="contrast"]{background-color:var(--dxf-text)!important}
      [data-deck-x-fg="text"]{color:var(--dxf-text)!important}
      [data-deck-x-fg="muted"]{color:var(--dxf-muted)!important}
      [data-deck-x-fg="inverse"]{color:var(--dxf-base)!important}
      [data-deck-x-border]{border-color:var(--dxf-border)!important}
      [data-deck-x-fill="text"]{fill:var(--dxf-text)!important}
      [data-deck-x-fill="muted"]{fill:var(--dxf-muted)!important}
      [data-deck-x-fill="inverse"]{fill:var(--dxf-base)!important}
      [data-deck-x-stroke="text"]{stroke:var(--dxf-text)!important}
      [data-deck-x-stroke="muted"]{stroke:var(--dxf-muted)!important}
      [data-deck-x-stroke="inverse"]{stroke:var(--dxf-base)!important}
      input::placeholder,textarea::placeholder{color:var(--dxf-muted)!important}
    `;
  function xfPageTheme(theme) {
    if (!/^(?:[a-z0-9-]+\.)?(?:x|twitter)\.com$/i.test(location.hostname)) return;
    if (window.__deckXAppearance) { window.__deckXAppearance.set(theme); return; }
    const root = document.documentElement;
    const attrs = ['bg', 'fg', 'border', 'fill', 'stroke'];
    const media = 'img,video,audio,canvas,picture,iframe,style,script,[data-testid="tweetPhoto"],[data-testid="videoPlayer"],[data-testid="Tweet-User-Avatar"],[data-testid^="UserAvatar-"]';
    const contexts = new WeakMap(), pending = new Set();
    let timer = null;
    const colorCache = new Map();
    let colorContext = null;
    const rgb = value => {
      if (colorCache.has(value)) return colorCache.get(value);
      const m = String(value).match(/^rgba?\(([^)]+)\)$/);
      let n = m ? m[1].split(/[,\s/]+/).filter(Boolean).map(Number) : null;
      // New X layouts use CSS Color 4 (notably oklab white at 80% in the
      // sticky header). Let Chromium convert these colors to sRGB. Cache
      // each distinct color so scrolling never reads a canvas per element.
      if (!n && /^(?:oklab|oklch|lab|lch|color)\(/.test(String(value))) {
        try {
          if (!colorContext) colorContext = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
          colorContext.clearRect(0, 0, 1, 1);
          colorContext.fillStyle = value;
          colorContext.fillRect(0, 0, 1, 1);
          const p = colorContext.getImageData(0, 0, 1, 1).data;
          n = [p[0], p[1], p[2], p[3] / 255];
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-appearance:57', e); }
      }
      const c = n && n.length >= 3 && n.slice(0, 3).every(Number.isFinite) && !(n.length > 3 && n[3] < 0.05)
        ? { value: (n[0] + n[1] + n[2]) / 3, neutral: Math.max(...n.slice(0, 3)) - Math.min(...n.slice(0, 3)) < 36, alpha: n.length > 3 ? n[3] : 1 } : null;
      if (colorCache.size >= 256) colorCache.clear();
      colorCache.set(value, c);
      return c;
    };
    // Capture the source palette before our root rule changes inherited colors.
    const sourceDark = (() => {
      for (const el of [document.body, root, document.querySelector('[data-testid="primaryColumn"]')]) {
        const c = el && rgb(getComputedStyle(el).backgroundColor);
        if (c && c.alpha >= 0.5) return c.value < 128;
      }
      return false;
    })();
    const foreground = (c, context) => !c || c.alpha < 0.5 || !c.neutral || context === 'brand' ? null : context === 'contrast' ? 'inverse' : c.value < 65 || c.value > 195 ? 'text' : 'muted';
    const add = node => {
      if (!node || node.nodeType !== 1 || node.closest(media)) return;
      pending.add(node);
      node.querySelectorAll('*').forEach(el => { if (!el.closest(media)) pending.add(el); });
      if (!timer) timer = setTimeout(flush, 40);
    };
    function flush() {
      timer = null;
      const batch = Array.from(pending).slice(0, 350);
      batch.forEach(el => { pending.delete(el); attrs.forEach(a => el.removeAttribute('data-deck-x-' + a)); });
      // Read a batch before writing markers; avoid a style recalculation for
      // every element as virtualized timelines add/remove posts.
      const changes = batch.filter(el => el.isConnected).map(el => {
        const s = getComputedStyle(el), bg = rgb(s.backgroundColor);
        let context = contexts.get(el.parentElement) || 'normal', background = null;
        if (bg) {
          if (!bg.neutral) context = 'brand';
          else {
            const button = el.matches('button,[role="button"],input[type="submit"]');
            context = button && (sourceDark ? bg.value > 195 : bg.value < 65) ? 'contrast' : 'normal';
            background = context === 'contrast' ? 'contrast' : (sourceDark ? bg.value < 12 : bg.value > 247) ? 'base' : 'raised';
          }
        }
        contexts.set(el, context);
        const border = rgb(s.borderTopColor);
        return { el, bg: background, fg: foreground(rgb(s.color), context),
          border: border && border.neutral && [s.borderTopStyle, s.borderRightStyle, s.borderBottomStyle, s.borderLeftStyle].some(v => v !== 'none') ? '1' : null,
          fill: el instanceof SVGElement ? foreground(rgb(s.fill), context) : null,
          stroke: el instanceof SVGElement ? foreground(rgb(s.stroke), context) : null };
      });
      changes.forEach(row => attrs.forEach(a => { if (row[a]) row.el.setAttribute('data-deck-x-' + a, row[a]); }));
      if (pending.size) timer = setTimeout(flush, 40);
    }
    const set = value => root.setAttribute('data-deck-x-theme', value === 'light' ? 'light' : 'dark');
    window.__deckXAppearance = { set };
    set(theme);
    add(root);
    new MutationObserver(records => {
      records.forEach(record => {
        if (record.type === 'attributes') add(record.target);
        else record.addedNodes.forEach(add);
      });
    }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  }
  async function xfApplyTheme(wv) {
    // Serialize calls per guest so a rapid change cannot leave an older mode
    // active. Navigation creates a new document and reapplies at dom-ready.
    wv._xfThemeWork = (wv._xfThemeWork || Promise.resolve()).catch(() => {}).then(async () => {
      if (!wv.isConnected) return;
      const previous = wv._xfThemeCSS;
      try {
        // A document navigation discards inserted CSS. Reinsert before each
        // application, then release the previous key so toggles never stack it.
        wv._xfThemeCSS = await wv.insertCSS(XF_THEME_CSS, { cssOrigin: 'user' });
        // keepNames adds __name calls inside this function in shipped builds.
        // Supply that helper in the guest's lexical scope; renderer globals
        // are not available when a serialized function runs inside X.
        const script = '((__name) => (' + xfPageTheme.toString() + ')(' + JSON.stringify(xfThemeResolved()) + '))((fn,name) => Object.defineProperty(fn,"name",{value:name,configurable:true}))';
        await wv.executeJavaScript(script);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('183-x-appearance:124', e); }
      finally { if (previous && previous !== wv._xfThemeCSS) { try { await wv.removeInsertedCSS(previous); } catch (_) { /* Navigation may already have discarded it. */ } } }
    });
    return wv._xfThemeWork;
  }
  function xfThemeSync() {
    const dark = xfThemeResolved() === 'dark';
    document.querySelectorAll('[data-xf="theme"]').forEach(b => {
      b.classList.toggle('on', dark);
      b.setAttribute('aria-pressed', String(dark));
      b.textContent = dark ? 'Dark' : 'Light';
      b.title = 'X appearance: ' + (xfTheme() === 'auto' ? 'Follow Deck (' + xfThemeResolved() + ')' : xfTheme()) + '. Click to switch to ' + (dark ? 'light' : 'dark') + ' mode.';
    });
    const select = document.getElementById('setXFeedTheme');
    if (select) select.value = xfTheme();
  }
  function xfSetTheme(value) {
    xfPut('deck_xfeed_theme', value === 'dark' || value === 'light' ? value : 'auto');
    xfThemeRefresh();
  }
  function xfThemeRefresh() {
    xfThemeSync();
    document.querySelectorAll('webview[data-xfeed]').forEach(wv => xfApplyTheme(wv));
  }
  function xfThemeMenu() {
    return [['auto', 'Follow Deck appearance'], ['dark', 'Dark mode'], ['light', 'Light mode']].map(([value, label]) => ({ label: (xfTheme() === value ? '\u2713 ' : '') + label, run: () => xfSetTheme(value) }));
  }
  new MutationObserver(() => { if (xfTheme() === 'auto') xfThemeRefresh(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('storage', e => { if (e.key === 'deck_xfeed_theme' || e.key === null) xfThemeRefresh(); });
