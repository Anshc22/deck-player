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

function findSidecarSubtitles(videoPath) {
  try {
    const dir = path.dirname(videoPath);
    const ext = path.extname(videoPath);
    const stem = path.basename(videoPath, ext).toLowerCase();
    const entries = fs.readdirSync(dir);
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
  function setDeviceName(nextName) {
    const clean = String(nextName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
    liveDeviceName = clean || os.hostname() || 'This PC';
    try {
      fs.writeFileSync(tokenFile, JSON.stringify({ peerId, token, deviceName: liveDeviceName }, null, 2), 'utf8');
    } catch (_) {}
    broadcastBeacon();
    return { ok: true, deviceName: liveDeviceName };
  }

  // Stable per-device peerId + secret token stored in userData
  const tokenFile = path.join(userDataDir, 'deck-lan-peer.json');
  let peerId = '';
  let token = '';
  try {
    if (fs.existsSync(tokenFile)) {
      const saved = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
      if (saved && typeof saved.peerId === 'string' && saved.peerId.length >= 8) peerId = saved.peerId;
      if (saved && typeof saved.token === 'string' && saved.token.length >= 32) token = saved.token;
    }
  } catch (_) {}
  if (!peerId) peerId = 'lan-' + crypto.randomBytes(8).toString('hex');
  if (!token) token = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(tokenFile, JSON.stringify({ peerId, token, deviceName }, null, 2), 'utf8');
  } catch (_) {}

  const catalogById = new Map(); // fileId -> { id, path, url, fileName, ext, size, mtimeMs, title, show, season, episode, epTag, quality, subs }
  const udpPeers = new Map();    // peerId -> { deviceName, peerId, ips, port, fileCount, lastSeenAt }
  const activeTransfers = new Map(); // transferId -> { req, writeStream, partPath, cancelled, fileId }

  let server = null;
  let actualPort = 0;
  let udpSock = null;
  let udpTimer = null;
  let started = false;

  function registerCatalog(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const next = new Map();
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
      const subs = findSidecarSubtitles(resolved);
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
    res.setHeader('Access-Control-Allow-Headers', 'Range, X-Deck-Token, X-Deck-Account, Authorization');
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
      res.end(JSON.stringify({ ok: true, deviceName: liveDeviceName, peerId, fileCount: catalogById.size, version: 1 }));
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
      res.end(JSON.stringify({ ok: true, deviceName: liveDeviceName, peerId, items }));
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
      let st;
      try { st = fs.statSync(entry.path); } catch (_) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'File no longer on disk' }));
        return;
      }
      const fileSize = st.size;
      const mime = MIME_BY_EXT[entry.ext] || 'application/octet-stream';
      const rangeHeader = req.headers.range;

      if (rangeHeader) {
        const range = parseRangeHeader(rangeHeader, fileSize);
        if (!range || range.invalid) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + fileSize });
          res.end();
          return;
        }
        const chunkSize = (range.end - range.start) + 1;
        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Length': chunkSize,
          'Content-Range': `bytes ${range.start}-${range.end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        });
        if (req.method === 'HEAD') { res.end(); return; }
        const stream = fs.createReadStream(entry.path, { start: range.start, end: range.end });
        req.on('close', () => { try { stream.destroy(); } catch (_) {} });
        stream.on('error', () => { try { res.end(); } catch (_) {} });
        stream.pipe(res);
        return;
      }

      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': fileSize,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(entry.path);
      req.on('close', () => { try { stream.destroy(); } catch (_) {} });
      stream.on('error', () => { try { res.end(); } catch (_) {} });
      stream.pipe(res);
      return;
    }

    const subMatch = /^\/lan\/sub\/([a-f0-9]{16,32})\/([^/]+)$/i.exec(u.pathname);
    if (subMatch) {
      const entry = catalogById.get(subMatch[1]);
      let wantedName = '';
      try { wantedName = decodeURIComponent(subMatch[2]); } catch (_) { wantedName = subMatch[2]; }
      const sub = entry && Array.isArray(entry.subs) ? entry.subs.find(s => s.name === wantedName) : null;
      if (!sub || !fs.existsSync(sub.fullPath)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const st = fs.statSync(sub.fullPath);
      res.writeHead(200, {
        'Content-Type': MIME_BY_EXT[sub.ext] || 'text/plain; charset=utf-8',
        'Content-Length': st.size,
        'Cache-Control': 'no-store'
      });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(sub.fullPath);
      req.on('close', () => { try { stream.destroy(); } catch (_) {} });
      stream.pipe(res);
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
          const ips = Array.from(new Set([rinfo && rinfo.address, ...(Array.isArray(data.ips) ? data.ips : [])].filter(Boolean)));
          udpPeers.set(data.peerId, {
            peerId: String(data.peerId),
            deviceName: String(data.deviceName || 'Deck PC'),
            ips,
            port: Number(data.port) || 0,
            fileCount: Number(data.fileCount) || 0,
            lastSeenAt: Date.now()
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
      ips: getLanIps(),
      port: actualPort,
      token,
      fileCount: catalogById.size,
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
    // Merge any fresh LAN UDP IP discovered for this peer
    const udpMatch = (peer.peerId && udpPeers.get(peer.peerId)) ||
      Array.from(udpPeers.values()).find(u => u.deviceName.toLowerCase() === String(peer.deviceName || '').toLowerCase());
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
        online: true,
        ip: winner.ip,
        port: winner.port,
        baseUrl: winner.baseUrl,
        token: peer.token,
        accountTag: selfAcct.accountTag || peer.accountTag || '',
        latencyMs: winner.latencyMs,
        fileCount: Array.isArray(cat && cat.items) ? cat.items.length : 0,
        items: Array.isArray(cat && cat.items) ? cat.items : []
      };
    } catch (e) {
      return {
        deviceName: peer.deviceName || 'Unknown PC',
        peerId: peer.peerId || '',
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
    const filtered = list.filter(p => p && p.peerId !== peerId && String(p.deviceName || '').toLowerCase() !== liveDeviceName.toLowerCase());
    const rawResults = await Promise.all(filtered.map(p => probePeer(p)));
    // Deduplicate peers that share the same deviceName (e.g. after reinstall or peerId rotation):
    // always prefer online over offline, then higher fileCount / lower latency.
    const byName = new Map();
    for (const r of rawResults) {
      const nk = String(r.deviceName || r.peerId || '').trim().toLowerCase();
      if (!nk) continue;
      const prev = byName.get(nk);
      if (!prev) { byName.set(nk, r); continue; }
      if (r.online && !prev.online) { byName.set(nk, r); continue; }
      if (r.online === prev.online && (Number(r.fileCount) || 0) > (Number(prev.fileCount) || 0)) {
        byName.set(nk, r);
      }
    }
    const results = Array.from(byName.values());
    const knownIds = new Set(results.map(r => r.peerId).filter(Boolean));
    const knownNames = new Set(results.map(r => String(r.deviceName || '').toLowerCase()).filter(Boolean));
    const now = Date.now();
    for (const u of udpPeers.values()) {
      if (!u || !u.peerId || u.peerId === peerId) continue;
      if ((now - (u.lastSeenAt || 0)) > 60000) continue;
      if (knownIds.has(u.peerId) || knownNames.has(String(u.deviceName || '').toLowerCase())) continue;
      results.push({
        deviceName: u.deviceName || 'Other PC',
        peerId: u.peerId,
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
    return new Promise((resolve, reject) => {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      let existingBytes = 0;
      try {
        if (fs.existsSync(partPath)) {
          const st = fs.statSync(partPath);
          if (st.isFile() && st.size > 0 && (!expectedSize || st.size < expectedSize)) {
            existingBytes = st.size;
          } else {
            fs.unlinkSync(partPath);
          }
        }
      } catch (_) { existingBytes = 0; }

      let u;
      try { u = new URL(urlStr); } catch (e) { return reject(e); }

      const headers = { 'X-Deck-Token': tokenStr };
      const acctTag = o.accountTag || getAccountInfo().accountTag;
      if (acctTag) headers['X-Deck-Account'] = acctTag;
      if (existingBytes > 0) headers.Range = `bytes=${existingBytes}-`;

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
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          res.resume();
          return finish(new Error('HTTP ' + res.statusCode + ' from peer'));
        }
        const resuming = res.statusCode === 206 && existingBytes > 0;
        const startOffset = resuming ? existingBytes : 0;
        const cl = Number(res.headers['content-length']) || 0;
        const totalBytes = cl > 0 ? (startOffset + cl) : (Number(expectedSize) || 0);

        const ws = fs.createWriteStream(partPath, { flags: resuming ? 'a' : 'w' });
        const state = activeTransfers.get(transferId) || {};
        state.writeStream = ws;
        activeTransfers.set(transferId, state);

        let received = startOffset;
        let lastEmit = 0;
        const startedAt = Date.now();
        let bytesSinceStart = 0;

        const emit = (force) => {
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

        ws.on('error', (err) => {
          try { req.destroy(); } catch (_) {}
          finish(err);
        });

        ws.on('finish', () => {
          const stRef = activeTransfers.get(transferId);
          if (stRef && stRef.cancelled) {
            try { fs.unlinkSync(partPath); } catch (_) {}
            return finish(new Error('Cancelled'));
          }
          if (totalBytes > 0 && received !== totalBytes) {
            return finish(new Error(`Incomplete transfer (${received}/${totalBytes} bytes) — click Save again to resume.`));
          }
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            fs.renameSync(partPath, destPath);
          } catch (err) {
            return finish(err);
          }
          finish(null, { destPath, size: received });
        });

        res.on('error', (err) => {
          try { ws.destroy(); } catch (_) {}
          finish(err);
        });
        res.on('aborted', () => {
          try { ws.destroy(); } catch (_) {}
          finish(new Error('Connection interrupted — click Save again to resume.'));
        });

        res.pipe(ws);
      });

      activeTransfers.set(transferId, { req, writeStream: null, partPath, cancelled: false, fileId: o.fileId || '' });

      req.on('timeout', () => {
        req.destroy(new Error('Transfer timed out — click Save again to resume.'));
      });
      req.on('error', (err) => {
        const stRef = activeTransfers.get(transferId);
        if (stRef && stRef.cancelled) {
          try { fs.unlinkSync(partPath); } catch (_) {}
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
    const st = activeTransfers.get(String(transferId || ''));
    if (!st) return { ok: false, error: 'Transfer not active' };
    st.cancelled = true;
    try { if (st.req) st.req.destroy(); } catch (_) {}
    try { if (st.writeStream) st.writeStream.destroy(); } catch (_) {}
    try { if (st.partPath && fs.existsSync(st.partPath)) fs.unlinkSync(st.partPath); } catch (_) {}
    activeTransfers.delete(String(transferId || ''));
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
    requireSyncAccount: !!getSyncAccount,
    getSyncAccount: getSyncAccount || undefined,
    resolve: deps && deps.resolve,
    defaultTransfersDir,
    onProgress: (ev) => {
      try {
        const w = getWin();
        if (w && !w.isDestroyed()) w.webContents.send('lan-download-progress', ev);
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
    const p = Object.assign({}, params || {}, { destDir: (params && params.destDir) || getTransfersDir() });
    return await lan.downloadFromPeer(p);
  });
  ipcMain.handle('lan-download-cancel', async (_e, transferId) => lan.cancelDownload(transferId));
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
