// X (Twitter) video resolve, key-free via the fxtwitter API: status URL or
// bare id -> best mp4 (+ m3u8 fallback), thumbnail, title, author.
// IPC: x-resolve { url|id, mock } -> { ok, user, id, title, mp4, hls, thumb,
//   dur, views, author, url } | { ok:false, error }
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

async function fetchJson(url, ms) {
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, ms || 14000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(to); }
}
const clean = (s) => String(s == null ? '' : s).trim();

// user + numeric id from a status URL, a bare id, or { user, id }.
function xParts(input) {
  if (input && typeof input === 'object') {
    const id = clean(input.id).match(/(\d{10,25})/);
    return id ? { user: clean(input.user).replace(/^@/, '') || null, id: id[1] } : null;
  }
  const t = clean(input);
  const idOnly = t.match(/^(\d{10,25})$/);
  if (idOnly) return { user: null, id: idOnly[1] };
  try {
    const u = new URL(/^https?:/i.test(t) ? t : 'https://' + t);
    if (!/^(www\.|m\.|mobile\.)?(x|twitter)\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/\/status\/(\d{10,25})/) || u.pathname.match(/\/i\/status\/(\d{10,25})/);
    if (!m) return null;
    const um = u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\//);
    return { user: um ? um[1] : null, id: m[1] };
  } catch (_) { return null; }
}

function pickVideo(v) {
  if (!v || typeof v !== 'object') return null;
  const formats = Array.isArray(v.formats) ? v.formats : (Array.isArray(v.variants) ? v.variants : []);
  const mp4s = formats.filter(f => f && /mp4/i.test(f.container || f.content_type || '') && /^https?:/i.test(f.url));
  mp4s.sort((a, b) => (+b.bitrate || 0) - (+a.bitrate || 0));
  // Prefer 1080p-or-under for sanity; otherwise take the best available.
  const heightOf = (u) => { const m = String(u || '').match(/(\d{3,4})x(\d{3,4})/); return m ? +m[2] : null; };
  const sane = mp4s.find(f => { const h = heightOf(f.url); return h != null && h <= 1080; });
  const mp4 = (sane || mp4s[0] || {}).url || null;
  const rawHls = (formats.find(f => f && /m3u8|mpegURL/i.test(f.container || f.content_type || '')) || {}).url || null;
  const hls = rawHls && /^https?:/i.test(rawHls) ? rawHls : null;
  const rawThumb = clean(v.thumbnail_url);
  const thumb = /^https?:/i.test(rawThumb) ? rawThumb : '';
  if (!mp4 && !hls) return null;
  return { mp4, hls, thumb, dur: Math.round(+v.duration || 0) || null };
}

async function xResolve(input, mock) {
  const p = xParts(input);
  if (mock === 'sample') {
    return { ok: true, user: (p && p.user) || 'sample', id: (p && p.id) || '123', title: 'Sample X video', mp4: 'https://example.com/x-sample.mp4', hls: null, thumb: '', dur: 30, views: 0, author: 'sample', url: 'https://x.com/sample/status/123', via: 'sample' };
  }
  if (!p) return { ok: false, error: 'need an x.com / twitter.com status link (photo-only tweets have no video)' };
  const tries = [];
  if (p.user) tries.push('https://api.fxtwitter.com/' + encodeURIComponent(p.user) + '/status/' + p.id);
  else tries.push('https://api.fxtwitter.com/status/' + p.id);
  tries.push('https://api.vxtwitter.com/' + (p.user ? encodeURIComponent(p.user) + '/' : '') + 'status/' + p.id);
  let lastErr = 'unreadable';
  for (const u of tries) {
    try {
      const j = await fetchJson(u);
      if (j && j.code === 200 && j.tweet) {
        const t = j.tweet;
        const media = (t.media && (t.media.videos || t.media.all)) || [];
        const vid = media.map(pickVideo).find(Boolean);
        if (!vid) return { ok: false, error: 'no video in this tweet (text/photo only?)' };
        const au = t.author || {};
        return {
          ok: true, user: au.screen_name || p.user || '', id: t.id || p.id,
          title: clean(t.text).split('\n')[0].slice(0, 120) || 'X video',
          mp4: vid.mp4, hls: vid.hls, thumb: vid.thumb, dur: vid.dur,
          views: +t.views || 0, author: au.name || au.screen_name || '',
          url: 'https://x.com/' + (au.screen_name || p.user || 'i') + '/status/' + (t.id || p.id), via: u
        };
      }
      // vxtwitter fallback schema: media_extended[]
      if (j && Array.isArray(j.media_extended)) {
        const vm = j.media_extended.find(m => m && (m.type === 'video' || m.type === 'gif') && /^https?:/i.test(m.url || ''));
        if (!vm) return { ok: false, error: 'no video in this tweet (text/photo only?)' };
        const rawThumb = clean(vm.thumbnail_url);
        const user = clean(j.user_screen_name || p.user);
        return {
          ok: true, user, id: clean(j.tweetID || p.id),
          title: clean(j.text).split('\n')[0].slice(0, 120) || 'X video',
          mp4: vm.url, hls: null, thumb: /^https?:/i.test(rawThumb) ? rawThumb : '',
          dur: Math.round((+vm.duration_millis || 0) / 1000) || null,
          views: 0, author: clean(j.user_name || user),
          url: 'https://x.com/' + (user || 'i') + '/status/' + (clean(j.tweetID) || p.id), via: u
        };
      }
      lastErr = (j && j.message) || 'no tweet';
    } catch (e) { lastErr = String((e && e.message) || e).slice(0, 80); }
  }
  return { ok: false, error: lastErr };
}

function register(ipcMain) {
  ipcMain.handle('x-resolve', async (_e, p) => {
    try {
      p = p || {};
      return await xResolve(p.url != null ? p.url : p, p.mock);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
}

module.exports = { register, xParts, pickVideo, xResolve };
