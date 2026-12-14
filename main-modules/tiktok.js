// TikTok LIVE support (nothing key-based exists: TikTok offers no public live
// API). The main process fetches the channel's LIVE page HTML and extracts the
// room + HLS pull URL from the rehydration JSON, so the renderer can play the
// live natively through hls.js. Falls back cleanly when offline / not live.
// IPC: tiktok-live { user|url, mock } ->
//   { ok, user, live, hls, flv, roomId, title, avatar, url } | { ok:false, error }
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 TikTokDeck/1.0';

async function fetchText(url, ms) {
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, ms || 14000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(to); }
}
const clean = (s) => String(s == null ? '' : s).trim();

// user from @handle, /@handle[/live|/video/id], vm/tiktok short links stay opaque.
function userOf(input) {
  const t = clean(input);
  if (/^@[A-Za-z0-9_.]{1,24}$/.test(t)) return t.slice(1);
  try {
    const u = new URL(/^https?:/i.test(t) ? t : 'https://' + t);
    const host = u.hostname.replace(/^www\.|^m\.|^vm\./, '');
    if (host === 'tiktok.com') {
      const m = u.pathname.match(/^\/@([A-Za-z0-9_.]{1,24})/);
      if (m) return m[1];
    }
  } catch (_) {}
  return null;
}

// Pull the LIVE room out of the page's rehydration blob. TikTok renames keys
// often, so match several shapes instead of one exact path.
function parseRoom(html) {
  const texts = [];
  const re = /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html)) && texts.length < 3) texts.push(m[1]);
  if (!texts.length) texts.push(html.slice(0, 500000));
  for (const t of texts) {
    const hls = (t.match(/"(https:[^"]*?\.m3u8[^"]*)"/) || [])[1] ||
      (t.match(/(https:[^"'\s<>]*?\.m3u8[^"'\s<>]*)/) || [])[1] || null;
    const flv = (t.match(/"(https:[^"]*?\.flv[^"]*)"/) || [])[1] || null;
    const roomId = (t.match(/"roomId"\s*:\s*"?(\d{6,})"?/) || [])[1] ||
      (t.match(/"room_id"\s*:\s*"?(\d{6,})"?/) || [])[1] || null;
    const status = (t.match(/"status"\s*:\s*(\d)/) || [])[1];
    const title = (t.match(/"title"\s*:\s*"([^"]{1,140})"/) || [])[1] || '';
    if (hls || roomId) return { hls: hls && hls.replace(/\\u0026/g, '&'), flv, roomId, status: status != null ? +status : null, title };
  }
  return null;
}

async function tiktokLive(input, mock) {
  const user = userOf(input);
  if (mock === 'sample') {
    return { ok: true, user: user || 'sample', live: true, hls: 'https://example.com/tiktok-live.m3u8', flv: null, roomId: '123456', title: 'Sample LIVE', avatar: '', url: 'https://www.tiktok.com/@' + (user || 'sample') + '/live', via: 'sample' };
  }
  if (!user) return { ok: false, error: 'need @user or a tiktok.com/@user link (short vm.tiktok.com links cannot be resolved offline)' };
  const url = 'https://www.tiktok.com/@' + encodeURIComponent(user) + '/live';
  let html;
  try { html = await fetchText(url); }
  catch (e) { return { ok: false, user, live: false, error: String((e && e.message) || e).slice(0, 80), url }; }
  const room = parseRoom(html);
  const avatar = (html.match(/<meta property="og:image" content="([^"]+)"/i) || [])[1] || '';
  const nick = (html.match(/<meta property="og:title" content="([^"]{1,120})"/i) || [])[1] || '';
  if (!room) {
    const offAir = /user (isn't|is not) live|offline|no live/i.test(html.slice(0, 200000));
    return { ok: true, user, live: false, hls: null, roomId: null, title: clean(nick), avatar, url, via: 'page', note: offAir ? 'not live right now' : 'no live room found' };
  }
  const live = !!room.hls || room.status === 2 || room.status === 4;
  return { ok: true, user, live, hls: room.hls || null, flv: room.flv || null, roomId: room.roomId, title: clean(room.title || nick).slice(0, 120), avatar, url, via: 'page' };
}

function register(ipcMain) {
  ipcMain.handle('tiktok-live', async (_e, p) => {
    try {
      p = p || {};
      return await tiktokLive(p.url || p.user, p.mock);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
}

module.exports = { register, userOf, parseRoom, tiktokLive };
