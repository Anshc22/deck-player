// Discovery data, all key-free: YouTube video / live search, Twitch categories
// and their live streams (GQL), and channel previews (banner, subscribers,
// latest uploads, live status) for YouTube, Twitch and Kick.
'use strict';
const yb = require('./youtube-browse');
const kickArtwork=require('./kick-artwork');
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
function ytPublishedTs(t, now = Date.now()) {
  if (typeof t === 'number' && Number.isFinite(t) && t > 0) return t;
  const text = String(t || '').trim().replace(/\s+/g, ' '), lower = text.toLowerCase();
  if (!lower) return 0;
  if (/just now/.test(lower)) return now;
  const direct = Date.parse(text);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const shortUnits = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000, w: 7 * 24 * 60 * 60 * 1000, y: 365 * 24 * 60 * 60 * 1000 };
  const short = lower.match(/(\d+)\s*([smhdwy])\s+ago/);
  if (short) return now - Number(short[1]) * shortUnits[short[2]];
  const units = { second: 1000, minute: 60 * 1000, hour: 60 * 60 * 1000, day: 24 * 60 * 60 * 1000, week: 7 * 24 * 60 * 60 * 1000, month: 30 * 24 * 60 * 60 * 1000, year: 365 * 24 * 60 * 60 * 1000 };
  const m = lower.match(/(\d+|a|an)\s+(second|minute|hour|day|week|month|year)s?\s+ago/);
  if (m) return now - (m[1] === 'a' || m[1] === 'an' ? 1 : Number(m[1])) * units[m[2]];
  return 0;
}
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
function ytItems(data) {
  const items = [];
  let next = null;
  walk(data, (o) => {
    if (o.continuationItemRenderer) {
      try { if (!next) next = o.continuationItemRenderer.continuationEndpoint.continuationCommand.token; } catch (_) {}
      return false;
    }
    const v = o.videoRenderer;
    if (!v || !v.videoId) return;
    const badges = JSON.stringify(v.badges || '') + JSON.stringify(v.thumbnailOverlays || '');
    const isLive = /"LIVE"|BADGE_STYLE_TYPE_LIVE_NOW|style":"LIVE"/.test(badges) || /watching/i.test(txt(v.viewCountText));
    const upcoming = !!v.upcomingEventData;
    items.push({
      id: v.videoId, url: 'https://www.youtube.com/watch?v=' + v.videoId, title: txt(v.title),
      channel: txt(v.ownerText || v.longBylineText), views: countOf(txt(v.viewCountText)), viewsText: txt(v.viewCountText),
      channelId: ((((v.ownerText || v.longBylineText || {}).runs || [])[0] || {}).navigationEndpoint || {}).browseEndpoint?.browseId || '',
      dur: durOf(txt(v.lengthText)), ago: txt(v.publishedTimeText), ts: ytPublishedTs(txt(v.publishedTimeText)), live: isLive, upcoming,
      thumb: 'https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg'
    });
    return false;
  });
  return { items, next };
}
// Search pages: the first comes from the results page, later ones from
// youtubei with the continuation token (key + client version kept per token).
const ytPages = new Map();
async function ytSearch(q, live, continuation, all) {
  q = String(q || '').trim();
  if (!q && !continuation) return { ok: true, items: [] };
  let data, ctx;
  if (continuation) {
    ctx = ytPages.get(continuation);
    if (!ctx) return { ok: false, error: 'That page expired — search again.' };
    const r = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false' + (ctx.key ? '&key=' + ctx.key : ''), {
      method: 'POST', signal: AbortSignal.timeout(14000),
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: ctx.version, hl: 'en', gl: 'US' } }, continuation })
    });
    if (!r.ok) return { ok: false, error: 'YouTube HTTP ' + r.status };
    data = await r.json();
  } else {
    const p = await page('https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + (live ? '&sp=EgJAAQ%253D%253D' : '&sp=EgIQAQ%253D%253D'));
    data = initialData(p.text);
    ctx = { key: (p.text.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '', version: (p.text.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20260101.00.00', live: !!live };
  }
  if (!data) return { ok: false, error: 'Could not read YouTube search.' };
  const { items, next } = ytItems(data);
  if (next) { ytPages.set(next, ctx); if (ytPages.size > 200) ytPages.delete(ytPages.keys().next().value); }
  const isLive = continuation ? ctx.live : live;
  const list = isLive ? items.filter(i => i.live) : items;
  // Paged callers (Browse live) take every result and the next token.
  return all || continuation ? { ok: true, items: list, next: next || null } : { ok: true, items: list.slice(0, 14), next: next || null };
}

async function gql(query) {
  const r = await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-Id': TW_CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(12000) });
  const j = await r.json();
  return j && j.data;
}
const jq = (s) => JSON.stringify(String(s));
const boxArt = (u, w, h) => String(u || '').replace('{width}', w).replace('{height}', h);
// op: games | game | streams | search | videos
async function twBrowse(p) {
  p = p || {};
  if (p.op === 'videos') {
    const q = String(p.q || '').trim().slice(0, 300);
    if (!q) return { ok: true, items: [], next: null };
    const limit = Math.max(1, Math.min(50, (p.first | 0) || 24));
    const cursor = typeof p.cursor === 'string' ? p.cursor.slice(0, 2000) : '';
    const d = await gql('{ searchFor(userQuery:' + jq(q) + ', platform:"web", options:{targets:[{index:VOD, limit:' + limit + (cursor ? ', cursor:' + jq(cursor) : '') + '}]}){ videos{ cursor items{ id title lengthSeconds publishedAt viewCount previewThumbnailURL(width:320,height:180) owner{ login displayName } } } } }');
    const videos = d && d.searchFor && d.searchFor.videos;
    if (!videos || !Array.isArray(videos.items)) return { ok: false, error: 'Twitch video search is unavailable. Try again.', items: [] };
    const items = videos.items.filter(v => v && /^\d+$/.test(String(v.id || ''))).map(v => ({
      id: v.id, url: 'https://www.twitch.tv/videos/' + v.id, title: v.title || 'Twitch video',
      dur: Math.max(0, Number(v.lengthSeconds) || 0), ts: Date.parse(v.publishedAt) || 0,
      views: v.viewCount == null ? null : Number(v.viewCount), thumb: v.previewThumbnailURL || '',
      channel: v.owner && (v.owner.displayName || v.owner.login) || '', channelId: v.owner && v.owner.login || ''
    }));
    return { ok: true, items, next: videos.items.length >= limit && videos.cursor && videos.cursor !== cursor ? videos.cursor : null };
  }
  if (p.op === 'games') {
    const d = await gql('{ games(first:' + Math.min(100, p.first | 0 || 30) + (p.after ? ', after:' + jq(p.after) : '') + ', options:{sort:VIEWER_COUNT}){ edges{ cursor node{ id name displayName viewersCount avatarURL(width:144,height:192) } } pageInfo{ hasNextPage } } }');
    const ge = d && d.games && d.games.edges;
    return { ok: !!ge, games: ge ? ge.map(e => ({ id: e.node.id, name: e.node.name, title: e.node.displayName, viewers: e.node.viewersCount, art: e.node.avatarURL })) : [],
      next: ge && ge.length && d.games.pageInfo && d.games.pageInfo.hasNextPage ? ge[ge.length - 1].cursor : null };
  }
  if (p.op === 'game') {
    const d = await gql('{ game(name:' + jq(p.name) + '){ id displayName viewersCount streams(first:' + Math.min(100, p.first | 0 || 24) + (p.after ? ', after:' + jq(p.after) : '') + '){ edges{ cursor node{ id title viewersCount previewImageURL(width:320,height:180) broadcaster{ login displayName } } } pageInfo{ hasNextPage } } } }');
    const g = d && d.game;
    if (!g) return { ok: false, error: 'category not found' };
    const ed = ((g.streams && g.streams.edges) || []).filter(e => e && e.node && e.node.broadcaster);
    return { ok: true, title: g.displayName, viewers: g.viewersCount, streams: ed.map(e => ({ id: e.node.id, title: e.node.title, viewers: e.node.viewersCount, thumb: e.node.previewImageURL, login: e.node.broadcaster.login, name: e.node.broadcaster.displayName, url: 'https://www.twitch.tv/' + e.node.broadcaster.login, game: g.displayName })),
      next: ed.length && g.streams.pageInfo && g.streams.pageInfo.hasNextPage ? ed[ed.length - 1].cursor : null };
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
    // Live streams for a query, titles included ("c9 vs kc"). searchStreams
    // stopped matching titles (it answers with unrelated top streams); the
    // web search's channel index does, and carries each channel's stream.
    // Channel-only target: live channels first, up to 50 a page, cursor paging.
    const limit = Math.max(1, Math.min(50, (p.first | 0) || 20));
    const d = await gql('{ searchFor(userQuery:' + jq(p.q) + ', platform:"web", options:{targets:[{index:CHANNEL, limit:' + limit + (p.cursor ? ', cursor:' + jq(p.cursor) : '') + '}]}){ channels{ cursor items{ login displayName profileImageURL(width:70) stream{ id title viewersCount previewImageURL(width:320,height:180) game{ displayName } } } } } }');
    const ch = d && d.searchFor && d.searchFor.channels;
    const items = (ch && ch.items) || null;
    if (!items) return { ok: false, error: 'no answer', streams: [] };
    const live = items.filter(c => c && c.stream);
    return { ok: true, streams: live.map(c => ({ id: c.stream.id, title: c.stream.title || '', viewers: c.stream.viewersCount || 0, thumb: c.stream.previewImageURL || '', avatar: c.profileImageURL || '', login: c.login, name: c.displayName || c.login, game: (c.stream.game && c.stream.game.displayName) || '', url: 'https://www.twitch.tv/' + c.login, platform: 'twitch' })),
      // Results run live-first: an offline channel in the page means the live ones are done.
      next: ch.cursor && items.length >= limit && live.length === items.length ? ch.cursor : null };
  }
  if (p.op === 'top') {
    const first = Math.max(1, Math.min(30, (p.first | 0) || 20));
    const d = await gql('{ streams(first:' + first + '){ edges{ node{ id title viewersCount previewImageURL(width:320,height:180) broadcaster{ login displayName } game{ displayName } } } } }');
    if (!d || !d.streams || !Array.isArray(d.streams.edges)) return { ok: false, error: 'top streams unreadable' };
    const edges = d.streams.edges.filter(e => e && e.node && e.node.broadcaster);
    return {
      ok: true,
      streams: edges.map(e => ({ id: e.node.id, title: e.node.title, viewers: e.node.viewersCount, thumb: e.node.previewImageURL, login: e.node.broadcaster.login, name: e.node.broadcaster.displayName, game: e.node.game && e.node.game.displayName, url: 'https://www.twitch.tv/' + e.node.broadcaster.login }))
    };
  }
  return { ok: false, error: 'bad op' };
}

// Kick live streams for a query. Kick has no title search: its search API
// matches channel names (and tags), so the query is also matched against the
// most-watched live streams' titles, channels and categories.
const KICK_H = { 'User-Agent': 'DeckPlayer/1.0', Accept: 'application/json' };
const kickCategory = x => ({id:x.id,name:x.slug,title:x.name,viewers:Number(x.viewers)||0,art:x.banner?.url||x.banner?.src||''});
function kickCard(x) {
  const login=String(x.channel?.slug||'').toLowerCase();
  if(!/^[\w-]+$/.test(login))return null;
  return {id:x.id,title:x.title||'',viewers:x.show_view_count===false?null:Number(x.viewer_count)||0,thumb:x.thumbnail?.src||'',
    avatar:x.channel.profile_pic||'',login,name:x.channel.username||login,game:x.category?.name||'',channelId:String(x.channel.id||''),
    url:'https://kick.com/'+login,platform:'kick',live:true};
}
async function kickBrowse(p={}) {
  const q=String(p.q||'').trim().slice(0,200);
  if(p.op==='games') {
    const page=Math.max(1,Math.min(1000,Number(p.page)||1));
    const reply=await kickJson(q?'https://kick.com/api/search?searched_word='+encodeURIComponent(q):'https://kick.com/api/v1/subcategories?page='+page);
    const games=q?reply.categories:reply.data;
    if(!Array.isArray(games))return {ok:false,error:'Kick categories are unavailable. Retry in a moment.'};
    return {ok:true,games:games.filter(g=>g?.id&&g.slug).map(kickCategory).sort((a,b)=>b.viewers-a.viewers),
      channels:(q&&Array.isArray(reply.channels)?reply.channels:[]).filter(c=>c?.slug).map(c=>({login:c.slug,name:c.user?.username||c.slug,avatar:c.user?.profilePic||'',live:!!(c.isLive||c.is_live)})),
      next:!q&&reply.next_page_url?page+1:null};
  }
  if(p.op!=='game'&&p.op!=='streams')return {ok:false,error:'Unknown Kick browse view.'};
  const category=String(p.id||'');
  if(p.op==='game'&&!/^\d+$/.test(category))return {ok:false,error:'Choose a Kick category first.'};
  const cursor=String(p.cursor||'').slice(0,2000),limit=Math.max(1,Math.min(100,Number(p.first)||100));
  const url='https://web.kick.com/api/v1/livestreams?limit='+limit+'&sort=viewer_count_desc'+(p.op==='game'?'&category_id='+category:'')+(cursor?'&after='+encodeURIComponent(cursor):'');
  const reply=await kickJson(url),rows=reply.data?.livestreams;
  if(!Array.isArray(rows))return {ok:false,error:'Kick live streams are unavailable. Retry in a moment.'};
  let streams=rows.filter(x=>x&&x.is_live!==false&&(p.op!=='game'||String(x.category?.id)===category)).map(kickCard).filter(Boolean);
  if(q) {
    const tokens=q.toLowerCase().split(/\s+/).filter(Boolean);
    streams=streams.filter(s=>tokens.every(t=>(s.title+' '+s.name+' '+s.login+' '+s.game).toLowerCase().includes(t)));
  }
  const next=reply.data.pagination?.next_cursor;
  return {ok:true,streams,next:typeof next==='string'&&next&&next!==cursor?next:null};
}
async function kickJson(url) {
  const r = await fetch(url, { headers: KICK_H, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
function kickTop() {
  return memo('kick|top', 60000, async () => {
    const out = [];
    let cursor = '';
    for (let pg = 0; pg < 2; pg++) {
      const j = await kickJson('https://web.kick.com/api/v1/livestreams?limit=100&sort=viewer_count_desc' + (cursor ? '&after=' + encodeURIComponent(cursor) : '')).catch(() => null);
      const l = j && j.data && j.data.livestreams;
      if (!Array.isArray(l)) break;
      l.forEach(x => out.push(x));
      cursor = j.data.pagination && j.data.pagination.next_cursor;
      if (!cursor || l.length < 100) break;
    }
    return out.length ? { ok: true, list: out } : { ok: false, list: [] };
  });
}
async function kickLiveSearch(q, limit) {
  q = String(q || '').trim();
  if (!q) return { ok: true, streams: [] };
  // "C9 vs KC" also finds "C9 x KC" / "KC v C9": joining words don't count.
  const all = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const core = all.filter(t => !/^(vs|v|x|versus|and|the|e|y|et)$/.test(t));
  const toks = core.length ? core : all;
  const [top, srch] = await Promise.all([
    kickTop().catch(() => ({ ok: false, list: [] })),
    kickJson('https://kick.com/api/search?searched_word=' + encodeURIComponent(q)).catch(() => null)
  ]);
  const map = new Map();
  const add = (x) => { if (x && x.login && !map.has(x.login)) map.set(x.login, x); };
  const byLogin = new Map();
  (top.list || []).forEach(x => { if (x && x.channel && x.channel.slug) byLogin.set(String(x.channel.slug).toLowerCase(), x); });
  const fromTop = (x) => ({
    id: x.id, title: x.title || '', viewers: x.viewer_count || 0, thumb: (x.thumbnail && x.thumbnail.src) || '',
    avatar: (x.channel && x.channel.profile_pic) || '', login: String(x.channel.slug).toLowerCase(), name: x.channel.username || x.channel.slug,
    game: (x.category && x.category.name) || '', url: 'https://kick.com/' + String(x.channel.slug).toLowerCase(), platform: 'kick'
  });
  // Live channels whose name matches, in Kick's own order.
  ((srch && srch.channels) || []).forEach(c => {
    if (!c || !c.slug || !(c.isLive || c.is_live)) return;
    const slug = String(c.slug).toLowerCase();
    const t = byLogin.get(slug);
    if (t) { add(fromTop(t)); return; }
    add({ id: c.id, title: '', viewers: 0, thumb: '', avatar: (c.user && (c.user.profile_pic || c.user.profilePic)) || '', login: slug, name: (c.user && c.user.username) || c.slug, game: '', url: 'https://kick.com/' + slug, platform: 'kick' });
  });
  // Title / channel / category matches among live streams, most watched first.
  if (toks.length) {
    (top.list || []).filter(x => {
      if (!x || !x.channel || !x.channel.slug) return false;
      const hay = (String(x.title || '') + ' ' + x.channel.slug + ' ' + (x.channel.username || '') + ' ' + ((x.category && x.category.name) || '') + ' ' + (Array.isArray(x.tags) ? x.tags.join(' ') : '')).toLowerCase();
      return toks.every(t => hay.indexOf(t) >= 0);
    }).sort((a, b) => (b.viewer_count || 0) - (a.viewer_count || 0)).forEach(x => add(fromTop(x)));
  }
  if (!top.ok && !srch) return { ok: false, error: 'Kick did not answer', streams: [] };
  return { ok: true, streams: Array.from(map.values()).slice(0, Math.max(1, Math.min(100, limit | 0 || 10))) };
}

// Popular live videos. YouTube retired /feed/trending (it now returns an
// empty nudge), so read the "Live Now" shelves of the YouTube Live hub.
async function ytTrending() {
  const p = await page('https://www.youtube.com/channel/UC4R8DWoMoI7CAwX8_LjQHig');
  const data = initialData(p.text);
  if (!data) return { ok: false, error: 'Could not read YouTube live.' };
  const items = [];
  const seen = new Set();
  walk(data, (o) => {
    const v = o.videoRenderer;
    if (!v || !v.videoId || seen.has(v.videoId) || v.upcomingEventData) return;
    const vt = txt(v.viewCountText);
    if (!/watching/i.test(vt)) return false;
    seen.add(v.videoId);
    items.push({
      id: v.videoId, url: 'https://www.youtube.com/watch?v=' + v.videoId, title: txt(v.title),
      channel: txt(v.ownerText || v.longBylineText), views: countOf(vt), viewsText: vt,
      dur: 0, ago: '', live: true, upcoming: false,
      thumb: 'https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg'
    });
    return false;
  });
  items.sort((x, y) => (y.views || 0) - (x.views || 0));
  return { ok: true, items: items.slice(0, 30) };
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
  const j = await kickArtwork.modernize(slug,await r.json());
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
    live: ls ? { title: ls.session_title, viewers: ls.viewer_count, game: ls.categories && ls.categories[0] && ls.categories[0].name, thumb: kickArtwork.image(ls.thumbnail) } : null, latest
  };
}
async function ytPreview(target) {
  const r = await yb.channelTab({ target, tab: 'videos' });
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'channel not readable' };
  const c = r.channel || {};
  // Banner + subscriber count sit on the channel home page.
  let banner = '', subs = null, desc = '';
  try {
    let base = c.url || ('https://www.youtube.com/channel/' + c.id);
    try { base = await require('./yt-handles').rewriteUrl(base); } catch (_) {}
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
async function twClips(login, opts) {  login = String(login || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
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
  ipcMain.handle('gs-yt-search', wrap((a) => memo('yts|' + JSON.stringify(a), 5 * 60000, () => ytSearch(a && a.q, !!(a && a.live), a && a.continuation, !!(a && a.all)))));
  ipcMain.handle('tw-clips', wrap((a) => memo('twc|' + JSON.stringify(a), 10 * 60000, () => twClips(a && a.login, a))));
  ipcMain.handle('tw-browse', wrap((a) => memo('twb|' + JSON.stringify(a), 60000, () => twBrowse(a))));
  ipcMain.handle('kick-live-search', wrap((a) => memo('kls|' + String((a && a.q) || '').toLowerCase() + '|' + ((a && a.limit) || ''), 60000, () => kickLiveSearch(a && a.q, a && a.limit))));
  ipcMain.handle('kick-browse', wrap((a) => memo('kb|'+JSON.stringify(a),60000,()=>kickBrowse(a||{}))));
  ipcMain.handle('yt-trending', wrap(() => memo('ytt|trending', 15 * 60000, () => ytTrending())));
  ipcMain.handle('chan-preview', wrap((a) => {
    a = a || {};
    const ref = String(a.ref || '');
    if (a.platform === 'twitch') return memo('cp|tw|' + ref, 5 * 60000, () => twPreview(ref));
    if (a.platform === 'kick') return memo('cp|kk|' + ref, 5 * 60000, () => kickPreview(ref));
    if (a.platform === 'youtube') return memo('cp|yt|' + ref, 10 * 60000, () => ytPreview(ref));
    return { ok: false, error: 'bad platform' };
  }));
}
module.exports = { register, ytSearch, twBrowse, kickBrowse, kickLiveSearch, twPreview, kickPreview, ytPreview, twClips, ytTrending };
