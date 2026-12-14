  // ═══ Color-vision preview (simulate protan/deutan/tritan) ═══
  // SVG color-matrix filters on slot frames; also an accessibility check for
  // your own thumbnails and overlays.
  const CV_KEY = 'deck_cv_v1';
  const CV_MATS = {
    protan: '0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0',
    deutan: '0.625 0.375 0 0 0  0.7 0.3 0 0 0  0 0.3 0.7 0 0  0 0 0 1 0',
    tritan: '0.95 0.05 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0',
    achroma: '0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0 0 0 1 0'
  };
  function cvEnsureDefs() {
    try {
      if (document.getElementById('deckCvDefs')) return;
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.id = 'deckCvDefs';
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
      svg.style.cssText = 'position:absolute;width:0;height:0;';
      Object.keys(CV_MATS).forEach(k => {
        const f = document.createElementNS(NS, 'filter');
        f.setAttribute('id', 'deckCv-' + k);
        const m = document.createElementNS(NS, 'feColorMatrix');
        m.setAttribute('type', 'matrix');
        m.setAttribute('values', CV_MATS[k]);
        f.appendChild(m);
        svg.appendChild(f);
      });
      document.body.appendChild(svg);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:29', e); }
  }
  function cvGet() { try { return JSON.parse(localStorage.getItem(CV_KEY) || 'null') || { mode: 'off', scope: 'slot', slot: 0 }; } catch (e) { return { mode: 'off', scope: 'slot', slot: 0 }; } }
  function cvApply() {
    try {
      cvEnsureDefs();
      const c = cvGet();
      for (let i = 0; i < MAX_SLOTS; i++) {
        const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
        if (!fr) continue;
        const on = c.mode !== 'off' && (c.scope === 'all' || i === (c.slot || 0));
        fr.style.filter = on ? ('url(#deckCv-' + c.mode + ')') : '';
      }
      return c;
    } catch (e) { return null; }
  }
  function cvSet(mode, scope) {
    try {
      const c = cvGet();
      c.mode = CV_MATS[mode] ? mode : 'off';
      if (scope) c.scope = scope;
      if (typeof activeSlot === 'number') c.slot = activeSlot;
      localStorage.setItem(CV_KEY, JSON.stringify(c));
      cvApply();
      errorLine.textContent = c.mode === 'off' ? 'Color-vision preview off.' : ('Simulating ' + c.mode + ' (' + (c.scope === 'all' ? 'all slots' : 'slot ' + ((c.slot || 0) + 1)) + ').');
      return c.mode;
    } catch (e) { return 'off'; }
  }
  setTimeout(() => { try { cvApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:57', e); } }, 2500);
  // ═══ Typo-tolerant fuzzy (one-edit forgiveness on top of palette fuzzy) ═══
  try {
    const __fuzzyTypo = deckFuzzyScore;
    let typoQuery = null, typoVariants = [], typoScores = new Map();
    deckFuzzyScore = function(label, q) {
      const query = String(q || '').toLowerCase().trim();
      if (query !== typoQuery) {
        typoQuery = query; typoScores.clear(); typoVariants = [];
        if (query.length > 1 && query.length <= 40) {
          for (let j = 0; j < query.length; j++) typoVariants.push(query.slice(0, j) + query.slice(j + 1));
          for (let j = 0; j + 1 < query.length; j++) typoVariants.push(query.slice(0, j) + query[j + 1] + query[j] + query.slice(j + 2));
          typoVariants = [...new Set(typoVariants)];
        }
      }
      if (typoScores.has(label)) return typoScores.get(label);
      const s = __fuzzyTypo(label, q);
      if (s >= 0) { typoScores.set(label, s); return s; }
      try {
        const qq = query;
        if (!qq || qq.length > 40) return -1;
        // Words may be entered in either order ("model settings").
        const words = qq.split(/\s+/);
        if (words.length > 1) { const scores = words.map(word => __fuzzyTypo(label, word)); if (scores.every(score => score >= 0)) { const result = scores.reduce((a, b) => a + b, 0); typoScores.set(label, result); return result; } }
        let best = -1;
        for (const variant of typoVariants) { const v = __fuzzyTypo(label, variant); if (v >= 0) best = Math.max(best, v - 2); }
        typoScores.set(label, best);
        return best;
      } catch (e) { return -1; }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:80', e); }
  // ═══ Palette calculator (math + units + currency) ═══
  function calcEval(expr) {
    try {
      const src = String(expr || '').trim().replace(/^=\s*/, '');
      if (!/^[0-9+\-*/^%().,\s_a-z]+$/i.test(src) || !/[0-9]/.test(src)) return null;
      const tokens = [];
      const re = /\s*([0-9]+(?:\.[0-9]+)?|\.[0-9]+|[a-z]+|\*\*|\^|[+\-*/%(),])/gi;
      let m, guard = 0;
      while ((m = re.exec(src)) && guard++ < 200) tokens.push(m[1]);
      if (!tokens.length) return null;
      const funcs = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, log: (x) => Math.log10(x), ln: Math.log, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round };
      const consts = { pi: Math.PI, e: Math.E };
      let pos = 0;
      const peek = () => tokens[pos], next = () => tokens[pos++];
      function parseExpr() {
        let v = parseTerm();
        while (peek() === '+' || peek() === '-') { const op = next(); const r = parseTerm(); v = op === '+' ? v + r : v - r; }
        return v;
      }
      function parseTerm() {
        let v = parsePow();
        while (peek() === '*' || peek() === '/' || peek() === '%') { const op = next(); const r = parsePow(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; }
        return v;
      }
      function parsePow() {
        let v = parseUn();
        if (peek() === '^' || peek() === '**') { next(); if (peek() === '*') next(); const r = parsePow(); v = Math.pow(v, r); }
        return v;
      }
      function parseUn() {
        if (peek() === '-') { next(); return -parseUn(); }
        if (peek() === '+') { next(); return parseUn(); }
        return parsePrim();
      }
      function parsePrim() {
        const t = next();
        if (t === '(') { const v = parseExpr(); if (next() !== ')') throw 0; return v; }
        if (/^[0-9]/.test(t) || t[0] === '.') return parseFloat(t);
        const fn = funcs[String(t).toLowerCase()];
        if (fn) { if (next() !== '(') throw 0; const v = parseExpr(); if (next() !== ')') throw 0; return fn(v); }
        const c = consts[String(t).toLowerCase()];
        if (c !== undefined) return c;
        throw 0;
      }
      const v = parseExpr();
      if (pos !== tokens.length || typeof v !== 'number' || !isFinite(v)) return null;
      return Math.abs(v) > 1e12 || (Math.abs(v) < 1e-9 && v !== 0) ? v.toExponential(6) : Math.round(v * 1e9) / 1e9;
    } catch (e) { return null; }
  }
  const CALC_UNITS = {
    m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, inch: 0.0254, in: 0.0254,
    kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523125,
    s: 1, sec: 1, min: 60, h: 3600, hr: 3600, day: 86400,
    l: 1, ml: 0.001, gal: 3.785411784,
    mph: 0.44704, kph: 0.277778
  };
  function calcConvert(q) {
    try {
      let m = String(q || '').trim().match(/^([\d.,]+)\s*([a-z°]+)\s+(?:to|in|=|->)\s+([a-z°]+)$/i);
      if (!m) return null;
      const v = parseFloat(m[1].replace(/,/g, ''));
      if (!isFinite(v)) return null;
      let a = m[2].toLowerCase(), b = m[3].toLowerCase();
      const deg = (x) => x.replace(/°/g, '');
      a = deg(a); b = deg(b);
      // temperature first (affine)
      const temps = ['c', 'celsius', 'f', 'fahrenheit', 'k', 'kelvin'];
      if (temps.indexOf(a) >= 0 && temps.indexOf(b) >= 0) {
        const c0 = a[0] === 'f' ? (v - 32) * 5 / 9 : a[0] === 'k' ? v - 273.15 : v;
        const out = b[0] === 'f' ? c0 * 9 / 5 + 32 : b[0] === 'k' ? c0 + 273.15 : c0;
        return Math.round(out * 100) / 100 + ' °' + b[0].toUpperCase();
      }
      if (CALC_UNITS[a] && CALC_UNITS[b]) {
        // same-dimension check via group scan
        const groups = [['m', 'km', 'cm', 'mm', 'mi', 'ft', 'inch', 'in'], ['kg', 'g', 'lb', 'oz'], ['s', 'sec', 'min', 'h', 'hr', 'day'], ['l', 'ml', 'gal'], ['mph', 'kph']];
        const ga = groups.findIndex(g => g.indexOf(a) >= 0), gb = groups.findIndex(g => g.indexOf(b) >= 0);
        if (ga < 0 || ga !== gb) return null;
        const out = v * CALC_UNITS[a] / CALC_UNITS[b];
        return (Math.round(out * 10000) / 10000) + ' ' + m[3];
      }
      return null;
    } catch (e) { return null; }
  }
  const FX_KEY = 'deck_fx_v1';
  async function calcFx(q) {
    try {
      const m = String(q || '').trim().match(/^([\d.,]+)\s*([a-z]{3})\s+(?:to|in|=|->)\s+([a-z]{3})$/i);
      if (!m) return null;
      const v = parseFloat(m[1].replace(/,/g, ''));
      const a = m[2].toUpperCase(), b = m[3].toUpperCase();
      if (!isFinite(v)) return null;
      if (a === b) return v + ' ' + b;
      let cache = {};
      try { cache = JSON.parse(localStorage.getItem(FX_KEY) || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:174', e); }
      let rates = cache.rates, at = cache.at || 0;
      if (!rates || Date.now() - at > 24 * 3600 * 1000) {
        const r = await (window.deck && window.deck.fetchJson ? window.deck.fetchJson('https://open.er-api.com/v6/latest/USD') : null);
        if (!r || !r.rates) {
          if (!rates) return 'FX offline — rates update once a day online.';
        } else {
          rates = r.rates;
          try { localStorage.setItem(FX_KEY, JSON.stringify({ rates, at: Date.now() })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:182', e); }
        }
      }
      const ra = rates[a], rb = rates[b];
      if (!ra || !rb) return 'Unknown currency ' + (!ra ? a : b) + '.';
      return (Math.round(v / ra * rb * 100) / 100) + ' ' + b;
    } catch (e) { return null; }
  }
  function calcCopy(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
      else if (typeof deckCopyUrl === 'function') deckCopyUrl(text);
      errorLine.textContent = (label || 'Result') + ' copied: ' + text;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:195', e); }
  }
  try {
    const __bpiCalc = buildPaletteItems;
    buildPaletteItems = function(q) {
      const qq = String(q || '').trim();
      try {
        if (/^[=]/.test(qq) || (/^[\d\s+\-*/^%().,a-z]{3,}$/i.test(qq) && /[0-9]/.test(qq) && /[+\-*/^%()]/.test(qq))) {
          const v = calcEval(qq);
          if (v !== null) {
            paletteItems = [{ label: '= ' + String(v), hay: 'calculator result', run: () => calcCopy(String(v), 'Result') }];
            paletteIndex = 0;
            if (deckPaletteCollecting) return;
            paletteList.innerHTML = '';
            const div = document.createElement('div');
            div.className = 'palette-item active';
            div.textContent = '= ' + String(v) + '  (Enter copies)';
            div.addEventListener('click', () => { calcCopy(String(v), 'Result'); try { closePalette(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:211', e); } });
            paletteList.appendChild(div);
            return;
          }
        }
        const conv = calcConvert(qq);
        if (conv !== null) {
          paletteItems = [{ label: '= ' + conv, hay: 'unit convert', run: () => calcCopy(conv, 'Conversion') }];
          paletteIndex = 0;
          if (deckPaletteCollecting) return;
          paletteList.innerHTML = '';
          const div = document.createElement('div');
          div.className = 'palette-item active';
          div.textContent = '= ' + conv + '  (Enter copies)';
          div.addEventListener('click', () => { calcCopy(conv, 'Conversion'); try { closePalette(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:224', e); } });
          paletteList.appendChild(div);
          return;
        }
        if (/^[\d.,]+\s*[a-z]{3}\s+(?:to|in|=|->)\s+[a-z]{3}$/i.test(qq)) {
          paletteItems = [{ label: 'Converting…', hay: 'fx', run: () => {} }];
          paletteIndex = 0; if (!deckPaletteCollecting) paletteList.innerHTML = '<div class="palette-item">Converting…</div>';
          calcFx(qq).then(res => {
            try {
              if (!palette.classList.contains('open') || String((document.getElementById('paletteInput') || {}).value || '').trim() !== qq) return;
              paletteItems = [{ label: '= ' + res, hay: 'fx', run: () => calcCopy(String(res).replace(/^= /, ''), 'FX') }];
              paletteIndex = 0;
              if (typeof deckPaletteCommit === 'function') { deckPaletteCommit(qq); return; }
              paletteList.innerHTML = '';
              const d2 = document.createElement('div');
              d2.className = 'palette-item active';
              d2.textContent = '= ' + res + '  (Enter copies)';
              d2.addEventListener('click', () => { calcCopy(String(res).replace(/^= /, ''), 'FX'); try { closePalette(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:240', e); } });
              paletteList.appendChild(d2);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:242', e); }
          });
          return;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:246', e); }
      return __bpiCalc.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:249', e); }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Color vision: protanopia preview', run: () => cvSet('protan'), hay: 'color vision protanopia daltonism simulate' },
        { label: 'Color vision: deuteranopia preview', run: () => cvSet('deutan'), hay: 'color vision deuteranopia green simulate' },
        { label: 'Color vision: tritanopia preview', run: () => cvSet('tritan'), hay: 'color vision tritanopia blue simulate' },
        { label: 'Color vision: off', run: () => cvSet('off'), hay: 'color vision off normal' },
        { label: 'Color vision: apply to all slots / active slot', run: () => { const c = cvGet(); cvSet(c.mode === 'off' ? 'protan' : c.mode, c.scope === 'all' ? 'slot' : 'all'); }, hay: 'color vision scope all slots' },
        { label: 'Calculator: type =2+2, 10 km to mi, 100 USD to INR', run: () => { try { openPalette(); const pi = document.getElementById('paletteInput'); if (pi) { pi.value = '='; pi.dispatchEvent(new Event('input')); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:258', e); } }, hay: 'calculator math convert currency units' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:260', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      cvision: (m, s) => { if (m !== undefined) return cvSet(m, s); return cvGet(); },
      fuzzyScore: (label, q) => { try { return deckFuzzyScore(label, q); } catch (e) { return -1; } },
      calc: (expr) => calcEval(expr),
      convert: (q) => calcConvert(q),
      fx: (q) => calcFx(q)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('88-vision-palette:270', e); }
