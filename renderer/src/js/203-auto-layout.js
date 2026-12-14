  // ═══ Auto-layout by aspect ratio ═══
  // When the grid is rebuilt, vertical streams take narrow cells and
  // widescreen ones take wide cells — instead of every tile being the same
  // 16:9 box. Uniform grids reshape (all vertical → one row of narrow cells;
  // all ultrawide → one column of wide cells); mixed grids span tall tiles
  // over two rows and wide tiles over two columns while the grid has slack,
  // and never clip a tile to make room. Settings ▸ Playback.
  function autoLayoutPref() {
    try { return localStorage.getItem('deck_auto_layout') !== '0'; } catch (e) { return true; }
  }
  try {
    deckSettingsToggle({ id: 'setAutoLayout', key: 'deck_auto_layout', def: true, section: 'Playback',
      label: 'Auto-layout by aspect ratio', hint: 'Narrow cells for vertical streams, wide cells for ultrawide.' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:14', e); }
  /* Static styles live in 50-runtime-services.css. */
  const AL_OVERRIDE = {};   // si -> ar (tests + future per-slot control)
  function autoLayoutAspect(si) {
    try {
      if (AL_OVERRIDE[si] != null) return AL_OVERRIDE[si];
      const s = (typeof slots !== 'undefined' && slots[si]) || null;
      if (!s) return null;
      // Native players: real frame size.
      try {
        const scr = (typeof screens !== 'undefined' && screens[si]) || null;
        const v = scr && (scr.querySelector('.nv-main') || scr.querySelector('video'));
        if (v && v.videoWidth > 0 && v.videoHeight > 0) return v.videoWidth / v.videoHeight;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:27', e); }
      // YouTube Shorts are vertical by construction.
      try {
        const u = String(s.url || '');
        if (/^https?:\/\/(www\.|m\.)?youtube\.com\/shorts\//i.test(u) || /^https?:\/\/youtu\.be\//i.test(u) && /shorts/i.test(u)) return 9 / 16;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:32', e); }
      try { if (s.parsed && s.parsed.kind === 'youtube' && /\/shorts\//i.test(s.url || '')) return 9 / 16; } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:33', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:34', e); }
    return null;
  }
  // Pure plan: aspects (null = normal) + grid shape → spans + optional template.
  function autoLayoutDecide(ars, cols, rows) {
    const n = ars.length;
    const kind = (ar) => (ar == null ? 'mid' : ar < 0.85 ? 'tall' : ar > 2.05 ? 'wide' : 'mid');
    const kinds = ars.map(kind);
    if (n >= 2 && kinds.every(k => k === 'tall')) return { template: { cols: n, rows: 1 }, spans: kinds.map(() => null) };
    if (n >= 2 && kinds.every(k => k === 'wide')) return { template: { cols: 1, rows: n }, spans: kinds.map(() => null) };
    const spans = kinds.map(() => null);
    let budget = Math.max(0, cols * rows - n);
    const order = [];
    kinds.forEach((k, i) => { if (k === 'tall') order.push({ i, rank: -(ars[i] || 0.5) }); else if (k === 'wide') order.push({ i, rank: -(ars[i] || 3) }); });
    order.sort((a, b) => b.rank - a.rank);
    order.forEach((o) => { if (budget <= 0) return; budget--; spans[o.i] = kinds[o.i]; });
    return { template: null, spans };
  }
  function autoLayoutGridShape() {
    try {
      const pel = (typeof playersEl !== 'undefined' && playersEl) || document.querySelector('.players');
      if (!pel) return { cols: 1, rows: 1 };
      if (pel.classList.contains('layout-2')) return { cols: 2, rows: 1 };
      if (pel.classList.contains('layout-4')) return { cols: 2, rows: 2 };
      if (pel.classList.contains('layout-6')) return { cols: 3, rows: 2 };
      if (pel.classList.contains('layout-9')) return { cols: 3, rows: 3 };
      if (pel.classList.contains('layout-n')) {
        const cs = getComputedStyle(pel);
        const c = String(pel.style.getPropertyValue('--auto-cols') || cs.getPropertyValue('--auto-cols') || '4').trim();
        const r = String(pel.style.getPropertyValue('--auto-rows') || cs.getPropertyValue('--auto-rows') || '4').trim();
        return { cols: Math.max(1, parseInt(c, 10) || 4), rows: Math.max(1, parseInt(r, 10) || 4) };
      }
      return { cols: 1, rows: 1 };
    } catch (e) { return { cols: 1, rows: 1 }; }
  }
  function autoLayoutApplyTo(n, cols, rows, ars) {
    let pel = null;
    try { pel = (typeof playersEl !== 'undefined' && playersEl) || document.querySelector('.players'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:71', e); }
    if (!pel) return null;
    try {
      const frames = Array.from(pel.querySelectorAll('.screen-frame'));
      frames.forEach(f => f.classList.remove('al-tall', 'al-wide'));
      pel.classList.remove('al-auto');
      pel.style.removeProperty('grid-template-columns');
      pel.style.removeProperty('grid-template-rows');
      if (!autoLayoutPref()) return { template: null, spans: [] };
      if (pel.classList.contains('focus-mode') || pel.classList.contains('focus-dim') || pel.classList.contains('custom-grid') || pel.classList.contains('lay-sidebar') || pel.classList.contains('lay-stack') || pel.classList.contains('du-smart-grid')) return { template: null, spans: [] };
      const plan = autoLayoutDecide(ars.slice(0, n), cols, rows);
      if (plan.template) {
        pel.style.setProperty('grid-template-columns', 'repeat(' + plan.template.cols + ', minmax(0, 1fr))');
        pel.style.setProperty('grid-template-rows', 'repeat(' + plan.template.rows + ', minmax(0, 1fr))');
      } else if (plan.spans.some(Boolean)) {
        pel.classList.add('al-auto');
        plan.spans.forEach((sp, i) => {
          if (sp && frames[i]) frames[i].classList.add(sp === 'tall' ? 'al-tall' : 'al-wide');
        });
      }
      return plan;
    } catch (e) { return null; }
  }
  function autoLayoutApply() {
    try {
      const n = (typeof layoutCount === 'number' ? layoutCount : 1);
      const shape = autoLayoutGridShape();
      const ars = [];
      for (let i = 0; i < n; i++) ars.push(autoLayoutAspect(i));
      return autoLayoutApplyTo(n, shape.cols, shape.rows, ars);
    } catch (e) { return null; }
  }
  try { deckHookAfter('applyLayout', 'auto-layout', () => { autoLayoutApply(); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:103', e); }
  try {
    deckPaletteExtra.push({ label: 'Auto-layout by aspect: on/off', run: () => {
      try { localStorage.setItem('deck_auto_layout', autoLayoutPref() ? '0' : '1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:106', e); }
      try { autoLayoutApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:107', e); }
      try { errorLine.textContent = 'Auto-layout ' + (autoLayoutPref() ? 'on' : 'off') + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:108', e); }
    }, hay: 'auto layout aspect ratio vertical narrow wide grid' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:110', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      autoLayoutPref: () => autoLayoutPref(),
      autoLayoutSet: (v) => { try { localStorage.setItem('deck_auto_layout', v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:114', e); } try { autoLayoutApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:114', e); } return autoLayoutPref(); },
      autoLayoutAspect: (si) => autoLayoutAspect(si),
      autoLayoutOverride: (si, ar) => { if (ar == null) delete AL_OVERRIDE[si]; else AL_OVERRIDE[si] = ar; return true; },
      autoLayoutDecide: (ars, cols, rows) => autoLayoutDecide(ars, cols, rows),
      autoLayoutApplyTo: (n, c, r, ars) => autoLayoutApplyTo(n, c, r, ars),
      autoLayoutApply: () => autoLayoutApply()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('203-auto-layout:121', e); }
