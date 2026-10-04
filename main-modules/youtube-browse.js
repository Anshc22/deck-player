// YouTube channel browsing without an API key: channel tabs (Videos = uploads,
// Live = past live streams, Shorts) with continuation paging and the
// Latest / Popular / Oldest order, plus channel search.
//
// Reads the same data youtube.com renders from (ytInitialData on the channel
// page, then the public youtubei/v1/browse endpoint for further pages).
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };

async function getText(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(url, { headers: Object.assign({ Accept: 'text/html' }, HEADERS), redirect: 'follow', signal: ctl.signal });
    const text = await res.text();
    // YouTube's "unusual traffic" page: say so instead of "not found".
    const limited = /\/sorry\//.test(res.url || '') || (res.status === 429) || /our systems have detected unusual traffic/i.test(text);
    return { status: res.status, text, limited };
  } finally { clearTimeout(t); }
}

const RATE_LIMITED = 'YouTube is rate-limiting this network right now (too many requests) — try again in a few minutes.';

function initialData(html) {
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s) || html.match(/window\["ytInitialData"\] = (\{.*?\});/s);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (_) { return null; }
}
function innertube(html) {
  return {
    key: (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '',
    version: (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20260101.00.00'
  };
}
function walk(o, fn) {
  if (!o || typeof o !== 'object') return;
  if (fn(o) === false) return;
  for (const k in o) walk(o[k], fn);
}

// "2.1K" / "1,234 views" / "3.4M" → number
function countOf(t) {
  const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return null;
  return Math.round(parseFloat(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[String(m[2] || '').toUpperCase()] || 1));
}
// "57:12" / "3:19:39" → seconds
function durOf(t) {
  const m = String(t || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  return m ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : 0;
}
// "5h ago" / "Streamed 2 days ago" / "3 weeks ago" → approximate epoch ms
function agoOf(t, now) {
  const s = String(t || '').toLowerCase();
  const m = s.match(/(\d+)\s*(second|sec|s|minute|min|m|hour|hr|h|day|d|week|wk|w|month|mo|year|yr|y)s?\b/);
  if (!m) return null;
  const n = +m[1];
  const u = m[2];
  const unit = /^(second|sec|s)$/.test(u) ? 1e3 : /^(minute|min|m)$/.test(u) ? 6e4 : /^(hour|hr|h)$/.test(u) ? 36e5
    : /^(day|d)$/.test(u) ? 864e5 : /^(week|wk|w)$/.test(u) ? 6048e5 : /^(month|mo)$/.test(u) ? 2592e6 : 31536e6;
  return (now || Date.now()) - n * unit;
}

function lockupItem(l, tab, now) {
  const id = l.contentId;
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  const md = l.metadata && l.metadata.lockupMetadataViewModel;
  const title = md && md.title && md.title.content;
  const parts = [];
  try {
    md.metadata.contentMetadataViewModel.metadataRows.forEach(r => (r.metadataParts || []).forEach(p => { if (p.text && p.text.content) parts.push(p.text.content); }));
  } catch (_) {}
  let dur = 0, live = false, upcoming = false;
  walk(l.contentImage, (o) => {
    if (o.thumbnailBadgeViewModel) {
      const txt = String(o.thumbnailBadgeViewModel.text || '');
      if (/^\d/.test(txt)) dur = durOf(txt) || dur;
      if (/^live$/i.test(txt)) live = true;
      if (/upcoming|premiere/i.test(txt)) upcoming = true;
    }
  });
  const viewsPart = parts.find(p => /^[\d.,]+[KMB]?( views?| watching)?$/i.test(p.trim()));
  const agoPart = parts.find(p => /ago|streamed|premiered|scheduled/i.test(p));
  if (parts.some(p => /watching/i.test(p))) live = true;
  if (parts.some(p => /scheduled|premieres/i.test(p))) upcoming = true;
  return {
    id, url: 'https://www.youtube.com/watch?v=' + id, title: title || id,
    thumb: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg',
    views: viewsPart ? countOf(viewsPart) : null, dur,
    ago: agoPart || '', ts: agoPart ? agoOf(agoPart, now) : null,
    pastLive: tab === 'streams' || /streamed/i.test(agoPart || ''),
    live, upcoming, short: false
  };
}
function shortItem(s, now) {
  let id = null;
  try { id = String(s.entityId || '').replace(/^shorts-shelf-item-/, ''); } catch (_) {}
  walk(s, (o) => { if (!id && o.reelWatchEndpoint && o.reelWatchEndpoint.videoId) id = o.reelWatchEndpoint.videoId; });
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  const om = s.overlayMetadata || {};
  return {
    id, url: 'https://www.youtube.com/shorts/' + id, title: (om.primaryText && om.primaryText.content) || id,
    thumb: 'https://i.ytimg.com/vi/' + id + '/oar2.jpg',
    views: countOf(om.secondaryText && om.secondaryText.content), dur: 0, ago: '', ts: null,
    pastLive: false, live: false, upcoming: false, short: true
  };
}
function itemsFrom(root, tab) {
  const now = Date.now();
  const items = []; let next = null;
  const sorts = {};
  walk(root, (o) => {
    if (o.lockupViewModel) { const it = lockupItem(o.lockupViewModel, tab, now); if (it) items.push(it); return false; }
    if (o.shortsLockupViewModel) { const it = shortItem(o.shortsLockupViewModel, now); if (it) items.push(it); return false; }
    if (o.continuationItemRenderer) {
      // first one = the grid's next page (a later one can belong to another shelf)
      try { if (!next) next = o.continuationItemRenderer.continuationEndpoint.continuationCommand.token; } catch (_) {}
      return false;
    }
    // Sort chips (Latest / Popular / Oldest) on the Videos/Live/Shorts tabs
    if (o.chipViewModel && o.chipViewModel.text) {
      let tok = null;
      walk(o.chipViewModel, (x) => { if (!tok && x.continuationCommand && x.continuationCommand.token) tok = x.continuationCommand.token; });
      const k = String(o.chipViewModel.text).toLowerCase();
      if (tok && /latest|popular|oldest/.test(k)) sorts[k.match(/latest|popular|oldest/)[0]] = tok;
    }
    if (o.chipCloudChipRenderer && o.chipCloudChipRenderer.text) {
      let tok = null;
      walk(o.chipCloudChipRenderer, (x) => { if (!tok && x.continuationCommand && x.continuationCommand.token) tok = x.continuationCommand.token; });
      const k = String((o.chipCloudChipRenderer.text.simpleText) || (o.chipCloudChipRenderer.text.runs || []).map(r => r.text).join('')).toLowerCase();
      if (tok && /latest|popular|oldest/.test(k)) sorts[k.match(/latest|popular|oldest/)[0]] = tok;
    }
  });
  return { items, next, sorts };
}

// Session: channel page context kept per target so later pages reuse it.
const sessions = new Map();

function channelPath(target) {
  const t = String(target || '').trim();
  if (/^UC[A-Za-z0-9_-]{22}$/.test(t)) return 'https://www.youtube.com/channel/' + t;
  if (/^https?:\/\//i.test(t)) {
    const m = t.match(/youtube\.com\/((?:channel\/UC[A-Za-z0-9_-]{22})|(?:@[^/?#]+)|(?:c\/[^/?#]+)|(?:user\/[^/?#]+))/);
    if (m) return 'https://www.youtube.com/' + m[1];
  }
  if (/^@/.test(t)) return 'https://www.youtube.com/' + t;
  return 'https://www.youtube.com/@' + t.replace(/^@/, '');
}

async function browse(ctx, token) {
  const res = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false' + (ctx.key ? '&key=' + ctx.key : ''), {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, HEADERS),
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: ctx.version, hl: 'en', gl: 'US' } }, continuation: token })
  });
  if (!res.ok) throw new Error('YouTube browse HTTP ' + res.status);
  return res.json();
}

// target: channel id / @handle / URL / a video id (resolved to its channel)
// tab: 'videos' | 'streams' | 'shorts'; sort: 'latest' | 'popular' | 'oldest'
// continuation: token from a previous call → next page
async function channelTab({ target, tab, sort, continuation } = {}) {
  tab = ['videos', 'streams', 'shorts'].includes(tab) ? tab : 'videos';
  try {
    let t = String(target || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(t) && !/^UC/.test(t)) {
      // a video id → its channel
      const w = await getText('https://www.youtube.com/watch?v=' + t);
      const cm = w.text.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/);
      if (!cm) return { ok: false, error: w.limited ? RATE_LIMITED : 'Could not find the channel of that video.' };
      t = cm[1];
    }
    const base = channelPath(t);
    const sk = base + '|' + tab;
    if (continuation) {
      const ctx = sessions.get(sk);
      if (!ctx) return { ok: false, error: 'Browse session expired — reopen the channel.' };
      const j = await browse(ctx, continuation);
      const r = itemsFrom(j, tab);
      return { ok: true, channel: ctx.channel, items: r.items, continuation: r.next, sorts: ctx.sorts };
    }
    const page = await getText(base + '/' + tab);
    if (page.status === 404) return { ok: false, error: 'Channel not found.' };
    const data = initialData(page.text);
    if (!data) return { ok: false, error: page.limited || /consent|unusual traffic/i.test(page.text) ? RATE_LIMITED : 'Could not read the channel page.' };
    const md = (data.metadata && data.metadata.channelMetadataRenderer) || {};
    const tabs = [];
    walk(data, (o) => { if (o.tabRenderer && o.tabRenderer.title) tabs.push(String(o.tabRenderer.title).toLowerCase()); });
    const channel = {
      id: md.externalId || (page.text.match(/"externalId":"(UC[A-Za-z0-9_-]{22})"/) || [])[1] || '',
      title: md.title || '', avatar: (md.avatar && md.avatar.thumbnails && md.avatar.thumbnails[0] && md.avatar.thumbnails[0].url) || '',
      handle: ((md.vanityChannelUrl || '').match(/@[^/]+$/) || [''])[0], url: md.channelUrl || base,
      hasLive: tabs.includes('live'), hasShorts: tabs.includes('shorts')
    };
    const ctx = Object.assign(innertube(page.text), { channel, sorts: {} });
    let r = itemsFrom(data, tab);
    ctx.sorts = r.sorts;
    sessions.set(sk, ctx);
    // The renderer re-keys the channel by its UC id after the first page
    // (@handle → UC…), which changes its session key — alias both forms so
    // continuations survive the switch (and vice versa).
    try {
      if (channel && channel.id) {
        const alt = channelPath(channel.id) + '|' + tab;
        if (alt !== sk) sessions.set(alt, ctx);
      }
    } catch (e) {}
    if (sessions.size > 40) sessions.delete(sessions.keys().next().value);
    // The page opens on "Latest"; Popular / Oldest come from the sort chips.
    if (sort && sort !== 'latest' && r.sorts[sort]) {
      const j = await browse(ctx, r.sorts[sort]);
      r = Object.assign(itemsFrom(j, tab), { sorts: r.sorts });
    }
    // Tab missing (e.g. no Live tab): YouTube falls back to the home tab — say so.
    const selected = [];
    walk(data, (o) => { if (o.tabRenderer && o.tabRenderer.selected) selected.push(String(o.tabRenderer.title || '').toLowerCase()); });
    const want = { videos: 'videos', streams: 'live', shorts: 'shorts' }[tab];
    if (selected.length && selected.indexOf(want) < 0) return { ok: true, channel, items: [], continuation: null, sorts: {}, missingTab: true };
    return { ok: true, channel, items: r.items, continuation: r.next, sorts: r.sorts };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
}

async function searchChannels(query) {
  try {
    const q = String(query || '').trim();
    if (!q) return { ok: true, channels: [] };
    // sp=EgIQAg== : "Channels" filter
    const page = await getText('https://www.youtube.com/results?sp=EgIQAg%253D%253D&search_query=' + encodeURIComponent(q));
    const data = initialData(page.text);
    if (!data) return { ok: false, error: page.limited ? RATE_LIMITED : 'Could not read YouTube search.' };
    const out = [];
    walk(data, (o) => {
      if (!o.channelRenderer) return;
      const c = o.channelRenderer;
      const txt = (x) => (x && (x.simpleText || (x.runs || []).map(r => r.text).join(''))) || '';
      // YouTube puts the @handle in subscriberCountText and the subscriber
      // count in videoCountText on channel results.
      const a = txt(c.subscriberCountText), b = txt(c.videoCountText);
      const handle = /^@/.test(a) ? a : (/^@/.test(b) ? b : '');
      const subs = /subscriber/i.test(b) ? b : (/subscriber/i.test(a) ? a : '');
      let thumb = (c.thumbnail && c.thumbnail.thumbnails && c.thumbnail.thumbnails.slice(-1)[0] && c.thumbnail.thumbnails.slice(-1)[0].url) || '';
      if (thumb.startsWith('//')) thumb = 'https:' + thumb;
      out.push({ id: c.channelId, title: txt(c.title), handle, subs, thumb,
        url: handle ? 'https://www.youtube.com/' + handle : 'https://www.youtube.com/channel/' + c.channelId });
      return false;
    });
    return { ok: true, channels: out.slice(0, 20) };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
}

function register(ipcMain) {
  ipcMain.handle('yt-channel-tab', (_e, opts) => channelTab(opts || {}));
  ipcMain.handle('yt-channel-search', (_e, q) => searchChannels(q));
}

module.exports = { register, channelTab, searchChannels, _test: { agoOf, durOf, countOf } };
