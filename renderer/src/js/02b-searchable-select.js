  // ═══ Searchable dropdowns ═══
  // A native <select> cannot host a search field, and long lists are
  // unusable without one: the AI model catalog alone runs to hundreds of
  // entries. This puts a compact search field in front of a select and
  // filters its options in place — the native control keeps its own keyboard
  // behaviour, its value and every existing change handler.
  // The field only appears when the list is long enough to need it, so short
  // dropdowns look exactly as before.
  const DECK_SELECT_SEARCH = new WeakMap();
  function deckSearchSelect(select, options = {}) {
    if (!select || select.tagName !== 'SELECT') return null;
    let state = DECK_SELECT_SEARCH.get(select);
    if (!state) {
      const wrap = document.createElement('span');
      wrap.className = 'deck-select-search-wrap';
      const input = document.createElement('input');
      input.type = 'search';
      input.className = 'deck-select-search';
      input.autocomplete = 'off';
      input.spellcheck = false;
      const count = document.createElement('span');
      count.className = 'deck-select-search-count';
      count.setAttribute('role', 'status');
      count.setAttribute('aria-live', 'polite');
      wrap.append(input, count);
      if (select.parentNode) select.parentNode.insertBefore(wrap, select);
      state = { wrap, input, count, min: 12, label: 'Search this list', first: null };
      DECK_SELECT_SEARCH.set(select, state);
      input.addEventListener('input', () => deckSearchSelectApply(select));
      input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') { event.preventDefault(); select.focus(); return; }
        if (event.key === 'Escape') {
          if (!input.value) return;
          event.preventDefault();
          input.value = '';
          deckSearchSelectApply(select);
          return;
        }
        if (event.key === 'Enter') {
          // Take the first option the filter matched.
          event.preventDefault();
          event.stopPropagation();
          const first = state.first;
          if (!first || first.value === select.value) return;
          select.value = first.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    }
    if (options.min) state.min = Math.max(2, options.min);
    if (options.label) state.label = options.label;
    if (options.placeholder) state.input.placeholder = options.placeholder;
    deckSearchSelectApply(select);
    return state;
  }
  // Re-run the filter after the option list was rebuilt.
  function deckSearchSelectRefresh(select) {
    if (select && DECK_SELECT_SEARCH.has(select)) deckSearchSelectApply(select);
  }
  function deckSearchSelectApply(select) {
    const state = DECK_SELECT_SEARCH.get(select);
    if (!state) return;
    const options = Array.from(select.options);
    const total = options.length;
    const needle = String(state.input.value || '').trim().toLowerCase();
    const searchable = total >= state.min;
    state.wrap.hidden = !searchable;
    if (!searchable) {
      options.forEach(option => { option.hidden = false; option.style.display = ''; });
      state.count.textContent = '';
      state.first = null;
      state.input.setAttribute('aria-label', state.label);
      return;
    }
    let shown = 0;
    state.first = null;
    options.forEach((option) => {
      const text = String(option.textContent || '').toLowerCase();
      const value = String(option.value || '').toLowerCase();
      const hit = !needle || text.indexOf(needle) >= 0 || value.indexOf(needle) >= 0;
      if (hit) { shown++; if (!state.first) state.first = option; }
      // The chosen option stays visible, so the select never shows a value
      // that is missing from its own list.
      const keep = hit || option.selected;
      option.hidden = !keep;
      option.style.display = keep ? '' : 'none';
    });
    state.count.textContent = needle ? (shown ? shown + ' of ' + total : 'No match') : '';
    state.input.setAttribute('aria-label', state.label + (needle ? ' (' + shown + ' of ' + total + ' shown)' : ''));
    state.input.title = needle ? shown + ' of ' + total + ' options match' : '';
  }
