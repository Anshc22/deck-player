// Idiot-proof LAN Peer Media Server for Deck:
//   • Streams local videos/episodes directly from Device A -> Device B over LAN/VPN
//     with full HTTP 206 Partial Content byte-range seeking, CORS, and sidecar subtitles.
//   • Transfers/downloads remote episodes + subtitles to Device B with real-time progress,
//     HTTP Range resume after Wi-Fi drops, cancel support, and atomic .part -> final rename.
//   • Zero-config security: serves ONLY explicitly registered local media files (strict allowlist)
//     and requires a timing-safe session token exchanged via E2EE Cloud Sync (deck_lan_peers_v1)
//     plus optional LAN UDP discovery beacons (never broadcasting tokens in cleartext).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const dgram = require('dgram');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const UDP_DISCOVERY_PORT = 41973;
const MAX_UDP_PEERS = 64;
const UDP_PEER_TTL_MS = 10 * 60 * 1000;
const STREAM_IDLE_TTL_MS = 45 * 1000;
const REVOKED_SID_TTL_MS = 10 * 60 * 1000;
const REVOKED_FALLBACK_TTL_MS = 20 * 1000;
const ENC_TOKEN_PREFIX = 'enc:';

function normalizeRemoteIp(raw) {
  const s = String(raw || '').trim();
  if (s.startsWith('::ffff:')) return s.slice(7);
  if (s === '::1') return '127.0.0.1';
  return s;
}

function isPrivateLanHost(rawHost) {
  const h = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (/\.(?:local|lan|home|internal|ts\.net)$/i.test(h)) return true;
  const m4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m4) {
    const a = Number(m4[1]), b = Number(m4[2]), c = Number(m4[3]), d = Number(m4[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (a === 10 || a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Tailscale / CGNAT
    if (a === 169 && b === 254) return true;
    return false;
  }
  if (/^(?:fc|fd|fe[89ab])[0-9a-f]{2}:/i.test(h)) return true;
  return false;
}

function unlinkWithRetry(filePath, tries = 4) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return;
  } catch (err) {
    if (tries > 1 && err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
      const t = setTimeout(() => unlinkWithRetry(filePath, tries - 1), 120);
      if (t.unref) t.unref();
    }
  }
}
const MEDIA_EXT = new Set([
  'mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'ts', 'm2ts', 'mpg', 'mpeg', 'wmv', 'flv', 'ogv', '3gp',
  'mp3', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wma'
]);
const SUB_EXT = new Set(['srt', 'vtt', 'ass', 'ssa', 'sub']);
const MIME_BY_EXT = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  ogv: 'video/ogg',
  '3gp': 'video/3gpp',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  wav: 'audio/wav',
  wma: 'audio/x-ms-wma',
  srt: 'application/x-subrip; charset=utf-8',
  vtt: 'text/vtt; charset=utf-8',
  ass: 'text/plain; charset=utf-8',
  ssa: 'text/plain; charset=utf-8',
  sub: 'text/plain; charset=utf-8'
};

function fileExt(p) {
  const b = path.basename(String(p || ''));
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i + 1).toLowerCase() : '';
}

function sanitizeSegment(name, fallback) {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 140);
  return cleaned || fallback || 'video';
}

function safeTokenEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb) return false;
  const ba = Buffer.from(sa, 'utf8');
  const bb = Buffer.from(sb, 'utf8');
  if (ba.length !== bb.length) return false;
  try { return crypto.timingSafeEqual(ba, bb); } catch (_) { return false; }
}

function getLanIps() {
  const ifaces = os.networkInterfaces();
  const preferred = [];
  const secondary = [];
  const virtualRe = /(vethernet|wsl|hyper-v|virtualbox|vmware|docker|vboxnet|loopback|teredo|isatap)/i;
  for (const [name, addrs] of Object.entries(ifaces || {})) {
    if (!Array.isArray(addrs)) continue;
    const isVirt = virtualRe.test(name);
    for (const a of addrs) {
      if (!a || a.internal || a.family !== 'IPv4') continue;
      const ip = String(a.address || '');
      if (!ip || ip.startsWith('127.') || ip.startsWith('169.254.')) continue;
      if (!isVirt && (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip))) {
        preferred.push(ip);
      } else {
        secondary.push(ip);
      }
    }
  }
  return Array.from(new Set([...preferred, ...secondary]));
}

function findSidecarSubtitles(videoPath, dirCache) {
  try {
    const dir = path.dirname(videoPath);
    const ext = path.extname(videoPath);
    const stem = path.basename(videoPath, ext).toLowerCase();
    let entries;
    if (dirCache && dirCache.has(dir)) {
      entries = dirCache.get(dir);
    } else {
      entries = fs.readdirSync(dir);
      if (dirCache) dirCache.set(dir, entries);
    }
    const out = [];
    for (const name of entries) {
      const e = fileExt(name);
      if (!SUB_EXT.has(e)) continue;
      const low = name.toLowerCase();
      if (low.startsWith(stem)) {
        const full = path.join(dir, name);
        try {
          const st = fs.statSync(full);
          if (st.isFile() && st.size <= 20 * 1024 * 1024) {
            out.push({ name, ext: e, size: st.size, fullPath: full });
          }
        } catch (_) {}
      }
    }
    return out;
  } catch (_) {
    return [];
  }
}

function httpJson(urlStr, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    let u;
    try { u = new URL(urlStr); } catch (e) { return done(e); }
    const req = http.request({
      hostname: u.hostname,
      port: u.port || 80,
      path: u.pathname + u.search,
      method: 'GET',
      headers: headers || {},
      timeout: timeoutMs || 2000
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > 8 * 1024 * 1024) { req.destroy(); done(new Error('Response too large')); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return done(new Error('HTTP ' + res.statusCode));
        }
        try { done(null, JSON.parse(raw)); } catch (e) { done(e); }
      });
    });
    req.on('timeout', () => { req.destroy(); done(new Error('timeout')); });
    req.on('error', (err) => done(err));
    req.end();
  });
}

function parseRangeHeader(rangeHeader, fileSize) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!m) return { invalid: true };
  let start, end;
  if (m[1] === '' && m[2] === '') return { invalid: true };
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? (fileSize - 1) : Number(m[2]);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || end < start) {
    return { invalid: true };
  }
  end = Math.min(end, fileSize - 1);
  return { start, end };
}

