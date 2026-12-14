// One outbound path for untrusted URLs (audit 2026-12-10 #26):
// every hop is DNS-resolved, every resolved address must be public, and the
// TCP/TLS connection is pinned to a vetted address (explicit IP + Host/SNI
// for the original hostname) so DNS cannot be rebound between check and
// connect. Predicates were moved here from link-check.js; link-check
// re-exports them for existing importers.
'use strict';
const dns = require('node:dns').promises;
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const zlib = require('node:zlib');

// Expand any valid IPv6 literal (including :: compression and dotted-quad
// embedded IPv4 suffix) into 8 uint16 hextets, or null if malformed.
function parseIPv6(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s || net.isIP(s) !== 6) return null;
  if (s.includes('.')) {
    const lastColon = s.lastIndexOf(':');
    if (lastColon < 0) return null;
    const v4 = s.slice(lastColon + 1);
    if (net.isIP(v4) !== 4) return null;
    const o = v4.split('.').map(Number);
    const hi = ((o[0] << 8) | o[1]).toString(16);
    const lo = ((o[2] << 8) | o[3]).toString(16);
    s = s.slice(0, lastColon + 1) + hi + ':' + lo;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  let parts;
  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves[1] ? halves[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    parts = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    parts = halves[0].split(':');
    if (parts.length !== 8) return null;
  }
  const groups = new Array(8);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-f]{1,4}$/.test(parts[i])) return null;
    groups[i] = parseInt(parts[i], 16);
  }
  return groups;
}

function normalizeHost(rawHost) {
  let h = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (net.isIP(h) === 6) {
    const g = parseIPv6(h);
    // Only unwrap true IPv4-mapped IPv6 addresses (::ffff:0:0/96), never
    // IPv4-translated (::ffff:0:0:0/96) or arbitrary ::ffff: prefixes.
    if (g && g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
      return ((g[6] >> 8) & 255) + '.' + (g[6] & 255) + '.' + ((g[7] >> 8) & 255) + '.' + (g[7] & 255);
    }
  }
  return h;
}

function isLoopbackHost(rawHost) {
  const h = normalizeHost(rawHost);
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1') return true;
  if (net.isIP(h) === 4) return h.startsWith('127.');
  if (net.isIP(h) === 6) {
    const g = parseIPv6(h);
    return !!(g && g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 && g[7] === 1);
  }
  return false;
}

function isPrivateLanIp(rawHost) {
  const h = normalizeHost(rawHost);
  if (net.isIP(h) !== 4) return false;
  const [a, b] = h.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isPrivateIPv4(h) {
  const [a, b] = h.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0)) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

function isPrivateHost(rawHost) {
  const h = normalizeHost(rawHost);
  if (!h || h.includes('%') || /(^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(h)) return true;
  if (net.isIP(h) === 4) return isPrivateIPv4(h);
  if (net.isIP(h) === 6) {
    const g = parseIPv6(h);
    if (!g) return true;
    // Allow only Global Unicast (2000::/3), rejecting ::, ::1, ::ffff:0:0:0/96
    // (IPv4-translated), 64:ff9b::/96 (NAT64), fc00::/7 (ULA), fe80::/10
    // (link-local), ff00::/8 (multicast), etc.
    if (g[0] < 0x2000 || g[0] > 0x3fff) return true;
    // 2002::/16 (6to4 embeds IPv4)
    if (g[0] === 0x2002) return true;
    // 2001:0000::/32 (Teredo, including compressed 2001::1)
    if (g[0] === 0x2001 && g[1] === 0x0000) return true;
    // 2001:0db8::/32 (Documentation, including 2001:db8::1 & 2001:0db8::1)
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
    // 2001:0002::/48 (Benchmarking) and 2001:0010::/28 (ORCHID)
    if (g[0] === 0x2001 && g[1] === 0x0002 && g[2] === 0x0000) return true;
    if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0010) return true;
    // 3fff::/20 (RFC 9637 Documentation)
    if (g[0] === 0x3fff && g[1] <= 0x0fff) return true;
    return false;
  }
  // Reject malformed IPv6-like strings (e.g. ::ffff:0:127.0.0.1.x) or single-label names.
  if (h.includes(':')) return true;
  return !h.includes('.');
}

function isPublicHostString(rawHost) {
  const h = normalizeHost(rawHost);
  return !!h && !isPrivateHost(h);
}

