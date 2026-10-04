  // ═══ UI audit: shared dialog fixes ═══
  // Dialogs come from many builders (msModal, deck26Modal, static HTML,
  // one-offs). Rather than patch each, every .modal-backdrop that opens gets:
  //  · a close × in the top-right corner (most had only a footer button),
  //  · focus moved inside (first field, else the main action, else the ×),
  //  · focus handed back to whatever opened it when it closes.
  const UA_X_SEL = ':scope > .modal-x, .sub-x, .hs-close, .vb-close, [data-modal-x]';
  function uaOpenDialog(bd) {
    if (!bd || !bd.classList || !bd.classList.contains('modal-backdrop')) return null;
    return bd.classList.contains('open') && bd.isConnected ? bd : null;
  }
  // Close the way the dialog itself does, so its own cleanup runs.
  function uaClose(bd) {
    try {
      const btn = [...bd.querySelectorAll('.actions button, .ms-foot button')].find(b => /^(close|cancel|done)$/i.test((b.textContent || '').trim()) && !b.disabled);
      if (btn) { btn.click(); return; }
      bd.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      if (!bd.isConnected || !bd.classList.contains('open')) return;
      if (bd.id === 'fxModal' || bd.id === 'settingsModal' || bd.id === 'askModal' || bd.id === 'spModal') bd.classList.remove('open');
      else bd.remove();
    } catch (e) {}
  }
  function uaFocusInto(bd, host) {
    try {
      if (bd.id === 'settingsModal') return;                     // Settings focuses its own sidebar
      if (bd.contains(document.activeElement)) return;
      const f = host.querySelector('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled])')
        || host.querySelector('.actions button.primary:not([disabled])')
        || host.querySelector(':scope > .modal-x');
      if (f && f.offsetParent !== null) f.focus({ preventScroll: true });
    } catch (e) {}
  }
  const UA_RET = new WeakMap();
  function uaEnhance(bd) {
    if (!uaOpenDialog(bd)) return;
    const modal = bd.querySelector(':scope > .modal, :scope > .set-shell');
    if (!modal) return;
    const host = bd.id === 'settingsModal' ? (bd.querySelector('.set-shell') || modal) : modal;
    if (!host.querySelector(UA_X_SEL) && !host.querySelector(':scope > .modal-x')) {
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
    host.querySelectorAll('.actions button.primary').forEach((b) => { if (/^close$/i.test((b.textContent || '').trim())) b.classList.remove('primary'); });
    if (!UA_RET.has(bd)) {
      const prev = document.activeElement;
      UA_RET.set(bd, prev && prev !== document.body ? prev : null);
      setTimeout(() => uaFocusInto(bd, host), 30);
    }
  }
  function uaClosed(bd) {
    if (!UA_RET.has(bd)) return;
    const prev = UA_RET.get(bd);
    UA_RET.delete(bd);
    try {
      if (prev && prev.isConnected && !document.querySelector('.modal-backdrop.open') && (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected)) prev.focus({ preventScroll: true });
    } catch (e) {}
  }
  try {
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'attributes') {
          const t = m.target;
          if (!t.classList || !t.classList.contains('modal-backdrop')) continue;
          if (t.classList.contains('open')) uaEnhance(t); else uaClosed(t);
          continue;
        }
        // A dialog that rebuilds its own markup loses the × — put it back.
        if (m.target.classList && (m.target.classList.contains('modal-backdrop') || (m.target.classList.contains('modal') && m.target.parentElement && m.target.parentElement.classList.contains('modal-backdrop')))) {
          const bd = m.target.classList.contains('modal-backdrop') ? m.target : m.target.parentElement;
          if (uaOpenDialog(bd)) uaEnhance(bd);
        }
        m.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.classList.contains('modal-backdrop')) uaEnhance(n); });
        m.removedNodes.forEach((n) => { if (n.nodeType === 1 && n.classList && n.classList.contains('modal-backdrop')) uaClosed(n); });
      }
    }).observe(document.body, { childList: true, attributes: true, attributeFilter: ['class'], subtree: true });
    document.querySelectorAll('.modal-backdrop.open').forEach(uaEnhance);
  } catch (e) {}

  try {
    Object.assign(window.__deck25, {
      uaClose: (id) => { const bd = document.getElementById(id); if (bd) uaClose(bd); }
    });
  } catch (e) {}