function createLanMedia(opts) {
  const o = opts || {};
  const userDataDir = o.userDataDir || os.tmpdir();
  const resolveLocal = typeof o.resolve === 'function' ? o.resolve : (t) => {
    const s = String(t || '');
    if (/^file:/i.test(s)) {
      try { return decodeURIComponent(s.replace(/^file:\/+/i, '')).replace(/\//g, path.sep); } catch (_) { return null; }
    }
    return s;
  };
  const deviceName = String(o.deviceName || os.hostname() || 'This PC').trim();
  const bindHost = o.bindHost || '0.0.0.0';
  const listenPort = Number.isInteger(o.port) ? o.port : 0;
  const enableUdp = o.enableUdp !== false && !o.disableUdp;
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : () => {};
  const onActivity = typeof o.onActivity === 'function' ? o.onActivity : () => {};
  const makeThumbFn = typeof o.makeThumb === 'function' ? o.makeThumb : null;
  const thumbCacheDir = o.thumbCacheDir || path.join(userDataDir, 'local-thumbs');
  const nativeImageRef = o.nativeImage || null;
  const requireSyncAccount = !!o.requireSyncAccount;
  const getSyncAccount = typeof o.getSyncAccount === 'function'
    ? o.getSyncAccount
    : () => ({ signedIn: true, userId: '', email: '' });

  let liveDeviceName = deviceName || os.hostname() || 'This PC';
  function getAccountInfo() {
    try {
      const a = getSyncAccount() || {};
      const signedIn = !!a.signedIn;
      const userId = String(a.userId || '').trim();
      const email = String(a.email || '').trim();
      const accountTag = (signedIn && userId)
        ? crypto.createHash('sha256').update('deck-lan-v1:' + userId).digest('hex').slice(0, 24)
        : '';
      return { signedIn, userId, email, accountTag };
    } catch (_) {
      return { signedIn: false, userId: '', email: '', accountTag: '' };
    }
  }
  const safeStore = o.safeStorage || null;
  function encodeToken(raw) {
    try {
      if (safeStore && typeof safeStore.isEncryptionAvailable === 'function' && safeStore.isEncryptionAvailable()) {
        return ENC_TOKEN_PREFIX + safeStore.encryptString(String(raw || '')).toString('base64');
      }
    } catch (_) {}
    return String(raw || '');
  }
  function decodeToken(stored) {
    const s = String(stored || '');
    if (!s.startsWith(ENC_TOKEN_PREFIX)) return s;
    try {
      if (safeStore && typeof safeStore.isEncryptionAvailable === 'function' && safeStore.isEncryptionAvailable()) {
        return safeStore.decryptString(Buffer.from(s.slice(ENC_TOKEN_PREFIX.length), 'base64'));
      }
    } catch (_) {}
    return '';
  }
  function persistPeerFile(nameVal) {
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(tokenFile, JSON.stringify({ peerId, token: encodeToken(token), deviceName: nameVal }, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch (_) {}
  }
  function setDeviceName(nextName) {
    const clean = String(nextName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
    liveDeviceName = clean || os.hostname() || 'This PC';
    persistPeerFile(liveDeviceName);
    broadcastBeacon();
    return { ok: true, deviceName: liveDeviceName };
  }

  // Stable per-device peerId + secret token stored in userData (encrypted via safeStorage when available)
  const tokenFile = path.join(userDataDir, 'deck-lan-peer.json');
  let peerId = '';
  let token = '';
  try {
    if (fs.existsSync(tokenFile)) {
      const saved = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
      if (saved && typeof saved.peerId === 'string' && saved.peerId.length >= 8) peerId = saved.peerId;
      if (saved && typeof saved.token === 'string') {
        const dec = decodeToken(saved.token);
        if (dec.length >= 32) token = dec;
      }
    }
  } catch (_) {}
  if (!peerId) peerId = 'lan-' + crypto.randomBytes(8).toString('hex');
  if (!token) token = crypto.randomBytes(32).toString('hex');
  persistPeerFile(liveDeviceName);

  const catalogById = new Map(); // fileId -> { id, path, url, fileName, ext, size, mtimeMs, title, show, season, episode, epTag, quality, subs }
  const udpPeers = new Map();    // peerId -> { deviceName, peerId, ips, port, fileCount, lastSeenAt }
  const activeTransfers = new Map(); // transferId -> { req, writeStream, partPath, cancelled, fileId }
  const outboundStreams = new Map(); // sessionKey -> { id, hasSid, fileId, title, show, epTag, fileName, kind, clientPeerId, clientName, clientIp, startedAt, lastActivityAt, bytesSent, activeSockets: Set }
  const revokedStreams = new Map();  // key -> expiresAt

  let server = null;
  let actualPort = 0;
  let udpSock = null;
  let udpTimer = null;
  let activitySweepTimer = null;
  let lastActivityEmitAt = 0;
  let started = false;

  function pruneRevoked(now) {
    for (const [k, exp] of revokedStreams.entries()) {
      if (exp <= now) revokedStreams.delete(k);
    }
  }

  function isStreamRevoked(sessionKey, fallbackKey) {
    const now = Date.now();
    pruneRevoked(now);
    if (sessionKey && revokedStreams.has(sessionKey)) return true;
    if (fallbackKey && revokedStreams.has(fallbackKey)) return true;
    return false;
  }

  function pruneOutboundStreams() {
    const now = Date.now();
    let changed = false;
    for (const [k, s] of outboundStreams.entries()) {
      if (!s) { outboundStreams.delete(k); changed = true; continue; }
      const ttl = s.kind === 'download' ? 3000 : STREAM_IDLE_TTL_MS;
      if (s.activeSockets.size === 0 && (now - (s.lastActivityAt || 0)) > ttl) {
        outboundStreams.delete(k);
        changed = true;
      }
    }
    if (outboundStreams.size === 0 && activitySweepTimer) {
      clearInterval(activitySweepTimer);
      activitySweepTimer = null;
    }
    return changed;
  }

  function ensureActivitySweep() {
    if (activitySweepTimer || outboundStreams.size === 0) return;
    activitySweepTimer = setInterval(() => {
      if (pruneOutboundStreams()) emitActivity(true);
    }, 5000);
    if (activitySweepTimer.unref) activitySweepTimer.unref();
  }

  function getOutboundStreamsSummary() {
    pruneOutboundStreams();
    const out = [];
    for (const s of outboundStreams.values()) {
      out.push({
        id: s.id,
        fileId: s.fileId,
        title: s.title,
        show: s.show,
        epTag: s.epTag,
        fileName: s.fileName,
        kind: s.kind,
        hostPeerId: peerId,
        hostDeviceName: liveDeviceName,
        clientPeerId: s.clientPeerId,
        clientName: s.clientName,
        clientIp: s.clientIp,
        startedAt: s.startedAt,
        lastActivityAt: s.lastActivityAt,
        bytesSent: s.bytesSent,
        activeConnections: s.activeSockets.size
      });
    }
    out.sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
    return out;
  }

  function emitActivity(force) {
    const now = Date.now();
    if (!force && (now - lastActivityEmitAt) < 1500) return;
    lastActivityEmitAt = now;
    try {
      onActivity({
        hostPeerId: peerId,
        hostDeviceName: liveDeviceName,
        activeStreams: getOutboundStreamsSummary(),
        ts: now
      });
    } catch (_) {}
  }

  function resolveClientIdentity(req, u) {
    const clientIp = normalizeRemoteIp(req && req.socket && req.socket.remoteAddress);
    let clientPeerId = String(req.headers['x-deck-client-id'] || u.searchParams.get('clientId') || '').trim().slice(0, 64);
    let clientName = String(req.headers['x-deck-client'] || u.searchParams.get('client') || '').trim().slice(0, 60);
    if (!clientName) {
      if (clientPeerId && udpPeers.has(clientPeerId)) {
        clientName = udpPeers.get(clientPeerId).deviceName || '';
      } else if (clientIp) {
        for (const up of udpPeers.values()) {
          if (up && Array.isArray(up.ips) && up.ips.includes(clientIp)) {
            clientName = up.deviceName || '';
            if (!clientPeerId && up.peerId) clientPeerId = up.peerId;
            break;
          }
        }
      }
    }
    if (!clientName) clientName = clientIp || 'Other device';
    const sid = String(req.headers['x-deck-sid'] || u.searchParams.get('sid') || '').trim().slice(0, 64);
    const rawKind = String(req.headers['x-deck-stream-kind'] || u.searchParams.get('kind') || '').trim().toLowerCase();
    const kind = rawKind === 'download' ? 'download' : 'stream';
    return { clientIp, clientPeerId, clientName, sid, kind };
  }

  function stopOutboundStream(sessionId) {
    const target = String(sessionId || '').trim();
    const now = Date.now();
    const targets = (!target || target === 'all')
      ? Array.from(outboundStreams.values())
      : (outboundStreams.has(target) ? [outboundStreams.get(target)] : []);
    let stopped = 0;
    for (const s of targets) {
      if (!s) continue;
      stopped++;
      revokedStreams.set(s.id, now + REVOKED_SID_TTL_MS);
      if (!s.hasSid) {
        const fbKey = (s.clientPeerId || s.clientIp || 'client') + ':' + s.fileId;
        revokedStreams.set(fbKey, now + REVOKED_FALLBACK_TTL_MS);
      }
      for (const rec of Array.from(s.activeSockets)) {
        try { if (rec.stream) rec.stream.destroy(); } catch (_) {}
        try { if (rec.res && !rec.res.destroyed) rec.res.destroy(); } catch (_) {}
        try { if (rec.req && !rec.req.destroyed) rec.req.destroy(); } catch (_) {}
      }
      s.activeSockets.clear();
      outboundStreams.delete(s.id);
    }
    pruneOutboundStreams();
    emitActivity(true);
    return { ok: true, stopped, activeStreams: getOutboundStreamsSummary() };
  }

  function registerCatalog(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const next = new Map();
    const dirCache = new Map();
    for (let i = 0; i < list.length && next.size < 2000; i++) {
      const it = list[i];
      if (!it) continue;
      const raw = it.path || it.url || '';
      const resolved = resolveLocal(raw);
      if (!resolved) continue;
      const ext = fileExt(resolved);
      if (!MEDIA_EXT.has(ext)) continue;
      let st;
      try { st = fs.statSync(resolved); } catch (_) { continue; }
      if (!st || !st.isFile()) continue;
      const id = crypto.createHash('sha256').update(resolved.toLowerCase()).digest('hex').slice(0, 20);
      if (next.has(id)) continue;
      const subs = findSidecarSubtitles(resolved, dirCache);
      next.set(id, {
        id,
        path: resolved,
        url: String(it.url || pathToFileURL(resolved).href),
        fileName: path.basename(resolved),
        ext,
        size: st.size,
        mtimeMs: Math.round(st.mtimeMs),
        title: String(it.title || it.cleanTitle || path.basename(resolved)),
        show: String(it.show || ''),
        season: it.season != null ? Number(it.season) : null,
        episode: it.episode != null ? Number(it.episode) : null,
        epTag: String(it.epTag || ''),
        quality: String(it.quality || ''),
        subs
      });
    }
    catalogById.clear();
    for (const [k, v] of next.entries()) catalogById.set(k, v);
    return { ok: true, count: catalogById.size };
  }

  function extractToken(req, u) {
    const hdr = req.headers['x-deck-token'] || '';
    if (hdr) return String(hdr).trim();
    const auth = String(req.headers.authorization || '');
    if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
    return String(u.searchParams.get('token') || '').trim();
  }

  function handleRequest(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, X-Deck-Token, X-Deck-Account, X-Deck-Client, X-Deck-Client-Id, X-Deck-Sid, X-Deck-Stream-Kind, Authorization');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
      return;
    }
    let u;
    try { u = new URL(req.url || '/', 'http://127.0.0.1'); } catch (_) {
      res.writeHead(400);
      res.end();
      return;
    }
    const provided = extractToken(req, u);
    if (!safeTokenEqual(provided, token)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
      return;
    }
    if (requireSyncAccount) {
      const acct = getAccountInfo();
      if (!acct.signedIn || !acct.accountTag) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Cloud Sync sign-in required on host device.' }));
        return;
      }
      const providedAcct = String(req.headers['x-deck-account'] || u.searchParams.get('acct') || '').trim();
      if (!safeTokenEqual(providedAcct, acct.accountTag)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Different Cloud Sync account.' }));
        return;
      }
    }

    if (u.pathname === '/lan/ping') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, deviceName: liveDeviceName, peerId, arch: process.arch, fileCount: catalogById.size, activeStreams: getOutboundStreamsSummary(), version: 1 }));
      return;
    }

    if (u.pathname === '/lan/status') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, deviceName: liveDeviceName, peerId, arch: process.arch, fileCount: catalogById.size, activeStreams: getOutboundStreamsSummary(), ts: Date.now() }));
      return;
    }

    if (u.pathname === '/lan/stream-bye') {
      const sid = String(u.searchParams.get('sid') || '').trim().slice(0, 64);
      if (sid && outboundStreams.has(sid)) {
        const s = outboundStreams.get(sid);
        for (const rec of Array.from(s.activeSockets)) {
          try { if (rec.stream) rec.stream.destroy(); } catch (_) {}
          try { if (rec.res && !rec.res.destroyed) rec.res.destroy(); } catch (_) {}
        }
        s.activeSockets.clear();
        outboundStreams.delete(sid);
        pruneOutboundStreams();
        emitActivity(true);
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (u.pathname === '/lan/catalog') {
      const items = [];
      for (const entry of catalogById.values()) {
        items.push({
          id: entry.id,
          fileName: entry.fileName,
          ext: entry.ext,
          size: entry.size,
          mtimeMs: entry.mtimeMs,
          url: entry.url,
          title: entry.title,
          show: entry.show,
          season: entry.season,
          episode: entry.episode,
          epTag: entry.epTag,
          quality: entry.quality,
          subs: entry.subs.map(s => ({ name: s.name, ext: s.ext, size: s.size }))
        });
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, deviceName: liveDeviceName, peerId, arch: process.arch, activeStreams: getOutboundStreamsSummary(), items }));
      return;
    }

    const streamMatch = /^\/lan\/stream\/([a-f0-9]{16,32})(?:\/[^/]+)?$/i.exec(u.pathname);
    if (streamMatch) {
      const entry = catalogById.get(streamMatch[1]);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'File not registered' }));
        return;
      }
      const client = resolveClientIdentity(req, u);
      const fallbackKey = (client.clientPeerId || client.clientIp || 'client') + ':' + entry.id;
      const sessionKey = client.sid || (fallbackKey + ':' + client.kind);
      if (isStreamRevoked(sessionKey, client.sid ? '' : fallbackKey)) {
        res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, revoked: true, error: 'Stream stopped by host device.' }));
        return;
      }
      let st;
      try { st = fs.statSync(entry.path); } catch (_) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'File no longer on disk' }));
        return;
      }
      const fileSize = st.size;
      const etag = `"${fileSize}-${Math.floor(st.mtimeMs || 0)}"`;
      const mime = MIME_BY_EXT[entry.ext] || 'application/octet-stream';
      const ifRange = String(req.headers['if-range'] || '').trim();
      const rangeHeader = (!ifRange || ifRange === etag) ? req.headers.range : '';

      const trackAndPipe = (stream) => {
        const now = Date.now();
        let sess = outboundStreams.get(sessionKey);
        const isNew = !sess;
        if (!sess) {
          sess = {
            id: sessionKey,
            hasSid: !!client.sid,
            fileId: entry.id,
            title: entry.title || entry.fileName,
            show: entry.show || '',
            epTag: entry.epTag || '',
            fileName: entry.fileName,
            kind: client.kind,
            clientPeerId: client.clientPeerId,
            clientName: client.clientName,
            clientIp: client.clientIp,
            startedAt: now,
            lastActivityAt: now,
            bytesSent: 0,
            activeSockets: new Set()
          };
          outboundStreams.set(sessionKey, sess);
        } else {
          sess.lastActivityAt = now;
          if (client.clientName && client.clientName !== client.clientIp) sess.clientName = client.clientName;
          if (client.clientPeerId) sess.clientPeerId = client.clientPeerId;
          if (client.clientIp) sess.clientIp = client.clientIp;
        }
        const sockRec = { req, res, stream };
        sess.activeSockets.add(sockRec);
        ensureActivitySweep();
        if (isNew) emitActivity(true);

        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          sess.activeSockets.delete(sockRec);
          sess.lastActivityAt = Date.now();
          if (sess.kind === 'download' && sess.activeSockets.size === 0) {
            outboundStreams.delete(sessionKey);
            emitActivity(true);
          }
        };
        stream.on('data', (chunk) => {
          sess.bytesSent += chunk.length;
          sess.lastActivityAt = Date.now();
          emitActivity(false);
        });
        req.on('close', () => { cleanup(); try { stream.destroy(); } catch (_) {} });
        res.on('close', cleanup);
        res.on('finish', cleanup);
        stream.on('close', cleanup);
        stream.on('error', () => { cleanup(); try { res.end(); } catch (_) {} });
        stream.pipe(res);
      };

      if (rangeHeader) {
        const range = parseRangeHeader(rangeHeader, fileSize);
        if (!range || range.invalid) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + fileSize, 'ETag': etag });
          res.end();
          return;
        }
        const chunkSize = (range.end - range.start) + 1;
        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Length': chunkSize,
          'Content-Range': `bytes ${range.start}-${range.end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'ETag': etag,
          'Cache-Control': 'no-store'
        });
        if (req.method === 'HEAD') { res.end(); return; }
        trackAndPipe(fs.createReadStream(entry.path, { start: range.start, end: range.end }));
        return;
      }

      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': fileSize,
        'Accept-Ranges': 'bytes',
        'ETag': etag,
        'Cache-Control': 'no-store'
      });
      if (req.method === 'HEAD') { res.end(); return; }
      trackAndPipe(fs.createReadStream(entry.path));
      return;
    }

    const subMatch = /^\/lan\/sub\/([a-f0-9]{16,32})\/([^/]+)$/i.exec(u.pathname);
    if (subMatch) {
      const entry = catalogById.get(subMatch[1]);
      let wantedName = '';
      try { wantedName = decodeURIComponent(subMatch[2]); } catch (_) { wantedName = subMatch[2]; }
      const sub = entry && Array.isArray(entry.subs) ? entry.subs.find(s => s.name === wantedName) : null;
      if (!sub || !sub.fullPath) {
        res.writeHead(404);
        res.end();
        return;
      }
      let st;
      try { st = fs.statSync(sub.fullPath); } catch (_) {
        res.writeHead(404);
        res.end();
        return;
      }
      if (!st.isFile()) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME_BY_EXT[sub.ext] || 'text/plain; charset=utf-8',
        'Content-Length': st.size,
        'Cache-Control': 'no-store'
      });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(sub.fullPath);
      req.on('close', () => { try { stream.destroy(); } catch (_) {} });
      stream.on('error', () => { try { res.end(); } catch (_) {} });
      stream.pipe(res);
      return;
    }

    const thumbMatch = /^\/lan\/thumb\/([a-f0-9]{16,32})(?:\.jpe?g)?$/i.exec(u.pathname);
    if (thumbMatch) {
      const entry = catalogById.get(thumbMatch[1]);
      if (!entry || !makeThumbFn) {
        res.writeHead(404);
        res.end();
        return;
      }
      Promise.resolve(makeThumbFn(entry.path, thumbCacheDir, nativeImageRef))
        .then((r) => {
          if (res.writableEnded || res.destroyed) return;
          if (!r || !r.ok || typeof r.data !== 'string') {
            res.writeHead(404);
            res.end();
            return;
          }
          const b64 = r.data.replace(/^data:image\/[^;]+;base64,/i, '');
          const buf = Buffer.from(b64, 'base64');
          if (!buf.length) { res.writeHead(404); res.end(); return; }
          res.writeHead(200, {
            'Content-Type': 'image/jpeg',
            'Content-Length': buf.length,
            'Cache-Control': 'private, max-age=3600'
          });
          res.end(req.method === 'HEAD' ? undefined : buf);
        })
        .catch(() => {
          if (!res.writableEnded && !res.destroyed) { res.writeHead(404); res.end(); }
        });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  }

  function broadcastBeacon() {
    if (!udpSock || !actualPort) return;
    try {
      const payload = Buffer.from(JSON.stringify({
        app: 'deck-lan-v1',
        peerId,
        deviceName: liveDeviceName,
        arch: process.arch,
        ips: getLanIps(),
        port: actualPort,
        fileCount: catalogById.size,
        ts: Date.now()
      }));
      udpSock.send(payload, 0, payload.length, UDP_DISCOVERY_PORT, '255.255.255.255', () => {});
    } catch (_) {}
  }

  function startUdpDiscovery() {
    if (!enableUdp || udpSock) return;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', () => {
        try { sock.close(); } catch (_) {}
        if (udpSock === sock) udpSock = null;
      });
      sock.on('message', (msg, rinfo) => {
        try {
          const data = JSON.parse(msg.toString('utf8'));
          if (!data || data.app !== 'deck-lan-v1' || !data.peerId || data.peerId === peerId) return;
          const pid = String(data.peerId).slice(0, 64);
          const now = Date.now();
          for (const [k, v] of udpPeers.entries()) {
            if (!v || (now - (v.lastSeenAt || 0)) > UDP_PEER_TTL_MS) udpPeers.delete(k);
          }
          if (!udpPeers.has(pid) && udpPeers.size >= MAX_UDP_PEERS) {
            let oldestKey = null, oldestAt = Infinity;
            for (const [k, v] of udpPeers.entries()) {
              if ((v.lastSeenAt || 0) < oldestAt) { oldestAt = v.lastSeenAt || 0; oldestKey = k; }
            }
            if (oldestKey) udpPeers.delete(oldestKey);
          }
          const ips = Array.from(new Set([rinfo && rinfo.address, ...(Array.isArray(data.ips) ? data.ips : [])].filter(ip => isPrivateLanHost(ip))));
          if (!ips.length) return;
          udpPeers.set(pid, {
            peerId: pid,
            deviceName: String(data.deviceName || 'Deck PC').slice(0, 60),
            arch: String(data.arch || '').slice(0, 20),
            ips: ips.slice(0, 8),
            port: Number(data.port) || 0,
            fileCount: Number(data.fileCount) || 0,
            lastSeenAt: now
          });
        } catch (_) {}
      });
      sock.bind(UDP_DISCOVERY_PORT, () => {
        try { sock.setBroadcast(true); } catch (_) {}
        udpSock = sock;
        broadcastBeacon();
        udpTimer = setInterval(broadcastBeacon, 20000);
        if (udpTimer.unref) udpTimer.unref();
      });
    } catch (_) {}
  }

  async function start() {
    if (started && server) return getSelfInfo();
    server = http.createServer(handleRequest);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(listenPort, bindHost, () => {
        server.removeListener('error', reject);
        const addr = server.address();
        actualPort = addr && typeof addr === 'object' ? addr.port : listenPort;
        started = true;
        resolve();
      });
    });
    startUdpDiscovery();
    return getSelfInfo();
  }

  function stop() {
    for (const [tid] of activeTransfers) cancelDownload(tid);
    stopOutboundStream('all');
    if (activitySweepTimer) { clearInterval(activitySweepTimer); activitySweepTimer = null; }
    if (udpTimer) { clearInterval(udpTimer); udpTimer = null; }
    if (udpSock) { try { udpSock.close(); } catch (_) {} udpSock = null; }
    if (server) { try { server.close(); } catch (_) {} server = null; }
    started = false;
    actualPort = 0;
  }

  function getSelfInfo() {
    const acct = getAccountInfo();
    return {
      ok: true,
      deviceName: liveDeviceName,
      peerId,
      arch: process.arch,
      ips: getLanIps(),
      port: actualPort,
      token,
      fileCount: catalogById.size,
      activeStreams: getOutboundStreamsSummary(),
      accountSignedIn: acct.signedIn,
      accountEmail: acct.email,
      accountTag: acct.accountTag,
      requireSyncAccount,
      updatedAt: Date.now()
    };
  }

  async function probePeer(peer) {
    const selfAcct = getAccountInfo();
    if (requireSyncAccount && (!selfAcct.signedIn || !selfAcct.accountTag)) {
      return {
        deviceName: (peer && peer.deviceName) || 'Unknown PC',
        peerId: (peer && peer.peerId) || '',
        online: false,
        authRequired: true,
        error: 'Sign in to Cloud Sync to stream or transfer files between your PCs.'
      };
    }
    if (!peer || !peer.token || !peer.port) {
      return {
        deviceName: (peer && peer.deviceName) || 'Unknown PC',
        peerId: (peer && peer.peerId) || '',
        online: false,
        error: 'Peer has not synced its LAN session yet — open Deck on that device once.'
      };
    }
    if (requireSyncAccount && peer.accountTag && selfAcct.accountTag && peer.accountTag !== selfAcct.accountTag) {
      return {
        deviceName: peer.deviceName || 'Unknown PC',
        peerId: peer.peerId || '',
        online: false,
        accountMismatch: true,
        error: 'Signed into a different Cloud Sync account.'
      };
    }
    // Match fresh LAN UDP IP strictly by peerId (two PCs can share the same Windows hostname, e.g. "Ansh").
    const udpMatch = (peer.peerId && udpPeers.get(peer.peerId)) || null;
    const port = (udpMatch && udpMatch.port && (Date.now() - udpMatch.lastSeenAt < 60000)) ? udpMatch.port : Number(peer.port);
    const candidateIps = Array.from(new Set([
      ...(udpMatch && Array.isArray(udpMatch.ips) ? udpMatch.ips : []),
      ...(Array.isArray(peer.ips) ? peer.ips : [])
    ].filter(ip => typeof ip === 'string' && ip.length >= 7)));

    if (!candidateIps.length || !port) {
      return {
        deviceName: peer.deviceName || 'Unknown PC',
        peerId: peer.peerId || '',
        online: false,
        error: 'No LAN address published for ' + (peer.deviceName || 'this device') + '.'
      };
    }

    // Probe all candidate IPs in parallel and take the first responsive one
    const headers = { 'X-Deck-Token': peer.token };
    if (selfAcct.accountTag) headers['X-Deck-Account'] = selfAcct.accountTag;
    const probes = candidateIps.map(async (ip) => {
      const t0 = Date.now();
      const baseUrl = `http://${ip}:${port}`;
      const ping = await httpJson(`${baseUrl}/lan/ping`, headers, 1800);
      if (!ping || !ping.ok) throw new Error('bad ping');
      return { ip, port, baseUrl, latencyMs: Date.now() - t0, ping };
    });

    let winner = null;
    try {
      winner = await Promise.any(probes);
    } catch (_) {
      return {
        deviceName: peer.deviceName || 'Unknown PC',
        peerId: peer.peerId || '',
        online: false,
        error: 'Offline or unreachable — open Deck on ' + (peer.deviceName || 'that PC') + ' on the same Wi-Fi (or Tailscale) and allow Deck in Windows Firewall.'
      };
    }

    try {
      const cat = await httpJson(`${winner.baseUrl}/lan/catalog`, headers, 4000);
      return {
        deviceName: (cat && cat.deviceName) || peer.deviceName,
        peerId: (cat && cat.peerId) || peer.peerId || '',
        arch: (cat && cat.arch) || (winner.ping && winner.ping.arch) || peer.arch || '',
        online: true,
        ip: winner.ip,
        port: winner.port,
        baseUrl: winner.baseUrl,
        token: peer.token,
        accountTag: selfAcct.accountTag || peer.accountTag || '',
        latencyMs: winner.latencyMs,
        fileCount: Array.isArray(cat && cat.items) ? cat.items.length : 0,
        activeStreams: Array.isArray(cat && cat.activeStreams) ? cat.activeStreams : (Array.isArray(winner.ping && winner.ping.activeStreams) ? winner.ping.activeStreams : []),
        items: Array.isArray(cat && cat.items) ? cat.items : []
      };
    } catch (e) {
      return {
        deviceName: peer.deviceName || 'Unknown PC',
        peerId: peer.peerId || '',
        arch: peer.arch || '',
        online: false,
        error: 'Connected to ' + (peer.deviceName || 'peer') + ' but catalog read failed: ' + String((e && e.message) || e)
      };
    }
  }

  async function probePeers(peersList) {
    if (!started) await start();
    const selfAcct = getAccountInfo();
    if (requireSyncAccount && (!selfAcct.signedIn || !selfAcct.accountTag)) {
      return {
        ok: true,
        authRequired: true,
        self: getSelfInfo(),
        peers: []
      };
    }
    broadcastBeacon();
    const list = Array.isArray(peersList) ? peersList : [];
    // Filter strictly by peerId (NEVER by deviceName — two user laptops often share the same Windows hostname!).
    const filtered = list.filter(p => p && !p.deleted && p.peerId && p.peerId !== peerId);
    const rawResults = await Promise.all(filtered.map(p => probePeer(p)));
    // Deduplicate strictly by peerId (preserving distinct PCs that happen to share a Windows hostname).
    const byId = new Map();
    for (const r of rawResults) {
      const pk = String(r.peerId || '').trim();
      if (!pk) continue;
      const prev = byId.get(pk);
      if (!prev || (r.online && !prev.online)) byId.set(pk, r);
    }
    const results = Array.from(byId.values());
    const knownIds = new Set(results.map(r => r.peerId).filter(Boolean));
    const now = Date.now();
    for (const u of udpPeers.values()) {
      if (!u || !u.peerId || u.peerId === peerId) continue;
      if ((now - (u.lastSeenAt || 0)) > 60000) continue;
      if (knownIds.has(u.peerId)) continue;
      results.push({
        deviceName: u.deviceName || 'Other PC',
        peerId: u.peerId,
        arch: u.arch || '',
        online: false,
        unpaired: true,
        fileCount: Number(u.fileCount) || 0,
        error: 'Found on Wi-Fi — waiting for Cloud Sync to exchange secure key.'
      });
    }
    results.sort((a, b) => (Number(!!b.online) - Number(!!a.online)) || String(a.deviceName || '').localeCompare(String(b.deviceName || '')));
    return {
      ok: true,
      self: getSelfInfo(),
      peers: results
    };
  }

  function downloadBinaryFile(urlStr, tokenStr, destPath, expectedSize, opts) {
    const o = opts || {};
    const transferId = o.transferId || ('dl-' + Date.now().toString(36));
    const partPath = destPath + '.part';
    const etagPath = destPath + '.part.etag';
    return new Promise((resolve, reject) => {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      let existingBytes = 0;
      let savedEtag = '';
      try {
        if (fs.existsSync(partPath)) {
          const st = fs.statSync(partPath);
          if (st.isFile() && st.size > 0 && (!expectedSize || st.size < expectedSize)) {
            existingBytes = st.size;
            try { if (fs.existsSync(etagPath)) savedEtag = String(fs.readFileSync(etagPath, 'utf8') || '').trim(); } catch (_) {}
          } else {
            fs.unlinkSync(partPath);
            unlinkWithRetry(etagPath);
          }
        }
      } catch (_) { existingBytes = 0; }

      let u;
      try { u = new URL(urlStr); } catch (e) { return reject(e); }
      if (!/^https?:$/i.test(u.protocol) || !isPrivateLanHost(u.hostname)) {
        return reject(new Error('Refused non-LAN peer transfer URL.'));
      }

      const headers = {
        'X-Deck-Token': tokenStr,
        'X-Deck-Client': liveDeviceName,
        'X-Deck-Client-Id': peerId,
        'X-Deck-Sid': transferId,
        'X-Deck-Stream-Kind': 'download'
      };
      const acctTag = o.accountTag || getAccountInfo().accountTag;
      if (acctTag) headers['X-Deck-Account'] = acctTag;
      if (existingBytes > 0) {
        headers.Range = `bytes=${existingBytes}-`;
        if (savedEtag) headers['If-Range'] = savedEtag;
      }

      const transferState = { req: null, writeStream: null, partPath, etagPath, cancelled: false, fileId: o.fileId || '' };
      let settled = false;
      const finish = (err, val) => {
        if (settled) return;
        settled = true;
        activeTransfers.delete(transferId);
        if (err) reject(err);
        else resolve(val);
      };

      const req = http.request({
        hostname: u.hostname,
        port: u.port || 80,
        path: u.pathname + u.search,
        method: 'GET',
        headers,
        timeout: 15000
      }, (res) => {
        if (res.statusCode === 416 && existingBytes > 0 && !o._retried416) {
          res.resume();
          unlinkWithRetry(partPath);
          unlinkWithRetry(etagPath);
          activeTransfers.delete(transferId);
          settled = true;
          downloadBinaryFile(urlStr, tokenStr, destPath, expectedSize, Object.assign({}, o, { _retried416: true })).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          res.resume();
          return finish(new Error('HTTP ' + res.statusCode + ' from peer'));
        }
        const respEtag = String(res.headers.etag || '').trim();
        if (respEtag) { try { fs.writeFileSync(etagPath, respEtag, 'utf8'); } catch (_) {} }
        const resuming = res.statusCode === 206 && existingBytes > 0;
        const startOffset = resuming ? existingBytes : 0;
        const cl = Number(res.headers['content-length']) || 0;
        const totalBytes = cl > 0 ? (startOffset + cl) : (Number(expectedSize) || 0);

        const ws = fs.createWriteStream(partPath, { flags: resuming ? 'a' : 'w' });
        transferState.writeStream = ws;

        let received = startOffset;
        let lastEmit = 0;
        const startedAt = Date.now();
        let bytesSinceStart = 0;

        const emit = (force) => {
          if (transferState.cancelled) return;
          const now = Date.now();
          if (!force && now - lastEmit < 150) return;
          lastEmit = now;
          const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
          const speedBps = Math.round(bytesSinceStart / elapsedSec);
          const pct = totalBytes > 0 ? Math.min(100, Math.round((received / totalBytes) * 100)) : 0;
          const remBytes = totalBytes > 0 ? Math.max(0, totalBytes - received) : 0;
          const etaSec = speedBps > 0 ? Math.round(remBytes / speedBps) : 0;
          onProgress({
            transferId,
            fileId: o.fileId || '',
            fileName: path.basename(destPath),
            status: 'downloading',
            receivedBytes: received,
            totalBytes,
            pct,
            speedBps,
            etaSec,
            destPath
          });
        };

        res.on('data', (chunk) => {
          received += chunk.length;
          bytesSinceStart += chunk.length;
          emit(false);
        });

        ws.on('close', () => {
          if (transferState.cancelled) {
            unlinkWithRetry(partPath);
            finish(new Error('Cancelled'));
          }
        });

        ws.on('error', (err) => {
          try { req.destroy(); } catch (_) {}
          if (transferState.cancelled) {
            unlinkWithRetry(partPath);
            return finish(new Error('Cancelled'));
          }
          finish(err);
        });

        ws.on('finish', () => {
          if (transferState.cancelled) {
            unlinkWithRetry(partPath);
            return finish(new Error('Cancelled'));
          }
          if (totalBytes > 0 && received !== totalBytes) {
            return finish(new Error(`Incomplete transfer (${received}/${totalBytes} bytes) — click Save again to resume.`));
          }
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            fs.renameSync(partPath, destPath);
            unlinkWithRetry(etagPath);
          } catch (err) {
            return finish(err);
          }
          finish(null, { destPath, size: received });
        });

        res.on('error', (err) => {
          try { ws.destroy(); } catch (_) {}
          if (transferState.cancelled) {
            unlinkWithRetry(partPath);
            return finish(new Error('Cancelled'));
          }
          finish(err);
        });
        res.on('aborted', () => {
          try { ws.destroy(); } catch (_) {}
          if (transferState.cancelled) {
            unlinkWithRetry(partPath);
            return finish(new Error('Cancelled'));
          }
          finish(new Error('Connection interrupted — click Save again to resume.'));
        });

        res.pipe(ws);
      });

      transferState.req = req;
      activeTransfers.set(transferId, transferState);

      req.on('timeout', () => {
        req.destroy(new Error('Transfer timed out — click Save again to resume.'));
      });
      req.on('error', (err) => {
        if (transferState.cancelled) {
          if (!transferState.writeStream) unlinkWithRetry(partPath);
          return finish(new Error('Cancelled'));
        }
        finish(err);
      });
      req.end();
    });
  }

  async function downloadFromPeer(params) {
    const p = params || {};
    const selfAcct = getAccountInfo();
    if (requireSyncAccount && (!selfAcct.signedIn || !selfAcct.accountTag)) {
      return { ok: false, authRequired: true, error: 'Sign in to Cloud Sync to transfer files between your PCs.' };
    }
    const baseUrl = String(p.baseUrl || (p.ip && p.port ? `http://${p.ip}:${p.port}` : '')).replace(/\/+$/, '');
    const peerToken = String(p.token || '');
    const fileId = String(p.fileId || '');
    if (!baseUrl || !peerToken || !fileId) {
      return { ok: false, error: 'Missing peer connection details.' };
    }
    // Prevent duplicate concurrent download of the same fileId
    for (const [tid, st] of activeTransfers.entries()) {
      if (st.fileId === fileId) {
        return { ok: false, alreadyActive: true, transferId: tid, error: 'Already downloading this file.' };
      }
    }

    const baseDir = String(p.destDir || o.defaultTransfersDir || path.join(os.homedir(), 'Videos', 'Deck Transfers'));
    const subFolder = p.show ? sanitizeSegment(p.show, '') : '';
    const safeName = sanitizeSegment(p.fileName || (fileId + '.mkv'), fileId + '.mkv');
    const targetDir = subFolder ? path.join(baseDir, subFolder) : baseDir;
    const destPath = path.join(targetDir, safeName);
    const transferId = String(p.transferId || ('dl-' + fileId + '-' + Date.now().toString(36)));
    const streamUrl = `${baseUrl}/lan/stream/${encodeURIComponent(fileId)}/${encodeURIComponent(safeName)}`;

    try {
      const res = await downloadBinaryFile(streamUrl, peerToken, destPath, Number(p.size || p.expectedSize) || 0, { transferId, fileId, accountTag: selfAcct.accountTag });
      // Also pull sidecar subtitles cleanly (best-effort)
      const subsDownloaded = [];
      const subs = Array.isArray(p.subs) ? p.subs : [];
      for (const s of subs) {
        if (!s || !s.name) continue;
        const safeSub = sanitizeSegment(s.name, '');
        if (!safeSub || !SUB_EXT.has(fileExt(safeSub))) continue;
        const subUrl = `${baseUrl}/lan/sub/${encodeURIComponent(fileId)}/${encodeURIComponent(s.name)}`;
        const subDest = path.join(targetDir, safeSub);
        try {
          await downloadBinaryFile(subUrl, peerToken, subDest, Number(s.size) || 0, { transferId: transferId + '-sub-' + subsDownloaded.length, fileId: '' });
          subsDownloaded.push(subDest);
        } catch (_) {}
      }
      const destUrl = pathToFileURL(res.destPath).href;
      onProgress({
        transferId,
        fileId,
        fileName: safeName,
        status: 'done',
        receivedBytes: res.size,
        totalBytes: res.size,
        pct: 100,
        speedBps: 0,
        etaSec: 0,
        destPath: res.destPath,
        destUrl,
        subsDownloaded
      });
      return { ok: true, transferId, destPath: res.destPath, destUrl, size: res.size, subsDownloaded };
    } catch (err) {
      const msg = String((err && err.message) || err);
      const status = msg === 'Cancelled' ? 'cancelled' : 'error';
      onProgress({
        transferId,
        fileId,
        fileName: safeName,
        status,
        error: msg
      });
      return { ok: false, transferId, cancelled: status === 'cancelled', error: msg };
    }
  }

  function cancelDownload(transferId) {
    const id = String(transferId || '');
    const st = activeTransfers.get(id);
    if (!st) return { ok: false, error: 'Transfer not active' };
    st.cancelled = true;
    try { if (st.req) st.req.destroy(); } catch (_) {}
    if (st.writeStream) {
      try { st.writeStream.once('close', () => { unlinkWithRetry(st.partPath); unlinkWithRetry(st.etagPath); }); } catch (_) {}
      try { st.writeStream.destroy(); } catch (_) {}
    } else {
      unlinkWithRetry(st.partPath);
      unlinkWithRetry(st.etagPath);
    }
    return { ok: true };
  }

  return {
    start,
    stop,
    getSelfInfo,
    setDeviceName,
    registerCatalog,
    probePeers,
    downloadFromPeer,
    cancelDownload,
    getOutboundStreamsSummary,
    stopOutboundStream,
    broadcastBeacon
  };
}

