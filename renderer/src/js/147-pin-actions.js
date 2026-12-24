  // ═══ Pinnable header actions ═══
  // Any More-menu action can be pinned to the top bar (and unpinned back).
  // Pinned actions render as proxy buttons in #pinnedBar (click = run the
  // menu action, mirrored live); the menu row carries a pin icon showing the
  // state. Pins persist in localStorage. Mixer, Pin-on-top and the bandwidth
  // pill live in the menu by default — pin them to get them back up top.
  const DECK_DEFAULT_PINS = [
    { id: 'layoutToggle', label: '1 stream' },
    { id: 'settingsBtn', label: 'Settings' }
  ];
  let __pinCacheRaw = null, __pinCacheArr = null;
  function deckPinned() {
    try {
      const stored = (typeof deckPrefGet === 'function' ? deckPrefGet('deck_pinned') : localStorage.getItem('deck_pinned'));
      if (stored == null) return DECK_DEFAULT_PINS.slice();
      const raw = stored || '[]';
      if (raw === __pinCacheRaw && __pinCacheArr) return __pinCacheArr.slice();
      const a = JSON.parse(raw);
      __pinCacheRaw = raw;
      __pinCacheArr = Array.isArray(a) ? a.filter(x => x && (x.id || x.label)) : [];
      return __pinCacheArr.slice();
    } catch (e) { return []; }
  }
  // Ctrl+, opens Settings via the rebindable DECK_SC 'settings-open' def (17 dispatch).
  function deckPinnedSave(a) {
    try {
      const raw = JSON.stringify(a || []);
      __pinCacheRaw = raw;
      __pinCacheArr = Array.isArray(a) ? a.filter(x => x && (x.id || x.label)) : [];
      localStorage.setItem('deck_pinned', raw);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:14', e); }
  }
  window.addEventListener('storage', (e) => { if (!e.key || e.key === 'deck_pinned') { __pinCacheRaw = null; __pinCacheArr = null; } });
  function deckPinResolve(p) {
    try {
      if (!p) return null;
      if (p.id && document.getElementById(p.id)) return p.id;
      if ((p.id === 'xFeedBtn' || /^x feed \(accounts you follow\)$/i.test(p.label || '')) && document.getElementById('xFeedToggle')) return 'xFeedToggle';
      if (/^mixer(?:\s*[:\u00b7].*)?$/i.test(p.label || '') && document.getElementById('mixerToggle')) return 'mixerToggle';
      if (/^chat layout:/i.test(p.label || '') && document.getElementById('chatAllToggle')) return 'chatAllToggle';
      const want = String(p.label || '').trim().toLowerCase();
      if (!want) return null;
      const btns = document.querySelectorAll('#moreMenu button[id]');
      for (const b of btns) {
        if (String(b.textContent || '').trim().toLowerCase() === want) return b.id;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:26', e); }
    return null;
  }
  function deckPinSyncClone(id) {
    try {
      const bar = document.getElementById('pinnedBar');
      const src = document.getElementById(id);
      const c = bar && bar.querySelector('[data-pin-for="' + id + '"]');
      if (!bar || !src || !c) return;
      const ic = src.querySelector(':scope > .dk-ic, :scope > .dk-plat, :scope > .dk-action-icon, :scope > img.dk-site-img');
      const pin = src.querySelector(':scope > .menu-pin');
      const nonTextExtra = Array.from(src.childNodes).some(n => n !== pin && n !== ic && n.nodeType !== 3);
      const textParts = Array.from(src.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim());
      const existingIc = c.querySelector(':scope > .dk-ic, :scope > .dk-plat, :scope > .dk-action-icon, :scope > img.dk-site-img');
      const existingTxt = c.querySelector(':scope > .pin-txt');
      const sameIcon = !!ic === !!existingIc && (!ic || (ic.dataset && existingIc.dataset && ic.dataset.actionIcon === existingIc.dataset.actionIcon));
      if (!nonTextExtra && textParts.length === 1 && sameIcon && existingTxt && c.children.length === (ic ? 2 : 1)) {
        if (existingTxt.textContent !== textParts[0]) existingTxt.textContent = textParts[0];
      } else {
        c.innerHTML = '';
        if (ic) c.appendChild(ic.cloneNode(true));
        Array.from(src.childNodes).forEach((n) => {
          if (n === pin) return;
          if (n.nodeType === 3) { if (n.textContent.trim()) { const t = document.createElement('span'); t.className = 'pin-txt'; t.textContent = n.textContent.trim(); c.appendChild(t); } }
          else if (n !== ic) c.appendChild(n.cloneNode(true));
        });
      }
      c.classList.toggle('has-ic', !!ic);
      c.classList.toggle('active', src.classList.contains('active'));
      c.classList.toggle('is-na', src.classList.contains('is-na'));
      if (src.hasAttribute('aria-pressed')) c.setAttribute('aria-pressed', src.getAttribute('aria-pressed'));
      else c.removeAttribute('aria-pressed');
      if (src.hasAttribute('aria-haspopup')) c.setAttribute('aria-haspopup', src.getAttribute('aria-haspopup'));
      c.hidden = !!src.hidden;
      c.disabled = !!src.disabled;
      const t = src.title || '';
      c.title = t && t !== 'Also in the command palette (Ctrl+K)' ? t : (c.textContent.trim() + ' (pinned — toggle the pin in the More menu to unpin)');
      c.setAttribute('aria-label', c.title);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:53', e); }
  }
  function deckPinClone(id) {
    try {
      const bar = document.getElementById('pinnedBar');
      const src = document.getElementById(id);
      if (!bar || !src || bar.querySelector('[data-pin-for="' + id + '"]')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pin-btn';
      b.dataset.pinFor = id;
      b.addEventListener('click', () => deckPinActivate(id, b));
      bar.appendChild(b);
      deckPinSyncClone(id);
      if (!src._pinObs) {
        try {
          src._pinObs = new MutationObserver(() => deckPinSyncClone(id));
          src._pinObs.observe(src, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class', 'title', 'hidden', 'disabled', 'aria-pressed'] });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:71', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:73', e); }
  }
  function deckPinActivate(id, anchor) {
    const src = document.getElementById(id);
    if (!src) return;
    const old = src._deckActionAnchor;
    src._deckActionAnchor = anchor;
    try { src.click(); } finally { if (old) src._deckActionAnchor = old; else delete src._deckActionAnchor; }
  }
  function deckPinUnclone(id) {
    try {
      const bar = document.getElementById('pinnedBar');
      const c = bar && bar.querySelector('[data-pin-for="' + id + '"]');
      if (c) c.remove();
      const src = document.getElementById(id);
      if (src && src._pinObs) { try { src._pinObs.disconnect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:81', e); } try { delete src._pinObs; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:81', e2); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:82', e); }
  }
  function deckPinSet(id, on) {
    try {
      id = deckPinResolve({ id }) || id;
      const src = document.getElementById(id);
      if (!src) return false;
      let pins = deckPinned();
      if (on) {
        pins = pins.map(p => deckPinResolve(p) === id ? { ...p, id } : p);
        if (!pins.some(p => p.id === id)) pins.push({ id, label: String(src.textContent || '').trim().slice(0, 80) });
        deckPinClone(id);
      } else {
        pins = pins.filter(p => p.id !== id && deckPinResolve(p) !== id);
        deckPinUnclone(id);
      }
      deckPinnedSave(pins);
      deckPinPaint();
      deckPinClusterSeparators();
      return true;
    } catch (e) { return false; }
  }
  function deckPinIsPinned(id) {
    try { return deckPinned().some(p => p.id === id || deckPinResolve(p) === id); } catch (e) { return false; }
  }
  // Every menu action gets a pin icon; pinned ones show it lit.
  function deckPinPaint() {
    if(DECK25_SECONDARY||deckPipModePage())return;
    try {
      const menu = document.getElementById('moreMenu');
      if (!menu) return;
      const pinnedIds = new Set();
      deckPinned().forEach((p) => {
        if (p && p.id) pinnedIds.add(p.id);
        const rid = deckPinResolve(p);
        if (rid) pinnedIds.add(rid);
      });
      menu.querySelectorAll('button[id]').forEach((b) => {
        try {
          if (b.id === 'moreBtn') return;
          let s = b.querySelector(':scope > .menu-pin');
          if (!s) {
            s = document.createElement('span');
            s.className = 'menu-pin';
            s.setAttribute('data-no-action-icon', '');
            s.title = 'Pin to top bar';
            s.tabIndex = 0;
            s.setAttribute('role', 'button');
            try { s.innerHTML = (typeof deckIcon === 'function') ? deckIcon('pin') : '⌖'; } catch (e) { s.textContent = '⌖'; }
            const pinToggle = (e) => {
              try { e.stopPropagation(); e.preventDefault(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:121', err); }
              deckPinSet(b.id, !deckPinIsPinned(b.id));
            };
            s.addEventListener('click', pinToggle);
            s.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pinToggle(e); }
            });
            b.appendChild(s);
          }
          const isOn = pinnedIds.has(b.id);
          if (s.classList.contains('on') !== isOn) s.classList.toggle('on', isOn);
          const nextTitle = isOn ? 'Unpin from top bar' : 'Pin to top bar';
          if (s.title !== nextTitle) s.title = nextTitle;
          const nextAria = nextTitle + ': ' + (b.getAttribute('aria-label') || b.childNodes[0]?.textContent || b.id).trim();
          if (s.getAttribute('aria-label') !== nextAria) s.setAttribute('aria-label', nextAria);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:131', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:133', e); }
  }
  const DECK_PIN_CLUSTER = {
    queueToggleBtn: 'panels', playQueueOpenBtn: 'panels', relatedBtn: 'panels', chatToggle: 'panels',
    xFeedToggle: 'panels', redditFeedToggle: 'panels', blueskyFeedToggle: 'panels',
    layoutToggle: 'layout', focusToggle: 'layout', theaterBtn: 'layout', miniToggle: 'layout', pinToggle: 'layout', fullscreenSlotBtn: 'layout', pipBtn: 'layout',
    mixerToggle: 'media', syncToggle: 'media', recordSlotBtn: 'media', screenshotBtn: 'media', vodBrowserBtn: 'media', torrentBrowserBtn: 'media', songIdBtn: 'media',
    historyBtn: 'tools', historySearchBtn: 'tools', settingsBtn: 'tools', updateBtn: 'tools', memoryBtn: 'tools', netHealthBtn: 'tools'
  };
  function deckPinClusterSeparators() {
    try {
      const bar = document.getElementById('pinnedBar');
      if (!bar) return;
      const btns = Array.from(bar.querySelectorAll(':scope > button[data-pin-for]'));
      let prevCluster = '';
      btns.forEach((b) => {
        const hidden = b.hidden || b.classList.contains('pin-ovf') || b.style.display === 'none';
        if (hidden) { b.classList.remove('hdr-group-gap'); return; }
        const cluster = DECK_PIN_CLUSTER[b.dataset.pinFor] || 'other';
        const needGap = !!prevCluster && cluster !== prevCluster;
        b.classList.toggle('hdr-group-gap', needGap);
        prevCluster = cluster;
      });
    } catch (_) {}
  }
  function deckPinApplyAll() {
    try {
      deckPinned().forEach((p) => {
        try {
          const id = deckPinResolve(p);
          if (id) deckPinClone(id);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:141', e); }
      });
      deckPinPaint();
      deckPinClusterSeparators();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:144', e); }
  }
  // ——— Mixer / pin-on-top / bandwidth pill live in the menu by default ———
  function deckMenuSection(name) {
    try {
      const want = String(name || '').trim().toLowerCase();
      const secs = document.querySelectorAll('#moreMenu .menu-section');
      for (const s of secs) {
        const g = s.querySelector('.menu-group-label');
        if (g && g.textContent.trim().toLowerCase() === want) return s;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:155', e); }
    return document.getElementById('moreMenu');
  }
  function deckShyMove() {
    try {
      const menu = document.getElementById('moreMenu');
      if (!menu) return;
      const put = (id, sec) => {
        try {
          const el = document.getElementById(id);
          if (!el || el.dataset.shyMoved) return;
          if (el.closest('#moreMenu')) { el.dataset.shyMoved = '1'; return; }
          const s = deckMenuSection(sec);
          (s || menu).appendChild(el);
          el.dataset.shyMoved = '1';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:170', e); }
      };
      put('mixerToggle', 'Playback');
      put('pinToggle', 'View & slots');
      // Bandwidth pill beside Network health (same feature family). 66 makes
      // a span, 74 a button: standardize on a wired button so the probe is
      // always one click away, wherever it lives.
      const pill = document.getElementById('netPill');
      if (pill && !pill.closest('#moreMenu') && !pill.dataset.shyMoved) {
        let btn = pill;
        if (btn.tagName !== 'BUTTON') {
          const nb = document.createElement('button');
          nb.type = 'button';
          nb.id = 'netPill';
          nb.className = 'pin-btn';
          nb.textContent = btn.textContent;
          nb.title = btn.title;
          nb.hidden = btn.hidden;
          btn.replaceWith(nb);
          btn = nb;
        }
        if (!btn.classList.contains('net-pill')) {
          btn.classList.add('net-pill');
          btn._probeWired = true;
          btn.addEventListener('click', () => {
            try {
              if (typeof p4ProbeRefresh === 'function') {
                p4ProbeRefresh(true).then((r) => {
                  if (typeof deckNetOpen === 'function') { try { deckNetOpen(); return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:198', e); } }
                  try { errorLine.textContent = r ? ('Measured ~' + pfNetFmt(r.bps) + ' down.') : 'Measurement failed — playing video is the fallback signal.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:199', e); }
                }).catch(() => {});
              } else if (typeof deckNetOpen === 'function') { try { deckNetOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:201', e); } }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:202', e); }
          });
        }
        const ref = document.getElementById('netHealthBtn');
        if (ref && ref.parentElement) ref.insertAdjacentElement('afterend', btn);
        else { const s = deckMenuSection('App & help'); (s || menu).appendChild(btn); }
        btn.dataset.shyMoved = '1';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:210', e); }
  }
  try {
    document.addEventListener('click', (e) => {
      try { if (e.target && e.target.closest && e.target.closest('#moreBtn')) setTimeout(() => { try { deckPinPaint(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:214', err); } }, 80); } catch (err) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:214', err); }
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:216', e); }
  try {
    let pinObsT = 0;
    const pinHasBtn = (nodes) => {
      for (const n of nodes) {
        if (n.nodeType !== 1 || n.classList?.contains('menu-pin')) continue;
        if (n.tagName === 'BUTTON' || n.querySelector?.('button[id]')) return true;
      }
      return false;
    };
    new MutationObserver((muts) => {
      if (!muts.some(m => pinHasBtn(m.addedNodes) || pinHasBtn(m.removedNodes))) return;
      clearTimeout(pinObsT);
      pinObsT = setTimeout(() => { try { deckPinPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:219', e); } }, 400);
    }).observe(document.getElementById('moreMenu') || document.body, { childList: true, subtree: true });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:221', e); }
  try { setTimeout(() => { try { deckShyMove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:222', e); } }, 4000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:222', e); }
  try { setTimeout(() => { try { deckShyMove(); deckPinApplyAll(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:223', e); } }, 5000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:223', e); }
  try {
    Object.assign(window.__deck25, {
      pinAction: (id, on) => deckPinSet(id, on !== false),
      pinnedActions: () => deckPinned()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('147-pin-actions:229', e); }
