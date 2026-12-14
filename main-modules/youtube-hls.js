// YouTube HLS-direct: find an HLS stream for a video so the renderer can
// play it in Deck's own native player (real speed / volume / EQ / preview,
// like Kick and Twitch VODs). Live streams publish one on the watch page
// (only in some responses — YouTube A/B-tests it, so the page is asked a few
// times); uploads only through the iOS app's player API, when YouTube offers
// it there. Before the renderer switches over, the manifest AND one segment
// are fetched here: YouTube may hand out a manifest whose segments it then
// refuses (403 — they need its own player's signature solving). Anything
// short of a playable stream keeps the normal embed.
const IOS_VERSION = '20.10.4';
const IOS_CLIENT = {
  clientName: 'IOS', clientVersion: IOS_VERSION, deviceMake: 'Apple', deviceModel: 'iPhone16,2',
  osName: 'iPhone', osVersion: '18.3.2.22D82', hl: 'en', gl: 'US', utcOffsetMinutes: 0
};
const IOS_UA = 'com.google.ios.youtube/' + IOS_VERSION + ' (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';
const WEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const cache = new Map();   // id -> { at, out }
const CACHE_MS = 20 * 60 * 1000;

function withTimeout(ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
}

async function viaIos(id) {
  const to = withTimeout(8000);
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      signal: to.signal,
      headers: {
        'Content-Type': 'application/json', 'User-Agent': IOS_UA,
        'X-YouTube-Client-Name': '5', 'X-YouTube-Client-Version': IOS_VERSION,
        Origin: 'https://www.youtube.com'
      },
      body: JSON.stringify({ context: { client: IOS_CLIENT }, videoId: id, contentCheckOk: true, racyCheckOk: true })
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) { return null; } finally { to.done(); }
}

