// Library health: is a saved link still alive? Checks one URL at a time (the
// renderer paces it) with the cheapest key-free probe per platform.
//   status: ok | dead (deleted / not found) | private | inactive (channel silent for months) | offline (share not reachable) | unknown
'use strict';
const fs = require('fs');
const { normalizeHost, isPrivateHost, isLoopbackHost, isPrivateLanIp, isPublicHostResolved, fetchPublic } = require('./fetch-public');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const TW_CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const to = (ms) => AbortSignal.timeout(ms);

// Predicates + pinned transport live in fetch-public.js (re-exported below).
async function safePublicFetch(rawUrl, opts = {}) {
  return fetchPublic(rawUrl, opts);
}

async function readBoundedBuffer(res, maxBytes) {
  const cl = Number(res && res.headers && res.headers.get('content-length') || 0);
  if (Number.isFinite(cl) && cl > maxBytes) {
    try { await res.body?.cancel?.(); } catch (_) {}
    throw new Error('response too large');
  }
  if (res && res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (_) {}
          throw new Error('response too large');
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      try { reader.releaseLock(); } catch (_) {}
    }
    return Buffer.concat(chunks);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error('response too large');
  return buf;
}

async function readBoundedText(res, maxBytes) {
  return (await readBoundedBuffer(res, maxBytes)).toString('utf8');
}

async function gql(query) {
  const res = await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-Id': TW_CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }), signal: to(10000) });
  const j = await res.json();
  return j && j.data;
}

async function ytVideo(id) {
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { headers: { 'User-Agent': UA }, signal: to(10000) });
    const s = r.status;
    try { await r.body?.cancel?.(); } catch (_) {}
    if (s === 200) return { status: 'ok' };
    if (s === 404) return { status: 'dead', reason: 'video deleted or never existed' };
  } catch (_) { return { status: 'unknown', reason: 'network' }; }
  // 401: private, or just embedding disabled — the watch page knows.
  try {
    const r = await fetch('https://www.youtube.com/watch?v=' + id + '&hl=en', { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, signal: to(12000) });
    const html = await readBoundedText(r, 2 * 1024 * 1024);
    const m = html.match(/"playabilityStatus":\{"status":"(\w+)"(?:,"reason":"([^"]*)")?/);
    const st = m && m[1], why = (m && m[2]) || '';
    if (st === 'OK' || st === 'LIVE_STREAM_OFFLINE') return { status: 'ok', reason: 'embedding disabled by the owner' };
    if (/private/i.test(why)) return { status: 'private', reason: why };
    if (/age|sign in to confirm|members|premium/i.test(why)) return { status: 'ok', reason: why };
    if (st === 'ERROR' || st === 'UNPLAYABLE') return { status: 'dead', reason: why || 'video unavailable' };
    return { status: 'unknown', reason: why || st || 'unreadable' };
  } catch (_) { return { status: 'unknown', reason: 'network' }; }
}
async function ytChannel(url) {
  try {
    const { res: r } = await safePublicFetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, signal: to(12000) });
    const s = r.status;
    try { await r.body?.cancel?.(); } catch (_) {}
    if (s === 404) return { status: 'dead', reason: 'channel not found' };
    if (s >= 500 || s === 429) return { status: 'unknown', reason: 'HTTP ' + s };
    return { status: 'ok' };
  } catch (_) { return { status: 'unknown', reason: 'network' }; }
}
async function twitchChannel(login) {
  const d = await gql('{user(login:' + JSON.stringify(login) + '){id lastBroadcast{startedAt}}}');
  if (!d) return { status: 'unknown', reason: 'no answer' };
  if (!d.user) return { status: 'dead', reason: 'channel not found (renamed or banned)' };
  const at = d.user.lastBroadcast && Date.parse(d.user.lastBroadcast.startedAt);
  if (at && Date.now() - at > 240 * 86400000) return { status: 'inactive', reason: 'last streamed ' + Math.round((Date.now() - at) / 86400000) + ' days ago' };
  return { status: 'ok' };
}
async function twitchVod(id) {
  const d = await gql('{video(id:' + JSON.stringify(id) + '){id}}');
  if (!d) return { status: 'unknown', reason: 'no answer' };
  return d.video ? { status: 'ok' } : { status: 'dead', reason: 'VOD deleted or expired' };
}
async function twitchClip(slug) {
  const d = await gql('{clip(slug:' + JSON.stringify(slug) + '){id}}');
  if (!d) return { status: 'unknown', reason: 'no answer' };
  return d.clip ? { status: 'ok' } : { status: 'dead', reason: 'clip deleted' };
}
async function kickGet(u) {
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'DeckPlayer/1.0', Accept: 'application/json' }, signal: to(10000) });
    const s = r.status;
    try { await r.body?.cancel?.(); } catch (_) {}
    return s;
  } catch (_) { return 0; }
}
async function kickPage(u) {
  try {
    const { res: r } = await safePublicFetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: to(10000) });
    const s = r.status;
    try { await r.body?.cancel?.(); } catch (_) {}
    return s === 200 ? { status: 'ok' } : s === 404 ? { status: 'dead', reason: 'VOD not found' } : { status: 'unknown', reason: 'HTTP ' + s };
  } catch (_) { return { status: 'unknown', reason: 'network' }; }
}
async function generic(url) {
  try {
    let { res: r } = await safePublicFetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: to(10000) });
    if (r.status === 405 || r.status === 403 || r.status === 501) {
      try { await r.body?.cancel?.(); } catch (_) {}
      ({ res: r } = await safePublicFetch(url, { headers: { 'User-Agent': UA, Range: 'bytes=0-0' }, signal: to(10000) }));
    }
    try { await r.body?.cancel?.(); } catch (_) {}
    if (r.status === 404 || r.status === 410) return { status: 'dead', reason: 'HTTP ' + r.status };
    if (r.status >= 400) return { status: 'unknown', reason: 'HTTP ' + r.status };
    return { status: 'ok' };
  } catch (_) { return { status: 'unknown', reason: 'not reachable' }; }
}