const addrCache = new Map(); // host -> { addrs, until } (vetted addresses, pinned)
async function resolvePublic(rawHost, opts = {}) {
  const h = normalizeHost(rawHost);
  if (!h || isPrivateHost(h)) throw new Error('blocked private host');
  if (net.isIP(h)) return [{ address: h, family: net.isIP(h) }];
  const now = (opts.now || Date.now)();
  const hit = addrCache.get(h);
  if (hit && hit.until > now) return hit.addrs;
  const lookup = opts.lookup || ((host, o) => dns.lookup(host, o));
  const addrs = await lookup(h, { all: true });
  if (!Array.isArray(addrs) || !addrs.length || addrs.some(a => isPrivateHost(a.address))) throw new Error('blocked private host');
  addrCache.set(h, { addrs, until: now + 60000 });
  if (addrCache.size > 200) addrCache.delete(addrCache.keys().next().value);
  return addrs;
}

async function isPublicHostResolved(rawHost, opts) {
  try { await resolvePublic(rawHost, opts); return true; } catch (_) { return false; }
}

async function resolveAny(rawHost, opts = {}) {
  const h = normalizeHost(rawHost);
  if (net.isIP(h)) return [{ address: h, family: net.isIP(h) }];
  const lookup = opts.lookup || ((host, o) => dns.lookup(host, o));
  const addrs = await lookup(h, { all: true });
  if (!Array.isArray(addrs) || !addrs.length) throw new Error('blocked private host');
  return addrs;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const CROSS_ORIGIN_STRIP = new Set(['cookie', 'authorization', 'proxy-authorization']);

function makeAbortError(signal) {
  const reason = signal && signal.reason;
  if (reason && (reason instanceof Error || (typeof reason === 'object' && typeof reason.name === 'string'))) {
    return reason;
  }
  const err = new Error(reason ? String(reason) : 'The operation was aborted');
  err.name = 'AbortError';
  return err;
}

function makeCompatResponse(body, { status, statusText, headers, url }) {
  const readAll = async () => {
    if (!body) return Buffer.alloc(0);
    const reader = body.getReader();
    const chunks = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value));
      }
    } finally {
      try { reader.releaseLock(); } catch (_) {}
    }
    return Buffer.concat(chunks);
  };
  return {
    ok: false,
    status,
    statusText: String(statusText || ''),
    headers,
    url: String(url || ''),
    body,
    bodyUsed: false,
    async arrayBuffer() {
      this.bodyUsed = true;
      const buf = await readAll();
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
    async text() {
      this.bodyUsed = true;
      return (await readAll()).toString('utf8');
    },
    async json() {
      return JSON.parse(await this.text());
    }
  };
}

function buildDecompressPipeline(res, hdrs) {
  const rawEnc = String((res.headers && res.headers['content-encoding']) || '').trim().toLowerCase();
  if (!rawEnc) return { stream: res, decoders: [] };
  const encodings = rawEnc.split(',').map(s => s.trim()).filter(Boolean);
  if (!encodings.length || !encodings.every(e => e === 'gzip' || e === 'x-gzip' || e === 'deflate' || e === 'br' || e === 'identity')) {
    return { stream: res, decoders: [] };
  }
  const decoders = [];
  let cur = res;
  // Decode outermost encoding first (reverse of Content-Encoding list).
  for (let i = encodings.length - 1; i >= 0; i--) {
    const enc = encodings[i];
    if (enc === 'identity') continue;
    const dec = (enc === 'gzip' || enc === 'x-gzip')
      ? zlib.createGunzip()
      : enc === 'deflate'
        ? zlib.createInflate()
        : zlib.createBrotliDecompress();
    decoders.push(dec);
    cur = cur.pipe(dec);
  }
  if (decoders.length) {
    for (const k of Object.keys(hdrs)) {
      const lk = k.toLowerCase();
      if (lk === 'content-encoding' || lk === 'content-length') delete hdrs[k];
    }
  }
  return { stream: cur, decoders };
}

