'use strict';
const writes = require('./async-writes');
const fs = require('fs'), path = require('path'), U = require('./torrent-utils');
function create({ file, now = Date.now, onError = () => {} }) {
  let entries;
  const date = value => Number.isFinite(value) && value >= 946684800000 && value <= now() + 300000 ? Math.trunc(value) : null;
  function load() {
    if (entries) return; entries = Object.create(null);
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
      for (const [key, value] of Object.entries(saved.entries || {})) {
        const hash = U.hashOf(key); if (!hash || !value || typeof value !== 'object') continue;
        entries[hash] = { firstAdded: date(value.firstAdded), lastAdded: date(value.lastAdded), firstSeen: date(value.firstSeen) || now(), ...(date(value.completedAt) ? { completedAt: date(value.completedAt) } : {}) };
      }
    } catch (error) { if (error.code !== 'ENOENT') onError('Torrent history could not be read.'); }
  }
  function save() {
    return writes.write(file(), JSON.stringify({ version: 1, entries })).catch(() => onError('Torrent history could not be saved. Check that Deck can write to its profile folder.'));
  }

  function remember(hashes, time) {
    load(); let changed = false; const added = date(time);
    for (const key of hashes) {
      const hash = U.hashOf(key); if (!hash) continue;
      const old = entries[hash], previousFirst = old?.firstAdded, previousLast = old?.lastAdded, entry = old || { firstAdded: null, lastAdded: null, firstSeen: now() };
      if (added) { entry.firstAdded = entry.firstAdded ? Math.min(entry.firstAdded, added) : added; entry.lastAdded = entry.lastAdded ? Math.max(entry.lastAdded, added) : added; }
      if (!old || previousFirst !== entry.firstAdded || previousLast !== entry.lastAdded) changed = true;
      entries[hash] = entry;
    }
    return changed;
  }
  function observe(torrents) {
    let changed = false;
    for (const t of torrents) {
      const hashes = [t.hash, t.infohash_v1, t.infohash_v2];
      changed = remember(hashes, Number(t.added_on) > 0 ? Number(t.added_on) * 1000 : null) || changed;
      const completed = Number(t.progress) >= 1 && date(Number(t.completion_on) * 1000);
      if (completed) for (const key of hashes) {
        const hash = U.hashOf(key), e = hash && entries[hash];
        if (e && (!e.completedAt || e.completedAt < completed)) { e.completedAt = completed; changed = true; }
      }
    }
    if (changed) save();
  }
  return {
    flush: writes.flush,
    observe,
    added(hashes) { if (remember(hashes, now())) save(); },
    snapshot() { load(); return Object.fromEntries(Object.entries(entries).map(([hash, entry]) => [hash, { ...entry }])); }
  };
}
module.exports = { create };
