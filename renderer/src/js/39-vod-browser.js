  // ——— VOD browser ———
  // A floating panel (the queue and slots stay usable behind it, so results
  // can be dragged into the Media queue or onto a slot). Any YouTube, Twitch
  // or Kick channel: pick it from the active slot, favorites / channels you
  // watch, or search by name / paste a link. Per channel:
  //   YouTube — Uploads · Past lives (finished streams) · Shorts (if enabled)
  //   Twitch  — Past broadcasts · Highlights · Uploads
  //   Kick    — VODs
  // Time range (7 days … all time), sort (newest / most views / longest /
  // random, plus a Random button that shuffles the filtered results), NEW highlight + "only
  // new" filter, hide watched, title filter, pages of 24. Range and sort are
  // remembered.
  const VB_PAGE = 24;
  function vbProviderDate(raw){const value=String(raw||'').trim().replace(' ','T');return value ? Date.parse(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(value)?value:value+'Z')||null : null;}
  const VB_RANGES = { today: -1, '3d': 3, '7d': 7, '30d': 30, '6m': 182, '1y': 365, all: 0, custom: -2 };
  const VB_SEEN_KEY = 'deck_vb_seen_v1';
  const VB_PREFS_KEY = 'deck_vb_prefs_v1';
  const VB_SORTS = { date: 1, views: 1, duration: 1, random: 1, oldest: 1, shortest: 1, favorites: 1 };
  const VB_RES_SORTS = { relevance: 1, newest: 1, oldest: 1, views: 1, 'views-asc': 1, duration: 1, 'duration-asc': 1, favorites: 1 };
  const deckVB = {
    el: null, platform: '', channel: '', info: null, tab: 'videos', range: '30d', customFrom: '', customTo: '', sort: 'date',
    onlyNew: false, hideWatched: null, q: '', page: 0, items: [], cont: null, done: false,
    favOnly: false, durFilter: 'all', viewsMin: 0,
    loading: false, gen: 0, prevVisit: 0, err: '', seed: (Math.random() * 4294967296) >>> 0,
    selChans: null, newUploadUrls: null, searchType: 'all', searchGen: 0, searchState: null,
    searchPlatform: 'auto',
    searchSort: 'relevance', searchRange: 'all', searchDur: 'all', searchViews: 0,
    searchFav: false, searchUnwatched: false, searchFilter: '',
    quick: false, filtersOpen: false, channelsOpen: false
  };
  // Multi-select key for a channel pick.
  function vbSelKey(platform, channel) { return String(platform || '').toLowerCase() + ':' + String(channel || '').toLowerCase(); }
  const vodChannelRange = window.DeckRangeSelection.create();
  function vbSelList() { return Array.isArray(deckVB.selChans) ? deckVB.selChans : []; }
  // Keep a multi-channel selection inside the dropdown's platform scope.
  // Returns true when the selection changed (the aggregate feeds must rebuild).
  function vbScopeSelection() {
    const scope = vbPlatScope();
    const sel = vbSelList();
    if (!scope || !sel.length) return false;
    const kept = sel.filter(s => s.platform === scope);
    if (kept.length === sel.length) return false;
    deckVB.selChans = kept.length ? kept : null;
    if (!kept.length) { try { vodChannelRange.reset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:sel-scope', e); } }
    return true;
  }
  function vbSelHas(platform, channel) {
    const k = vbSelKey(platform, channel);
    return vbSelList().some(s => vbSelKey(s.platform, s.channel) === k);
  }
  // Toggle a channel chip: the grid below shows the merged videos of every
  // selected channel (the aggregate feeds, restricted to the selection).
  // Double-click still opens the single-channel view.
  function vbSelToggle(pick, event) {
    try {
      let sel = vbSelList().slice();
      const k = vbSelKey(pick.platform, pick.channel);
      const buttons = [...deckVB.el.querySelectorAll('.vb-pick[data-range-key]')].filter(window.DeckRangeSelection.visible), known = new Map(sel.map(s => [vbSelKey(s.platform, s.channel), s]));
      const next = vodChannelRange.apply(buttons.map(b => b.dataset.rangeKey), new Set(known.keys()), k, !known.has(k), !!event?.shiftKey).selected;
      sel = [...next].map(key => known.get(key) || buttons.find(b => b.dataset.rangeKey === key)?._rangePick).filter(Boolean);
      deckVB.selChans = sel.length ? sel : null;
      if (deckVB.platform !== 'all') {
        deckVB.platform = 'all'; deckVB.channel = 'favorites'; deckVB.info = null; deckVB.tab = vbPlatScope() || 'all';
      }
      vbSavePrefs();
      vbPicks();
      vbReload();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:48', e); }
  }
  try {
    const vp = JSON.parse(localStorage.getItem(VB_PREFS_KEY) || '{}') || {};
    if (VB_RANGES.hasOwnProperty(vp.range)) deckVB.range = vp.range;
    if (typeof vp.customFrom === 'string') deckVB.customFrom = vp.customFrom;
    if (typeof vp.customTo === 'string') deckVB.customTo = vp.customTo;
    if (VB_SORTS[vp.sort]) deckVB.sort = vp.sort;
    if (VB_RES_SORTS[vp.searchSort]) deckVB.searchSort = vp.searchSort;
    if (['all', 'today', '7d', '30d', '1y'].includes(vp.searchRange)) deckVB.searchRange = vp.searchRange;
    if (['all', 'short', 'medium', 'long'].includes(vp.searchDur)) deckVB.searchDur = vp.searchDur;
    if (isFinite(+vp.searchViews) && +vp.searchViews >= 0) deckVB.searchViews = +vp.searchViews;
    if (typeof vp.searchFav === 'boolean') deckVB.searchFav = vp.searchFav;
    if (typeof vp.searchUnwatched === 'boolean') deckVB.searchUnwatched = vp.searchUnwatched;
    if (typeof vp.favOnly === 'boolean') deckVB.favOnly = vp.favOnly;
    if (typeof vp.onlyNew === 'boolean') deckVB.onlyNew = vp.onlyNew;
    if (typeof vp.hideWatched === 'boolean') deckVB.hideWatched = vp.hideWatched;
    if (typeof vp.quick === 'boolean') deckVB.quick = vp.quick;
    if (typeof vp.filtersOpen === 'boolean') deckVB.filtersOpen = vp.filtersOpen;
    if (typeof vp.channelsOpen === 'boolean') deckVB.channelsOpen = vp.channelsOpen;
    if (Array.isArray(vp.selChans)) {
      const cleanSel = vp.selChans
        .filter(s => s && /^(youtube|twitch|kick)$/.test(String(s.platform || '')) && typeof s.channel === 'string' && s.channel.trim() && s.channel.length < 160)
        .slice(0, 60)
        .map(s => ({ platform: s.platform, channel: s.channel, name: typeof s.name === 'string' ? s.name.slice(0, 120) : s.channel }));
      if (cleanSel.length) deckVB.selChans = cleanSel;
    }
    if (['all', 'short', 'medium', 'long'].includes(vp.durFilter)) deckVB.durFilter = vp.durFilter;
    if (isFinite(+vp.viewsMin) && +vp.viewsMin >= 0) deckVB.viewsMin = +vp.viewsMin;
    // Remembered section (platform/channel/tab): validated below on open.
    if (typeof vp.platform === 'string' && /^(all|youtube|twitch|kick)$/.test(vp.platform)) deckVB.platform = vp.platform;
    if (typeof vp.channel === 'string' && vp.channel.length < 160) deckVB.channel = vp.channel;
    if (typeof vp.tab === 'string' && vp.tab.length < 24) deckVB.tab = vp.tab;
    if (['all', 'videos', 'channels'].includes(vp.searchType)) deckVB.searchType = vp.searchType;
    if (/^(auto|youtube|twitch|kick)$/.test(vp.searchPlatform)) deckVB.searchPlatform = vp.searchPlatform;
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:61', e); }
  function vbSavePrefs() { try { localStorage.setItem(VB_PREFS_KEY, JSON.stringify({ range: deckVB.range, sort: deckVB.sort, customFrom: deckVB.customFrom, customTo: deckVB.customTo, platform: deckVB.platform, channel: deckVB.channel, tab: deckVB.tab, searchType: deckVB.searchType, searchPlatform: deckVB.searchPlatform, favOnly: deckVB.favOnly, onlyNew: deckVB.onlyNew, hideWatched: deckVB.hideWatched, quick: deckVB.quick, filtersOpen: deckVB.filtersOpen, channelsOpen: deckVB.channelsOpen, selChans: deckVB.selChans, durFilter: deckVB.durFilter, viewsMin: deckVB.viewsMin, searchSort: deckVB.searchSort, searchRange: deckVB.searchRange, searchDur: deckVB.searchDur, searchViews: deckVB.searchViews, searchFav: deckVB.searchFav, searchUnwatched: deckVB.searchUnwatched })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:62', e); } }
  // Random order: a stable rank per video for the current seed, so pages
  // don't reshuffle while more videos load; Random picks a new seed.
  function vbRank(url) {
    let h = (deckVB.seed ^ 0x9e3779b9) >>> 0;
    const str = String(url || '');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13;
    return h >>> 0;
  }
  function vbShuffle() {
    // The toolbar Random button randomizes whatever the filters currently
    // show: the videos already loaded, new order, first page. Re-clicking
    // reshuffles. It must not pull the channel's whole archive: random order
    // stays usable on huge channels, and more pages load only when paged to.
    deckVB.seed = (Math.random() * 4294967296) >>> 0;
    deckVB.sort = 'random';
    deckVB.page = 0;
    try { vbSavePrefs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:78', e); }
    vbRender();
    try { vbGridScrollTop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:82', e); }
    try {
      const n = vbVisible().length;
      errorLine.textContent = 'Random order: ' + n + (deckVB.done ? '' : '+') + ' video' + (n === 1 ? '' : 's') + ' shuffled.';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:86', e); }
  }
  function vbSeen() { try { return JSON.parse(localStorage.getItem(VB_SEEN_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function vbKey() { return deckVB.platform + ':' + String(deckVB.channel).toLowerCase(); }
  let vbScrollRaf = 0;
  function vbGridScrollTop(){
    if(vbScrollRaf)cancelAnimationFrame(vbScrollRaf);
    vbScrollRaf=requestAnimationFrame(()=>{
      vbScrollRaf=0;
      const grid=deckVB.el?.querySelector('.vb-grid'),body=deckVB.el?.querySelector('.vb-content');
      if(body&&grid){
        if(body.scrollTop<=0)return;
        const delta=grid.getBoundingClientRect().top-body.getBoundingClientRect().top;
        if(delta<0)body.scrollTop+=delta;
      } else if(grid&&grid.scrollTop>0)grid.scrollTop=0;
    });
  }
  function vbMarkVisited() {
    try {
      if (!deckVB.platform || !deckVB.channel) return;
      const m = vbSeen(); m[vbKey()] = Date.now();
      const ks = Object.keys(m); if (ks.length > 300) ks.slice(0, ks.length - 300).forEach(k => delete m[k]);
      localStorage.setItem(VB_SEEN_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:86', e); }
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
      const f = (s) => { const d = new Date(s + 'T00:00:00'); return isFinite(d) ? deckDate(d) : ''; };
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
    // The favorite-upload notice has its own seen state. Keep this view tied
    // to the videos it counted, regardless of prior VOD-browser visits.
    if (deckVB.newUploadUrls) {
      if (!deckVB.newUploadUrls.has(v.url)) return false;
      const p = parseUrl(v.url);
      return !!(p && p.id && deckUploadWatchedPct(p.id) < UPLOADS_WATCHED_PCT);
    }
    if (!v.ts) return false;
    const floor = deckVB.prevVisit || (Date.now() - 7 * 86400000);
    if (v.ts <= floor) return false;
    try { const w = deckWatchInfo(v.url); if (w && (w.done || (w.dur && w.max / w.dur >= 0.05))) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:127', e); }
    return true;
  }
  function vbHideWatched() { return deckVB.hideWatched == null ? (typeof deckHideWatchedVod === 'function' ? deckHideWatchedVod() : deckHideWatched()) : deckVB.hideWatched; }

  // ——— data sources ———
  async function vbFetchMore() {
    const gen = deckVB.gen;
    const P = deckVB.platform, ch = deckVB.channel;
    let got = [];
    if (P === 'all') return vbAllFetchMore(gen);
    if (P === 'youtube') {
      const sortMap = { date: 'latest', views: deckVB.range === 'all' ? 'popular' : 'latest', duration: 'latest', oldest: 'latest', shortest: 'latest', favorites: 'latest', random: 'latest' };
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
          try { vbPicks(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:158', e); }
        }
      }
      if (r.missingTab) { deckVB.done = true; deckVB.err = deckVB.tab === 'streams' ? 'This channel has no past live streams.' : deckVB.tab === 'playlists' ? 'This channel has no public playlists.' : 'This channel has no Shorts.'; return; }
      got = r.items.map(v => Object.assign({}, v, { url: v.short ? 'https://www.youtube.com/shorts/' + v.id : v.url }));
      deckVB.cont = r.continuation || null;
      deckVB.done = !r.continuation;
    } else if (P === 'twitch') {
      if (!deckTwitchReads()) {
        const feed={c:{platform:'twitch',channel:ch,name:ch},kind:'tw',tab:'archive',cont:null};
        got=await vbAllFeedPage(feed);if(gen!==deckVB.gen)return;if(feed.err)throw Error(feed.err);
        deckVB.info={title:feed.c.name,id:ch,url:'https://www.twitch.tv/'+ch};deckVB.items=got;deckVB.done=true;deckVB.cont=null;return;
      }
      if (!deckVB.info) {
        const ur = await window.deck.fetchJson('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(ch.toLowerCase()));
        if(gen!==deckVB.gen)return;
        if(!ur?.ok)throw new Error(ur?.error||'Twitch did not answer.');
        const u0 = ur && ur.data && ur.data.data && ur.data.data[0];
        if (!u0) throw new Error('Twitch channel not found.');
        deckVB.info = { title: u0.display_name, avatar: u0.profile_image_url, id: u0.id, url: 'https://www.twitch.tv/' + u0.login };
      }
      const type = { archive: 'archive', highlight: 'highlight', upload: 'upload' }[deckVB.tab] || 'archive';
      const sort = deckVB.sort === 'views' && deckVB.range === 'all' ? 'views' : 'time';
      const vr = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?user_id=' + encodeURIComponent(deckVB.info.id) + '&type=' + type + '&sort=' + sort + '&first=100' + (deckVB.cont ? '&after=' + encodeURIComponent(deckVB.cont) : ''));
      if (gen !== deckVB.gen) return;
      const d = (vr && vr.data) || {};
      if(!vr?.ok||!Array.isArray(d.data))throw new Error(vr?.error||'Twitch did not answer.');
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
        title: v.session_title || v.title || 'Kick VOD', ts: vbProviderDate(v.start_time || v.created_at),
        dur: Math.round((v.duration || 0) / 1000), views: v.views != null ? v.views : (v.video && v.video.views),
        thumb: (v.thumbnail && (v.thumbnail.src || v.thumbnail.url)) || '', pastLive: true, exact: true
      }));
      deckVB.cont = null; deckVB.done = true;
    }
    const have = {};
    deckVB.items.forEach(v => { have[v.url] = true; });
    got.forEach(v => { if (!have[v.url]) { deckVB.items.push(v); have[v.url] = true; } });
    got.forEach(v => { try { deckVinfoSet(v.url, { title: v.title, pubMs: v.ts && v.exact ? v.ts : null, pubText: v.ago || null, durSec: v.dur || null, thumb: v.thumb, views: v.views, viewsAt: v.views != null ? Date.now() : null, channel: deckVB.info && deckVB.info.title, pastLive: v.pastLive ? 1 : null }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:201', e); } });
  }
  // Load until the current page is full, or the list is exhausted / older
  // than the time range. Latest-first lists stop at the range boundary.
  async function vbEnsure() {
    const gen = deckVB.gen;
    if (deckVB.fetchingGen === gen) return;
    deckVB.fetchingGen = gen;
    if (deckVB.retryAt > Date.now()) { deckVB.fetchingGen = null; return; }
    const start = vbRangeStart();
    // Newest-first lists stop at the range boundary. Random only needs the
    // loaded set: paging loads more as needed.
    const needAll = deckVB.sort !== 'date' && deckVB.sort !== 'random' && !(deckVB.sort === 'views' && deckVB.range === 'all' && deckVB.platform !== 'kick');
    let guard = 0;
    while (!deckVB.done && guard++ < 60) {
      const vis = vbVisible();
      const oldest = deckVB.items.length ? Math.min.apply(null, deckVB.items.map(v => v.ts || Date.now())) : Date.now();
      const pastRange = start && oldest < start && deckVB.platform !== 'all';
      if (pastRange) break;
      if (!needAll && vis.length >= (deckVB.page + 1) * VB_PAGE + 1) break;
      deckVB.loading = true; vbRender();
      try {
        if (await vbFetchMore() === 'wait') break;
        if (gen !== deckVB.gen) return;
        if(deckVB.err==='Could not load videos. Retrying…')deckVB.err='';
        deckVB.retries = 0; deckVB.retryAt = 0;
      } catch (e) {
        if (gen !== deckVB.gen) return;
        const message = String(e?.message || e);
        deckVB.errDetail = message;
        if (vbTransientErr(message) && (deckVB.retries || 0) < 4) {
          const delay = Math.min(30000, 2000 * 2 ** (deckVB.retries || 0));
          deckVB.retries = (deckVB.retries || 0) + 1; deckVB.retryAt = Date.now() + delay;
          deckVB.err = 'Could not load videos. Retrying…';
          clearTimeout(vbRetryTimer);
          vbRetryTimer = setTimeout(() => { if (gen === deckVB.gen && deckVB.el?.classList.contains('open')) { deckVB.retryAt = 0; vbEnsure(); } }, delay);
        } else { deckVB.err = 'Could not load videos. Try again.'; deckVB.done = true; }
        break;
      }
      if (gen !== deckVB.gen) return;
    }
    deckVB.loading = false;
    if (deckVB.fetchingGen === gen) deckVB.fetchingGen = null;
    vbRender();
  }
  let vbVisCache = null;
  let vbWatchVer = 0;
  window.addEventListener('deck-watch-changed', () => { vbWatchVer++; vbVisCache = null; });
  function vbVisible() {
    const items = deckVB.items || [];
    const hideW = vbHideWatched();
    const showShorts = deckShowShorts();
    const selList = vbSelList();
    const cacheKey = [
      deckVB.gen, items.length, items[0]?.url || '', items[items.length - 1]?.url || '',
      deckVB.range, deckVB.customFrom, deckVB.customTo, deckVB.sort, deckVB.q,
      deckVB.platform, deckVB.tab, deckVB.searchPlatform,
      deckVB.onlyNew ? 1 : 0, hideW ? 1 : 0, deckVB.favOnly ? 1 : 0,
      deckVB.durFilter, deckVB.viewsMin, showShorts ? 1 : 0,
      deckVB.prevVisit, vbWatchVer, selList.length, deckVB.seed || 0
    ].join('\0');
    if (vbVisCache && vbVisCache.key === cacheKey) return vbVisCache.list;
    const watchSnapshot = deckWatchSnapshot(true);
    const start = vbRangeStart();
    const end = vbRangeEnd();
    const q = deckVB.q.trim().toLowerCase();
    const platScope = deckVB.platform === 'all' ? vbPlatScope() : '';
    let favSet = null;
    const fav = (v) => { if (!favSet) favSet = vbFavChannelSet(); return vbVideoIsFav(v, favSet, true); };
    let list = items.filter(v => {
      if (v.kind !== 'youtube-playlist' && start && (!v.ts || v.ts < start)) return false;
      if (v.kind !== 'youtube-playlist' && end && (!v.ts || v.ts > end)) return false;
      if (!showShorts && deckIsShortItem(v)) return false;
      if (deckVB.platform === 'all' && deckVB.tab !== 'all' && v.plat !== deckVB.tab) return false;
      // The dropdown scopes the channel list; keep the aggregate video list
      // on the same platform even if the tab was restored out of step.
      if (platScope && v.plat !== platScope) return false;
      if (q && String(v.title + ' ' + (v.chName || '')).toLowerCase().indexOf(q) < 0) return false;
      if (hideW && deckIsWatched(v.url, watchSnapshot)) return false;
      if (deckVB.onlyNew && !vbIsNew(v)) return false;
      if (deckVB.favOnly && !fav(v)) return false;
      if (v.kind !== 'youtube-playlist' && !vbDurationMatch(v.dur, deckVB.durFilter)) return false;
      if (v.kind !== 'youtube-playlist' && !vbViewsMatch(v.views, deckVB.viewsMin)) return false;
      try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo({ url: v.url, title: v.title, channel: v.chName, channelId: v.chId })) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:236', e); }
      return true;
    });
    if (deckVB.sort === 'views') list = list.slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    else if (deckVB.sort === 'oldest') list = list.slice().sort((a, b) => (a.ts || Infinity) - (b.ts || Infinity));
    else if (deckVB.sort === 'shortest') list = list.slice().sort((a, b) => (a.dur || Infinity) - (b.dur || Infinity));
    else if (deckVB.sort === 'duration') list = list.slice().sort((a, b) => (b.dur || 0) - (a.dur || 0));
    else if (deckVB.sort === 'favorites') {
      if (!favSet) favSet = vbFavChannelSet();
      list = list.slice().sort((a, b) => (vbVideoIsFav(b, favSet, true) ? 1 : 0) - (vbVideoIsFav(a, favSet, true) ? 1 : 0) || ((b.ts || 0) - (a.ts || 0)));
    }
    else if (deckVB.sort === 'random') list = list.slice().sort((a, b) => vbRank(a.url) - vbRank(b.url));
    else list = list.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
    vbVisCache = { key: cacheKey, list };
    return list;
  }

  // Catch-up: the oldest video here with no finished watch record (unwatched
  // or half-watched). Undated items sort last so dated ones win.
  function vbCatchupPick(list) {
    const watchSnapshot = deckWatchSnapshot();
    const cands = (list || []).filter(v => {
      let w = null;
      try { w = deckWatchInfo(v.url, watchSnapshot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:252', e); }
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
  let vbFavChanCache = null;
  function vbFavChannels() {
    const fl = (favorites || []).length;
    const now = Date.now();
    if (vbFavChanCache && vbFavChanCache.len === fl && now - vbFavChanCache.at < 1500) return vbFavChanCache.list;
    const out = [], seen = {};
    let fetching = false;
    try { if (fl !== vbFavLen) { vbFavLen = fl; vbChanBackfillTries = 0; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:276', e); }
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
      try { p = parseUrl(f.url) || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:287', e); }
      const kind = p.kind || '';
      if (kind === 'twitch' || kind === 'kick' || kind === 'youtube-channel') {
        const c = vbFromUrl(f.url);
        if (!c || !/^(youtube|twitch|kick)$/.test(c.platform)) return;
        push(c.platform, c.channel, f.url, f.label);
        return;
      }
      if (kind === 'youtube' && p.id) {
        let cid = '', cname = '';
        try { const vi = deckVinfoGet(f.url); cid = vi.channelId || ''; cname = vi.channel || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:297', e); }
        if (!cid) {
          try { if (deckVinfoFetch(f.url)) fetching = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:299', e); }
          return;
        }
        push('youtube', cid, f.url, cname || f.label);
        return;
      }
      if (kind === 'twitch-vod' && p.video) {
        let ch = p.channel || null;
        try { ch = ch || deckVodChannel[p.video]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:307', e); }
        if (!ch) return;
        push('twitch', ch, f.url, f.label);
        return;
      }
      if (kind === 'kick-vod' && p.channel) { push('kick', p.channel, f.url, f.label); return; }
    });
    if (fetching) vbChannelsBackfill();
    // A–Z by channel name (no cap: every favorite channel is listed).
    out.sort((a, b) => String(a.name || a.channel || '').localeCompare(String(b.name || b.channel || ''), undefined, { sensitivity: 'base' }));
    vbFavChanCache = { len: fl, at: now, list: out };
    return out;
  }
  function vbAllChannels() { return vbFavChannels(); }
  // The platform dropdown scopes both the search and the channel list. It is
  // the single platform scope for the panel: '' means every platform.
  function vbPlatScope() {
    const p = String(deckVB.searchPlatform || 'auto');
    return /^(youtube|twitch|kick)$/.test(p) ? p : '';
  }
  function vbPlatName(p) {
    return ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick' })[p] || 'channel';
  }
  function vbAllInfo() {
    const scope = vbPlatScope();
    return { title: scope ? 'All ' + vbPlatName(scope) + ' channels' : 'All your channels', avatar: '', id: 'all' };
  }
  function vbScopedChannels() {
    const scope = vbPlatScope();
    const all = vbAllChannels();
    return scope ? all.filter(c => c.platform === scope) : all;
  }
  // Paint the dropdown from state (open, restore, tab click, channel open).
  function vbSyncPlatSelect() {
    const sel = deckVB.el && deckVB.el.querySelector('.vb-plat');
    if (!sel) return;
    const v = vbPlatScope() || 'auto';
    if (sel.value !== v) sel.value = v;
    sel.setAttribute('aria-label', 'Platform filter for searches and the channel list');
    sel.title = 'Platform filter for searches and the channel list';
  }
  // Favorite-channel membership for sorting/filtering videos. `chId` is the
  // YouTube channel id; Twitch/Kick use the channel name.
  function vbFavChannelSet() {
    const set = new Set();
    try {
      vbFavChannels().forEach(c => {
        set.add(vbSelKey(c.platform, c.channel));
        if (c.name && c.name !== c.channel) set.add(vbSelKey(c.platform, c.name));
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:favset', e); }
    return set;
  }
  function vbVideoIsFav(v, set, allowChannelView) {
    try {
      const s = set || vbFavChannelSet();
      const plat = String((v && v.plat) || '').toLowerCase();
      if (s.has(vbSelKey(plat, v.chId)) || s.has(vbSelKey(plat, v.chName))) return true;
      // A single-channel grid only contains that channel's videos; some feeds
      // do not repeat the channel id on every row.
      if (allowChannelView && deckVB.platform && deckVB.channel && deckVB.platform !== 'all' &&
        s.has(vbSelKey(deckVB.platform, deckVB.channel))) return true;
      return false;
    } catch (e) { return false; }
  }
  function vbVideoRangeStart(range) {
    try {
      if (range === 'today') { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
      const days = { '7d': 7, '30d': 30, '1y': 365 }[range];
      return days ? Date.now() - days * 86400000 : 0;
    } catch (e) { return 0; }
  }
  function vbDurationMatch(sec, filter) {
    if (filter === 'all') return true;
    if (sec == null || !isFinite(+sec) || +sec <= 0) return false;
    const s = +sec;
    if (filter === 'short') return s < 240;
    if (filter === 'medium') return s >= 240 && s <= 1200;
    if (filter === 'long') return s > 1200;
    return true;
  }
  function vbViewsMatch(views, min) {
    if (!(+min > 0)) return true;
    return views != null && isFinite(+views) && +views >= +min;
  }
  function vbChannelsBackfill() {
    if (vbChanBackfillT || vbChanBackfillTries >= 4) return;
    vbChanBackfillTries++;
    vbChanBackfillT = setTimeout(() => {
      vbChanBackfillT = null;
      try {
        if (!(deckVB.el && deckVB.el.classList.contains('open'))) return;
        const n = vbScopedChannels().length;
        vbPicks();
        if (deckVB.platform === 'all' && n !== vbChanBackfillN) {
          vbChanBackfillN = n;
          // Channels arrived after open: reload the aggregate without
          // dropping a remembered tab.
          if (deckVB.channel === 'favorites') { try { vbSavePrefs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:333', e); } vbReload(); }
          else vbOpenChannel('all', 'favorites');
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:336', e); }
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
    try { clearTimeout(vbRetryTimer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:371', e); }
    try {
      const pend = (deckVB.allFeeds || []).filter(fd => !fd.done && fd.retryAt && fd.retryAt > Date.now());
      if (!pend.length || deckVB.platform !== 'all' || !deckVB.el || !document.body.contains(deckVB.el)) return;
      // Work remains: re-open a stale done so the wake-up actually fetches.
      deckVB.done = false;
      const wait = Math.min.apply(null, pend.map(fd => fd.retryAt)) - Date.now();
      vbRetryTimer = setTimeout(() => {
        try {
          if (!deckVB.el?.classList.contains('open') || !document.body.contains(deckVB.el) || deckVB.platform !== 'all') return;
          vbEnsure();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:382', e); }
      }, Math.max(0, wait) + 1000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:384', e); }
  }
  async function vbAllFeedPage(fd) {
    const c = fd.c, tag = (v) => Object.assign(v, { plat: c.platform, chName: c.name, chId: c.channel });
    if (fd.kind === 'yt') {
      const r = await window.deck.ytChannelTab({ target: c.channel, tab: fd.tab, sort: 'latest', continuation: fd.cont || undefined });
      if (!r || !r.ok) { vbFeedFail(fd, (r && r.error) || 'YouTube did not answer'); return []; }
      if (r.missingTab) { fd.done = true; fd.missingTab = true; vbFeedOk(fd); return []; }
      fd.cont = r.continuation || null; fd.done = !r.continuation; vbFeedOk(fd);
      if (r.channel && r.channel.title) c.name = r.channel.title;
      return r.items.filter(v => !v.live && !v.upcoming).map(v => tag(Object.assign({}, v, { url: v.short ? 'https://www.youtube.com/shorts/' + v.id : v.url, pastLive: fd.tab === 'streams' || v.pastLive })));
    }
    if (fd.kind === 'tw') {
      const login = c.channel.toLowerCase();
      const map = (v) => tag({ id: v.id, url: 'https://www.twitch.tv/videos/' + v.id, title: v.title, ts: Date.parse(v.created_at || v.published_at || v.publishedAt) || null, dur: v.duration != null ? deckVodParseTwitchDur(v.duration) : (v.dur || 0), views: v.view_count != null ? v.view_count : (v.views != null ? v.views : null), thumb: String(v.thumbnail_url || v.thumb || '').replace('%{width}', '320').replace('%{height}', '180'), pastLive: true, exact: true });
      if (deckTwitchReads()) {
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
      title: v.session_title || v.title || 'Kick VOD', ts: vbProviderDate(v.start_time || v.created_at),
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
    let want = deckVB.allFeeds.filter(fd => {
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
    // Instant synchronous cache hydration: fresh feeds paint in one frame and
    // skip network; stale feeds paint immediately while revalidating live.
    if (typeof window.deckVbCacheHydrateAll === 'function') {
      const hy = window.deckVbCacheHydrateAll(want, !!deckVB._bypassCache);
      want = hy.remaining;
      if (hy.hydrated) {
        vbRefreshErr();
        vbRender();
      }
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
      const added=vbAllMerge(got.splice(0));
      if(added)vbRenderSoon();
      else if(deckVB.el?.classList.contains('open'))vbPickCounts();
    }
    deckVB._bypassCache = false;
    deckVB.done = deckVB.allFeeds.every(fd => fd.done || (start && fd.oldest < start && !fd.retryAt));
    vbRefreshErr();
    vbScheduleRetry();
  }
  function vbRefreshErr() {
    try {
      const errs = (deckVB.allFeeds || []).filter(fd => fd.err);
      const pendN = (deckVB.allFeeds || []).filter(fd => !fd.done && fd.retryAt && fd.retryAt > Date.now()).length;
      deckVB.allErr = errs.length ? errs.length + ' feed' + (errs.length === 1 ? '' : 's') + ' unavailable' + (pendN ? ' · retrying…' : ' · refresh to retry') : '';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:474', e); }
  }
  function vbAllMerge(list) {
    let added=0;
    const byUrl = new Map();
    for (let i = 0; i < deckVB.items.length; i++) byUrl.set(deckVB.items[i].url, deckVB.items[i]);
    list.forEach((v) => {
      const prev = byUrl.get(v.url);
      if (prev) {
        if (!v.cachedAt && prev.cachedAt) {
          Object.assign(prev, v);
          delete prev.cachedAt;
          added++;
        }
        return;
      }
      deckVB.items.push(v); byUrl.set(v.url, v); added++;
      try { deckVinfoSet(v.url, { title: v.title, pubMs: v.ts && v.exact ? v.ts : null, pubText: v.ago || null, durSec: v.dur || null, thumb: v.thumb, views: v.views, viewsAt: v.views != null ? Date.now() : null, channel: v.chName, pastLive: v.pastLive ? 1 : null }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:482', e); }
    });
    return added;
  }

  // ——— UI ———
  function vbTabs() {
    if (deckVB.platform === 'youtube') return [['videos', 'Uploads'], ['streams', 'Past lives'], ['playlists', 'Playlists']].concat(deckShowShorts() ? [['shorts', 'Shorts']] : []);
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
        '<button type="button" class="vb-refresh" title="Refresh videos now (bypass cache)" aria-label="Refresh videos now">' + deckIcon('refresh') + '</button>' +
        '<button type="button" class="vb-close" title="Close (Esc)">✕</button></div>' +
      '<div class="vb-row vb-search"><select class="vb-plat" aria-label="Platform filter for searches and the channel list" title="Platform filter for searches and the channel list"><option value="auto">All platforms</option><option value="kick">Kick</option><option value="twitch">Twitch</option><option value="youtube">YouTube</option></select>' +
        '<select class="vb-search-type" aria-label="Search for" title="What to search for"><option value="all">Videos &amp; channels</option><option value="videos">Videos</option><option value="channels">Channels</option></select>' +
        '<input type="text" class="vb-q" aria-label="Search videos or channels" placeholder="Search videos or channels, or paste a link…" spellcheck="false">' +
        '<button type="button" class="fx-modal-btn vb-go">' + deckIcon('search') + ' Search</button></div>' +
      '<div class="vb-content"><div class="vb-res-wrap" hidden><div class="vb-res-head"><span class="vb-res-count" role="status" aria-live="polite"></span><span class="vb-res-acts"><button type="button" class="vb-res-next" hidden>Load more videos</button><button type="button" class="vb-res-more" hidden></button><button type="button" class="vb-res-clear" title="Clear the search">Clear ✕</button></span></div>' +
        '<div class="vb-res-filters">' +
          '<label>Sort <select class="vb-res-sort" aria-label="Sort search results"><option value="relevance">Relevance</option><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="views">Most views</option><option value="views-asc">Fewest views</option><option value="duration">Longest first</option><option value="duration-asc">Shortest first</option><option value="favorites">Favorited channels first</option></select></label>' +
          '<label>Uploaded <select class="vb-res-range" aria-label="Filter search results by upload time"><option value="all">Any time</option><option value="today">Today</option><option value="7d">This week</option><option value="30d">This month</option><option value="1y">This year</option></select></label>' +
          '<label>Length <select class="vb-res-dur" aria-label="Filter search results by duration"><option value="all">Any length</option><option value="short">Under 4 min</option><option value="medium">4–20 min</option><option value="long">Over 20 min</option></select></label>' +
          '<label>Views <select class="vb-res-views" aria-label="Filter search results by views"><option value="0">Any views</option><option value="1000">1K+</option><option value="10000">10K+</option><option value="100000">100K+</option><option value="1000000">1M+</option></select></label>' +
          '<label class="vb-chk" title="Only videos from channels you follow"><input type="checkbox" class="vb-res-fav"> Favorites only</label>' +
          '<label class="vb-chk"><input type="checkbox" class="vb-res-unwatched"> Unwatched</label>' +
          '<input type="search" class="vb-res-filter" aria-label="Filter search results" placeholder="Filter results…" spellcheck="false">' +
          '<button type="button" class="vb-res-reset" title="Reset search sort and filters">Reset</button>' +
        '</div><div class="vb-results"></div></div>' +
      '<div class="vb-picks"></div>' +
      '<div class="vb-row vb-tabs"></div>' +
      '<div class="vb-row vb-filters">' +
        '<label>Range <select class="vb-range"><option value="today">Today</option><option value="3d">Last 3 days</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="6m">Last 6 months</option><option value="1y">Last year</option><option value="all">All time</option><option value="custom">Custom…</option></select></label>' +
        '<span class="vb-custom" hidden><input type="date" class="vb-from" title="From"><span>–</span><input type="date" class="vb-to" title="To"></span>' +
        '<label>Sort <select class="vb-sort"><option value="date">Newest</option><option value="oldest">Oldest</option><option value="views">Most views</option><option value="shortest">Shortest</option><option value="duration">Longest</option><option value="favorites">Favorites first</option><option value="random">Random</option></select></label>' +
        '<label class="vb-chk"><input type="checkbox" class="vb-onlynew"> Only new</label>' +
        '<label class="vb-chk"><input type="checkbox" class="vb-hidew"> Hide watched</label>' +
        '<label class="vb-chk" title="Only videos from your favorite channels"><input type="checkbox" class="vb-favonly"> Favorites only</label>' +
        '<label>Length <select class="vb-len"><option value="all">Any length</option><option value="short">Under 4 min</option><option value="medium">4–20 min</option><option value="long">Over 20 min</option></select></label>' +
        '<label>Views <select class="vb-views-min"><option value="0">Any views</option><option value="1000">1K+</option><option value="10000">10K+</option><option value="100000">100K+</option><option value="1000000">1M+</option></select></label>' +
        '<input type="text" class="vb-filter" aria-label="Filter video titles" placeholder="Filter titles…" spellcheck="false">' +
        '<button type="button" class="fx-modal-btn vb-queuepage" title="Add every video on this page to the Media library">' + deckIcon('folder') + ' Add page to Library</button>' +
        '<button type="button" class="fx-modal-btn vb-catchup" title="Play the oldest video here you have not finished yet">' + deckIcon('play') + ' Catch up</button>' +
        '<button type="button" class="fx-modal-btn vb-shuffle" aria-label="Randomize the filtered results" title="Randomize the filtered results (random order across the videos that match the filters)">' + deckIcon('shuffle') + ' Random</button></div>' +
      '<div class="vb-status"></div><div class="vb-grid"></div></div><div class="vb-pager"></div>';
    document.body.appendChild(el);
    const $ = (s) => el.querySelector(s);
    const controls=document.createElement('div');controls.className='vb-browse-controls';
    $('.vb-tabs').before(controls);controls.append($('.vb-tabs'),$('.vb-filters'));
    $('.vb-refresh').addEventListener('click', () => {
      if (deckVB.live) deckVB.live.at = 0;
      vbReload({ force: true });
      try { vbFetchLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:refresh-live', e); }
    });
    $('.vb-close').addEventListener('click', vbClose);
    $('.vb-go').addEventListener('click', () => vbSearch($('.vb-q').value, $('.vb-plat').value));
    $('.vb-res-clear').addEventListener('click', () => { $('.vb-q').value = ''; vbSearch('', $('.vb-plat').value); try { $('.vb-q').focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:524', e); } });
    $('.vb-res-more').addEventListener('click', () => { const w = $('.vb-res-wrap'); w.classList.toggle('expanded'); vbResHead(); });
    $('.vb-res-next').addEventListener('click', vbSearchMore);
    $('.vb-search-type').value = deckVB.searchType;
    $('.vb-plat').value = vbPlatScope() || 'auto';
    $('.vb-search-type').addEventListener('change', () => {
      deckVB.searchType = $('.vb-search-type').value; vbSavePrefs();
      vbSearch($('.vb-q').value, $('.vb-plat').value);
    });
    // Search-result sort and filters. They are applied to the cards already
    // on screen, so changing one never re-runs the query or loses Load more.
    const resSync = () => {
      try {
        $('.vb-res-sort').value = VB_RES_SORTS[deckVB.searchSort] ? deckVB.searchSort : 'relevance';
        $('.vb-res-range').value = deckVB.searchRange;
        $('.vb-res-dur').value = deckVB.searchDur;
        $('.vb-res-views').value = String(deckVB.searchViews || 0);
        $('.vb-res-fav').checked = !!deckVB.searchFav;
        $('.vb-res-unwatched').checked = !!deckVB.searchUnwatched;
        $('.vb-res-filter').value = deckVB.searchFilter || '';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:res-sync', e); }
    };
    const resChanged = () => { try { vbSavePrefs(); vbResApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:res-changed', e); } };
    $('.vb-res-sort').addEventListener('change', (e) => { deckVB.searchSort = VB_RES_SORTS[e.target.value] ? e.target.value : 'relevance'; resChanged(); });
    $('.vb-res-range').addEventListener('change', (e) => { deckVB.searchRange = e.target.value; resChanged(); });
    $('.vb-res-dur').addEventListener('change', (e) => { deckVB.searchDur = e.target.value; resChanged(); });
    $('.vb-res-views').addEventListener('change', (e) => { deckVB.searchViews = Math.max(0, +e.target.value || 0); resChanged(); });
    $('.vb-res-fav').addEventListener('change', (e) => { deckVB.searchFav = !!e.target.checked; resChanged(); });
    $('.vb-res-unwatched').addEventListener('change', (e) => { deckVB.searchUnwatched = !!e.target.checked; resChanged(); });
    let resFt = 0;
    $('.vb-res-filter').addEventListener('input', (e) => {
      clearTimeout(resFt);
      resFt = setTimeout(() => { deckVB.searchFilter = e.target.value; vbResApply(); }, 180);
    });
    $('.vb-res-reset').addEventListener('click', () => {
      deckVB.searchSort = 'relevance'; deckVB.searchRange = 'all'; deckVB.searchDur = 'all';
      deckVB.searchViews = 0; deckVB.searchFav = false; deckVB.searchUnwatched = false; deckVB.searchFilter = '';
      resSync(); vbSavePrefs(); vbResApply();
    });
    resSync();
    $('.vb-q').addEventListener('input', () => {
      if (!$('.vb-q').value.trim()) { vbSearch('', $('.vb-plat').value); return; }
      if (deckVB.searchState && deckVB.searchState.loading) { vbSearchCancel(); if (!deckVB.searchState.videos.length && !deckVB.searchState.channels.length) vbResShow(false); }
    });
    // The platform dropdown is the panel's platform scope: it re-runs the
    // current search and filters the channel list, the aggregate video grid,
    // the live strip and the "from N channels" count.
    $('.vb-plat').addEventListener('change', () => {
      const value = $('.vb-plat').value;
      deckVB.searchPlatform = /^(youtube|twitch|kick)$/.test(value) ? value : 'auto';
      const q = $('.vb-q').value;
      if (String(q || '').trim()) vbSearch(q, value);
      if (deckVB.platform === 'all') {
        deckVB.tab = vbPlatScope() || 'all';
        deckVB.live = { key: '', items: [], at: 0 };
        try { vbLiveGen++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:plat-live', e); }
        deckVB.page = 0;
      }
      try { vbSavePrefs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:plat-prefs', e); }
      vbPicks();
      if (deckVB.platform === 'all') {
        // A multi-selection from another platform must not leak into the
        // scoped aggregate: filter it and rebuild the feeds when it changed.
        if (vbScopeSelection()) vbReload();
        else { vbRender(); vbEnsure(); }
        try { vbRenderLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:plat-live', e); }
        try { vbFetchLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:plat-live', e); }
      } else {
        vbRender();
      }
    });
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
    $('.vb-onlynew').addEventListener('change', (e) => { deckVB.onlyNew = e.target.checked; if (!deckVB.onlyNew) deckVB.newUploadUrls = null; vbSavePrefs(); reset(); });
    $('.vb-hidew').addEventListener('change', (e) => { deckVB.hideWatched = e.target.checked; vbSavePrefs(); reset(); });
    $('.vb-favonly').addEventListener('change', (e) => { deckVB.favOnly = !!e.target.checked; vbSavePrefs(); reset(); });
    $('.vb-len').addEventListener('change', (e) => { deckVB.durFilter = e.target.value; vbSavePrefs(); reset(); });
    $('.vb-views-min').addEventListener('change', (e) => { deckVB.viewsMin = Math.max(0, +e.target.value || 0); vbSavePrefs(); reset(); });
    let ft = 0;
    $('.vb-filter').addEventListener('input', (e) => { clearTimeout(ft); ft = setTimeout(() => { deckVB.q = e.target.value; reset(); }, 200); });
    $('.vb-queuepage').addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      const entries = () => vbDisplayedVideos().map(v => ({ url: v.url, label: v.title }));
      if (typeof deckAddManyMenuOpen === 'function') deckAddManyMenuOpen(btn, entries, { emptyText: 'No videos on this page.' });
      else { const res = entries().map(v => deckQueueAddItem(v.url, v.label)); deckQueueReport(res, ''); }
    });
    $('.vb-catchup').addEventListener('click', () => {
      try {
        const vis = vbVisible();
        if (!vis.length) { errorLine.textContent = 'Nothing here to catch up on yet.'; return; }
        const pick = vbCatchupPick(vis);
        if (!pick) { errorLine.textContent = 'Everything here is watched ✓.'; return; }
        input.value = pick.url;
        loadUrl(pick.url, activeSlot);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:589', e); }
    });
    // Right-click menu on the filter bar: quick toggles, mark-watched,
    // mark-visited and reset. Text fields keep their native menu.
    $('.vb-filters').addEventListener('contextmenu', (e) => {
      try {
        if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        try { if (typeof deckCtxClose === 'function') deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:598', err); }
        const m = document.createElement('div');
        m.className = 'deck-ctx-menu';
        const head = document.createElement('div');
        head.className = 'ctx-head';
        head.innerHTML = '<span>Filters</span>';
        m.appendChild(head);
        const item = (icon, label, fn, pressed) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctx-item';
          try { b.innerHTML = (typeof deckIcon === 'function' ? deckIcon(icon) : '') + '<span></span>'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:609', err); }
          b.querySelector('span').textContent = (pressed ? '✓ ' : '') + label;
          if (pressed != null) b.setAttribute('aria-pressed', String(!!pressed));
          b.addEventListener('click', (ev) => { ev.stopPropagation(); try { if (typeof deckCtxClose === 'function') deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:612', err); } try { fn(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:612', err); } });
          m.appendChild(b);
          return b;
        };
        const sep = () => { const d = document.createElement('div'); d.className = 'ctx-sep'; m.appendChild(d); };
        const clickCtl = (sel) => { try { const c = deckVB.el.querySelector(sel); if (c) c.click(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:617', err); } };
        item('eye', 'Only new videos', () => clickCtl('.vb-onlynew'), !!deckVB.onlyNew);
        item('eye', 'Hide watched videos', () => clickCtl('.vb-hidew'), !!vbHideWatched());
        item('star', 'Favorites only', () => clickCtl('.vb-favonly'), !!deckVB.favOnly);
        sep();
        item('eye', 'Mark this page as watched', () => {
          const page = vbDisplayedVideos();
          if (!page.length) { errorLine.textContent = 'Nothing on this page to mark.'; return; }
          page.forEach(v => { try { if (typeof deckWatchMarkDone === 'function') deckWatchMarkDone(v.url, v.title); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:624', err); } });
          try { vbRender(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:625', err); }
          errorLine.textContent = 'Marked ' + page.length + ' video' + (page.length === 1 ? '' : 's') + ' as watched ✓.';
        });
        item('history', 'Mark visited (clear NEW badges)', () => {
          try { vbMarkVisited(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:629', err); }
          deckVB.prevVisit = Date.now();
          deckVB.newUploadUrls = null;
          try { vbRender(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:632', err); }
          errorLine.textContent = 'Marked visited — NEW badges cleared here.';
        });
        sep();
        item('refresh', 'Reset all filters', () => {
          const unifiedReset = deckVB.el && deckVB.el.querySelector('.vb-unified-reset');
          if (unifiedReset) {
            unifiedReset.click();
            errorLine.textContent = 'Filters reset.';
            return;
          }
          deckVB.range = 'all'; deckVB.customFrom = ''; deckVB.customTo = '';
          deckVB.sort = 'date'; deckVB.q = ''; deckVB.onlyNew = false;
          deckVB.favOnly = false; deckVB.durFilter = 'all'; deckVB.viewsMin = 0;
          deckVB.newUploadUrls = null;
          deckVB.hideWatched = false; deckVB.page = 0;
          try { vbSavePrefs(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:641', err); }
          try {
            const el = deckVB.el;
            el.querySelector('.vb-range').value = 'all';
            el.querySelector('.vb-sort').value = 'date';
            el.querySelector('.vb-filter').value = '';
            el.querySelector('.vb-onlynew').checked = false;
            el.querySelector('.vb-hidew').checked = false;
            el.querySelector('.vb-favonly').checked = false;
            el.querySelector('.vb-len').value = 'all';
            el.querySelector('.vb-views-min').value = '0';
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:649', err); }
          vbReload();
          errorLine.textContent = 'Filters reset.';
        });
        document.body.appendChild(m);
        const r = m.getBoundingClientRect();
        m.style.left = Math.max(8, Math.min(e.clientX, window.innerWidth - r.width - 8)) + 'px';
        m.style.top = Math.max(8, Math.min(e.clientY, window.innerHeight - r.height - 8)) + 'px';
        try { deckCtxEl = m; } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:657', err); }
        m._openedAt = performance.now();
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:659', err); }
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
        try { el.classList.remove('vb-tear'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:672', err); }
        try { h.title = ''; } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:673', err); }
        if (!drop || !tear) { tear = false; return; }
        tear = false;
        try {
          if (!DECK25_SECONDARY && typeof deckOpenPanel === 'function') {
            deckOpenPanel('vod', { platform: deckVB.platform || undefined, channel: deckVB.channel || undefined });
            vbClose();
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:681', err); }
      };
      window.DeckDragControls.bind(h, { start: e => {
        if (e.target.closest('button,input,select,a')) return false;
        on = true; tear = false; sx = e.clientX; sy = e.clientY;
        const r = el.getBoundingClientRect(); ox = r.left; oy = r.top;
      }, move: (_context,e) => {
        if (!on) return;
        el.style.left = Math.max(0, Math.min(window.innerWidth - 120, ox + e.clientX - sx)) + 'px';
        el.style.top = Math.max(0, Math.min(window.innerHeight - 60, oy + e.clientY - sy)) + 'px';
        el.style.right = 'auto';
        tear = outside(e.clientX, e.clientY);
        try { h.title = tear ? 'Release to pop out into its own window' : ''; } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:690', err); }
        try { el.classList.toggle('vb-tear', tear); } catch (err) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:691', err); }
      }, end: (_context,e,reason) => endDrag(reason === 'up') });
    })();
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const fld = e.target && e.target.closest ? e.target.closest('input, select') : null;
      if (fld) {
        if (fld.tagName === 'INPUT' && fld.value) {
          fld.value = '';
          fld.dispatchEvent(new Event('input', { bubbles: true }));
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        fld.blur();
        e.preventDefault();
        e.stopPropagation();
        vbClose();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      vbClose();
    });
    deckVB.el = el;
    // Keep the pressed card in place until its click has run. Background
    // feed/metadata refreshes must not replace the button under the pointer.
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && e.target.closest('.vb-card, .vb-live-card')) deckVB.pressId = e.pointerId;
    }, true);
    const release = (e) => {
      if (deckVB.pressId == null || (e && e.pointerId != null && e.pointerId !== deckVB.pressId)) return;
      clearTimeout(deckVB.releaseTimer);
      deckVB.releaseTimer = setTimeout(() => {
        deckVB.pressId = null;
        if (deckVB.renderPending) { deckVB.renderPending = false; vbRender(); vbRenderLive(); }
      }, 0);
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', () => release());
    // Hover-play: muted in-thumb previews for every video/livestream card.
    try {
      if (typeof deckHoverWire === 'function') deckHoverWire(el.querySelector('.vb-grid'), {
        cardSel: '.vb-card', imgSel: '.vb-thumb img',
        urlOf: (card) => { try { return card.dataset.tipUrl || null; } catch (e) { return null; } },
        itemOf: (card) => { try { const u = card.dataset.tipUrl; return (deckVB.items || []).find(v => v.url === u) || null; } catch (e) { return null; } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:724', e); }
    return el;
  }
  function vbClose() {
    clearTimeout(vbRetryTimer);
    vbSearchCancel();
    vbMarkVisited();
    try { deckHoverStopIn(deckVB.el); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:730', e); }
    document.dispatchEvent(new Event('deck-hide-tooltip'));
    clearTimeout(deckVB.releaseTimer);
    deckVB.pressId = null;
    deckVB.renderPending = false;
    if (deckVB.el) {
      deckVB.el.classList.remove('open');
      // Retain the fetched list and page, but release hidden thumbnails and
      // card listeners. Opening the browser renders them again from the list.
      deckVB.el.querySelectorAll('.vb-grid, .vb-live, .vb-pager').forEach(box => {box.replaceChildren();box._vbRenderKey=null;box._vbKey=null;});
    }
  }
  let vbPickCountsSig = '';
  function vbPickCounts(list=vbVisible()) {
    if(!deckVB.el)return;
    const feedsAll = deckVB.allFeeds || [];
    let doneFeeds = 0;
    for (let i = 0; i < feedsAll.length; i++) if (feedsAll[i].done && !feedsAll[i].err) doneFeeds++;
    const sig = deckVB.platform + '|' + deckVB.channel + '|' + list.length + '|' + (deckVB.done ? 1 : 0) + '|' + feedsAll.length + '|' + doneFeeds + '|' + (vbVisCache ? vbVisCache.key : '');
    if (vbPickCountsSig === sig && deckVB.el._vbPickCountsList === list) return;
    vbPickCountsSig = sig;
    deckVB.el._vbPickCountsList = list;
    const counts=new Map();
    list.forEach(v=>{const key=vbSelKey(v.plat||deckVB.platform,v.chId||deckVB.channel);counts.set(key,(counts.get(key)||0)+1);});
    const feedsByKey = new Map();
    for (let i = 0; i < feedsAll.length; i++) {
      const fd = feedsAll[i];
      const k = vbSelKey(fd.c.platform, fd.c.channel);
      let arr = feedsByKey.get(k);
      if (!arr) { arr = []; feedsByKey.set(k, arr); }
      arr.push(fd);
    }
    deckVB.el.querySelectorAll('[data-channel-count]').forEach(el=>{
      const key=el.dataset.channelCount,feeds=feedsByKey.get(key)||[];
      const single=deckVB.platform!=='all'&&vbSelKey(deckVB.platform,deckVB.channel)===key;
      const known=counts.has(key)||feeds.length||single;
      const complete=single?deckVB.done:feeds.length&&feeds.every(fd=>fd.done&&!fd.err);
      const text=known?String(counts.get(key)||0)+(complete?'':'+'):'—';
      const title=known?(counts.get(key)||0)+' matching loaded videos'+(complete?'':' · more may still load'):'Videos for this channel have not been loaded with these filters';
      const count=known?String(counts.get(key)||0):'';
      if(el.textContent!==text)el.textContent=text;if(el.title!==title)el.title=title;if(el.dataset.videoCount!==count)el.dataset.videoCount=count;
    });
  }
  function vbPicks() {
    vbPickCountsSig = '';
    const box = deckVB.el.querySelector('.vb-picks');
    const picks = [];
    // The dropdown scopes the channel list in the all-channels aggregate. A
    // single-channel view keeps the full switcher: a persisted Kick scope must
    // not hide the YouTube channel being watched (or the way back to it).
    const scope = deckVB.platform === 'all' ? vbPlatScope() : '';
    const add = (platform, channel, label, from) => {
      if (scope && platform !== scope) return;
      const chKey = String(channel || '').trim().toLowerCase();
      if (!chKey) return;
      const normLbl = String(label || '').trim().toLowerCase().replace(/^@/, '');
      const existingIdx = picks.findIndex(p => {
        if (p.platform !== platform) return false;
        if (p.channel.toLowerCase() === chKey) return true;
        if (normLbl && String(p.label || '').trim().toLowerCase().replace(/^@/, '') === normLbl) return true;
        return false;
      });
      if (existingIdx >= 0) {
        // Prefer UC... channel ID over handle/legacy slug for YouTube duplicates,
        // and prefer explicit favorite entries over history entries.
        const prev = picks[existingIdx];
        const prevIsUc = platform === 'youtube' && /^UC[\w-]{20,}$/.test(prev.channel);
        const nextIsUc = platform === 'youtube' && /^UC[\w-]{20,}$/.test(String(channel));
        if ((nextIsUc && !prevIsUc) || (from === 'favorite' && prev.from !== 'favorite')) {
          picks[existingIdx] = { platform, channel: String(channel), label: label || prev.label, from };
        }
        return;
      }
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:758', e); }
    try { vbFavChannels().forEach(c => add(c.platform, c.channel, c.name, 'favorite')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:759', e); }
    try {
      const m = deckViewedChannels();
      Object.keys(m).map(k => m[k]).sort((a, b) => (b.secs || 0) - (a.secs || 0)).slice(0, 12)
        .forEach(e => add(e.platform, e.platform === 'youtube' ? e.id : e.id, e.name || e.id, 'you watch'));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:764', e); }
    const scoped = vbScopedChannels();
    const allScope = vbPlatScope();
    box.innerHTML = (picks.length || scoped.length) ? '<span class="vb-picks-label">Channels</span>' : '';
    if (scoped.length) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'vb-pick vb-pick-all' + (deckVB.platform === 'all' && !vbSelList().length ? ' on' : '');
      all.innerHTML = deckIcon('grid') + '<span>' + (allScope ? 'All ' + vbPlatName(allScope) + ' channels' : 'All channels') + '</span><em>' + scoped.length + '</em>';
      all.title = vbSelList().length ? 'Clear the channel selection' : (allScope ? 'Videos and VODs from every ' + vbPlatName(allScope) + ' channel you follow in one list' : 'Videos and VODs from all your favorite channels in one list');
      all.addEventListener('click', () => { deckVB.selChans = null; vodChannelRange.reset(); vbOpenChannel('all', 'favorites'); });
      box.appendChild(all);
    } else if (!picks.length) {
      const hint = document.createElement('span');
      hint.className = 'vb-picks-empty';
      hint.textContent = scope
        ? ('No ' + vbPlatName(scope) + ' channels here — follow one, or pick a popular channel below:')
        : 'No favorite channels yet — try a popular channel to browse its VODs:';
      box.appendChild(hint);
      if (typeof deckStarterStripEl === 'function') {
        box.appendChild(deckStarterStripEl('Popular channels:', (ch) => {
          vbOpenChannel(ch.platform, ch.channel);
        }));
      }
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
      const name=document.createElement('span');name.className='vb-pick-name';name.textContent=(selected ? '✓ ' : '') + p.label;b.append(name);
      const count=document.createElement('em');count.className='vb-channel-count';count.dataset.channelCount=vbSelKey(p.platform,p.channel);b.append(count);
      b.title = p.label + ' · ' + p.platform + ' · ' + p.from + ' — click to filter, double-click to open';
      b.setAttribute('aria-pressed', selected ? 'true' : 'false');
      b.dataset.rangeKey = vbSelKey(p.platform, p.channel); b._rangePick = { platform: p.platform, channel: String(p.channel), name: p.label || p.channel };
      // Right-click menu (and its favorite / follow / copy rows) resolves
      // through the channel URL. YouTube stays URL-less unless the value is
      // really a channel id or handle — a bare video id would build a bad link.
      const curl = vbChanUrl(p.platform, p.channel);
      if (curl) b.dataset.url = curl;
      b.addEventListener('click', e => vbSelToggle(p, e));
      b.addEventListener('dblclick', () => { deckVB.selChans = null; vbOpenChannel(p.platform, p.channel); });
      box.appendChild(b);
    });
    vbPickCounts();
  }
  // A channel pick → its canonical channel URL (or '' when the value is not
  // safely a channel: an unresolved YouTube video id must never become a link).
  function vbChanUrl(platform, channel) {
    try {
      const ch = String(channel || '');
      if (!ch) return '';
      if (platform === 'youtube' && !/^UC[\w-]{20,}$/.test(ch) && ch.charAt(0) !== '@') return '';
      if (typeof deckChannelUrl === 'function') {
        const u = deckChannelUrl({ platform, channel: ch });
        if (/^https?:\/\//.test(u || '')) return u;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:809', e); }
    return '';
  }
  // A URL → { platform, channel } for the browser (YouTube videos resolve to
  // their channel in main).
  function vbFromUrl(url) {
    let p = null;
    try { p = parseUrl(String(url || '').trim()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:816', e); }
    if (!p) return null;
    if (p.kind === 'twitch' || p.kind === 'twitch-vod' || p.kind === 'twitch-clip') {
      let ch = p.channel;
      try { if (!ch && p.video && deckVodChannel[p.video]) ch = deckVodChannel[p.video]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:820', e); }
      return ch ? { platform: 'twitch', channel: ch } : null;
    }
    if (p.kind === 'kick' || p.kind === 'kick-vod') return p.channel ? { platform: 'kick', channel: p.channel } : null;
    if (p.kind === 'youtube-channel') return { platform: 'youtube', channel: p.channelId || ('@' + (p.handle || p.legacy)) };
    if (p.kind === 'youtube' && p.id) {
      let cid = '';
      try { cid = deckVinfoGet(url).channelId || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:827', e); }
      return { platform: 'youtube', channel: cid || p.id };
    }
    return null;
  }
  // Search results sit in their own section: a count + Show all / Clear
  // header, then a grid of whole rows (three, or all when expanded), so
  // results never run into the channel chips below.
  function vbResHead(q) {
    const w = deckVB.el.querySelector('.vb-res-wrap');
    if (!w) return;
    const box = w.querySelector('.vb-results');
    const n = box.querySelectorAll('.vb-result').length;
    if (q != null) w.dataset.q = q;
    const videoNodes = [...box.querySelectorAll('.vb-video-result')];
    const channelNodes = [...box.querySelectorAll('.vb-channel-result')];
    const videos = videoNodes.length, channels = channelNodes.length;
    const shownVideos = videoNodes.filter(c => c.style.display !== 'none').length;
    const shownChannels = channelNodes.filter(c => c.style.display !== 'none').length;
    const counts = [];
    if (videos) counts.push((shownVideos === videos ? videos : shownVideos + ' of ' + videos) + ' video' + (videos === 1 ? '' : 's'));
    if (channels) counts.push((shownChannels === channels ? channels : shownChannels + ' of ' + channels) + ' channel' + (channels === 1 ? '' : 's'));
    w.querySelector('.vb-res-count').textContent = counts.length ? counts.join(' · ') + ' for “' + (w.dataset.q || '') + '”' : '';
    const more = w.querySelector('.vb-res-more');
    let cols = 1;
    try { cols = Math.max(1, getComputedStyle(box).gridTemplateColumns.split(' ').filter(Boolean).length); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:848', e); }
    const hidden = n > cols * 3;
    more.hidden = !hidden;
    more.textContent = w.classList.contains('expanded') ? 'Fewer' : 'Show all ' + n;
    const state = deckVB.searchState, next = w.querySelector('.vb-res-next');
    next.hidden = !state || !Object.keys(state.next).length;
    next.disabled = !!(state && state.loading);
    next.textContent = state && state.loading ? 'Loading…' : 'Load more videos';
  }
  function vbResShow(on) {
    const w = deckVB.el.querySelector('.vb-res-wrap');
    if (!w) return;
    w.hidden = !on;
    if (!on) w.classList.remove('expanded');
  }
  async function vbSearch(q, plat) {
    // A new explicit search starts at its results. Background feed and
    // metadata refreshes leave the content reader's position alone.
    const content=deckVB.el.querySelector('.vb-content');if(content)content.scrollTop=0;
    const gen = ++deckVB.searchGen;
    q = String(q || '').trim();
    plat = plat || 'auto';
    const box = deckVB.el.querySelector('.vb-results');
    try { deckHoverStopIn(box); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:868', e); }
    deckVB.searchState = null;
    if (!q) { box.innerHTML = ''; vbResShow(false); deckVB.el.querySelector('.vb-res-wrap').setAttribute('aria-busy', 'false'); return; }
    const direct = vbFromUrl(q);
    if (direct) { box.innerHTML = ''; vbResShow(false); deckVB.el.querySelector('.vb-res-wrap').setAttribute('aria-busy', 'false'); vbOpenChannel(direct.platform, direct.channel); return; }
    vbResShow(true);
    const wrap = deckVB.el.querySelector('.vb-res-wrap');
    wrap.classList.remove('expanded', 'vb-has-videos');
    const state = { q, platform: plat, kind: deckVB.searchType, videos: [], channels: [], next: {}, errors: [], loading: true };
    deckVB.searchState = state;
    wrap.setAttribute('aria-busy', 'true');
    box.innerHTML = '<div class="vb-hint">Searching…</div>';
    vbResHead(q);
    const results = await Promise.allSettled([
      state.kind === 'videos' ? Promise.resolve([]) : deckChannelSearchAll(q, plat),
      state.kind === 'channels' ? Promise.resolve({ items: [], next: {}, errors: [] }) : vbVideoSearch(q, plat)
    ]);
    if (gen !== deckVB.searchGen || deckVB.searchState !== state) return;
    if (results[0].status === 'fulfilled') state.channels = results[0].value;
    else state.errors.push('Channel search is unavailable. Try again.');
    if (results[1].status === 'fulfilled') {
      state.videos = results[1].value.items; state.next = results[1].value.next; state.errors.push(...results[1].value.errors);
    } else state.errors.push('Video search is unavailable. Try again.');
    state.loading = false;
    vbSearchRender(state);
  }
  function vbSearchCancel() {
    deckVB.searchGen++;
    if (deckVB.searchState) deckVB.searchState.loading = false;
    if (deckVB.el) {
      const wrap = deckVB.el.querySelector('.vb-res-wrap');
      wrap.setAttribute('aria-busy', 'false');
      if (wrap.querySelector('.vb-hint') && !wrap.querySelector('.vb-result')) vbResShow(false);
      vbResHead();
    }
  }
  async function vbSearchMore() {
    const state = deckVB.searchState, gen = deckVB.searchGen;
    if (!state || state.loading || !Object.keys(state.next).length) return;
    state.loading = true; deckVB.el.querySelector('.vb-res-wrap').setAttribute('aria-busy', 'true'); vbResHead();
    let result;
    try { result = await vbVideoSearch(state.q, state.platform, state.next); }
    catch (e) { result = { items: [], next: state.next, errors: ['Video search is unavailable. Try again.'] }; }
    if (gen !== deckVB.searchGen || deckVB.searchState !== state) return;
    const seen = new Set(state.videos.map(v => v.url));
    result.items.forEach(v => { if (!seen.has(v.url)) { seen.add(v.url); state.videos.push(v); } });
    state.next = result.next; state.errors = result.errors; state.loading = false;
    vbSearchRender(state, true);
  }
  function vbSearchRender(state, append) {
    const box = deckVB.el.querySelector('.vb-results'), wrap = deckVB.el.querySelector('.vb-res-wrap');
    wrap.setAttribute('aria-busy', 'false');
    wrap.classList.toggle('vb-has-videos', state.videos.length > 0);
    if (!append) box.replaceChildren();
    box.querySelectorAll('.vb-search-note, .vb-hint').forEach(el => el.remove());
    const heading = (name, cls) => { const el = document.createElement('div'); el.className = 'vb-search-heading ' + cls; el.textContent = name; box.appendChild(el); return el; };
    if (!append && state.videos.length && state.channels.length) heading('Videos', 'vb-search-video-heading');
    const present = new Set([...box.querySelectorAll('.vb-video-result')].map(c => c.dataset.tipUrl));
    const watchSnapshot = deckWatchSnapshot();
    const favSet = vbFavChannelSet();
    state.videos.forEach(v => {
      if (present.has(v.url)) return;
      try { deckVinfoSet(v.url, { title: v.title, thumb: v.thumb, durSec: v.dur, channel: v.chName, channelId: v.plat === 'youtube' ? v.chId : undefined, pubMs: v.ts || undefined, views: v.views == null ? undefined : v.views, viewsAt: Date.now() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:929', e); }
      const card = vbCard(v, watchSnapshot); card.classList.add('vb-result', 'vb-video-result'); card.draggable = true; card._vbVideo = v;
      card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-label', 'Play ' + v.title);
      try {
        const watched = (() => { try { const w = deckWatchInfo(v.url, watchSnapshot); return !!(w && w.done); } catch (e) { return false; } })();
        const fav = vbVideoIsFav(v, favSet);
        card.dataset.vbViews = v.views == null ? '' : String(v.views);
        card.dataset.vbTs = v.ts ? String(v.ts) : '';
        card.dataset.vbDur = v.dur == null ? '' : String(v.dur);
        card.dataset.vbFav = fav ? '1' : '0';
        card.dataset.vbWatched = watched ? '1' : '0';
        card.dataset.vbText = (String(v.title || '') + ' ' + String(v.chName || '')).toLowerCase();
        card.dataset.vbOrder = String(box.querySelectorAll('.vb-video-result').length);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:res-data', e); }
      card.addEventListener('keydown', e => { if (e.target !== card || !['Enter', ' '].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); card.click(); });
      box.insertBefore(card, box.querySelector('.vb-search-channel-heading'));
    });
    if (!append && state.channels.length && state.videos.length) heading('Channels', 'vb-search-channel-heading');
    if (!append) state.channels.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vb-result vb-channel-result'; b._vbChannel = c;
      if (c.url) b.dataset.url = c.url;   // right-click menu (favorite / follow / copy…)
      b.innerHTML = (c.thumb ? '<img alt="" loading="lazy" decoding="async">' : deckPlatSvg(c.platform)) + '<span class="vb-r-main"><b></b><em></em></span><span class="vb-r-plat plat-' + escHtml(c.platform) + '">' + deckPlatSvg(c.platform) + ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick' }[c.platform] || escHtml(c.platform)) + '</span>';
      if (c.thumb) b.querySelector('img').src = c.thumb;
      b.querySelector('b').textContent = c.label;
      b.querySelector('em').textContent = (c.live ? 'LIVE · ' : '') + (c.sub || '');
      b.dataset.vbFav = favSet.has(vbSelKey(c.platform, c.channel)) ? '1' : '0';
      b.dataset.vbText = (String(c.label || '') + ' ' + String(c.handle || '')).toLowerCase();
      b.addEventListener('click', () => { vbSearchCancel(); box.replaceChildren(); vbResShow(false); vbOpenChannel(c.platform, c.channel); });
      box.appendChild(b);
    });
    if (!state.videos.length && !state.channels.length && !state.errors.length) {
      const hint = document.createElement('div'); hint.className = 'vb-hint'; hint.textContent = state.kind === 'videos' ? 'No videos found.' : state.kind === 'channels' ? 'No channels found.' : 'No videos or channels found.'; box.appendChild(hint);
    }
    if (state.errors.length) { const note = document.createElement('div'); note.className = 'vb-search-note'; note.textContent = state.errors.join(' '); box.appendChild(note); }
    vbResHead(state.q);
    vbResApply();
  }
  // Search results: sort and filter the cards already on screen. Load more
  // keeps every card in the DOM, so a change never re-runs the query.
  function vbResApply() {
    const box = deckVB.el && deckVB.el.querySelector('.vb-results');
    if (!box) return;
    const cards = [...box.querySelectorAll('.vb-video-result')];
    const q = String(deckVB.searchFilter || '').trim().toLowerCase();
    const start = vbRangeStart(), end = vbRangeEnd();
    const minViews = Math.max(0, +deckVB.searchViews || 0);
    const durFilter = deckVB.searchDur || 'all';
    const currentWatch = deckWatchSnapshot(), currentFavs = vbFavChannelSet();
    cards.forEach(card => {
      if (card._vbVideo) {
        card.dataset.vbFav = vbVideoIsFav(card._vbVideo, currentFavs) ? '1' : '0';
        card.dataset.vbWatched = deckIsWatched(card._vbVideo.url, currentWatch) ? '1' : '0';
      }
      let ok = true;
      const ts = +card.dataset.vbTs || 0;
      const views = card.dataset.vbViews === '' ? null : +card.dataset.vbViews;
      const dur = card.dataset.vbDur === '' ? null : +card.dataset.vbDur;
      if (start && (!ts || ts < start)) ok = false;
      if (end && (!ts || ts > end)) ok = false;
      if (deckVB.searchFav && card.dataset.vbFav !== '1') ok = false;
      if (deckVB.searchUnwatched && card.dataset.vbWatched === '1') ok = false;
      if (deckVB.onlyNew && card._vbVideo && !vbIsNew(card._vbVideo)) ok = false;
      if (typeof VB3 !== 'undefined' && VB3.quick && (!(dur > 0 && dur < 1200) || card.dataset.vbWatched === '1')) ok = false;
      if (!vbDurationMatch(dur, durFilter)) ok = false;
      if (!vbViewsMatch(views, minViews)) ok = false;
      if (q && String(card.dataset.vbText || '').indexOf(q) < 0) ok = false;
      card.style.display = ok ? '' : 'none';
    });
    [...box.querySelectorAll('.vb-channel-result')].forEach(b => {
      if (b._vbChannel) b.dataset.vbFav = currentFavs.has(vbSelKey(b._vbChannel.platform, b._vbChannel.channel)) ? '1' : '0';
      let ok = true;
      if (q && String(b.dataset.vbText || '').indexOf(q) < 0) ok = false;
      if (deckVB.searchFav && b.dataset.vbFav !== '1') ok = false;
      b.style.display = ok ? '' : 'none';
    });
    const chHead = box.querySelector('.vb-search-channel-heading');
    if (chHead) chHead.style.display = [...box.querySelectorAll('.vb-channel-result')].some(b => b.style.display !== 'none') ? '' : 'none';
    const visible = cards.filter(c => c.style.display !== 'none');
    const num = (c, k) => { const x = c.dataset[k]; return x === '' || x == null ? null : +x; };
    const order = (a, b) => (+a.dataset.vbOrder || 0) - (+b.dataset.vbOrder || 0);
    const last = (a, b) => (a == null && b != null) ? 1 : (a != null && b == null) ? -1 : 0;
    const sort = deckVB.searchSort;
    let cmp = order;
    if (sort === 'newest') cmp = (a, b) => last(num(a, 'vbTs'), num(b, 'vbTs')) || ((num(b, 'vbTs') || 0) - (num(a, 'vbTs') || 0)) || order(a, b);
    else if (sort === 'oldest') cmp = (a, b) => last(num(a, 'vbTs'), num(b, 'vbTs')) || ((num(a, 'vbTs') || 0) - (num(b, 'vbTs') || 0)) || order(a, b);
    else if (sort === 'views') cmp = (a, b) => last(num(a, 'vbViews'), num(b, 'vbViews')) || ((num(b, 'vbViews') || 0) - (num(a, 'vbViews') || 0)) || order(a, b);
    else if (sort === 'views-asc') cmp = (a, b) => last(num(a, 'vbViews'), num(b, 'vbViews')) || ((num(a, 'vbViews') || 0) - (num(b, 'vbViews') || 0)) || order(a, b);
    else if (sort === 'duration') cmp = (a, b) => last(num(a, 'vbDur'), num(b, 'vbDur')) || ((num(b, 'vbDur') || 0) - (num(a, 'vbDur') || 0)) || order(a, b);
    else if (sort === 'duration-asc') cmp = (a, b) => last(num(a, 'vbDur'), num(b, 'vbDur')) || ((num(a, 'vbDur') || 0) - (num(b, 'vbDur') || 0)) || order(a, b);
    else if (sort === 'favorites') cmp = (a, b) => (Number(b.dataset.vbFav) - Number(a.dataset.vbFav)) || order(a, b);
    else if (sort === 'random') cmp = (a, b) => vbRank(a.dataset.tipUrl) - vbRank(b.dataset.tipUrl);
    const sorted = visible.slice().sort(cmp);
    const ordered = sorted.concat(cards.filter(c => c.style.display === 'none'));
    let anchor = box.querySelector('.vb-search-channel-heading');
    if (anchor && anchor.style.display === 'none') anchor = null;
    if (!anchor) anchor = box.querySelector('.vb-search-note, .vb-hint');
    const frag = document.createDocumentFragment();
    ordered.forEach(c => frag.appendChild(c));
    if (anchor) box.insertBefore(frag, anchor); else box.appendChild(frag);
    let empty = box.querySelector('.vb-res-empty');
    if (!visible.length && cards.length) {
      if (!empty) { empty = document.createElement('div'); empty.className = 'vb-res-empty vb-search-note'; box.insertBefore(empty, anchor || null); }
      empty.textContent = 'No videos match these filters.';
    } else if (empty) empty.remove();
    vbResHead();
  }
  function vbReload(opts) {
    try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:955', e); }
    deckVB.gen++;
    deckVB._bypassCache = !!(opts && opts.force);
    deckVB._cacheFirstPageOnly = false;
    deckVB.retries = 0; deckVB.retryAt = 0; deckVB.errDetail = '';
    try { clearTimeout(vbRetryTimer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:957', e); }
    deckVB.items = []; deckVB.cont = null; deckVB.done = false; deckVB.err = ''; deckVB.page = 0;
    deckVB.allFeeds = null; deckVB.allErr = '';
    if (deckVB.platform === 'all') deckVB.info = vbAllInfo();
    vbRender();
    vbEnsure();
  }
  function vbOpenChannel(platform, channel, tab, filters) {
    try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:965', e); }
    vbMarkVisited();   // leaving the previous channel
    deckVB.platform = platform; deckVB.channel = String(channel); deckVB.info = null;
    if (platform !== 'all') deckVB.selChans = null;   // single-channel view: no multi-select filter
    deckVB.newUploadUrls = null;
    deckVB.tab = vbTabs()[0][0];
    try {
      if (platform === 'all') {
        // The dropdown is the aggregate's platform scope: an explicit
        // platform tab (e.g. the YouTube new-uploads shelf) becomes the
        // scope, otherwise the aggregate opens on the remembered scope.
        const tabScope = /^(youtube|twitch|kick)$/.test(String(tab || '')) ? String(tab) : '';
        if (tabScope) deckVB.searchPlatform = tabScope;
        deckVB.tab = tabScope || vbPlatScope() || 'all';
      } else if (tab && vbTabs().some(t => t[0] === tab)) deckVB.tab = tab;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:973', e); }
    vbSyncPlatSelect();
    deckVB.prevVisit = vbSeen()[vbKey()] || 0;
    if (filters && typeof filters === 'object') {
      if (Object.prototype.hasOwnProperty.call(VB_RANGES, filters.range)) deckVB.range = filters.range;
      if (VB_SORTS[filters.sort]) deckVB.sort = filters.sort;
      if (typeof filters.onlyNew === 'boolean') deckVB.onlyNew = filters.onlyNew;
      if (typeof filters.hideWatched === 'boolean') deckVB.hideWatched = filters.hideWatched;
      if (typeof filters.q === 'string') deckVB.q = filters.q;
      if (Array.isArray(filters.newUploads)) deckVB.newUploadUrls = new Set(filters.newUploads.filter(url => typeof url === 'string'));
      if (platform === 'all' && Array.isArray(filters.channels)) {
        deckVB.selChans = filters.channels.map(url => {
          const c = vbFromUrl(url);
          if (!c) return null;
          const fav = (favorites || []).find(f => f.url === url);
          return Object.assign({}, c, { url, name: (fav && fav.label) || c.channel });
        }).filter(Boolean);
      }
      deckVB.el.querySelector('.vb-filter').value = deckVB.q;
    }
    try { vbSavePrefs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:992', e); }
    vbPicks();
    vbReload();
  }
  // Preferred section on open: remembered platform/channel/tab when still
  // valid, else the all-channels aggregate (never the empty picker).
  function vbPreferredTarget() {
    try {
      const p = deckVB.platform, c = deckVB.channel;
      if (p && c && /^(all|youtube|twitch|kick)$/.test(p)) {
        return { platform: p, channel: c, tab: deckVB.tab };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1010', e); }
    return { platform: 'all', channel: 'favorites', tab: 'all' };
  }
  let vbRydBatch = [];
  let vbRydTimer = 0;
  function vbScheduleRyd(card, v) {
    if (typeof rydCard !== 'function') return;
    vbRydBatch.push([card, v]);
    if (vbRydTimer) return;
    vbRydTimer = setTimeout(() => {
      vbRydTimer = 0;
      const batch = vbRydBatch;
      vbRydBatch = [];
      for (let i = 0; i < batch.length; i++) {
        const [c, item] = batch[i];
        if (!c.isConnected || c._vbItem !== item) continue;
        try { rydCard(c, item.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1075', e); }
      }
    }, 32);
  }
  function vbCreateCardShell() {
    const card = document.createElement('div');
    card.className = 'vod-card vb-card';
    card.draggable = true;
    card.innerHTML =
      '<div class="vb-thumb">' +
        '<img loading="lazy" decoding="async" draggable="false" alt="">' +
        '<span class="vb-dur" hidden></span>' +
        '<span class="vb-new" hidden>NEW</span>' +
        '<span class="vb-wbar-slot"></span>' +
      '</div>' +
      '<div class="vod-meta">' +
        '<div class="vod-title"></div>' +
        '<div class="vb-ch" hidden><span class="vb-ch-ic"></span><span class="vb-ch-name"></span></div>' +
        '<div class="vod-sub"></div>' +
        '<span class="vb-wbadge-slot"></span>' +
      '</div>' +
      '<button type="button" class="vb-add" title="Add to Media library" aria-label="Add to Media library" data-no-action-icon="">＋</button>';
    const thumbEl = card.firstChild;
    const imgEl = thumbEl.children[0];
    const durEl = thumbEl.children[1];
    const newEl = thumbEl.children[2];
    const wbarSlot = thumbEl.children[3];
    const metaEl = card.children[1];
    const titleEl = metaEl.children[0];
    const chEl = metaEl.children[1];
    const chIcEl = chEl.children[0];
    const chNameEl = chEl.children[1];
    const subEl = metaEl.children[2];
    const wbadgeSlot = metaEl.children[3];
    const addBtn = card.children[2];
    card._vbRefs = { thumbEl, imgEl, durEl, newEl, wbarSlot, metaEl, titleEl, chEl, chIcEl, chNameEl, subEl, wbadgeSlot, addBtn };
    imgEl.onerror = async () => {
      const v = card._vbItem;
      if (!v) return;
      const parsed = parseUrl(v.url);
      if (parsed?.kind === 'twitch-vod') {
        const result = await window.deck.twitchPublic({ op: 'info', video: parsed.video }).catch(() => null);
        const replacement = window.DeckChannelArtwork.image(result?.info?.thumb);
        if (!card.isConnected || card._vbItem !== v) return;
        if (replacement && replacement !== v.thumb) {
          v.thumb = replacement;
          imgEl.src = replacement;
          deckVinfoSet(v.url, { thumb: replacement });
          return;
        }
      }
      imgEl.hidden = true;
    };
    chEl.addEventListener('click', (e) => {
      const v = card._vbItem;
      if (!v || !(v.chName && v.chId)) return;
      e.stopPropagation();
      if (v.searchResult) { vbSearchCancel(); deckVB.el.querySelector('.vb-results').replaceChildren(); vbResShow(false); }
      vbOpenChannel(v.plat, v.chId);
    });
    card.addEventListener('click', (e) => {
      if (e.target.closest('.vb-add')) return;
      const v = card._vbItem;
      if (!v) return;
      if (v.kind === 'youtube-playlist') { deckYouTubePlaylistOpen(v.url, v.title); return; }
      input.value = v.url;
      loadUrl(v.url, activeSlot);
    });
    addBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const v = card._vbItem;
      if (!v) return;
      if (v.kind === 'youtube-playlist') {
        if (typeof deckAddManyMenuOpen === 'function') {
          deckAddManyMenuOpen(addBtn, [], {
            libLabel: 'Add playlist to Media library',
            pqLabel: 'Add playlist to Media queue',
            libDoneLabel: 'Added playlist to Media library',
            pqDoneLabel: 'Added playlist to Media queue',
            onLibrary: () => deckYouTubePlaylistAction(v.url, 'queue', v.title),
            onQueue: () => deckYouTubePlaylistAction(v.url, 'playQueue', v.title)
          });
        } else deckYouTubePlaylistAction(v.url, 'queue', v.title);
      } else if (typeof deckAddMenuOpen === 'function') {
        deckAddMenuOpen(addBtn, v.url, v.title);
      }
    });
    return card;
  }
  function vbPatchCard(card, v, watchSnapshot, qSets) {
    v.thumb = window.DeckChannelArtwork.image(v.thumb);
    const isNew = !v.searchResult && vbIsNew(v);
    card._vbItem = v;
    const refs = card._vbRefs;
    card.classList.toggle('is-new', isNew);
    card.dataset.tipUrl = v.url;
    card.dataset.dragUrl = v.url;
    card.dataset.tipHint = 'Click to play in slot ' + (activeSlot + 1) + ' · ＋ or drag to queue · right-click for playlists';
    // Clear any stale RYD nodes from previous item on this pooled card
    if (card._vbRydBound) {
      card.querySelectorAll('.ryd-bar, .ryd-tag').forEach(n => n.remove());
      card._vbRydBound = false;
    }
    if (v.thumb) {
      refs.imgEl.hidden = false;
      if (refs.imgEl.getAttribute('src') !== v.thumb) refs.imgEl.src = v.thumb;
    } else {
      refs.imgEl.hidden = true;
      refs.imgEl.removeAttribute('src');
    }
    if (v.dur) {
      refs.durEl.hidden = false;
      const dTxt = fmtTime(v.dur);
      if (refs.durEl.textContent !== dTxt) refs.durEl.textContent = dTxt;
    } else {
      refs.durEl.hidden = true;
    }
    refs.newEl.hidden = !isNew;
    const wbar = deckWatchedBar(v.url, watchSnapshot) || '';
    if (refs.wbarSlot._vbH !== wbar) { refs.wbarSlot._vbH = wbar; refs.wbarSlot.innerHTML = wbar; }
    const wbadge = deckWatchedBadge(v.url, watchSnapshot) || '';
    if (refs.wbadgeSlot._vbH !== wbadge) { refs.wbadgeSlot._vbH = wbadge; refs.wbadgeSlot.innerHTML = wbadge; }
    const titleTxt = v.title || v.url;
    if (refs.titleEl.textContent !== titleTxt) refs.titleEl.textContent = titleTxt;
    if (v.kind === 'youtube-playlist') {
      const subTxt = (v.count ? v.count + ' · ' : '') + 'Playlist';
      refs.subEl._vbH = null;
      if (refs.subEl.textContent !== subTxt) refs.subEl.textContent = subTxt;
    } else {
      let bits = [];
      try { if (typeof deckMetaLine === 'function') bits = deckMetaLine({ dateMs: v.ts, dateText: v.ago, streamed: !!v.pastLive, durSec: v.dur ? null : undefined }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1028', e); }
      if (!bits.length) {
        if (v.ago) bits.push(v.ago);
        else if (v.ts) bits.push((v.pastLive ? 'Streamed ' : '') + deckDate(new Date(v.ts)));
      }
      const pastPrefix = (v.pastLive && (deckVB.platform === 'youtube' || v.plat === 'youtube')) ? '<span class="rel-tag tag-vod">PAST LIVE</span> ' : '';
      const subHtml = pastPrefix + deckViewsHtml(v.url, v.views) + bits.map(bit => '<span class="media-fact">' + escHtml(bit) + '</span>').join('');
      if (refs.subEl._vbH !== subHtml) { refs.subEl._vbH = subHtml; refs.subEl.innerHTML = subHtml; }
    }
    const chName = v.chName || (!v.searchResult && deckVB.info && deckVB.info.title) || '';
    const chPlat = v.plat || (deckVB.platform && deckVB.platform !== 'all' ? deckVB.platform : '');
    if (chName || chPlat) {
      refs.chEl.hidden = false;
      let avHtml = '';
      try { avHtml = (typeof deckAvatarTag === 'function') ? deckAvatarTag(v.url, 14) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1044', e); }
      let siteHtml = '';
      try { siteHtml = deckAvHasPlat(avHtml) ? '' : (typeof deckSiteIcon === 'function') ? deckSiteIcon(v.url, null, 'dk-plat') : ((typeof deckPlatSvg === 'function' && chPlat) ? deckPlatSvg(chPlat) : ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1046', e); }
      const icHtml = avHtml + siteHtml;
      if (refs.chIcEl._vbH !== icHtml) { refs.chIcEl._vbH = icHtml; refs.chIcEl.innerHTML = icHtml; }
      const nameTxt = chName || chPlat;
      if (refs.chNameEl.textContent !== nameTxt) refs.chNameEl.textContent = nameTxt;
      const canOpen = !!(v.chName && v.chId);
      refs.chEl.title = canOpen ? ('Open ' + chName + ' in the VOD browser') : (chName || chPlat || '');
      refs.chEl.style.cursor = canOpen ? '' : 'default';
      if (avHtml && avHtml.includes('deck-av-ph') && typeof deckAvatarResolve === 'function') {
        try {
          deckAvatarResolve(v.url).then((img) => {
            try {
              if (!img || !card.isConnected || card._vbItem !== v) return;
              const ph = refs.chIcEl.querySelector('.deck-av-ph');
              if (ph) ph.outerHTML = '<img class="deck-av" style="width:14px;height:14px" src="' + escHtml(img) + '" alt="" loading="lazy">';
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1064', e); }
          }).catch(() => {});
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1066', e); }
      }
    } else {
      refs.chEl.hidden = true;
    }
    if (v.kind === 'youtube-playlist') {
      refs.addBtn.removeAttribute('data-q-btn');
      refs.addBtn.title = 'Add playlist to Media library or Media queue';
      refs.addBtn.setAttribute('aria-label', refs.addBtn.title);
      refs.addBtn.classList.remove('in-q');
      refs.addBtn.textContent = '＋';
    } else {
      refs.addBtn.title = 'Add to Media library';
      refs.addBtn.setAttribute('aria-label', 'Add to Media library');
      refs.addBtn.setAttribute('data-q-btn', v.url);
      try { if (typeof deckQueueBtnPaint === 'function') deckQueueBtnPaint(refs.addBtn, qSets); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:qbp', e); }
    }
    card._vbRydBound = true;
    vbScheduleRyd(card, v);
    return card;
  }
  function vbCard(v, watchSnapshot, qSets) {
    return vbPatchCard(vbCreateCardShell(), v, watchSnapshot, qSets);
  }
  let vbPaintTimer=0;
  function vbRenderSoon(){
    if(vbPaintTimer||!deckVB.el?.classList.contains('open'))return;
    const sinceScroll = typeof window.__deckLastScrollAt === 'number' ? (Date.now() - window.__deckLastScrollAt) : 9999;
    const delay = sinceScroll < 350 ? Math.max(220, 380 - sinceScroll) : 220;
    vbPaintTimer=setTimeout(()=>{
      vbPaintTimer=0;
      const s2 = typeof window.__deckLastScrollAt === 'number' ? (Date.now() - window.__deckLastScrollAt) : 9999;
      if (s2 < 300 && deckVB.el?.querySelector('.vb-grid')?.childElementCount) { vbRenderSoon(); return; }
      vbRender();
    }, delay);
  }
  function vbRender() {
    clearTimeout(vbPaintTimer);vbPaintTimer=0;
    if (deckVB.pressId != null) { deckVB.renderPending = true; return; }
    const el = deckVB.el;
    if (!el || !el.classList.contains('open')) return;
    const $ = (s) => el.querySelector(s);
    if (deckVB.platform === 'all') deckVB.info = vbAllInfo();
    const info = deckVB.info;
    const channelKey=JSON.stringify([deckVB.platform,vbPlatScope(),deckVB.channel,info?.title,info?.avatar]);
    if(el._vbChannelKey!==channelKey){el._vbChannelKey=channelKey;$('.vb-chan').innerHTML = deckVB.platform ? deckPlatSvg(vbPlatScope() || deckVB.platform) +
      (info && info.avatar ? '<img loading="lazy" class="vb-av" alt="" src="' + escHtml(info.avatar) + '">' : '') + '<span>' + escHtml((info && info.title) || deckVB.channel) + '</span>' : '';}
    const tabs = vbTabs();
    const tabKey=JSON.stringify([deckVB.platform,deckVB.tab,tabs]);
    if(el._vbTabKey!==tabKey){el._vbTabKey=tabKey;
    $('.vb-tabs').innerHTML = '';
    tabs.forEach(([k, label]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'vb-tab' + (deckVB.tab === k ? ' on' : ''); b.textContent = label;
      b.addEventListener('click', () => {
        if (deckVB.tab === k) return;
        try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1093', e); }
        deckVB.tab = k;
        // A platform tab is the same scope as the dropdown: keep both in
        // step so the channel list follows the tab and vice versa.
        if (deckVB.platform === 'all') {
          deckVB.searchPlatform = k === 'all' ? 'auto' : k;
          vbSyncPlatSelect();
          deckVB.live = { key: '', items: [], at: 0 };
          try { vbLiveGen++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:tab-live', e); }
        }
        try { vbSavePrefs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1095', e); }
        // The mixed list is already loaded: a platform tab only filters it.
        if (deckVB.platform === 'all') {
          deckVB.page = 0;
          vbPicks();
          if (vbScopeSelection()) { vbReload(); }
          else { vbRender(); vbEnsure(); }
          try { vbRenderLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:tab-live', e); }
          try { vbFetchLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:tab-live', e); }
        } else vbReload();
      });
      $('.vb-tabs').appendChild(b);
    });
    }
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
    $('.vb-onlynew').checked = deckVB.onlyNew;
    $('.vb-hidew').checked = vbHideWatched();
    $('.vb-favonly').checked = !!deckVB.favOnly;
    $('.vb-len').value = deckVB.durFilter;
    $('.vb-views-min').value = String(deckVB.viewsMin || 0);
    const grid = $('.vb-grid');
    const pager = $('.vb-pager');
    if (!deckVB.platform) {
      grid.replaceChildren();pager.replaceChildren();grid._vbRenderKey=null;
      $('.vb-status').textContent = 'Pick a channel above, or search for one.';
      return;
    }
    const vis = vbVisible();
    const scopedChans = vbScopedChannels();
    const scopeName = vbPlatName(vbPlatScope());
    vbPickCounts(vis);
    // Random lives in the toolbar next to Queue page / Catch up and works on
    // whatever the filters show; one result has nothing to shuffle.
    $('.vb-shuffle').hidden = vis.length < 2;
    const pages = Math.max(1, Math.ceil(vis.length / VB_PAGE));
    if (deckVB.page >= pages) deckVB.page = pages - 1;
    const newCount = vis.filter(vbIsNew).length;
    const rangeTxt = vbRangeText();
    const selN = vbSelList().length;
    const statusHTML = deckVB.err ? '<span class="vb-err">' + escHtml(deckVB.err) + '</span>' :
      escHtml(vis.length + (deckVB.done ? '' : '+') + (deckVB.tab === 'playlists' ? ' playlist' : ' video') + (vis.length === 1 ? '' : 's') + ' · ' + rangeTxt + (deckVB.sort === 'random' ? ' · random order' : '')) +
      (newCount ? ' · <b class="vb-newcount">' + newCount + ' new</b>' : '') + (deckVB.platform === 'all' ? ' · from ' + (selN ? selN + ' selected channel' + (selN === 1 ? '' : 's') : scopedChans.length + (vbPlatScope() ? ' ' + scopeName : '') + ' channel' + (scopedChans.length === 1 ? '' : 's')) + (deckVB.allErr ? ' · <span class="vb-err">' + escHtml(deckVB.allErr) + '</span>' : '') : '') + (deckVB.loading ? ' · loading…' : '');
    const status=$('.vb-status');if(status._vbHTML!==statusHTML){status._vbHTML=statusHTML;status.innerHTML=statusHTML;}
    if (deckVB.sort === 'random' && deckVB.loading && !deckVB.done && !vis.length) {
      grid._vbRenderKey=null;pager.replaceChildren();
      grid.innerHTML = '<p class="vb-hint vb-randload">' + deckIcon('shuffle') + ' Loading videos to shuffle…</p>';
      return;
    }
    const watchSnapshot = deckWatchSnapshot();
    const pageItems=vis.slice(deckVB.page*VB_PAGE,(deckVB.page+1)*VB_PAGE);
    // Feed batches often update counts without changing this visible page.
    // Keep mounted cards, hover ownership, image decodes and click targets.
    const gridKey = [
      deckVB.platform, deckVB.channel, info?.id || '', info?.title || '', deckVB.prevVisit,
      pageItems.map(v => v.url + '|' + (vbIsNew(v) ? 1 : 0) + '|' + (deckWatchInfo(v.url, watchSnapshot)?.done ? 1 : 0) + '|' + (v.title || '') + '|' + (v.views == null ? '' : v.views)).join('\n')
    ].join('\0');
    if(grid._vbRenderKey!==gridKey||!grid.hasChildNodes()){
      if (!pageItems.length) {
        grid.replaceChildren();
      } else {
        // Reuse mounted .vb-card DOM nodes in place so page flips create/destroy
        // 0 DOM elements and avoid full-grid style recalculations and MutationObserver storms.
        const reusable = [];
        for (let ch = grid.firstChild; ch; ) {
          const next = ch.nextSibling;
          if (ch.nodeType === 1 && ch._vbRefs) reusable.push(ch);
          else ch.remove();
          ch = next;
        }
        const qSets = typeof deckAddMenuSets === 'function' ? deckAddMenuSets() : null;
        const frag = pageItems.length > reusable.length ? document.createDocumentFragment() : null;
        for (let idx = 0; idx < pageItems.length; idx++) {
          if (idx < reusable.length) vbPatchCard(reusable[idx], pageItems[idx], watchSnapshot, qSets);
          else frag.appendChild(vbCard(pageItems[idx], watchSnapshot, qSets));
        }
        for (let idx = pageItems.length; idx < reusable.length; idx++) reusable[idx].remove();
        if (frag && frag.childNodes.length) grid.appendChild(frag);
      }
      grid._vbRenderKey=gridKey;
    }
    if (!vis.length && !deckVB.loading && !deckVB.err && deckVB.platform === 'all' && !scopedChans.length) {
      $('.vb-status').textContent = '';
      grid.innerHTML = '<p class="vb-hint">' + (vbPlatScope() ? 'No ' + scopeName + ' channels in your channel list — set the platform filter to All platforms, or follow one.' : 'You don\u2019t follow any channels yet — ★ a channel, or search / paste one above.') + '</p>';
      pager.replaceChildren();
      pager.hidden = true;
      pager._vbKey = '';
      return;
    }
    if (!vis.length && !deckVB.loading && !deckVB.err) grid.innerHTML = '<p class="vb-hint">Nothing in ' + rangeTxt + (deckVB.onlyNew ? ' that is new' : '') + (vbHideWatched() ? ' (watched videos hidden)' : '') + '.</p>';
    const pagerKey=JSON.stringify([deckVB.page,pages,deckVB.done,vis.length>VB_PAGE,vis.length===0]);
    if(pager._vbKey===pagerKey)return;pager._vbKey=pagerKey;
    if (vis.length > VB_PAGE || (!deckVB.done && vis.length > 0)) {
      pager.hidden = false;
      const last = deckVB.done ? pages - 1 : pages;
      const spec = [{ label: '‹ Prev', page: deckVB.page - 1, dis: deckVB.page === 0, on: false }];
      for (let k = 0; k <= last; k++) {
        if (last > 8 && k > 1 && k < last - 1 && Math.abs(k - deckVB.page) > 2) {
          if (spec[spec.length - 1].ellipsis !== true) spec.push({ ellipsis: true });
          continue;
        }
        spec.push({ label: String(k + 1) + (k === last && !deckVB.done ? '+' : ''), page: k, dis: false, on: k === deckVB.page });
      }
      spec.push({ label: 'Next ›', page: deckVB.page + 1, dis: deckVB.done && deckVB.page >= pages - 1, on: false });
      const canPatch = pager.children.length === spec.length && Array.from(pager.children).every((ch, i) => (spec[i].ellipsis ? ch.tagName === 'SPAN' : ch.tagName === 'BUTTON'));
      if (canPatch) {
        for (let i = 0; i < spec.length; i++) {
          const item = spec[i], ch = pager.children[i];
          if (item.ellipsis) continue;
          if (ch.textContent !== item.label) ch.textContent = item.label;
          ch.classList.toggle('on', item.on);
          ch.disabled = !!item.dis;
          ch._vbPage = item.page;
        }
      } else {
        const pFrag = document.createDocumentFragment();
        for (let i = 0; i < spec.length; i++) {
          const item = spec[i];
          if (item.ellipsis) { const s = document.createElement('span'); s.textContent = '…'; pFrag.appendChild(s); continue; }
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'vb-pg' + (item.on ? ' on' : '');
          b.textContent = item.label;
          b.disabled = !!item.dis;
          b._vbPage = item.page;
          b.addEventListener('click', () => { deckVB.page = b._vbPage; vbRender(); vbEnsure(); try { vbGridScrollTop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1140', e); } });
          pFrag.appendChild(b);
        }
        pager.replaceChildren(pFrag);
      }
    } else { pager.replaceChildren(); pager.hidden = true; }
  }
  async function deckVodBrowserOpenV3(opts) {
    try {
      vbBuild();
      try {
        const ae = document.activeElement;
        if (ae && ae !== document.body && !deckVB.el.contains(ae) && typeof ae.blur === 'function') ae.blur();
      } catch (_) {}
      deckVB.el.classList.add('open');
      deckVB.el.style.zIndex = '420';
      let ch = null;
      if (opts && opts.platform && opts.channel) ch = opts;
      else if (opts && opts.fromActiveSlot) { try { ch = vbFromUrl(slots[activeSlot] && slots[activeSlot].url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1157', e); } }
      if (!ch) { try { ch = vbPreferredTarget(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1158', e); } }
      // First open always loads (remembered section included) — later opens
      // only switch when the target actually changed.
      if (ch && (!deckVB._opened || opts && opts.filters || !(ch.platform === deckVB.platform && String(ch.channel).toLowerCase() === String(deckVB.channel).toLowerCase()) || ch.tab && ch.tab !== deckVB.tab)) {
        deckVB._opened = true;
        vbOpenChannel(ch.platform, ch.channel, ch.tab, opts && opts.filters);
      }
      else { vbSyncPlatSelect(); vbPicks(); vbRender(); if (!deckVB.platform) setTimeout(() => { try { deckVB.el.querySelector('.vb-q').focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1165', e); } }, 50); }
      if(deckVB.retryAt||(deckVB.allFeeds||[]).some(fd=>fd.retryAt&&!fd.done)){deckVB.retryAt=0;vbEnsure();}
      if (opts && opts.search) { deckVB.el.querySelector('.vb-q').value = opts.search; vbSearch(opts.search, deckVB.searchPlatform); }
    } catch (e) { errorLine.textContent = 'VOD browser failed: ' + String((e && e.message) || e).slice(0, 100); }
  }
  // The More-menu entry and every other caller get the new browser.
  deckVodBrowserOpen = deckVodBrowserOpenV3;
  document.addEventListener('deck-prefs', () => { if (deckVB.el && deckVB.el.classList.contains('open')) { if (!vbTabs().some(t => t[0] === deckVB.tab)) { deckVB.tab = vbTabs()[0][0]; vbReload(); } else vbRender(); } });
  // Keep the VOD browser's Channels list dynamically in sync whenever favorites change.
  window.addEventListener('deck-collections-changed', (ev) => {
    try {
      const scopes = (ev && ev.detail && ev.detail.scopes) || [];
      if (!scopes.includes('favorites') && !scopes.includes('all') && !scopes.includes('external')) return;
      if (!deckVB.el) return;
      vbPicks();
      if (Array.isArray(deckVB.selChans) && deckVB.selChans.length) {
        const visibleKeys = new Set(Array.from(deckVB.el.querySelectorAll('.vb-pick[data-range-key]')).map(b => b.dataset.rangeKey));
        const kept = deckVB.selChans.filter(s => visibleKeys.has(vbSelKey(s.platform, s.channel)));
        if (kept.length !== deckVB.selChans.length) {
          deckVB.selChans = kept.length ? kept : null;
          vbSavePrefs();
          vbPicks();
          if (deckVB.el.classList.contains('open') && deckVB.platform === 'all') vbReload();
        }
      }
      if (deckVB.el.classList.contains('open')) {
        if (deckVB.favOnly || deckVB.searchFav) { vbRender(); if (typeof vbResApply === 'function') vbResApply(); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:fav-sync', e); }
  });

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
        vbScopedChannels().forEach((c) => {
          let st = null, m = {};
          try { st = liveStatus[c.url]; m = liveMeta[c.url] || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1188', e); }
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
        if (deckTwitchReads()) {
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
        if (d && deckVB.info && !deckVB.info.avatar && d.user && d.user.profile_pic) { deckVB.info.avatar = d.user.profile_pic; try { vbRender(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1221', e); } }
        const ls = d && d.livestream;
        if (ls) items = [{
          url: 'https://kick.com/' + slug, title: ls.session_title || slug + ' is live',
          thumb: (ls.thumbnail && (ls.thumbnail.src || ls.thumbnail.url)) || (d.banner_image && d.banner_image.url) || (d.user && d.user.profile_pic) || '',
          viewers: ls.viewer_count != null ? ls.viewer_count : ls.viewers, game: (ls.categories && ls.categories[0] && ls.categories[0].name) || '',
          since: Date.parse(String(ls.start_time || ls.created_at || '').replace(' ', 'T') + 'Z') || null
        }];
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1230', e); }
    if (gen !== vbLiveGen) return;   // another channel was opened meanwhile
    deckVB.live = { key: P + ':' + ch, items, at: Date.now() };
    vbRenderLive();
  }
  function vbRenderLive() {
    if (deckVB.pressId != null) { deckVB.renderPending = true; return; }
    const el = deckVB.el;
    if (!el || !el.classList.contains('open')) return;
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
    head.innerHTML = '<span class="live-badge on">LIVE NOW</span><span>' + (items.length === 1 ? '1 live stream currently' : items.length + ' live streams currently') + '</span>';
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
      card.innerHTML = '<div class="vb-live-thumb">' + (v.thumb ? '<img loading="lazy" decoding="async" alt="">' : deckPlatSvg(deckVB.platform)) + '<button type="button" class="vb-add" title="Add to Media library">＋</button></div>' +
        '<div class="vb-live-state"><span class="vb-live-tag">● LIVE' + (v.viewers != null ? ' · <span data-vv-url="' + escHtml(v.url) + '" data-vv-fmt="short">' + deckCompactViewers(v.viewers) + '</span><span class="vb-live-watching"> watching</span>' : '') + '</span></div>' +
        '<div class="vb-live-meta"><b></b><em></em></div>';
      if (v.thumb) { const im = card.querySelector('img'); im.src = v.thumb; im.onerror = () => { const m = /[?&]v=([\w-]{11})/.exec(v.url); if (m && im.src.indexOf('hqdefault') < 0) im.src = 'https://i.ytimg.com/vi/' + m[1] + '/hqdefault.jpg'; else im.remove(); }; }
      card.querySelector('b').textContent = v.title || v.url;
      card.querySelector('em').textContent = [v.game, v.since ? 'live for ' + deckAgo(v.since).replace(/ ago$/, '') : ''].filter(Boolean).join(' · ');
      card.addEventListener('click', (e) => {
        if (e.target.closest('.vb-add')) return;
        input.value = v.url;
        loadUrl(v.url, activeSlot);
      });
      deckQueueBtnBind(card.querySelector('.vb-add'), v.url, v.title);
      row.appendChild(card);
    });
    box.appendChild(row);
    try {
      if (typeof deckHoverWire === 'function') deckHoverWire(box, {
        cardSel: '.vb-live-card', imgSel: '.vb-live-thumb img',
        urlOf: (card) => { try { return card.dataset.url || null; } catch (e) { return null; } },
        itemOf: (card) => { try { const u = card.dataset.url; const l = (deckVB.live && deckVB.live.items) || []; return l.find(v => v.url === u) || { live: true }; } catch (e) { return { live: true }; } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1285', e); }
  }
  try {
    const __vbOpenChannelLive = vbOpenChannel;
    vbOpenChannel = function(platform, channel) {
      deckVB.live = { key: '', items: [], at: 0 };
      vbLiveGen++;
      const r = __vbOpenChannelLive.apply(this, arguments);
      try { vbRenderLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1293', e); }
      vbFetchLive();
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1297', e); }
  // Reopening on the same channel: refresh when older than a minute.
  try {
    const __vbOpenV3Live = deckVodBrowserOpenV3;
    deckVodBrowserOpenV3 = async function(opts) {
      const r = await __vbOpenV3Live.apply(this, arguments);
      try { vbRenderLive(); if (deckVB.platform && Date.now() - (deckVB.live.at || 0) > 60000) vbFetchLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1303', e); }
      return r;
    };
    deckVodBrowserOpen = deckVodBrowserOpenV3;
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1307', e); }
  setInterval(() => { try { if (deckVB.el && deckVB.el.classList.contains('open') && deckVB.platform && !(deckVB.live && deckVB.live.key === '')) vbFetchLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1308', e); } }, 60000);
  try { window.__deck25.vbFavChannels = () => { try { return vbFavChannels().map(c => ({ platform: c.platform, channel: c.channel, name: c.name })); } catch (e) { return []; } }; try { window.__deck25.vinfoSet = (url, patch) => { try { deckVinfoSet(url, patch); return true; } catch (e) { return false; } }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1309', e); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1309', e); }
  try { window.__deck25.vbLive = () => ({ platform: deckVB.platform, channel: deckVB.channel, items: ((deckVB.live && deckVB.live.items) || []).map(v => ({ url: v.url, title: v.title, viewers: v.viewers })), shown: !!(deckVB.el && deckVB.el.querySelector('.vb-live:not([hidden]) .vb-live-card')) }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1310', e); }
  try { window.__deck25.vbLiveSet = (items) => { try { vbLiveGen++; deckVB.live = { key: '', items: Array.isArray(items) ? items : [], at: Date.now() }; vbRenderLive(); return true; } catch (e) { return false; } }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1311', e); }
  try { window.__deck25.vbVisible = () => ({ platform: deckVB.platform, tab: deckVB.tab, done: deckVB.done, loading: deckVB.loading, page: deckVB.page, items: vbVisible().map(v => ({ url: v.url, plat: v.plat || deckVB.platform, ch: v.chName || '', ts: v.ts || 0, views: v.views == null ? null : v.views, dur: v.dur || 0, title: v.title })) }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1311', e); }
  try { window.__deck25.vbRetry = () => ({ transient: (m) => vbTransientErr(m), fail: (fd) => vbFeedFail(fd, fd && fd.err), feeds: () => (deckVB.allFeeds || []).map(fd => ({ chan: fd.c && fd.c.channel, done: !!fd.done, retries: fd.retries | 0, retryAt: fd.retryAt || 0, err: fd.err || '' })), forceFail: (dueInMs) => {
    const fd = (deckVB.allFeeds || []).find(f => !f.done);
    if (!fd) return null;
    vbFeedFail(fd, 'YouTube is rate-limiting (test 429)');
    if (dueInMs != null) fd.retryAt = Date.now() + dueInMs;
    try { vbRefreshErr(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1317', e); }
    try { vbRender(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1318', e); }
    try { vbScheduleRetry(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1319', e); }
    return { chan: fd.c && fd.c.channel, retries: fd.retries, retryIn: Math.max(0, (fd.retryAt || 0) - Date.now()) };
  }, ensureNow: () => { vbEnsure(); return true; } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('39-vod-browser:1321', e); }
