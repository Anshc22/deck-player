  // ═══ Shared list keyboard nav: arrows move, Enter picks, Delete deletes ═══
  // One implementation for every picker dialog (theme gallery has its own).
  // container: list element. itemSel: row selector. onPick(el), onDelete(el)
  // optional. Controls inside a row keep their own native keyboard actions.
  function deckListKeys(container, o) {
    if (!container || container.dataset.lkWired) return;
    container.dataset.lkWired = '1';
    o = o || {};
    const items = () => Array.from(container.querySelectorAll(o.itemSel || '.lk-row'));
    // Roving tabindex: rows are divs (not natively focusable). First row is
    // the Tab stop; arrows move it. Without this, keydown can never reach us.
    const paintTab = () => {
      try {
        const list = items();
        if (!list.length) return;
        let cur = list.indexOf(document.activeElement);
        if (cur < 0) cur = 0;
        list.forEach((el, k) => { try { el.tabIndex = (k === cur) ? 0 : -1; } catch (e) { if (typeof deckWarn === 'function') deckWarn('115-list-keys:18', e); } });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('115-list-keys:19', e); }
    };
    paintTab();
    container.addEventListener('focusin', paintTab);
    // Re-renders replace rows (losing tabindex): repaint, preserving focus
    // by position when the focused row was rebuilt.
    try {
      let mutT = 0;
      new MutationObserver(() => {
        clearTimeout(mutT);
        mutT = setTimeout(() => {
          try {
            const list = items();
            if (!list.length) return;
            if (!list.some((el) => el.tabIndex === 0)) list[0].tabIndex = 0;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('115-list-keys:34', e); }
        }, 60);
      }).observe(container, { childList: true, subtree: true });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('115-list-keys:37', e); }
    container.addEventListener('keydown', (e) => {
      try {
        const t = e.target, tag = (t && t.tagName) || '';
        const rowTarget = t && t.closest ? t.closest(o.itemSel || '.lk-row') : null;
        const control = t && t.closest ? t.closest('button, a[href], input, textarea, select, [contenteditable="true"]') : null;
        if (control && control !== rowTarget) return;
        const inText = tag === 'INPUT' || tag === 'TEXTAREA' || (t && t.isContentEditable);
        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (inText) return;
          const row = t && t.closest ? t.closest(o.itemSel || '.lk-row') : null;
          if (row && typeof o.onDelete === 'function') { e.preventDefault(); o.onDelete(row); }
          return;
        }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
        if (inText && e.key !== 'Enter') return;
        const list = items();
        if (!list.length) return;
        let at = list.indexOf(document.activeElement);
        if (e.key === 'Enter') {
          const row = (t && t.closest && t.closest(o.itemSel || '.lk-row')) || (at >= 0 ? list[at] : null);
          if (row && typeof o.onPick === 'function' && !inText) { e.preventDefault(); o.onPick(row); }
          return;
        }
        e.preventDefault();
        if (at < 0) at = 0;
        else at = (at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        const el = list[at];
        if (el) {
          el.focus();
          paintTab();
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('115-list-keys:69', err); }
    });
  }