async function check(url) {
  url = String(url || '').trim();
  if (/^file:\/\//i.test(url)) {
    try {
      const U = new URL(url);
      if (U.host && U.host.toLowerCase() !== 'localhost') {
        return { status: 'unknown', reason: 'network share check blocked' };
      }
      let p = decodeURIComponent(U.pathname);
      if (process.platform === 'win32') p = p.replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\');
      if (fs.existsSync(p)) return { status: 'ok' };
      return { status: 'dead', reason: 'file no longer there' };
    } catch (_) { return { status: 'unknown' }; }
  }
  let u;
  try { u = new URL(url); } catch (_) { return { status: 'unknown', reason: 'not a link' }; }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' && parts[0]) return ytVideo(parts[0]);
  if (host === 'youtube.com' || host === 'music.youtube.com') {
    if (u.pathname === '/watch' && u.searchParams.get('v')) return ytVideo(u.searchParams.get('v'));
    if (/^(embed|live|shorts)$/.test(parts[0]) && parts[1] && /^[\w-]{11}$/.test(parts[1])) return ytVideo(parts[1]);
    if (/^@|^channel$|^c$|^user$/.test(parts[0] || '')) return ytChannel('https://www.youtube.com/' + parts.slice(0, parts[0].charAt(0) === '@' ? 1 : 2).join('/'));
    return { status: 'unknown', reason: 'not checked' };
  }
  if (host === 'clips.twitch.tv' && parts[0]) return twitchClip(parts[0]);
  if (host === 'twitch.tv') {
    if (parts[0] === 'videos' && /^\d+$/.test(parts[1] || '')) return twitchVod(parts[1]);
    if (parts[1] === 'clip' && parts[2]) return twitchClip(parts[2]);
    if (parts.length === 1 && /^[A-Za-z0-9_]{2,30}$/.test(parts[0])) return twitchChannel(parts[0].toLowerCase());
    return { status: 'unknown', reason: 'not checked' };
  }
  if (host === 'kick.com') {
    if (parts[0] === 'video' && parts[1]) return kickPage('https://kick.com/video/' + encodeURIComponent(parts[1]));
    if (parts[1] === 'videos' && parts[2]) return kickPage('https://kick.com/' + encodeURIComponent(parts[0]) + '/videos/' + encodeURIComponent(parts[2]));
    if (parts.length === 1) { const s = await kickGet('https://kick.com/api/v2/channels/' + encodeURIComponent(parts[0].toLowerCase())); return s === 200 ? { status: 'ok' } : s === 404 ? { status: 'dead', reason: 'channel not found' } : { status: 'unknown', reason: s ? 'HTTP ' + s : 'network' }; }
    return { status: 'unknown', reason: 'not checked' };
  }
  if (/^https?:$/.test(u.protocol) && /\.(m3u8|mpd|mp4|m4v|mkv|webm|mov|mp3|m4a|flac|ogg|opus|wav)(\?|$|#)/i.test(url)) return generic(url.replace(/#.*$/, ''));
  return { status: 'unknown', reason: 'not checked' };
}

function register(ipcMain) {
  ipcMain.handle('link-check', async (_e, url) => {
    try { return Object.assign({ ok: true }, await check(url)); } catch (e) { return { ok: true, status: 'unknown', reason: String((e && e.message) || e).slice(0, 80) }; }
  });
}
module.exports = { register, check, normalizeHost, isPrivateHost, isLoopbackHost, isPrivateLanIp, isPublicHostResolved, safePublicFetch, readBoundedBuffer, readBoundedText };
