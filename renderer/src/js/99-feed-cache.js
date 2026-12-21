  // === Persistent feed cache (stale-while-revalidate for lists) ===
  // VOD feeds are fetched per channel+tab on every browser open; rate limits
  // then blank the whole wall. First pages are cached (localStorage, LRU,
  // ~3.8MB cap): fresh cache hydrates synchronously with no fetch, stale cache
  // paints immediately while refreshing in the background (and covers failures),
  // and missing tabs (e.g. YouTube channels with no Live tab) are cached 24h.
  const VBFC_KEY = 'deck_vbfeed_v1';
  const VBFC_TTL = 45 * 60000, VBFC_MISSING_TTL = 24 * 60 * 60000, VBFC_LIVE_TTL = 5 * 60000, VBFC_MAXB = 3800000;
  let vbfcMap = null, vbfcSaveT = 0, vbfcIdleId = 0, vbfcDirty = false;
  function vbfcSlimItem(v) {
    if (!v || typeof v !== 'object') return v;
    const out = {};
    if (v.id != null) out.id = v.id;
    if (v.url) out.url = v.url;
    if (v.title) out.title = v.title;
    if (v.ts != null && isFinite(v.ts)) out.ts = v.ts;
    if (v.ago) out.ago = v.ago;
    if (v.dur) out.dur = v.dur;
    if (v.views != null) out.views = v.views;
    if (v.thumb) out.thumb = v.thumb;
    if (v.pastLive) out.pastLive = true;
    if (v.plat) out.plat = v.plat;
    if (v.chName) out.chName = v.chName;
    if (v.chId) out.chId = v.chId;
    if (v.exact) out.exact = true;
    if (v.kind) out.kind = v.kind;
    if (v.count) out.count = v.count;
    return out;
  }
  function vbfcOldestTs(items) {
    let min = Infinity;
    for (let i = 0; i < (items || []).length; i++) {
      const ts = items[i] && items[i].ts;
      if (ts && isFinite(ts) && ts < min) min = ts;
    }
    return isFinite(min) ? min : null;
  }
  function vbfcLoad() {
    if (vbfcMap) return vbfcMap;
    try { vbfcMap = JSON.parse(localStorage.getItem(VBFC_KEY) || '{}') || {}; } catch (e) { vbfcMap = {}; }
    return vbfcMap;
  }
  function vbfcFlushNow() {
    if (!vbfcDirty) return;
    vbfcDirty = false;
    clearTimeout(vbfcSaveT); vbfcSaveT = 0;
    if (vbfcIdleId && typeof cancelIdleCallback === 'function') { cancelIdleCallback(vbfcIdleId); vbfcIdleId = 0; }
    try {
      const m=vbfcLoad(),keys=Object.keys(m),keep=new Set(),parts=[];let length=2;
      // Serialize each retained entry once, newest first. Re-encoding the
      // entire cache after every eviction stalled playback for hundreds of
      // milliseconds when many channel feeds arrived together.
      const newest=keys.map((key,index)=>({key,index,ts:+m[key]?.ts||0})).sort((a,b)=>b.ts-a.ts||b.index-a.index);
      for(const {key} of newest){
        const part=JSON.stringify(key)+':'+JSON.stringify(m[key]),cost=part.length+(parts.length?1:0);
        if(part.length+2>VBFC_MAXB)continue;
        if(length+cost>VBFC_MAXB)break;
        keep.add(key);parts.push(part);length+=cost;
      }
      for(const key of keys)if(!keep.has(key))delete m[key];
      localStorage.setItem(VBFC_KEY,'{'+parts.join(',')+'}');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:26', e); }
  }
  window.addEventListener('pagehide', vbfcFlushNow);
  function vbfcSave() {
    try {
      vbfcDirty = true;
      clearTimeout(vbfcSaveT);
      if (vbfcIdleId && typeof cancelIdleCallback === 'function') { cancelIdleCallback(vbfcIdleId); vbfcIdleId = 0; }
      vbfcSaveT = setTimeout(() => {
        vbfcSaveT = 0;
        if (typeof requestIdleCallback === 'function') {
          vbfcIdleId = requestIdleCallback(() => { vbfcIdleId = 0; vbfcFlushNow(); }, { timeout: 5000 });
        } else {
          vbfcFlushNow();
        }
      }, 3000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:28', e); }
  }
  function vbfcGet(key, allowStale) {
    try {
      const e = vbfcLoad()[key];
      if (!e || !Array.isArray(e.items)) return null;
      const age = Date.now() - (e.ts || 0);
      const ttl = e.ttl || VBFC_TTL;
      const out = { items: e.items, age, fresh: age <= ttl, complete: !!e.complete, missingTab: !!e.missingTab, oldest: e.oldest != null ? e.oldest : vbfcOldestTs(e.items) };
      if (out.fresh || allowStale) return out;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:38', e); }
    return null;
  }
  function vbfcPut(key, items, ttl, complete, meta) {
    try {
      if (!key || !Array.isArray(items)) return false;
      const slim = items.slice(0, 40).map(vbfcSlimItem);
      const entry = { items: slim, ts: Date.now(), ttl: ttl || VBFC_TTL, complete: !!complete };
      if (meta && meta.missingTab) entry.missingTab = true;
      const oldest = vbfcOldestTs(slim);
      if (oldest != null) entry.oldest = oldest;
      vbfcLoad()[key] = entry;
      vbfcSave();
      return true;
    } catch (e) { return false; }
  }
  function feedCacheAge(ts) {
    try {
      const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
      if (m < 1) return 'just now';
      if (m < 60) return m + 'm ago';
      return Math.round(m / 60) + 'h ago';
    } catch (e) { return ''; }
  }
  // --- all-channels feeds: key per channel+tab, first page only ---
  function vbfcAllKey(fd) {
    try {
      if (!fd || !fd.c) return null;
      if (fd.kind === 'yt') return 'a:youtube:' + String(fd.c.channel).toLowerCase() + ':' + (fd.tab || 'videos');
      if (fd.kind === 'tw') return 'a:twitch:' + String(fd.c.channel).toLowerCase();
      if (fd.kind === 'kick') return 'a:kick:' + String(fd.c.channel).toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:64', e); }
    return null;
  }
  // Instant synchronous hydration before network fetches: fresh feeds skip
  // network completely; stale feeds paint immediately and revalidate live.
  function deckVbCacheHydrateAll(feeds, bypassCache) {
    if (bypassCache || !Array.isArray(feeds) || !feeds.length) return { hydrated: 0, remaining: feeds || [] };
    const remaining = [];
    const batch = [];
    for (let i = 0; i < feeds.length; i++) {
      const fd = feeds[i];
      if (!fd || fd.cont || fd.done) { remaining.push(fd); continue; }
      const key = vbfcAllKey(fd);
      if (!key) { remaining.push(fd); continue; }
      const hit = vbfcGet(key, true);
      if (!hit) { remaining.push(fd); continue; }
      const cachedAt = Date.now() - hit.age;
      if (hit.fresh) {
        fd.done = true;
        fd.fromCacheTs = cachedAt;
        if (hit.oldest != null && hit.oldest < fd.oldest) fd.oldest = hit.oldest;
        try { vbFeedOk(fd); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:hy-ok', e); }
        if (!hit.missingTab && hit.items.length) {
          for (let j = 0; j < hit.items.length; j++) batch.push(Object.assign({}, hit.items[j], { cachedAt }));
        }
        continue;
      }
      // Stale hit: paint immediately for instant UI, keep in remaining to revalidate live.
      if (!hit.missingTab && hit.items.length) {
        fd.fromCacheTs = cachedAt;
        fd._staleRevalidating = true;
        for (let j = 0; j < hit.items.length; j++) batch.push(Object.assign({}, hit.items[j], { cachedAt }));
      }
      remaining.push(fd);
    }
    const hydrated = batch.length ? vbAllMerge(batch) : 0;
    return { hydrated, remaining };
  }
  window.deckVbCacheHydrateAll = deckVbCacheHydrateAll;
  try {
    const __vbAllFeedPage = vbAllFeedPage;
    vbAllFeedPage = async function(fd) {
      const bypass = !!deckVB._bypassCache;
      const key = (!fd.cont) ? vbfcAllKey(fd) : null;
      if (key && !bypass && !fd._staleRevalidating) {
        const hit = vbfcGet(key);
        if (hit && hit.fresh) {
          try {
            fd.done = true; fd.fromCacheTs = Date.now() - hit.age;
            try { vbFeedOk(fd); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:76', e); }
            if (hit.missingTab) return [];
            return hit.items.map(v => Object.assign({}, v, { cachedAt: Date.now() - hit.age }));
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:78', e); }
        }
      }
      const items = await __vbAllFeedPage(fd);
      try {
        if (key && fd.missingTab && !fd.err) {
          fd.fromCacheTs = 0;
          fd._staleRevalidating = false;
          vbfcPut(key, [], VBFC_MISSING_TTL, true, { missingTab: true });
        } else if (key && items && items.length && !fd.err) {
          fd.fromCacheTs = 0;
          fd._staleRevalidating = false;
          vbfcPut(key, items, VBFC_TTL, !!fd.done);
        } else if (key && fd.err) {
          const stale = vbfcGet(key, true);
          if (stale && stale.items.length) {
            fd.fromCacheTs = Date.now() - stale.age;
            return stale.items.map(v => Object.assign({}, v, { cachedAt: Date.now() - stale.age }));
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:91', e); }
      return items;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:94', e); }
  // --- single-channel view: first page of the current tab/sort/range ---
  function vbfcSingleKey() {
    try {
      if (deckVB.cont || (deckVB.items && deckVB.items.length)) return null;
      if (!deckVB.platform || deckVB.platform === 'all' || !deckVB.channel) return null;
      return 's:' + deckVB.platform + ':' + String(deckVB.channel).toLowerCase() + ':' + (deckVB.tab || '') + ':' + (deckVB.sort || '');
    } catch (e) { return null; }
  }
  try {
    const __vbFetchMore = vbFetchMore;
    vbFetchMore = async function() {
      const bypass = !!deckVB._bypassCache;
      const key = vbfcSingleKey();
      const start = typeof vbRangeStart === 'function' ? vbRangeStart() : 0;
      if (key && !bypass && !deckVB._cacheFirstPageOnly) {
        const hit = vbfcGet(key);
        if (hit && hit.fresh && (hit.items.length || hit.missingTab)) {
          try {
            const have = {};
            (deckVB.items || []).forEach(v => { have[v.url] = true; });
            hit.items.forEach(v => { if (!have[v.url]) { deckVB.items.push(Object.assign({}, v, { cachedAt: Date.now() - hit.age })); have[v.url] = true; } });
            const coversRange = hit.complete || hit.missingTab || (start > 0 && hit.oldest != null && hit.oldest < start);
            deckVB.cont = null;
            deckVB.done = coversRange;
            deckVB._cacheFirstPageOnly = !coversRange;
            deckVB.cacheNote = 'from cache · ' + feedCacheAge(Date.now() - hit.age);
            return;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:117', e); }
        }
      }
      if (deckVB._cacheFirstPageOnly) deckVB._cacheFirstPageOnly = false;
      try {
        await __vbFetchMore();
        deckVB._bypassCache = false;
        try {
          if (key && deckVB.items && deckVB.items.length) vbfcPut(key, deckVB.items, VBFC_TTL, !!deckVB.done);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:124', e); }
      } catch (err) {
        deckVB._bypassCache = false;
        if (key) {
          const stale = vbfcGet(key, true);
          if (stale && stale.items.length) {
            try {
              const have = {};
              (deckVB.items || []).forEach(v => { have[v.url] = true; });
              stale.items.forEach(v => { if (!have[v.url]) { deckVB.items.push(Object.assign({}, v, { cachedAt: Date.now() - stale.age })); have[v.url] = true; } });
              deckVB.cacheNote = 'from cache · ' + feedCacheAge(Date.now() - stale.age) + ' (live failed)';
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:134', e); }
          }
        }
        throw err;
      }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:140', e); }
  // --- live rows (single channel): 5-min TTL, aged badge via footer ---
  try {
    const __vbFetchLive = vbFetchLive;
    vbFetchLive = async function() {
      let key = null;
      try {
        if (deckVB.platform && deckVB.platform !== 'all' && deckVB.channel) key = 'live:' + deckVB.platform + ':' + String(deckVB.channel).toLowerCase();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:148', e); }
      if (key && !deckVB._bypassCache && !(deckVB.live && deckVB.live.at === 0)) {
        const hit = vbfcGet(key);
        if (hit && hit.fresh) {
          try {
            deckVB.live = { key: deckVB.platform + ':' + deckVB.channel, items: hit.items.map(v => Object.assign({}, v, { cachedAt: Date.now() - hit.age })), at: Date.now() - hit.age };
            try { vbRenderLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:154', e); }
            return;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:156', e); }
        }
      }
      await __vbFetchLive();
      try {
        if (key && deckVB.live && deckVB.live.key !== '' && deckVB.live.items && deckVB.live.items.length) vbfcPut(key, deckVB.live.items, VBFC_LIVE_TTL, true);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:162', e); }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:164', e); }
  // --- footer: name cached feeds next to the error count ---
  try {
    const __vbRefreshErr = vbRefreshErr;
    vbRefreshErr = function() {
      const r = __vbRefreshErr.apply(this, arguments);
      try {
        const n = (deckVB.allFeeds || []).filter(fd => fd.fromCacheTs).length;
        if (n && deckVB.allErr) deckVB.allErr += ' · ' + n + ' from cache';
        else if (n && !deckVB.allErr) deckVB.allErr = n + ' feed' + (n === 1 ? '' : 's') + ' from cache';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:174', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:177', e); }
  // --- persist sibling caches (Up Next feeds, channel search) ---
  const CHANFEED_KEY = 'deck_chanfeed_v1', CS_KEY = 'deck_chansearch_v1';
  try {
    const stored = JSON.parse(localStorage.getItem(CHANFEED_KEY) || '{}') || {};
    Object.keys(stored).forEach(k => {
      try {
        if (stored[k] && stored[k].at && Date.now() - stored[k].at < 30 * 60000 && typeof deckChanFeedCache !== 'undefined') deckChanFeedCache[k] = stored[k];
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:185', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:187', e); }
  setInterval(() => {
    try {
      if (typeof deckChanFeedCache !== 'undefined') {
        const slim = {};
        Object.keys(deckChanFeedCache).forEach(k => {
          const e = deckChanFeedCache[k];
          if (e && e.at && e.items) slim[k] = { at: e.at, items: e.items.slice(0, 30) };
        });
        const ks = Object.keys(slim);
        if (ks.length) localStorage.setItem(CHANFEED_KEY, JSON.stringify(slim));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:199', e); }
    try {
      if (typeof DECK_CS_CACHE !== 'undefined') {
        const slim = {};
        Object.keys(DECK_CS_CACHE).forEach(k => {
          const e = DECK_CS_CACHE[k];
          if (e && e.list && e.ts && Date.now() - e.ts < 30 * 60000) slim[k] = { ts: e.ts, list: e.list.slice(0, 8) };
        });
        const ks = Object.keys(slim);
        if (ks.length) localStorage.setItem(CS_KEY, JSON.stringify(slim));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:210', e); }
    try {
      if (typeof DECK_CS_CACHE !== 'undefined') {
        const stored = JSON.parse(localStorage.getItem(CS_KEY) || '{}') || {};
        Object.keys(stored).forEach(k => { if (!DECK_CS_CACHE[k] && stored[k]) DECK_CS_CACHE[k] = stored[k]; });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:216', e); }
  }, 60000);
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      feedCache: () => {
        try {
          const m = vbfcLoad();
          const ks = Object.keys(m);
          let bytes = 0;
          try { bytes = JSON.stringify(m).length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:225', e); }
          return { entries: ks.length, bytes, keys: ks.slice(0, 40) };
        } catch (e) { return {}; }
      },
      feedCachePut: (k, items, ttl, complete) => vbfcPut(k, items, ttl, complete),
      feedCacheGet: (k, stale) => vbfcGet(k, stale),
      feedCacheClear: () => { try { localStorage.removeItem(VBFC_KEY); vbfcMap = {}; return true; } catch (e) { return false; } },
      feedCacheAge: (ts) => feedCacheAge(ts),
      feedPageTest: (fd) => vbAllFeedPage(fd),
      feedMoreTest: () => vbFetchMore(),
      vbDeckGet: () => { try { return { platform: deckVB.platform, channel: deckVB.channel, tab: deckVB.tab, sort: deckVB.sort, range: deckVB.range, n: (deckVB.items || []).length, done: !!deckVB.done, note: deckVB.cacheNote || null, first: (((deckVB.items || [])[0]) || {}).title || null }; } catch (e) { return {}; } },
      vbDeckSet: (o) => { try { Object.keys(o || {}).forEach(k => { deckVB[k] = o[k]; }); return true; } catch (e) { return false; } },
      qaVbSearchResults: state => { vbBuild(); deckVB.el.classList.add('open'); deckVB.searchState = state; vbSearchRender(state); vbResShow(true); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-feed-cache:238', e); }
