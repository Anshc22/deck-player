  // Sliders and resize gestures must never turn into a slot/list-item drag.
  window.DeckDragControls.install(document);

  // Ordered editor lists share insertion markers, end drops and edge scrolling.
  // Only a drag started in this list can reorder it; URL drops remain available
  // to the caller. Cleanup also runs when a dragged row is replaced on save.
  function deckListReorder(list, { row: selector, key, move, data, scroll = list }) {
    let source = null, y = 0, frame = 0, over = false;
    const rows = () => Array.from(list.querySelectorAll(selector));
    const clearMarks = () => {
      rows().forEach(el => el.classList.remove('order-drop-before', 'order-drop-after'));
    };
    const target = () => rows().filter(el => el !== source && el.getClientRects().length)
      .find(el => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
    const mark = () => {
      clearMarks();
      const before = target();
      if (before) before.classList.add('order-drop-before');
      else rows().filter(el => el !== source).at(-1)?.classList.add('order-drop-after');
    };
    const stop = () => {
      cancelAnimationFrame(frame); frame = 0; over = false;
      source?.classList.remove('order-dragging'); source = null; clearMarks();
      document.removeEventListener('dragend', stop, true);
    };
    const tick = () => {
      frame = 0;
      if (!source || !over || !list.isConnected) { stop(); return; }
      const r = scroll.getBoundingClientRect();
      const edge = Math.min(40, r.height / 4);
      const speed = y < r.top + edge ? -Math.min(14, (r.top + edge - y) / 3)
        : y > r.bottom - edge ? Math.min(14, (y - r.bottom + edge) / 3) : 0;
      if (speed) { scroll.scrollTop += speed; mark(); }
      frame = requestAnimationFrame(tick);
    };
    list.addEventListener('dragstart', e => {
      const el = e.target.closest(selector);
      if (!el || !list.contains(el) || el.draggable !== true) return;
      stop(); source = el;
      e.stopPropagation();
      e.dataTransfer.setData('application/x-deck-list-order', String(key(el)));
      data?.(e.dataTransfer, el);
      e.dataTransfer.effectAllowed = 'copyMove';
      el.classList.add('order-dragging');
      document.addEventListener('dragend', stop, true);
    });
    list.addEventListener('dragover', e => {
      if (!source) return;
      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move';
      y = e.clientY; over = true; mark();
      if (!frame) frame = requestAnimationFrame(tick);
    });
    list.addEventListener('dragleave', e => {
      if (!list.contains(e.relatedTarget)) {
        over = false; cancelAnimationFrame(frame); frame = 0; clearMarks();
      }
    });
    list.addEventListener('drop', e => {
      if (!source) return;
      e.preventDefault(); e.stopImmediatePropagation(); y = e.clientY;
      // Dropping on the source is a no-op, including a one-item list.
      const hit = e.target.closest(selector), from = key(source);
      const before = target(), to = before ? key(before) : null;
      const same = hit === source;
      stop();
      if (!same) move(from, to);
    }, true);
    return { cancel: stop };
  }
