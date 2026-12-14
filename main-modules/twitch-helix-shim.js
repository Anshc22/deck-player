// Helix without a Client-ID. Twitch's official API (api.twitch.tv/helix)
// needs a registered app; most of Deck's Twitch reads (live status, avatars,
// VOD lists, game browsing, channel search) only need public data. When no
// Client-ID is set, fetch-json routes those Helix GETs here: the same answer
// comes from Twitch's public web GraphQL (what twitch.tv uses for signed-out
// visitors), returned in Helix's shape so callers don't change.
// Covered: users?login=|id=, streams?user_login=|user_id=|game_id=,
// videos?id=|user_id=(&type=archive&first=), search/channels?query=.
// Anything else → null (caller reports Helix's usual error).
'use strict';
const WEB_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const MAX = 100;

async function gql(query, variables) {
  const res = await fetch('https://gql.twitch.tv/gql', {
    method: 'POST', signal: AbortSignal.timeout(12000),
    headers: { 'Client-ID': WEB_CLIENT_ID, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  const j = await res.json().catch(() => null);
  return (j && j.data) || null;
}
const logins = (a) => a.map(s => String(s || '').toLowerCase().replace(/[^a-z0-9_]/g, '')).filter(Boolean).slice(0, MAX);
const ids = (a) => a.map(s => String(s || '').replace(/\D/g, '')).filter(Boolean).slice(0, MAX);
// Helix duration: "3h2m1s".
function dur(sec) {
  sec = Math.max(0, Math.round(+sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + 'h' : '') + (h || m ? m + 'm' : '') + s + 's';
}
// Thumbnails: Helix hands out size templates; callers fill them in.
const tmpl = (u, w, h, pct) => String(u || '').replace(new RegExp('([-_])' + w + 'x' + h + '\\.'), pct ? '$1%{width}x%{height}.' : '$1{width}x{height}.');

const USER_F = 'id login displayName description profileImageURL(width:300) offlineImageURL createdAt';
const STREAM_F = 'id title type viewersCount createdAt previewImageURL(width:440,height:248) game{id name}';
const VIDEO_F = 'id title createdAt publishedAt lengthSeconds viewCount previewThumbnailURL(width:320,height:180) broadcastType description game{id name} owner{id login displayName}';

const userOut = (u) => ({
  id: u.id, login: u.login, display_name: u.displayName, type: '', broadcaster_type: '',
  description: u.description || '', profile_image_url: u.profileImageURL || '', offline_image_url: u.offlineImageURL || '',
  view_count: 0, created_at: u.createdAt || null
});
const streamOut = (s, u) => ({
  id: s.id, user_id: u.id, user_login: u.login, user_name: u.displayName,
  game_id: (s.game && s.game.id) || '', game_name: (s.game && s.game.name) || '', type: s.type || 'live',
  title: s.title || '', viewer_count: s.viewersCount || 0, started_at: s.createdAt || null, language: '',
  thumbnail_url: tmpl(s.previewImageURL, 440, 248, false), tag_ids: [], tags: [], is_mature: false
});
const videoOut = (v) => {
  const o = v.owner || {};
  return {
    id: v.id, stream_id: null, user_id: o.id || '', user_login: o.login || '', user_name: o.displayName || '',
    title: v.title || '', description: v.description || '', created_at: v.createdAt || null, published_at: v.publishedAt || v.createdAt || null,
    url: 'https://www.twitch.tv/videos/' + v.id, thumbnail_url: tmpl(v.previewThumbnailURL, 320, 180, true),
    viewable: 'public', view_count: v.viewCount || 0, language: '', type: String(v.broadcastType || 'archive').toLowerCase(),
    duration: dur(v.lengthSeconds), muted_segments: null, game_id: (v.game && v.game.id) || '', game_name: (v.game && v.game.name) || ''
  };
};

async function usersBy(q) {
  const L = logins(q.getAll('login')), I = ids(q.getAll('id'));
  if (!L.length && !I.length) return null;
  const out = [];
  if (L.length) { const d = await gql('query($l:[String!]){users(logins:$l){' + USER_F + ' stream{' + STREAM_F + '}}}', { l: L }); (d && d.users || []).forEach(u => u && out.push(u)); }
  if (I.length) { const d = await gql('query($i:[ID!]){users(ids:$i){' + USER_F + ' stream{' + STREAM_F + '}}}', { i: I }); (d && d.users || []).forEach(u => u && out.push(u)); }
  return out;
}

async function helixViaGql(url) {
  let u;
  try { u = new URL(url); } catch (_) { return null; }
  if (u.hostname !== 'api.twitch.tv' || !u.pathname.startsWith('/helix/')) return null;
  const path = u.pathname.slice(7).replace(/\/+$/, '');
  const q = u.searchParams;
  const first = Math.max(1, Math.min(MAX, parseInt(q.get('first') || '20', 10) || 20));
  if (path === 'users') {
    const list = await usersBy(q);
    return list ? { data: list.map(userOut) } : null;
  }
  if (path === 'streams') {
    if (q.get('game_id')) {
      const d = await gql('query($id:ID!,$n:Int){game(id:$id){streams(first:$n){edges{node{' + STREAM_F + ' broadcaster{id login displayName}}}}}}', { id: ids([q.get('game_id')])[0] || '0', n: first });
      const edges = (d && d.game && d.game.streams && d.game.streams.edges) || [];
      return { data: edges.map(e => e.node).filter(n => n && n.broadcaster).map(n => streamOut(n, n.broadcaster)), pagination: {} };
    }
    const qq = new URLSearchParams();
    q.getAll('user_login').forEach(x => qq.append('login', x));
    q.getAll('user_id').forEach(x => qq.append('id', x));
    const list = await usersBy(qq);
    if (!list) return null;
    return { data: list.filter(x => x.stream).map(x => streamOut(x.stream, x)).slice(0, first), pagination: {} };
  }
  if (path === 'videos') {
    const vid = ids(q.getAll('id'));
    if (vid.length) {
      const out = [];
      for (const id of vid.slice(0, 20)) {
        const d = await gql('query($id:ID!){video(id:$id){' + VIDEO_F + '}}', { id });
        if (d && d.video) out.push(videoOut(d.video));
      }
      return { data: out, pagination: {} };
    }
    const uid = ids([q.get('user_id')])[0];
    if (!uid) return null;
    const type = String(q.get('type') || 'all').toUpperCase();
    const types = type === 'ALL' ? null : [type === 'UPLOAD' ? 'UPLOAD' : type === 'HIGHLIGHT' ? 'HIGHLIGHT' : 'ARCHIVE'];
    const d = await gql('query($id:ID!,$n:Int,$t:[BroadcastType!]){user(id:$id){videos(first:$n,types:$t,sort:TIME){edges{node{' + VIDEO_F + '}}}}}', { id: uid, n: first, t: types });
    const edges = (d && d.user && d.user.videos && d.user.videos.edges) || [];
    return { data: edges.map(e => e.node).filter(Boolean).map(videoOut), pagination: {} };
  }
  if (path === 'search/channels') {
    const term = String(q.get('query') || '').trim().slice(0, 80);
    if (!term) return { data: [] };
    const d = await gql('query($q:String!,$n:Int){searchUsers(userQuery:$q,first:$n){edges{node{id login displayName profileImageURL(width:300) stream{' + STREAM_F + '}}}}}', { q: term, n: Math.min(first, 25) });
    const edges = (d && d.searchUsers && d.searchUsers.edges) || [];
    return {
      data: edges.map(e => e.node).filter(Boolean).map(n => ({
        id: n.id, broadcaster_login: n.login, display_name: n.displayName, broadcaster_language: '',
        game_id: (n.stream && n.stream.game && n.stream.game.id) || '', game_name: (n.stream && n.stream.game && n.stream.game.name) || '',
        is_live: !!n.stream, title: (n.stream && n.stream.title) || '', thumbnail_url: n.profileImageURL || '',
        started_at: (n.stream && n.stream.createdAt) || '', tag_ids: [], tags: []
      })),
      pagination: {}
    };
  }
  return null;
}

module.exports = { helixViaGql, WEB_CLIENT_ID, dur };
