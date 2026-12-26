  // ═══ Keep identical list renders (no flicker on periodic refreshes) ═══
  // Library lists rebuild from scratch on timers and live polls (favorites
  // after every live check, the live dashboard, queue, continue watching…).
  // Each rebuild re-created every avatar/thumbnail, which blinked through its
  // fade-in. After a render, compare the new markup with the old one just
  // before the next paint; when nothing changed, put the old (already
  // painted) nodes back, restoring scroll and focus. Only when the backing
  // items are the very same objects, so old click handlers stay valid.
  // Tooltip config and hover titles are (re)applied asynchronously after
  // renders ("updated 5s ago"…); they carry no visible content, so they don't
  // count as a change.
  const norm = (h) => deckVisualMarkupKey(h).replace(/ (?:data-(?:tip[\w-]*|orig-title|nat-tip|fulltitle)|title|aria-label)="[^"]*"/g, '');
  // Rows/cards name the item they stand for (data-tip-url, data-drag-url,
  // data-url…). Their buttons carry click handlers bound to that item, and a
  // button's markup is the same on every card ("＋"), so grafting across two
  // different items would wire the new card's ＋ / ▶ to the old item — e.g.
  // a VOD-browser page / sort change made ＋ queue the video that used to sit
  // in that spot. Never keep (or descend into) a node of a different item.
  const ID_ATTRS = ['data-tip-url', 'data-drag-url', 'data-url', 'data-u', 'data-id', 'data-key'];
  function sameItem(x, y) {
    for (const a of ID_ATTRS) {
      const p = x.getAttribute(a), q = y.getAttribute(a);
      if (p != null && q != null && p !== q) return false;
    }
    return true;
  }
  function graft(fresh, old) {
    if (fresh.length !== old.length) return;
    fresh.forEach((x, k) => {
      const y = old[k];
      if (!y || x === y || x.tagName !== y.tagName) return;
      if (!sameItem(x, y)) return;
      if (norm(x.outerHTML) === norm(y.outerHTML)) { if(x._lgItems)y._lgItems=x._lgItems; x.replaceWith(y); }
      // Definitions and their references belong together. If an SVG changed,
      // keep its fresh tree intact rather than mixing old/new mask IDs.
      else if (x.localName !== 'svg' && x.children.length) graft(Array.from(x.children), Array.from(y.children));
    });
  }
  function keepPictures(el, p) {
    try {
      const pool = {};
      p.nodes.forEach((n) => {
        if (n.nodeType !== 1 || n.isConnected) return;
        n.querySelectorAll('img').forEach((im) => { const k = im.getAttribute('src'); if (k && im.complete && im.naturalWidth) (pool[k] = pool[k] || []).push(im); });
      });
      el.querySelectorAll('img').forEach((im) => {
        const list = pool[im.getAttribute('src')];
        const old = list && list.shift();
        if (!old || old === im) return;
        Array.from(im.attributes).forEach(a => { if (a.name !== 'src') old.setAttribute(a.name, a.value); });
        Array.from(old.attributes).forEach(a => { if (!im.hasAttribute(a.name)) old.removeAttribute(a.name); });
        im.replaceWith(old);
      });
      // Zero offsets need no restoration after a rebuild. Reading scroll
      // geometry here otherwise forces another layout of grouped Reels even
      // when the reader has never scrolled this list.
      if (p.top > 0 && el.scrollTop !== p.top) el.scrollTop = p.top;
      if (p.left > 0 && el.scrollLeft !== p.left) el.scrollLeft = p.left;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:54', e); }
  }
  // Visibility + burst-coalescing guard for heavy list renders:
  // 1. Skip rebuilding hidden panels (#relatedPanel when display:none, #library
  //    reels when .collapsed) — mark dirty and flush once when opened.
  // 2. Coalesce rapid non-structural background bursts (metadata/thumb/live
  //    refreshes) on #queueList & defer them while a fullscreen overlay is open.
  //    Structural mutations (add/remove/reorder/index change) still run immediately.
  const __rkDeferred = new Map();
  let __rkWatchWired = false;
  let __rkLastInteract = 0;
  const __rkMarkInteract = () => { __rkLastInteract = Date.now(); };
  const __rkMarkScroll = () => { const now = Date.now(); __rkLastInteract = now; window.__deckLastScrollAt = now; };
  try {
    document.addEventListener('wheel', __rkMarkScroll, { passive: true, capture: true });
    document.addEventListener('scroll', __rkMarkScroll, { passive: true, capture: true });
    document.addEventListener('pointerdown', __rkMarkInteract, { passive: true, capture: true });
    document.addEventListener('keydown', __rkMarkInteract, { passive: true, capture: true });
  } catch (_) {}
  function __rkOverlayOpen() {
    const ids = ['vodBrowser', 'settingsModal', 'histModal', 'fxModal', 'tvLibraryModal', 'palette'];
    for (let i = 0; i < ids.length; i++) {
      const m = document.getElementById(ids[i]);
      if (m && m.classList.contains('open')) return true;
    }
    return false;
  }
  function __rkIsHidden(el) {
    if (!el || !el.isConnected) return false;
    if (el.id === 'relatedList') {
      const rel = document.getElementById('relatedPanel');
      if (rel && (rel.style.display === 'none' || rel.offsetParent === null)) return true;
    }
    if (el.id === 'favChips' || el.id === 'wlList' || el.id === 'continueList' || el.id === 'chips') {
      const lib = document.getElementById('library');
      if (lib && lib.classList.contains('collapsed') && !document.body.classList.contains('popout')) return true;
    }
    return el.offsetParent === null;
  }
  let __rkBypass = false;
  function __rkFlushVisible() {
    for (const [el, entry] of Array.from(__rkDeferred.entries())) {
      if (!entry.dirty) continue;
      if (__rkIsHidden(el)) continue;
      if (entry.deferOnOverlay && __rkOverlayOpen()) continue;
      entry.dirty = false;
      if (entry.timer) { clearTimeout(entry.timer); entry.timer = 0; }
      __rkBypass = true;
      try { entry.run(); } catch (_) {}
      finally { __rkBypass = false; }
    }
  }
  function __rkWireWatchers() {
    if (__rkWatchWired || typeof MutationObserver !== 'function') return;
    __rkWatchWired = true;
    const obs = new MutationObserver(() => {
      if (__rkDeferred.size) requestAnimationFrame(__rkFlushVisible);
    });
    for (const id of ['relatedPanel', 'library', 'vodBrowser', 'settingsModal', 'histModal', 'fxModal', 'tvLibraryModal', 'palette']) {
      const node = document.getElementById(id);
      if (node) obs.observe(node, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    if (document.body) {
      obs.observe(document.body, { childList: true });
    }
  }
  // Expose outer pre-check so 247-performance-workspace.js never calls
  // perfRestore(scope) (un-windowing + re-windowing 94+ nodes) when a render
  // is going to be skipped or deferred anyway!
  const __rkGateRegistry = new Map();
  function __rkRegisterGate(name, fn) { __rkGateRegistry.set(name, fn); }
  window.__rkPreCheck = function(name, triggerFn) {
    const fn = __rkGateRegistry.get(name);
    return fn ? fn(triggerFn) : false;
  };
  window.__rkRunBypass = function(fn) {
    const prev = __rkBypass;
    __rkBypass = true;
    try { return fn(); } finally { __rkBypass = prev; }
  };
  function deckKeepIfSame(orig, getEl, getItems, opts) {
    if (typeof orig !== 'function') return orig;
    const pend = new WeakMap();
    const coalesceMs = (opts && opts.coalesceMs) || 0;
    const deferOnOverlay = !!(opts && opts.deferOnOverlay);
    const gateName = (opts && opts.gateName) || '';
    let lastRunAt = 0;
    let lastSig = '';
    let lastDataSig = '';
    const viewStateSig = (el) => {
      try {
        if (!el) return '';
        const id = el.id || '';
        const val = (k) => { const n = document.getElementById(k); return n ? String(n.value || '') : ''; };
        if (id === 'favChips') {
          const liveChk = document.getElementById('favLiveOnly');
          const liveOn = (typeof deckFavLiveOnly !== 'undefined' ? deckFavLiveOnly : !!(liveChk && liveChk.checked)) ? '1' : '0';
          const tagVal = typeof deckFavTag !== 'undefined' ? String(deckFavTag || '') : val('favTagFilter');
          const batchOn = (typeof deckBatch === 'object' && deckBatch && deckBatch.on) ? ('1:' + (deckBatch.sel ? deckBatch.sel.size : 0)) : '0';
          const v189 = typeof deck189CurrentFilter === 'function' ? JSON.stringify(deck189CurrentFilter('library') || '') : '';
          const q = typeof libraryQuery === 'string' ? libraryQuery : val('librarySearch');
          return `f:${liveOn}|${tagVal}|${val('favSort')}|${batchOn}|${q}|${val('duLibrarySort')}|${val('duLibraryGroup')}|${val('duLibraryView')}|${v189}`;
        }
        if (id === 'chips' || id === 'wlList' || id === 'continueList') {
          const q = typeof libraryQuery === 'string' ? libraryQuery : val('librarySearch');
          const v189 = id === 'wlList' && typeof deck189CurrentFilter === 'function' ? JSON.stringify(deck189CurrentFilter('watchlater') || '') : '';
          return `l:${q}|${val('duLibrarySort')}|${val('duLibraryGroup')}|${val('duLibraryView')}|${v189}`;
        }
        if (id === 'queueList') {
          const v189 = typeof deck189CurrentFilter === 'function' ? JSON.stringify(deck189CurrentFilter('queue') || '') : '';
          return `q:${val('qSearch')}|${v189}`;
        }
        return '';
      } catch (_) { return ''; }
    };
    const itemsSig = (el, items) => {
      const vs = viewStateSig(el);
      if (el && el.id === 'continueList' && typeof loadResumeMap === 'function') {
        try {
          const m = loadResumeMap() || {};
          const keys = Object.keys(m);
          return vs + '#c:' + keys.length + '|' + keys.join('|');
        } catch (_) { return vs; }
      }
      if (!Array.isArray(items)) return vs;
      let s = vs + '#' + String(items.length) + ':' + (typeof ytQueueIndex === 'number' ? ytQueueIndex : '');
      for (let i = 0; i < items.length; i++) s += '|' + (items[i] && items[i].url ? items[i].url : '');
      return s;
    };
    const dataSig = (el, items) => {
      try {
        const vs = viewStateSig(el);
        if (el && el.id === 'continueList' && typeof loadResumeMap === 'function') {
          const m = loadResumeMap() || {};
          const keys = Object.keys(m);
          let s = vs + '#c:' + keys.length;
          for (let i = 0; i < keys.length; i++) {
            const r = m[keys[i]];
            if (r) s += '|' + keys[i] + ':' + Math.round(r.t || 0) + '/' + Math.round(r.dur || 0);
          }
          return s;
        }
        if (!Array.isArray(items)) return vs;
        let s = vs + '#' + String(items.length) + ':' + (el && el.id === 'queueList' && typeof ytQueueIndex === 'number' ? ytQueueIndex : '');
        const hasLive = typeof liveStatus === 'object' && liveStatus;
        const hasVinfo = typeof deckVinfoGet === 'function';
        const hasWatch = typeof deckWatchInfo === 'function';
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (!it) continue;
          const u = it.url || '';
          const lv = hasLive && u ? (liveStatus[u] || '') : '';
          const vi = hasVinfo && u ? deckVinfoGet(u) : null;
          const wi = hasWatch && u ? deckWatchInfo(u) : null;
          const tags = Array.isArray(it.tags) && it.tags.length ? it.tags.join(',') : '';
          s += '|' + u + '\x1f' + (it.label || it.title || '') + '\x1f' + lv + '\x1f' + (vi && vi.thumb ? '1' : '0') + (wi && wi.done ? 'D' : '') + (it.done ? 'd' : '') + (it.pinned ? 'P' : '') + (tags ? '\x1f' + tags : '');
        }
        return s;
      } catch (_) { return ''; }
    };
    // final=false: right after the render (same task — nothing has seen the
    // old nodes detached yet, so hover/tooltips/focus never notice). Only an
    // identical result is restored there; async decorations are settled by
    // the final pass just before the next paint, which also grafts subtrees.
    const settle = (el, final) => {
      const p = pend.get(el);
      if (!p) return true;
      // Grafting old subtrees or restoring a kept render can detach the node
      // the user was on. Put focus back on the same control before paint.
      const refocus = () => {
        if (!p.focus) return;
        try {
          const ae = document.activeElement;
          if (ae && ae !== document.body && ae.isConnected && el.contains(ae)) return;
          if (p.focus.isConnected) p.focus.focus({ preventScroll: true });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:focus', e); }
      };
      try {
        if (!el.isConnected || !p.nodes.length) { pend.delete(el); return true; }
        if (p.items) {
          const now = getItems();
          if (!now || now.length !== p.items.length || now.some((x, k) => x !== p.items[k])) {
            // The items changed (one removed, added or moved): the rows are
            // new, but rows that show the same picture keep the picture they
            // already painted, and the list keeps its scroll — so removing one
            // queue item doesn't visibly reload the rest. Done just before the
            // next paint, once the render's own decorations are in.
            if (!final) return false;
            pend.delete(el);
            keepPictures(el, p);
            refocus();
            return true;
          }
        }
        const now = norm(el.innerHTML);
        if (now !== p.html) {
          if (!final) return false;
          pend.delete(el);
          if (window.__deckKeepDbg) { let k = 0; while (k < now.length && now[k] === p.html[k]) k++; window.__deckKeepDbg.push([el.id, p.html.slice(Math.max(0, k - 80), k + 120), now.slice(Math.max(0, k - 80), k + 120)]); }
          // Something changed (a badge, a viewer count): keep every
          // unchanged subtree and only let the changed parts repaint.
          graft(Array.from(el.children), p.nodes.filter(n => n.nodeType === 1));
          // Rows that moved (an item removed above them) still keep their pictures.
          keepPictures(el, p);
          refocus();
          return true;
        }
        pend.delete(el);
        // Swap back only what was replaced — nodes the render left in place
        // stay put (moving them would drop focus or reload a frame).
        const cur = Array.from(el.childNodes);
        if (cur.length === p.nodes.length) cur.forEach((c, k) => { if (c !== p.nodes[k]) { if(c._lgItems)p.nodes[k]._lgItems=c._lgItems; c.replaceWith(p.nodes[k]); } });
        else el.replaceChildren(...p.nodes);
        if (p.top > 0 && el.scrollTop !== p.top) el.scrollTop = p.top;
        if (p.left > 0 && el.scrollLeft !== p.left) el.scrollLeft = p.left;
        refocus();
      } catch (e) { pend.delete(el); }
      return true;
    };
    const runNow = function(self, args) {
      const el = getEl();
      let items = null;
      try { items = getItems ? getItems() : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:111', e); }
      lastSig = itemsSig(el, items);
      lastDataSig = dataSig(el, items);
      lastRunAt = Date.now();
      if (!el || (typeof deckBootDone !== 'undefined' && !deckBootDone) || !el.childNodes.length) {
        const res = orig.apply(self, args);
        lastSig = itemsSig(el, items);
        lastDataSig = dataSig(el, items);
        return res;
      }
      let outer = el && !pend.has(el);
      // A second synchronous render (add then remove, remove then Undo) must
      // replace the older pending snapshot: keeping it let its deferred settle
      // graft stale rows back into the newer list.
      if (el && !outer) { pend.delete(el); outer = true; }
      if (outer) {
        const ae = document.activeElement;
        pend.set(el, { nodes: Array.from(el.childNodes), html: norm(el.innerHTML), top: el.scrollTop, left: el.scrollLeft,
          items: items ? items.slice() : null, focus: ae && el.contains(ae) ? ae : null });
      }
      const prevBypass = __rkBypass;
      __rkBypass = true;
      let r;
      try { r = orig.apply(self, args); }
      finally {
        __rkBypass = prevBypass;
        lastSig = itemsSig(el, items);
        lastDataSig = dataSig(el, items);
      }
      if (outer && !settle(el, false)) requestAnimationFrame(() => settle(el, true));
      return r;
    };
    const shouldDeferOrSkip = (replayFn) => {
      if (__rkBypass) return false;
      const el = getEl();
      if (!el || typeof deckBootDone === 'undefined' || !deckBootDone) return false;
      __rkWireWatchers();
      if (__rkIsHidden(el)) {
        let entry = __rkDeferred.get(el);
        if (!entry) { entry = { dirty: false, timer: 0, deferOnOverlay, run: replayFn }; __rkDeferred.set(el, entry); }
        else entry.run = replayFn;
        entry.dirty = true;
        return true;
      }
      if ((deferOnOverlay || coalesceMs > 0) && el.childNodes.length) {
        let curItems = null;
        try { curItems = getItems ? getItems() : null; } catch (_) {}
        const dSig = dataSig(el, curItems);
        if (dSig && lastDataSig && dSig === lastDataSig) {
          return true;
        }
        const sig = itemsSig(el, curItems);
        const sameStruct = !!lastSig && sig === lastSig;
        if (sameStruct && deferOnOverlay && __rkOverlayOpen()) {
          let entry = __rkDeferred.get(el);
          if (!entry) { entry = { dirty: false, timer: 0, deferOnOverlay, run: replayFn }; __rkDeferred.set(el, entry); }
          else entry.run = replayFn;
          entry.dirty = true;
          return true;
        }
        if (sameStruct && coalesceMs > 0) {
          let entry = __rkDeferred.get(el);
          if (!entry) { entry = { dirty: false, timer: 0, deferOnOverlay, run: replayFn }; __rkDeferred.set(el, entry); }
          else entry.run = replayFn;
          entry.dirty = true;
          const scheduleBg = (waitMs) => {
            if (entry.timer) return;
            entry.timer = setTimeout(() => {
              entry.timer = 0;
              if (!entry.dirty || __rkIsHidden(el) || (deferOnOverlay && __rkOverlayOpen())) return;
              const sinceInteract = Date.now() - __rkLastInteract;
              if (sinceInteract < 1200) { scheduleBg(1200 - sinceInteract + 150); return; }
              const exec = () => {
                if (!entry.dirty || __rkIsHidden(el) || (deferOnOverlay && __rkOverlayOpen())) return;
                if (Date.now() - __rkLastInteract < 900) { scheduleBg(1000); return; }
                entry.dirty = false;
                __rkBypass = true;
                try { entry.run(); } catch (_) {}
                finally { __rkBypass = false; }
              };
              if (typeof requestIdleCallback === 'function') requestIdleCallback(exec, { timeout: 2500 });
              else exec();
            }, waitMs);
          };
          scheduleBg(Math.max(400, coalesceMs - (Date.now() - lastRunAt)));
          return true;
        }
      }
      return false;
    };
    const wrapped = function() {
      if (shouldDeferOrSkip(() => runNow(this, []))) return;
      return runNow(this, arguments);
    };
    if (gateName) __rkRegisterGate(gateName, (triggerFn) => shouldDeferOrSkip(triggerFn || (() => runNow(null, []))));
    return wrapped;
  }
  try { renderFavorites = deckKeepIfSame(renderFavorites, () => favChips, () => favorites, { gateName: 'favorites', coalesceMs: 2000, deferOnOverlay: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:122', e); }
  try { renderQueue = deckKeepIfSame(renderQueue, () => document.getElementById('queueList'), () => ytQueue, { gateName: 'queue', coalesceMs: 2000, deferOnOverlay: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:123', e); }
  try { renderChips = deckKeepIfSame(renderChips, () => chips, () => recent, { gateName: 'chips', coalesceMs: 2000, deferOnOverlay: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:124', e); }
  try { renderWL = deckKeepIfSame(renderWL, () => document.getElementById('wlList'), () => watchLater, { gateName: 'wl', coalesceMs: 2000, deferOnOverlay: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:125', e); }
  try { renderContinue = deckKeepIfSame(renderContinue, () => document.getElementById('continueList'), null, { gateName: 'continue', coalesceMs: 2000, deferOnOverlay: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:126', e); }
  try { renderRelated = deckKeepIfSame(renderRelated, () => document.getElementById('relatedList'), () => deckRelItems, { gateName: 'related', coalesceMs: 2000, deferOnOverlay: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:127', e); }
  // vbRender already guards .vb-grid with grid._vbRenderKey so identical pages
  // keep mounted cards intact; wrapping it here serialized .vb-grid.innerHTML 3x
  // per page flip and ran graft/keepPictures on every page navigation.
  // Test hook: run the periodic list refreshes on demand.
  try {
    if (window.__deck25) window.__deck25.qaRender = () => {
      try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:132', e); }
      try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:133', e); }
      try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:134', e); }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:136', e); }

  // ═══ Chat pane: don't rebuild (= reload every chat iframe) for nothing ═══
  // refreshChats() runs on ~30 triggers — loading any slot, layout changes,
  // live flips, settings — and always tore down and re-created the chat
  // iframes: a white flash, a reconnect and a lost scroll position, even
  // when the chats shown were exactly the same. Skip when nothing that
  // shapes the pane changed; refreshChats(true) still forces a rebuild.
  (function() {
    const chatSig = () => {
      const cs = [];
      for (let i = 0; i < layoutCount; i++) if (chatable(slots[i])) cs.push(i);
      const tabsMode = chatStackAll !== 'merged' && chatStackAll !== 'stack' && chatStackAll !== 'grid';
      const act = cs.indexOf(activeChatTab) >= 0 ? activeChatTab : cs[0];
      return JSON.stringify([chatStackAll, tabsMode ? act : '', cs.map((i) => {
        const s = slots[i];
        let src = '';
        try { src = buildChatSrc(s.parsed) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:153', e); }
        return [i, s.url, s.kind, vodReplayable(s), src];
      }), appSettings, (function() { try { return kcOn(); } catch (e) { return ''; } })(), (function() { try { return tcOn(); } catch (e) { return ''; } })(), (function() { try { return CP.mode; } catch (e) { return ''; } })(), (function() { try { return typeof deckChatLockSlot === 'function' ? deckChatLockSlot() : -1; } catch (e) { return -1; } })()]);
    };
    const __refreshChatsKeep = refreshChats;
    let lastSig = '', lastBody = null;
    refreshChats = function(force) {
      let sig = '';
      try { sig = chatSig(); } catch (e) { sig = ''; }
      if (force !== true && sig && sig === lastSig && lastBody && lastBody.isConnected && lastBody.parentNode === chatBody) {
        // Titles arrive after a load: refresh the tab / column labels in place.
        try {
          const cs = [];
          for (let i = 0; i < layoutCount; i++) if (chatable(slots[i])) cs.push(i);
          const grid = chatStackAll === 'grid';
          Array.from(chatTabs.querySelectorAll('.chat-tab')).forEach((tab, k) => {
            const i = tab.hasAttribute('data-slot') ? +tab.getAttribute('data-slot') : cs[k];
            if (slots[i]) tab.title = 'Slot ' + (i + 1) + ' chat ' + (grid ? '—' : '·') + ' ' + (slots[i].label || slots[i].url || '');
          });
          if (grid) chatBody.querySelectorAll('.chat-col-head').forEach((h, k) => {
            const i = cs[k];
            if (!slots[i]) return;
            let lab = String(slots[i].label || slots[i].url || '').slice(0, 40);
            try { if (typeof deckFriendlyLabel === 'function') lab = deckFriendlyLabel(slots[i].url, slots[i].label || slots[i].url).slice(0, 40); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:176', e); }
            h.textContent = 'S' + (i + 1) + ' · ' + lab;
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:179', e); }
        try { deckPaintChatUnread(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:180', e); }
        try { deckRefreshSendBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:181', e); }
        try { deckChatViewerPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:182', e); }
        return;
      }
      const r = __refreshChatsKeep.apply(this, arguments);
      lastSig = sig;
      lastBody = chatBody.firstElementChild;
      return r;
    };
  })();
