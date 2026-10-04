// Discovery data, all key-free: YouTube video / live search, Twitch categories
// and their live streams (GQL), and channel previews (banner, subscribers,
// latest uploads, live status) for YouTube, Twitch and Kick.
'use strict';
const yb = require('./youtube-browse');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const TW_CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const cache = new Map();
const memo = async (key, ttl, fn) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  const v = await fn();
  if (v && v.ok !== false) { cache.set(key, { at: Date.now(), v }); if (cache.size > 300) cache.delete(cache.keys().next().value); }
  return v;
};
const txt = (t) => !t ? '' : (t.simpleText || (t.runs || []).map(r => r.text).join('') || '');
function walk(o, fn) { if (!o || typeof o !== 'object') return; if (fn(o) === false) return; for (const k in o) walk(o[k], fn); }
function durOf(t) { const m = String(t || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/); return m ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : 0; }
function countOf(t) {
  const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  return m ? Math.round(parseFloat(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[String(m[2] || '').toUpperCase()] || 1)) : null;
}
async function page(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, redirect: 'follow', signal: AbortSignal.timeout(14000) });
  return { status: r.status, text: await r.text() };
}
function initialData(html) {
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s) || html.match(/window\["ytInitialData"\] = (\{.*?\});/s);
  try { return m ? JSON.parse(m[1]) : null; } catch (_) { return null; }
}

