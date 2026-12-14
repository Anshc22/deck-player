  // ——— Automation rules: channel live (+game) → slot + toast ———
  const RULES_KEY = 'deck_rules_v1';
  let deckRules = [];
  try { deckRules = JSON.parse(localStorage.getItem(RULES_KEY) || '[]') || []; } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:4', e); }
  function deckSaveRules() { try { localStorage.setItem(RULES_KEY, JSON.stringify(deckRules)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:5', e); } }
  function deckRuleUrl(r) {
    try {
      const ch = String((r && r.channel) || '').trim();
      if (!ch) return null;
      if (/^https?:\/\//i.test(ch)) return ch;
      if (r.platform === 'twitch') return 'https://www.twitch.tv/' + ch.replace(/^@/, '');
      if (r.platform === 'kick') return 'https://kick.com/' + ch.replace(/^@/, '');
      return ch;
    } catch (e) { return null; }
  }
  function deckRenderRules() {
    try {
      const host = document.getElementById('rulesList');
      if (!host) return;
      host.innerHTML = '';
      if (!deckRules.length) { host.innerHTML = '<p class="hint">No rules yet.</p>'; return; }
      deckRules.forEach((r, idx) => {
        const row = document.createElement('div');
        row.className = 'shortcut-row';
        const lab = document.createElement('span');
        lab.className = 'sc-label';
        lab.textContent = (r.platform || '?') + ' · ' + (r.channel || '?') + (r.game ? ' · game:' + r.game : '') + ' → slot ' + (r.slot || 1) + (r.overwrite ? ' (overwrite)' : '');
        const en = document.createElement('input');
        en.type = 'checkbox'; en.checked = r.enabled !== false; en.title = 'Enabled';
        en.addEventListener('change', () => { r.enabled = en.checked; deckSaveRules(); });
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'sc-clear'; del.textContent = '×'; del.title = 'Delete rule';
        del.addEventListener('click', () => { deckRules.splice(idx, 1); deckSaveRules(); deckRenderRules(); });
        row.appendChild(lab); row.appendChild(en); row.appendChild(del);
        host.appendChild(row);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:37', e); }
  }
  async function deckEvalRules(manual) {
    const st = document.getElementById('rulesStatus');
    try {
      const act = deckRules.filter(r => r && r.enabled !== false && deckRuleUrl(r));
      // Session floor (mirrors automation v2): the first automatic pass only
      // baselines already-live channels so prior lives never fire + toast.
      let baselining = false;
      try { if (!manual && !window.__deckRulesBased) baselining = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:46', e); }
      if (!act.length) { if (st) st.textContent = manual ? 'No enabled rules.' : ''; return; }
      if (st) st.textContent = 'Checking ' + act.length + ' rule(s)…';
      let fired = 0;
      for (const r of act) {
        try {
          const url = deckRuleUrl(r);
          await checkLive({ url });
          if (liveStatus[url] !== 'on') { if (liveStatus[url] === 'off' && r.lastUrl) { r.lastUrl = null; deckSaveRules(); } continue; }
          if (r.lastUrl === url) continue;
          if (baselining) { r.lastUrl = url; try { deckSaveRules(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:56', e2); } continue; }
          if (r.game && r.platform === 'kick') {
            let ok = true;
            try {
              if (window.deck && window.deck.fetchJson) {
                const ch = String(r.channel).replace(/^@/, '');
                const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(ch));
                const d = res && res.data;
                const cats = (d && (d.categories || (d.livestream && d.livestream.categories))) || [];
                ok = cats.map(c => String((c && c.name) || '').toLowerCase()).join(' ').indexOf(String(r.game).toLowerCase()) >= 0;
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:67', e); }
            if (!ok) continue;
          }
          const si = Math.max(0, Math.min(MAX_SLOTS - 1, (parseInt(r.slot, 10) || 1) - 1));
          if (slots[si] && !r.overwrite) continue;
          loadUrl(url, si);
          r.lastUrl = url; deckSaveRules(); fired++;
          try { if (typeof deckNotify === 'function') deckNotify({ title: 'Rule fired: ' + (r.channel || url), body: 'Opened in slot ' + (si + 1) + '.', url, liveKey: url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:74', e); }
          // deckNotify is the toast: the status line stays silent.
          const ruleMsg = 'Rule fired: ' + (r.channel || url) + ' → slot ' + (si + 1) + '.';
          errorLine._deckToastShown = ruleMsg;
          errorLine.textContent = ruleMsg;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:79', e); }
      }
      deckRenderRules();
      try { if (baselining) window.__deckRulesBased = true; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:82', e2); }
      if (st) st.textContent = fired ? ('Fired ' + fired + ' rule(s).') : (manual ? 'No rules matched.' : '');
    } catch (e) { if (st) st.textContent = ''; }
  }
  try {
    const ruleAddBtn = document.getElementById('ruleAddBtn');
    if (ruleAddBtn && !ruleAddBtn.dataset.wired) {
      ruleAddBtn.dataset.wired = '1';
      ruleAddBtn.addEventListener('click', () => {
        const ch = (document.getElementById('ruleChannel') || {}).value || '';
        if (!String(ch).trim()) { errorLine.textContent = 'Rule needs a channel.'; return; }
        deckRules.push({
          platform: (document.getElementById('rulePlatform') || {}).value || 'twitch',
          channel: String(ch).trim(),
          game: ((document.getElementById('ruleGame') || {}).value || '').trim(),
          slot: parseInt(((document.getElementById('ruleSlot') || {}).value || '1'), 10) || 1,
          overwrite: !!(document.getElementById('ruleOverwrite') || {}).checked,
          enabled: true, lastUrl: null
        });
        deckSaveRules(); deckRenderRules();
        try { document.getElementById('ruleChannel').value = ''; document.getElementById('ruleGame').value = ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:102', e); }
      });
    }
    const rulesRunBtn = document.getElementById('rulesRunBtn');
    if (rulesRunBtn && !rulesRunBtn.dataset.wired) {
      rulesRunBtn.dataset.wired = '1';
      rulesRunBtn.addEventListener('click', () => deckEvalRules(true));
    }
    deckRenderRules();
    setInterval(() => { try { deckEvalRules(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:111', e); } }, 60000);
    setTimeout(() => { try { deckEvalRules(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:112', e); } }, 45000);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:113', e); }

  // Sync play/pause
  syncToggle.addEventListener('click', () => {
    syncPlay = !syncPlay;
    syncToggle.classList.toggle('active', syncPlay);
  });
  syncToggle.classList.add('active');

  function postToAll(func) {
    document.querySelectorAll('.screen iframe').forEach(f => {
      try {
        f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
        // Twitch-style attempts
        f.contentWindow.postMessage({ event: func }, '*');
      } catch(e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:128', e); }
    });
  }

  // Escape is layered: it first dismisses whatever is open (menus, popups,
  // dialogs, theater, fullscreen, a focused text field) and only stops every
  // stream when nothing else was open. The snapshot is taken in the capture
  // phase because popup handlers close themselves before this listener runs.
  let deckEscHadLayer = false;
  function deckEscLayerOpen(target) {
    try {
      const tag = (target && target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return true;
      if (document.fullscreenElement) return true;
      const b = document.body.classList;
      if (b.contains('theater') || b.contains('slot-theater')) return true;
      if (document.querySelector('.modal-backdrop.open, .palette-backdrop.open, #moreMenu.open, .slot-popup, .deck-copy-menu, .deck-ctx-menu, #vodBrowser.open')) return true;
      const vis = (el) => !!el && el.style.display !== 'none' && getComputedStyle(el).display !== 'none';
      if (vis(document.getElementById('mixerPanel'))) return true;
      if (vis(document.getElementById('spDevicesMenu'))) return true;
      if ([...document.querySelectorAll('.queue-tools-pop')].some(vis)) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:149', e); }
    return false;
  }
  // How many dismissable layers are open — lets one Escape close exactly one
  // (a dialog that already closed itself on this key press counts as done).
  function deckEscLayerCount() {
    let n = 0;
    try {
      n += document.querySelectorAll('.modal-backdrop.open, .palette-backdrop.open, #moreMenu.open, .slot-popup, .deck-copy-menu, .deck-ctx-menu, #vodBrowser.open').length;
      const vis = (el) => !!el && el.style.display !== 'none' && getComputedStyle(el).display !== 'none';
      if (vis(document.getElementById('mixerPanel'))) n++;
      if (vis(document.getElementById('spDevicesMenu'))) n++;
      n += [...document.querySelectorAll('.queue-tools-pop')].filter(vis).length;
      if (document.fullscreenElement) n++;
      if (document.body.classList.contains('theater')) n++;
      if (document.body.classList.contains('slot-theater')) n++;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:165', e); }
    return n;
  }
  let deckEscCountBefore = 0;
  window.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const tEl = typeof e.target?.closest === 'function' ? e.target : null;
    // Reading a description uses native scroll keys, without seeking/pausing video.
    if (tEl?.closest('.ytd-scroll') && !e.ctrlKey && !e.metaKey && !e.altKey &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) {
      e.stopImmediatePropagation(); return;
    }
    // Track when a native <select> popup is actually opened by user input.
    if (e.target?.tagName === 'SELECT' && (e.key === ' ' || e.key === 'Enter' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))) {
      e.target._deckPopupOpen = true;
    }
    // The first Escape cancels an open native dropdown. Only intercept when
    // the select's popup was actually opened; autofocused closed selects in
    // modals (e.g. History & stats) let Escape close the dialog immediately.
    if (e.key === 'Escape' && e.target?.tagName === 'SELECT') {
      const select = e.target;
      if (select._deckPopupOpen) {
        select._deckPopupOpen = false;
        e.stopImmediatePropagation();
        setTimeout(() => { if (document.activeElement === select) {const group=select.closest('.deck-controls-details[open]');if(group)group.querySelector('summary')?.focus();else select.blur();} }, 0);
        return;
      }
    }
    if(e.key==='Escape'){
      const group=tEl?.closest('.deck-controls-details[open]');
      if(group){e.preventDefault();e.stopImmediatePropagation();group.open=false;group.querySelector('summary')?.focus();return;}
    }
    if (e.key === 'Escape') { deckEscHadLayer = deckEscLayerOpen(e.target); deckEscCountBefore = deckEscLayerCount(); }
  }, true);
  document.addEventListener('pointerdown', (e) => { if (e.target?.tagName === 'SELECT') e.target._deckPopupOpen = true; }, true);
  document.addEventListener('change', (e) => { if (e.target?.tagName === 'SELECT') e.target._deckPopupOpen = false; }, true);
  document.addEventListener('blur', (e) => { if (e.target?.tagName === 'SELECT') e.target._deckPopupOpen = false; }, true);
  function deckEscCloseTopLayer(target) {
    try {
      const tag = (target && target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') { try { target.blur(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:188', e); } }
      if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:189', e); } return; }
      try { if (typeof deckWinFsOn === 'function' && deckWinFsOn()) { deckWinFsExit(); return; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:190', e); }
      const pal = document.querySelector('.palette-backdrop.open');
      if (pal) { try { closePalette(); } catch (e) { pal.classList.remove('open'); } return; }
      const mm = document.getElementById('moreMenu');
      if (mm && mm.classList.contains('open')) { mm.classList.remove('open'); return; }
      document.querySelectorAll('.slot-popup, .deck-copy-menu').forEach(p => p.remove());
      // Topmost = highest z-index, then latest in the document (paint order).
      const open = [...document.querySelectorAll('.modal-backdrop.open')]
        .map((el, i) => ({ el, i, z: parseInt(getComputedStyle(el).zIndex, 10) || 0 }))
        .sort((a, b) => (a.z - b.z) || (a.i - b.i));
      const top = open.length ? open[open.length - 1].el : null;
      if (top) {
        if(top.dataset.groupBusy==='true')return;
        if (top.id === 'askModal') { try { __askClose(null); } catch (e) { top.classList.remove('open'); } return; }
        if (top.id === 'settingsModal') { document.getElementById('settingsCancel').click(); return; }
        if (top.id) top.classList.remove('open'); else top.remove();
        return;
      }
      // Right-click menu, then the floating VOD browser (Escape never stops
      // the streams while either is open).
      if (document.querySelector('.deck-ctx-menu')) { try { deckCtxClose(); } catch (e) { document.querySelectorAll('.deck-ctx-menu').forEach(p => p.remove()); } return; }
      const vb = document.getElementById('vodBrowser');
      if (vb && vb.classList.contains('open')) { try { vbClose(); } catch (e) { vb.classList.remove('open'); } return; }
      const dm = document.getElementById('spDevicesMenu');
      if (dm && dm.style.display !== 'none') dm.style.display = 'none';
      document.querySelectorAll('.queue-tools-pop').forEach(p => { p.style.display = 'none'; });
      if (document.body.classList.contains('slot-theater')) { try { deckSetSlotTheater(-1, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:213', e); } return; }
      if (document.body.classList.contains('theater')) { try { toggleTheater(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:214', e); } return; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:215', e); }
  }

  // The status line carries confirmations as well as errors; colour it by
  // what the message says instead of painting everything red.
  (function deckStatusTone() {
    const ERR = /\b(fail(ed|s)?|error|couldn'?t|could not|unsupported|invalid|blocked|denied|not found|unknown command)\b/i;
    const WARN = /(\bneeds?\b|\bfirst\b|\bempty\b|\bnothing\b|\bmust\b|\brequired\b|^usage|\bno\b|\bnot\b|\balready\b|\bpick\b|\bselect\b|too short|can'?t|cannot|unavailable)/i;
    const tone = () => {
      const t = errorLine.textContent || '';
      const k = !t ? '' : ERR.test(t) ? 'msg-error' : WARN.test(t) ? 'msg-warn' : 'msg-info';
      errorLine.classList.remove('msg-error', 'msg-warn', 'msg-info');
      if (k) errorLine.classList.add(k);
    };
    try {
      new MutationObserver(tone).observe(errorLine, { childList: true, characterData: true, subtree: true });
      errorLine.setAttribute('role', 'status');
      errorLine.setAttribute('aria-live', 'polite');
      tone();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:234', e); }
  })();

  // Focus inside a video/chat embed swallows keys. Tell main so Ctrl+K and
  // Alt+1–9 are forwarded, and explain once how to get the rest back.
  let deckEmbedHintShown = false;
  function deckEmbedFocused() {
    const a = document.activeElement;
    return !!a && (a.tagName === 'IFRAME' || a.tagName === 'WEBVIEW');
  }
  function deckPlayerIframeFocused() {
    const a = document.activeElement;
    return !!a && a.tagName === 'IFRAME' && !!(a.closest && a.closest('#players .screen-frame'));
  }
  function deckPlayerIframeSlot() {
    const a = document.activeElement;
    const fr = a && a.tagName === 'IFRAME' && a.closest ? a.closest('#players .screen-frame[data-slot]') : null;
    const si = fr ? parseInt(fr.getAttribute('data-slot'), 10) : -1;
    return Number.isInteger(si) && si >= 0 ? si : -1;
  }
  window.addEventListener('blur', () => {
    setTimeout(() => {
      const inEmbed = deckEmbedFocused();
      const inPlayerIframe = inEmbed && deckPlayerIframeFocused();
      const slotIdx = inPlayerIframe ? deckPlayerIframeSlot() : -1;
      try { if (window.deck && window.deck.setEmbedFocus) window.deck.setEmbedFocus(inEmbed, inPlayerIframe, slotIdx); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:247', e); }
      if (inEmbed && !deckEmbedHintShown) {
        deckEmbedHintShown = true;
        errorLine.textContent = 'The player has keyboard focus — click outside it for Deck shortcuts (Ctrl+K and Alt+1–9 still work).';
      }
    }, 0);
  });
  window.addEventListener('focus', () => {
    try { if (window.deck && window.deck.setEmbedFocus) window.deck.setEmbedFocus(false, false, -1); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:255', e); }
  });
  try {
    if (window.deck && window.deck.onEmbedKey) {
      window.deck.onEmbedKey((k) => {
        try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:260', e); }
        try { window.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:261', e); }
        try { window.deck.setEmbedFocus(false, false, -1); } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:262', e); }
        if (k && !k.ctrl && !k.meta && !k.alt && String(k.key || '').toLowerCase() === 'f' && typeof window.deckToggleSlotFullscreen === 'function') {
          const targetSlot = (Number.isInteger(k.slot) && k.slot >= 0) ? k.slot : activeSlot;
          window.deckToggleSlotFullscreen(targetSlot);
          return;
        }
        const ev = new KeyboardEvent('keydown', { key: k.key, code: k.code || '', ctrlKey: !!k.ctrl, metaKey: !!k.meta, altKey: !!k.alt, shiftKey: !!k.shift, bubbles: true, cancelable: true });
        document.body.dispatchEvent(ev);
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:267', e); }

  // Keyboard
  window.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const tag = (e.target && e.target.tagName) || '';
    const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === 'Escape') {
      e.preventDefault();
      // Fullscreen always yields to Esc, layers or not (element first: it is
      // topmost; a modal underneath stays open for the next press). The
      // explicit call is required because preventDefault above cancels the
      // browser's native Esc-exit; iframe-swallowed keys are caught by main's
      // before-input-event backstop.
      try { if (document.fullscreenElement) { window.__deckFsExitedAt = Date.now(); if (typeof deckExitFullscreen === 'function') deckExitFullscreen(); else document.exitFullscreen(); return; } } catch (err2) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:280', err2); }
      // Window-chrome fullscreen always yields to Esc, layers or not.
      try { if (typeof deckWinFsOn === 'function' && deckWinFsOn()) { deckWinFsExit(); return; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:282', err); }
      // Settings is just one layer: a dialog opened from it closes first.
      if (deckEscHadLayer || deckEscLayerOpen(e.target)) {
        deckEscHadLayer = false;
        if (deckEscLayerCount() < deckEscCountBefore) {
          // Something already closed itself for this key press — just drop text focus.
          try { if (inInput && e.target.blur) e.target.blur(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:288', err); }
          return;
        }
        deckEscCloseTopLayer(e.target);
        return;
      }
      // Nothing open: collapse expanded slot bars. Stopping every stream on a
      // stray Escape was too easy to hit — it is opt-in (Settings ▸ General).
      let collapsed = false;
      document.querySelectorAll('.slot-controls.expanded').forEach((bar) => { bar.classList.remove('expanded'); const m = bar.querySelector('.slot-more-btn'); if (m) m.classList.remove('active'); collapsed = true; });
      if (collapsed) return;
      if (localStorage.getItem('deck_esc_stops') === '1') { stopBtn.click(); return; }
      return;
    }
    if (document.querySelector('.modal-backdrop.open, .palette-backdrop.open')) return;
    if (typeof e.target?.closest === 'function' && e.target.closest('button, summary, [role=button]') && (e.key === ' ' || e.key === 'Enter')) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'w' || e.key === 'W') && !inInput) {
      e.preventDefault();
      closeSlot(activeSlot);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V') && !inInput) {
      e.preventDefault();
      (async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text && text.trim()) { input.value = text.trim(); loadUrl(text.trim()); }
        } catch(err) { errorLine.textContent = 'Clipboard paste failed.'; }
      })();
      return;
    }
    if (e.key === ' ' && !inInput) {
      e.preventDefault();
      pausedGlobal = !pausedGlobal;
      try { deckMarkUserPaused(pausedGlobal); } catch (err) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:339', err); }
      if (syncPlay) {
        postToAll(pausedGlobal ? 'pauseVideo' : 'playVideo');
      } else {
        const iframe = screens[activeSlot] && screens[activeSlot].querySelector('iframe');
        if (iframe) {
          try {
            iframe.contentWindow.postMessage(JSON.stringify({
              event: 'command', func: pausedGlobal ? 'pauseVideo' : 'playVideo', args: []
            }), '*');
          } catch(err) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:349', err); }
        }
      }
      return;
    }
    // Mixer + view shortcuts (never inside inputs)
    if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'F11') { e.preventDefault(); try { deckWinFsToggle(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:356', err); } return; }
      if (e.key === 'M') { e.preventDefault(); toggleMuteAll(); return; }
      const k = e.key.toLowerCase();
      if (k === 'm') { e.preventDefault(); toggleMute(activeSlot); return; }
      if (k === 's') { e.preventDefault(); toggleSolo(activeSlot); return; }
      if (k === 'f') {
        e.preventDefault();
        if (e.repeat) return;
        const nowFs = Date.now();
        if (nowFs - (window.__deckFsAt || 0) < 250) return;
        window.__deckFsAt = nowFs;
        // Fullscreen (YouTube convention): F toggles fullscreen on active slot.
        try {
          if (document.fullscreenElement && typeof deckExitFullscreen === 'function') { window.__deckFsExitedAt = nowFs; deckExitFullscreen(); return; }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('08-automation-rules:367', err); }
        const fsBtn = document.getElementById('fullscreenSlotBtn');
        if (fsBtn) fsBtn.click();
        return;
      }
      if (k === 't') { e.preventDefault(); toggleTheater(); return; }
      if (e.key === '[') { e.preventDefault(); bumpVolume(activeSlot, -10); return; }
      if (e.key === ']') { e.preventDefault(); bumpVolume(activeSlot, 10); return; }
    }
  });

