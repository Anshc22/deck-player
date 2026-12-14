'use strict';
const writes = require('./async-writes');
// Persistent torrent library: everything Deck ever added, even after qBittorrent
// removal. Separate from history (which tracks dates only) — this keeps the
// display facts: name, size, source, location and last known status.
const fs = require('fs'), path = require('path'), U = require('./torrent-utils');
const HASH = /^(?:[a-f\d]{40}|[a-f\d]{64})$/i;
function create({ file, now = Date.now, onError = () => {} }) {
  let entries = null;
  function load() {
    if (entries) return entries;
    entries = Object.create(null);
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
      for (const [key, v] of Object.entries(saved.entries || {})) {
        const hash = U.hashOf(key); if (!hash || !v || typeof v !== 'object') continue;
        entries[hash] = {
          name: String(v.name || '').slice(0, 300),
          size: Number.isFinite(v.size) && v.size >= 0 ? v.size : null,
          source: String(v.source || '').slice(0, 120),
          sourceId: String(v.sourceId || '').slice(0, 120),
          savePath: String(v.savePath || '').slice(0, 1000),
          firstAdded: Number.isFinite(v.firstAdded) ? v.firstAdded : null,
          lastAdded: Number.isFinite(v.lastAdded) ? v.lastAdded : null,
          lastSeen: Number.isFinite(v.lastSeen) ? v.lastSeen : null,
          removedAt: Number.isFinite(v.removedAt) ? v.removedAt : null,
          status: String(v.status || '').slice(0, 40),
        };
      }
    } catch (e) { if (e.code !== 'ENOENT') onError('Torrent library could not be read.'); }
    return entries;
  }
  function save() {
    return writes.write(file(), JSON.stringify({ version: 1, entries })).catch(() => onError('Torrent library could not be saved. Check that Deck can write to its profile folder.'));
  }

  function upsert(hashes, facts = {}) {
    load(); let changed = false;
    for (const key of hashes) {
      const hash = U.hashOf(key); if (!hash) continue;
      const old = entries[hash] || { firstAdded: null, lastAdded: null, lastSeen: null, removedAt: null };
      const e = { ...old };
      if (facts.name) e.name = String(facts.name).slice(0, 300);
      if (facts.size !== undefined) e.size = Number.isFinite(facts.size) && facts.size >= 0 ? facts.size : e.size ?? null;
      if (facts.source) e.source = String(facts.source).slice(0, 120);
      if (facts.sourceId) e.sourceId = String(facts.sourceId).slice(0, 120);
      if (facts.savePath !== undefined) e.savePath = String(facts.savePath || '').slice(0, 1000);
      if (facts.status !== undefined) e.status = String(facts.status || '').slice(0, 40);
      const t = facts.at ?? now();
      if (facts.added) { e.firstAdded = e.firstAdded ? Math.min(e.firstAdded, t) : t; e.lastAdded = e.lastAdded ? Math.max(e.lastAdded, t) : t; e.removedAt = null; }
      if (facts.seen) e.lastSeen = t;
      if (JSON.stringify(e) !== JSON.stringify(old)) changed = true;
      entries[hash] = e;
    }
    if (changed) save();
    return changed;
  }
  // Mark library entries absent from the client as removed (keeps their facts).
  function reconcile(liveHashes) {
    load(); const live = new Set((liveHashes || []).map(h => U.hashOf(h)).filter(Boolean)); let changed = false;
    for (const [hash, e] of Object.entries(entries)) {
      if (!live.has(hash) && !e.removedAt && e.lastAdded) { e.removedAt = now(); changed = true; }
      else if (live.has(hash) && e.removedAt) { e.removedAt = null; e.lastSeen = now(); changed = true; }
    }
    if (changed) save();
  }
  function get(hash) { load(); return entries[U.hashOf(hash)] || null; }
  function list() { load(); return Object.entries(entries).map(([hash, e]) => ({ hash, ...e })); }
  return { upsert, reconcile, get, list, flush: writes.flush };
}
module.exports = { create };
