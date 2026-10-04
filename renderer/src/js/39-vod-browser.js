  // ——— VOD browser ———
  // A floating panel (the queue and slots stay usable behind it, so results
  // can be dragged into the Media queue or onto a slot). Any YouTube, Twitch
  // or Kick channel: pick it from the active slot, favorites / channels you
  // watch, or search by name / paste a link. Per channel:
  //   YouTube — Uploads · Past lives (finished streams) · Shorts (if enabled)
  //   Twitch  — Past broadcasts · Highlights · Uploads
  //   Kick    — VODs
  // Time range (7 days … all time), sort (newest / most views / longest /
  // random, with a Shuffle button for fresh picks), NEW highlight + "only
  // new" filter, hide watched, title filter, pages of 24. Range and sort are
  // remembered.
  const VB_PAGE = 24;
  const VB_RANGES = { today: -1, '3d': 3, '7d': 7, '30d': 30, '6m': 182, '1y': 365, all: 0, custom: -2 };
  const VB_SEEN_KEY = 'deck_vb_seen_v1';
  const VB_PREFS_KEY = 'deck_vb_prefs_v1';
  const VB_SORTS = { date: 1, views: 1, duration: 1, random: 1 };
  const deckVB = {
    el: null, platform: '', channel: '', info: null, tab: 'videos', range: '30d', customFrom: '', customTo: '', sort: 'date',
    onlyNew: false, hideWatched: null, q: '', page: 0, items: [], cont: null, done: false,
    loading: false, gen: 0, prevVisit: 0, err: '', seed: (Math.random() * 4294967296) >>> 0,
    selChans: null
  };
  // Multi-select key for a channel pick.
  function vbSelKey(platform, channel) { return String(platform || '').toLowerCase() + ':' + String(channel || '').toLowerCase(); }
  function vbSelList() { return Array.isArray(deckVB.selChans) ? deckVB.selChans : []; }
  function vbSelHas(platform, channel) {
    const k = vbSelKey(platform, channel);
    return vbSelList().some(s => vbSelKey(s.platform, s.channel) === k);
  }
  // Toggle a channel chip: the grid below shows the merged videos of every
  // selected channel (the aggregate feeds, restricted to the selection).
  // Double-click still opens the single-channel view.
  function vbSelToggle(pick) {
    try {
      let sel = vbSelList().slice();
      const k = vbSelKey(pick.platform, pick.channel);
      const at = sel.findIndex(s => vbSelKey(s.platform, s.channel) === k);
      if (at >= 0) sel.splice(at, 1);
      else sel.push({ platform: pick.platform, channel: String(pick.channel), name: pick.label || pick.channel });
      deckVB.selChans = sel.length ? sel : null;
      if (deckVB.platform !== 'all') {
        deckVB.platform = 'all'; deckVB.channel = 'favorites'; deckVB.info = null; deckVB.tab = 'all';
      }
      vbPicks();
      vbReload();
    } catch (e) {}
  }
  try {
    const vp = JSON.parse(localStorage.getItem(VB_PREFS_KEY) || '{}') || {};
    if (VB_RANGES.hasOwnProperty(vp.range)) deckVB.range = vp.range;
    if (typeof vp.customFrom === 'string') deckVB.customFrom = vp.customFrom;
    if (typeof vp.customTo === 'string') deckVB.customTo = vp.customTo;
    if (VB_SORTS[vp.sort]) deckVB.sort = vp.sort;
    // Remembered section (platform/channel/tab): validated below on open.
    if (typeof vp.platform === 'string' && /^(all|youtube|twitch|kick)$/.test(vp.platform)) deckVB.platform = vp.platform;
    if (typeof vp.channel === 'string' && vp.channel.length < 160) deckVB.channel = vp.channel;
    if (typeof vp.tab === 'string' && vp.tab.length < 24) deckVB.tab = vp.tab;
  } catch (e) {}
  function vbSavePrefs() { try { localStorage.setItem(VB_PREFS_KEY, JSON.stringify({ range: deckVB.range, sort: deckVB.sort, customFrom: deckVB.customFrom, customTo: deckVB.customTo, platform: deckVB.platform, channel: deckVB.channel, tab: deckVB.tab })); } catch (e) {} }
  // Random order: a stable rank per video for the current seed, so pages
  // don't reshuffle while more videos load; Shuffle picks a new seed.
  function vbRank(url) {
    let h = (deckVB.seed ^ 0x9e3779b9) >>> 0;
    const str = String(url || '');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13;
    return h >>> 0;
  }
  function vbShuffle() {
    deckVB.seed = (Math.random() * 4294967296) >>> 0;
    deckVB.page = 0;
    vbRender();
    try { deckVB.el.querySelector('.vb-grid').scrollTop = 0; } catch (e) {}
  }
  function vbSeen() { try { return JSON.parse(localStorage.getItem(VB_SEEN_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function vbKey() { return deckVB.platform + ':' + String(deckVB.channel).toLowerCase(); }
  function vbMarkVisited() {
    try {
      if (!deckVB.platform || !deckVB.channel) return;
      const m = vbSeen(); m[vbKey()] = Date.now();
      const ks = Object.keys(m); if (ks.length > 300) ks.slice(0, ks.length - 300).forEach(k => delete m[k]);
      localStorage.setItem(VB_SEEN_KEY, JSON.stringify(m));
    } catch (e) {}
  }
  function vbRangeStart() {
    if (deckVB.range === 'today') { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
    if (deckVB.range === 'custom') {
      const t = Date.parse(deckVB.customFrom + 'T00:00:00');
      return isFinite(t) ? t : Date.now() - 7 * 86400000;
    }
    const d = VB_RANGES[deckVB.range];
    return d ? Date.now() - d * 86400000 : 0;
  }
  // Custom end day (inclusive) — everything else runs to now.
  function vbRangeEnd() {
    if (deckVB.range !== 'custom') return 0;
    const t = Date.parse(deckVB.customTo + 'T23:59:59');
    return isFinite(t) ? Math.min(t, Date.now()) : 0;
  }
  function vbRangeText() {
    const map = { today: 'today', '3d': 'the last 3 days', '7d': 'the last 7 days', '30d': 'the last 30 days', '6m': 'the last 6 months', '1y': 'the last year', all: 'all time' };
    if (deckVB.range === 'custom') {
      const f = (s) => { const d = new Date(s + 'T00:00:00'); return isFinite(d) ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : ''; };
      const a = f(deckVB.customFrom), b = f(deckVB.customTo);
      if (a && b) return a + ' – ' + b;
      if (a) return 'since ' + a;
      return 'custom range';
    }
    return map[deckVB.range] || 'all time';
  }
  // NEW: uploaded since your previous visit to this channel here (first
  // visit: the last 7 days) and less than 5% watched.
  function vbIsNew(v) {
    if (!v.ts) return false;
    const floor = deckVB.prevVisit || (Date.now() - 7 * 86400000);
    if (v.ts <= floor) return false;
    try { const w = deckWatchInfo(v.url); if (w && (w.done || (w.dur && w.max / w.dur >= 0.05))) return false; } catch (e) {}
    return true;
  }
  function vbHideWatched() { return deckVB.hideWatched == null ? deckHideWatched() : deckVB.hideWatched; }

  // ——— data sources ———
  async function vbFetchMore() {
    const gen = deckVB.gen;
    const P = deckVB.platform, ch = deckVB.channel;
    let got = [];
    if (P === 'all') return vbAllFetchMore(gen);
    if (P === 'youtube') {
      const sortMap = { date: 'latest', views: deckVB.range === 'all' ? 'popular' : 'latest', duration: 'latest' };
      let r = await window.deck.ytChannelTab({ target: ch, tab: deckVB.tab, sort: sortMap[deckVB.sort], continuation: deckVB.cont || undefined });
      if (gen !== deckVB.gen) return;
      // Stale continuation (pruned session): start this list over instead of
      // stranding the browser on an error.
      if (r && !r.ok && /session expired/i.test(r.error || '') && deckVB.cont) {
        deckVB.cont = null;
        r = await window.deck.ytChannelTab({ target: ch, tab: deckVB.tab, sort: sortMap[deckVB.sort] });
        if (gen !== deckVB.gen) return;
      }
      if (!r || !r.ok) throw new Error((r && r.error) || 'YouTube did not answer.');
      if (r.channel && !deckVB.info) {
        deckVB.info = { title: r.channel.title, avatar: r.channel.avatar, id: r.channel.id, url: r.channel.url, hasLive: r.channel.hasLive, hasShorts: r.channel.hasShorts };
        // Opened from a video / handle: key the channel by its id from now on
        // (NEW tracking and the channel chips stay consistent).
        if (r.channel.id && deckVB.channel !== r.channel.id) {
          const oldPrev = deckVB.prevVisit;
          deckVB.channel = r.channel.id;
          deckVB.prevVisit = vbSeen()[vbKey()] || oldPrev || 0;
          try { vbPicks(); } catch (e) {}
        }
      }
      if (r.missingTab) { deckVB.done = true; deckVB.err = deckVB.tab === 'streams' ? 'This channel has no past live streams.' : 'This channel has no Shorts.'; return; }
      got = r.items.map(v => Object.assign({}, v, { url: v.short ? 'https://www.youtube.com/shorts/' + v.id : v.url }));
      deckVB.cont = r.continuation || null;
      deckVB.done = !r.continuation;
    } else if (P === 'twitch') {
      if (!appSettings.twitchClientId) throw new Error('Twitch VODs need a Twitch Client-ID in Settings.');
      if (!deckVB.info) {
        const ur = await window.deck.fetchJson('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(ch.toLowerCase()));
        const u0 = ur && ur.data && ur.data.data && ur.data.data[0];
        if (!u0) throw new Error('Twitch channel not found.');
        deckVB.info = { title: u0.display_name, avatar: u0.profile_image_url, id: u0.id, url: 'https://www.twitch.tv/' + u0.login };
      }
      const type = { archive: 'archive', highlight: 'highlight', upload: 'upload' }[deckVB.tab] || 'archive';
      const sort = deckVB.sort === 'views' && deckVB.range === 'all' ? 'views' : 'time';
      const vr = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?user_id=' + encodeURIComponent(deckVB.info.id) + '&type=' + type + '&sort=' + sort + '&first=100' + (deckVB.cont ? '&after=' + encodeURIComponent(deckVB.cont) : ''));
      if (gen !== deckVB.gen) return;
      const d = (vr && vr.data) || {};
      got = (d.data || []).map(v => ({
        id: v.id, url: 'https://www.twitch.tv/videos/' + v.id, title: v.title, ts: Date.parse(v.created_at || v.published_at) || null,
        dur: deckVodParseTwitchDur(v.duration), views: v.view_count != null ? v.view_count : null,
        thumb: String(v.thumbnail_url || '').replace('%{width}', '320').replace('%{height}', '180'), pastLive: type === 'archive', exact: true
      }));
      deckVB.cont = (d.pagination && d.pagination.cursor) || null;
      deckVB.done = !deckVB.cont || !got.length;
    } else if (P === 'kick') {
      const kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(ch.toLowerCase()) + '/videos');
      if (gen !== deckVB.gen) return;
      const arr = Array.isArray(kr && kr.data) ? kr.data : [];
      if (!kr || !kr.ok && !arr.length) throw new Error('Kick did not answer (channel name right?).');
      if (!deckVB.info) deckVB.info = { title: ch, avatar: '', id: ch, url: 'https://kick.com/' + ch.toLowerCase() };
      got = arr.map(v => ({
        id: (v.video && v.video.uuid) || v.id, url: 'https://kick.com/' + ch.toLowerCase() + '/videos/' + ((v.video && v.video.uuid) || v.slug),
        title: v.session_title || v.title || 'Kick VOD', ts: Date.parse(String(v.start_time || v.created_at || '').replace(' ', 'T') + 'Z') || null,
        dur: Math.round((v.duration || 0) / 1000), views: v.views != null ? v.views : (v.video && v.video.views),
        thumb: (v.thumbnail && (v.thumbnail.src || v.thumbnail.url)) || '', pastLive: true, exact: true
      }));
      deckVB.cont = null; deckVB.done = true;
    }
    const have = {};
    deckVB.items.forEach(v => { have[v.url] = true; });
    got.forEach(v => { if (!have[v.url]) { deckVB.items.push(v); have[v.url] = true; } });
    got.forEach(v => { try { deckVinfoSet(v.url, { title: v.title, pubMs: v.ts && v.exact ? v.ts : null, pubText: v.ago || null, durSec: v.dur || null, thumb: v.thumb, views: v.views, viewsAt: v.views != null ? Date.now() : null, channel: deckVB.info && deckVB.info.title, pastLive: v.pastLive ? 1 : null }); } catch (e) {} });
  }
  // Load until the current page is full, or the list is exhausted / older
  // than the time range. Latest-first lists stop at the range boundary.
  async function vbEnsure() {
    const gen = deckVB.gen;
    const start = vbRangeStart();
    const needAll = deckVB.sort !== 'date' && !(deckVB.sort === 'views' && deckVB.range === 'all' && deckVB.platform !== 'kick');
    let guard = 0;
    while (!deckVB.done && guard++ < 60) {
      const vis = vbVisible();
      const oldest = deckVB.items.length ? Math.min.apply(null, deckVB.items.map(v => v.ts || Date.now())) : Date.now();
      const pastRange = start && oldest < start && deckVB.platform !== 'all';
      if (pastRange) break;
      if (!needAll && vis.length >= (deckVB.page + 1) * VB_PAGE + 1) break;
      deckVB.loading = true; vbRender();
      try { if (await vbFetchMore() === 'wait') break; } catch (e) { deckVB.err = String((e && e.message) || e); deckVB.done = true; }
      if (gen !== deckVB.gen) return;
    }
    deckVB.loading = false;
    vbRender();
  }
  function vbVisible() {
    const start = vbRangeStart();
    const end = vbRangeEnd();
    const q = deckVB.q.trim().toLowerCase();
    let list = deckVB.items.filter(v => {
      if (start && v.ts && v.ts < start) return false;
      if (end && v.ts && v.ts > end) return false;
      if (!deckShowShorts() && deckIsShortItem(v)) return false;
      if (deckVB.platform === 'all' && deckVB.tab !== 'all' && v.plat !== deckVB.tab) return false;
      if (q && String(v.title + ' ' + (v.chName || '')).toLowerCase().indexOf(q) < 0) return false;
      if (vbHideWatched() && deckIsWatched(v.url)) return false;
      if (deckVB.onlyNew && !vbIsNew(v)) return false;
      try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo({ url: v.url, title: v.title, channel: v.chName, channelId: v.chId })) return false; } catch (e) {}
      return true;
    });
    if (deckVB.sort === 'views') list = list.slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    else if (deckVB.sort === 'duration') list = list.slice().sort((a, b) => (b.dur || 0) - (a.dur || 0));
    else if (deckVB.sort === 'random') list = list.slice().sort((a, b) => vbRank(a.url) - vbRank(b.url));
    else list = list.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return list;
  }

  // Catch-up: the oldest video here with no finished watch record (unwatched
  // or half-watched). Undated items sort last so dated ones win.
  function vbCatchupPick(list) {
    const cands = (list || []).filter(v => {
      let w = null;
      try { w = deckWatchInfo(v.url); } catch (e) {}
      return !(w && w.done);
    });
    if (!cands.length) return null;
    cands.sort((a, b) => {
      const ta = (a.ts != null && isFinite(a.ts)) ? a.ts : Infinity;
      const tb = (b.ts != null && isFinite(b.ts)) ? b.ts : Infinity;
      return ta - tb;
    });
    return cands[0];
  }

  // ——— All channels: one mixed list ———
  // Every favorite YouTube / Twitch / Kick channel. Each channel is a set of
  // feeds (YouTube: uploads + past lives; Twitch: past broadcasts; Kick:
  // VODs) paged independently; a feed stops once it is older than the range.
  // Every favorite channel across YouTube / Twitch / Kick: direct channel
  // favorites plus the channels behind favorited videos/VODs (resolved via
  // vinfo and the VOD map). YouTube videos whose channel is not cached yet
  // trigger a one-time vinfo fetch; the chips repaint when it lands.
  let vbChanBackfillT = null, vbChanBackfillTries = 0, vbChanBackfillN = -1, vbFavLen = -1;
  function vbFavChannels() {
    const out = [], seen = {};
    let fetching = false;
    try { const fl = (favorites || []).length; if (fl !== vbFavLen) { vbFavLen = fl; vbChanBackfillTries = 0; } } catch (e) {}
    const push = (platform, channel, url, label) => {
      channel = String(channel || '');
      if (!channel || /^(undefined|null)$/i.test(channel)) return;
      const k = platform + ':' + channel.toLowerCase();
      if (seen[k]) return;
      seen[k] = 1;
      out.push({ platform, channel, url, name: String(label || channel).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '') });
    };
    (favorites || []).forEach((f) => {
      let p = null;
      try { p = parseUrl(f.url) || {}; } catch (e) {}
      const kind = p.kind || '';
      if (kind === 'twitch' || kind === 'kick' || kind === 'youtube-channel') {
        const c = vbFromUrl(f.url);
        if (!c || !/^(youtube|twitch|kick)$/.test(c.platform)) return;
        push(c.platform, c.channel, f.url, f.label);
        return;
      }
      if (kind === 'youtube' && p.id) {
        let cid = '', cname = '';
        try { const vi = deckVinfoGet(f.url); cid = vi.channelId || ''; cname = vi.channel || ''; } catch (e) {}
        if (!cid) {
          try { if (deckVinfoFetch(f.url)) fetching = true; } catch (e) {}
          return;
        }
        push('youtube', cid, f.url, cname || f.label);
        return;
      }
      if (kind === 'twitch-vod' && p.video) {
        let ch = p.channel || null;
        try { ch = ch || deckVodChannel[p.video]; } catch (e) {}
        if (!ch) return;
        push('twitch', ch, f.url, f.label);
        return;
      }
      if (kind === 'kick-vod' && p.channel) { push('kick', p.channel, f.url, f.label); return; }
    });
    if (fetching) vbChannelsBackfill();
    // A–Z by channel name (no cap: every favorite channel is listed).
    out.sort((a, b) => String(a.name || a.channel || '').localeCompare(String(b.name || b.channel || ''), undefined, { sensitivity: 'base' }));
    return out;
  }
  function vbAllChannels() { return vbFavChannels(); }
  function vbChannelsBackfill() {
    if (vbChanBackfillT || vbChanBackfillTries >= 4) return;
    vbChanBackfillTries++;
    vbChanBackfillT = setTimeout(() => {
      vbChanBackfillT = null;
      try {
        if (!(deckVB.el && deckVB.el.classList.contains('open'))) return;
        const n = vbAllChannels().length;
        vbPicks();
        if (deckVB.platform === 'all' && n !== vbChanBackfillN) {
          vbChanBackfillN = n;
          // Channels arrived after open: reload the aggregate without
          // dropping a remembered tab.
          if (deckVB.channel === 'favorites') { try { vbSavePrefs(); } catch (e) {} vbReload(); }
          else vbOpenChannel('all', 'favorites');
        }
      } catch (e) {}
    }, 4000);
  }
  function vbAllFeeds() {
    const feeds = [];
    // Multi-select active: only the ticked channels feed the merged list.
    const chans = vbSelList().length ? vbSelList() : vbAllChannels();
    chans.forEach((c) => {
      if (c.platform === 'youtube') { feeds.push({ c, kind: 'yt', tab: 'videos' }); feeds.push({ c, kind: 'yt', tab: 'streams' }); }
      else if (c.platform === 'twitch') feeds.push({ c, kind: 'tw' });
      else feeds.push({ c, kind: 'kick' });
    });
    feeds.forEach(fd => { fd.cont = null; fd.done = false; fd.oldest = Infinity; fd.err = ''; fd.retries = 0; fd.retryAt = 0; });
    return feeds;
  }
  // Transient failures (rate limits, network blips) vs permanent ones
  // (unknown channel, missing tab, missing Client-ID).
  function vbTransientErr(msg) {
    return /rate-limit|too many|429|timeout|timed out|network|fetch failed|econn|eai_again|socket hang|5\d\d|temporar|try again|did not answer/i.test(String(msg || ''));
  }
  function vbFeedOk(fd) { fd.err = ''; fd.retries = 0; fd.retryAt = 0; }
  // Failed feed: wait for an automatic retry (backoff 30s→5min, 6 tries) or
  // finish it. Returns true when a retry is scheduled.
  function vbFeedFail(fd, msg) {
    fd.err = String(msg || 'did not load').slice(0, 160);
    if (vbTransientErr(msg) && (fd.retries | 0) < 6) {
      fd.retries = (fd.retries | 0) + 1;
      fd.retryAt = Date.now() + Math.min(300000, 30000 * Math.pow(2, fd.retries - 1));
      return true;
    }
    fd.done = true;
    return false;
  }
  let vbRetryTimer = 0;
  function vbScheduleRetry() {
    try { clearTimeout(vbRetryTimer); } catch (e) {}
    try {
      const pend = (deckVB.allFeeds || []).filter(fd => !fd.done && fd.retryAt && fd.retryAt > Date.now());
      if (!pend.length || deckVB.platform !== 'all' || !deckVB.el || !document.body.contains(deckVB.el)) return;
      // Work remains: re-open a stale done so the wake-up actually fetches.
      deckVB.done = false;
      const wait = Math.min.apply(null, pend.map(fd => fd.retryAt)) - Date.now();
      vbRetryTimer = setTimeout(() => {
        try {
          if (!deckVB.el || !document.body.contains(deckVB.el) || deckVB.platform !== 'all') return;
          vbEnsure();
        } catch (e) {}
      }, Math.max(0, wait) + 1000);
    } catch (e) {}
  }
  async function vbAllFeedPage(fd) {
    const c = fd.c, tag = (v) => Object.assign(v, { plat: c.platform, chName: c.name, chId: c.channel });
    if (fd.kind === 'yt') {
      const r = await window.deck.ytChannelTab({ target: c.channel, tab: fd.tab, sort: 'latest', continuation: fd.cont || undefined });
      if (!r || !r.ok) { vbFeedFail(fd, (r && r.error) || 'YouTube did not answer'); return []; }
      if (r.missingTab) { fd.done = true; return []; }
      fd.cont = r.continuation || null; fd.done = !r.continuation; vbFeedOk(fd);
      if (r.channel && r.channel.title) c.name = r.channel.title;
      return r.items.filter(v => !v.live && !v.upcoming).map(v => tag(Object.assign({}, v, { url: v.short ? 'https://www.youtube.com/shorts/' + v.id : v.url, pastLive: fd.tab === 'streams' || v.pastLive })));
    }
    if (fd.kind === 'tw') {
      const login = c.channel.toLowerCase();
      const map = (v) => tag({ id: v.id, url: 'https://www.twitch.tv/videos/' + v.id, title: v.title, ts: Date.parse(v.created_at || v.published_at || v.publishedAt) || null, dur: v.duration != null ? deckVodParseTwitchDur(v.duration) : (v.dur || 0), views: v.view_count != null ? v.view_count : (v.views != null ? v.views : null), thumb: String(v.thumbnail_url || v.thumb || '').replace('%{width}', '320').replace('%{height}', '180'), pastLive: true, exact: true });
      if (appSettings.twitchClientId) {
        if (!fd.uid) {
          const ur = await window.deck.fetchJson('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(login));
          const u0 = ur && ur.data && ur.data.data && ur.data.data[0];
          if (u0) { fd.uid = u0.id; c.name = u0.display_name || c.name; }
        }
        if (fd.uid) {
          const vr = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?type=archive&first=100&user_id=' + encodeURIComponent(fd.uid) + (fd.cont ? '&after=' + encodeURIComponent(fd.cont) : ''));
          const d = (vr && vr.data) || {};
          if (Array.isArray(d.data)) {
            fd.cont = (d.pagination && d.pagination.cursor) || null;
            fd.done = !fd.cont || !d.data.length; vbFeedOk(fd);
            return d.data.map(map);
          }
        }
      }
      // No Client-ID (or Helix refused): Twitch's public reader, newest 50.
      const pr = window.deck.twitchPublic ? await window.deck.twitchPublic({ op: 'videos', login }) : null;
      if (pr && pr.ok) { fd.done = true; vbFeedOk(fd); return pr.videos.map(map); }
      vbFeedFail(fd, (pr && pr.error) || 'Twitch did not answer');
      return [];
    }
    const slug = c.channel.toLowerCase();
    const kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug) + '/videos').catch(() => null);
    if (!kr || kr.ok === false) { vbFeedFail(fd, 'Kick did not answer'); return []; }
    fd.done = true; vbFeedOk(fd);
    const arr = Array.isArray(kr && kr.data) ? kr.data : [];
    return arr.map(v => tag({
      id: (v.video && v.video.uuid) || v.id, url: 'https://kick.com/' + slug + '/videos/' + ((v.video && v.video.uuid) || v.slug),
      title: v.session_title || v.title || 'Kick VOD', ts: Date.parse(String(v.start_time || v.created_at || '').replace(' ', 'T') + 'Z') || null,
      dur: Math.round((v.duration || 0) / 1000), views: v.views != null ? v.views : (v.video && v.video.views),
      thumb: (v.thumbnail && (v.thumbnail.src || v.thumbnail.url)) || '', pastLive: true, exact: true
    }));
  }
  async function vbAllFetchMore(gen) {
    if (!deckVB.allFeeds) deckVB.allFeeds = vbAllFeeds();
    const start = vbRangeStart();
    const now = Date.now();
    // A feed that failed (retryAt set) always gets its retry, even if the
    // items seen so far look older than the range — otherwise done sticks
    // true and the retry starves.
    const want = deckVB.allFeeds.filter(fd => {
      if (fd.done) return false;
      if (fd.retryAt && fd.retryAt > now) return false;
      if (fd.retryAt) return true;
      return !(start && fd.oldest < start);
    });
    if (!want.length) {
      const pending = deckVB.allFeeds.some(fd => !fd.done && fd.retryAt && fd.retryAt > now);
      deckVB.done = !pending;
      if (pending) { vbScheduleRetry(); return 'wait'; }
      return;
    }
    // A few at a time (YouTube rate-limits bursts).
    const got = [];
    for (let i = 0; i < want.length; i += 4) {
      const part = await Promise.all(want.slice(i, i + 4).map(fd => vbAllFeedPage(fd).then((items) => {
        items.forEach(v => { if (v.ts && v.ts < fd.oldest) fd.oldest = v.ts; });
        if (!items.length && !(fd.retryAt && fd.retryAt > Date.now())) fd.done = true;
        return items;
      }).catch((e) => { vbFeedFail(fd, (e && e.message) || e); return []; })));
      if (gen !== deckVB.gen) return;
      part.forEach(list => list.forEach(v => got.push(v)));
      vbAllMerge(got.splice(0));
      vbRender();
    }
    deckVB.done = deckVB.allFeeds.every(fd => fd.done || (start && fd.oldest < start && !fd.retryAt));
    vbRefreshErr();
    vbScheduleRetry();
  }
  function vbRefreshErr() {
    try {
      const errs = (deckVB.allFeeds || []).filter(fd => fd.err);
      const pendN = (deckVB.allFeeds || []).filter(fd => !fd.done && fd.retryAt && fd.retryAt > Date.now()).length;
      deckVB.allErr = errs.length ? errs.length + ' feed' + (errs.length === 1 ? '' : 's') + ' did not load (' + errs[0].c.name + ': ' + errs[0].err + ')' + (pendN ? ' · retrying…' : '') : '';
    } catch (e) {}
  }
  function vbAllMerge(list) {
    const have = {};
    deckVB.items.forEach(v => { have[v.url] = true; });
    list.forEach((v) => {
      if (have[v.url]) return;
      deckVB.items.push(v); have[v.url] = true;
      try { deckVinfoSet(v.url, { title: v.title, pubMs: v.ts && v.exact ? v.ts : null, pubText: v.ago || null, durSec: v.dur || null, thumb: v.thumb, views: v.views, viewsAt: v.views != null ? Date.now() : null, channel: v.chName, pastLive: v.pastLive ? 1 : null }); } catch (e) {}
    });
  }

  // ——— UI ———
  function vbTabs() {
    if (deckVB.platform === 'youtube') return [['videos', 'Uploads'], ['streams', 'Past lives']].concat(deckShowShorts() ? [['shorts', 'Shorts']] : []);
    if (deckVB.platform === 'twitch') return [['archive', 'Past broadcasts'], ['highlight', 'Highlights'], ['upload', 'Uploads']];
    if (deckVB.platform === 'kick') return [['vods', 'VODs']];
    if (deckVB.platform === 'all') return [['all', 'Everything'], ['youtube', 'YouTube'], ['twitch', 'Twitch'], ['kick', 'Kick']];
    return [];
  }
  function vbBuild() {
    if (deckVB.el && document.body.contains(deckVB.el)) return deckVB.el;
    const el = document.createElement('div');
    el.className = 'vb-panel';
    el.id = 'vodBrowser';
    el.innerHTML =
      '<div class="vb-head"><span class="vb-title">' + deckIcon('film') + ' VOD browser</span><span class="vb-chan"></span>' +
        '<button type="button" class="vb-close" title="Close (Esc)">✕</button></div>' +
      '<div class="vb-row vb-search"><select class="vb-plat" title="Where to search"><option value="auto">All platforms</option><option value="kick">Kick</option><option value="twitch">Twitch</option><option value="youtube">YouTube</option></select>' +
        '<input type="text" class="vb-q" placeholder="Search a channel, or paste a channel / video link…" spellcheck="false">' +
        '<button type="button" class="fx-modal-btn vb-go">' + deckIcon('search') + ' Search</button></div>' +
      '<div class="vb-results"></div>' +
      '<div class="vb-picks"></div>' +
      '<div class="vb-row vb-tabs"></div>' +
      '<div class="vb-row vb-filters">' +
        '<label>Range <select class="vb-range"><option value="today">Today</option><option value="3d">Last 3 days</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="6m">Last 6 months</option><option value="1y">Last year</option><option value="all">All time</option><option value="custom">Custom…</option></select></label>' +
        '<span class="vb-custom" hidden><input type="date" class="vb-from" title="From"><span>–</span><input type="date" class="vb-to" title="To"></span>' +
        '<label>Sort <select class="vb-sort"><option value="date">Newest</option><option value="views">Most views</option><option value="duration">Longest</option><option value="random">Random</option></select></label>' +
        '<button type="button" class="fx-modal-btn vb-shuffle" title="Random: pick a new random set from this channel (Shuffle)">' + deckIcon('shuffle') + ' Shuffle</button>' +
        '<label class="vb-chk"><input type="checkbox" class="vb-onlynew"> Only new</label>' +
        '<label class="vb-chk"><input type="checkbox" class="vb-hidew"> Hide watched</label>' +
        '<input type="text" class="vb-filter" placeholder="Filter titles…" spellcheck="false">' +
        '<button type="button" class="fx-modal-btn vb-queuepage" title="Add every video on this page to the Media queue">' + deckIcon('queue') + ' Queue page</button>' +
        '<button type="button" class="fx-modal-btn vb-catchup" title="Play the oldest video here you have not finished yet">' + deckIcon('play') + ' Catch up</button></div>' +
      '<div class="vb-status"></div><div class="vb-grid"></div><div class="vb-pager"></div>';
    document.body.appendChild(el);
    const $ = (s) => el.querySelector(s);
    $('.vb-close').addEventListener('click', vbClose);
    $('.vb-go').addEventListener('click', () => vbSearch($('.vb-q').value, $('.vb-plat').value));
    // The platform dropdown is a live filter for the search: changing it
    // re-runs the current query instead of silently doing nothing.
    $('.vb-plat').addEventListener('change', () => { const q = $('.vb-q').value; if (String(q || '').trim()) vbSearch(q, $('.vb-plat').value); });
    $('.vb-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') vbSearch($('.vb-q').value, $('.vb-plat').value); if (e.key === 'Escape') vbClose(); });
    const reset = () => { deckVB.page = 0; vbRender(); vbEnsure(); };
    const paintCustom = () => {
      const on = deckVB.range === 'custom';
      $('.vb-custom').hidden = !on;
      if (on) {
        const today = new Date().toISOString().slice(0, 10);
        if (!deckVB.customFrom) deckVB.customFrom = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
        if (!deckVB.customTo) deckVB.customTo = today;
        $('.vb-from').value = deckVB.customFrom;
        $('.vb-to').value = deckVB.customTo;
        $('.vb-to').max = today;
      }
    };
    $('.vb-range').addEventListener('change', (e) => { deckVB.range = e.target.value; vbSavePrefs(); paintCustom(); reset(); });
    const customChanged = () => {
      let f = $('.vb-from').value, t = $('.vb-to').value;
      if (f && t && f > t) { const s = f; f = t; t = s; $('.vb-from').value = f; $('.vb-to').value = t; }
      deckVB.customFrom = f; deckVB.customTo = t;
      vbSavePrefs(); reset();
    };
    $('.vb-from').addEventListener('change', customChanged);
    $('.vb-to').addEventListener('change', customChanged);
    paintCustom();
    $('.vb-shuffle').addEventListener('click', vbShuffle);
    $('.vb-sort').addEventListener('change', (e) => {
      const before = deckVB.sort === 'views' && deckVB.range === 'all';
      deckVB.sort = e.target.value;
      vbSavePrefs();
      if (deckVB.sort === 'random') deckVB.seed = (Math.random() * 4294967296) >>> 0;
      // YouTube / Twitch "popular" is a different list: refetch for it.
      if (before !== (deckVB.sort === 'views' && deckVB.range === 'all')) vbReload(); else reset();
    });
    $('.vb-onlynew').addEventListener('change', (e) => { deckVB.onlyNew = e.target.checked; reset(); });
    $('.vb-hidew').addEventListener('change', (e) => { deckVB.hideWatched = e.target.checked; reset(); });
    let ft = 0;
    $('.vb-filter').addEventListener('input', (e) => { clearTimeout(ft); ft = setTimeout(() => { deckVB.q = e.target.value; reset(); }, 200); });
    $('.vb-queuepage').addEventListener('click', () => {
      const page = vbVisible().slice(deckVB.page * VB_PAGE, (deckVB.page + 1) * VB_PAGE);
      const res = page.map(v => deckQueueAddItem(v.url, v.title));
      deckQueueReport(res, '');
    });
    $('.vb-catchup').addEventListener('click', () => {
      try {
        const vis = vbVisible();
        if (!vis.length) { errorLine.textContent = 'Nothing here to catch up on yet.'; return; }
        const pick = vbCatchupPick(vis);
        if (!pick) { errorLine.textContent = 'Everything here is watched ✓.'; return; }
        input.value = pick.url;
        loadUrl(pick.url, activeSlot);
      } catch (e) {}
    });
    // Drag the header to move the panel. Drag it past the window edge and
    // release to tear it off into its own native window (any display) —
    // the current channel carries over and the inline panel closes.
    (function() {
      const h = $('.vb-head');
      let sx = 0, sy = 0, ox = 0, oy = 0, on = false, tear = false;
      const T = 48;
      const outside = (x, y) => x < -T || y < -T || x > window.innerWidth + T || y > window.innerHeight + T;
      const endDrag = (drop) => {
        if (!on) return;
        on = false;
        try { el.classList.remove('vb-tear'); } catch (err) {}
        try { h.title = ''; } catch (err) {}
        if (!drop || !tear) { tear = false; return; }
        tear = false;
        try {
          if (!DECK25_SECONDARY && typeof deckOpenPanel === 'function') {
            deckOpenPanel('vod', { platform: deckVB.platform || undefined, channel: deckVB.channel || undefined });
            vbClose();
          }
        } catch (err) {}
      };
      h.addEventListener('mousedown', (e) => { if (e.target.closest('button')) return; on = true; tear = false; sx = e.clientX; sy = e.clientY; const r = el.getBoundingClientRect(); ox = r.left; oy = r.top; e.preventDefault(); });
      document.addEventListener('mousemove', (e) => {
        if (!on) return;
        el.style.left = Math.max(0, Math.min(window.innerWidth - 120, ox + e.clientX - sx)) + 'px';
        el.style.top = Math.max(0, Math.min(window.innerHeight - 60, oy + e.clientY - sy)) + 'px';
        el.style.right = 'auto';
        tear = outside(e.clientX, e.clientY);
        try { h.title = tear ? 'Release to pop out into its own window' : ''; } catch (err) {}
        try { el.classList.toggle('vb-tear', tear); } catch (err) {}
      });
      document.addEventListener('mouseup', () => endDrag(true));
      // Release outside the window may not deliver mouseup: leaving the
      // document while armed still tears off; losing focus just ends the drag.
      document.addEventListener('mouseleave', () => endDrag(true));
      window.addEventListener('blur', () => { if (on && !tear) endDrag(false); });
    })();
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.target.closest('input, select')) vbClose(); });
    deckVB.el = el;
    return el;
  }
  function vbClose() {
    vbMarkVisited();
    if (deckVB.el) deckVB.el.classList.remove('open');
  }
  function vbPicks() {
    const box = deckVB.el.querySelector('.vb-picks');
    const picks = [];
    const add = (platform, channel, label, from) => {
      if (!channel || picks.some(p => p.platform === platform && p.channel.toLowerCase() === String(channel).toLowerCase())) return;
      picks.push({ platform, channel: String(channel), label, from });
    };
    try {
      const su = slots[activeSlot] && slots[activeSlot].url;
      const c = vbFromUrl(su);
      if (c) {
        let ch = c.channel, label = c.channel;
        const vi = deckVinfoGet(su);
        if (c.platform === 'youtube') { if (vi.channelId) ch = vi.channelId; label = vi.channel || (deckVB.info && deckVB.platform === 'youtube' && deckVB.info.title) || 'Channel in slot ' + (activeSlot + 1); if (deckVB.info && deckVB.platform === 'youtube' && !vi.channelId) ch = deckVB.info.id || ch; }
        add(c.platform, ch, label, 'slot ' + (activeSlot + 1));
      }
    } catch (e) {}
    try { vbFavChannels().forEach(c => add(c.platform, c.channel, c.name, 'favorite')); } catch (e) {}
    try {
      const m = deckViewedChannels();
      Object.keys(m).map(k => m[k]).sort((a, b) => (b.secs || 0) - (a.secs || 0)).slice(0, 12)
        .forEach(e => add(e.platform, e.platform === 'youtube' ? e.id : e.id, e.name || e.id, 'you watch'));
    } catch (e) {}
    box.innerHTML = picks.length ? '<span class="vb-picks-label">Channels</span>' : '';
    if (vbAllChannels().length) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'vb-pick vb-pick-all' + (deckVB.platform === 'all' && !vbSelList().length ? ' on' : '');
      all.innerHTML = deckIcon('grid') + '<span>All channels</span><em>' + vbAllChannels().length + '</em>';
      all.title = vbSelList().length ? 'Clear the channel selection' : 'Videos and VODs from all your favorite channels in one list';
      all.addEventListener('click', () => { deckVB.selChans = null; vbOpenChannel('all', 'favorites'); });
      box.appendChild(all);
    }
    // A–Z by channel name; every pick gets a chip (no cap).
    picks.sort((a, b) => String(a.label || a.channel || '').localeCompare(String(b.label || b.channel || ''), undefined, { sensitivity: 'base' }));
    picks.forEach(p => {
      const b = document.createElement('button');
      b.type = 'button';
      const selected = vbSelHas(p.platform, p.channel);
      const current = deckVB.platform === p.platform && String(deckVB.channel || '').toLowerCase() === String(p.channel).toLowerCase();
      b.className = 'vb-pick' + ((selected || (current && !vbSelList().length)) ? ' on' : '');
      b.innerHTML = deckPlatSvg(p.platform);
      b.appendChild(document.createTextNode((selected ? '✓ ' : '') + p.label));
      b.title = p.label + ' · ' + p.platform + ' · ' + p.from + ' — click to filter, double-click to open';
      b.setAttribute('aria-pressed', selected ? 'true' : 'false');
      b.addEventListener('click', () => vbSelToggle(p));
      b.addEventListener('dblclick', () => { deckVB.selChans = null; vbOpenChannel(p.platform, p.channel); });
      box.appendChild(b);
    });
  }
  // A URL → { platform, channel } for the browser (YouTube videos resolve to
  // their channel in main).
  function vbFromUrl(url) {
    let p = null;
    try { p = parseUrl(String(url || '').trim()); } catch (e) {}
    if (!p) return null;
    if (p.kind === 'twitch' || p.kind === 'twitch-vod' || p.kind === 'twitch-clip') {
      let ch = p.channel;
      try { if (!ch && p.video && deckVodChannel[p.video]) ch = deckVodChannel[p.video]; } catch (e) {}
      return ch ? { platform: 'twitch', channel: ch } : null;
    }
    if (p.kind === 'kick' || p.kind === 'kick-vod') return p.channel ? { platform: 'kick', channel: p.channel } : null;
    if (p.kind === 'youtube-channel') return { platform: 'youtube', channel: p.channelId || ('@' + (p.handle || p.legacy)) };
    if (p.kind === 'youtube' && p.id) {
      let cid = '';
      try { cid = deckVinfoGet(url).channelId || ''; } catch (e) {}
      return { platform: 'youtube', channel: cid || p.id };
    }
    return null;
  }
  async function vbSearch(q, plat) {
    q = String(q || '').trim();
    const box = deckVB.el.querySelector('.vb-results');
    if (!q) { box.innerHTML = ''; return; }
    const direct = vbFromUrl(q);
    if (direct) { box.innerHTML = ''; vbOpenChannel(direct.platform, direct.channel); return; }
    box.innerHTML = '<div class="vb-hint">Searching…</div>';
    const want = (x) => plat === 'auto' || plat === x;
    // Same search (and cache) as the URL bar, Ctrl+K and the library.
    const res = await deckChannelSearchAll(q, plat);
    box.innerHTML = res.length ? '' : '<div class="vb-hint">No channels found' + (want('twitch') && !appSettings.twitchClientId ? ' (Twitch search needs a Client-ID in Settings)' : '') + '.</div>';
    res.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vb-result';
      b.innerHTML = (c.thumb ? '<img alt="" loading="lazy">' : deckPlatSvg(c.platform)) + '<span class="vb-r-main"><b></b><em></em></span><span class="vb-r-plat plat-' + c.platform + '">' + deckPlatSvg(c.platform) + ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick' }[c.platform] || c.platform) + '</span>';
      if (c.thumb) b.querySelector('img').src = c.thumb;
      b.querySelector('b').textContent = c.label;
      b.querySelector('em').textContent = (c.live ? 'LIVE · ' : '') + (c.sub || '');
      b.addEventListener('click', () => { box.innerHTML = ''; vbOpenChannel(c.platform, c.channel); });
      box.appendChild(b);
    });
  }
  function vbReload() {
    deckVB.gen++;
    try { clearTimeout(vbRetryTimer); } catch (e) {}
    deckVB.items = []; deckVB.cont = null; deckVB.done = false; deckVB.err = ''; deckVB.page = 0;
    deckVB.allFeeds = null; deckVB.allErr = '';
    if (deckVB.platform === 'all') deckVB.info = { title: 'All your channels', avatar: '', id: 'all' };
    vbRender();
    vbEnsure();
  }
  function vbOpenChannel(platform, channel, tab) {
    vbMarkVisited();   // leaving the previous channel
    deckVB.platform = platform; deckVB.channel = String(channel); deckVB.info = null;
    deckVB.selChans = null;   // single-channel view: no multi-select filter
    deckVB.tab = vbTabs()[0][0];
    try {
      if (tab && vbTabs().some(t => t[0] === tab)) deckVB.tab = tab;
    } catch (e) {}
    deckVB.prevVisit = vbSeen()[vbKey()] || 0;
    try { vbSavePrefs(); } catch (e) {}
    vbPicks();
    vbReload();
  }
  // Preferred section on open: remembered platform/channel/tab when still
  // valid, else the all-channels aggregate (never the empty picker).
  function vbPreferredTarget() {
    try {
      const p = deckVB.platform, c = deckVB.channel;
      if (p && c) {
        if (p === 'all') return { platform: 'all', channel: c, tab: deckVB.tab };
        let favs = [];
        try { favs = vbFavChannels(); } catch (e) {}
        if (!favs.length) return { platform: p, channel: c, tab: deckVB.tab };
        if (favs.some(f => String(f.platform || '').toLowerCase() === p && String(f.channel || '').toLowerCase() === String(c).toLowerCase())) {
          return { platform: p, channel: c, tab: deckVB.tab };
        }
      }
    } catch (e) {}
    return { platform: 'all', channel: 'favorites', tab: 'all' };
  }
  function vbCard(v) {
    const card = document.createElement('div');
    card.className = 'vod-card vb-card' + (vbIsNew(v) ? ' is-new' : '');
    card.dataset.tipUrl = v.url;
    card.dataset.dragUrl = v.url;
    card.dataset.tipHint = 'Click to play in slot ' + (activeSlot + 1) + ' · ＋ or drag to queue · right-click for playlists';
    card.innerHTML = '<div class="vb-thumb">' + (v.thumb ? '<img loading="lazy" alt="">' : '') +
      (v.dur ? '<span class="vb-dur">' + fmtTime(v.dur) + '</span>' : '') +
      (vbIsNew(v) ? '<span class="vb-new">NEW</span>' : '') + deckWatchedBar(v.url) + '</div>' +
      '<div class="vod-meta"><div class="vod-title"></div><div class="vod-sub"></div>' + deckWatchedBadge(v.url) + '</div>' +
      '<button type="button" class="vb-add" title="Add to Media queue">＋</button>';
    if (v.thumb) card.querySelector('img').src = v.thumb;
    card.querySelector('.vod-title').textContent = v.title || v.url;
    let bits = [];
    try { if (typeof deckMetaLine === 'function') bits = deckMetaLine({ views: v.views, dateMs: v.ts, dateText: v.ago, streamed: !!v.pastLive, durSec: v.dur }); } catch (e) {}
    if (!bits.length) {
      if (v.views != null) bits.push(deckCompactViewers(v.views) + ' views');
      if (v.ago) bits.push(v.ago);
      else if (v.ts) bits.push((v.pastLive ? 'Streamed ' : '') + new Date(v.ts).toLocaleDateString());
    }
    card.querySelector('.vod-sub').textContent = bits.join(' · ');
    if (v.pastLive && (deckVB.platform === 'youtube' || v.plat === 'youtube')) card.querySelector('.vod-sub').insertAdjacentHTML('afterbegin', '<span class="rel-tag tag-vod">PAST LIVE</span> ');
    if (v.chName) {
      const chEl = document.createElement('div');
      chEl.className = 'vb-ch';
      chEl.innerHTML = deckPlatSvg(v.plat) + '<span></span>';
      chEl.querySelector('span').textContent = v.chName;
      chEl.title = 'Open ' + v.chName + ' in the VOD browser';
      chEl.addEventListener('click', (e) => { e.stopPropagation(); vbOpenChannel(v.plat, v.chId); });
      card.querySelector('.vod-meta').insertBefore(chEl, card.querySelector('.vod-sub'));
    }
    card.addEventListener('click', (e) => {
      if (e.target.closest('.vb-add')) return;
      input.value = v.url;
      loadUrl(v.url, activeSlot);
    });
    card.querySelector('.vb-add').addEventListener('click', (e) => { e.stopPropagation(); deckQueueReport([deckQueueAddItem(v.url, v.title)], '"' + String(v.title || '').slice(0, 50) + '"'); });
    try { if (typeof rydCard === 'function') rydCard(card, v.url); } catch (e) {}
    return card;
  }
  function vbRender() {
    const el = deckVB.el;
    if (!el) return;
    const $ = (s) => el.querySelector(s);
    const info = deckVB.info;
    $('.vb-chan').innerHTML = deckVB.platform ? deckPlatSvg(deckVB.platform) +
      (info && info.avatar ? '<img class="vb-av" alt="" src="' + escHtml(info.avatar) + '">' : '') + '<span>' + escHtml((info && info.title) || deckVB.channel) + '</span>' : '';
    const tabs = vbTabs();
    $('.vb-tabs').innerHTML = '';
    tabs.forEach(([k, label]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'vb-tab' + (deckVB.tab === k ? ' on' : ''); b.textContent = label;
      b.addEventListener('click', () => {
        if (deckVB.tab === k) return;
        deckVB.tab = k;
        try { vbSavePrefs(); } catch (e) {}
        // The mixed list is already loaded: a platform tab only filters it.
        if (deckVB.platform === 'all') { deckVB.page = 0; vbRender(); vbEnsure(); } else vbReload();
      });
      $('.vb-tabs').appendChild(b);
    });
    $('.vb-range').value = deckVB.range;
    $('.vb-custom').hidden = deckVB.range !== 'custom';
    if (deckVB.range === 'custom') {
      const today = new Date().toISOString().slice(0, 10);
      if (!deckVB.customFrom) deckVB.customFrom = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
      if (!deckVB.customTo) deckVB.customTo = today;
      $('.vb-from').value = deckVB.customFrom;
      $('.vb-to').value = deckVB.customTo;
      $('.vb-to').max = today;
    }
    $('.vb-sort').value = deckVB.sort;
    $('.vb-shuffle').hidden = deckVB.sort !== 'random';
    $('.vb-onlynew').checked = deckVB.onlyNew;
    $('.vb-hidew').checked = vbHideWatched();
    const grid = $('.vb-grid');
    const pager = $('.vb-pager');
    grid.innerHTML = ''; pager.innerHTML = '';
    if (!deckVB.platform) {
      $('.vb-status').textContent = 'Pick a channel above, or search for one.';
      return;
    }
    const vis = vbVisible();
    const pages = Math.max(1, Math.ceil(vis.length / VB_PAGE));
    if (deckVB.page >= pages) deckVB.page = pages - 1;
    const newCount = vis.filter(vbIsNew).length;
    const rangeTxt = vbRangeText();
    const selN = vbSelList().length;
    $('.vb-status').innerHTML = deckVB.err ? '<span class="vb-err">' + escHtml(deckVB.err) + '</span>' :
      escHtml(vis.length + (deckVB.done ? '' : '+') + ' video' + (vis.length === 1 ? '' : 's') + ' · ' + rangeTxt + (deckVB.sort === 'random' ? ' · random order' : '')) +
      (newCount ? ' · <b class="vb-newcount">' + newCount + ' new</b>' : '') + (deckVB.platform === 'all' ? ' · from ' + (selN ? selN + ' selected channel' + (selN === 1 ? '' : 's') : vbAllChannels().length + ' channel' + (vbAllChannels().length === 1 ? '' : 's')) + (deckVB.allErr ? ' · <span class="vb-err">' + escHtml(deckVB.allErr) + '</span>' : '') : '') + (deckVB.loading ? ' · loading…' : '');
    if (deckVB.sort === 'random' && deckVB.loading && !deckVB.done) {
      grid.innerHTML = '<p class="vb-hint vb-randload">' + deckIcon('shuffle') + ' Loading every video in ' + rangeTxt + ' to pick from… (' + deckVB.items.length + ' so far)</p>';
      return;
    }
    vis.slice(deckVB.page * VB_PAGE, (deckVB.page + 1) * VB_PAGE).forEach(v => grid.appendChild(vbCard(v)));
    if (!vis.length && !deckVB.loading && !deckVB.err && deckVB.platform === 'all' && !vbAllChannels().length) { $('.vb-status').textContent = ''; grid.innerHTML = '<p class="vb-hint">You don\u2019t follow any channels yet — ★ a channel, or search / paste one above.</p>'; return; }
    if (!vis.length && !deckVB.loading && !deckVB.err) grid.innerHTML = '<p class="vb-hint">Nothing in ' + rangeTxt + (deckVB.onlyNew ? ' that is new' : '') + (vbHideWatched() ? ' (watched videos hidden)' : '') + '.</p>';
    if (vis.length > VB_PAGE || !deckVB.done) {
      const mk = (label, page, dis) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'vb-pg' + (page === deckVB.page ? ' on' : ''); b.textContent = label; b.disabled = !!dis; b.addEventListener('click', () => { deckVB.page = page; vbRender(); vbEnsure(); try { grid.scrollTop = 0; } catch (e) {} }); return b; };
      pager.appendChild(mk('‹ Prev', deckVB.page - 1, deckVB.page === 0));
      const last = deckVB.done ? pages - 1 : pages;
      for (let k = 0; k <= last; k++) {
        if (last > 8 && k > 1 && k < last - 1 && Math.abs(k - deckVB.page) > 2) { if (!pager.lastChild || pager.lastChild.textContent !== '…') { const s = document.createElement('span'); s.textContent = '…'; pager.appendChild(s); } continue; }
        pager.appendChild(mk(String(k + 1) + (k === last && !deckVB.done ? '+' : ''), k, false));
      }
      pager.appendChild(mk('Next ›', deckVB.page + 1, deckVB.done && deckVB.page >= pages - 1));
    }
  }
  async function deckVodBrowserOpenV3(opts) {
    try {
      vbBuild();
      deckVB.el.classList.add('open');
      deckVB.el.style.zIndex = '420';
      let ch = null;
      if (opts && opts.platform && opts.channel) ch = opts;
      else { try { ch = vbFromUrl(slots[activeSlot] && slots[activeSlot].url); } catch (e) {} }
      if (!ch) { try { ch = vbPreferredTarget(); } catch (e) {} }
      // First open always loads (remembered section included) — later opens
      // only switch when the target actually changed.
      if (ch && (!deckVB._opened || !(ch.platform === deckVB.platform && String(ch.channel).toLowerCase() === String(deckVB.channel).toLowerCase()))) {
        deckVB._opened = true;
        vbOpenChannel(ch.platform, ch.channel, ch.tab);
      }
      else { vbPicks(); vbRender(); if (!deckVB.platform) setTimeout(() => { try { deckVB.el.querySelector('.vb-q').focus(); } catch (e) {} }, 50); }
      if (opts && opts.search) { deckVB.el.querySelector('.vb-q').value = opts.search; vbSearch(opts.search, 'auto'); }
    } catch (e) { errorLine.textContent = 'VOD browser failed: ' + String((e && e.message) || e).slice(0, 100); }
  }
  // The More-menu entry and every other caller get the new browser.
  deckVodBrowserOpen = deckVodBrowserOpenV3;
  document.addEventListener('deck-prefs', () => { if (deckVB.el && deckVB.el.classList.contains('open')) { if (!vbTabs().some(t => t[0] === deckVB.tab)) { deckVB.tab = vbTabs()[0][0]; vbReload(); } else vbRender(); } });

  // ——— Live now (top of the VOD browser) ———
  // The channel's stream(s) live right now, above its videos: YouTube can run
  // several at once (from its Live tab), Twitch / Kick one. Click to play,
  // ＋ or drag to queue. Refreshed every minute while the browser is open.
  deckVB.live = { key: '', items: [], at: 0 };
  let vbLiveGen = 0;
  async function vbFetchLive() {
    const P = deckVB.platform, ch = deckVB.channel;
    if (!P || !ch) return;
    const gen = ++vbLiveGen;
    let items = [];
    try {
      if (P === 'all') {
        vbAllChannels().forEach((c) => {
          let st = null, m = {};
          try { st = liveStatus[c.url]; m = liveMeta[c.url] || {}; } catch (e) {}
          if (st !== 'on') return;
          const p = parseUrl(c.url) || {};
          items.push({ url: c.url, title: c.name + (m.game ? ' — ' + m.game : '') + ' is live', thumb: p.kind === 'twitch' && p.channel ? 'https://static-cdn.jtvnw.net/previews-ttv/live_user_' + p.channel.toLowerCase() + '-440x248.jpg?t=' + Math.floor(Date.now() / 60000) : (avatarCacheGet(c.url) || ''), viewers: m.viewers != null ? m.viewers : null, game: m.game || '', since: null, plat: c.platform });
        });
      } else if (P === 'youtube') {
        const r = await window.deck.ytChannelTab({ target: ch, tab: 'streams', sort: 'latest' });
        items = ((r && r.ok && r.items) || []).filter(v => v.live).map(v => ({
          url: v.url || ('https://www.youtube.com/watch?v=' + v.id), title: v.title, thumb: (/^https:/.test(v.thumb || '') ? v.thumb : '') || ('https://i.ytimg.com/vi/' + v.id + '/mqdefault.jpg'), viewers: v.views != null ? v.views : null, game: '', since: null
        }));
      } else if (P === 'twitch') {
        const login = String(ch).toLowerCase();
        let st = null;
        if (appSettings.twitchClientId) {
          const r = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(login));
          if (r && r.ok && r.data && Array.isArray(r.data.data)) {
            const s = r.data.data[0];
            st = s ? { title: s.title, viewers: s.viewer_count, game: s.game_name, since: Date.parse(s.started_at) || null, thumb: String(s.thumbnail_url || '').replace('{width}', '440').replace('{height}', '248') } : false;
          }
        }
        if (st === null && window.deck.twitchPublic) {
          const r = await window.deck.twitchPublic({ op: 'stream', login });
          if (r && r.ok) st = r.live ? { title: '', viewers: r.viewers, game: r.game, since: null, thumb: '' } : false;
        }
        if (st) items = [{
          url: 'https://www.twitch.tv/' + login, title: st.title || ((deckVB.info && deckVB.info.title) || login) + ' is live',
          thumb: (st.thumb || 'https://static-cdn.jtvnw.net/previews-ttv/live_user_' + login + '-440x248.jpg') + '?t=' + Math.floor(Date.now() / 60000),
          viewers: st.viewers, game: st.game, since: st.since
        }];
      } else if (P === 'kick') {
        const slug = String(ch).toLowerCase();
        const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug));
        const d = r && r.data;
        if (d && deckVB.info && !deckVB.info.avatar && d.user && d.user.profile_pic) { deckVB.info.avatar = d.user.profile_pic; try { vbRender(); } catch (e) {} }
        const ls = d && d.livestream;
        if (ls) items = [{
          url: 'https://kick.com/' + slug, title: ls.session_title || slug + ' is live',
          thumb: (ls.thumbnail && (ls.thumbnail.src || ls.thumbnail.url)) || (d.banner_image && d.banner_image.url) || (d.user && d.user.profile_pic) || '',
          viewers: ls.viewer_count != null ? ls.viewer_count : ls.viewers, game: (ls.categories && ls.categories[0] && ls.categories[0].name) || '',
          since: Date.parse(String(ls.start_time || ls.created_at || '').replace(' ', 'T') + 'Z') || null
        }];
      }
    } catch (e) {}
    if (gen !== vbLiveGen) return;   // another channel was opened meanwhile
    deckVB.live = { key: P + ':' + ch, items, at: Date.now() };
    vbRenderLive();
  }
  function vbRenderLive() {
    const el = deckVB.el;
    if (!el) return;
    let box = el.querySelector('.vb-live');
    if (!box) {
      box = document.createElement('div');
      box.className = 'vb-live';
      el.querySelector('.vb-status').insertAdjacentElement('beforebegin', box);
    }
    const items = (deckVB.live && deckVB.live.items) || [];
    box.hidden = !items.length || !deckVB.platform;
    box.innerHTML = '';
    if (box.hidden) return;
    const head = document.createElement('div');
    head.className = 'vb-live-head';
    head.innerHTML = '<span class="live-badge on">LIVE NOW</span><span>' + (items.length > 1 ? items.length + ' streams live on this channel' : 'Streaming right now') + '</span>';
    box.appendChild(head);
    const row = document.createElement('div');
    row.className = 'vb-live-row';
    items.forEach((v) => {
      const card = document.createElement('div');
      card.className = 'vb-live-card';
      card.dataset.url = v.url;
      card.dataset.tipUrl = v.url;
      card.dataset.dragUrl = v.url;
      card.dataset.tipHint = 'Click to play in slot ' + (activeSlot + 1) + ' · ＋ or drag to queue';
      card.draggable = true;
      card.innerHTML = '<div class="vb-live-thumb">' + (v.thumb ? '<img alt="">' : deckPlatSvg(deckVB.platform)) +
        '<span class="vb-live-tag">● LIVE' + (v.viewers != null ? ' · <span data-vv-url="' + escHtml(v.url) + '" data-vv-fmt="watching">' + deckCompactViewers(v.viewers) + ' watching</span>' : '') + '</span></div>' +
        '<div class="vb-live-meta"><b></b><em></em></div>' +
        '<button type="button" class="vb-add" title="Add to Media queue">＋</button>';
      if (v.thumb) { const im = card.querySelector('img'); im.src = v.thumb; im.onerror = () => { const m = /[?&]v=([\w-]{11})/.exec(v.url); if (m && im.src.indexOf('hqdefault') < 0) im.src = 'https://i.ytimg.com/vi/' + m[1] + '/hqdefault.jpg'; else im.remove(); }; }
      card.querySelector('b').textContent = v.title || v.url;
      card.querySelector('em').textContent = [v.game, v.since ? 'live for ' + deckAgo(v.since).replace(/ ago$/, '') : ''].filter(Boolean).join(' · ');
      card.addEventListener('click', (e) => {
        if (e.target.closest('.vb-add')) return;
        input.value = v.url;
        loadUrl(v.url, activeSlot);
      });
      card.querySelector('.vb-add').addEventListener('click', (e) => { e.stopPropagation(); deckQueueReport([deckQueueAddItem(v.url, v.title)], '"' + String(v.title || '').slice(0, 50) + '"'); });
      row.appendChild(card);
    });
    box.appendChild(row);
  }
  try {
    const __vbOpenChannelLive = vbOpenChannel;
    vbOpenChannel = function(platform, channel) {
      deckVB.live = { key: '', items: [], at: 0 };
      vbLiveGen++;
      const r = __vbOpenChannelLive.apply(this, arguments);
      try { vbRenderLive(); } catch (e) {}
      vbFetchLive();
      return r;
    };
  } catch (e) {}
  // Reopening on the same channel: refresh when older than a minute.
  try {
    const __vbOpenV3Live = deckVodBrowserOpenV3;
    deckVodBrowserOpenV3 = async function(opts) {
      const r = await __vbOpenV3Live.apply(this, arguments);
      try { vbRenderLive(); if (deckVB.platform && Date.now() - (deckVB.live.at || 0) > 60000) vbFetchLive(); } catch (e) {}
      return r;
    };
    deckVodBrowserOpen = deckVodBrowserOpenV3;
  } catch (e) {}
  setInterval(() => { try { if (deckVB.el && deckVB.el.classList.contains('open') && deckVB.platform) vbFetchLive(); } catch (e) {} }, 60000);
  try { window.__deck25.vbFavChannels = () => { try { return vbFavChannels().map(c => ({ platform: c.platform, channel: c.channel, name: c.name })); } catch (e) { return []; } }; try { window.__deck25.vinfoSet = (url, patch) => { try { deckVinfoSet(url, patch); return true; } catch (e) { return false; } }; } catch (e) {} } catch (e) {}
  try { window.__deck25.vbLive = () => ({ platform: deckVB.platform, channel: deckVB.channel, items: ((deckVB.live && deckVB.live.items) || []).map(v => ({ url: v.url, title: v.title, viewers: v.viewers })), shown: !!(deckVB.el && deckVB.el.querySelector('.vb-live:not([hidden]) .vb-live-card')) }); } catch (e) {}
  try { window.__deck25.vbVisible = () => ({ platform: deckVB.platform, tab: deckVB.tab, done: deckVB.done, loading: deckVB.loading, page: deckVB.page, items: vbVisible().map(v => ({ url: v.url, plat: v.plat || deckVB.platform, ch: v.chName || '', ts: v.ts || 0, views: v.views == null ? null : v.views, dur: v.dur || 0, title: v.title })) }); } catch (e) {}
  try { window.__deck25.vbRetry = () => ({ transient: (m) => vbTransientErr(m), fail: (fd) => vbFeedFail(fd, fd && fd.err), feeds: () => (deckVB.allFeeds || []).map(fd => ({ chan: fd.c && fd.c.channel, done: !!fd.done, retries: fd.retries | 0, retryAt: fd.retryAt || 0, err: fd.err || '' })), forceFail: (dueInMs) => {
    const fd = (deckVB.allFeeds || []).find(f => !f.done);
    if (!fd) return null;
    vbFeedFail(fd, 'YouTube is rate-limiting (test 429)');
    if (dueInMs != null) fd.retryAt = Date.now() + dueInMs;
    try { vbRefreshErr(); } catch (e) {}
    try { vbRender(); } catch (e) {}
    try { vbScheduleRetry(); } catch (e) {}
    return { chan: fd.c && fd.c.channel, retries: fd.retries, retryIn: Math.max(0, (fd.retryAt || 0) - Date.now()) };
  }, ensureNow: () => { vbEnsure(); return true; } }); } catch (e) {}
