// Media sources for the renderer: local folders / network shares (files are
// streamed to the page over the local server with Range support, so they play
// in the normal native player with seek + the audio mixer), DLNA / UPnP media
// servers (SSDP discovery + ContentDirectory browse), and podcast feeds.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dgram = require('dgram');
const { isPublicHostResolved, isPrivateLanIp, safePublicFetch, readBoundedText } = require('./link-check');
const discoveredDlnaHosts = new Set();

const VIDEO_EXT = ['.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.ts', '.m2ts', '.mpg', '.mpeg', '.wmv', '.flv', '.ogv', '.3gp', '.mts', '.vob'];
const AUDIO_EXT = ['.mp3', '.m4a', '.m4b', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wav', '.wma', '.ac3', '.dts', '.mka', '.eac3'];
const MIME = {
  '.pdf': 'application/pdf', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo', '.ts': 'video/mp2t', '.m2ts': 'video/mp2t', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg',
  '.wmv': 'video/x-ms-wmv', '.flv': 'video/x-flv', '.ogv': 'video/ogg', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.m4b': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.wma': 'audio/x-ms-wma',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const tokens = new Map();   // token -> absolute path (in memory only)
const byPath = new Map();   // absolute path -> token
const origins = new Map();  // token -> the file it stands for (converted copies point back at the original)
const TOKEN_CAP = 10000;
function tokenEvict() {
  while (tokens.size > TOKEN_CAP) {
    const first = tokens.entries().next().value;
    if (!first) break;
    tokens.delete(first[0]); byPath.delete(first[1]); origins.delete(first[0]);
  }
}
function tokenFor(p) {
  let t = byPath.get(p);
  if (t) { // refresh LRU order on hit
    tokens.delete(t); tokens.set(t, p); byPath.delete(p); byPath.set(p, t);
    return t;
  }
  t = crypto.randomBytes(9).toString('hex'); byPath.set(p, t); tokens.set(t, p);
  tokenEvict();
  return t;
}
function natural(a, b) { return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }); }
const kindOf = (p) => { const e = path.extname(p).toLowerCase(); return VIDEO_EXT.includes(e) ? 'video' : AUDIO_EXT.includes(e) ? 'audio' : null; };

// Range-capable file route: /__media/<token>/<name>
function handleHttp(req, res, u) {
  if (u.pathname.indexOf('/__media/') !== 0) return false;
  const parts = u.pathname.split('/');
  const tok = parts[2];
  const file = tokens.get(tok);
  if (!file) { res.writeHead(404); res.end('Unknown media'); return true; }
  // Refresh LRU recency on hit so actively playing/seeking videos are never evicted by folder-scan bursts.
  tokens.delete(tok); tokens.set(tok, file);
  if (byPath.get(file) === tok) { byPath.delete(file); byPath.set(file, tok); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Gone'); return; }
    // A still-growing conversion prefix (out.mkv.part) is the MKV it is
    // becoming: sniff the type without the .part suffix so <video> plays it.
    // stat runs per request, so a growing file's new bytes show up on the
    // next Range request; a start past the bytes written so far is 416, and
    // the renderer never seeks there (it clamps to the converted duration).
    const base = file.endsWith('.part') ? file.slice(0, -5) : file;
    const ext = path.extname(base).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (ext === '.svg') head['Content-Security-Policy'] = "default-src 'none'; sandbox";
    let start = 0, end = st.size - 1, code = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (m && (m[1] || m[2])) {
      if (m[1] === '') { start = Math.max(0, st.size - parseInt(m[2], 10)); }
      else { start = parseInt(m[1], 10); if (m[2]) end = Math.min(end, parseInt(m[2], 10)); }
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return; }
      code = 206;
      head['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
    }
    head['Content-Length'] = end - start + 1;
    res.writeHead(code, head);
    if (req.method === 'HEAD' || st.size === 0) { res.end(); return; }
    const rs = fs.createReadStream(file, { start, end });
    rs.on('error', () => { try { res.destroy(); } catch (_) {} });
    res.on('close', () => { try { rs.destroy(); } catch (_) {} });
    rs.pipe(res);
  });
  return true;
}

function scan(root, depth, limit) {
  const out = [];
  const walk = (dir, rel, d) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    ents.sort((a, b) => natural(a.name, b.name));
    for (const e of ents) {
      if (out.length >= limit) return;
      if (e.name.charAt(0) === '.' || /^(\$RECYCLE\.BIN|System Volume Information)$/i.test(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (d < depth) walk(full, rel ? rel + '/' + e.name : e.name, d + 1); continue; }
      const kind = kindOf(e.name);
      if (!kind) continue;
      let st = null;
      try { st = fs.statSync(full); } catch (_) { continue; }
      out.push({ path: full, name: e.name, rel: rel ? rel + '/' + e.name : e.name, size: st.size, mtime: Math.round(st.mtimeMs), kind });
    }
  };
  walk(root, '', 0);
  return out;
}
function findCover(dir) {
  try {
    const names = fs.readdirSync(dir);
    const hit = names.find(n => /^(cover|folder|front|album|poster)\.(jpe?g|png|webp)$/i.test(n));
    return hit ? path.join(dir, hit) : null;
  } catch (_) { return null; }
}