function register(ipcMain, electron, deps) {
  const { app, dialog, shell } = electron;
  const getWin = deps && typeof deps.getWin === 'function' ? deps.getWin : () => null;
  const loadSettings = deps && typeof deps.loadSettings === 'function' ? deps.loadSettings : () => ({});
  const saveSettings = deps && typeof deps.saveSettings === 'function' ? deps.saveSettings : () => {};
  const patchSettings = deps && typeof deps.patchSettings === 'function'
    ? deps.patchSettings
    : (patch) => { try { saveSettings(Object.assign({}, loadSettings() || {}, patch || {})); } catch (_) {} };
  const getSyncAccount = deps && typeof deps.getSyncAccount === 'function' ? deps.getSyncAccount : null;

  const defaultTransfersDir = path.join(app.getPath('videos') || os.homedir(), 'Deck Transfers');
  const getTransfersDir = () => {
    try {
      const s = loadSettings() || {};
      if (s.lanTransferDir && typeof s.lanTransferDir === 'string') return s.lanTransferDir;
      if (s.mediaSaveDir && typeof s.mediaSaveDir === 'string') return path.join(s.mediaSaveDir, 'Deck Transfers');
    } catch (_) {}
    return defaultTransfersDir;
  };
  const initialDeviceName = (() => {
    try {
      const s = loadSettings() || {};
      if (s.deviceDisplayName && String(s.deviceDisplayName).trim()) return String(s.deviceDisplayName).trim();
    } catch (_) {}
    return os.hostname() || 'This PC';
  })();

  const lan = createLanMedia({
    userDataDir: app.getPath('userData'),
    deviceName: initialDeviceName,
    safeStorage: electron && electron.safeStorage ? electron.safeStorage : null,
    makeThumb: deps && typeof deps.makeThumb === 'function' ? deps.makeThumb : null,
    nativeImage: electron && electron.nativeImage ? electron.nativeImage : null,
    thumbCacheDir: path.join(app.getPath('userData'), 'local-thumbs'),
    requireSyncAccount: !!getSyncAccount,
    getSyncAccount: getSyncAccount || undefined,
    resolve: deps && deps.resolve,
    defaultTransfersDir,
    onProgress: (ev) => {
      try {
        const w = getWin();
        if (w && !w.isDestroyed()) w.webContents.send('lan-download-progress', ev);
      } catch (_) {}
    },
    onActivity: (ev) => {
      try {
        const w = getWin();
        if (w && !w.isDestroyed()) w.webContents.send('lan-activity-changed', ev);
      } catch (_) {}
    }
  });

  lan.start().catch((e) => {
    try { console.warn('lan-media start:', e && e.message); } catch (_) {}
  });

  app.on('before-quit', () => { try { lan.stop(); } catch (_) {} });

  ipcMain.handle('lan-self-info', async () => {
    try {
      const info = await lan.start();
      return Object.assign({}, info, { transfersDir: getTransfersDir() });
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });
  ipcMain.handle('lan-set-device-name', async (_e, name) => {
    try {
      await lan.start();
      const r = lan.setDeviceName(name);
      try { patchSettings({ deviceDisplayName: r.deviceName }); } catch (_) {}
      return Object.assign({}, r, { self: lan.getSelfInfo() });
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });
  ipcMain.handle('lan-register-catalog', async (_e, entries) => {
    try {
      await lan.start();
      const r = lan.registerCatalog(entries);
      lan.broadcastBeacon();
      return Object.assign({}, r, { self: lan.getSelfInfo() });
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });
  ipcMain.handle('lan-probe-peers', async (_e, peers) => {
    try {
      const r = await lan.probePeers(peers);
      r.transfersDir = getTransfersDir();
      return r;
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e), peers: [] };
    }
  });
  ipcMain.handle('lan-download-start', async (_e, params) => {
    // Always confine IPC transfers to the configured Transfers folder (ignore arbitrary destDir from renderer).
    const p = Object.assign({}, params || {}, { destDir: getTransfersDir() });
    return await lan.downloadFromPeer(p);
  });
  ipcMain.handle('lan-download-cancel', async (_e, transferId) => lan.cancelDownload(transferId));
  ipcMain.handle('lan-activity', async () => {
    try {
      await lan.start();
      return { ok: true, self: lan.getSelfInfo(), activeStreams: lan.getOutboundStreamsSummary() };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e), activeStreams: [] };
    }
  });
  ipcMain.handle('lan-stop-stream', async (_e, sessionId) => {
    try {
      return lan.stopOutboundStream(sessionId);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });
  ipcMain.handle('lan-pick-transfers-dir', async () => {
    const w = getWin();
    const cur = getTransfersDir();
    try { fs.mkdirSync(cur, { recursive: true }); } catch (_) {}
    const r = await dialog.showOpenDialog(w || undefined, {
      title: 'Choose folder for downloaded episodes & videos from other PCs',
      defaultPath: cur,
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true, dir: cur };
    const chosen = r.filePaths[0];
    try { patchSettings({ lanTransferDir: chosen }); } catch (_) {}
    return { ok: true, dir: chosen };
  });
  ipcMain.handle('lan-open-transfers-dir', async () => {
    const dir = getTransfersDir();
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    const err = await shell.openPath(dir);
    return err ? { ok: false, error: String(err), dir } : { ok: true, dir };
  });

  return lan;
}

module.exports = {
  createLanMedia,
  register,
  getLanIps,
  sanitizeSegment,
  parseRangeHeader,
  safeTokenEqual
};
