  // ═══ Speed button + slider, channel speeds that learn, multi-key shortcuts,
  //     Settings keyboard navigation, menu icons, lists that keep their rows,
  //     audio-only that really hides the picture ═══

  // ——— 1. Player-bar speed: a click steps by the chosen interval (default
  //     0.25×, up to 3×, then wraps) and opens a fine slider (0–3× in 0.01
  //     steps) above the bar ———
  const SPD_STEP_DEFAULT = 0.25, SPD_STEP_MIN = 0.01, SPD_MAX = 3, SPD_STEP_KEY = 'deck_speed_step_v1';
  function spdStepClamp(v) {
    const n = parseFloat(String(v == null ? '' : v).replace(',', '.'));
    if (!isFinite(n) || n <= 0) return SPD_STEP_DEFAULT;
    return Math.round(Math.min(SPD_MAX, Math.max(SPD_STEP_MIN, n)) * 100) / 100;
  }
  function spdStepGet() {
    try {
      const raw = localStorage.getItem(SPD_STEP_KEY);
      if (raw == null || raw === '') return SPD_STEP_DEFAULT;
      return spdStepClamp(raw);
    } catch (e) { return SPD_STEP_DEFAULT; }
  }
  function spdStepFmt(step) { return String(Math.round(step * 100) / 100); }
  function spdSyncPopStep(pop, step, keepInput) {
    if (!pop) return;
    const lbl = spdStepFmt(step);
    const dec = pop.querySelector('[data-spd="-1"]');
    const inc = pop.querySelector('[data-spd="1"]');
    if (dec) { dec.title = 'Decrease speed by ' + lbl + '×'; dec.setAttribute('aria-label', 'Decrease speed by ' + lbl); }
    if (inc) { inc.title = 'Increase speed by ' + lbl + '×'; inc.setAttribute('aria-label', 'Increase speed by ' + lbl); }
    const hint = pop.querySelector('.pc-spd-hint');
    if (hint) hint.textContent = 'Use − / + (' + lbl + '×) or the slider to adjust speed';
    const inp = pop.querySelector('.pc-spd-step-in');
    if (inp && !keepInput && document.activeElement !== inp) inp.value = lbl;
  }
  function spdStepSet(v, keepInput) {
    const step = spdStepClamp(v);
    try { localStorage.setItem(SPD_STEP_KEY, spdStepFmt(step)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:step', e); }
    document.querySelectorAll('.pc-spd-pop').forEach(p => spdSyncPopStep(p, step, keepInput));
    return step;
  }
  window.deckSpeedStep = spdStepGet;
  function spdNextUp(cur, step) {
    if (cur >= SPD_MAX - 0.001) return step;
    const next = cur + step;
    return Math.min(SPD_MAX, Math.round(next * 100) / 100);
  }
  function spdOf(v) { return v && v._spdPaused ? 0 : (v ? v.playbackRate : 1); }
  function spdSet(v, r, quiet) {
    if (!v) return;
    r = Math.max(0, Math.min(SPD_MAX, Math.round(r * 100) / 100));
    const i = pcSlotOfEl(v);
    const s = i >= 0 ? slots[i] : null;
    // 0× = hold the picture (media elements cannot play at 0).
    if (r === 0) { v._spdPaused = true; try { v.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:15', e); } }
    else {
      const was0 = v._spdPaused;
      v._spdPaused = false;
      const local = !!(s && s.parsed && String(s.parsed.kind || '').indexOf('local') === 0);
      if (s && !local) { s.speed = r; try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:20', e); } }
      try { v.playbackRate = Math.max(0.0625, r); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:21', e); }
      // Local files: this element only (no applySlotSpeed), remembered per file.
      if (local) { try { deckLocalSpeedRemember(v, Math.max(0.0625, r)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:23', e); } }
      if (was0) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    }
    const wrap = v.closest('.nv-wrap');
    const b = wrap && wrap.querySelector('.nv-bar .pl-speed, .nv-bar .pc-speed');
    if (b) b.textContent = r + '×';
    const pop = spdPopOf(v);
    if (pop) spdPaintPop(pop, r);
    if (!quiet) { try { plOsd(v, r === 0 ? 'Speed 0× (held)' : 'Speed ' + r + '×'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:31', e); } }
  }
  function spdPaintPop(pop, r) {
    const rng = pop.querySelector('input[type=range]');
    if (rng && document.activeElement !== rng) rng.value = String(r);
    const out = pop.querySelector('.pc-spd-v');
    if (out) out.textContent = r.toFixed(2) + '×';
  }
  // The slider may float on <body> (111 pcFloat), so find it by its video.
  function spdPopOf(v) {
    try { return [...document.querySelectorAll('.pc-spd-pop')].find(p => p._v === v && p.isConnected) || null; } catch (e) { return null; }
  }
  function spdPop(v, btn) {
    const wrap = v.closest('.nv-wrap');
    let pop = spdPopOf(v);
    if (pop) return pop;
    document.querySelectorAll('.pl-menu').forEach(m => m.remove());
    pop = document.createElement('div');
    const initStep = spdStepGet(), initLbl = spdStepFmt(initStep);
    pop.className = 'pl-menu pc-spd-pop';
    pop.innerHTML = '<div class="pc-spd-h"><span>Speed</span><span class="pc-spd-set"><button type="button" data-spd="-1" title="Decrease speed by ' + initLbl + '×" aria-label="Decrease speed by ' + initLbl + '">−</button><b class="pc-spd-v"></b><button type="button" data-spd="1" title="Increase speed by ' + initLbl + '×" aria-label="Increase speed by ' + initLbl + '">+</button></span></div>' +
      '<input type="range" min="0" max="3" step="0.01" aria-label="Playback speed">' +
      '<div class="pc-spd-ticks"><span>0×</span><span>1×</span><span>2×</span><span>3×</span></div>' +
      '<div class="pc-spd-btns"><button type="button" data-r="1">Normal</button>' +
      '<label class="pc-spd-step" title="Custom speed step interval (0.01–3×, default 0.25)"><span>Step</span><input type="number" class="pc-spd-step-in" min="0.01" max="3" step="0.05" inputmode="decimal" value="' + initLbl + '" aria-label="Speed step interval"><span>×</span></label></div>' +
      '<div class="pc-spd-hint">Use − / + (' + initLbl + '×) or the slider to adjust speed</div>';
    pop._v = v;
    wrap.appendChild(pop);
    try { pcFloat(pop, btn); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:56', e); }
    spdPaintPop(pop, spdOf(v));
    pop.addEventListener('click', (e) => e.stopPropagation());
    pop.addEventListener('mousedown', (e) => e.stopPropagation());
    const rng = pop.querySelector('input[type=range]');
    rng.addEventListener('input', (e) => spdSet(v, +e.target.value, true));
    rng.addEventListener('change', (e) => spdSet(v, +e.target.value));
    const stepIn = pop.querySelector('.pc-spd-step-in');
    stepIn.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { pop.remove(); return; }
      if (e.key === 'Enter') { stepIn.blur(); return; }
      e.stopPropagation();
    });
    stepIn.addEventListener('input', () => {
      const n = parseFloat(String(stepIn.value || '').replace(',', '.'));
      if (isFinite(n) && n >= SPD_STEP_MIN && n <= SPD_MAX) spdStepSet(n, true);
    });
    const commitStep = () => {
      const step = spdStepSet(stepIn.value, false);
      stepIn.value = spdStepFmt(step);
    };
    stepIn.addEventListener('change', commitStep);
    stepIn.addEventListener('blur', commitStep);
    pop.querySelector('[data-r]').addEventListener('click', () => spdSet(v, 1));
    pop.querySelectorAll('[data-spd]').forEach((b) => b.addEventListener('click', () => {
      const dir = +b.dataset.spd;
      const cur = spdOf(v);
      const next = Math.max(0, Math.min(SPD_MAX, Math.round((cur + dir * spdStepGet()) * 100) / 100));
      spdSet(v, next);
    }));
    const close = (e) => {
      if (!pop.isConnected) { document.removeEventListener('mousedown', close, true); return; }
      if (pop.contains(e.target) || (btn && btn.contains(e.target))) return;
      pop.remove(); document.removeEventListener('mousedown', close, true);
    };
    setTimeout(() => document.addEventListener('mousedown', close, true), 0);
    v.addEventListener('ratechange', () => { if (pop.isConnected && !v._spdPaused) spdPaintPop(pop, Math.round(v.playbackRate * 100) / 100); });
    return pop;
  }
  // Runs before the buttons' own handlers (window capture), so both the
  // local-file speed button and the one other native players get behave alike.
  window.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.nv-bar .pl-speed, .nv-bar .pc-speed') : null;
    if (!b) return;
    e.stopPropagation(); e.preventDefault();
    const v = b.closest('.nv-wrap') && b.closest('.nv-wrap').querySelector('.nv-main');
    if (!v) return;
    const pop = spdPopOf(v);
    if (pop) {
      pop.remove();
    } else {
      spdPop(v, b);
    }
  }, true);
  // A click on the speed button must not count as "click on the icon that
  // opened a menu" (111 would close it): it steps instead.
  try { PC_POPS.push({ get: () => document.querySelector('.pc-spd-pop'), close: (m) => m.remove() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:92', e); }

  // ——— 2. Channel speeds learn by themselves ———
  // Changing a video's speed (bar, slot ⚙, keys, Shift+wheel, or YouTube's
  // own menu) makes it that channel's default for its next videos.
  const CHAN_AUTO_KEY = 'deck_chan_speed_auto';
  function chanAutoOn() { try { return localStorage.getItem(CHAN_AUTO_KEY) !== '0'; } catch (e) { return true; } }
  const chanLearnT = {};
  function chanLearn(i, v) {
    if (slots[i]?._liveSpeedAuto) return;
    if (!chanAutoOn() || !isFinite(v) || v <= 0) return;
    const learnedSlot = slots[i];
    clearTimeout(chanLearnT[i]);
    // Settle first: dragging a slider sends many values.
    chanLearnT[i] = setTimeout(() => {
      try {
        if (!learnedSlot || slots[i] !== learnedSlot || !spdApplies(i)) return;
        const ch = spdChan(i);
        if (!ch) return;
        const o = spdAll();
        const cur = o.chan[ch.key];
        const r = Math.round(v * 100) / 100;
        if (cur && Math.abs(cur.v - r) < 0.005) return;
        // A rate the speed profile applied isn't a choice about this channel.
        try {
          if (!cur && typeof deckSpdProfiles === 'function') {
            const pf = deckSpdProfiles();
            const want = pf.on ? (+pf[deckSpdCat(slots[i].url, (slots[i].parsed && slots[i].parsed.kind) || slots[i].kind)] || 1) : 1;
            if (Math.abs(want - 1) > 0.005 && Math.abs(want - r) < 0.005) return;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:121', e); }
        // Back at the platform default: no channel speed needed.
        const pl = spdPlat(i);
        const base = pl && isFinite(o.plat[pl]) ? o.plat[pl] : 1;
        if (!cur && Math.abs(base - r) < 0.005) return;
        o.chan[ch.key] = { v: r, name: String(ch.name || '').slice(0, 60), ts: Date.now(), auto: true };
        spdSave(o);
        try { pbFlash(ch.name + ' now opens at ' + r.toFixed(2) + '×', true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:128', e); }   // automatic: passive
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:129', e); }
    }, 1200);
  }
  try {
    const __applySpdR6 = applySlotSpeed;
    applySlotSpeed = function(i) {
      const r = __applySpdR6.apply(this, arguments);
      try { const s = slots[i]; if (s && !s._defaultsApplying && !IMEM_LOADING[i] && typeof s.speed === 'number' && s._spdUser !== false) chanLearn(i, s.speed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:136', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:139', e); }
  // YouTube menu changes are validated and learned by 50-per-item-settings.
  // A second consumer here used to learn buffering/seek resets as choices.
  function chanAutoFill() {
    const cb = document.getElementById('pbChanSpeedAuto');
    if (cb) cb.checked = chanAutoOn();
  }
  try {
    const cb = document.getElementById('pbChanSpeedAuto');
    if (cb) cb.addEventListener('change', () => { try { localStorage.setItem(CHAN_AUTO_KEY, cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:170', e); } });
    const sb = document.getElementById('settingsBtn');
    if (sb) sb.addEventListener('click', () => setTimeout(chanAutoFill, 50));
    chanAutoFill();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:174', e); }
  try {
    const __paintSpdR6 = spdPaintSettings;
    spdPaintSettings = function() {
      const r = __paintSpdR6.apply(this, arguments);
      try { const el = document.getElementById('pbChanSpeedCount'); if (el && /No channel or series defaults yet/.test(el.textContent)) el.textContent = 'No channel or series speeds yet — change the speed on any video and its channel (or local series) remembers it.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:179', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:182', e); }

  // ——— 3. Shortcuts: any combo, several keys held together too ———
  // Ctrl+Alt+Space, Alt+Shift+K, or two keys at once (Ctrl+K+J) record as
  // pressed. The combo is taken when the first key comes back up, so every
  // key held at that moment counts.
  const SC_HELD = [];
  const scName = (e) => (e.key === ' ' ? 'space' : String(e.key || '').toLowerCase());
  const SC_MODS = ['control', 'alt', 'shift', 'meta', 'os', 'altgraph'];
  let scPending = null;
  try {
    const __comboOfR6 = deckComboOf;
    deckComboOf = function(e) {
      const raw = __comboOfR6.apply(this, arguments);
      try {
        if (!raw || !e || !e.isTrusted || e.type !== 'keydown') return raw;
        const k = scName(e);
        if (SC_MODS.indexOf(k) >= 0) return raw;
        const others = SC_HELD.filter(x => x !== k);
        // Recording stops the event before other listeners see it: track here.
        if (SC_HELD.indexOf(k) < 0) SC_HELD.push(k);
        if (!others.length) return raw;
        const parts = raw.split('+');
        const main = parts.pop();
        const multi = parts.concat(others, [main]).join('+');
        if (DECK_SC.recording || DECK_SC.byCombo[multi]) return multi;
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('112-round6:208', err); }
      return raw;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:211', e); }
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted) return;
    const k = scName(e);
    if (SC_MODS.indexOf(k) < 0 && SC_HELD.indexOf(k) < 0) SC_HELD.push(k);
  }, true);
  window.addEventListener('keyup', (e) => {
    const k = scName(e);
    const at = SC_HELD.indexOf(k);
    if (at >= 0) SC_HELD.splice(at, 1);
    if (scPending && DECK_SC.recording) {
      const c = scPending; scPending = null;
      e.preventDefault();
      scFinal = true;
      try { deckEndRebind(false, c); } finally { scFinal = false; }
    }
  }, true);
  window.addEventListener('blur', () => { SC_HELD.length = 0; });
  let scFinal = false;
  try {
    const __endRebindR6 = deckEndRebind;
    deckEndRebind = function(cancel, combo) {
      const id = DECK_SC.recording;
      if (!cancel && combo && id && !scFinal) {
        // Global hotkeys go to the OS, which takes one key plus modifiers.
        if (String(id).indexOf('g-') === 0) {
          const p = combo.split('+'); const mods = p.filter(x => /^(ctrl|alt|shift)$/.test(x)); const keys = p.filter(x => !/^(ctrl|alt|shift)$/.test(x));
          combo = mods.concat(keys.slice(-1)).join('+');
        }
        // A forwarded key (embed / Alt+Space) has no key-up: take it now.
        const ev = window.event;
        if (ev && ev.isTrusted === false) { scPending = null; return __endRebindR6.call(this, cancel, combo); }
        scPending = combo;
        DECK_SC.recording = id;
        const keys = document.querySelector('#shortcutList .sc-keys.rec');
        if (keys) keys.textContent = deckComboLabel(combo) + ' …';
        return;
      }
      scPending = null;
      return __endRebindR6.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:252', e); }
  // Tell the main process which Ctrl / Alt combos are Deck's, so they also
  // work while an embedded player has focus (and Alt+Space is not eaten by
  // the window menu).
  function scPush() {
    try {
      if (!window.deck || !window.deck.scCombos) return;
      window.deck.scCombos(Object.keys(DECK_SC.byCombo || {}).filter(c => /(^|\+)(ctrl|alt)\+/.test(c)));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:260', e); }
  }
  try {
    const __rebuildR6 = deckRebuildShortcutIndex;
    deckRebuildShortcutIndex = function() { const r = __rebuildR6.apply(this, arguments); scPush(); return r; };
    const __beginR6 = deckBeginRebind;
    deckBeginRebind = function() { scPending = null; try { window.deck && window.deck.scRecording && window.deck.scRecording(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:266', e); } return __beginR6.apply(this, arguments); };
    const __endR6b = deckEndRebind;
    deckEndRebind = function() {
      const r = __endR6b.apply(this, arguments);
      try { if (!DECK_SC.recording && window.deck && window.deck.scRecording) window.deck.scRecording(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:270', e); }
      return r;
    };
    scPush();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:274', e); }

  // ——— 4. Settings: arrow keys ———
  // Sidebar: ↑ ↓ (Home / End) pick a section, → or Enter goes into it.
  // Settings: ↑ ↓ move between rows, ← → between the controls in a row and
  // back to the sidebar from the first one. Space / Enter toggle a checkbox,
  // Enter opens a list. Text boxes and sliders keep their own ← →.
  (function() {
    const bd = document.getElementById('settingsModal');
    if (!bd) return;
    const nav = () => bd.querySelector('.set-nav');
    const modal = () => bd.querySelector('.set-shell > .modal') || bd.querySelector('.modal');
    const vis = (el) => !!(el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden');
    const FOCUSABLE = 'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
    // A stop is a section header or a row that holds a control.
    function stops() {
      const m = modal();
      if (!m) return [];
      return Array.from(m.children).filter((el) => {
        if (!vis(el)) return false;
        if (el.classList.contains('settings-section')) return true;
        if (el.classList.contains('settings-search-wrap') || el.classList.contains('actions')) return false;
        if (el.classList.contains('set-dep-off')) return false;
        return !!Array.from(el.querySelectorAll(FOCUSABLE)).find(vis) || el.matches(FOCUSABLE);
      });
    }
    function ctrls(stop) {
      if (stop.classList.contains('settings-section')) return [stop];
      if (stop.matches(FOCUSABLE)) return [stop];
      return Array.from(stop.querySelectorAll(FOCUSABLE)).filter(vis);
    }
    function stopOf(el) { const m = modal(); let x = el; while (x && x.parentElement !== m) x = x.parentElement; return x; }
    let lastPointerAt = 0;
    function mark(stop, scroll) {
      bd.querySelectorAll('.kb-row').forEach(x => x.classList.remove('kb-row'));
      if (stop) { stop.classList.add('kb-row'); if (scroll) stop.scrollIntoView({ block: 'nearest' }); }
    }
    function focusStop(stop, end) {
      if (!stop) return;
      if (stop.classList.contains('settings-section') && !stop.hasAttribute('tabindex')) stop.setAttribute('tabindex', '0');
      const c = ctrls(stop);
      const t = end ? c[c.length - 1] : c[0];
      if (t) { t.focus({ preventScroll: true }); mark(stop, true); }
    }
    function sectionOf(stop) {
      const all = stops();
      for (let k = all.indexOf(stop); k >= 0; k--) if (all[k].classList.contains('settings-section')) return all[k];
      return null;
    }
    function navItems() { const n = nav(); return n ? Array.from(n.querySelectorAll('.set-nav-item')).filter(vis) : []; }
    function navFor(sec) { return navItems().find(b => b._sec === sec) || navItems().find(b => b.classList.contains('on')) || navItems()[0]; }
    const textLike = (el) => el && ((el.tagName === 'INPUT' && /^(text|search|password|url|email|number|time|range|color)$/.test(el.type)) || el.tagName === 'TEXTAREA');
    bd.addEventListener('keydown', (e) => {
      if (!bd.classList.contains('open') || e.ctrlKey || e.altKey || e.metaKey) return;
      if (DECK_SC.recording) return;
      const t = e.target;
      const n = nav();
      // Sidebar
      if (n && n.contains(t) && t.classList.contains('set-nav-item')) {
        const items = navItems(); const at = items.indexOf(t);
        let go = null;
        if (e.key === 'ArrowDown') go = items[Math.min(items.length - 1, at + 1)];
        else if (e.key === 'ArrowUp') go = items[Math.max(0, at - 1)];
        else if (e.key === 'Home') go = items[0];
        else if (e.key === 'End') go = items[items.length - 1];
        if (go) { e.preventDefault(); go.focus(); go.click(); return; }
        if (e.key === 'ArrowRight' || e.key === 'Enter') {
          e.preventDefault();
          if (e.key === 'Enter') t.click();
          const all = stops(); const sec = t._sec; const k = all.indexOf(sec);
          setTimeout(() => focusStop(all[k + 1] && !all[k + 1].classList.contains('settings-section') ? all[k + 1] : sec), e.key === 'Enter' ? 350 : 0);
        }
        return;
      }
      // Filter box: ↓ goes to the first match.
      if (t && t.id === 'settingsSearch') {
        if (e.key === 'ArrowDown') { e.preventDefault(); const all = stops(); focusStop(all.find(s => !s.classList.contains('settings-section')) || all[0]); }
        return;
      }
      const m = modal();
      if (!m || !m.contains(t)) return;
      const stop = stopOf(t);
      if (!stop) return;
      const all = stops();
      const at = all.indexOf(stop);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (t.tagName === 'TEXTAREA') return;
        e.preventDefault();
        if (e.key === 'ArrowUp' && at <= 0) { const si = document.getElementById('settingsSearch'); if (si && vis(si)) { si.focus(); mark(null); } return; }
        focusStop(all[e.key === 'ArrowDown' ? Math.min(all.length - 1, at + 1) : Math.max(0, at - 1)]);
        return;
      }
      // A text box hands ← back to the sidebar once the caret is at the start.
      if (e.key === 'ArrowLeft' && textLike(t) && t.type !== 'range' && t.selectionStart === 0 && t.selectionEnd === 0 && ctrls(stop).indexOf(t) === 0) {
        e.preventDefault(); const b = navFor(sectionOf(stop)); if (b) { b.focus(); mark(null); } return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !textLike(t)) {
        const c = ctrls(stop); const ci = c.indexOf(t);
        if (e.key === 'ArrowRight' && ci >= 0 && ci < c.length - 1) { e.preventDefault(); c[ci + 1].focus(); return; }
        if (e.key === 'ArrowLeft' && ci > 0) { e.preventDefault(); c[ci - 1].focus(); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); const b = navFor(sectionOf(stop)); if (b) { b.focus(); mark(null); } }
        if (t.tagName === 'SELECT') e.preventDefault();
        return;
      }
      if (e.key === 'Enter') {
        if (t.type === 'checkbox') { e.preventDefault(); t.click(); }
        else if (t.tagName === 'SELECT') { e.preventDefault(); try { t.showPicker(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('112-round6:379', err); } }
        else if (t.classList.contains('settings-section')) { e.preventDefault(); t.click(); }
      }
    }, true);
    bd.addEventListener('focusin', (e) => {
      if (Date.now() - lastPointerAt < 400) return;
      const m = modal();
      if (m && m.contains(e.target) && e.target.id !== 'settingsSearch') mark(stopOf(e.target), !!(e.target && e.target.matches && e.target.matches(':focus-visible')));
    });
    bd.addEventListener('mousedown', () => { lastPointerAt = Date.now(); mark(null); }, true);
    // Open: the sidebar's current section takes focus, ready for the arrows.
    try {
      const sb = document.getElementById('settingsBtn');
      if (sb) sb.addEventListener('click', () => setTimeout(() => {
        try {
          if (bd.contains(document.activeElement) && document.activeElement !== bd) return;
          const b = navItems().find(x => x.classList.contains('on')) || navItems()[0];
          if (b) b.focus({ preventScroll: true });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:393', e); }
      }, 260));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:395', e); }
    try {
      const n = nav();
      if (n && !n.querySelector('.set-nav-keys')) {
        const h = document.createElement('div');
        h.className = 'set-nav-keys';
        h.textContent = '↑ ↓ sections · → settings · ← back';
        n.appendChild(h);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:404', e); }
  })();

  // ——— 5. Menu icons for every More ▾ item ———
  try {
    Object.assign(DECK_ICON_PATHS, {
      chip: 'M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3M6 6h12v12H6zM9.5 9.5h5v5h-5z',
      snapLeft: 'M3 4h18v16H3zM12 4v16M5 7h5v10H5z',
      snapRight: 'M3 4h18v16H3zM12 4v16M14 7h5v10h-5z',
      center: 'M3 4h18v16H3zM7 8h10v8H7z'
    });
    Object.assign(DECK_MENU_ICONS, { memoryBtn: 'chip', snapLeftBtn: 'snapLeft', snapRightBtn: 'snapRight', snapCenterBtn: 'center', rememberWindowBtn: 'windowAnchor' });
    deckApplyIcons();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:417', e); }

  // ——— 6. Lists keep their rows when one item changes ———
  // (103-render-keep.js: a removal keeps the other rows' painted pictures
  // and the scroll position.)

  // ——— 7. Audio-only: the picture is gone, a slim card per slot instead ———
  function aoPaint() {
    try {
      const on = playersEl.classList.contains('audio-only');
      frames.forEach((f, i) => {
        let t = f.querySelector(':scope > .ao-card');
        if (!on || !slots[i]) { if (t) t.remove(); return; }
        if (!t) {
          t = document.createElement('div');
          t.className = 'ao-card';
          t.innerHTML = '<span class="ao-ic">♪</span><span class="ao-t"></span>';
          f.appendChild(t);
        }
        const s = slots[i];
        let name = s.customLabel || s.label || '';
        try { if (!s.customLabel && typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(s.url, s.label || s.url) || name; } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:438', e); }
        const el = t.querySelector('.ao-t');
        if (el.textContent !== name) el.textContent = name;
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:442', e); }
  }
  try {
    const __applyAoR6 = applyAudioOnly;
    applyAudioOnly = function() { const r = __applyAoR6.apply(this, arguments); aoPaint(); return r; };
    const __chromeAoR6 = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return; const r = __chromeAoR6.apply(this, arguments); aoPaint(); return r; };
    aoPaint();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:450', e); }

  // ——— 8. Aspect ratio / crop / zoom stick ———
  // updateSlotChrome re-applies the slot's rotate/zoom (deckApplyZoom), which
  // cleared the picture transform, so a chosen aspect snapped back to Default
  // on the next chrome refresh. The picture settings are kept per slot too,
  // compose with rotate/flip, and come back on a new file in the same slot.
  const R6_GEOM = {};   // slot index → last picture settings (slot objects get replaced)
  try {
    const __plGeomR6 = plGeom;
    plGeom = function(v) {
      const r = __plGeomR6.apply(this, arguments);
      try { if (v && v._dzTf) v.style.transform = (v._dzTf + ' ' + (v.style.transform || '')).trim(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:462', e); }
      return r;
    };
    const __plGeomSetR6 = plGeomSet;
    plGeomSet = function(v) {
      const r = __plGeomSetR6.apply(this, arguments);
      try { const i = pcSlotOfEl(v); if (i >= 0) R6_GEOM[i] = JSON.parse(JSON.stringify(v._plGeom || {})); } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:468', e); }
      return r;
    };
    const __applyZoomR6 = deckApplyZoom;
    deckApplyZoom = function(i) {
      const r = __applyZoomR6.apply(this, arguments);
      try {
        const v = screens[i] && screens[i].querySelector('video.nv-main');
        if (v) {
          if (!v._plGeom && slots[i] && R6_GEOM[i]) v._plGeom = JSON.parse(JSON.stringify(R6_GEOM[i]));
          v._dzTf = v.style.transform || '';
          if (v._plGeom) plGeom(v);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:481', e); }
      return r;
    };
    // A new file needs its own size before the picture can be fitted.
    document.addEventListener('loadedmetadata', (e) => {
      try {
        const v = e.target;
        if (!v || !v.classList || !v.classList.contains('nv-main')) return;
        const i = pcSlotOfEl(v);
        if (i >= 0) deckApplyZoom(i);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('112-round6:491', err); }
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:493', e); }

  // Test hook: give a slot a known channel (offline QA has no YouTube).
  let r6ChanOverride = null;
  try { const __spdChanR6 = spdChan; spdChan = function(i) { return r6ChanOverride || __spdChanR6.apply(this, arguments); }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:497', e); }
  try {
    Object.assign(window.__deck25, {
      r6FakeChannel: (c) => { r6ChanOverride = c || null; },
      r6SlotSpeed: (i, v) => { const s = slots[i]; if (!s) return null; if (v == null) delete s.speed; else { s.speed = v; applySlotSpeed(i); } return slotSpeed(i); },
      r6Speed: (i) => { const v = screens[i] && screens[i].querySelector('.nv-main'); return v ? spdOf(v) : null; },
      r6ChanSpeeds: () => spdAll().chan,
      r6Held: () => SC_HELD.slice(),
      r6Chrome: () => updateSlotChrome(),
      r6Rot: (i, deg) => { const z = deckZoomState(i); if (z) { z.rot = deg; deckApplyZoom(i); } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('112-round6:508', e); }