// ——— DLNA / UPnP ———
function ssdpDiscover(ms) {
  return new Promise((resolve) => {
    const found = new Map();
    let sock = null;
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch (_) { resolve([]); return; }
    const msg = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:MediaServer:1\r\n\r\n');
    sock.on('message', (buf) => {
      const t = buf.toString();
      const loc = (t.match(/^location:\s*(.+)$/im) || [])[1];
      const usn = (t.match(/^usn:\s*(.+)$/im) || [])[1];
      if (loc) found.set(loc.trim(), (usn || loc).trim());
    });
    sock.on('error', () => {});
    try { sock.bind(0, () => { try { sock.send(msg, 1900, '239.255.255.250'); setTimeout(() => { try { sock.send(msg, 1900, '239.255.255.250'); } catch (_) {} }, 400); } catch (_) {} }); } catch (_) {}
    setTimeout(() => { try { sock.close(); } catch (_) {} resolve(Array.from(found.entries()).map(([location, usn]) => ({ location, usn }))); }, ms);
  });
}
const tag = (xml, name) => { const m = new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i').exec(xml); return m ? m[1].trim() : ''; };
const unesc = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function isAllowedDlnaUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (discoveredDlnaHosts.has(h)) return true;
    return isPrivateLanIp(h);
  } catch (_) { return false; }
}
async function dlnaDescribe(dev) {
  try {
    const base = new URL(dev.location);
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;
    if (!isPrivateLanIp(base.hostname)) return null;
    discoveredDlnaHosts.add(base.hostname.toLowerCase().replace(/^\[|\]$/g, ''));
    const res = await fetch(dev.location, { headers: { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(4000) });
    if (!res.ok) { try { await res.body?.cancel?.(); } catch (_) {} return null; }
    const xml = await readBoundedText(res, 4 * 1024 * 1024);
    const svc = /<service>[\s\S]*?ContentDirectory[\s\S]*?<\/service>/i.exec(xml);
    if (!svc) return null;
    const ctl = tag(svc[0], 'controlURL');
    if (!ctl) return null;
    const controlUrl = new URL(ctl, base).toString();
    if (!isAllowedDlnaUrl(controlUrl)) return null;
    return { name: unesc(tag(xml, 'friendlyName')) || dev.usn, control: controlUrl, location: dev.location, model: unesc(tag(xml, 'modelName')) };
  } catch (_) { return null; }
}
async function dlnaBrowse(control, id, start, count) {
  if (!isAllowedDlnaUrl(control)) throw new Error('blocked DLNA control host');
  const body = '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>' +
    '<u:Browse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><ObjectID>' + String(id).replace(/[<>&]/g, '') + '</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter><StartingIndex>' + (start | 0) + '</StartingIndex><RequestedCount>' + (count || 200) + '</RequestedCount><SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>';
  const res = await fetch(control, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"', 'User-Agent': UA }, body, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (!res.ok) { try { await res.body?.cancel?.(); } catch (_) {} throw new Error('HTTP ' + res.status); }
  const xml = await readBoundedText(res, 8 * 1024 * 1024);
  const didl = unesc(tag(xml, 'Result'));
  const total = parseInt(tag(xml, 'TotalMatches'), 10) || 0;
  const containers = [], items = [];
  (didl.match(/<container\b[\s\S]*?<\/container>/gi) || []).forEach((c) => {
    const cid = (c.match(/\bid="([^"]*)"/i) || [])[1];
    containers.push({ id: unesc(cid), title: unesc(tag(c, 'dc:title')), count: parseInt((c.match(/childCount="(\d+)"/i) || [])[1], 10) || null });
  });
  (didl.match(/<item\b[\s\S]*?<\/item>/gi) || []).forEach((it) => {
    const res1 = (it.match(/<res\b[^>]*>[^<]+<\/res>/gi) || []).map((r) => ({ url: unesc(r.replace(/<[^>]+>/g, '')), proto: (r.match(/protocolInfo="([^"]*)"/i) || [])[1] || '', size: parseInt((r.match(/\bsize="(\d+)"/i) || [])[1], 10) || null, dur: (r.match(/duration="([^"]*)"/i) || [])[1] || '' }))
      .filter(r => /^http/i.test(r.url));
    const pick = res1.find(r => /video|audio/i.test(r.proto) && !/DLNA\.ORG_CI=1/.test(r.proto)) || res1[0];
    if (!pick) return;
    const cls = tag(it, 'upnp:class');
    const mime = (pick.proto.split(':')[2] || '').toLowerCase();
    if (!/^(video|audio)\//.test(mime) && !/object\.item\.(video|audio)/i.test(cls)) return;
    const hms = /^(\d+):(\d+):(\d+)/.exec(pick.dur);
    items.push({ id: unesc((it.match(/\bid="([^"]*)"/i) || [])[1]), title: unesc(tag(it, 'dc:title')), url: pick.url, mime, audio: /audio/i.test(mime) || /audio/i.test(cls), size: pick.size, dur: hms ? (+hms[1]) * 3600 + (+hms[2]) * 60 + (+hms[3]) : null, art: unesc(tag(it, 'upnp:albumArtURI')) || '' });
  });
  return { containers, items, total };
}

function register(ipcMain, electron, getWin, getPort, resolveTarget) {
  const { dialog } = electron;
  ipcMain.handle('media-register', (_e, p) => {
    try {
      const file = resolveTarget ? resolveTarget(p) : path.resolve(String(p || '').replace(/^file:\/\/\/?/i, '').replace(/%20/g, ' '));
      const st = fs.statSync(file);
      if (!st.isFile()) return { ok: false, error: 'not a file' };
      const kind = kindOf(file);
      if (!kind && !MIME[path.extname(file).toLowerCase()]) return { ok: false, error: 'not a media file' };
      const t = tokenFor(file);
      return { ok: true, url: 'http://127.0.0.1:' + getPort() + '/__media/' + t + '/' + encodeURIComponent(path.basename(file)), name: path.basename(file), size: st.size, kind: kind || 'video' };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
  ipcMain.handle('folder-pick', async () => {
    try {
      const w = getWin();
      const r = await dialog.showOpenDialog(w && !w.isDestroyed() ? w : undefined, { title: 'Choose a media folder (local disk or network share)', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
      return { ok: true, path: r.filePaths[0] };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
  // { path, depth?, limit? } → files (natural order) + cover
  ipcMain.handle('folder-scan', async (_e, p) => {
    try {
      p = p || {};
      const root = path.resolve(String(p.path || ''));
      const st = fs.statSync(root);
      if (!st.isDirectory()) return { ok: false, error: 'not a folder' };
      const files = scan(root, Math.max(0, Math.min(5, p.depth == null ? 3 : p.depth | 0)), Math.max(1, Math.min(5000, p.limit | 0 || 3000)));
      const cover = findCover(root);
      let coverUrl = null;
      if (cover) coverUrl = 'http://127.0.0.1:' + getPort() + '/__media/' + tokenFor(cover) + '/' + encodeURIComponent(path.basename(cover));
      return { ok: true, root, files, cover: coverUrl };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) }; }
  });
  ipcMain.handle('dlna-discover', async () => {
    try {
      const raw = await ssdpDiscover(2600);
      const devs = (await Promise.all(raw.map(dlnaDescribe))).filter(Boolean);
      return { ok: true, devices: devs };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120), devices: [] }; }
  });
  ipcMain.handle('dlna-browse', async (_e, p) => {
    try {
      p = p || {};
      if (!/^https?:\/\//i.test(String(p.control || ''))) return { ok: false, error: 'bad control url' };
      return Object.assign({ ok: true }, await dlnaBrowse(p.control, p.id || '0', p.start, p.count));
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
  // Feeds / podcast search (text or JSON, ≤ 5 MB).
  ipcMain.handle('feed-fetch', async (_e, url) => {
    try {
      const parsed = new URL(String(url || ''));
      if (!/^https?:$/i.test(parsed.protocol)) return { ok: false, error: 'not an http(s) url' };
      if (!(await isPublicHostResolved(parsed.hostname))) return { ok: false, error: 'blocked private host' };
      let res, finalUrl;
      try {
        ({ res, url: finalUrl } = await safePublicFetch(parsed.href, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*;q=0.5' }, signal: AbortSignal.timeout(15000) }));
      } catch (e) {
        if (e && (e.message === 'blocked private host' || e.message === 'redirect blocked')) return { ok: false, error: 'blocked private host' };
        throw e;
      }
      const MAX = 5 * 1024 * 1024;
      const text = await readBoundedText(res, MAX);
      return { ok: res.ok, status: res.status, url: finalUrl, type: res.headers.get('content-type') || '', text };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
}

// Serve a converted copy (see playable.js) while lookups by its URL (subtitles,
// thumbnails, Show in folder) still resolve to the original file.
function serveAs(served, origin, port) {
  const t = tokenFor(served);
  if (origin) origins.set(t, origin);
  return 'http://127.0.0.1:' + port + '/__media/' + t + '/' + encodeURIComponent(path.basename(origin || served));
}

module.exports = { register, handleHttp, serveAs, tokenFor, MIME, VIDEO_EXT, AUDIO_EXT,
  pathForToken: (t) => { t = String(t || ''); return origins.get(t) || tokens.get(t) || null; },
  servedPathForToken: (t) => tokens.get(String(t || '')) || null };
