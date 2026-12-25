  // ═══ Player chrome: one place per action, menus that toggle ═══
  // · When a slot has Deck's own player bar (local files, Kick VODs, direct
  //   links, podcasts, native live HLS), playback actions live on that bar:
  //   mute 🔊, CC, AUD (tracks, volume, delay), speed and ⚙ (picture, loop).
  //   The slot's top toolbar keeps the slot itself: focus, restart, solo,
  //   slot settings, swap, theater, close. Its 🔊 and volume row step aside,
  //   and slot settings drop the rows the bar already has.
  // · Embeds (YouTube, Twitch…) have no bar, so they keep everything on top.
  // · Inside the bar nothing repeats either: speed is the speed button,
  //   audio delay is in AUD, subtitle delay / style in CC.
  // · Every icon that opens a menu closes it on a second click, and a click
  //   on the video closes an open menu without pausing.

  function pcSlotOfEl(el) {
    for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && screens[k].contains(el)) return k;
    return -1;
  }
  function pcBar(i) {
    const sc = screens[i];
    return sc ? sc.querySelector('.nv-wrap .nv-bar') : null;
  }

  // ——— bar mute button (mirrors the slot's own mute state) ———
  function pcMutePaint() {
    document.querySelectorAll('.nv-bar .nv-mute').forEach((b) => {
      const i = pcSlotOfEl(b);
      const s = i >= 0 ? slots[i] : null;
      if (!s) return;
      const em = (function() { try { return !!effectiveMuted(i); } catch (e) { return !!s.muted; } })();
      b.setAttribute('data-no-action-icon', '');
      const icoKey = em ? 'volumeMute' : 'volume';
      if (b.dataset.muteIco !== icoKey) {
        b.dataset.muteIco = icoKey;
        b.innerHTML = typeof deckIcon === 'function' ? deckIcon(icoKey) : (em ? '🔇' : '🔊');
      }
      b.classList.toggle('muted', em);
      b.setAttribute('aria-pressed',String(!!s.muted));
      b.setAttribute('aria-label',(s.muted ? 'Unmute' : 'Mute')+' slot '+(i+1));
      b.title = em ? (s.muted ? 'Unmute (M)' : 'Muted by Solo or audio focus · click to mute this slot') : 'Mute (M) · volume and tracks are in Audio';
    });
  }
  function pcMark() {
    try {
      frames.forEach((f, i) => {
        const on = !!(slots[i] && pcBar(i));
        f.classList.toggle('has-nvbar', on);
        const g = f.querySelector('.slot-settings-btn');
        if (g && on) g.title = 'Slot settings: sleep, name, color, window, audio routing (playback is on the player bar)';
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:43', e); }
    pcMutePaint();
  }
  try {
    const __buildNvPc = deckBuildNativePlayer;
    deckBuildNativePlayer = function(opts) {
      const wrap = __buildNvPc.apply(this, arguments);
      try {
        const bar = wrap.querySelector('.nv-bar');
        if (bar && !bar.querySelector('.nv-mute')) {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'nv-mute'; b.setAttribute('data-no-action-icon', ''); b.dataset.muteIco = 'volume'; b.innerHTML = typeof deckIcon === 'function' ? deckIcon('volume') : '🔊'; b.title = 'Mute (M)';
          b.addEventListener('click',e => {
            e.stopPropagation();
            // Resolve the current owner after a player is moved or swapped.
            const i=pcSlotOfEl(b);if(i>=0&&slots[i])toggleMute(i);
          });
          // Before CC (the first of the audio / subtitle group), else before ⛶.
          const cc = bar.querySelector('.nv-cc') || [...bar.querySelectorAll('button')].find(x => x.textContent === 'CC');
          bar.insertBefore(b, cc || bar.querySelector('button[title="Fullscreen"]') || null);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:60', e); }
      // Seekable players without their own speed control (Kick VODs, direct
      // links) get one on the bar, so speed is in the same place everywhere.
      try {
        const v = wrap.querySelector('.nv-main'), bar = wrap.querySelector('.nv-bar');
        const addSpeed = () => setTimeout(() => {
          try {
            if (!bar || bar.querySelector('.pl-speed, .dm-spd, .pc-speed') || !isFinite(v.duration) || !(v.duration > 0)) return;
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'pc-speed'; b.title = 'Speed (click to cycle)';
            const paint = () => { b.textContent = (Math.round(v.playbackRate * 100) / 100) + '×'; };
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              const i = pcSlotOfEl(b);
              const L = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
              const k = L.findIndex(x => Math.abs(x - v.playbackRate) < 0.01);
              const r = L[(k + 1) % L.length] || 1;
              if (i >= 0 && slots[i]) { slots[i].speed = r; try { applySlotSpeed(i); } catch (err) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:77', err); } }
              v.playbackRate = r;
              paint();
            });
            v.addEventListener('ratechange', paint);
            paint();
            bar.insertBefore(b, bar.querySelector('.pl-gear') || bar.querySelector('button[title="Fullscreen"]') || null);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:84', e); }
        }, 400);
        if (v && bar) { if (v.readyState >= 1) addSpeed(); else v.addEventListener('loadedmetadata', addSpeed, { once: true }); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:87', e); }
      setTimeout(pcMark, 0);
      return wrap;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:91', e); }
  try {
    const __chromePc = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return;
      const r = __chromePc.apply(this, arguments);
      pcMark();
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:99', e); }
  try {
    // Slots load / unload without always repainting the chrome: watch the screens.
    let pcQueued = false;
    const mo = new MutationObserver(() => { if (pcQueued) return; pcQueued = true; requestAnimationFrame(() => { pcQueued = false; pcMark(); }); });
    for (let k = 0; k < MAX_SLOTS; k++) if (screens[k]) mo.observe(screens[k], { childList: true });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:105', e); }

  // ——— slot theater gets its own icon (⛶ is fullscreen on the bar) ———
  function pcTheaterIcons() {
    document.querySelectorAll('.theater-slot-btn').forEach((b) => { if (b.textContent !== '▭') b.textContent = '▭'; });
  }
  try {
    const __slotChromePc = deckAddSlotChrome;
    deckAddSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return; const r = __slotChromePc.apply(this, arguments); pcTheaterIcons(); return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:114', e); }
  pcTheaterIcons();

  // ——— slot settings: drop rows the player bar already has ———
  function pcTrimSlotPopup(i) {
    const pop = slotPopupEl;
    if (!pop) return;
    const rowOf = (label) => [...pop.querySelectorAll('.slot-popup-row')].find(x => (x.firstElementChild && x.firstElementChild.textContent.trim()) === label);
    const drop = (r) => {
      if (!r) return;
      // Notes right under a row explain that row (e.g. the speed default).
      let n = r.nextElementSibling;
      while (n && n.classList.contains('slot-popup-note') && !n.id) { const x = n.nextElementSibling; n.remove(); n = x; }
      r.remove();
    };
    // Keep a named entry in settings as well as the toolbar's ⇄ control.
    const swapMenu = pop.querySelector('[data-open-menu]');
    if (swapMenu) {
      const row = swapMenu.closest('.slot-popup-row');
      if (row) row.querySelectorAll('[data-swap-to]').forEach(b => b.remove());
      swapMenu.textContent = 'Swap / move…';
    }
    // A–B loop buttons say what they do; the keys go in the tooltip.
    try {
      const abRow = rowOf('Loop');
      if (abRow) abRow.querySelectorAll('.slot-popup-opts > button').forEach((b) => {
        const t = b.textContent;
        if (/^A \(I\)/.test(t)) { b.textContent = t.replace(/^A \(I\)/, 'Set A'); b.title = 'Loop start at the current position (I)'; }
        else if (/^B \(O\)/.test(t)) { b.textContent = t.replace(/^B \(O\)/, 'Set B'); b.title = 'Loop end at the current position — starts looping (O)'; }
        else if (t === '×') { b.textContent = 'Clear'; }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:145', e); }
    const bar = pcBar(i);
    if (!bar) return;
    const q = rowOf('Quality');
    if (q && q.querySelector('button[disabled]')) {   // nothing to pick for this source
      drop(q);
      pop.querySelectorAll('.slot-popup-note').forEach(n => { if (/Quality is embedded-controlled/.test(n.textContent)) n.remove(); });
    }
    if (bar.querySelector('.pl-speed, .dm-spd, .pc-speed')) {   // speed button on the bar
      drop(rowOf('Default')); drop(pop.querySelector('.dk-speeds-row')); drop(rowOf('Speed'));
    }
    drop(rowOf('Captions'));                           // CC is on the bar
    if (bar.querySelector('.pl-gear')) {
      drop(rowOf('Up-next'));                          // ⚙ ▸ Play the next file
      drop(rowOf('Zoom')); drop(rowOf('Pan'));         // ⚙ ▸ Aspect / Crop / Zoom
      const ab = rowOf('Loop');                        // A–B points, not ⚙ ▸ Loop
      if (ab && /Set A|A \(I\)/.test(ab.textContent)) ab.firstElementChild.textContent = 'A–B repeat';
    }
    pop.classList.add('pc-trim');
  }
  // Keep the icon that opened a popup uncovered, so a second click reaches it:
  // below the icon, else above it, else beside it (it scrolls when taller).
  function pcPlace(pop, a) {
    try {
      if (!pop || !pop.isConnected || !a) return;
      const r = a.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight, m = 12;
      const h = pop.offsetHeight, w = pop.offsetWidth;
      let top, left = Math.max(8, Math.min(W - w - 8, r.left - 120));
      if (r.bottom + 6 + h <= H - m) top = r.bottom + 6;
      else if (r.top - 6 - h >= m) top = r.top - 6 - h;
      else {
        top = Math.max(m, Math.min(H - m - h, r.top));
        left = r.right + 8 + w <= W - 8 ? r.right + 8 : Math.max(8, r.left - 8 - w);
      }
      pop.style.top = Math.round(top) + 'px';
      pop.style.left = Math.round(left) + 'px';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:181', e); }
  }
  try {
    const __slotPopupPc = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __slotPopupPc.apply(this, arguments);
      try {
        if (slotPopupEl) {
          slotPopupEl._pcAnchor = anchorBtn || document.querySelector('.screen-frame[data-slot="' + i + '"] .slot-settings-btn');
          pcTrimSlotPopup(i);
          const pop = slotPopupEl;
          requestAnimationFrame(() => pcPlace(pop, pop._pcAnchor));
          // Keep the slot toolbar (and the ⚙ that closes this) showing meanwhile.
          frames.forEach((f, k) => f.classList.toggle('pc-pop', k === i));
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:196', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:199', e); }
  try {
    const __closePopPc = closeSlotPopup;
    closeSlotPopup = function() {
      const r = __closePopPc.apply(this, arguments);
      try { frames.forEach(f => f.classList.remove('pc-pop')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:204', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:207', e); }
  try {
    const __slotMenuPc = deckOpenSlotMenu;
    deckOpenSlotMenu = function(i, anchorBtn) {
      const r = __slotMenuPc.apply(this, arguments);
      try { if (deckSlotMenuEl) deckSlotMenuEl._pcAnchor = anchorBtn; } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:212', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:215', e); }

  // ——— bar menus float against the window, not inside the (maybe short) player ———
  // A slot can be a 96px audio-only card or a small grid tile: a menu kept
  // inside it showed only its header. Outside fullscreen, bar menus move to
  // <body> (the slot's .screen is a size container, so position:fixed inside
  // it would still be clipped) and sit above their button, or below it when
  // there is no room above, always inside the window.
  function pcMenuWrap(m) { return m && (m._nvWrap || (m.closest && m.closest('.nv-wrap'))); }
  function pcPlaceMenu(m) {
    try {
      const a = m._flAnchor;
      if (!m.isConnected || !m.classList.contains('pl-float')) return;
      if (!a || !a.isConnected) { m.remove(); return; }
      const r = a.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight, g = 6, edge = 8;
      if (!r.width && !r.height) { m.remove(); return; }
      const cap = Math.min(H * 0.7, 520);
      const up = r.top - g - edge, down = H - r.bottom - g - edge;
      m.style.maxHeight = cap + 'px';
      const natural = Math.min(cap, m.scrollHeight + 2);
      let top;
      if (natural <= up) top = r.top - g - natural;
      else if (natural <= down) top = r.bottom + g;
      else if (up >= down) { m.style.maxHeight = Math.max(80, up) + 'px'; top = edge; }
      else { m.style.maxHeight = Math.max(80, down) + 'px'; top = r.bottom + g; }
      const w = m.offsetWidth;
      const left = Math.max(edge, Math.min(W - w - edge, r.right - w));
      m.style.top = Math.round(top) + 'px';
      m.style.left = Math.round(left) + 'px';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:244', e); }
  }
  function pcFloat(m, anchor) {
    try {
      if (!m || !m.isConnected) return m;
      const wrap = pcMenuWrap(m);
      m._nvWrap = wrap;
      // Not _pcAnchor: the speed slider steps on a second click instead of closing.
      m._flAnchor = anchor || m._pcAnchor;
      if (!m._flAnchor) return m;   // opened by script / key, no icon: stays in the player
      // Fullscreen shows only the fullscreen element: keep the menu inside it.
      const fs = document.fullscreenElement;
      if (fs && wrap && (fs === wrap || fs.contains(wrap))) return m;
      if (m.parentElement !== document.body) document.body.appendChild(m);
      m.classList.add('pl-float');
      pcPlaceMenu(m);
      if (!m._pcRO) {
        const again = () => { if (!m.isConnected) { cleanup(); return; } pcPlaceMenu(m); };
        const onScroll = (e) => { if (!m.contains(e.target)) again(); };
        const gone = deckBodyObserve(() => { if (!m.isConnected) cleanup(); }, { subtree: false });
        const cleanup = () => { try { m._pcRO.disconnect(); gone.disconnect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:264', e); } window.removeEventListener('resize', again); window.removeEventListener('scroll', onScroll, true); };
        m._pcRO = new ResizeObserver(again);
        m._pcRO.observe(m);
        window.addEventListener('resize', again);
        window.addEventListener('scroll', onScroll, true);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:270', e); }
    return m;
  }
  // The bar stays up while one of its menus is open, wherever the menu sits.
  try {
    const __holdPc = nvBarHold;
    nvBarHold = function(nv) {
      if (__holdPc.apply(this, arguments)) return true;
      try { return [...document.querySelectorAll('body > .pl-menu')].some(m => m._nvWrap === nv); } catch (e) { return false; }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:280', e); }

  // ——— bar ⚙ and AUD: no repeats, remember the icon that opened them ———
  try {
    const __plMenuPc = plMenu;
    plMenu = function(v, anchor) {
      const m = __plMenuPc.apply(this, arguments);
      try {
        m._pcAnchor = anchor;
        pcFloat(m, anchor);
        const bar = (v.closest('.nv-wrap') || m._nvWrap).querySelector('.nv-bar');
        const r = (sel) => { const x = m.querySelector(sel); return x ? x.closest('.pl-m-r') : null; };
        if (bar && bar.querySelector('.pl-speed')) { const x = r('select[data-k="speed"]'); if (x) x.remove(); }   // speed button
        { const x = r('[data-ad]'); if (x) x.remove(); }          // AUD ▸ Audio delay
        { const x = r('[data-sd]'); if (x) x.remove(); }          // CC ▸ Delay
        { const x = m.querySelector('[data-a="subs"]'); if (x) x.remove(); }   // CC button
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:296', e); }
      return m;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:299', e); }
  try {
    const __audMenuPc = plAudMenu;
    plAudMenu = function(v, anchor) {
      const m = __audMenuPc.apply(this, arguments);
      try {
        if (m) {
          m._pcAnchor = anchor;
          // Mute is the 🔊 next to AUD; subtitles are CC. Repaints keep them out.
          const strip = () => { const b = m.querySelector('.pl-m-btns'); if (b) b.remove(); };
          strip();
          new MutationObserver(strip).observe(m, { childList: true });
          pcFloat(m, anchor);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:313', e); }
      return m;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:316', e); }

  // ——— CC dialog: audio tracks live in AUD, background in Subtitle style ———
  try {
    const __subOpenPc = subOpen;
    subOpen = function() {
      const bd = __subOpenPc.apply(this, arguments);
      try {
        const bar = pcBar(activeSlot);
        if (bd && bar) {
          const aud = bd.querySelector('#subAud');
          const hasAud = !!bar.querySelector('.nv-aud') || [...bar.querySelectorAll('button')].some(x => x.textContent === 'AUD');
          if (aud && hasAud) { aud.closest('.sub-sec').hidden = true; const h = bd.querySelector('.sub-head h2'); if (h) h.textContent = 'Subtitles'; }
        }
        const bg = bd && bd.querySelector('#subBg');
        if (bg && bd.querySelector('.px-style')) bg.closest('.sub-ctl').hidden = true;   // Subtitle style ▸ Background
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:332', e); }
      return bd;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:335', e); }

  // ——— menus close on a second click of their icon, or a click on the video ———
  // Runs on window (before the menus' own document listeners) so it still
  // sees which menu was open when the press began.
  const PC_POPS = [
    { get: () => slotPopupEl, close: () => closeSlotPopup() },
    { get: () => (typeof deckSlotMenuEl !== 'undefined' ? deckSlotMenuEl : null), close: () => deckCloseSlotMenu() },
    { get: () => document.querySelector('.pl-menu'), close: (m) => { try { if (typeof m._plCleanup === 'function') m._plCleanup(); } catch (_) {} m.remove(); } }
  ];
  let pcSwallowUntil = 0;
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const t = e.target;
    if (!t || !t.closest) return;
    PC_POPS.forEach((p) => {
      let el = null;
      try { el = p.get(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:352', err); }
      if (!el || !el.isConnected || el.contains(t)) return;
      const a = el._pcAnchor;
      const onAnchor = !!(a && (a === t || a.contains(t)));
      const onVideo = !!(t.closest('.nv-wrap, .screen') && !t.closest('.nv-bar, .slot-controls, button, input, select, a'));
      if (!onAnchor && !onVideo) return;   // other clicks: the menu's own listener closes it and the click goes through
      try { p.close(el); } catch (err) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:358', err); }
      pcSwallowUntil = Date.now() + 700;
    });
  }, true);
  window.addEventListener('click', (e) => {
    if (!pcSwallowUntil) return;
    const hit = Date.now() < pcSwallowUntil;
    pcSwallowUntil = 0;
    if (hit) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  try {
    Object.assign(window.__deck25, {
      pcBarMuted: (i) => { const b = pcBar(i); const m = b && b.querySelector('.nv-mute'); return m ? m.classList.contains('muted') : null; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('111-player-chrome:373', e); }