// live: only streams that are on right now
async function ytSearch(q, live) {
  q = String(q || '').trim();
  if (!q) return { ok: true, items: [] };
  const p = await page('https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + (live ? '&sp=EgJAAQ%253D%253D' : '&sp=EgIQAQ%253D%253D'));
  const data = initialData(p.text);
  if (!data) return { ok: false, error: 'Could not read YouTube search.' };
  const items = [];
  walk(data, (o) => {
    const v = o.videoRenderer;
    if (!v || !v.videoId) return;
    const badges = JSON.stringify(v.badges || '') + JSON.stringify(v.thumbnailOverlays || '');
    const isLive = /"LIVE"|BADGE_STYLE_TYPE_LIVE_NOW|style":"LIVE"/.test(badges) || /watching/i.test(txt(v.viewCountText));
    const upcoming = !!v.upcomingEventData;
    items.push({
      id: v.videoId, url: 'https://www.youtube.com/watch?v=' + v.videoId, title: txt(v.title),
      channel: txt(v.ownerText || v.longBylineText), views: countOf(txt(v.viewCountText)), viewsText: txt(v.viewCountText),
      dur: durOf(txt(v.lengthText)), ago: txt(v.publishedTimeText), live: isLive, upcoming,
      thumb: 'https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg'
    });
    return false;
  });
  return { ok: true, items: (live ? items.filter(i => i.live) : items).slice(0, 14) };
}

async function gql(query) {
  const r = await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-Id': TW_CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(12000) });
  const j = await r.json();
  return j && j.data;
}
const jq = (s) => JSON.stringify(String(s));
const boxArt = (u, w, h) => String(u || '').replace('{width}', w).replace('{height}', h);
// op: games | game | streams | search
async function twBrowse(p) {
  p = p || {};
  if (p.op === 'games') {
    const d = await gql('{ games(first:' + Math.min(60, p.first | 0 || 30) + ', options:{sort:VIEWER_COUNT}){ edges{ node{ id name displayName viewersCount avatarURL(width:144,height:192) } } } }');
    return { ok: !!d, games: d ? d.games.edges.map(e => ({ id: e.node.id, name: e.node.name, title: e.node.displayName, viewers: e.node.viewersCount, art: e.node.avatarURL })) : [] };
  }
  if (p.op === 'game') {
    const d = await gql('{ game(name:' + jq(p.name) + '){ id displayName viewersCount streams(first:' + Math.min(40, p.first | 0 || 24) + '){ edges{ node{ id title viewersCount previewImageURL(width:320,height:180) broadcaster{ login displayName } } } } } }');
    const g = d && d.game;
    if (!g) return { ok: false, error: 'category not found' };
    return { ok: true, title: g.displayName, viewers: g.viewersCount, streams: g.streams.edges.map(e => ({ id: e.node.id, title: e.node.title, viewers: e.node.viewersCount, thumb: e.node.previewImageURL, login: e.node.broadcaster.login, name: e.node.broadcaster.displayName, url: 'https://www.twitch.tv/' + e.node.broadcaster.login, game: g.displayName })) };
  }
  if (p.op === 'search') {
    // Twitch answers channels only when they are the sole target.
    const [dg, dc] = await Promise.all([
      gql('{ searchFor(userQuery:' + jq(p.q) + ', platform:"web", options:{targets:[{index:GAME}]}){ games{ items{ id name displayName viewersCount boxArtURL } } } }'),
      gql('{ searchFor(userQuery:' + jq(p.q) + ', platform:"web", options:{targets:[{index:CHANNEL}]}){ channels{ items{ login displayName stream{ id } profileImageURL(width:70) followers{ totalCount } } } } }')
    ]);
    if (!dg && !dc) return { ok: false, error: 'no answer' };
    return { ok: true,
      games: ((dg && dg.searchFor && dg.searchFor.games && dg.searchFor.games.items) || []).slice(0, 6).map(g => ({ name: g.name, title: g.displayName, viewers: g.viewersCount, art: boxArt(g.boxArtURL, 144, 192) })),
      channels: ((dc && dc.searchFor && dc.searchFor.channels && dc.searchFor.channels.items) || []).slice(0, 6).map(c => ({ login: c.login, name: c.displayName, live: !!c.stream, avatar: c.profileImageURL, followers: c.followers && c.followers.totalCount })) };
  }
  if (p.op === 'streams') {
    const d = await gql('{ searchStreams(userQuery:' + jq(p.q) + ', first:8){ edges{ node{ id title viewersCount previewImageURL(width:320,height:180) broadcaster{ login displayName } game{ displayName } } } } }');
    return { ok: !!d, streams: d ? d.searchStreams.edges.map(e => ({ id: e.node.id, title: e.node.title, viewers: e.node.viewersCount, thumb: e.node.previewImageURL, login: e.node.broadcaster.login, name: e.node.broadcaster.displayName, game: e.node.game && e.node.game.displayName, url: 'https://www.twitch.tv/' + e.node.broadcaster.login })) : [] };
  }
  return { ok: false, error: 'bad op' };
}

// Channel preview card data.
async function twPreview(login) {
  const d = await gql('{ user(login:' + jq(String(login).toLowerCase()) + '){ displayName description bannerImageURL profileImageURL(width:70) followers{ totalCount } stream{ title viewersCount game{ displayName } previewImageURL(width:320,height:180) } videos(first:3, type:ARCHIVE, sort:TIME){ edges{ node{ id title lengthSeconds publishedAt viewCount previewThumbnailURL(width:320,height:180) } } } } }');
  const u = d && d.user;
  if (!u) return { ok: false, error: 'channel not found' };
  return {
    ok: true, platform: 'twitch', name: u.displayName, desc: String(u.description || '').slice(0, 160), banner: u.bannerImageURL || '', avatar: u.profileImageURL || '',
    subs: u.followers ? u.followers.totalCount : null, subsLabel: 'followers',
    live: u.stream ? { title: u.stream.title, viewers: u.stream.viewersCount, game: u.stream.game && u.stream.game.displayName, thumb: u.stream.previewImageURL } : null,
    latest: u.videos.edges.map(e => ({ title: e.node.title, url: 'https://www.twitch.tv/videos/' + e.node.id, thumb: e.node.previewThumbnailURL, dur: e.node.lengthSeconds, ts: Date.parse(e.node.publishedAt), views: e.node.viewCount }))
  };
}
async function kickPreview(slug) {
  const H = { 'User-Agent': 'DeckPlayer/1.0', Accept: 'application/json' };
  const r = await fetch('https://kick.com/api/v2/channels/' + encodeURIComponent(String(slug).toLowerCase()), { headers: H, signal: AbortSignal.timeout(12000) });
  if (r.status === 404) return { ok: false, error: 'channel not found' };
  if (!r.ok) return { ok: false, error: 'HTTP ' + r.status };
  const j = await r.json();
  let latest = [];
  try {
    const vr = await fetch('https://kick.com/api/v2/channels/' + encodeURIComponent(String(slug).toLowerCase()) + '/videos', { headers: H, signal: AbortSignal.timeout(12000) });
    const arr = vr.ok ? await vr.json() : [];
    latest = (Array.isArray(arr) ? arr : (arr.data || [])).filter(v => v.video && v.video.uuid).slice(0, 3).map(v => ({ title: v.session_title || (v.livestream && v.livestream.session_title) || 'VOD', url: 'https://kick.com/' + slug + '/videos/' + v.video.uuid, thumb: (v.thumbnail && (v.thumbnail.src || v.thumbnail.url)) || '', dur: Math.round((v.duration || (v.livestream && v.livestream.duration) || 0) / 1000), ts: Date.parse(String(v.start_time || v.created_at || '').replace(' ', 'T') + (/Z|\+/.test(String(v.start_time || '')) ? '' : 'Z')) || null, views: v.views || null }));
  } catch (_) {}
  const ls = j.livestream;
  return {
    ok: true, platform: 'kick', name: (j.user && j.user.username) || slug, desc: String((j.user && j.user.bio) || '').slice(0, 160),
    banner: (j.banner_image && j.banner_image.url) || '', avatar: (j.user && j.user.profile_pic) || '', subs: j.followers_count != null ? j.followers_count : null, subsLabel: 'followers',
    live: ls ? { title: ls.session_title, viewers: ls.viewer_count, game: ls.categories && ls.categories[0] && ls.categories[0].name, thumb: ls.thumbnail && ls.thumbnail.url } : null, latest
  };
}
async function ytPreview(target) {
  const r = await yb.channelTab({ target, tab: 'videos' });
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'channel not readable' };
  const c = r.channel || {};
  // Banner + subscriber count sit on the channel home page.
  let banner = '', subs = null, desc = '';
  try {
    const base = c.url || ('https://www.youtube.com/channel/' + c.id);
    const p = await page(base);
    const data = initialData(p.text);
    if (data) {
      walk(data, (o) => {
        if (!banner && o.banner && o.banner.imageBannerViewModel && o.banner.imageBannerViewModel.image) {
          const src = o.banner.imageBannerViewModel.image.sources; if (src && src.length) banner = src[src.length - 1].url;
        }
        if (!banner && o.banner && o.banner.thumbnails && o.banner.thumbnails.length) banner = o.banner.thumbnails[o.banner.thumbnails.length - 1].url;
        if (subs == null && o.contentMetadataViewModel && o.contentMetadataViewModel.metadataRows) {
          o.contentMetadataViewModel.metadataRows.forEach(row => (row.metadataParts || []).forEach(pt => { const t = pt.text && pt.text.content; if (subs == null && /subscribers?$/i.test(t || '')) subs = countOf(t); }));
        }
      });
      // "12.3M subscribers" in the page header; side-channel widgets carry other counts.
      if (subs == null) { const m = p.text.match(/"content":"([\d.,]+[KMB]? subscribers?)"/); if (m) subs = countOf(m[1]); }
      const md = data.metadata && data.metadata.channelMetadataRenderer;
      if (md && md.description) desc = String(md.description).slice(0, 160);
    }
  } catch (_) {}
  let liveInfo = null;
  const liveItem = (r.items || []).find(i => i.live);
  if (liveItem) liveInfo = { title: liveItem.title, viewers: liveItem.views, thumb: liveItem.thumb, url: liveItem.url };
  return {
    ok: true, platform: 'youtube', name: c.title || '', desc, banner, avatar: c.avatar || '', subs, subsLabel: 'subscribers', live: liveInfo,
    latest: (r.items || []).filter(i => !i.short && !i.live && !i.upcoming).slice(0, 3).map(i => ({ title: i.title, url: i.url, thumb: i.thumb, dur: i.dur, ts: i.ts, views: i.views, ago: i.ago }))
  };
}

