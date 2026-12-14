  // ═══ UI audit: shared dialog fixes ═══
  // Dialogs come from many builders (msModal, deck26Modal, static HTML,
  // one-offs). Rather than patch each, every .modal-backdrop that opens gets:
  //  · a close × in the top-right corner (most had only a footer button),
  //  · focus moved inside (first field, else the main action, else the ×),
  //  · focus handed back to whatever opened it when it closes.
  const UA_X_SEL = ':scope > .modal-x, .sub-x, .hs-close, .vb-close, [data-modal-x]';
  const UA_DIALOG_SEL = '.modal-backdrop.open, .palette-backdrop.open';
  const UA_FOCUS_SEL = 'button, input:not([type=hidden]), select, textarea, a[href], [tabindex], [contenteditable=true]';
  let uaHeadingId = 0;
  function uaFocusable(bd) {
    return Array.from(bd.querySelectorAll(UA_FOCUS_SEL)).filter(el =>
      el.tabIndex >= 0 && !el.disabled && !el.closest('[inert]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  }
  function uaTopDialog() {
    const top=Array.from(document.querySelectorAll(UA_DIALOG_SEL))
      .filter(el => el.getClientRects().length)
      .map((el, i) => ({ el, i, z: parseInt(getComputedStyle(el).zIndex, 10) || 0 }))
      .sort((a, b) => a.z - b.z || a.i - b.i).pop()?.el || null;
    const inspector=document.getElementById('deckInspector');
    if(top&&inspector?.classList.contains('show')&&inspector.contains(document.activeElement)&&(parseInt(getComputedStyle(inspector).zIndex,10)||0)>(parseInt(getComputedStyle(top).zIndex,10)||0))return null;
    return top;
  }
  function uaOpenDialog(bd) {
    if (!bd || !bd.matches?.('.modal-backdrop, .palette-backdrop')) return null;
    return bd.classList.contains('open') && bd.isConnected ? bd : null;
  }
  // Close the way the dialog itself does, so its own cleanup runs.
  function uaClose(bd) {
    if(bd?.dataset.groupBusy==='true')return;
    try {
      if (bd.id === 'palette') { closePalette(); return; }
      const btn = [...bd.querySelectorAll('.actions button, .ms-foot button')].find(b => /^(close|cancel|done)$/i.test((b.textContent || '').trim()) && !b.disabled);
      if (btn) { btn.click(); return; }
      const escape=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});escape._deckDialogClosing=true;bd.dispatchEvent(escape);
      if (!bd.isConnected || !bd.classList.contains('open')) return;
      if (bd.id === 'fxModal' || bd.id === 'settingsModal' || bd.id === 'askModal' || bd.id === 'spModal') bd.classList.remove('open');
      else bd.remove();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('114-ui-audit:35', e); }
  }
  function uaFocusInto(bd, host) {
    try {
      if (bd.id === 'settingsModal') return;                     // Settings focuses its own sidebar
      const fields = uaFocusable(bd);
      if (fields.includes(document.activeElement)) return;
      const f = fields.find(el => el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select'))
        || fields.find(el => el.matches('.actions button.primary'))
        || fields.find(el => el.matches('.modal-x')) || fields[0];
      if (f) f.focus({ preventScroll: true });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('114-ui-audit:46', e); }
  }
  const UA_RET = new WeakMap();
  function uaEnhance(bd) {
    if (!uaOpenDialog(bd)) return;
    const modal = bd.querySelector(':scope > .modal, :scope > .set-shell, :scope > .palette');
    if (!modal) return;
    const host = bd.id === 'settingsModal' ? (bd.querySelector('.set-shell') || modal) : modal;
    host.setAttribute('role', 'dialog');
    host.setAttribute('aria-modal', 'true');
    const heading = host.querySelector('h2, h1, h3');
    if (heading) {
      if (!heading.id) heading.id = 'ua-heading-' + (++uaHeadingId);
      host.setAttribute('aria-labelledby', heading.id);
    } else if (!host.hasAttribute('aria-label')) host.setAttribute('aria-label', bd.id === 'palette' ? 'Command palette' : 'Dialog');
    if (bd.id !== 'palette' && !host.querySelector(UA_X_SEL) && !host.querySelector(':scope > .modal-x')) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'modal-x';
      x.setAttribute('aria-label', 'Close');
      x.title = 'Close (Esc)';
      x.textContent = '×';
      x.addEventListener('click', (e) => { e.stopPropagation(); uaClose(bd); });
      host.insertBefore(x, host.firstChild);
    }
    // A plain "Close" only dismisses: it is never the orange main action.
    if(typeof deckStickyDialog==='function')deckStickyDialog(bd,host);
    host.querySelectorAll('.actions button.primary').forEach((b) => { if (/^close$/i.test((b.textContent || '').trim())) b.classList.remove('primary'); });
    if (!UA_RET.has(bd)) {
      const prev = document.activeElement;
      UA_RET.set(bd, prev && prev !== document.body ? prev : null);
      setTimeout(() => uaFocusInto(bd, host), 30);
    }
  }
  function uaClosed(bd) {
    if (!UA_RET.has(bd)) return;
    let prev = UA_RET.get(bd);
    UA_RET.delete(bd);
    try {
      // Sidebar entries disappear when opening a dialog. Return to its visible
      // toggle; a pinned opener or an open parent dialog keeps its own focus.
      if (prev && prev.closest('#moreMenu') && !prev.getClientRects().length) prev = document.getElementById('moreBtn');
      const active = document.activeElement;
      const top = uaTopDialog();
      if (prev && prev.isConnected && prev.getClientRects().length && (!top || top.contains(prev)) &&
          (!active || active === document.body || bd.contains(active) || !active.isConnected)) prev.focus({ preventScroll: true });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('114-ui-audit:91', e); }
  }
  try {
    deckBodyObserve((muts) => {
      for (const m of muts) {
        if (m.type === 'attributes') {
          const t = m.target;
          if (!t.matches?.('.modal-backdrop, .palette-backdrop')) continue;
          if (t.classList.contains('open')) uaEnhance(t); else uaClosed(t);
          continue;
        }
        // A dialog that rebuilds its own markup loses the × — put it back.
        if (m.target.classList && (m.target.classList.contains('modal-backdrop') || (m.target.classList.contains('modal') && m.target.parentElement && m.target.parentElement.classList.contains('modal-backdrop')))) {
          const bd = m.target.classList.contains('modal-backdrop') ? m.target : m.target.parentElement;
          if (uaOpenDialog(bd)) uaEnhance(bd);
        }
        m.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.matches('.modal-backdrop, .palette-backdrop')) uaEnhance(n); });
        m.removedNodes.forEach((n) => { if (n.nodeType === 1 && n.matches('.modal-backdrop, .palette-backdrop')) uaClosed(n); });
      }
    }, { attributes: ['class'] });
    document.querySelectorAll(UA_DIALOG_SEL).forEach(uaEnhance);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('114-ui-audit:112', e); }

  // Keep Tab in the top dialog, including dialogs opened from Settings.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
    const bd = uaTopDialog();
    if (!bd) return;
    const fields = uaFocusable(bd);
    const at = fields.indexOf(document.activeElement);
    if (at < 0 || (!e.shiftKey && at === fields.length - 1) || (e.shiftKey && at === 0)) {
      e.preventDefault();
      const target = e.shiftKey ? fields[fields.length - 1] : fields[0];
      if (target) target.focus();
    }
  }, true);

  try {
    Object.assign(window.__deck25, {
      uaClose: (id) => { const bd = document.getElementById(id); if (bd) uaClose(bd); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('114-ui-audit:132', e); }
