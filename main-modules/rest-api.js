// Deck local automation API: REST + Server-Sent Events on 127.0.0.1.
// Loopback only, token-gated. Reuses the existing deck-remote-cmd channel:
// commands are forwarded to the main window, which already owns every
// player/queue action. Status answers come from the renderer's periodic
// state push (cached here, stamped with its age).
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

function tokenPath(userData) { return path.join(userData, 'deck-rest-token'); }
function loadToken(userData) {
  try {
    const p = tokenPath(userData);
    if (fs.existsSync(p)) {
      const t = String(fs.readFileSync(p, 'utf8')).trim();
      if (/^[a-f0-9]{32,}$/.test(t)) return t;
    }
    const t = crypto.randomBytes(24).toString('hex');
    try { fs.writeFileSync(p, t, { mode: 0o600 }); } catch (_) { fs.writeFileSync(p, t); }
    return t;
  } catch (_) { return crypto.randomBytes(24).toString('hex'); }
}

function start({ app, getWindow, restOn, log = () => {} }) {
  const userData = app.getPath('userData');
  const token = loadToken(userData);
  let lastState = null; // { snap, at }
  const sseClients = new Set();
  let server = null, port = 0;

  function broadcast(obj) {
    const line = 'data: ' + JSON.stringify(obj) + '\n\n';
    sseClients.forEach((res) => { try { res.write(line); } catch (_) {} });
  }
  function pushState(snap) {
    lastState = { snap, at: Date.now() };
    broadcast({ type: 'state', at: lastState.at, state: snap });
  }
  function sendCmd(cmd) {
    try {
      const w = getWindow();
      if (!w || w.isDestroyed()) return { ok: false, error: 'main window unavailable' };
      w.webContents.send('deck-remote-cmd', cmd);
      return { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  }
  function readBody(req) {
    return new Promise((resolve) => {
      let settled = false, bytes = 0;
      const chunks = [];
      const done = (val) => { if (settled) return; settled = true; clearTimeout(timer); resolve(val); };
      const timer = setTimeout(() => { try { req.destroy(); } catch (_) {} done(null); }, 10000);
      req.on('data', (c) => {
        const b = Buffer.isBuffer(c) ? c : Buffer.from(String(c), 'utf8');
        bytes += b.length;
        if (bytes > 256 * 1024) { try { req.destroy(); } catch (_) {} done(null); return; }
        chunks.push(b);
      });
      req.on('end', () => {
        if (!bytes) return done({});
        try { done(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (_) { done(null); }
      });
      req.on('error', () => done(null));
    });
  }
  function safeEqual(a, b) {
    try {
      const ba = Buffer.from(String(a || ''), 'utf8');
      const bb = Buffer.from(String(b || ''), 'utf8');
      return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
    } catch (_) { return false; }
  }
  function bearer(req) {
    const h = String(req.headers.authorization || '');
    return /^bearer /i.test(h) && safeEqual(h.slice(7).trim(), token);
  }
  function close() {
    try {
      sseClients.forEach((res) => { try { res.end(); } catch (_) {} });
      sseClients.clear();
      if (server && server.listening) {
        server.close();
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      }
    } catch (_) {}
  }
  try { if (app && typeof app.once === 'function') app.once('will-quit', close); } catch (_) {}

  server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '').trim();
      if (!host || !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'forbidden host' }));
        return;
      }
      if (restOn() === false) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'rest api disabled' }));
        return;
      }
      const u = new URL(req.url, 'http://x');
      const p = u.pathname;
      const reqOrigin = String(req.headers.origin || '');
      if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(reqOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      }
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      if (p === '/' || p === '/api') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ name: 'deck-automation', version: 1, docs: 'GET /api/status, GET /api/events (SSE), POST /api/cmd {type}. Auth: Authorization: Bearer <token>. Token: <profile>/deck-rest-token. Types: play{url,slot}, pause{slot}, toggle-mute{slot}, next, prev, queue-add{url,title}, record{slot,minutes}, stop-record{slot}, chat-send{slot,message}, state-push.' }));
        return;
      }
      if (!bearer(req)) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'bad token' })); return; }
      if (p === '/api/status' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, at: Date.now(), ageMs: lastState ? Date.now() - lastState.at : null, state: lastState ? lastState.snap : null }));
        return;
      }
      if (p === '/api/events' && req.method === 'GET') {
        if (sseClients.size >= 20) { res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'too many event clients' })); return; }
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        sseClients.add(res);
        try { res.write('data: ' + JSON.stringify({ type: 'hello', at: Date.now() }) + '\n\n'); } catch (_) {}
        const hb = setInterval(() => { try { res.write(':hb\n\n'); } catch (_) {} }, 25000);
        if (typeof hb.unref === 'function') hb.unref();
        req.on('close', () => { sseClients.delete(res); clearInterval(hb); });
        res.on('close', () => { sseClients.delete(res); clearInterval(hb); });
        return;
      }
      if (p === '/api/cmd' && req.method === 'POST') {
        const body = await readBody(req);
        if (!body || typeof body.type !== 'string') { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'need JSON {type}' })); return; }
        const allow = ['play', 'pause', 'toggle-mute', 'slot', 'next', 'prev', 'queue-add', 'record', 'stop-record', 'chat-send', 'state-push'];
        if (allow.indexOf(body.type) < 0) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'unknown type' })); return; }
        const r = sendCmd(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(r));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'not found' }));
    } catch (e) { try { res.writeHead(500); res.end('{}'); } catch (_) {} }
  });

  const BASE = 19235;
  return new Promise((resolve) => {
    if (restOn() === false) { log('rest api off'); resolve({ port: 0, token, on: false, pushState, sendCmd, close }); return; }
    let attempt = 0;
    const onListening = () => { log('rest api on 127.0.0.1:' + port); resolve({ port, token, on: true, pushState, sendCmd, close }); };
    server.once('listening', onListening);
    const listen = () => {
      server.once('error', (e) => {
        // Re-arm the one-shot error handler for every bind attempt. Calling
        // server.listen directly here left the second busy port unhandled.
        if (e && e.code === 'EADDRINUSE' && attempt < 3) { attempt++; listen(); }
        else { server.removeListener('listening', onListening); log('rest api failed: ' + ((e && e.message) || e)); resolve({ port: 0, token, on: false, pushState, sendCmd, close }); }
      });
      port = BASE + attempt;
      server.listen(port, '127.0.0.1');
    };
    listen();
  });
}

module.exports = { start, loadToken };
