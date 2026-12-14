'use strict';
// qBittorrent supplies per-file progress, not per-file completion dates.
// Date observed incomplete -> complete transitions; never invent old dates.
const fs = require('fs'), path = require('path'), U = require('./torrent-utils');
function create({ file, now = Date.now, onError = () => {} }) {
  let torrents;
  const validDate = v => Number.isFinite(v) && v >= 946684800000 && v <= now() + 300000 ? Math.trunc(v) : null;
  function load() {
    if (torrents) return;
    torrents = Object.create(null);
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
      for (const [key, files] of Object.entries(saved.torrents || {}).slice(-2000)) {
        const hash = U.hashOf(key); if (!hash || !files || typeof files !== 'object') continue;
        const entries = Object.create(null);
        for (const [id, f] of Object.entries(files).slice(0, 10000)) {
          const index = Number(id);
          if (!Number.isInteger(index) || index < 0 || !f || typeof f.name !== 'string') continue;
          // The first read after restarting establishes a new baseline:
          // completion may have happened at any time while Deck was closed.
          entries[index] = { index, name: f.name.slice(0, 2000), size: Number.isFinite(f.size) && f.size >= 0 ? f.size : null, selected: f.selected === true, complete: f.complete === true, downloadedAt: validDate(f.downloadedAt), firstDownloadedAt: validDate(f.firstDownloadedAt), uncertain: true };
        }
        torrents[hash] = entries;
      }
    } catch (e) { if (e.code !== 'ENOENT') onError('Torrent file history could not be read.'); }
  }
  function save() {
    try {
      const target = file(); fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target + '.tmp', JSON.stringify({ version: 1, torrents })); fs.renameSync(target + '.tmp', target);
    } catch (_) { onError('Torrent file history could not be saved.'); }
  }
  function observe(key, files, { checking = false } = {}) {
    load(); const hash = U.hashOf(key); if (!hash || !Array.isArray(files) || !files.length) return;
    const entries = torrents[hash] || Object.create(null); let changed = false;
    for (const [position, f] of files.slice(0, 10000).entries()) {
      const index = f.index ?? position;
      if (!Number.isInteger(index) || index < 0 || typeof f.name !== 'string') continue;
      const old = entries[index], selected = f.priority == null || Number(f.priority) > 0;
      if (!selected && !old) continue;
      const complete = selected && (Number(f.progress) >= 1 || f.is_seed === true);
      const size = Number.isFinite(f.size) && f.size >= 0 ? f.size : null;
      const sameFile = old && (old.size === size || old.size == null || size == null);
      let downloadedAt = sameFile ? old.downloadedAt : null, firstDownloadedAt = sameFile ? old.firstDownloadedAt : null;
      if (complete && !checking && sameFile && old.selected && !old.complete && !old.uncertain) { downloadedAt = now(); firstDownloadedAt = firstDownloadedAt || downloadedAt; }
      const entry = { index, name: f.name.slice(0, 2000), size, selected, complete, downloadedAt, firstDownloadedAt, uncertain: !!checking };
      if (JSON.stringify(old) !== JSON.stringify(entry)) { entries[index] = entry; changed = true; }
    }
    if (!changed) return;
    torrents[hash] = entries;
    const keys = Object.keys(torrents); if (keys.length > 2000) keys.slice(0, keys.length - 2000).forEach(k => delete torrents[k]);
    save();
  }
  function snapshot(key) { load(); return Object.values(torrents[U.hashOf(key)] || {}).map(f => ({ ...f })); }
  function decorate(key, files) {
    const recorded = new Map(snapshot(key).map(f => [f.index, f]));
    return files.map((f, i) => { const r = recorded.get(f.index ?? i); return { ...f, downloadedAt: r?.downloadedAt || null, firstDownloadedAt: r?.firstDownloadedAt || null }; });
  }
  return { observe, snapshot, decorate, has(key) { load(); return !!torrents[U.hashOf(key)]; } };
}
module.exports = { create };
