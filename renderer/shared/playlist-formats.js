(function(root) {
  'use strict';
  function csvRows(text) {
    const rows = []; let row = [], field = '', quoted = false;
    text = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i <= text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else if (c == null) throw Error('Unclosed CSV quote'); else field += c; }
      else if (c === '"' && !field) quoted = true;
      else if (c === ',' ) { row.push(field); field = ''; }
      else if (c === '\n' || c == null) { row.push(field.replace(/\r$/, '')); if (row.some(x => x.trim())) rows.push(row); row = []; field = ''; }
      else field += c;
    }
    return rows;
  }
  function parse(text, format) {
    const out = []; text = String(text || '').replace(/^\uFEFF/, '');
    if (format === 'csv' || /^\s*(?:"?url"?|"?title"?|"?name"?),/i.test(text)) {
      const rows = csvRows(text), head = (rows[0] || []).map(x => x.trim().toLowerCase());
      const u = head.findIndex(x => /^(url|link|location)$/.test(x)), t = head.findIndex(x => /^(title|label|name)$/.test(x));
      for (const r of rows.slice(u < 0 ? 0 : 1)) out.push({ url: (r[u < 0 ? 0 : u] || '').trim(), label: r[t < 0 ? 1 : t] || '' });
    } else {
      let label = '';
      for (const line of text.split(/\r?\n/)) {
        if (/^#EXTINF:/i.test(line)) { label = line.slice(line.indexOf(',') + 1).trim(); continue; }
        if (!line.trim() || line.trim().startsWith('#')) continue;
        out.push({ url: line.trim(), label }); label = '';
      }
    }
    return out.filter(x => /^(https?:\/\/|file:\/\/\/|[A-Za-z]:[\\/])/i.test(x.url));
  }
  function stringify(items, format) {
    const line = value => String(value || '').replace(/[\r\n]+/g, ' ');
    if (format === 'm3u') return '#EXTM3U\n' + items.map(x => '#EXTINF:-1,' + line(x.label || x.title || x.url) + '\n' + line(x.url)).join('\n') + '\n';
    const cell = value => { let s = String(value || ''); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    return '\uFEFFurl,title\r\n' + items.map(x => [x.url, x.label || x.title || ''].map(cell).join(',')).join('\r\n') + '\r\n';
  }
  const api = { csvRows, parse, stringify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DeckPlaylistFormats = api;
})(typeof window === 'undefined' ? globalThis : window);