function singleRequest(proto, addr, port, hostNorm, path, method, headers, opts) {
  return new Promise((resolve, reject) => {
    if (opts.signal && opts.signal.aborted) {
      reject(makeAbortError(opts.signal));
      return;
    }
    const lib = proto === 'https:' ? https : http;
    const reqOpts = { hostname: addr, port, path, method, headers };
    if (proto === 'https:' && net.isIP(hostNorm) !== 4 && net.isIP(hostNorm) !== 6) reqOpts.servername = hostNorm;
    let settled = false;
    let onAbort = null;
    let activeStream = null;
    let activeDecoders = [];
    const cleanup = () => {
      if (opts.signal && onAbort) {
        try { opts.signal.removeEventListener('abort', onAbort); } catch (_) {}
        onAbort = null;
      }
    };
    const destroyAll = (err) => {
      for (const d of activeDecoders) { try { d.destroy(err); } catch (_) {} }
      if (activeStream) { try { activeStream.destroy(err); } catch (_) {} }
      try { req.destroy(err); } catch (_) {}
    };
    const req = lib.request(reqOpts, (res) => {
      try {
        const status = Number(res.statusCode) || 0;
        const hdrs = {};
        for (const [k, v] of Object.entries(res.headers || {})) {
          if (v !== undefined) hdrs[k] = Array.isArray(v) ? v.join(', ') : String(v);
        }
        const nullBody = status === 204 || status === 205 || status === 304 || (status >= 100 && status < 200) || method === 'HEAD';
        let body = null;
        if (!nullBody) {
          const { stream, decoders } = buildDecompressPipeline(res, hdrs);
          activeStream = stream;
          activeDecoders = decoders;
          body = new ReadableStream({
            start(controller) {
              let closed = false;
              const failStream = (err) => {
                if (closed) return;
                closed = true;
                cleanup();
                for (const d of decoders) { try { d.destroy(); } catch (_) {} }
                try { res.destroy(); } catch (_) {}
                try { controller.error(err); } catch (_) {}
              };
              res.on('error', failStream);
              for (const d of decoders) d.on('error', failStream);
              stream.on('data', chunk => {
                if (closed) return;
                try { controller.enqueue(new Uint8Array(chunk)); } catch (_) { return; }
                if (controller.desiredSize !== null && controller.desiredSize <= 0) stream.pause();
              });
              stream.on('end', () => {
                if (closed) return;
                closed = true;
                cleanup();
                try { controller.close(); } catch (_) {}
              });
              stream.on('close', () => { cleanup(); });
              if (stream !== res) res.on('close', () => { cleanup(); });
            },
            pull() { try { stream.resume(); } catch (_) {} },
            cancel() {
              cleanup();
              destroyAll();
            }
          });
        } else {
          res.once('end', cleanup);
          res.once('close', cleanup);
          res.resume();
        }
        const safeHeaders = new Headers();
        for (const [k, v] of Object.entries(hdrs)) {
          try { safeHeaders.append(k, v); } catch (_) {}
        }
        const statusText = String(res.statusMessage || '').replace(/[^\t\x20-\x7e\x80-\xff]/g, '');
        let responseObj;
        if (status >= 200 && status <= 599) {
          try {
            responseObj = new Response(body, { status, statusText, headers: safeHeaders });
          } catch (_) {
            responseObj = makeCompatResponse(body, { status, statusText, headers: safeHeaders, url: opts._url || '' });
          }
        } else {
          responseObj = makeCompatResponse(body, { status, statusText, headers: safeHeaders, url: opts._url || '' });
        }
        settled = true;
        resolve(responseObj);
      } catch (err) {
        cleanup();
        try { res.destroy(); } catch (_) {}
        try { req.destroy(); } catch (_) {}
        if (!settled) { settled = true; reject(err); }
      }
    });
    req.on('error', (err) => {
      cleanup();
      if (!settled) { settled = true; reject(err); }
    });
    req.on('close', cleanup);
    if (opts.signal) {
      onAbort = () => {
        const abortErr = makeAbortError(opts.signal);
        cleanup();
        destroyAll(abortErr);
        if (!settled) { settled = true; reject(abortErr); }
      };
      if (opts.signal.aborted) {
        onAbort();
        return;
      }
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }
    if (opts.body != null) req.write(opts.body);
    req.end();
  });
}

