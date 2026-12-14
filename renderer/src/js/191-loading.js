  // ═══ Unified loading states: slot overlay, skeletons, spinner sweep ═══
  // Pattern everywhere: paint placeholder skeletons where code today leaves a
  // blank gap or static "Loading…" text; the real render wipes them with its
  // own innerHTML paint, so no removal bookkeeping is needed. A 60s sweeper
  // drops any orphaned placeholders. Pure cores on window.__deck191 for QA.
  function deck191Say(m) { try { errorLine.textContent = String(m); } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:6', e); } }

  // ——— Skeleton builders (pure DOM, no app state) ———
  function deck191SkelRows(host, n) {
    try {
      if (!host) return false;
      host.innerHTML = '';
      const frag = document.createDocumentFragment();
      for (let k = 0; k < (n || 4); k++) {
        const r = document.createElement('div');
        r.className = 'deck-skel-row'; r.setAttribute('data-decksk', '1');
        r.innerHTML = '<span class="deck-skel deck-skel-thumb"></span><span class="deck-skel deck-skel-line"></span><span class="deck-skel deck-skel-line short"></span>';
        frag.appendChild(r);
      }
      host.appendChild(frag);
      return true;
    } catch (e) { return false; }
  }
  function deck191SkelCards(host, n) {
    try {
      if (!host) return false;
      host.innerHTML = '';
      const grid = document.createElement('div');
      grid.className = 'deck-skel-grid'; grid.setAttribute('data-decksk', '1');
      for (let k = 0; k < (n || 6); k++) {
        const t = document.createElement('div');
        t.className = 'deck-skel deck-skel-tile';
        grid.appendChild(t);
      }
      host.appendChild(grid);
      return true;
    } catch (e) { return false; }
  }
  function deck191SkelChat(host, n) {
    try {
      if (!host) return false;
      host.innerHTML = '';
      const frag = document.createDocumentFragment();
      for (let k = 0; k < (n || 5); k++) {
        const l = document.createElement('div');
        l.className = 'deck-skel deck-skel-chat'; l.setAttribute('data-decksk', '1');
        l.style.marginRight = (18 + ((k * 37) % 40)) + '%';
        frag.appendChild(l);
      }
      host.appendChild(frag);
      return true;
    } catch (e) { return false; }
  }

  // ——— Slot loading overlay ———
  function deck191Frame(i) {
    // The FRAME (not #screenN: media rebuilds wipe the screen's innerHTML).
    try {
      if (typeof frames !== 'undefined' && frames[i]) return frames[i];
      const sc = (typeof screens !== 'undefined' && screens[i]) || null;
      if (sc && sc.closest) { const fr = sc.closest('.screen-frame[data-slot]'); if (fr) return fr; }
      return document.querySelector('.screen-frame[data-slot="' + i + '"]');
    } catch (e) { return null; }
  }
  function deck191OverlayHide(i) {
    try {
      const fr = deck191Frame(i);
      if (!fr) return false;
      const el = fr.querySelector(':scope > .deck-slot-loading');
      if (el) {
        try { clearTimeout(el._deckT); clearTimeout(el._deckSlowT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:71', e); }
        el.remove();
        return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:75', e); }
    return false;
  }
  function deck191OverlayShow(i) {
    try {
      const fr = deck191Frame(i);
      if (!fr) return false;
      deck191OverlayHide(i);
      const el = document.createElement('div');
      el.className = 'deck-slot-loading';
      el.innerHTML = '<span class="deck-spin" aria-hidden="true"></span>' +
        '<span class="dsl-tx" role="status" aria-live="polite">Loading…</span>' +
        '<button type="button" class="dsl-retry" hidden>Retry</button>';
      fr.appendChild(el);
      // A dead embed used to be a black rectangle until the watchdog fired.
      // At 8s the spinner says so and offers the same retry the card will.
      el._deckSlowT = setTimeout(() => {
        try {
          if (!el.isConnected) return;
          el.classList.add('slow');
          const tx = el.querySelector('.dsl-tx'), btn = el.querySelector('.dsl-retry');
          if (tx) tx.textContent = 'Still loading…';
          if (btn) {
            btn.hidden = false;
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              try { if (typeof slotRetry === 'function') slotRetry(i); } catch (err) { if (typeof deckWarn === 'function') deckWarn('191-loading:slow-retry', err); }
            }, { once: true });
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:slow', e); }
      }, 8000);
      // Never strand the overlay: embeds that never fire load settle here;
      // the watchdog error card paints above it when a slot truly dies.
      el._deckT = setTimeout(() => { try { el.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:90', e); } }, 25000);
      return true;
    } catch (e) { return false; }
  }
  function deck191SlotOfMedia(el) {
    try {
      const fr = el && el.closest ? el.closest('.screen-frame[data-slot]') : null;
      return fr ? parseInt(fr.getAttribute('data-slot'), 10) : -1;
    } catch (e) { return -1; }
  }
  // The slot overlay covers URL resolution and waits for an embed's first
  // load. A mounted iframe is not "ready": its shell can sit black for the
  // whole watchdog window. Native players keep their own buffering chrome, so
  // mounting one is enough to hand feedback over.
  function deck191PlayerReady(el) {
    if (!el || !el.matches) return;
    const si = deck191SlotOfMedia(el);
    if (si < 0) return;
    if (el.matches('video.nv-main,audio.nv-main')) { deck191OverlayHide(si); return; }
    if (el.tagName === 'WEBVIEW') el.addEventListener('dom-ready', () => deck191OverlayHide(si), { once: true });
  }
  try {
    const playerObserver = new MutationObserver((records) => {
      records.forEach((record) => record.addedNodes.forEach((node) => {
        if (node.nodeType !== 1 || !node.isConnected) return;
        deck191PlayerReady(node);
        node.querySelectorAll('iframe,webview,video.nv-main,audio.nv-main').forEach(deck191PlayerReady);
      }));
    });
    screens.forEach((screen) => playerObserver.observe(screen, { childList: true, subtree: true }));
    document.addEventListener('loadstart', (e) => deck191PlayerReady(e.target), true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:player-handoff', e); }
  // Early hide signals: first paint of whatever player just loaded.
  try {
    document.addEventListener('load', (e) => {
      try {
        const t = e.target;
        if (!t || !t.tagName) return;
        if (t.tagName === 'IFRAME' || t.tagName === 'WEBVIEW') {
          const si = deck191SlotOfMedia(t);
          if (si >= 0) deck191OverlayHide(si);
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('191-loading:110', err); }
    }, true);
    ['playing', 'canplay'].forEach((ev) => {
      document.addEventListener(ev, (e) => {
        try {
          const t = e.target;
          if (t && t.matches && t.matches('video.nv-main,audio.nv-main')) {
            const si = deck191SlotOfMedia(t);
            if (si >= 0) deck191OverlayHide(si);
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('191-loading:120', err); }
      }, true);
    });
    document.addEventListener('error', (e) => {
      try {
        const t = e.target;
        if (t && t.tagName === 'IMG') return; // tooltip thumbs retry on their own
        const si = deck191SlotOfMedia(t);
        if (si >= 0) deck191OverlayHide(si);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('191-loading:129', err); }
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:131', e); }
  // Show on every navigation into a slot; hide when the slot empties.
  try {

    deckHook('loadUrl', '191-loading-__load191', function(next, args) { const __load191 = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot, options) {
      try {
        const slot = (typeof targetSlot === 'number' && isFinite(targetSlot))
          ? Math.max(0, Math.min((typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16) - 1, targetSlot | 0))
          : (typeof activeSlot === 'number' ? activeSlot : 0);
        if (raw != null && String(raw).trim() !== '') deck191OverlayShow(slot);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:141', e); }
      return __load191.apply(this, arguments);
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:144', e); }
  try {
    if (typeof closeSlot === 'function') {
      const __close191 = closeSlot;
      closeSlot = function(i) {
        try { deck191OverlayHide(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:149', e); }
        return __close191.apply(this, arguments);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:153', e); }

  // ——— Related / Up Next: skeletons instead of bare text ———
  function deck191RelLoading() {
    try {
      const list = document.getElementById('relatedList');
      if (!list) return false;
      list.innerHTML = '<div class="rel-empty" role="status"><span class="deck-spin sm deck-spin-btn" aria-hidden="true"></span>Loading suggestions…</div>';
      const sk = document.createElement('div');
      for (let k = 0; k < 4; k++) {
        const row = document.createElement('div');
        row.className = 'deck-skel-row'; row.setAttribute('data-decksk', '1');
        row.innerHTML = '<span class="deck-skel deck-skel-thumb"></span><span class="deck-skel deck-skel-line"></span>';
        sk.appendChild(row);
      }
      list.appendChild(sk);
      return true;
    } catch (e) { return false; }
  }
  try {
    if (typeof renderRelated === 'function') {
      const __rr191 = renderRelated;
      renderRelated = function() { if(!DeckPanelRuntime.owns('upnext'))return;
        const r = __rr191.apply(this, arguments);
        try {
          if ((typeof deckRelItems !== 'undefined' && deckRelItems === null)) deck191RelLoading();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:179', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:183', e); }

  // ——— VOD browser: skeleton tiles while the fetch runs ———
  function deck191VodLoading() {
    try {
      const grid = (typeof deckVB !== 'undefined' && deckVB && deckVB.el) ? deckVB.el.querySelector('.vb-grid') : document.querySelector('.vb-grid');
      if (!grid || grid.querySelector('.vb-card') || grid.querySelector('[data-decksk]')) return false;
      const sk = document.createElement('div');
      sk.className = 'deck-skel-grid'; sk.setAttribute('data-decksk', '1');
      for (let k = 0; k < 6; k++) {
        const t = document.createElement('div');
        t.className = 'deck-skel deck-skel-tile';
        sk.appendChild(t);
      }
      grid.appendChild(sk);
      return true;
    } catch (e) { return false; }
  }
  try {
    if (typeof vbRender === 'function') {
      const __vb191 = vbRender;
      vbRender = function() {
        const r = __vb191.apply(this, arguments);
        try {
          if ((typeof deckVB !== 'undefined' && deckVB && deckVB.loading)) deck191VodLoading();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:208', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:212', e); }

  // ——— Spinner sweep: every static "Loading…/Searching…/…" status gains a
  // ——— ring. Covers podcasts, DLNA, storage measuring, clips, esports,
  // ——— shelves, discovery, comments, transcripts, memory, logs, chat states.
  const DECK191_BUSY_RE = /loading|searching|measuring|reading|thinking|connecting|reconnecting|fetching|resolving|detecting|waiting|refreshing|pruning/i;
  const DECK191_SWEEP_SEL = '.ms-empty:not([data-deckspin="1"]),.rel-empty:not([data-deckspin="1"]),.vb-hint:not([data-deckspin="1"]),.vod-chat-status:not([data-deckspin="1"]),.vod-chat-empty:not([data-deckspin="1"]),.lg-empty:not([data-deckspin="1"]),.pl-empty:not([data-deckspin="1"]),.website-notice span:not([data-deckspin="1"]),.pod-main .ms-empty:not([data-deckspin="1"])';
  function deck191Sweep(root) {
    let n = 0;
    try {
      const host = root || document;
      let els = null;
      try { els = host.querySelectorAll(DECK191_SWEEP_SEL); } catch (e) { return 0; }
      els.forEach((el) => {
        try {
          if (!el || el.dataset.deckspin === '1') return;
          if (el.closest && el.closest('.slot-popup,.slot-menu,#moreMenu,.modal-no-spin')) return;
          const txt = (el.textContent || '').slice(0, 120);
          if (!DECK191_BUSY_RE.test(txt)) return;
          if (el.querySelector('button,input,select,textarea')) return; // live controls stay untouched
          const sp = document.createElement('span');
          sp.className = 'deck-spin sm deck-spin-btn';
          sp.setAttribute('aria-hidden', 'true');
          el.insertBefore(sp, el.firstChild);
          el.dataset.deckspin = '1';
          n++;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:238', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:240', e); }
    return n;
  }
  deckEvery(2500, () => { try { deck191Sweep(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:243', e); } }, { when: () => !document.hidden });
  setTimeout(() => { try { deck191Sweep(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:244', e); } }, 1200);
  // Orphaned placeholders (a paint path that appends instead of replacing)
  // are dropped after a minute so skeletons can never stick around.
  setInterval(() => {
    try {
      const now = Date.now();
      document.querySelectorAll('[data-decksk]').forEach((el) => {
        try {
          if (!el._deckskAt) { el._deckskAt = now; return; }
          if (now - el._deckskAt > 60000) el.remove();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:254', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:256', e); }
  }, 30000);

  // ═════════ Test hooks ═════════
  try {
    window.__deck191 = Object.assign({}, window.__deck191, {
      show: (i) => deck191OverlayShow(i),
      hide: (i) => deck191OverlayHide(i),
      sweep: () => deck191Sweep(),
      spinAnim: () => {
        try {
          const el = document.createElement('span');
          el.className = 'deck-spin';
          el.style.cssText = 'position:absolute;left:-9999px;';
          document.body.appendChild(el);
          const name = getComputedStyle(el).animationName || '';
          el.remove();
          return name;
        } catch (e) { return ''; }
      },
      relSkel: () => deck191RelLoading(),
      vodSkel: () => deck191VodLoading(),
      skelRows: (host, n) => deck191SkelRows(host, n),
      skelCards: (host, n) => deck191SkelCards(host, n),
      skelChat: (host, n) => deck191SkelChat(host, n)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('191-loading:282', e); }
