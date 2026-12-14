// Kick clips listing + Twitch/Kick clip -> downloadable mp4 resolution.
// IPC:
//   kick-clips { channel, limit, mock } -> { ok, clips: [{ id, title, url, mp4, thumb, dur, views, ts }] }
//   clip-resolve { url, mock } -> { ok, mp4, title, thumb } (Twitch clip pages
//     embed the mp4 in their HTML; Kick clip pages link the file directly.)
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

async function fetchText(url, ms) {
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, ms || 14000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/json', Referer: 'https://kick.com/' }, redirect: 'follow', signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(to); }
}
async function fetchJson(url, ms) {
  const t = await fetchText(url, ms);
  return JSON.parse(t);
}
const clean = (s) => String(s == null ? '' : s).trim();
const secs = (v) => {
  if (v == null) return null;
  if (typeof v === 'number' && isFinite(v)) return Math.round(v > 10000 ? v / 1000 : v);
  const m = String(v).match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  return m ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
};

function normKickClip(ch, c) {
  const id = clean(c.id || c.uuid || c.clip_id);
  const mp4 = clean(c.clip_url || c.download_url || c.video_url || (c.video && (c.video.clip_url || c.video.download_url)));
  const url = clean(c.url) || (id ? 'https://kick.com/' + ch + '/clips/' + id : '');
  const title = clean(c.title || c.session_title || 'Kick clip').slice(0, 120) || 'Kick clip';
  return {
    id: id || url, title, url,
    mp4: /\.mp4($|[?#])/i.test(mp4) ? mp4 : null,
    thumb: clean(c.thumbnail_url || c.thumbnail_src || (c.thumbnail && (c.thumbnail.src || c.thumbnail.url))),
    dur: secs(c.duration || c.length || c.clip_duration),
    views: parseInt(String(c.views ?? c.view_count ?? ''), 10) || 0,
    ts: Date.parse(clean(c.created_at || c.start_time || c.date)) || null,
    channel: ch
  };
}

async function kickClips(channel, limit) {
  channel = clean(channel).toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_-]{2,25}$/i.test(channel)) return { ok: false, error: 'bad channel' };
  const n = Math.max(1, Math.min(40, limit | 0 || 20));
  const tries = [
    'https://kick.com/api/v2/channels/' + encodeURIComponent(channel) + '/clips',
    'https://kick.com/api/v1/channels/' + encodeURIComponent(channel) + '/clips'
  ];
  let lastErr = 'unreadable';
  for (const u of tries) {
    try {
      const j = await fetchJson(u);
      const arr = Array.isArray(j) ? j : (j.data || j.clips || []);
      if (!Array.isArray(arr) || !arr.length) { lastErr = 'no clips'; continue; }
      return { ok: true, channel, clips: arr.slice(0, n).map(c => normKickClip(channel, c)), via: u };
    } catch (e) { lastErr = String((e && e.message) || e).slice(0, 80); }
  }
  // Fallback: scrape the channel clips page for mp4 links.
  try {
    const html = await fetchText('https://kick.com/' + encodeURIComponent(channel) + '/clips');
    const mp4s = [...new Set([...html.matchAll(/https:\/\/[^"'\s<>]+\.mp4[^"'\s<>]*/gi)].map(m => m[0]))].slice(0, n);
    if (!mp4s.length) return { ok: false, error: lastErr };
    return { ok: true, channel, via: 'page-scrape', clips: mp4s.map((mp4, k) => ({ id: 'scrape-' + k, title: 'Kick clip', url: 'https://kick.com/' + channel + '/clips', mp4, thumb: '', dur: null, views: 0, ts: null, channel })) };
  } catch (e) { return { ok: false, error: lastErr }; }
}

// Twitch clip mp4 via public GQL (the static clip pages no longer embed it).
// Same anonymous client id the discovery module uses — no login needed.
// videoQualities URLs are time-bound (401 once stale), so prefer the fresh
// clip_uri out of playbackAccessToken.
const TW_GQL_CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
async function twitchClipGql(slug) {
  const query = 'query ClipMp4($slug: ID!) { clip(slug: $slug) { id slug title durationSeconds thumbnailURL videoQualities { quality sourceURL } playbackAccessToken(params: {platform: "web", playerBackend: "mediaplayer", playerType: "embed"}) { value signature } } }';
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
  try {
    const r = await fetch('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers: { 'Client-Id': TW_GQL_CLIENT, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { slug } }),
      signal: ctrl.signal
    });
    if (!r.ok) return null;
    const j = await r.json();
    const clip = j && j.data && j.data.clip;
    if (!clip) return null;
    // Signed playback URL: nauth mp4s 401 without ?token=&sig=.
    let mp4 = null;
    try {
      const tok = clip.playbackAccessToken || {};
      const payload = JSON.parse(tok.value || '{}');
      if (payload && /^https?:/i.test(payload.clip_uri || '') && tok.signature) {
        mp4 = payload.clip_uri + '?token=' + encodeURIComponent(tok.value) + '&sig=' + tok.signature;
      }
    } catch (_) {}
    if (!mp4) {
      const quals = (Array.isArray(clip.videoQualities) ? clip.videoQualities : []).filter(q => q && /^https?:/i.test(q.sourceURL));
      quals.sort((a, b) => (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0));
      if (quals.length) mp4 = quals[0].sourceURL;
    }
    if (!mp4) return null;
    return { mp4, title: clean(clip.title) || 'Twitch clip', thumb: clean(clip.thumbnailURL), dur: secs(clip.durationSeconds) };
  } catch (_) {
    return null;
  } finally { clearTimeout(to); }
}

// Twitch clip page HTML carries its mp4 (clips-media-assets2) in several spots.
function twitchMp4FromHtml(html) {
  const pats = [
    /https:\/\/clips-media-assets2\.twitch\.tv\/[^"'\s<>]+\.mp4/i,
    /"playbackUrl"\s*:\s*"(https:[^"]+\.mp4[^"]*)"/i,
    /https:\/\/[^"'\s<>]*\.twitch\.tv\/[^"'\s<>]+\.mp4/i
  ];
  for (const p of pats) {
    const m = html.match(p);
    if (m && (m[1] || m[0])) return String(m[1] || m[0]).replace(/\\u0026/g, '&').replace(/\\/g, '');
  }
  return null;
}

async function clipResolve(url, mock) {
  url = clean(url);
  if (mock === 'sample') return { ok: true, mp4: 'https://example.com/sample-clip.mp4', title: 'Sample clip', thumb: '', via: 'sample' };
  const tw = url.match(/clips\.twitch\.tv\/([A-Za-z0-9_-]+)/i) || url.match(/twitch\.tv\/[A-Za-z0-9_]+\/clip\/([A-Za-z0-9_-]+)/i);
  if (tw) {
    const slug = tw[1];
    // GQL first (reliable); page scrape as fallback.
    try {
      const g = await twitchClipGql(slug);
      if (g && g.mp4) return { ok: true, mp4: g.mp4, title: g.title || 'Twitch clip', thumb: g.thumb || '', dur: g.dur, via: 'gql' };
    } catch (e) {}
    const pages = ['https://clips.twitch.tv/' + slug, 'https://www.twitch.tv/x/clip/' + slug];
    let lastErr = 'clip not readable';
    for (const pg of pages) {
      try {
        const html = await fetchText(pg);
        const mp4 = twitchMp4FromHtml(html);
        if (!mp4) { lastErr = 'no mp4 in clip page'; continue; }
        const title = (html.match(/<title>([^<]{1,140})<\/title>/i) || [])[1] || 'Twitch clip';
        const thumb = (html.match(/<meta property="og:image" content="([^"]+)"/i) || [])[1] || '';
        return { ok: true, mp4, title: clean(title).replace(/\s*-\s*Twitch\s*$/i, ''), thumb, via: pg };
      } catch (e) { lastErr = String((e && e.message) || e).slice(0, 80); }
    }
    return { ok: false, error: lastErr };
  }
  let kc = null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
    if (/^(?:www\.)?kick\.com$/i.test(u.hostname)) {
      kc = u.pathname.match(/^\/([A-Za-z0-9_-]+)\/clips?\/([A-Za-z0-9_-]+)/i);
    }
  } catch (_) {}
  if (kc) {
    try {
      const safeKickUrl = 'https://kick.com/' + encodeURIComponent(kc[1]) + '/clips/' + encodeURIComponent(kc[2]);
      const html = await fetchText(safeKickUrl);
      const m = html.match(/https:\/\/[^"'\s<>]+\.mp4[^"'\s<>]*/i);
      if (m) return { ok: true, mp4: m[0], title: 'Kick clip', thumb: '', via: 'page' };
      const api = await fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(kc[1].toLowerCase()) + '/clips').catch(() => null);
      const arr = api && (Array.isArray(api) ? api : (api.data || api.clips || []));
      if (Array.isArray(arr)) {
        const hit = arr.find(c => String(c.id || c.uuid || '') === kc[2]);
        if (hit) {
          const n = normKickClip(kc[1].toLowerCase(), hit);
          if (n.mp4) return { ok: true, mp4: n.mp4, title: n.title, thumb: n.thumb, via: 'api' };
        }
      }
      return { ok: false, error: 'no mp4 for this Kick clip' };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 80) }; }
  }
  return { ok: false, error: 'not a Twitch or Kick clip link' };
}

function sampleKicks(channel) {
  const mk = (k, t) => ({ id: 'sample-k' + k, title: t, url: 'https://kick.com/' + channel + '/clips/sample-k' + k, mp4: 'https://example.com/kick-sample-' + k + '.mp4', thumb: '', dur: 32 + k, views: 1000 * k, ts: Date.now() - k * 3600000, channel });
  return { ok: true, channel, via: 'sample', clips: [mk(1, 'Sample clutch'), mk(2, 'Sample fail')] };
}

function register(ipcMain) {
  ipcMain.handle('kick-clips', async (_e, p) => {
    try {
      p = p || {};
      if (p.mock === 'sample') return sampleKicks(clean(p.channel).toLowerCase().replace(/^@/, '') || 'sample');
      return await kickClips(p.channel, p.limit);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
  ipcMain.handle('clip-resolve', async (_e, p) => {
    try {
      p = p || {};
      return await clipResolve(p.url, p.mock);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
}

module.exports = { register, kickClips, clipResolve, twitchMp4FromHtml, normKickClip };
