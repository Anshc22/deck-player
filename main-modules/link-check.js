// Library health: is a saved link still alive? Checks one URL at a time (the
// renderer paces it) with the cheapest key-free probe per platform.
//   status: ok | dead (deleted / not found) | private | inactive (channel silent for months) | offline (share not reachable) | unknown
'use strict';
const fs = require('fs');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const TW_CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const to = (ms) => AbortSignal.timeout(ms);

async function gql(query) {
  const res = await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-Id': TW_CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }), signal: to(10000) });
  const j = await res.json();
  return j && j.data;
}

async function ytVideo(id) {
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { headers: { 'User-Agent': UA }, signal: to(10000) });
    if (r.status === 200) return { status: 'ok' };
    if (r.status === 404) return { status: 'dead', reason: 'video deleted or never existed' };
  } catch (_) { return { status: 'unknown', reason: 'network' }; }
  // 401: private, or just embedding disabled — the watch page knows.
  try {
    const r = await fetch('https://www.youtube.com/watch?v=' + id + '&hl=en', { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, signal: to(12000) });
    const html = await r.text();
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
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, redirect: 'follow', signal: to(12000) });
    if (r.status === 404) return { status: 'dead', reason: 'channel not found' };
    if (r.status >= 500 || r.status === 429) return { status: 'unknown', reason: 'HTTP ' + r.status };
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
    return r.status;
  } catch (_) { return 0; }
}
async function generic(url) {
  try {
    let r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, redirect: 'follow', signal: to(10000) });
    if (r.status === 405 || r.status === 403 || r.status === 501) r = await fetch(url, { headers: { 'User-Agent': UA, Range: 'bytes=0-0' }, redirect: 'follow', signal: to(10000) });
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
      let p = decodeURIComponent(U.pathname);
      if (process.platform === 'win32') p = U.host ? '\\\\' + U.host + p.replace(/\//g, '\\') : p.replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\');
      if (fs.existsSync(p)) return { status: 'ok' };
      return /^\\\\/.test(p) ? { status: 'offline', reason: 'network share not reachable, or file moved' } : { status: 'dead', reason: 'file no longer there' };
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
    if (parts[0] === 'video' && parts[1]) { const s = await kickGet('https://kick.com/api/v1/video/' + encodeURIComponent(parts[1])); return s === 200 ? { status: 'ok' } : s === 404 ? { status: 'dead', reason: 'VOD not found' } : { status: 'unknown', reason: s ? 'HTTP ' + s : 'network' }; }
    if (parts[1] === 'videos' && parts[2]) return { status: 'unknown', reason: 'Kick page links cannot be checked without playing them' };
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
module.exports = { register, check };
