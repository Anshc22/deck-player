// Upcoming events for the countdown cards, all key-free:
//   • YouTube premieres / scheduled streams — from the watch page of one video
//     or a channel's Live tab (scheduled start time + title)
//   • Twitch — the channel's next scheduled segment, and whether the live
//     stream has Drops enabled (the DropsEnabled tag; the drop *campaigns*
//     themselves need a signed-in Twitch web session, which Deck doesn't have)
'use strict';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const TW_CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

async function page(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.8', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
  return { status: res.status, text: await res.text(), url: res.url };
}
function braced(html, marker) {
  const m = new RegExp(marker + '\\s*=\\s*\\{').exec(html);
  if (!m) return null;
  const start = m.index + m[0].length - 1;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch (_) { return null; } } }
  }
  return null;
}
function walk(o, fn) {
  if (!o || typeof o !== 'object') return;
  if (fn(o) === false) return;
  for (const k in o) walk(o[k], fn);
}
const txt = (t) => !t ? '' : (t.simpleText || (t.runs || []).map(r => r.text).join('') || '');
// Modern channel pages render shelves as lockupViewModel (not videoRenderer):
// contentId = video id, title in metadata, and the bottom overlay badge says
// what it is ("3:38:11" VOD vs "UPCOMING"/"Scheduled for …"/"LIVE").
function ytLockupBadge(lm) {
  try {
    const ovs = (((lm.contentImage || {}).thumbnailViewModel || {}).overlays) || [];
    for (const o of ovs) {
      const b = o.thumbnailBottomOverlayViewModel;
      const badges = (b && b.badges) || [];
      for (const x of badges) {
        const tb = x.thumbnailBadgeViewModel || {};
        const s = [tb.text, tb.animatedText, tb.accessibilityText].filter(Boolean).join(' ');
        if (s) return s;
      }
    }
  } catch (_) {}
  return '';
}
function ytLockupTitle(lm) {
  try { return ((((lm.metadata || {}).lockupMetadataViewModel || {}).title || {}).content) || ''; } catch (_) { return ''; }
}
function ytLockupThumb(lm) {
  try {
    const src = (((((lm.contentImage || {}).thumbnailViewModel || {}).image || {}).sources) || []);
    return (src[src.length - 1] || {}).url || '';
  } catch (_) { return ''; }
}
// isShelf: the /streams tab only lists live + upcoming, so every video there
// counts (ytVideo confirms + timestamps). Elsewhere (the /videos tab) only
// badge-marked upcoming items count — VODs carry duration badges.
function ytLockupList(data, isShelf) {
  const found = [];
  walk(data, (o) => {
    const lm = o && o.lockupViewModel;
    if (lm && lm.contentId && lm.contentType !== 'LOCKUP_CONTENT_TYPE_CHANNEL') {
      const id = String(lm.contentId);
      if (/^[A-Za-z0-9_-]{11}$/.test(id)) {
        const badge = ytLockupBadge(lm);
        const isDur = /^\d{1,3}:\d{2}(:\d{2})?$/.test(badge.trim());
        if (isShelf || (!isDur && /upcoming|scheduled|premiere|waiting|live|now playing/i.test(badge))) {
          found.push({ id, start: null, title: String(ytLockupTitle(lm) || '').slice(0, 140), thumb: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg' });
          return false;
        }
      }
      return false;
    }
  });
  return found;
}
function ytLegacyList(data) {
  const found = [];
  walk(data, (o) => {
    const v = o.videoRenderer || o.gridVideoRenderer;
    if (v && v.videoId) {
      const ov = JSON.stringify(v.thumbnailOverlays || '');
      const ue = v.upcomingEventData && v.upcomingEventData.startTime ? (+v.upcomingEventData.startTime) * 1000 : null;
      if (ue || /"style":"UPCOMING"/.test(ov)) found.push({ id: v.videoId, start: ue, title: txt(v.title), thumb: 'https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg' });
      return false;
    }
  });
  return found;
}

async function ytVideo(id) {
  const { text } = await page('https://www.youtube.com/watch?v=' + encodeURIComponent(id) + '&hl=en');
  const pr = braced(text, 'ytInitialPlayerResponse');
  if (!pr) return { ok: false, error: 'watch page unreadable' };
  const vd = pr.videoDetails || {};
  const slate = pr.playabilityStatus && pr.playabilityStatus.liveStreamability && pr.playabilityStatus.liveStreamability.liveStreamabilityRenderer;
  const off = slate && slate.offlineSlate && slate.offlineSlate.liveStreamOfflineSlateRenderer;
  const start = off && off.scheduledStartTime ? (+off.scheduledStartTime) * 1000 : null;
  let avatar = '';
  try {
    walk(braced(text, 'ytInitialData'), (o) => {
      const th = o.videoOwnerRenderer && o.videoOwnerRenderer.thumbnail && o.videoOwnerRenderer.thumbnail.thumbnails;
      if (th && th.length) { avatar = th[th.length - 1].url || ''; return false; }
      return !avatar;
    });
  } catch (_) {}
  if (avatar && avatar.indexOf('//') === 0) avatar = 'https:' + avatar;
  const upcoming = !!(vd.isUpcoming || (start && start > Date.now() - 60000 && !vd.isLive));
  return {
    ok: true, id, upcoming, live: !!vd.isLive, start,
    premiere: !!(off && /premiere/i.test(txt(off.mainText) + ' ' + txt(off.subtitleText))),
    title: vd.title || '', channel: vd.author || '', channelId: vd.channelId || '', avatar,
    thumb: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg',
    status: pr.playabilityStatus && pr.playabilityStatus.status
  };
}
async function ytChannel(target) {
  let url = String(target || '').trim();
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      if (!/^(?:www\.|m\.)?youtube\.com$/i.test(parsed.hostname)) return { ok: false, error: 'bad channel host' };
      url = 'https://www.youtube.com' + parsed.pathname;
    } catch (_) { return { ok: false, error: 'bad channel url' }; }
  } else {
    if (/^UC[\w-]{10,}$/.test(url)) url = 'https://www.youtube.com/channel/' + url;
    else if (url.charAt(0) === '@') url = 'https://www.youtube.com/' + url;
    else return { ok: false, error: 'bad channel' };
  }
  url = url.replace(/\/(featured|videos|streams|live|shorts|about)?\/?$/, '') + '/streams';
  try { url = await require('./yt-handles').rewriteUrl(url); } catch (_) {}
  const { text } = await page(url);
  const m = text.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  let data = null;
  try { data = m && JSON.parse(m[1]); } catch (_) {}
  if (!data) return { ok: false, error: 'channel page unreadable' };
  const found = ytLegacyList(data).concat(ytLockupList(data, true));
  // The /videos tab sometimes surfaces an upcoming item the /streams tab
  // omits: same parser, badge-marked upcoming only.
  try {
    const vurl = url.replace(/\/streams\/?$/, '/videos');
    const vr = await page(vurl);
    const vm = vr.text.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    let vdata = null;
    try { vdata = vm && JSON.parse(vm[1]); } catch (_) {}
    if (vdata) {
      for (const e of ytLegacyList(vdata).concat(ytLockupList(vdata, false))) {
        if (!found.some(f => f.id === e.id)) found.push(e);
      }
    }
  } catch (_) {}
  // The Live tab shows "Scheduled for …" without the timestamp: read it from the video.
  for (const f of found.slice(0, 6)) {
    if (f.start) continue;
    try { const r = await ytVideo(f.id); if (r.ok && r.upcoming && r.start) { f.start = r.start; f.title = f.title || r.title; } } catch (_) {}
  }
  let name = '', avatar = '';
  try { name = data.metadata.channelMetadataRenderer.title || ''; } catch (_) {}
  try { const th = data.metadata.channelMetadataRenderer.avatar.thumbnails; avatar = (th[th.length - 1] || {}).url || ''; } catch (_) {}
  const seen = {};
  return { ok: true, channel: name, avatar, events: found.filter(e => e.start && !seen[e.id] && (seen[e.id] = 1)).sort((a, b) => a.start - b.start).slice(0, 6) };
}
async function twitch(login) {
  const q = '{user(login:' + JSON.stringify(String(login).toLowerCase()) + '){id displayName profileImageURL(width:150) stream{id game{displayName} freeformTags{name}} channel{schedule{nextSegment{startAt endAt title categories{name}}}}}}';
  const res = await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-Id': TW_CLIENT, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q }), signal: AbortSignal.timeout(10000) });
  const j = await res.json();
  const u = j && j.data && j.data.user;
  if (!u) return { ok: false, error: 'channel not found' };
  const seg = u.channel && u.channel.schedule && u.channel.schedule.nextSegment;
  const tags = u.stream && u.stream.freeformTags ? u.stream.freeformTags.map(t => t.name) : [];
  return {
    ok: true, name: u.displayName, avatar: u.profileImageURL || '', live: !!u.stream, game: u.stream && u.stream.game ? u.stream.game.displayName : '',
    drops: tags.some(t => /^dropsenabled$/i.test(t)),
    next: seg && seg.startAt ? { start: Date.parse(seg.startAt), end: seg.endAt ? Date.parse(seg.endAt) : null, title: seg.title || '', game: seg.categories && seg.categories[0] ? seg.categories[0].name : '' } : null
  };
}

function register(ipcMain) {
  const wrap = (fn) => async (_e, a) => { try { return await fn(a); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; } };
  ipcMain.handle('yt-upcoming-video', wrap((id) => /^[A-Za-z0-9_-]{11}$/.test(String(id || '')) ? ytVideo(id) : { ok: false, error: 'bad id' }));
  ipcMain.handle('yt-upcoming-channel', wrap((t) => ytChannel(t)));
  ipcMain.handle('twitch-event-info', wrap((l) => /^[A-Za-z0-9_]{2,30}$/.test(String(l || '')) ? twitch(l) : { ok: false, error: 'bad login' }));
}
module.exports = { register, ytVideo, ytChannel, twitch, ytLockupList, ytLegacyList };
