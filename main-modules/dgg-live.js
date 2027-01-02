// destiny.gg live chat, read-only, via the main process. The DGG websocket
// (wss://chat.destiny.gg/ws, `TYPE <json>` frames) refuses renderer origins,
// so the socket lives here with an explicit destiny.gg Origin (verified
// 2026-10-05) and the renderer polls `dgg-tail` like the YouTube live-chat
// poller. One shared room: a single socket serves every destiny slot.
// IPC: dgg-tail { since } -> { ok, alive, msgs: [{ seq, id, nick, roles,
//   features, ts, text }] } (msgs after `since`, oldest first).
'use strict';

const DGG_WS = 'wss://chat.destiny.gg/ws';
const MAX = 400;

function create() {
  let sock = null, alive = false, seq = 0, backoff = 0, timer = null, lastErr = '';
  const msgs = [];
  const seen = new Set();
  const roster = new Map();
  let rosterAt = 0;
  let namesAt = 0;
  let namesSeq = 0;
  let lastUsed = 0;
  let idleTimer = null;

  function push(m) {
    if (!m || typeof m !== 'object') return;
    const id = m.id != null ? String(m.id) : '';
    if (!id || seen.has(id)) return;
    seen.add(id);
    seq += 1;
    msgs.push({
      seq, id, nick: String(m.nick || '???'),
      roles: Array.isArray(m.roles) ? m.roles.map(String).slice(0, 8) : [],
      features: Array.isArray(m.features) ? m.features.map(String).slice(0, 12) : [],
      ts: +m.timestamp > 0 ? +m.timestamp : Date.now(),
      text: String(m.data != null ? m.data : '').slice(0, 500)
    });
    if (msgs.length > MAX) { const old = msgs.splice(0, msgs.length - MAX); old.forEach(o => seen.delete(o.id)); }
  }
  function frame(line) {
    if (!line) return;
    const sp = line.indexOf(' ');
    const type = sp < 0 ? line : line.slice(0, sp);
    const payload = sp < 0 ? '' : line.slice(sp + 1);
    try {
      if (type === 'PING' || line === 'PING') { try { sock && sock.send('PONG'); } catch (_) {} return; }
      if (type === 'MSG') {
        const j = JSON.parse(payload);
        push(j);
        try {
          const nick = String((j && j.nick) || '').toLowerCase();
          if (nick) {
            const attrs = (j && j.attributes) || {};
            const watching = Object.prototype.hasOwnProperty.call(attrs, 'watching') ? attrs.watching
              : (Object.prototype.hasOwnProperty.call(j, 'watching') ? j.watching : undefined);
            if (watching !== undefined) {
              const found = roster.get(nick);
              if (found) found.watching = watching;
              else roster.set(nick, { nick: j.nick, watching });
              rosterAt = Date.now();
            }
          }
        } catch (_) {}
        return;
      }
      if (type === 'HISTORY') {
        const arr = JSON.parse(payload);
        (Array.isArray(arr) ? arr : []).forEach(s => {
          try { const t = String(s); const k = t.indexOf(' '); push(JSON.parse(k < 0 ? t : t.slice(k + 1))); } catch (_) {}
        });
      }
      if (type === 'NAMES') {
        try {
          const j = JSON.parse(payload);
          if (j && Array.isArray(j.users) && j.users.length) {
            roster.clear();
            for (const u of j.users) {
              const nick = String((u && u.nick) || '').toLowerCase();
              if (nick) roster.set(nick, u);
            }
            rosterAt = Date.now();
            namesAt = rosterAt;
            namesSeq += 1;
          }
        } catch (_) {}
        return;
      }
      if (type === 'JOIN' || type === 'QUIT' || type === 'UPDATEUSER') {
        try {
          const j = JSON.parse(payload);
          const nick = String((j && j.nick) || '').toLowerCase();
          if (!nick) return;
          const attrs = (j && j.attributes) || {};
          const watching = Object.prototype.hasOwnProperty.call(attrs, 'watching') ? attrs.watching
            : (Object.prototype.hasOwnProperty.call(j, 'watching') ? j.watching : undefined);
          const found = roster.get(nick);
          if (type === 'QUIT') { roster.delete(nick); }
          else if (found) { if (watching !== undefined) found.watching = watching; }
          else if (type === 'JOIN' || (type === 'UPDATEUSER' && watching !== undefined)) roster.set(nick, { nick: j.nick, ...(watching !== undefined ? { watching } : {}) });
          rosterAt = Date.now();
        } catch (_) {}
        return;
      }
    } catch (_) {}
  }
  function close() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
    const ws = sock; sock = null; alive = false;
    try { ws && ws.close(); } catch (_) {}
  }
  let lastRx = 0;
  function connect(forceNow) {
    if (!idleTimer) {
      idleTimer = setInterval(() => {
        const now = Date.now();
        if (lastUsed && now - lastUsed > 5 * 60 * 1000) { close(); return; }
        if (sock && alive && lastRx && now - lastRx > 3 * 60 * 1000) {
          try { sock.close(); } catch (_) {}
        }
      }, 60000);
      if (typeof idleTimer.unref === 'function') idleTimer.unref();
    }
    if (forceNow && timer) { clearTimeout(timer); timer = null; backoff = 0; }
    if (sock || timer) return;
    let ws = null;
    try {
      ws = new WebSocket(DGG_WS, { headers: { Origin: 'https://www.destiny.gg', 'User-Agent': 'DeckPlayer/1.0' } });
    } catch (e) { lastErr = 'ctor: ' + String((e && e.message) || e).slice(0, 100); return schedule(); }
    sock = ws;
    try {
      ws.onopen = () => { alive = true; backoff = 0; lastRx = Date.now(); };
      ws.onmessage = (ev) => { lastRx = Date.now(); String(ev.data || '').split('\n').forEach(frame); };
      ws.onclose = (ev) => { if (sock === ws) { sock = null; alive = false; try { lastErr = 'close code=' + (ev && ev.code); } catch (_) {} schedule(); } };
      ws.onerror = (ev) => { try { lastErr = 'ws error'; } catch (_) {} try { ws.close(); } catch (_) {} };
    } catch (_) { try { ws.close(); } catch (_) {} }
  }
  function schedule() {
    if (timer) return;
    if (lastUsed && Date.now() - lastUsed > 5 * 60 * 1000) { close(); return; }
    const wait = Math.min(30000, 2000 * Math.pow(2, backoff++));
    timer = setTimeout(() => { timer = null; connect(); }, wait);
    if (typeof timer.unref === 'function') timer.unref();
  }
  // What the room is watching (bigscreen order): aggregate the NAMES roster's
  // `watching` fields into per-stream watcher counts, most-watched first.
  function streams() {
    const counts = {};
    for (const u of roster.values()) {
      try {
        const w = u && (Object.prototype.hasOwnProperty.call(u, 'watching') ? u.watching : (u.attributes && u.attributes.watching));
        const p = String((w && w.platform) || '').toLowerCase();
        const id = String((w && w.id) || '').trim();
        if (!id || (p !== 'twitch' && p !== 'youtube' && p !== 'kick' && p !== 'linkers')) continue;
        const k = p + '|' + id.toLowerCase();
        counts[k] = counts[k] || { platform: p, id, watchers: 0 };
        counts[k].watchers++;
      } catch (_) {}
    }
    return Object.values(counts).sort((a, b) => b.watchers - a.watchers).slice(0, 40);
  }
  const linkersCache = new Map();
  async function fetchLinkersMeta(slug, force) {
    const key = String(slug || '').trim().toLowerCase();
    if (!key || !/^[\w-]{1,64}$/.test(key)) return null;
    const cached = linkersCache.get(key);
    if (!force && cached && Date.now() - cached.at < 30000) return cached.meta;
    try {
      let fn = typeof fetch === 'function' ? fetch : null;
      try {
        const { net: eNet, app: eApp } = require('electron');
        if (eApp && typeof eApp.isReady === 'function' && eApp.isReady() && eNet && typeof eNet.fetch === 'function') fn = eNet.fetch.bind(eNet);
      } catch (_) {}
      if (!fn) return cached ? cached.meta : null;
      const res = await fn('https://linkers.ooo/streaming/api/v1/bootstrap?viewer=deck&channel=' + encodeURIComponent(key), {
        headers: { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' },
        signal: AbortSignal.timeout(6000)
      });
      if (!res.ok) {
        const meta = { live: false };
        linkersCache.set(key, { at: Date.now(), meta });
        return meta;
      }
      const j = await res.json().catch(() => null);
      const ch = j && j.channel;
      if (!ch) return cached ? cached.meta : null;
      const st = String(ch.state || '').toLowerCase();
      const live = st === 'live' || st === 'starting' || st === 'reconnecting';
      const vc = ch.viewerCount != null ? Number(ch.viewerCount) : NaN;
      const meta = {
        channelName: typeof ch.name === 'string' && ch.name.trim() ? ch.name.trim() : slug,
        title: typeof ch.title === 'string' ? ch.title.trim() : '',
        live,
        viewers: live && Number.isFinite(vc) && vc >= 0 ? vc : null
      };
      linkersCache.set(key, { at: Date.now(), meta });
      if (linkersCache.size > 60) linkersCache.delete(linkersCache.keys().next().value);
      return meta;
    } catch (_) {
      return cached ? cached.meta : null;
    }
  }
  function register(ipcMain) {
    ipcMain.handle('dgg-tail', async (_e, p) => {
      try {
        lastUsed = Date.now();
        connect();
        const since = Math.max(0, (p && p.since) | 0 || 0);
        return { ok: true, alive, msgs: msgs.filter(m => m.seq > since), diag: lastErr };
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    });
    ipcMain.handle('dgg-streams', async (_e, p) => {
      try {
        lastUsed = Date.now();
        const before = namesSeq;
        const staleNames = !!(sock && namesAt && (Date.now() - namesAt > 45000));
        const refreshing = !!(p && p.refresh) || staleNames;
        if (refreshing && sock) { const old = sock; sock = null; alive = false; try { old.close(); } catch (_) {} }
        connect(refreshing);
        if (!namesSeq || refreshing) {
          const until = Date.now() + 10000;
          while (Date.now() < until && (!namesSeq || (refreshing && namesSeq <= before))) await new Promise(r => setTimeout(r, 150));
        }
        const list = streams();
        const linkersItems = list.filter(s => s.platform === 'linkers');
        if (linkersItems.length) {
          await Promise.all(linkersItems.slice(0, 12).map(async (s) => {
            const meta = await fetchLinkersMeta(s.id, !!(p && p.refresh));
            if (meta) Object.assign(s, meta);
          }));
        }
        const age = rosterAt ? Math.max(0, Date.now() - rosterAt) : -1;
        const namesAge = namesAt ? Math.max(0, Date.now() - namesAt) : -1;
        return { ok: true, alive, hasNames: namesSeq > 0, rosterAgeMs: age, namesAgeMs: namesAge, streams: list, note: list.length ? '' : (alive ? 'the room has nothing countable on its roster right now' : 'not connected to destiny.gg chat yet - try Refresh in a few seconds') };
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    });
  }
  return { register, close };
}

module.exports = { create };
