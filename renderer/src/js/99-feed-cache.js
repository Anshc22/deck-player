  // === Persistent feed cache (stale-while-revalidate for lists) ===
  // VOD feeds are fetched per channel+tab on every browser open; rate limits
  // then blank the whole wall. First pages are cached (localStorage, LRU,
  // ~1.8MB cap): fresh cache renders instantly with no fetch, stale cache
  // covers failures (marked), misses fetch live. Live rows get a 5-min TTL.
  const VBFC_KEY = 'deck_vbfeed_v1';
  const VBFC_TTL = 45 * 60000, VBFC_LIVE_TTL = 5 * 60000, VBFC_MAXB = 1800000;
  let vbfcMap = null, vbfcSaveT = 0;
  function vbfcLoad() {
    if (vbfcMap) return vbfcMap;
    try { vbfcMap = JSON.parse(localStorage.getItem(VBFC_KEY) || '{}') || {}; } catch (e) { vbfcMap = {}; }
    return vbfcMap;
  }
  function vbfcSave() {
    try {
      clearTimeout(vbfcSaveT);
      vbfcSaveT = setTimeout(() => {
        try {
          let m = vbfcLoad();
          let json = JSON.stringify(m);
          if (json.length > VBFC_MAXB) {
            const ks = Object.keys(m).sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0));
            while (ks.length && json.length > VBFC_MAXB) { delete m[ks.shift()]; json = JSON.stringify(m); }
          }
          localStorage.setItem(VBFC_KEY, json);
        } catch (e) {}
      }, 600);
    } catch (e) {}
  }
  function vbfcGet(key, allowStale) {
    try {
      const e = vbfcLoad()[key];
      if (!e || !Array.isArray(e.items)) return null;
      const age = Date.now() - (e.ts || 0);
      const ttl = e.ttl || VBFC_TTL;
      if (age <= ttl) return { items: e.items, age, fresh: true, complete: !!e.complete };
      if (allowStale) return { items: e.items, age, fresh: false, complete: !!e.complete };
    } catch (e) {}
    return null;
  }
  function vbfcPut(key, items, ttl, complete) {
    try {
      if (!key || !Array.isArray(items)) return false;
      vbfcLoad()[key] = { items: items.slice(0, 60), ts: Date.now(), ttl: ttl || VBFC_TTL, complete: !!complete };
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
    } catch (e) {}
    return null;
  }
  try {
    const __vbAllFeedPage = vbAllFeedPage;
    vbAllFeedPage = async function(fd) {
      const key = (!fd.cont) ? vbfcAllKey(fd) : null;
      if (key) {
        const hit = vbfcGet(key);
        if (hit && hit.fresh && hit.complete) {
          try {
            fd.done = true; fd.fromCacheTs = Date.now() - hit.age;
            try { vbFeedOk(fd); } catch (e) {}
            return hit.items.map(v => Object.assign({}, v, { cachedAt: Date.now() - hit.age }));
          } catch (e) {}
        }
      }
      const items = await __vbAllFeedPage(fd);
      try {
        if (key && items && items.length && !fd.err) vbfcPut(key, items, VBFC_TTL, !!fd.done);
        else if (key && fd.err) {
          const stale = vbfcGet(key, true);
          if (stale && stale.items.length) {
            fd.fromCacheTs = Date.now() - stale.age;
            return stale.items.map(v => Object.assign({}, v, { cachedAt: Date.now() - stale.age }));
          }
        }
      } catch (e) {}
      return items;
    };
  } catch (e) {}
  // --- single-channel view: first page of the current tab/sort/range ---
  function vbfcSingleKey() {
    try {
      if (deckVB.cont || (deckVB.items && deckVB.items.length)) return null;
      if (!deckVB.platform || deckVB.platform === 'all' || !deckVB.channel) return null;
      return 's:' + deckVB.platform + ':' + String(deckVB.channel).toLowerCase() + ':' + (deckVB.tab || '') + ':' + (deckVB.sort || '') + ':' + (deckVB.range || '');
    } catch (e) { return null; }
  }
  try {
    const __vbFetchMore = vbFetchMore;
    vbFetchMore = async function() {
      const key = vbfcSingleKey();
      if (key) {
        const hit = vbfcGet(key);
        if (hit && hit.fresh && hit.complete) {
          try {
            const have = {};
            (deckVB.items || []).forEach(v => { have[v.url] = true; });
            hit.items.forEach(v => { if (!have[v.url]) { deckVB.items.push(Object.assign({}, v, { cachedAt: Date.now() - hit.age })); have[v.url] = true; } });
            deckVB.cont = null; deckVB.done = true;
            deckVB.cacheNote = 'from cache · ' + feedCacheAge(Date.now() - hit.age);
            return;
          } catch (e) {}
        }
      }
      try {
        await __vbFetchMore();
        try {
          if (key && deckVB.done && deckVB.items && deckVB.items.length) vbfcPut(key, deckVB.items, VBFC_TTL, true);
        } catch (e) {}
      } catch (err) {
        if (key) {
          const stale = vbfcGet(key, true);
          if (stale && stale.items.length) {
            try {
              const have = {};
              (deckVB.items || []).forEach(v => { have[v.url] = true; });
              stale.items.forEach(v => { if (!have[v.url]) { deckVB.items.push(Object.assign({}, v, { cachedAt: Date.now() - stale.age })); have[v.url] = true; } });
              deckVB.cacheNote = 'from cache · ' + feedCacheAge(Date.now() - stale.age) + ' (live failed)';
            } catch (e) {}
          }
        }
        throw err;
      }
    };
  } catch (e) {}
  // --- live rows (single channel): 5-min TTL, aged badge via footer ---
  try {
    const __vbFetchLive = vbFetchLive;
    vbFetchLive = async function() {
      let key = null;
      try {
        if (deckVB.platform && deckVB.platform !== 'all' && deckVB.channel) key = 'live:' + deckVB.platform + ':' + String(deckVB.channel).toLowerCase();
      } catch (e) {}
      if (key) {
        const hit = vbfcGet(key);
        if (hit && hit.fresh) {
          try {
            deckVB.live = { key: deckVB.platform + ':' + deckVB.channel, items: hit.items.map(v => Object.assign({}, v, { cachedAt: Date.now() - hit.age })), at: Date.now() - hit.age };
            try { vbRenderLive(); } catch (e) {}
            return;
          } catch (e) {}
        }
      }
      await __vbFetchLive();
      try {
        if (key && deckVB.live && deckVB.live.items && deckVB.live.items.length) vbfcPut(key, deckVB.live.items, VBFC_LIVE_TTL, true);
      } catch (e) {}
    };
  } catch (e) {}
  // --- footer: name cached feeds next to the error count ---
  try {
    const __vbRefreshErr = vbRefreshErr;
    vbRefreshErr = function() {
      const r = __vbRefreshErr.apply(this, arguments);
      try {
        const n = (deckVB.allFeeds || []).filter(fd => fd.fromCacheTs).length;
        if (n && deckVB.allErr) deckVB.allErr += ' · ' + n + ' from cache';
        else if (n && !deckVB.allErr) deckVB.allErr = n + ' feed' + (n === 1 ? '' : 's') + ' from cache';
      } catch (e) {}
      return r;
    };
  } catch (e) {}
  // --- persist sibling caches (Up Next feeds, channel search) ---
  const CHANFEED_KEY = 'deck_chanfeed_v1', CS_KEY = 'deck_chansearch_v1';
  try {
    const stored = JSON.parse(localStorage.getItem(CHANFEED_KEY) || '{}') || {};
    Object.keys(stored).forEach(k => {
      try {
        if (stored[k] && stored[k].at && Date.now() - stored[k].at < 30 * 60000 && typeof deckChanFeedCache !== 'undefined') deckChanFeedCache[k] = stored[k];
      } catch (e) {}
    });
  } catch (e) {}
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
    } catch (e) {}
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
    } catch (e) {}
    try {
      if (typeof DECK_CS_CACHE !== 'undefined') {
        const stored = JSON.parse(localStorage.getItem(CS_KEY) || '{}') || {};
        Object.keys(stored).forEach(k => { if (!DECK_CS_CACHE[k] && stored[k]) DECK_CS_CACHE[k] = stored[k]; });
      }
    } catch (e) {}
  }, 60000);
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      feedCache: () => {
        try {
          const m = vbfcLoad();
          const ks = Object.keys(m);
          let bytes = 0;
          try { bytes = JSON.stringify(m).length; } catch (e) {}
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
      vbDeckSet: (o) => { try { Object.keys(o || {}).forEach(k => { deckVB[k] = o[k]; }); return true; } catch (e) { return false; } }
    });
  } catch (e) {}
