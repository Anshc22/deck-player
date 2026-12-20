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
  function deckKeepIfSame(orig, getEl, getItems) {
    if (typeof orig !== 'function') return orig;
    const pend = new WeakMap();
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
    const wrapped = function() {
      const el = getEl();
      if (!el || (typeof deckBootDone !== 'undefined' && !deckBootDone) || !el.childNodes.length) {
        return orig.apply(this, arguments);
      }
      let outer = el && !pend.has(el);
      // A second synchronous render (add then remove, remove then Undo) must
      // replace the older pending snapshot: keeping it let its deferred settle
      // graft stale rows back into the newer list.
      if (el && !outer) { pend.delete(el); outer = true; }
      if (outer) {
        let items = null;
        try { items = getItems ? getItems() : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:111', e); }
        const ae = document.activeElement;
        pend.set(el, { nodes: Array.from(el.childNodes), html: norm(el.innerHTML), top: el.scrollTop, left: el.scrollLeft,
          items: items ? items.slice() : null, focus: ae && el.contains(ae) ? ae : null });
      }
      const r = orig.apply(this, arguments);
      if (outer && !settle(el, false)) requestAnimationFrame(() => settle(el, true));
      return r;
    };
    return wrapped;
  }
  try { renderFavorites = deckKeepIfSame(renderFavorites, () => favChips, () => favorites); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:122', e); }
  try { renderQueue = deckKeepIfSame(renderQueue, () => document.getElementById('queueList'), () => ytQueue); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:123', e); }
  try { renderChips = deckKeepIfSame(renderChips, () => chips, () => recent); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:124', e); }
  try { renderWL = deckKeepIfSame(renderWL, () => document.getElementById('wlList'), () => watchLater); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:125', e); }
  try { renderContinue = deckKeepIfSame(renderContinue, () => document.getElementById('continueList'), null); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:126', e); }
  try { renderRelated = deckKeepIfSame(renderRelated, () => document.getElementById('relatedList'), () => deckRelItems); } catch (e) { if (typeof deckWarn === 'function') deckWarn('103-render-keep:127', e); }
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