// Top clips of a channel (key-free public GQL): { login, period, first }.
// period: day | week | month. Returns clips with slug URLs (playable embeds).
async function twClips(login, opts) {
  login = String(login || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!login) return { ok: false, error: 'bad channel' };
  const period = { day: 'LAST_DAY', week: 'LAST_WEEK', month: 'LAST_MONTH' }[(opts && opts.period) || 'week'] || 'LAST_WEEK';
  const first = Math.max(1, Math.min(40, (opts && opts.first) | 0 || 20));
  const d = await gql('{user(login:' + jq(login) + '){clips(first:' + first + ',criteria:{sort:VIEWS_DESC,period:' + period + '}){edges{node{id slug title viewCount durationSeconds createdAt thumbnailURL(width:320,height:180) game{displayName} broadcaster{login displayName}}cursor}}}}');
  const edges = d && d.user && d.user.clips && d.user.clips.edges;
  if (!edges) return { ok: false, error: 'clips not readable (schema or channel)' };
  return {
    ok: true, login,
    clips: edges.map(e => ({ node: e.node, cursor: e.cursor })).filter(x => x.node && x.node.slug).map(x => ({
      id: x.node.id, slug: x.node.slug, title: x.node.title || 'Clip',
      url: 'https://clips.twitch.tv/' + x.node.slug,
      views: x.node.viewCount || 0, dur: Math.round(x.node.durationSeconds || 0),
      ts: Date.parse(x.node.createdAt) || null, game: (x.node.game && x.node.game.displayName) || '',
      channel: (x.node.broadcaster && (x.node.broadcaster.displayName || x.node.broadcaster.login)) || login,
      thumb: x.node.thumbnailURL || '', cursor: x.cursor
    }))
  };
}

function register(ipcMain) {
  const wrap = (fn) => async (_e, a) => { try { return await fn(a); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; } };
  ipcMain.handle('gs-yt-search', wrap((a) => memo('yts|' + JSON.stringify(a), 5 * 60000, () => ytSearch(a && a.q, !!(a && a.live)))));
  ipcMain.handle('tw-clips', wrap((a) => memo('twc|' + JSON.stringify(a), 10 * 60000, () => twClips(a && a.login, a))));
  ipcMain.handle('tw-browse', wrap((a) => memo('twb|' + JSON.stringify(a), 60000, () => twBrowse(a))));
  ipcMain.handle('chan-preview', wrap((a) => {
    a = a || {};
    const ref = String(a.ref || '');
    if (a.platform === 'twitch') return memo('cp|tw|' + ref, 5 * 60000, () => twPreview(ref));
    if (a.platform === 'kick') return memo('cp|kk|' + ref, 5 * 60000, () => kickPreview(ref));
    if (a.platform === 'youtube') return memo('cp|yt|' + ref, 10 * 60000, () => ytPreview(ref));
    return { ok: false, error: 'bad platform' };
  }));
}
module.exports = { register, ytSearch, twBrowse, twPreview, kickPreview, ytPreview, twClips };
