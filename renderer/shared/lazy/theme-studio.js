'use strict';
// Lazy-loaded Theme Studio editor modal (loaded on demand by 182-theme-studio.js).
window.DeckLazy && window.DeckLazy.register('theme-studio', function (ctx) {
  const TS_FIELDS = [
    ['bg', 'Background', 'The app behind everything'],
    ['bgRaised', 'Panels & buttons', 'Cards, menus, buttons, dialogs'],
    ['bgInset', 'Inputs & wells', 'Text boxes, lists, chat'],
    ['line', 'Borders', 'Outlines and dividers'],
    ['text', 'Text', 'Main text'],
    ['textDim', 'Secondary text', 'Hints, labels, timestamps'],
    ['focus', 'Accent', 'Active slot, focus rings, sliders, highlights'],
    ['tally', 'Live / alert', 'LIVE badges, recording, warnings']
  ];
  const tsHex = (v) => { const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(v || '').trim()); if (!m) return ''; const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1]; return '#' + h.toLowerCase(); };
  function tsRgb(hex) { const n = parseInt(tsHex(hex).slice(1) || '0', 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function tsToHsl(hex) {
    const [r, g, b] = tsRgb(hex).map(v => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l * 100];
    const d = mx - mn, s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s * 100, l * 100];
  }
  function tsHsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
    return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  function tsContrast(a, b) {
    const lum = (hex) => tsRgb(hex).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
    const x = lum(a), y = lum(b);
    return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
  }
  function tsGenerate(accent, mode) {
    const [h, s0, l0] = tsToHsl(accent);
    const s = Math.max(8, Math.min(s0, 90));
    if (mode === 'light') {
      return {
        bg: tsHsl(h, Math.min(s, 40), 96), bgRaised: tsHsl(h, Math.min(s, 30), 99), bgInset: tsHsl(h, Math.min(s, 28), 91),
        line: tsHsl(h, Math.min(s, 22), 82), text: tsHsl(h, Math.min(s, 30), 13), textDim: tsHsl(h, Math.min(s, 14), 38),
        focus: l0 > 50 ? tsHsl(h, s0, 42) : tsHex(accent), tally: tsHsl(h + 150, 75, 44)
      };
    }
    return {
      bg: tsHsl(h, Math.min(s, 32), 8), bgRaised: tsHsl(h, Math.min(s, 28), 13), bgInset: tsHsl(h, Math.min(s, 30), 5),
      line: tsHsl(h, Math.min(s, 24), 22), text: tsHsl(h, Math.min(s, 18), 92), textDim: tsHsl(h, Math.min(s, 12), 64),
      focus: l0 < 45 ? tsHsl(h, s0, 62) : tsHex(accent), tally: tsHsl(h + 150, 85, 60)
    };
  }
  function tsSlug(s) { return String(s || 'theme').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'theme'; }
  function tsSaveList(list) { localStorage.setItem(ctx.DECK_CUSTOM_THEMES_KEY, JSON.stringify(list.map(t => ({ id: t.id, label: t.label, vars: t.vars })))); }
  function tsParseImport(text) {
    const raw = String(text || '').trim();
    try {
      const j = JSON.parse(raw);
      const src = (j && (j.colors || j.vars)) || j;
      const vars = {};
      TS_FIELDS.forEach(([k]) => { const v = tsHex(src && src[k]); if (v) vars[k] = v; });
      if (!vars.bg) throw new Error('no bg');
      return { label: String((j && (j.name || j.label)) || '').slice(0, 40), vars };
    } catch (_) {}
    const hexes = (raw.match(/#?\b[0-9a-f]{6}\b/gi) || []).map(tsHex).filter(Boolean);
    if (hexes.length >= 8) { const vars = {}; TS_FIELDS.forEach(([k], i) => { vars[k] = hexes[i]; }); return { label: '', vars }; }
    if (hexes.length >= 1) return { label: '', vars: tsGenerate(hexes[hexes.length > 1 ? 1 : 0], tsContrast(hexes[0], '#000000') > 10 ? 'light' : 'dark') };
    return null;
  }
  function tsThemeColors(id) {
    const t = ctx.deckThemeFind(id);
    if (t && t.vars && TS_FIELDS.every(([k]) => tsHex(t.vars[k]))) return Object.assign({}, t.vars);
    const snap = ctx.deckThemeSnapshot();
    ctx.deckThemePreviewVisual(id, (t && t.accent) || '');
    const p = window.DeckThemePalette.read();
    ctx.deckThemeRestoreVisual(snap);
    const out = {};
    TS_FIELDS.forEach(([k]) => { out[k] = tsHex(p[k]) || '#808080'; });
    return out;
  }
  function open(opts) {
    opts = opts || {};
    try {
      let preservedSnap = null;
      document.querySelectorAll('#themeEditorModal').forEach(m => {
        if (!preservedSnap && m._tsSnap) preservedSnap = m._tsSnap;
        m.remove();
      });
      const editing = opts.edit ? ctx.deckCustomThemes().find(t => t.id === opts.from) : null;
      const base = ctx.deckThemeFind(opts.from) || ctx.deckThemeFind(ctx.deckEffectiveTheme()) || ctx.deckThemeFind('default');
      const snap = preservedSnap || ctx.deckThemeSnapshot();
      let vars = editing ? Object.assign({}, editing.vars) : tsThemeColors(base.id);
      TS_FIELDS.forEach(([k]) => { if (!tsHex(vars[k])) vars[k] = '#808080'; });
      const bd = document.createElement('div');
      bd._tsSnap = snap;
      bd.className = 'modal-backdrop open';
      bd.id = 'themeEditorModal';
      const startOpts = ctx.deckAllThemes().map(t => '<option value="' + ctx.escHtml(t.id) + '"' + (t.id === base.id ? ' selected' : '') + '>' + ctx.escHtml(t.label) + '</option>').join('');
      bd.innerHTML = '<div class="modal theme-editor" role="dialog" aria-labelledby="teTitle" style="width:min(720px,100%)">' +
        '<h2 id="teTitle">' + (editing ? 'Edit theme' : 'New theme') + '</h2>' +
        '<p class="hint">Changes preview on the whole app as you go. Deck may lighten or darken text that would be hard to read.</p>' +
        '<div class="te-top">' +
          '<label>Name <input type="text" id="teName" maxlength="40" autocomplete="off" spellcheck="false"></label>' +
          '<label>Start from <select id="teFrom">' + startOpts + '</select></label>' +
        '</div>' +
        '<div class="te-tools"><span>Quick start</span>' +
          '<button type="button" class="pin-btn" data-gen="dark" title="A dark palette built around the accent below">Dark from accent</button>' +
          '<button type="button" class="pin-btn" data-gen="light" title="A light palette built around the accent below">Light from accent</button>' +
          '<button type="button" class="pin-btn" data-gen="flip" title="Same accent, opposite brightness">Flip light / dark</button>' +
          '<button type="button" class="pin-btn" data-gen="random">Surprise me</button></div>' +
        '<div class="te-body"><div class="te-fields">' + TS_FIELDS.map(([k, label, tip]) =>
          '<div class="te-row" data-k="' + k + '" title="' + tip + '"><label for="te_' + k + '">' + label + '</label>' +
          '<input type="color" id="te_' + k + '"><input type="text" class="te-hex" data-k="' + k + '" maxlength="7" spellcheck="false" aria-label="' + label + ' hex"></div>').join('') +
        '</div><div class="te-preview" aria-hidden="true">' +
          '<div class="tp-bar"><span class="tp-dot"></span><b>Deck</b><span class="tp-live">LIVE</span></div>' +
          '<div class="tp-card"><div class="tp-title">Stream title</div><div class="tp-dim">Channel · 12K watching</div>' +
          '<div class="tp-input">Paste link to play…</div><div class="tp-btns"><span class="tp-btn">Queue</span><span class="tp-btn tp-primary">Play</span></div>' +
          '<div class="tp-slider"><i></i></div></div>' +
          '<div class="te-contrast" id="teContrast"></div></div></div>' +
        '<details class="te-share"><summary>Share · import</summary>' +
          '<p class="hint">Export copies this theme as text. Import takes that text, 8 hex colours in the order above, or a single colour to build from.</p>' +
          '<textarea id="teIO" rows="3" spellcheck="false" placeholder="Paste a shared theme here" aria-label="Theme share text"></textarea>' +
          '<div class="te-io-btns"><button type="button" class="pin-btn" id="teImport">Import</button><button type="button" class="pin-btn" id="teExport">Export (copy)</button></div></details>' +
        '<div class="actions">' + (editing ? '<button type="button" class="te-delete" id="teDelete">Delete</button>' : '') +
          '<span class="te-msg" id="teMsg" role="status"></span>' +
          '<button type="button" id="teCancel">Cancel</button>' +
          (editing ? '<button type="button" id="teSaveCopy">Save as new</button>' : '') +
          '<button type="button" class="primary" id="teSave">' + (editing ? 'Save' : 'Save & use') + '</button></div></div>';
      document.body.appendChild(bd);
      const $ = (s) => bd.querySelector(s);
      const say = (t) => { $('#teMsg').textContent = t || ''; };
      $('#teName').value = editing ? editing.label : ('My ' + String(base.label || 'theme').replace(/\s*\(light\)$/i, '')).slice(0, 40);
      const preview = () => {
        try {
          const light = ctx.deckHexLum(vars.bg) > 0.5;
          window.DeckThemePalette.reset();
          const cl = document.documentElement.classList;
          ctx.DECK25_THEMES.forEach(t => cl.remove('theme-' + t));
          cl.toggle('theme-light', light);
          cl.add('theme-palette');
          ctx.deckApplyAccent('');
          window.DeckThemePalette.apply(vars);
          document.documentElement.style.setProperty('--accent-soft', ctx.deckHexRgba(vars.focus, 0.35));
          window.DeckThemePalette.ensureReadable();
        } catch (e) { ctx.deckWarn('theme-studio:preview', e); }
        const c = tsContrast(vars.text, vars.bg), c2 = tsContrast(vars.textDim, vars.bg);
        $('#teContrast').innerHTML = 'Text contrast <b>' + c.toFixed(1) + ':1</b> · secondary <b>' + c2.toFixed(1) + ':1</b>' +
          (Math.min(c, c2) < 4.5 ? ' <span class="te-warn">— low; Deck will adjust it</span>' : ' <span class="te-ok">✓ readable</span>');
      };
      const fill = () => {
        TS_FIELDS.forEach(([k]) => { $('#te_' + k).value = vars[k]; $('.te-hex[data-k="' + k + '"]').value = vars[k]; });
        preview();
      };
      let dirty = false;
      TS_FIELDS.forEach(([k]) => {
        $('#te_' + k).addEventListener('input', (e) => { vars[k] = e.target.value; $('.te-hex[data-k="' + k + '"]').value = vars[k]; dirty = true; preview(); });
        $('.te-hex[data-k="' + k + '"]').addEventListener('input', (e) => {
          const v = tsHex(e.target.value);
          e.target.classList.toggle('bad', !v);
          if (!v) return;
          vars[k] = v; $('#te_' + k).value = v; dirty = true; preview();
        });
      });
      $('#teFrom').addEventListener('change', (e) => {
        vars = tsThemeColors(e.target.value);
        if (!editing && !dirty) $('#teName').value = ('My ' + String((ctx.deckThemeFind(e.target.value) || {}).label || 'theme').replace(/\s*\(light\)$/i, '')).slice(0, 40);
        fill(); say('Colours from ' + ((ctx.deckThemeFind(e.target.value) || {}).label || e.target.value) + '.');
      });
      bd.querySelectorAll('[data-gen]').forEach(b => b.addEventListener('click', () => {
        const g = b.dataset.gen;
        if (g === 'random') {
          const h = Math.floor(Math.random() * 360);
          vars = tsGenerate(tsHsl(h, 55 + Math.random() * 40, 50 + Math.random() * 15), Math.random() < 0.3 ? 'light' : 'dark');
        } else if (g === 'flip') vars = tsGenerate(vars.focus, ctx.deckHexLum(vars.bg) > 0.5 ? 'dark' : 'light');
        else vars = tsGenerate(vars.focus, g);
        dirty = true; fill();
      }));
      const close = () => { try { bd.remove(); } catch (e) { ctx.deckWarn('theme-studio:close', e); } };
      const doneWith = (id) => { close(); try { if (typeof opts.onDone === 'function') opts.onDone(id); } catch (e) { ctx.deckWarn('theme-studio:done', e); } };
      const revert = () => { try { ctx.deckThemeRestoreVisual(snap); } catch (e) { ctx.deckWarn('theme-studio:revert', e); } doneWith(null); };
      const save = (asNew) => {
        const label = $('#teName').value.trim().slice(0, 40);
        if (!label) { say('Give the theme a name.'); $('#teName').focus(); return; }
        const list = ctx.deckCustomThemes();
        if (list.some(t => t.label.toLowerCase() === label.toLowerCase() && !(editing && !asNew && t.id === editing.id)) ||
            ctx.DECK_THEME_CATALOG.some(t => t.label.toLowerCase() === label.toLowerCase())) { say('A theme called "' + label + '" already exists.'); return; }
        if ((asNew || !editing) && list.length >= 100) { say('You have 100 themes — delete one first.'); return; }
        const clean = {}; TS_FIELDS.forEach(([k]) => { clean[k] = tsHex(vars[k]) || '#808080'; });
        let id;
        if (editing && !asNew) { id = editing.id; list.forEach(t => { if (t.id === id) { t.label = label; t.vars = clean; } }); }
        else { id = 'my-' + tsSlug(label) + '-' + Math.random().toString(36).slice(2, 6); list.push({ id, label, vars: clean }); }
        try { tsSaveList(list); } catch (e) { say('Could not save: ' + String(e.message || e)); return; }
        try { localStorage.setItem('deck_theme', id); } catch (e) { ctx.deckWarn('theme-studio:save', e); }
        ctx.DECK25.accentTouched = false;
        ctx.deckThemeDropAccent();
        ctx.deckApplyEffectiveTheme();
        try { ctx.deckFillThemeSelects(); if (ctx.deckEl('setTheme')) ctx.deckEl('setTheme').value = id; if (ctx.deckEl('setAccent')) ctx.deckEl('setAccent').value = clean.focus; } catch (e) { ctx.deckWarn('theme-studio:selects', e); }
        ctx.clearThemePreviewState();
        ctx.setErrorLine('Theme "' + label + '" saved and in use' + (ctx.DECK25.themeAuto !== 'off' ? ' (auto day / night is on — pick it as the day or night theme to keep it).' : '.'));
        doneWith(id);
      };
      $('#teSave').addEventListener('click', () => save(false));
      if ($('#teSaveCopy')) $('#teSaveCopy').addEventListener('click', () => save(true));
      $('#teCancel').addEventListener('click', revert);
      if ($('#teDelete')) $('#teDelete').addEventListener('click', async () => {
        let ok = false;
        try { const ask = document.getElementById('askModal'); if (ask) document.body.appendChild(ask); } catch (e) { ctx.deckWarn('theme-studio:ask', e); }
        try { ok = await ctx.deckConfirm('Delete theme?', '“' + editing.label + '” will be removed. This can’t be undone.', 'Delete'); } catch (e) { ok = false; }
        if (!ok) return;
        try { tsSaveList(ctx.deckCustomThemes().filter(t => t.id !== editing.id)); } catch (e) { ctx.deckWarn('theme-studio:del', e); }
        ['deck_theme', 'deck_theme_day', 'deck_theme_night'].forEach(k => { if (ctx.deckLS(k) === editing.id) ctx.deckLS(k, k === 'deck_theme_day' ? 'day' : 'default'); });
        if (ctx.DECK25.themeDay === editing.id) ctx.DECK25.themeDay = 'day';
        if (ctx.DECK25.themeNight === editing.id) ctx.DECK25.themeNight = 'default';
        if (snap.theme === editing.id) { ctx.DECK25.accent = ''; ctx.deckLS('deck_accent', ''); snap.theme = 'default'; snap.accent = ''; }
        try { ctx.deckThemeRestoreVisual(snap); ctx.deckFillThemeSelects(); } catch (e) { ctx.deckWarn('theme-studio:restore', e); }
        ctx.setErrorLine('Theme "' + editing.label + '" deleted.');
        doneWith(null);
      });
      $('#teExport').addEventListener('click', async () => {
        const txt = JSON.stringify({ deckTheme: 1, name: $('#teName').value.trim() || 'Theme', colors: vars });
        $('#teIO').value = txt;
        let copied = false;
        try { await navigator.clipboard.writeText(txt); copied = true; } catch (e) { ctx.deckWarn('theme-studio:copy', e); }
        say(copied ? 'Copied — paste it anywhere to share.' : 'Select the text below and copy it.');
        if (!copied) { $('#teIO').focus(); $('#teIO').select(); }
      });
      $('#teImport').addEventListener('click', () => {
        const r = tsParseImport($('#teIO').value);
        if (!r) { say('That isn’t a theme — paste exported text or hex colours.'); return; }
        TS_FIELDS.forEach(([k]) => { if (r.vars[k]) vars[k] = r.vars[k]; });
        if (r.label && !editing) $('#teName').value = r.label;
        dirty = true; fill(); say('Imported — Save to keep it.');
      });
      bd.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); revert(); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(false); }
      }, true);
      bd.addEventListener('mousedown', (e) => { if (e.target === bd) revert(); });
      fill();
      setTimeout(() => { try { $('#teName').focus(); $('#teName').select(); } catch (e) { ctx.deckWarn('theme-studio:focus', e); } }, 30);
      return true;
    } catch (e) { return false; }
  }
  return { open, generate: tsGenerate, parseImport: tsParseImport };
});
