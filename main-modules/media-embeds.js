// Vimeo / Dailymotion / SoundCloud / Bandcamp / Instagram / Odysee /
// PeerTube: metadata and stream resolving, key-free (oEmbed, public APIs,
// page scrapes).
// IPC:
//   embed-meta { url } -> { ok, platform, title, author, thumb, dur, live }
//   bandcamp-resolve { url } -> { ok, artist, album, art, tracks:[{ title, file, dur, num }] }
//   insta-resolve { url } -> { ok, code, mp4, thumb, title, author } | { ok:false, error }
//   dm-resolve { id } -> { ok, hls, title, author, thumb, dur, live }
//   peertube-resolve { host, id } -> { ok, hls|mp4, title, author, thumb, dur }
//   odysee-meta { url } -> { ok, title, author, thumb, embed }
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const memo = new Map();
// Results are kept for minutes; drop the oldest past a cap so a long
// session of pasted links can't grow this without bound.
function remember(key, v) {
  memo.delete(key);
  memo.set(key, { at: Date.now(), v });
  while (memo.size > 300) memo.delete(memo.keys().next().value);
}

async function get(url, opts) {
  opts = opts || {};
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, opts.ms || 15000);
  try {
    const r = await fetch(url, { headers: Object.assign({ 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, opts.headers || {}), signal: ctrl.signal, redirect: 'follow' });
    const text = await r.text();
    return { ok: r.ok, status: r.status, text, url: r.url };
  } finally { clearTimeout(to); }
}
async function getJson(url, opts) {
  const r = await get(url, Object.assign({ headers: { Accept: 'application/json' } }, opts || {}));
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return JSON.parse(r.text);
}
const clean = (s) => String(s == null ? '' : s).trim();
function htmlDecode(s) {
  return String(s || '').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function metaTag(html, prop) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop.replace(/[:.]/g, '\\$&') + '["\'][^>]*content=["\']([^"\']*)["\']', 'i');
  const re2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + prop.replace(/[:.]/g, '\\$&') + '["\']', 'i');
  const m = re.exec(html) || re2.exec(html);
  return m ? htmlDecode(m[1]) : '';
}
function platformOf(u) {
  let h = '';
  try { h = new URL(u).hostname.replace(/^www\.|^m\./, ''); } catch (_) { return ''; }
  if (/(^|\.)vimeo\.com$/.test(h)) return 'vimeo';
  if (h === 'dailymotion.com' || h === 'dai.ly' || h === 'geo.dailymotion.com') return 'dailymotion';
  if (/(^|\.)soundcloud\.com$/.test(h)) return 'soundcloud';
  if (/\.bandcamp\.com$/.test(h)) return 'bandcamp';
  if (h === 'instagram.com') return 'instagram';
  return '';
}
function dmId(u) {
  try {
    const x = new URL(u);
    if (x.hostname.replace(/^www\./, '') === 'dai.ly') return x.pathname.slice(1).split('/')[0];
    const m = x.pathname.match(/\/(?:embed\/)?video\/([a-z0-9]+)/i);
    if (m) return m[1];
    return x.searchParams.get('video') || '';
  } catch (_) { return ''; }
}