// ytInitialPlayerResponse from the watch page (brace-matched, not regexed:
// the JSON contains "};" inside strings).
function playerResponseFromHtml(html) {
  const m = /ytInitialPlayerResponse\s*=\s*\{/.exec(html);
  if (!m) return fromRaw(html);
  const start = m.index + m[0].length - 1;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch (_) { return fromRaw(html); } } }
  }
  return fromRaw(html);
}
// Last resort: pick the few fields needed straight out of the page.
function fromRaw(html) {
  const hls = (html.match(/"hlsManifestUrl":"([^"]+)"/) || [])[1];
  const status = (html.match(/"playabilityStatus":\{"status":"(\w+)"/) || [])[1];
  if (!hls && !status) return null;
  let url = hls || null;
  try { if (url) url = JSON.parse('"' + url + '"'); } catch (_) {}
  return {
    playabilityStatus: { status: status || 'OK' },
    streamingData: url ? { hlsManifestUrl: url } : {},
    videoDetails: { isLive: /"isLive":true/.test(html), isLiveContent: /"isLiveContent":true/.test(html), title: (html.match(/<meta name="title" content="([^"]*)"/) || [])[1] || null }
  };
}

async function viaWatchPage(id) {
  const to = withTimeout(8000);
  try {
    const res = await fetch('https://www.youtube.com/watch?v=' + encodeURIComponent(id) + '&hl=en', {
      signal: to.signal,
      headers: { 'User-Agent': WEB_UA, 'Accept-Language': 'en-US,en;q=0.8', Cookie: 'CONSENT=YES+1; SOCS=CAI' }
    });
    if (!res.ok) return null;
    return playerResponseFromHtml(await res.text());
  } catch (_) { return null; } finally { to.done(); }
}

async function getText(url, ms) {
  const to = withTimeout(ms || 6000);
  try {
    const res = await fetch(url, { signal: to.signal, headers: { 'User-Agent': WEB_UA } });
    return { status: res.status, text: res.ok ? await res.text() : '' };
  } catch (_) { return { status: 0, text: '' }; } finally { to.done(); }
}
const urlLines = (text) => String(text || '').split('\n').map(l => l.trim()).filter(l => /^https?:/.test(l));

// A clear HTTP refusal of a segment fails fast; a network hiccup (status 0)
// does not count against the stream (Chromium may still reach it).
async function manifestPlayable(url) {
  const m = await getText(url);
  if (!/^#EXTM3U/.test(m.text.trim())) return { ok: false, why: 'HLS manifest refused' + (m.status ? ' (' + m.status + ')' : '') };
  let media = m.text;
  if (/#EXT-X-STREAM-INF/.test(media)) {
    const first = urlLines(media)[0];
    if (!first) return { ok: false, why: 'empty HLS manifest' };
    media = (await getText(first)).text;
  }
  const seg = urlLines(media).pop();
  if (!seg) return { ok: true };
  const to = withTimeout(6000);
  try {
    const res = await fetch(seg, { signal: to.signal, headers: { 'User-Agent': WEB_UA, Range: 'bytes=0-1023' } });
    try { await res.arrayBuffer(); } catch (_) {}
    if (res.status === 401 || res.status === 403) return { ok: false, why: 'YouTube refuses the stream segments (' + res.status + ')', refused: true };
    return { ok: true };
  } catch (_) { return { ok: true }; } finally { to.done(); }
}

function describe(pr, source) {
  const sd = (pr && pr.streamingData) || {};
  const vd = (pr && pr.videoDetails) || {};
  const status = pr && pr.playabilityStatus && pr.playabilityStatus.status;
  const hls = sd.hlsManifestUrl || null;
  let exp = null;
  try { const m = String(hls || '').match(/\/expire\/(\d+)\//); if (m) exp = (+m[1]) * 1000; } catch (_) {}
  return {
    status: status || null,
    hls,
    live: !!(vd.isLive || (vd.isLiveContent && !(+vd.lengthSeconds))),
    title: vd.title || null,
    dur: vd.lengthSeconds ? +vd.lengthSeconds : null,
    exp,
    source
  };
}

// YouTube refusing direct segments is network / account wide, not per video:
// while it lasts, don't download watch pages for every video just to hear no.
let refusedAt = 0;
const REFUSED_MS = 30 * 60 * 1000;

async function resolve(id, fresh) {
  if (!fresh && refusedAt && Date.now() - refusedAt < REFUSED_MS) {
    return { ok: false, error: 'YouTube is refusing direct streams (403 on segments, checked ' + Math.max(1, Math.round((Date.now() - refusedAt) / 60000)) + ' min ago)' };
  }
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS && (!hit.out.exp || hit.out.exp - Date.now() > 10 * 60 * 1000)) return hit.out;
  let out = { ok: false, error: 'no HLS stream offered for this video' };
  const tries = [1, 2, 3, 4, 5, 6].map(() => ['web', viaWatchPage]).concat([['ios', viaIos]]);
  let sawLive = null;
  for (let k = 0; k < tries.length; k++) {
    const [source, fn] = tries[k];
    if (source === 'web' && k > 0 && sawLive === false) continue;   // only live pages are asked again
    const pr = await fn(id);
    if (!pr) continue;
    const d = describe(pr, source);
    if (source === 'web') sawLive = !!d.live;
    if (d.status && d.status !== 'OK') { out = { ok: false, error: 'YouTube says ' + d.status, live: d.live }; continue; }
    if (!d.hls) { out = { ok: false, error: 'no HLS stream offered for this video', live: d.live, title: d.title }; continue; }
    const mp = await manifestPlayable(d.hls);
    if (!mp.ok) { out = { ok: false, error: mp.why, live: d.live }; if (mp.refused) refusedAt = Date.now(); break; }
    out = Object.assign({ ok: true }, d);
    refusedAt = 0;
    break;
  }
  if (cache.has(id)) cache.delete(id);
  else if (cache.size >= 80) cache.delete(cache.keys().next().value);
  cache.set(id, { at: Date.now(), out });
  return out;
}

function register(ipcMain) {
  // { id, fresh? } -> { ok, hls, live, title, dur, exp, source } | { ok:false, error }
  ipcMain.handle('yt-hls', async (_e, p) => {
    const id = String((p && p.id) || '');
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return { ok: false, error: 'bad video id' };
    if (p && p.fresh) cache.delete(id);
    try { return await resolve(id, !!(p && p.fresh)); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
}

module.exports = { register };
