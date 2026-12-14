(function (root) {
  'use strict';
  function create() {
    let anchor = null;
    return {
      reset() { anchor = null; },
      apply(keys, selected, key, checked, shift, max = Infinity) {
        const ordered = [...new Set(keys)], end = ordered.indexOf(key), start = ordered.indexOf(anchor);
        const next = new Set(selected), changed = []; let limited = false;
        if (end < 0) return { selected: next, changed, limited };
        const range = shift && start >= 0 ? ordered.slice(Math.min(start, end), Math.max(start, end) + 1) : [key];
        if (!shift || start < 0) anchor = key;
        for (const id of range) {
          if (checked && !next.has(id)) { if (next.size >= max) { limited = true; continue; } next.add(id); changed.push(id); }
          else if (!checked && next.delete(id)) changed.push(id);
        }
        return { selected: next, changed, limited };
      }
    };
  }
  const ranges = new WeakMap();
  const visible = node => {const owner=root.DeckWindowedList?.owner(node);return !node.disabled&&!node.closest('[hidden], [inert], .lg-hidden')&&(owner?owner.getClientRects().length>0:node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden');};
  function rangeFor(owner) { if (!ranges.has(owner)) ranges.set(owner, create()); return ranges.get(owner); }
  function toggleMap(owner, selector, map, event, node, itemOf, keyOf = n => n.dataset.u) {
    const nodes = (root.DeckWindowedList?.query(owner,selector)||[...owner.querySelectorAll(selector)]).filter(visible), key = keyOf(node);
    const next = rangeFor(owner).apply(nodes.map(keyOf), new Set(map.keys()), key, !map.has(key), event.shiftKey).selected;
    for (const id of [...map.keys()]) if (!next.has(id)) map.delete(id);
    // Accepts a Map (key → item) or a Set of keys.
    for (const id of next) if (!map.has(id)) { if (map instanceof Map) map.set(id, itemOf(id) || { url: id }); else map.add(id); }
    for (const row of nodes) { const checked = map.has(keyOf(row)); row.classList.toggle('on', checked); row.setAttribute('aria-selected', String(checked)); }
    return next;
  }
  function bindCheckboxes(owner, { selector, key, get, set, paint }) {
    const range = create();
    let lastOrder = '';
    owner.addEventListener('click', event => {
      const box = event.target.closest(selector); if (!box || !visible(box)) return;
      const nodes = (root.DeckWindowedList?.query(owner,selector)||[...owner.querySelectorAll(selector)]).filter(visible), checked = box.checked;
      const keys = nodes.map(key);
      const orderSig = keys.join('\x00');
      if (lastOrder && orderSig !== lastOrder) range.reset();
      lastOrder = orderSig;
      const next = range.apply(keys, get(), key(box), checked, event.shiftKey).selected;
      set(next); for (const node of nodes) node.checked = next.has(key(node));
      if (paint) paint(box); box.checked = next.has(key(box));
    }, true);
    return range;
  }
  const api = { create, visible, toggleMap, bindCheckboxes, reset: owner => ranges.get(owner)?.reset() };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DeckRangeSelection = api;
})(typeof window === 'undefined' ? globalThis : window);
