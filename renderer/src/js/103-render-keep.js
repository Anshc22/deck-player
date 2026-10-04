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
  const norm = (h) => h.replace(/ (?:data-(?:tip[\w-]*|orig-title|nat-tip|fulltitle)|title|aria-label)="[^"]*"/g, '');
  function graft(fresh, old) {
    if (fresh.length !== old.length) return;
    fresh.forEach((x, k) => {
      const y = old[k];
      if (!y || x === y || x.tagName !== y.tagName) return;
      if (norm(x.outerHTML) === norm(y.outerHTML)) x.replaceWith(y);
      else if (x.children.length) graft(Array.from(x.children), Array.from(y.children));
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
      if (el.scrollTop !== p.top) el.scrollTop = p.top;
      if (el.scrollLeft !== p.left) el.scrollLeft = p.left;
    } catch (e) {}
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
          return true;
        }
        pend.delete(el);
        // Swap back only what was replaced — nodes the render left in place
        // stay put (moving them would drop focus or reload a frame).
        const cur = Array.from(el.childNodes);
        if (cur.length === p.nodes.length) cur.forEach((c, k) => { if (c !== p.nodes[k]) c.replaceWith(p.nodes[k]); });
        else el.replaceChildren(...p.nodes);
        if (el.scrollTop !== p.top) el.scrollTop = p.top;
        if (el.scrollLeft !== p.left) el.scrollLeft = p.left;
        if (p.focus && p.focus.isConnected && document.activeElement !== p.focus) { try { p.focus.focus({ preventScroll: true }); } catch (e) {} }
      } catch (e) { pend.delete(el); }
      return true;
    };
    const wrapped = function() {
      const el = getEl();
      const outer = el && !pend.has(el);
      if (outer) {
        let items = null;
        try { items = getItems ? getItems() : null; } catch (e) {}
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
  try { renderFavorites = deckKeepIfSame(renderFavorites, () => favChips, () => favorites); } catch (e) {}
  try { renderQueue = deckKeepIfSame(renderQueue, () => document.getElementById('queueList'), () => ytQueue); } catch (e) {}
  try { renderChips = deckKeepIfSame(renderChips, () => chips, () => recent); } catch (e) {}
  try { renderWL = deckKeepIfSame(renderWL, () => document.getElementById('wlList'), () => watchLater); } catch (e) {}
  try { renderContinue = deckKeepIfSame(renderContinue, () => document.getElementById('continueList'), null); } catch (e) {}
  // The dashboard's status dots were only painted by a 20 s timer after each
  // rebuild — paint them in the same frame.
  try { const __dashLf = deckDashRenderItems; deckDashRenderItems = function() { const r = __dashLf.apply(this, arguments); try { lfStatusPaint(); } catch (e) {} return r; }; } catch (e) {}
  try { deckDashRenderItems = deckKeepIfSame(deckDashRenderItems, () => document.getElementById('dashItems'), () => favorites); } catch (e) {}
  try { renderLiveDash = deckKeepIfSame(renderLiveDash, () => liveDash, () => favorites); } catch (e) {}
  try { renderRelated = deckKeepIfSame(renderRelated, () => document.getElementById('relatedList'), () => deckRelItems); } catch (e) {}
  try { vbRender = deckKeepIfSame(vbRender, () => deckVB.el && deckVB.el.querySelector('.vb-grid'), () => deckVB.items); } catch (e) {}
  // Test hook: run the periodic list refreshes on demand.
  try {
    if (window.__deck25) window.__deck25.qaRender = () => {
      try { renderFavorites(); } catch (e) {}
      try { renderQueue(); } catch (e) {}
      try { renderChips(); } catch (e) {}
      try { if (document.getElementById('dashItems')) deckDashRenderItems(); } catch (e) {}
    };
  } catch (e) {}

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
        try { src = buildChatSrc(s.parsed) || ''; } catch (e) {}
        return [i, s.url, s.kind, vodReplayable(s), src];
      }), appSettings, (function() { try { return kcOn(); } catch (e) { return ''; } })(), (function() { try { return CP.mode; } catch (e) { return ''; } })()]);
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
            try { if (typeof deckFriendlyLabel === 'function') lab = deckFriendlyLabel(slots[i].url, slots[i].label || slots[i].url).slice(0, 40); } catch (e) {}
            h.textContent = 'S' + (i + 1) + ' · ' + lab;
          });
        } catch (e) {}
        try { deckPaintChatUnread(); } catch (e) {}
        try { deckRefreshSendBar(); } catch (e) {}
        try { deckChatViewerPaint(); } catch (e) {}
        return;
      }
      const r = __refreshChatsKeep.apply(this, arguments);
      lastSig = sig;
      lastBody = chatBody.firstElementChild;
      return r;
    };
  })();
