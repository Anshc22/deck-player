  // ═══ One menu at a time ═══
  // Every menu, popup and popover in Deck was wired on its own: most close on
  // an outside click, but openers stop that click (More ▾, slot buttons,
  // Mixer…), so two menus could sit on top of each other. Now whenever one
  // opens — however it was opened (click, right-click, shortcut, palette) —
  // every other one closes through its own close path, so toggles stay in
  // sync. Submenus inside a menu are part of it and keep it open. A dialog
  // opening closes the menus too, and the hover tip hides with them.
  const MX_DYN = '.slot-popup, .deck-ctx-menu:not(.ctx-submenu), .deck-copy-menu, .pl-menu, .sp-menu, .tg-menu, .setx-pop, .dm-chap-pop';
  const MX_MODAL = '.modal-backdrop, .palette-backdrop, #vodBrowser';
  // Static popovers: open state is a class or an inline display.
  const MX_STATIC = [
    { id: 'moreMenu', anchor: '#moreBtn', isOpen: (el) => el.classList.contains('open'), close: (el) => el.classList.remove('open') },
    { id: 'mixerPanel', anchor: '#mixerToggle, [data-pin-for="mixerToggle"]', isOpen: (el) => el.style.display !== 'none' && el.style.display !== '', close: () => setMixerOpen(false) },
    { id: 'spDevicesMenu', anchor: '#spDevicesBtn', isOpen: (el) => el.style.display !== 'none' && el.style.display !== '', close: (el) => { el.style.display = 'none'; } },
    { sel: '.queue-tools-pop', anchor: '#queueToolsBtn', isOpen: (el) => el.style.display !== 'none' && el.style.display !== '', close: () => deckCloseQueueTools() },
  ];
  // Live HTMLCollections are O(1) when empty, avoiding full-DOM querySelectorAll
  // and getComputedStyle reflows on every click/pointerdown/focusin event.
  const MX_DYN_LIVE = [
    document.getElementsByClassName('slot-popup'),
    document.getElementsByClassName('deck-ctx-menu'),
    document.getElementsByClassName('deck-copy-menu'),
    document.getElementsByClassName('pl-menu'),
    document.getElementsByClassName('sp-menu'),
    document.getElementsByClassName('tg-menu'),
    document.getElementsByClassName('setx-pop'),
    document.getElementsByClassName('dm-chap-pop'),
  ];
  let mxStaticCache = null;
  function mxStaticEls() {
    if (mxStaticCache) return mxStaticCache;
    const out = [];
    for (const d of MX_STATIC) {
      const els = d.id ? [document.getElementById(d.id)] : Array.from(document.querySelectorAll(d.sel));
      for (const el of els) if (el) out.push({ el, d });
    }
    return (mxStaticCache = out);
  }
  function mxOpenList() {
    const list = [];
    for (let c = 0; c < MX_DYN_LIVE.length; c++) {
      const col = MX_DYN_LIVE[c];
      for (let i = 0; i < col.length; i++) {
        const el = col[i];
        if (c === 1 && el.classList.contains('ctx-submenu')) continue;
        if (mxVisible(el) && !list.includes(el)) list.push(el);
      }
    }
    for (const { el, d } of mxStaticEls()) { try { if (d.isOpen(el) && mxVisible(el)) list.push(el); } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:28', e); } }
    return list;
  }
  function mxVisible(el) {
    if (!el.isConnected || el.hidden || el.style.display === 'none' || el.style.visibility === 'hidden') return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  }
  // Close through the owner's own function when it tracks the element, so
  // its "is it open?" state can't go stale (a stale toggle eats a click).
  // Each owner is checked on its own: one missing owner must not skip the rest.
  const MX_OWNERS = [
    (el) => el === slotPopupEl && (closeSlotPopup(), true),
    (el) => el === deckSlotMenuEl && (deckCloseSlotMenu(), true),
    (el) => el.classList.contains('layout-popup') && (closeLayoutPopup(), true),
    (el) => !!(PIC.open && PIC.open.el === el) && (picClose(), true),
    // The slot ⋯ menu's state lives in a block (33); its close function is the way in.
    (el) => el.classList.contains('slot-more-menu') && typeof deckSlotMoreClose === 'function' && (deckSlotMoreClose(), true),
    (el) => el === deckCtxEl && (deckCtxClose(), true),
    (el) => el === deckCopyMenuEl && (deckHideCopyMenu(), true),
    (el) => SP.menu === el && (spClose(), true),
  ];
  // The custom titlebar/header is a window drag region. While a menu is open
  // that region would swallow the click instead of dismissing it, so release
  // the drag region until every menu is closed.
  let mxDragRegionOn = false, mxMoreOn = false, mxModalOn = false, mxOverlayOn = false, mxPtFocus = false;
  function mxDragRegionSync() {
    try {
      const on = mxOpenList().length > 0;
      if (on !== mxDragRegionOn) { mxDragRegionOn = on; document.body.classList.toggle('deck-menu-open', on); }
      const moreEl = document.getElementById('moreMenu');
      const more = !!(moreEl && moreEl.classList.contains('open'));
      if (more !== mxMoreOn) { mxMoreOn = more; document.body.classList.toggle('dk-more-open', more); }
      const modal = !!document.querySelector('.modal-backdrop.open, #vodBrowser.open, #tvLibraryModal.open, #settingsModal.open');
      if (modal !== mxModalOn) { mxModalOn = modal; document.body.classList.toggle('dk-modal-open', modal); }
      const overlay = more || modal || !!document.querySelector('.palette-backdrop.open, .more-menu.open');
      if (overlay !== mxOverlayOn) { mxOverlayOn = overlay; document.body.classList.toggle('dk-overlay-open', overlay); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:drag', e); }
  }
  const mxPtSync = (e) => {
    const inPt = !!(e.target && e.target.closest && e.target.closest('.pt-panel'));
    if (inPt !== mxPtFocus) { mxPtFocus = inPt; document.body.classList.toggle('dk-pt-focus', inPt); }
  };
  document.addEventListener('focusin', mxPtSync, true);
  document.addEventListener('focusout', (e) => {
    if (!mxPtFocus) return;
    const next = e.relatedTarget;
    if (!next || !next.closest || !next.closest('.pt-panel')) { mxPtFocus = false; document.body.classList.remove('dk-pt-focus'); }
  }, true);
  function mxClose(el) {
    mxWas.set(el, false);
    try { for (const { el: s, d } of mxStaticEls()) if (s === el) { d.close(el); mxDragRegionSync(); return; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:50', e); }
    for (const own of MX_OWNERS) { try { if (own(el)) break; } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:51', e); } }
    try { if (el.isConnected && !mxStaticEls().some(x => x.el === el)) el.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:52', e); }
    mxDragRegionSync();
  }
  function mxHideTip() {
    document.dispatchEvent(new Event('deck-hide-tooltip'));
    try { const t = document.getElementById('deckFloatTip'); if (t) t.classList.remove('show'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:56', e); }
  }
  // `keep` just opened: close every other open menu that isn't its parent
  // or child. `keep` null (a dialog opened): close them all.
  function deckMenusCloseOthers(keep, preservePreview=false) {
    let n = 0;
    for (const el of mxOpenList()) {
      if (keep && (el === keep || el.contains(keep) || keep.contains(el))) continue;
      mxClose(el);
      n++;
    }
    if(!preservePreview&&!deckCtxPreviewOwner(keep))mxHideTip();
    return n;
  }
  let mxBusy = false;
  function mxOpened(el) {
    if (mxBusy) return;
    mxBusy = true;
    try { deckMenusCloseOthers(el); } finally { mxBusy = false; mxDragRegionSync(); }
  }
  // Observe the event before individual controls can stop propagation. Keep
  // the owning button (including its SVG) until its own click toggles it;
  // closing on pointerdown there would make the click immediately reopen it.
  function deckMenuAnchorContains(anchor, target) {
    if (!anchor || !target?.nodeType) return false;
    if (anchor.contains(target)) return true;
    const id = anchor.dataset?.pinFor || anchor.id;
    if (!id) return false;
    if (document.getElementById(id)?.contains(target)) return true;
    return [...document.querySelectorAll('[data-pin-for]')].some(el => el.dataset.pinFor === id && el.contains(target));
  }
  function mxAnchor(el) { return el._pcAnchor || el._anchor || el._mxAnchor || el._flAnchor; }
  function mxInside(el, event, includeAnchor = true) {
    const path = event.composedPath ? event.composedPath() : [event.target];
    const contains = node => !!node && path.some(t => t && t.nodeType && (node === t || node.contains(t)));
    if (contains(el)) return true;
    if (!includeAnchor) return false;
    if (path.some(t => deckMenuAnchorContains(mxAnchor(el), t))) return true;
    if (el.classList.contains('sp-menu') && contains(SP.face)) return true;
    const st = mxStaticEls().find(x => x.el === el);
    return !!(st && st.d.anchor && [...document.querySelectorAll(st.d.anchor)].some(contains));
  }
  let mxNativePicker=null;
  // Any registered menu can host a native <select>. While its picker is open,
  // Chromium reports the option press at the element underneath, sometimes in
  // the picker window's own coordinates, so an outside-close would hide the
  // select and cancel the pending change.
  function mxNativePickerHost(select) {
    if (!select) return false;
    if (select.closest(MX_DYN)) return true;
    return mxStaticEls().some(x => x.el.contains(select));
  }
  function mxOutside(event) {
    if (event.target?.closest?.('#deckThumbWatchBtn')) return;
    if(event.type==='pointerdown'||event.type==='mousedown'){
      const select=event.target?.closest?.('select');
      mxNativePicker=mxNativePickerHost(select)?{el:select,until:Date.now()+60000}:null;
    }
    for (const el of mxOpenList()) if (!mxInside(el, event)) mxClose(el);
  }
  window.addEventListener('change',event=>{if(mxNativePicker?.el===event.target)mxNativePicker.until=Date.now()+350;},true);
  window.addEventListener('keydown',event=>{const select=event.target?.closest?.('select');if(mxNativePickerHost(select)&&[' ','Enter','ArrowDown','ArrowUp'].includes(event.key))mxNativePicker={el:select,until:Date.now()+60000};},true);
  window.addEventListener('pointerdown', mxOutside, true);
  // Surfaces that only synthesise the legacy mouse event still dismiss.
  window.addEventListener('mousedown', mxOutside, true);
  // Keyboard activation and .click() have no preceding pointerdown. A native
  // edit/select context menu also needs to dismiss any custom menu outside it.
  window.addEventListener('click', mxOutside, true);
  // A focused player may receive repeated clicks without another window blur.
  // Native input reaches us even for cross-origin iframes and webview guests.
  window.deck?.onMenuPointer?.(point=>{
    let x=point.x,y=point.y;
    if(point.guestId!=null){const guest=[...document.querySelectorAll('webview')].find(el=>{try{return el.getWebContentsId()===point.guestId;}catch(_){return false;}});if(!guest)return;const rect=guest.getBoundingClientRect();x+=rect.left;y+=rect.top;}
    const target=document.elementFromPoint(x,y);
    // Native select options are rendered outside the DOM. Chromium reports
    // their click at the element underneath; normal DOM outside presses still
    // dismiss through mxOutside, and guest-frame presses remain independent.
    if(point.guestId==null&&mxNativePicker?.el.isConnected&&mxNativePicker.el===document.activeElement&&Date.now()<mxNativePicker.until&&!target?.closest('iframe,webview'))return;
    // A press outside any known element (window chrome, a guest surface that
    // reports no DOM target) is still an outside press: dismiss, never keep a
    // menu because the hit test came back empty.
    if(!target){ deckMenusCloseOthers(null); return; }
    for(const el of mxOpenList()){
      // Ignore the press that opened the menu if its IPC arrived afterwards.
      if(el._openedEpoch&&point.at<=el._openedEpoch)continue;
      // A context menu's player is an origin, not a toggle to keep open.
      if(!mxInside(el,{target},!el.classList.contains('deck-ctx-menu')))mxClose(el);
    }
  });
  window.addEventListener('contextmenu', event => {
    for (const el of mxOpenList()) if (!mxInside(el, event, false)) mxClose(el);
  }, true);
  window.addEventListener('focusin', mxOutside, true);
  // Embedded players/chat have separate documents: their clicks never bubble
  // here. Focus entering an outside iframe/webview is the dismissal signal.
  window.addEventListener('blur', () => {
    setTimeout(() => {
      const active = document.activeElement;
      if (active && /^(IFRAME|WEBVIEW)$/.test(active.tagName)) mxOutside({ target: active });
    }, 0);
  });
  document.addEventListener('focus', event => {
    if (event.target?.tagName === 'WEBVIEW' || event.target?.tagName === 'IFRAME') mxOutside(event);
  }, true);
  mxDragRegionSync();
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || !mxOpenList().length) return;
    // Native selects consume their first Escape in the window capture handler.
    // Do not let the same key close a dialog or stop the underlying stream.
    const open = mxOpenList(), active = document.activeElement;
    if(active?.tagName==='SELECT'&&mxNativePicker?.el===active&&Date.now()<mxNativePicker.until){mxNativePicker=null;return;}
    const previewMenu=open.find(el=>deckCtxPreviewOwner(el));
    deckMenusCloseOthers(null,!!previewMenu);
    event.preventDefault(); event.stopImmediatePropagation();
    if(previewMenu)deckCtxPreviewFocus(previewMenu);
    else if (open.some(el => el.contains(active))) {
      const el = open[open.length - 1], st = mxStaticEls().find(x => x.el === el);
      const anchor = mxAnchor(el) || (el.classList.contains('sp-menu') ? SP.face : st?.d.anchor && document.querySelector(st.d.anchor));
      try { if (anchor?.isConnected) anchor.focus({ preventScroll: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:130', e); }
    }
  }, true);
  // Open-state edges only: a menu re-styling itself while open isn't "opening".
  const mxWas = new WeakMap();
  function mxIsOpen(el) {
    if (!el.isConnected || el.hidden || el.style.display === 'none') return false;
    if (el.matches(MX_MODAL)) return el.classList.contains('open');
    const st = mxStaticEls().find(x => x.el === el);
    if (st) return st.d.isOpen(el);
    return el.matches(MX_DYN) && mxVisible(el);
  }
  function mxTrack(el, opened) {
    const now = mxIsOpen(el), was = !!mxWas.get(el);
    mxWas.set(el, now);
    if (now && !was) { el._openedEpoch=Date.now(); opened.push(el); }
    return now!==was;
  }
  const MX_WATCH = MX_DYN + ', ' + MX_MODAL + ', #moreMenu, #mixerPanel, #spDevicesMenu, .queue-tools-pop';
  // Keep attribute changes and insertions in one ordered batch. Separate
  // observers could let an earlier static menu close a later dynamic menu
  // when both actions happened in the same event (shortcut/palette chains).
  const MX_WATCH_CLASS_RE = /(?:modal-backdrop|palette-backdrop|slot-popup|deck-ctx-menu|deck-copy-menu|pl-menu|sp-menu|tg-menu|setx-pop|dm-chap-pop|queue-tools-pop)/;
  const MX_WATCH_IDS = new Set(['vodBrowser', 'moreMenu', 'mixerPanel', 'spDevicesMenu']);
  const MX_LEAF_LIST_IDS = new Set(['favChips', 'queueList', 'continueList', 'wlList', 'chips', 'paletteList', 'historyList', 'chatBody']);
  const mxMaybeWatch = (el) => !!(el && (MX_WATCH_IDS.has(el.id) || (typeof el.className === 'string' && MX_WATCH_CLASS_RE.test(el.className))));
  const mxOnMutations = (recs) => {
    const opened = [];let changed=false;
    if (mxStaticCache && mxStaticCache.some(x => !x.el.isConnected)) mxStaticCache = null;
    for (const r of recs) {
      if (r.type === 'attributes') {
        if ((mxWas.has(r.target) || mxMaybeWatch(r.target)) && (mxWas.has(r.target) || r.target.matches(MX_WATCH))) changed=mxTrack(r.target, opened)||changed;
        continue;
      }
      const tCls = r.target && typeof r.target.className === 'string' ? r.target.className : '';
      const inLeafList = r.target && (MX_LEAF_LIST_IDS.has(r.target.id) || tCls.includes('dk-home') || tCls.includes('vb-grid') || tCls.includes('vb-pager') || tCls.includes('vb-picks') || tCls.includes('vb-live') || tCls.includes('vb-results'));
      for (const n of r.removedNodes) {
        if (n.nodeType !== 1 || n.isConnected) continue;
        if(mxWas.get(n))changed=true;mxWas.set(n, false);
        if (!inLeafList && n.childElementCount > 0) n.querySelectorAll(MX_WATCH).forEach(el => {if(mxWas.get(el))changed=true;mxWas.set(el, false);});
      }
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1 || !n.isConnected) continue;
        if (mxMaybeWatch(n) && n.matches(MX_WATCH)) changed=mxTrack(n, opened)||changed;
        if (!inLeafList && n.childElementCount > 0) n.querySelectorAll(MX_WATCH).forEach(el => {changed=mxTrack(el, opened)||changed;});
      }
    }
    const last = opened.filter(el => mxIsOpen(el)).pop();
    if (last) mxOpened(last.matches(MX_MODAL) ? null : last);
    if(changed)mxDragRegionSync();
  };
  document.querySelectorAll(MX_WATCH).forEach(el => mxWas.set(el, mxIsOpen(el)));
  deckBodyObserve(mxOnMutations, { attributes: ['class', 'style', 'hidden'] });
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      menusOpen: () => mxOpenList().map(el => el.id || el.className),
      menusCloseAll: () => deckMenusCloseOthers(null),
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('172-menu-exclusive:177', e); }