// Single request, no redirect following. opts: method, headers, body,
// signal, httpsOnly, allowLoopback (skip public check, pin resolved addr),
// lookup/now (injection for tests).
async function pinnedFetch(rawUrl, opts = {}) {
  const u = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl || ''));
  const proto = String(u.protocol || '').toLowerCase();
  if (proto !== 'http:' && proto !== 'https:') throw new Error('blocked protocol');
  const hostNorm = normalizeHost(u.hostname);
  const loopback = !!opts.allowLoopback && isLoopbackHost(hostNorm);
  if (opts.httpsOnly && proto !== 'https:' && !loopback) throw new Error('blocked protocol');
  const addrs = loopback ? await resolveAny(hostNorm, opts) : await resolvePublic(hostNorm, opts);
  const port = u.port ? Number(u.port) : (proto === 'https:' ? 443 : 80);
  const path = (u.pathname || '/') + (u.search || '');
  const headers = {};
  let hasAcceptEnc = false;
  for (const [k, v] of Object.entries(opts.headers || {})) {
    const lk = k.toLowerCase();
    if (lk === 'host') continue;
    if (lk === 'accept-encoding') hasAcceptEnc = true;
    headers[k] = v;
  }
  headers.host = u.host;
  if (!hasAcceptEnc) headers['accept-encoding'] = 'gzip, deflate, br';
  const method = String(opts.method || 'GET').toUpperCase();
  const reqOpts = Object.assign({}, opts, { _url: u.href });
  let lastErr = null;
  for (const addr of addrs.slice(0, 3)) {
    try {
      return await singleRequest(proto, addr.address, port, hostNorm, path, method, headers, reqOpts);
    } catch (e) {
      lastErr = e;
      if (opts.signal && opts.signal.aborted) throw e;
    }
  }
  throw lastErr || new Error('blocked private host');
}

// Redirect-following fetch returning { res, url } (final URL). Error
// messages match the previous safePublicFetch contract.
async function fetchPublic(rawUrl, opts = {}) {
  const maxHops = Number.isFinite(opts.maxHops) ? opts.maxHops : 5;
  const httpsOnly = !!opts.httpsOnly;
  const allowLoopbackInitial = !!opts.allowLoopbackInitial;
  let cur = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl || ''));
  const initialLoopback = allowLoopbackInitial && isLoopbackHost(cur.hostname);
  let curMethod = String(opts.method || 'GET').toUpperCase();
  let curHeaders = Object.assign({}, opts.headers || {});
  let curBody = opts.body;
  for (let hop = 0; hop <= maxHops; hop++) {
    const loopbackHop = initialLoopback && isLoopbackHost(cur.hostname);
    const protoOk = httpsOnly
      ? (cur.protocol === 'https:' || (loopbackHop && cur.protocol === 'http:'))
      : (cur.protocol === 'https:' || cur.protocol === 'http:');
    if (!protoOk) throw new Error(hop === 0 ? 'blocked protocol' : 'redirect blocked');
    let res;
    try {
      res = await pinnedFetch(cur, Object.assign({}, opts, {
        method: curMethod,
        headers: curHeaders,
        body: curBody,
        allowLoopback: loopbackHop
      }));
    } catch (e) {
      if (e && e.message === 'blocked private host') throw new Error(hop === 0 ? 'blocked private host' : 'redirect blocked');
      throw e;
    }
    const loc = res.headers.get('location');
    if (REDIRECT_STATUSES.has(res.status) && loc) {
      try { await res.body?.cancel?.(); } catch (_) {}
      if (hop === maxHops) throw new Error('too many redirects');
      const nextUrl = new URL(loc, cur.href);
      if (nextUrl.origin !== cur.origin) {
        for (const k of Object.keys(curHeaders)) {
          if (CROSS_ORIGIN_STRIP.has(k.toLowerCase())) delete curHeaders[k];
        }
      }
      if ((res.status === 303 && curMethod !== 'HEAD') || ((res.status === 301 || res.status === 302) && curMethod === 'POST')) {
        curMethod = 'GET';
        curBody = undefined;
        for (const k of Object.keys(curHeaders)) {
          const lk = k.toLowerCase();
          if (lk === 'content-length' || lk === 'content-type') delete curHeaders[k];
        }
      }
      cur = nextUrl;
      continue;
    }
    return { res, url: cur.href };
  }
  throw new Error('too many redirects');
}

module.exports = { normalizeHost, isPrivateHost, isLoopbackHost, isPrivateLanIp, isPublicHostString, resolvePublic, isPublicHostResolved, pinnedFetch, fetchPublic };
