// Public, read-only Twitch data that Helix does not give third-party apps:
// muted parts of VODs, VOD chat replay, live viewers + game without a
// Client-ID, and a channel's past broadcasts. Uses Twitch's public web GraphQL endpoint (the
// same the twitch.tv site uses for signed-out visitors). Never sends tokens;
// only the fixed queries below can run.
const WEB_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

async function gql(query) {
  const ctrl = new AbortController();
  const t = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
  try {
    const res = await fetch('https://gql.twitch.tv/gql', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Client-ID': WEB_CLIENT_ID, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    });
    const j = await res.json().catch(() => null);
    return (j && j.data) || null;
  } finally { clearTimeout(t); }
}
const login = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40);
const vidId = (s) => String(s || '').replace(/\D/g, '').slice(0, 14);

function register(ipcMain) {
  ipcMain.handle('twitch-public', async (_e, p) => {
    try {
      p = p || {};
      if (p.op === 'info') {
        const id = vidId(p.video);
        if (!id) return { ok:false, error:'bad video id' };
        const d = await gql('query { video(id: "' + id + '") { title lengthSeconds publishedAt viewCount previewThumbnailURL(width: 320, height: 180) owner { displayName login } } }');
        const v = d && d.video;
        return v ? { ok:true, info:{ title:v.title, channel:v.owner && (v.owner.displayName || v.owner.login), pubMs:Date.parse(v.publishedAt) || null,
          durSec:v.lengthSeconds, views:v.viewCount, thumb:v.previewThumbnailURL, pastLive:1 } } : { ok:false, error:'VOD not found' };
      }
      if (p.op === 'muted') {
        const id = vidId(p.video);
        if (!id) return { ok: false, error: 'bad video id' };
        const d = await gql('query { video(id: "' + id + '") { muteInfo { mutedSegmentConnection { nodes { duration offset } } } } }');
        const nodes = d && d.video && d.video.muteInfo && d.video.muteInfo.mutedSegmentConnection && d.video.muteInfo.mutedSegmentConnection.nodes;
        return { ok: !!(d && d.video), segments: (nodes || []).map(n => ({ offset: +n.offset || 0, duration: +n.duration || 0 })).filter(n => n.duration > 0) };
      }
      if (p.op === 'stream') {
        const l = login(p.login);
        if (!l) return { ok: false, error: 'bad login' };
        const d = await gql('query { user(login: "' + l + '") { id displayName profileImageURL(width: 70) stream { title viewersCount createdAt game { name } } } }');
        if (!d || !d.user) return { ok: false, error: 'not found' };
        const st = d.user.stream;
        return { ok: true, id: d.user.id, live: !!st, viewers: st ? st.viewersCount || 0 : null, game: st && st.game ? st.game.name : '', title: st && st.title ? String(st.title) : '', startedAt: st && st.createdAt ? st.createdAt : null, name: d.user.displayName || l, avatar: (d.user.profileImageURL || '').replace(/^http:\/\//i, 'https://') || '' };
      }
      if (p.op === 'channel') {
        // Offline channel title + last broadcast: streamers often announce
        // schedule changes there ("NEXT STREAM SUNDAY", "on vacation").
        const l = login(p.login);
        if (!l) return { ok: false, error: 'bad login' };
        const d = await gql('query { user(login: "' + l + '") { broadcastSettings { title } lastBroadcast { title startedAt } } }');
        if (!d || !d.user) return { ok: false, error: 'not found' };
        const lb = d.user.lastBroadcast || {};
        return { ok: true, title: (d.user.broadcastSettings && d.user.broadcastSettings.title) || '', lastTitle: lb.title || '', lastAt: lb.startedAt || null };
      }
      if (p.op === 'user') {
        const l = login(p.login);
        if (!l) return { ok: false, error: 'bad login' };
        const d = await gql('query { user(login: "' + l + '") { id displayName profileImageURL(width: 70) } }');
        if (!d || !d.user) return { ok: false, error: 'not found' };
        return { ok: true, id: d.user.id, login: l, name: d.user.displayName || l, avatar: (d.user.profileImageURL || '').replace(/^http:\/\//i, 'https://') || '' };
      }
      if (p.op === 'videos') {
        const l = login(p.login);
        if (!l) return { ok: false, error: 'bad login' };
        const d = await gql('query { user(login: "' + l + '") { videos(first: 50, type: ARCHIVE, sort: TIME) { edges { node { id title lengthSeconds publishedAt viewCount previewThumbnailURL(width: 320, height: 180) } } } } }');
        const edges = d && d.user && d.user.videos && d.user.videos.edges;
        return { ok: !!edges, videos: (edges || []).map(e => ({ id: e.node.id, title: e.node.title, dur: e.node.lengthSeconds || 0, publishedAt: e.node.publishedAt || null, views: e.node.viewCount != null ? e.node.viewCount : null, thumb: e.node.previewThumbnailURL || '' })) };
      }
      if (p.op === 'comments') {
        // VOD chat replay: one page of comments around an offset (seconds).
        const id = vidId(p.video);
        const off = Math.max(0, Math.floor(+p.offset || 0));
        if (!id) return { ok: false, error: 'bad video id' };
        const d = await gql('query { video(id: "' + id + '") { comments(contentOffsetSeconds: ' + off + ', first: 100) { edges { node { id contentOffsetSeconds commenter { displayName login } message { fragments { text emote { emoteID } } userBadges { setID version } userColor } } } } } }');
        const edges = d && d.video && d.video.comments && d.video.comments.edges;
        if (!Array.isArray(edges)) return { ok: false, error: d && d.video === null ? 'VOD not found or sub-only' : 'no comments' };
        return { ok: true, edges };
      }
      if (p.op === 'owner') {
        const id = vidId(p.video);
        const d = await gql('query { video(id: "' + id + '") { owner { id login } } }');
        const o = d && d.video && d.video.owner;
        return o ? { ok: true, id: o.id, login: o.login } : { ok: false };
      }
      return { ok: false, error: 'unknown op' };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
    }
  });
}

module.exports = { register };
