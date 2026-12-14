'use strict';
const crypto = require('crypto');
const U = require('./torrent-utils');
const MAX_BYTES = 10 * 1024 * 1024;
function metadata(bytes) {
  const fail = () => { throw new Error('Invalid torrent file. Use the Magnet button or the magnet link on its Details page.'); };
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) fail();
  let at = 0, nodes = 0, infoBytes;
  function parse(depth = 0) {
    if (depth > 64 || ++nodes > 100000 || at >= bytes.length) fail();
    const token = bytes[at];
    if (token >= 48 && token <= 57) {
      const end = bytes.indexOf(58, at); if (end < 0 || end - at > 9) fail();
      const raw = bytes.toString('ascii', at, end); if (!/^(0|[1-9]\d*)$/.test(raw)) fail();
      const length = Number(raw); at = end + 1; if (at + length > bytes.length) fail();
      const value = bytes.subarray(at, at + length); at += length; return value;
    }
    if (token === 105) {
      const end = bytes.indexOf(101, ++at); if (end < 0 || end - at > 17) fail();
      const raw = bytes.toString('ascii', at, end); if (!/^(0|-?[1-9]\d*)$/.test(raw)) fail();
      const value = Number(raw); if (!Number.isSafeInteger(value)) fail(); at = end + 1; return value;
    }
    if (token !== 100 && token !== 108) fail();
    at++; const value = token === 100 ? new Map() : [];
    while (bytes[at] !== 101) {
      if (token === 108) value.push(parse(depth + 1));
      else {
        const key = parse(depth + 1); if (!Buffer.isBuffer(key)) fail();
        const name = key.toString('latin1'); if (value.has(name)) fail();
        const start = at, item = parse(depth + 1); value.set(name, item);
        if (depth === 0 && name === 'info') infoBytes = bytes.subarray(start, at);
      }
    }
    at++; return value;
  }
  const root = parse(), info = root instanceof Map && root.get('info');
  if (at !== bytes.length || !(info instanceof Map) || !infoBytes || !Buffer.isBuffer(info.get('name')) || !info.get('name').length) fail();
  const pieceLength = info.get('piece length'), pieces = info.get('pieces'), v2 = info.get('meta version') === 2;
  if (!Number.isSafeInteger(pieceLength) || pieceLength <= 0 || (!Buffer.isBuffer(pieces) && !v2)) fail();
  const validLength = n => Number.isSafeInteger(n) && n >= 0;
  if (Buffer.isBuffer(pieces)) {
    let length = info.get('length');
    if (info.has('files')) {
      const files = info.get('files'); if (!Array.isArray(files) || !files.length || info.has('length')) fail();
      length = 0;
      for (const file of files) {
        if (!(file instanceof Map) || !validLength(file.get('length')) || !Array.isArray(file.get('path')) || !file.get('path').length || file.get('path').some(p => !Buffer.isBuffer(p) || !p.length)) fail();
        length += file.get('length');
      }
    }
    if (!validLength(length) || pieces.length !== Math.ceil(length / pieceLength) * 20) fail();
  }
  if (v2) {
    if (pieceLength < 16384 || !Number.isInteger(Math.log2(pieceLength)) || !(info.get('file tree') instanceof Map)) fail();
    let leaves = 0;
    function tree(node) {
      if (!(node instanceof Map) || !node.size) fail();
      for (const [name, value] of node) {
        if (name === '') {
          if (!(value instanceof Map) || !validLength(value.get('length')) || value.get('length') > 0 && (!Buffer.isBuffer(value.get('pieces root')) || value.get('pieces root').length !== 32)) fail();
          leaves++;
        } else tree(value);
      }
    }
    tree(info.get('file tree')); if (!leaves) fail();
  }
  const hashes = [];
  if (Buffer.isBuffer(pieces)) hashes.push(crypto.createHash('sha1').update(infoBytes).digest('hex'));
  if (v2) hashes.push(crypto.createHash('sha256').update(infoBytes).digest('hex'));
  // File list for previews before adding (capped; totals cover every file).
  const files = [], name = info.get('name').toString('utf8'); let total = 0, count = 0;
  const push = (filePath, length) => { count++; total += length; if (files.length < 5000) files.push({ path: filePath, size: length }); };
  if (info.has('files')) for (const f of info.get('files')) push(f.get('path').map(p => p.toString('utf8')).join('/'), f.get('length'));
  else if (Number.isSafeInteger(info.get('length'))) push(name, info.get('length'));
  else if (v2) (function walk(node, prefix) { for (const [key, value] of node) { if (key === '') push(prefix, value.get('length')); else { const seg = Buffer.from(key, 'latin1').toString('utf8'); walk(value, prefix ? prefix + '/' + seg : seg); } } })(info.get('file tree'), '');
  return { hashes, hash: hashes[0], name, files, total, count };
}
function magnets(text) {
  if (typeof text !== 'string' || text.length > 1600000) throw new Error('Paste up to 100 magnet links, one per line.');
  const lines = text.trim().split(/\r?\n|\s+(?=magnet:\?)/i).map(s => s.trim()).filter(Boolean);
  if (!lines.length || lines.length > 100) throw new Error('Paste up to 100 magnet links, one per line.');
  const unique = new Map();
  lines.forEach((line, index) => {
    const m = U.magnet(line); if (!m) throw new Error('Magnet link ' + (index + 1) + ' is invalid. No torrents were added.');
    unique.set(m.hash, m.url);
  });
  return [...unique.values()];
}
async function batch(items, add, options = {}) {
  if (!Array.isArray(items) || !items.length || items.length > 100) throw new Error('Choose between 1 and 100 torrents.');
  const unique = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object') throw new Error('Invalid torrent selection.');
    const m = item.magnet && U.magnet(item.magnet);
    if (item.magnet && !m || !item.id && !item.file && !m) throw new Error('Invalid magnet link. No torrents were added.');
    const fileKey = item.file ? (process.platform === 'win32' ? String(item.file).toLowerCase() : String(item.file)) : '';
    const key = item.id || fileKey || m.hash; unique.set(key, item);
  }
  const results = [];
  for (const item of unique.values()) {
    try { results.push({ item, ...await add({ ...item, ...options }) }); }
    catch (e) { results.push({ item, ok: false, error: U.errorText(e) }); }
  }
  return { ok: true, results, added: results.filter(r => r.ok && !r.duplicate).length, duplicates: results.filter(r => r.ok && r.duplicate).length, failed: results.filter(r => !r.ok).length };
}
module.exports = { metadata, magnets, batch, MAX_BYTES };
