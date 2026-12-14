  // ——— Universal scroll preservation for all scrollbars ———
  // 1) deckKeepScroll(rootEl, fn): captures scrollTop/scrollLeft on rootEl,
  //    every scrollable ancestor (e.g. .modal.mem-modal, #queuePanel, document)
  //    and any scrolled descendant inside rootEl, runs fn(), and restores
  //    synchronously + on rAF (unless the user actively scrolled in between).
  // 2) Global capture scroll guard: catches any remaining scrollable container
  //    whose scrollTop unexpectedly snaps to 0 during a background DOM rebuild
  //    without recent user input (wheel/touch/pointer/key/click/input).
  let __deckScrollInputAt = 0;
  const __deckScrolledEls = new Set();
  (function() {
    const mark = () => { __deckScrollInputAt = performance.now(); };
    ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown', 'input', 'click'].forEach((ev) => {
      try { window.addEventListener(ev, mark, { passive: true, capture: true }); } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
    });
    try { window.addEventListener('pointermove', (e) => { if (e && e.buttons > 0) mark(); }, { passive: true, capture: true }); } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
    const scrollPos = new WeakMap();
    window.deckScrollReset = function(el) {
      try {
        if (!el) return;
        scrollPos.set(el, { top: 0, left: 0, at: performance.now() });
        __deckScrolledEls.delete(el);
        el.scrollTop = 0;
      } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
    };
    const skipEl = (el) => {
      try {
        if (!el || !(el instanceof Element)) return true;
        if (el.matches('.kchat-list, .vod-chat-list, #vodMerged, #chatBody, .tr-list')) return true;
        return false;
      } catch (_) { return true; }
    };
    document.addEventListener('scroll', (e) => {
      try {
        const el = e.target === document ? (document.scrollingElement || document.documentElement) : e.target;
        if (!el || skipEl(el)) return;
        const now = performance.now();
        const top = el.scrollTop || 0;
        const left = el.scrollLeft || 0;
        if (top > 0 || left > 0) {
          if (__deckScrolledEls.size > 64) {
            for (const s of __deckScrolledEls) { if (!s.isConnected || (!(s.scrollTop || 0) && !(s.scrollLeft || 0))) __deckScrolledEls.delete(s); }
          }
          __deckScrolledEls.add(el);
        } else {
          __deckScrolledEls.delete(el);
        }
        const prev = scrollPos.get(el);
        const userRecent = (now - __deckScrollInputAt) < 350;
        if (!userRecent && top === 0 && prev && prev.top > 20) {
          const wantTop = prev.top, wantLeft = prev.left;
          requestAnimationFrame(() => {
            try {
              if (!el.isConnected) return;
              if ((performance.now() - __deckScrollInputAt) < 350) return;
              const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
              if (el.scrollTop === 0 && maxTop > 10) {
                el.scrollTop = Math.min(wantTop, maxTop);
              }
              const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth);
              if (wantLeft > 0 && el.scrollLeft === 0 && maxLeft > 10) {
                el.scrollLeft = Math.min(wantLeft, maxLeft);
              }
            } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
          });
          return;
        }
        scrollPos.set(el, { top, left, at: now });
      } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
    }, { passive: true, capture: true });
  })();
  function deckKeepScroll(rootEl, fn) {
    const saved = [];
    const seen = new Set();
    const docEl = document.scrollingElement || document.documentElement;
    const capture = (el) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      const top = el.scrollTop || 0;
      const left = el.scrollLeft || 0;
      if (top > 0 || left > 0) saved.push([el, top, left]);
    };
    try {
      if (rootEl && rootEl instanceof Element) {
        capture(rootEl);
        let p = rootEl.parentElement;
        while (p) { capture(p); p = p.parentElement; }
        for (const child of __deckScrolledEls) {
          if (!child.isConnected) { __deckScrolledEls.delete(child); continue; }
          if (rootEl.contains(child)) capture(child);
        }
      }
      if (docEl) capture(docEl);
    } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
    const inputBefore = __deckScrollInputAt;
    const restore = () => {
      if (__deckScrollInputAt !== inputBefore) return;
      for (const [el, top, left] of saved) {
        try {
          if (!el || (el !== docEl && !el.isConnected)) continue;
          const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
          const targetTop = Math.min(top, maxTop);
          if (Math.abs((el.scrollTop || 0) - targetTop) > 1) el.scrollTop = targetTop;
          if (left > 0) {
            const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth);
            const targetLeft = Math.min(left, maxLeft);
            if (Math.abs((el.scrollLeft || 0) - targetLeft) > 1) el.scrollLeft = targetLeft;
          }
        } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
      }
    };
    try {
      return typeof fn === 'function' ? fn() : undefined;
    } finally {
      if (saved.length) {
        restore();
        try { requestAnimationFrame(restore); } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }
      }
    }
  }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      keepScroll: deckKeepScroll,
      scrollGuardActive: () => true
    });
  } catch (_e) { deckDebugCatch('189a-fav-view-keep', _e); }

  // ——— Favorites: keep the reader's place across rebuilds and drags ———
  // Favorites rebuild on live polls, inspector updates and filter changes.
  // "Live only", a tag filter or one channel going offline can remove a row
  // (or the whole reel) for a moment; the library then clamps its scroll and
  // the reader lands at the top with the section out of view. Pin every
  // scroller that holds the reel across the render and put it back on the
  // next frame. A real input (wheel/key/touch) cancels the restore so this
  // never fights the reader.
  (function() {
    const reel = document.getElementById('favReel');
    if (!reel) return;
    const docEl = () => document.scrollingElement || document.documentElement;
    let inputAt = 0;
    const markInput = () => { inputAt = Date.now(); };
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((ev) => {
      try { addEventListener(ev, markInput, { passive: true, capture: true }); } catch (e) { /* older engines */ }
    });
    function scrollers() {
      const out = [];
      try {
        let el = reel;
        while (el && el !== document.body && el !== document.documentElement) {
          if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) {
            out.push([el, el.scrollTop]);
          }
          el = el.parentElement;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('189a-fav-view-keep:24', e); }
      try { const d = docEl(); out.push([d, d.scrollTop]); } catch (e) { /* detached */ }
      return out;
    }
    // Only undo an upward clamp. Scrolling further down is never something a
    // rebuild needs correcting, and the input guard covers the reader.
    function put(list, force) {
      if (!force && Date.now() - inputAt < 700) return;
      list.forEach(([el, top]) => {
        try {
          if (!el || top <= 0) return;
          if (el === docEl()) {
            const cur = Math.round(window.scrollY || el.scrollTop || 0);
            if (cur < top - 2) window.scrollTo(0, top);
          } else if (el.isConnected && el.scrollTop < top - 2) {
            el.scrollTop = top;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189a-fav-view-keep:41', e); }
      });
    }
    function settle(list, force) {
      put(list, force);
      try { requestAnimationFrame(() => put(list, force)); } catch (e) { /* no rAF */ }
      // One short follow-up catches the late image/label layout that can
      // collapse the reel. Do not keep restoring for longer: a programmatic
      // scroll after that render (hover preview, scrollIntoView) is a new
      // reader position and must not be pulled back.
      setTimeout(() => put(list, force), 80);
    }
    // Some render decorators measure layout while the old chips are gone,
    // before reconciliation puts unchanged nodes back on the next frame.
    // Keep the reel's extent through that frame so Chromium cannot clamp
    // an ancestor scroller in the middle of an otherwise identical render.
    let renderHold = null, releaseFrame = 0;
    function holdHeight() {
      // min-height uses the CSS box model, while the viewport rectangle
      // includes borders and zoom. Mixing them introduces a small jump when
      // the hold is released, especially in detached/enlarged libraries.
      const style = getComputedStyle(reel), height = parseFloat(style.height) + Math.max(0, reel.scrollHeight-reel.clientHeight);
      if (!height) return;
      if (!renderHold) renderHold = {
        value: reel.style.getPropertyValue('min-height'),
        priority: reel.style.getPropertyPriority('min-height'),
        held: ''
      };
      renderHold.held = Math.max(height, parseFloat(style.minHeight) || 0) + 'px';
      reel.style.setProperty('min-height', renderHold.held);
      cancelAnimationFrame(releaseFrame);
    }
    function releaseHeight() {
      releaseFrame = 0;
      const hold = renderHold;
      renderHold = null;
      if (!hold || reel.style.getPropertyValue('min-height') !== hold.held) return;
      if (hold.value) reel.style.setProperty('min-height', hold.value, hold.priority);
      else reel.style.removeProperty('min-height');
    }
    const __rfKeepView = renderFavorites;
    renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
      const before = scrollers();
      holdHeight();
      try {
        return __rfKeepView.apply(this, arguments);
      } finally {
        settle(before, false);
        releaseFrame = requestAnimationFrame(() => {
          releaseHeight();
          put(before, false);
        });
      }
    };
    // Chromium's native drag autoscroll takes the page to the top while a
    // favorite is dragged toward a slot, and leaves it there after the drop
    // or cancel. Come back to the position the drag started from.
    let dragFrom = null;
    document.addEventListener('dragstart', (e) => {
      try {
        const t = e.target;
        if (t && t.closest && t.closest('#favChips .chip')) dragFrom = scrollers();
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('189a-fav-view-keep:63', err); }
    }, true);
    const endDrag = () => {
      if (!dragFrom) return;
      const list = dragFrom;
      dragFrom = null;
      settle(list, true);
      setTimeout(() => put(list, true), 520);
    };
    document.addEventListener('dragend', endDrag, true);
    document.addEventListener('drop', endDrag, true);
    // Test seam: prove the guard found the scrollers without touching the DOM.
    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        favViewScrollers: () => scrollers().map(([el, top]) => ({ id: el.id || el.tagName, top: Math.round(top) })),
        favViewDragActive: () => !!dragFrom,
      });
    } catch (e) { /* no hooks */ }
  })();