async function embedMeta(url) {
  const p = platformOf(url);
  if (!p) return { ok: false, error: 'not a Vimeo / Dailymotion / SoundCloud / Bandcamp / Instagram link' };
  const key = 'meta|' + url;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 30 * 60000) return hit.v;
  let v = null;
  if (p === 'vimeo') {
    const j = await getJson('https://vimeo.com/api/oembed.json?url=' + encodeURIComponent(url.replace('player.vimeo.com/video/', 'vimeo.com/')));
    v = { ok: true, platform: p, title: clean(j.title), author: clean(j.author_name), thumb: clean(j.thumbnail_url), dur: Math.round(+j.duration || 0) || null, live: /\/event\//.test(url) };
  } else if (p === 'dailymotion') {
    const id = dmId(url);
    if (!id) return { ok: false, error: 'no Dailymotion video id' };
    const j = await getJson('https://api.dailymotion.com/video/' + encodeURIComponent(id) + '?fields=title,duration,owner.screenname,thumbnail_480_url,mode,onair');
    v = { ok: true, platform: p, id, title: clean(j.title), author: clean(j['owner.screenname']), thumb: clean(j.thumbnail_480_url), dur: Math.round(+j.duration || 0) || null, live: j.mode === 'live', onair: !!j.onair };
  } else if (p === 'soundcloud') {
    const j = await getJson('https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(url));
    v = { ok: true, platform: p, title: clean(j.title).replace(/ by [^]+$/, '') || clean(j.title), author: clean(j.author_name), thumb: clean(j.thumbnail_url), dur: null, live: false };
  } else if (p === 'bandcamp') {
    const r = await bandcampResolve(url);
    if (!r.ok) return r;
    const total = r.tracks.reduce((a, t) => a + (t.dur || 0), 0);
    v = { ok: true, platform: p, title: r.album || (r.tracks[0] && r.tracks[0].title) || '', author: r.artist, thumb: r.art, dur: Math.round(total) || null, live: false, tracks: r.tracks.length };
  } else if (p === 'instagram') {
    const r = await instaResolve(url);
    v = r.ok ? { ok: true, platform: p, title: r.title, author: r.author, thumb: r.thumb, dur: null, live: false } : r;
  }
  if (v && v.ok) remember(key, v);
  return v || { ok: false, error: 'no data' };
}

// Bandcamp pages carry the whole release as data-tralbum JSON, with a
// 128 kbps MP3 stream per track (expiring URLs: resolve on load).
async function bandcampResolve(url) {
  let parsed;
  try { parsed = new URL(url); } catch (_) { return { ok: false, error: 'bad Bandcamp link' }; }
  if (!/^https?:$/i.test(parsed.protocol) || !/(?:^|\.)bandcamp\.com$/i.test(parsed.hostname)) {
    return { ok: false, error: 'need a bandcamp.com link' };
  }
  const r = await get(parsed.href);
  if (!r.ok) return { ok: false, error: 'Bandcamp answered HTTP ' + r.status };
  const m = r.text.match(/data-tralbum=(["'])([\s\S]*?)\1/);
  if (!m) return { ok: false, error: 'no release data on that page (custom-domain or merch page?)' };
  let j = null;
  try { j = JSON.parse(htmlDecode(m[2])); } catch (e) { return { ok: false, error: 'release data unreadable' }; }
  const tracks = (j.trackinfo || []).map((t, k) => ({
    title: clean(t.title) || ('Track ' + (k + 1)), num: t.track_num || (k + 1),
    file: (t.file && (t.file['mp3-128'] || t.file[Object.keys(t.file)[0]])) || null, dur: Math.round(+t.duration || 0) || null
  }));
  const playable = tracks.filter(t => t.file);
  if (!playable.length) return { ok: false, error: 'no streamable tracks (preorder or purchase-only)' };
  return {
    ok: true, artist: clean(j.artist), album: clean((j.current && j.current.title) || metaTag(r.text, 'og:title')),
    art: metaTag(r.text, 'og:image'), item: j.item_type || '', tracks: playable
  };
}

// Instagram: public reels expose their MP4 in the embed page. Best effort —
// Instagram changes markup often and rate-limits; callers fall back to
// Instagram's own embed iframe.
function instaCode(u) {
  try { const m = new URL(u).pathname.match(/^\/(?:[A-Za-z0-9_.]+\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/); return m ? { type: m[1] === 'p' ? 'p' : 'reel', code: m[2] } : null; } catch (_) { return null; }
}
function unesc(s) {
  return String(s || '').replace(/\\\\\//g, '/').replace(/\\\//g, '/').replace(/\\\\u0026/g, '&').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
}
function findMp4(text) {
  const at = text.indexOf('video_url');
  const scan = (from) => {
    const seg = text.slice(from, from + 3000);
    const m = seg.match(/https?:(?:\\\\?\/){2}[^"'\s<>]*?\.mp4[^"'\s<>]*/);
    return m ? unesc(m[0]).replace(/\\+$/, '') : '';
  };
  if (at >= 0) { const u = scan(at); if (u) return u; }
  const og = metaTag(text, 'og:video') || metaTag(text, 'og:video:secure_url');
  if (og) return og;
  const v = text.match(/<video[^>]+src=["']([^"']+)["']/i);
  return v ? htmlDecode(v[1]) : '';
}
async function instaResolve(url) {
  const c = instaCode(url);
  if (!c) return { ok: false, error: 'need an instagram.com/reel/… or /p/… link' };
  const key = 'ig|' + c.code;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 20 * 60000) return hit.v;
  const tries = [
    'https://www.instagram.com/' + c.type + '/' + c.code + '/embed/captioned/',
    'https://www.instagram.com/' + c.type + '/' + c.code + '/'
  ];
  let thumb = '', title = '', author = '', lastErr = '';
  for (const t of tries) {
    try {
      const r = await get(t, { ms: 12000 });
      if (!r.ok) { lastErr = 'HTTP ' + r.status; continue; }
      thumb = thumb || unesc((r.text.match(/"display_url"\s*:\s*"([^"]+)"/) || [])[1] || '') || metaTag(r.text, 'og:image');
      title = title || metaTag(r.text, 'og:title') || clean((r.text.match(/class="Caption"[^>]*>([\s\S]{0,200}?)</) || [])[1]);
      author = author || clean((r.text.match(/"username"\s*:\s*"([A-Za-z0-9_.]+)"/) || [])[1]) || clean((r.text.match(/class="UsernameText"[^>]*>([^<]+)</) || [])[1]);
      const mp4 = findMp4(r.text);
      if (mp4 && /^https:\/\//.test(mp4)) {
        const v = { ok: true, code: c.code, type: c.type, mp4, thumb, title: htmlDecode(title).slice(0, 140), author };
        remember(key, v);
        return v;
      }
      lastErr = 'no public video in the page';
    } catch (e) { lastErr = String((e && e.message) || e).slice(0, 80); }
  }
  return { ok: false, code: c.code, type: c.type, thumb, title: htmlDecode(title).slice(0, 140), author, error: lastErr || 'not resolvable' };
}

// Dailymotion: the public player metadata names an HLS manifest. The CDN
// refuses Node's TLS client, so this goes through Chromium's network stack
// (electron.net). Playback then runs in Deck's native player.
async function dmResolve(id) {
  id = clean(id);
  if (!/^[a-z0-9]{5,}$/i.test(id)) return { ok: false, error: 'bad Dailymotion id' };
  const key = 'dm|' + id;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.v;
  let net = null;
  try { net = require('electron').net; } catch (_) {}
  const init = { headers: { 'User-Agent': UA, Referer: 'https://www.dailymotion.com/' }, signal: AbortSignal.timeout(15000) };
  const doFetch = (u) => (net && net.fetch ? net.fetch(u, init) : fetch(u, init));
  const r = await doFetch('https://www.dailymotion.com/player/metadata/video/' + encodeURIComponent(id));
  if (!r.ok) return { ok: false, error: 'Dailymotion answered HTTP ' + r.status };
  const j = await r.json();
  if (j.error) return { ok: false, error: clean(j.error.title || j.error.message || 'video unavailable') };
  const q = j.qualities || {};
  const hls = ((q.auto || []).find(x => /mpegURL/i.test(x.type || '')) || (q.auto || [])[0] || {}).url || '';
  if (!hls) return { ok: false, error: j.protected_delivery ? 'protected video (plays only on Dailymotion)' : 'no stream offered' };
  const thumbs = j.posters || j.thumbnails || {};
  const big = Object.keys(thumbs).map(Number).filter(n => n <= 720).sort((a, b) => b - a)[0];
  const v = { ok: true, id, hls, title: clean(j.title), author: clean(j.owner && (j.owner.screenname || j.owner.username)), thumb: big ? thumbs[big] : '', dur: Math.round(+j.duration || 0) || null, live: j.mode === 'live' || !!j.is_live };
  remember(key, v);
  return v;
}

function register(ipcMain) {
  const wrap = (fn) => async (_e, p) => {
    try { return await fn(p || {}); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) }; }
  };
  ipcMain.handle('embed-meta', wrap((p) => embedMeta(clean(p.url))));
  ipcMain.handle('bandcamp-resolve', wrap((p) => bandcampResolve(clean(p.url))));
  ipcMain.handle('insta-resolve', wrap((p) => instaResolve(clean(p.url))));
  ipcMain.handle('dm-resolve', wrap((p) => dmResolve(p.id)));
  ipcMain.handle('peertube-resolve', wrap((p) => peertubeResolve(clean(p.host), clean(p.id))));
  ipcMain.handle('odysee-meta', wrap((p) => odyseeMeta(clean(p.url))));
  ipcMain.handle('rumble-resolve', wrap((p) => rumbleResolve(clean(p.url))));
}

// PeerTube instances share one documented API: /api/v1/videos/<uuid> names
// the HLS playlist (or progressive MP4s) plus title/author/thumbnail.
function ptId(u) {
  try {
    const x = new URL(u);
    const m = x.pathname.match(/(?:\/videos\/(?:watch|embed)\/|\/w\/)([A-Za-z0-9-]+)/);
    return m ? { host: x.host, id: m[1] } : null;
  } catch (_) { return null; }
}
async function peertubeResolve(host, id) {
  host = clean(host).replace(/\/$/, '').toLowerCase(); id = clean(id);
  if (!host || !/^[a-z0-9.-]+(?::\d{1,5})?$/.test(host) || host.startsWith('.') || host.includes('..') || !/^[A-Za-z0-9-]+$/.test(id)) {
    return { ok: false, error: 'need a PeerTube instance + video id' };
  }
  const hostOnly = host.replace(/:\d+$/, '');
  if (hostOnly === 'localhost' || hostOnly.endsWith('.localhost') || hostOnly.endsWith('.local') || /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(hostOnly)) {
    return { ok: false, error: 'blocked private host' };
  }
  const key = 'pt|' + host + '|' + id;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 20 * 60000) return hit.v;
  const j = await getJson('https://' + host + '/api/v1/videos/' + encodeURIComponent(id));
  const pls = Array.isArray(j.streamingPlaylists) ? j.streamingPlaylists : [];
  const hls = (pls.find(p => /mpegURL|m3u8/i.test(p.type || '') && p.playlistUrl) || pls[0] || {}).playlistUrl || '';
  const resVal = (f) => Number(f && f.resolution && typeof f.resolution === 'object' ? f.resolution.id : f && f.resolution) || 0;
  const files = Array.isArray(j.files) ? j.files.slice().sort((a, b) => resVal(b) - resVal(a)) : [];
  const mp4 = (files.find(f => f.fileUrl) || {}).fileUrl || '';
  if (!hls && !mp4) return { ok: false, error: 'no playable file listed' };
  const thumbs = [j.previewPath, j.thumbnailPath].filter(Boolean);
  const v = {
    ok: true, id, host, hls: hls || null, mp4: mp4 || null,
    title: clean(j.name), author: clean((j.channel && (j.channel.displayName || j.channel.name)) || (j.account && j.account.displayName)),
    thumb: thumbs.length ? 'https://' + host + thumbs[0] : '', dur: Math.round(+j.duration || 0) || null, live: false
  };
  remember(key, v);
  return v;
}

// Odysee publishes an oEmbed endpoint; the player itself is the documented
// $/embed/... iframe. Best effort — failures fall back to the slug label.
function odyseeId(u) {
  try {
    const x = new URL(u);
    if (!/(^|\.)odysee\.com$/.test(x.hostname.replace(/^www\./, ''))) return null;
    const m = x.pathname.match(/\/\$\/embed\/([^/?#]+)/);
    if (m) return { embed: m[1], slug: '' };
    const parts = x.pathname.split('/').filter(Boolean);
    if (parts[0] && parts[0].startsWith('@') && parts[1]) return { embed: '', slug: parts[0] + '/' + parts[1] };
    return null;
  } catch (_) { return null; }
}
async function odyseeMeta(url) {
  url = clean(url);
  const parsed = odyseeId(url);
  if (!parsed) return { ok: false, error: 'need an odysee.com video link' };
  const embedPath = (parsed.embed || parsed.slug).split('/').map(s => encodeURIComponent(s)).join('/');
  try {
    const j = await getJson('https://www.odysee.com/$/oembed?url=' + encodeURIComponent(url) + '&format=json');
    return {
      ok: true, title: clean(j.title), author: clean(j.author_name),
      thumb: clean(j.thumbnail_url), embed: 'https://odysee.com/$/embed/' + embedPath
    };
  } catch (e) {
    const pretty = clean((parsed.slug || parsed.embed || '').split('/').pop()).replace(/[-_]+/g, ' ');
    return { ok: true, title: pretty || 'Odysee video', author: '', thumb: '', embed: 'https://odysee.com/$/embed/' + embedPath, fallback: true };
  }
}

function rumbleEmbed(value) {
  try { const u=new URL(htmlDecode(value).replace(/\\\//g,'/'));return /^https?:$/.test(u.protocol)&&/^(www\.)?rumble\.com$/i.test(u.hostname)&&!u.username&&!u.password&&/^\/embed\/(?:[a-z0-9]+\.)?[a-z0-9]+\/?$/i.test(u.pathname)?'https://rumble.com'+u.pathname+u.search:null; } catch (_) { return null; }
}
function rumblePageEmbed(html) {
  const text=htmlDecode(html).replace(/\\\//g,'/');
  for(const m of text.matchAll(/https?:\/\/(?:www\.)?rumble\.com\/embed\/[^\s"'<>\\]+/gi)){const embed=rumbleEmbed(m[0]);if(embed)return embed;}
  const script=text.match(/Rumble\s*\(\s*["']play["']\s*,\s*\{[^}]*["']?video["']?\s*:\s*["']([a-z0-9]+)["']/i);
  return script?rumbleEmbed('https://rumble.com/embed/'+script[1]+'/'):null;
}
const rumblePending=new Map();
async function rumbleResolve(raw) {
  let url;try{url=new URL(raw);}catch(_){return {ok:false,error:'Use a Rumble video link.'};}
  if(!/^https?:$/.test(url.protocol)||!/^(www\.)?rumble\.com$/i.test(url.hostname)||url.username||url.password)return {ok:false,error:'Use a rumble.com video link.'};
  const direct=rumbleEmbed(url.href);if(direct)return {ok:true,embed:direct};
  if(!/^\/v[a-z0-9]+(?:-[^/]+)?\.html$/i.test(url.pathname))return {ok:false,error:'Use a Rumble watch-page or embed link.'};
  const canonical='https://rumble.com'+url.pathname,key='rumble:'+canonical,hit=memo.get(key);
  if(hit&&Date.now()-hit.at<10*60000)return hit.v;
  if(rumblePending.has(key))return rumblePending.get(key);
  const task=(async()=>{
    try{
      let data=null;try{data=await getJson('https://rumble.com/api/Media/oembed.json?url='+encodeURIComponent(canonical),{ms:8000});}catch(_){}
      let embed=rumblePageEmbed(data?.html||''),page='';
      if(!embed){const response=await get(canonical,{ms:10000});if(response.ok){page=response.text;embed=rumblePageEmbed(page);}}
      if(!embed)return {ok:false,error:'Rumble did not provide a public player. Retry or open the video in your browser.'};
      const result={ok:true,embed,title:clean(data?.title)||metaTag(page,'og:title'),thumb:clean(data?.thumbnail_url)||metaTag(page,'og:image'),author:clean(data?.author_name)};
      remember(key,result);return result;
    }catch(e){return {ok:false,error:'Rumble is unavailable: '+String(e.message||e).slice(0,150)};}
  })();
  rumblePending.set(key,task);try{return await task;}finally{rumblePending.delete(key);}
}
module.exports = { register, dmResolve, embedMeta, bandcampResolve, instaResolve, platformOf, instaCode, findMp4, dmId, peertubeResolve, odyseeMeta, ptId, odyseeId, rumbleResolve, rumbleEmbed, rumblePageEmbed };
