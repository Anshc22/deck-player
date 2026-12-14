(function(root) {
  'use strict';
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const validItem = value => record(value) && typeof value.url === 'string' && !!value.url.trim();
  function item(value) {
    const result = { ...value, url: value.url.trim() };
    if (result.label != null && typeof result.label !== 'string') result.label = result.url;
    return result;
  }
  function items(value) { return Array.isArray(value) ? value.filter(validItem).map(item) : []; }
  function playlists(value) {
    const result = Object.create(null);
    if (record(value)) for (const [name, list] of Object.entries(value)) {
      if (Array.isArray(list)) result[name] = items(list);
    }
    return result;
  }
  function queue(value) {
    const source = Array.isArray(value) ? value : (record(value) && Array.isArray(value.items) ? value.items : []);
    const selected = Array.isArray(value) ? 0 : (Number.isInteger(value?.index) ? value.index : 0);
    const list = [], positions = [];
    source.forEach((entry, index) => { if (validItem(entry)) { list.push(item(entry)); positions.push(index); } });
    // Keep the selected item when invalid preceding entries are discarded.
    let index = positions.indexOf(selected);
    if (index < 0) index = selected < 0 ? -1 : Math.min(positions.filter(pos => pos < selected).length, Math.max(0, list.length - 1));
    return { items: list, index };
  }
  const api = { items, playlists, queue };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckLibraryData = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
