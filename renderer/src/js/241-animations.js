  // ═══ Animation preferences (Settings ▸ Animations) ═══
  // One preference layer for every entrance/exit in the app. The CSS part
  // 73-animations.css owns the visuals; this part stores the choice, previews
  // it live from the Settings controls, restores it on Cancel, and exposes the
  // same helpers to the JS-driven animations (layout FLIP, home paging, queue
  // hover, smooth scrolling).
  const ANIM_DEFAULTS = {
    style: 'slide', speed: 'normal',
    menus: true, panels: true, toasts: true, chrome: true,
    hover: true, meters: true, reduce: true
  };
  const ANIM_KEYS = {
    style: 'deck_anim_style', speed: 'deck_anim_speed',
    menus: 'deck_anim_menus', panels: 'deck_anim_panels', toasts: 'deck_anim_toasts',
    chrome: 'deck_anim_chrome', hover: 'deck_anim_hover', meters: 'deck_anim_meters',
    reduce: 'deck_anim_reduce'
  };
  const ANIM_CTRL = {
    style: 'setAnimStyle', speed: 'setAnimSpeed',
    menus: 'setAnimMenus', panels: 'setAnimPanels', toasts: 'setAnimToasts',
    chrome: 'setAnimChrome', hover: 'setAnimHover', meters: 'setAnimMeters',
    reduce: 'setAnimReduce'
  };
  const ANIM_STYLES = ['slide', 'fade', 'scale', 'none'];
  const ANIM_SPEEDS = ['fast', 'normal', 'slow'];
  function animStore(name) {
    try { return localStorage.getItem(ANIM_KEYS[name]); } catch (e) { return null; }
  }
  function animStored(name) {
    const raw = animStore(name);
    if (name === 'style') return ANIM_STYLES.indexOf(raw) >= 0 ? raw : ANIM_DEFAULTS.style;
    if (name === 'speed') return ANIM_SPEEDS.indexOf(raw) >= 0 ? raw : ANIM_DEFAULTS.speed;
    return raw == null ? ANIM_DEFAULTS[name] : raw === '1';
  }
  function animControl(name) {
    const el = document.getElementById(ANIM_CTRL[name]);
    if (!el) return ANIM_DEFAULTS[name];
    if (name === 'style') return ANIM_STYLES.indexOf(el.value) >= 0 ? el.value : ANIM_DEFAULTS.style;
    if (name === 'speed') return ANIM_SPEEDS.indexOf(el.value) >= 0 ? el.value : ANIM_DEFAULTS.speed;
    return !!el.checked;
  }
  function animAll(fromControls) {
    const out = {};
    Object.keys(ANIM_DEFAULTS).forEach((name) => { out[name] = fromControls ? animControl(name) : animStored(name); });
    return out;
  }
  function animOsReduce() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function animSpeedFactor(speed) { return speed === 'fast' ? 0.6 : speed === 'slow' ? 1.6 : 1; }
  function deckAnimApply(values) {
    const v = values || animAll(false);
    const style = ANIM_STYLES.indexOf(v.style) >= 0 ? v.style : ANIM_DEFAULTS.style;
    const speed = ANIM_SPEEDS.indexOf(v.speed) >= 0 ? v.speed : ANIM_DEFAULTS.speed;
    const root = document.documentElement;
    const os = animOsReduce();
    root.dataset.animStyle = style;
    root.dataset.animSpeed = speed;
    root.dataset.animReduce = v.reduce ? (os ? 'os' : 'auto') : 'off';
    [['menus', v.menus], ['panels', v.panels], ['toasts', v.toasts],
      ['chrome', v.chrome], ['hover', v.hover], ['meters', v.meters]].forEach(([name, on]) => {
      root.classList.toggle('anim-off-' + name, !on);
    });
    window.__deckMotion = {
      style: () => root.dataset.animStyle || ANIM_DEFAULTS.style,
      speed: () => root.dataset.animSpeed || ANIM_DEFAULTS.speed,
      osReduce: os,
      off: () => (root.dataset.animStyle === 'none') || (!!v.reduce && os),
      ms: (base) => Math.round((Number(base) || 200) * animSpeedFactor(root.dataset.animSpeed || ANIM_DEFAULTS.speed)),
      slide: () => (root.dataset.animStyle || ANIM_DEFAULTS.style) === 'slide',
      fade: () => (root.dataset.animStyle || ANIM_DEFAULTS.style) === 'fade',
      scale: () => (root.dataset.animStyle || ANIM_DEFAULTS.style) === 'scale'
    };
    try { window.dispatchEvent(new CustomEvent('deck-motion-change', { detail: Object.assign({}, v, { style, speed, osReduce: os }) })); } catch (e) { /* no CustomEvent */ }
    return Object.assign({}, v, { style, speed, osReduce: os });
  }
  function deckAnimPreview() {
    try { return deckAnimApply(animAll(true)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('241-animations:preview', e); return null; }
  }
  function deckAnimReset() {
    try {
      Object.keys(ANIM_DEFAULTS).forEach((name) => {
        const d = ANIM_DEFAULTS[name];
        localStorage.setItem(ANIM_KEYS[name], typeof d === 'boolean' ? (d ? '1' : '0') : d);
      });
      if (typeof DECK_SET_ROWS !== 'undefined') DECK_SET_ROWS.forEach(deckSettingsSync);
      return deckAnimApply();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('241-animations:reset', e); return null; }
  }
  function deckAnimPreviewRow() {
    try {
      const anchor = document.getElementById(ANIM_CTRL.reduce);
      const host = anchor && anchor.closest ? anchor.closest('.settings-modal, #settingsModal, .modal') : null;
      if (!host || document.getElementById('animActionsRow')) return;
      const row = document.createElement('div');
      row.className = 'row set-info';
      row.id = 'animActionsRow';
      row.innerHTML = '<span class="hint">Changes preview immediately. Save keeps them; Cancel restores your previous motion.</span>' +
        '<span class="set-actions"><button type="button" class="pin-btn" id="animPreviewBtn">Preview motion</button>' +
        '<button type="button" class="pin-btn" id="animResetBtn">Reset to defaults</button></span>';
      const after = anchor.closest('.row');
      if (after && after.parentElement) after.insertAdjacentElement('afterend', row);
      else host.appendChild(row);
      const preview = row.querySelector('#animPreviewBtn');
      const reset = row.querySelector('#animResetBtn');
      if (preview) preview.addEventListener('click', () => {
        try {
          const surface = document.querySelector('#settingsModal .set-shell') || document.querySelector('#settingsModal .modal');
          if (surface) { surface.style.animation = 'none'; void surface.offsetWidth; surface.style.animation = ''; }
          if (typeof deckToast === 'function') deckToast('Animation preview: ' + (window.__deckMotion ? window.__deckMotion.style() : 'slide') + ' · ' + (window.__deckMotion ? window.__deckMotion.speed() : 'normal'), 'info');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('241-animations:preview-button', e); }
      });
      if (reset) reset.addEventListener('click', () => { deckAnimReset(); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('241-animations:actions', e); }
  }

  // Rows live in the Animations section. deckSettingsSelect/Toggle handle the
  // localStorage read on open, the write on Save and the onChange apply.
  deckSettingsSelect({
    id: 'setAnimStyle', key: ANIM_KEYS.style, def: 'slide', section: 'Animations',
    label: 'Animation style',
    options: [['slide', 'Slide in / out (default)'], ['fade', 'Fade in / out'], ['scale', 'Scale + fade in / out'], ['none', 'None (instant)']],
    hint: 'Slide moves panels, menus, dialogs, toasts and slot chrome into place. Fade keeps position still; None removes entrance/exit motion.',
    onChange: () => deckAnimApply()
  });
  deckSettingsSelect({
    id: 'setAnimSpeed', key: ANIM_KEYS.speed, def: 'normal', section: 'Animations',
    label: 'Animation speed',
    options: [['fast', 'Fast · 120 ms'], ['normal', 'Normal · 200 ms'], ['slow', 'Slow · 320 ms']],
    hint: 'Scales every entrance, exit, hover and overlay transition in Deck.',
    onChange: () => deckAnimApply()
  });
  deckSettingsToggle({
    id: 'setAnimMenus', key: ANIM_KEYS.menus, def: true, section: 'Animations',
    label: 'Menus, dialogs and tooltips',
    hint: 'Drop-downs, context menus, Settings, the command palette and preview cards.',
    onChange: () => deckAnimApply()
  });
  deckSettingsToggle({
    id: 'setAnimPanels', key: ANIM_KEYS.panels, def: true, section: 'Animations',
    label: 'Panels and layout',
    hint: 'The queue, side panels, grid handles and layout changes.',
    onChange: () => deckAnimApply()
  });
  deckSettingsToggle({
    id: 'setAnimToasts', key: ANIM_KEYS.toasts, def: true, section: 'Animations',
    label: 'Toasts and notices',
    hint: 'Status messages, clip notices and undo prompts.',
    onChange: () => deckAnimApply()
  });
  deckSettingsToggle({
    id: 'setAnimChrome', key: ANIM_KEYS.chrome, def: true, section: 'Animations',
    label: 'Slot chrome and overlays',
    hint: 'Slot number, controls, viewer stats, player bars and autoplay prompts.',
    onChange: () => deckAnimApply()
  });
  deckSettingsToggle({
    id: 'setAnimHover', key: ANIM_KEYS.hover, def: true, section: 'Animations',
    label: 'Hover, focus and press feedback',
    hint: 'Buttons, rows, cards, tabs and menus answer the pointer with a short transition.',
    onChange: () => deckAnimApply()
  });
  deckSettingsToggle({
    id: 'setAnimMeters', key: ANIM_KEYS.meters, def: true, section: 'Animations',
    label: 'Progress bars and meters',
    hint: 'Seek fills, loading bars, levels and the equalizer animate as values change.',
    onChange: () => deckAnimApply()
  });
  deckSettingsToggle({
    id: 'setAnimReduce', key: ANIM_KEYS.reduce, def: true, section: 'Animations',
    label: 'Respect system reduce-motion',
    hint: 'When Windows asks apps to reduce motion, Deck follows. Turn off to keep your chosen style anyway.',
    onChange: () => deckAnimApply()
  });
  deckAnimPreviewRow();

  // Live preview from the controls; Cancel/Save handled below.
  Object.keys(ANIM_CTRL).forEach((name) => {
    try {
      const el = document.getElementById(ANIM_CTRL[name]);
      if (el) el.addEventListener('change', deckAnimPreview);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('241-animations:wire', e); }
  });
  try {
    const cancel = document.getElementById('settingsCancel');
    if (cancel) cancel.addEventListener('click', () => setTimeout(() => deckAnimApply(), 0));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('241-animations:cancel', e); }
  try {
    window.addEventListener('storage', (e) => {
      try { if (e && e.key && e.key.indexOf('deck_anim_') === 0) deckAnimApply(); } catch (err) { /* ignore */ }
    });
  } catch (e) { /* no storage events */ }
  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq && mq.addEventListener) mq.addEventListener('change', () => deckAnimApply());
    else if (mq && mq.addListener) mq.addListener(() => deckAnimApply());
  } catch (e) { /* no matchMedia */ }

  deckAnimApply();
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      animPrefs: () => animAll(false),
      animApply: (v) => deckAnimApply(v || animAll(false)),
      animPreview: deckAnimPreview,
      animReset: deckAnimReset,
      animControls: () => {
        const out = {};
        Object.keys(ANIM_CTRL).forEach((name) => {
          const el = document.getElementById(ANIM_CTRL[name]);
          out[name] = el ? (name === 'style' || name === 'speed' ? el.value : !!el.checked) : null;
        });
        return out;
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('241-animations:hooks', e); }
