  // ——— Media info: one card-style tooltip for every video / channel ———
  // Elements carrying data-tip-url (queue rows, Continue / Watch Later cards,
  // Up Next rows, VOD cards, recent + favorite chips) hover as a card:
  // thumbnail, full title, channel (avatar + name), upload date, length and
  // your history — how much you watched, where you stopped, what is left,
  // when. data-tip-hint adds the element's action line ("Click to resume…").
  // YouTube details come from what Deck already saw (Up Next / search / feeds)
  // and, when something is missing, one watch-page read per video (cached).
  const VINFO_KEY = 'deck_vinfo_v1';
  function deckCountValue(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const text = typeof value === 'string' ? value.trim().replace(/,/g, '') : value;
    if (text === '' || typeof text === 'string' && !/^\d+(?:\.\d+)?$/.test(text)) return null;
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  let deckVinfo = {};
  try { deckVinfo = JSON.parse(localStorage.getItem(VINFO_KEY) || '{}') || {}; } catch (e) { deckVinfo = {}; }
  let deckVinfoSaveT = 0;
  function deckVinfoSave() {
    clearTimeout(deckVinfoSaveT);
    deckVinfoSaveT = setTimeout(() => {
      try {
        const ks = Object.keys(deckVinfo);
        if (ks.length > 1500) {
          const pinned = new Set();
          const pin = (arr) => { try { (arr || []).forEach(it => { const u = it && (it.url || it); if (u) pinned.add(deckVinfoKey(u)); }); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); } };
          if (typeof favorites !== 'undefined') pin(favorites);
          if (typeof ytQueue !== 'undefined') pin(ytQueue);
          if (typeof watchLater !== 'undefined') pin(watchLater);
          if (typeof recent !== 'undefined') pin(recent);
          const evictable = ks.filter(k => !pinned.has(k)).sort((a, b) => (deckVinfo[a].ts || 0) - (deckVinfo[b].ts || 0));
          evictable.slice(0, Math.max(0, ks.length - 1500)).forEach(k => delete deckVinfo[k]);
        }
        localStorage.setItem(VINFO_KEY, JSON.stringify(deckVinfo));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:27', e); }
    }, 800);
  }
  function deckVinfoKey(url) {
    try { const p = parseUrl(String(url || '')); if (p && p.kind === 'youtube' && p.id) return 'yt:' + p.id; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:31', e); }
    try { return deckCanonUrl(url); } catch (e) { return String(url || ''); }
  }
  // How long a view / like count stays usable. One setting (Settings ▸ Live &
  // channels ▸ Refresh video details, default 30 minutes) drives every surface
  // that reads this cache; 0 turns the automatic refresh off.
  const VINFO_REFRESH_KEY = 'deck_vinfo_refresh_mins';
  function deckVinfoRefreshMins() {
    let mins = 30;
    try {
      const raw = localStorage.getItem(VINFO_REFRESH_KEY);
      if (raw != null && raw !== '') { const n = Number(raw); if (Number.isFinite(n) && n >= 0) mins = n; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:44', e); }
    return mins;
  }
  function deckVinfoFreshMs() {
    const mins = deckVinfoRefreshMins();
    return mins <= 0 ? Infinity : Math.max(1, mins) * 60000;
  }
  function deckVinfoSet(url, patch) {
    const k = deckVinfoKey(url);
    if (!k) return;
    const cur = deckVinfo[k] || {};
    patch = Object.assign({}, patch);
    if(patch.thumb&&window.DeckChannelArtwork)patch.thumb=window.DeckChannelArtwork.image(patch.thumb);
    if (Object.prototype.hasOwnProperty.call(patch, 'views')) {
      patch.views = deckCountValue(patch.views);
      if (patch.views != null && !patch.viewsAt) patch.viewsAt = Date.now();
      else if (patch.views == null) delete patch.viewsAt;
      if (patch.views != null && deckCountValue(cur.views) != null && patch.viewsAt < (cur.viewsAt || 0)) { delete patch.views; delete patch.viewsAt; }
    }
    let changed = false;
    Object.keys(patch || {}).forEach(f => {
      const v = patch[f];
      if (f === 'viewers' && typeof patch.live === 'boolean' && (patch.live === false || deckCountValue(v) == null)) {
        if (Object.prototype.hasOwnProperty.call(cur, f)) { delete cur[f]; changed = true; }
        return;
      }
      if (v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return;
      // A removed video's page title is just " - YouTube": never a title.
      if (f === 'title' && /^\s*-?\s*YouTube\s*$/i.test(String(v))) return;
      if (cur[f] !== v) { cur[f] = v; changed = true; }
    });
    if (changed) { cur.ts = Date.now(); deckVinfo[k] = cur; deckVinfoSave(); deckVinfoChangedSoon(url); }
    if (changed && cur.title && typeof updateSlotPicker === 'function') {
      try {
        if (Array.isArray(slots) && slots.some(s => s && s.url && deckVinfoKey(s.url) === k)) updateSlotPicker();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:58', e); }
    }
  }
  // Everything known about a URL, merged from Deck's caches.
  function deckVinfoGet(url) {
    const out = Object.assign({}, deckVinfo[deckVinfoKey(url)] || {});
    try {
      const m = metaFor(url);
      if (m) { if (!out.durSec && m.durSec) out.durSec = m.durSec; if (!out.pubMs && m.dateMs) out.pubMs = m.dateMs; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:66', e); }
    try {
      const p = parseUrl(String(url || ''));
      if (!out.title && p && p.kind === 'youtube' && p.id && titleCache[p.id]) out.title = titleCache[p.id];
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:70', e); }
    try {
      const vs = deckViewStats[url];
      if (vs && deckCountValue(vs.views) != null && (!out.viewsAt || (vs.at || 0) > out.viewsAt)) { out.views = deckCountValue(vs.views); out.viewsAt = vs.at || 0; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:74', e); }
    if (out.views != null) out.views = deckCountValue(out.views);
    return out;
  }
  // Up Next / search rows: title, channel, "3 days ago", "18:13".
  function deckVinfoSeed(it) {
    try {
      if (!it || !it.url) return;
      const live = !!it.watching || it.live === true || it.tag === 'live';
      const views = live ? null : deckCountValue(it.views != null ? it.views : it.viewCount);
      const viewsAt = Number(it.viewsAt || it._deckViewsAt) || Date.now();
      if (views != null && !it._deckViewsAt) it._deckViewsAt = viewsAt;
      const ch = String(it.channel || '').trim() || (/^(Same channel|YouTube)\b/.test(String(it.sub || '')) ? '' : String(it.sub || '').replace(/^Upcoming · /, '').replace(/ · LIVE$/, '').trim());
      deckVinfoSet(it.url, { title: it.title, channel: ch, pubText: it.ago, pubMs: it.pubMs || it.ts, durSec: it.durSec || it.dur || deckDurSec(it.len), thumb: it.thumb,
        views, viewsAt: views != null ? viewsAt : null,
        pastLive: it.pastLive ? 1 : null, channelId: it.channelId || null,
        desc: it.description || it.desc, tags: it.tags, category: it.category, game: it.game, chapters: it.chapters, language: it.language });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:90', e); }
  }
  function deckDurSec(txt) {
    const m = String(txt || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    return m ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
  }
  // Missing YouTube details: resolve with a chain that survives YouTube's
  // bot-tarpit. The raw watch-page fetch this used to rely on is HTTP 429
  // on many networks now, so every fetch ended "channel not identified":
  //   1. innertube MWEB player (deck.ytInfo): real channelId + author
  //   2. oEmbed (fetchText): title + author name/handle, no bot checks
  //   3. watch-page scrape through fetchText (previous behaviour)
  // One failed session no longer blacklists a video: attempts throttle to
  // at most one per 45s (tests may shorten through __deck26.vinfoRetryMs)
  // up to 6 tries, then a five-minute cooldown before trying again.
  const deckVinfoInflight = {};
  const deckVinfoFactsRequested = new Set();
  const deckVinfoContextRequested = new Set();
  const deckVinfoJobs = [];
  let deckVinfoActive = 0;
  function deckVinfoPump() {
    while (deckVinfoActive < 3 && deckVinfoJobs.length) {
      const job = deckVinfoJobs.shift(); deckVinfoActive++;
      const complete = () => { deckVinfoActive--; deckVinfoPump(); };
      try { Promise.resolve(job.run()).then(value => { job.resolve(value); complete(); }, error => { job.reject(error); complete(); }); }
      catch (error) { job.reject(error); complete(); }
    }
  }
  function deckVinfoSchedule(id, run, priority) {
    return new Promise((resolve, reject) => {
      const job = { id, run, resolve, reject };
      if (priority) deckVinfoJobs.unshift(job); else deckVinfoJobs.push(job);
      deckVinfoPump();
    });
  }
  const deckVinfoTried = {}; // id -> { t: last attempt, n: attempts }
  function deckVinfoRetryMs() {
    const ms = Number(window.__deck26 && window.__deck26.vinfoRetryMs);
    return Number.isFinite(ms) && ms >= 0 ? ms : 45000;
  }
  function deckVinfoCanTry(url, facts, context, live) {
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:130', e); }
    if (!p || p.kind !== 'youtube' || !p.id) return false;
    if (deckVinfoInflight[p.id]) return true;
    const v = deckVinfoGet(url);
    if (v.title && v.channel && (v.channelId || v.channelHandle) && deckCountValue(v.views) != null && Date.now() - (v.viewsAt || 0) < deckVinfoFreshMs() && (!facts || (v.pubMs || v.pubText) && v.durSec) && (!context || v.contextReadAt) && (!live || typeof v.live==='boolean'&&Date.now()-(v.liveAt||0)<60000)) return false;
    const st = deckVinfoTried[p.id];
    if (st && st.n >= 6) { if (Date.now() - st.t < 300000) return false; st.n = 0; }
    if (st && Date.now() - st.t < deckVinfoRetryMs()) return false;
    return true;
  }
  function deckVinfoFetch(url, options) {
    options = options || {};
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:143', e); }
    if (!p || p.kind !== 'youtube' || !p.id || !window.deck) return null;
    if (deckVinfoInflight[p.id]) {
      if (options.facts) deckVinfoFactsRequested.add(p.id);
      if (options.context) deckVinfoContextRequested.add(p.id);
      if (options.priority) { const at = deckVinfoJobs.findIndex(job => job.id === p.id); if (at > 0) deckVinfoJobs.unshift(deckVinfoJobs.splice(at, 1)[0]); }
      return deckVinfoInflight[p.id];
    }
    if (!deckVinfoCanTry(url,options.facts,options.context,options.live)) return null;
    const st = deckVinfoTried[p.id] || (deckVinfoTried[p.id] = { t: 0, n: 0 });
    st.t = Date.now(); st.n++;
    const bridge = window.deck;
    const hasIdentity = () => { const v = deckVinfoGet(url); return !!(v.channel && (v.channelId || v.channelHandle)); };
    const hasFacts = () => { const v = deckVinfoGet(url); return !(options.facts || deckVinfoFactsRequested.has(p.id)) || !!((v.pubMs || v.pubText) && v.durSec); };
    const hasContext = () => !(options.context || deckVinfoContextRequested.has(p.id)) || !!deckVinfoGet(url).contextReadAt;
    const freshViews = () => { const v = deckVinfoGet(url); return deckCountValue(v.views) != null && Date.now() - (v.viewsAt || 0) < deckVinfoFreshMs(); };
    const accept = r => {
      if (!r || !r.ok) return;
      const views = deckCountValue(r.viewCount != null ? r.viewCount : r.views);
      deckVinfoSet(url, {
        title: r.title || null, channel: r.author || r.channel || null, channelId: r.channelId || null,
        channelHandle: r.handle || null, pubMs: r.pubMs || null, durSec: r.durSec || null,
        views, viewsAt: views != null ? Date.now() : null,
        live: typeof r.live === 'boolean' ? r.live : null, liveAt:typeof r.live==='boolean'?Date.now():null,viewers: deckCountValue(r.viewers),
        pastLive: r.liveContent === true && r.live === false ? 1 : null,
        desc: r.description || r.desc, tags: r.tags, category: r.category, game: r.game, language: r.language, chapters: r.chapters,
        contextReadAt: typeof r.desc === 'string' || typeof r.description === 'string' ? Date.now() : null
      });
    };
    // Dropped from the map on settle: a hung/failed read must never pin
    // every later caller behind the same dead promise all session.
    const done = () => {
      deckVinfoFactsRequested.delete(p.id);
      deckVinfoContextRequested.delete(p.id);
      try { if (deckVinfoInflight[p.id] === pr) delete deckVinfoInflight[p.id]; if (hasIdentity() && freshViews()) delete deckVinfoTried[p.id]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:169', e); }
    };
    const pr = deckVinfoSchedule(p.id, async () => {
      // 1 — innertube MWEB player.
      try {
        if (bridge.ytInfo) {
          const r = await bridge.ytInfo(p.id);
          accept(r);
          if (hasIdentity() && freshViews() && hasFacts() && hasContext()) return;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:179', e); }
      // Identity and statistics have different completeness. A successful
      // channel lookup must not prevent the details endpoint filling views.
      if ((!freshViews() || !hasContext()) && bridge.ytVideoDetails) {
        try { accept(await bridge.ytVideoDetails(p.id)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:183', e); }
        if (hasIdentity() && freshViews() && hasFacts() && hasContext()) return;
      }
      // 2 — oEmbed: title + author (handle when the channel uses one).
      if (!hasIdentity() && bridge.fetchText) try {
        const r = await bridge.fetchText('https://www.youtube.com/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + p.id) + '&format=json');
        if (r && r.ok !== false) {
          const j = JSON.parse(typeof r.text === 'string' ? r.text : String(r));
          const au = String(j.author_url || ''), an = String(j.author_name || '');
          const uc = (au.match(/\/channel\/(UC[A-Za-z0-9_-]{22})/) || [])[1] || '';
          const hd = (au.match(/\/@([A-Za-z0-9_.-]+)/) || [])[1] || '';
          if (au || an) {
            deckVinfoSet(url, { title: j.title || null, channel: an || null, channelId: uc || null, channelHandle: hd || null });
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:198', e); }
      // 3 — watch-page scrape (previous behaviour, the last resort).
      try {
        const r = await bridge.fetchText('https://www.youtube.com/watch?v=' + encodeURIComponent(p.id));
        let t = r && (r.text || r);
        if (typeof t !== 'string') return;
        const str = (re) => { const m = t.match(re); if (!m) return ''; try { return JSON.parse('"' + m[1] + '"'); } catch (e) { return m[1]; } };
        const pub = str(/"(?:publishDate|uploadDate)"\s*:\s*"([^"]+)"/);
        const len = str(/"lengthSeconds"\s*:\s*"(\d+)"/);
        const vd = t.indexOf('"videoDetails"');
        const vdt = vd >= 0 ? t.slice(vd, vd + 6000) : '';
        const title = (vdt.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1];
        const owner = str(/"ownerChannelName"\s*:\s*"((?:[^"\\]|\\.)*)"/) || ((vdt.match(/"author"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1] || '');
        let ttl = '';
        if (title) { try { ttl = JSON.parse('"' + title + '"'); } catch (e) { ttl = title; } }
        const pubMs = Date.parse(pub);
        const vc = (vdt.match(/"viewCount"\s*:\s*"(\d+)"/) || [])[1];
        const cid = (vdt.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/) || [])[1];
        // Exact like count from the watch page (RYD only estimates likes).
        let likes = null;
        try {
          const lm = t.match(/Like this video along with ([\d,]+)/);
          if (lm) likes = parseInt(lm[1].replace(/,/g, ''), 10);
          else {
            const sm = t.match(/"likeCount":"([\d.,]+[KMB]?)/);
            if (sm) {
              const mm = String(sm[1]).match(/([\d.,]+)\s*([KMB])?/i);
              if (mm) likes = Math.round(parseFloat(mm[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[String(mm[2] || '').toUpperCase()] || 1));
            }
          }
          if (!(likes >= 0)) likes = null;
        } catch (e) { likes = null; }
        // A finished live stream (auto-VOD) vs a regular upload.
        const pastLive = /"isLiveContent"\s*:\s*true/.test(vdt) && !/"isLiveNow"\s*:\s*true/.test(t);
        deckVinfoSet(url, { title: ttl, channel: owner, channelId: cid, pubMs: isFinite(pubMs) ? pubMs : null, durSec: len ? +len : null,
          views: vc ? +vc : null, viewsAt: vc ? Date.now() : null, pastLive: pastLive ? 1 : 0, likes,
          desc: str(/"shortDescription"\s*:\s*"((?:[^"\\]|\\.)*)"/), contextReadAt: Date.now() });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:234', e); }
    }, options.priority);
    deckVinfoInflight[p.id] = pr;
    try { pr.then(done, done); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:237', e); }
    return pr;
  }

  const deckVinfoChanged = new Set();
  let deckVinfoPaintT = 0;
  function deckVinfoChangedSoon(url) {
    deckVinfoChanged.add(url);
    if (deckVinfoPaintT) return;
    deckVinfoPaintT = setTimeout(() => {
      deckVinfoPaintT = 0;
      const urls = Array.from(deckVinfoChanged); deckVinfoChanged.clear();
      const keySet = new Set();
      for (let i = 0; i < urls.length; i++) { const k = deckVinfoKey(urls[i]); if (k) keySet.add(k); }
      try { window.dispatchEvent(new CustomEvent('deck-media-info', { detail: { urls } })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:249', e); }
      try { deckSlotStatsPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:250', e); }
      try {
        const qByUrl = new Map();
        const qArr = ytQueue || [];
        for (let i = 0; i < qArr.length; i++) { const it = qArr[i]; if (it && it.url) qByUrl.set(it.url, it); }
        deckQueueRows().forEach(row => {
          const item = qByUrl.get(row._qurl);
          if (item && keySet.has(deckVinfoKey(item.url))) deckQueueMeta(item, row);
        });
        document.querySelectorAll('[data-views-url]').forEach(el => {
          const url = el.dataset.viewsUrl;
          if (!keySet.has(deckVinfoKey(url))) return;
          const views = deckVinfoGet(url).views;
          if (views == null) return;
          el.textContent = (el.dataset.viewsPrefix || '') + deckCompactViewers(views) + ' views'; el.hidden = false;
        });
        document.querySelectorAll('.continue-card[data-tip-url]').forEach(card => {
          if (keySet.has(deckVinfoKey(card.dataset.tipUrl))) deckContinueDetails(card);
        });
        document.querySelectorAll('.rel-item[data-tip-url]').forEach(card=>{if(keySet.has(deckVinfoKey(card.dataset.tipUrl)))deckCardUploadDate(card,card.dataset.tipUrl);});
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:263', e); }
    }, 60);
  }

  function deckViewsHtml(url, views, prefix) {
    const cached = deckVinfoGet(url).views;
    const n = deckCountValue(cached != null ? cached : views);
    return '<span class="media-fact" data-views-url="' + escHtml(url) + '" data-views-prefix="' + escHtml(prefix || '') + '"' + (n == null ? ' hidden' : '') + '>' + (n == null ? '' : escHtml((prefix || '') + deckCompactViewers(n) + ' views')) + '</span>';
  }

  // Channel preview data (banner, subscribers, latest uploads) for the merged
  // hover card. Same source the old channel popup used; 5-min client cache.
  const deckChanPrevCache = new Map();
  function deckChanPrevKey(url) {
    try {
      const c = (typeof deckChannelOf === 'function') ? deckChannelOf(url) : null;
      if (!c || !c.platform || !c.channel) return null;
      return { platform: c.platform, ref: String(c.channel) };
    } catch (e) { return null; }
  }
  function deckChanPrevSync(url) {
    try {
      const k = deckChanPrevKey(url);
      if (!k) return null;
      const hit = deckChanPrevCache.get(k.platform + ':' + k.ref);
      if (hit && Date.now() - hit.at < 5 * 60000) return hit.v;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:289', e); }
    return null;
  }
  const deckChanPrevPending=new Map();
  async function deckChanPrev(url, force = false) {
    const hit = !force && deckChanPrevSync(url);
    if (hit) return hit;
    const k = deckChanPrevKey(url);
    if (!k || !window.deck || !window.deck.chanPreview) return null;
    const key=k.platform+':'+k.ref;
    if(deckChanPrevPending.has(key))return deckChanPrevPending.get(key);
    const job=deckVinfoSchedule('channel:'+key,async()=>{try {
      const v = await window.deck.chanPreview({ platform: k.platform, ref: k.ref });
      if (v && v.ok) {
        deckChanPrevCache.set(k.platform + ':' + k.ref, { at: Date.now(), v });
        if (deckChanPrevCache.size > 60) deckChanPrevCache.delete(deckChanPrevCache.keys().next().value);
        if(v.avatar)avatarCacheSet(url,v.avatar);
        deckVinfoSet(url,{channel:v.name,avatar:v.avatar,desc:v.desc});
        // Twitch/Kick report an explicit stream or null. YouTube's videos
        // tab can omit a running broadcast, so absence is not offline proof.
        if(v.live||k.platform==='twitch'||k.platform==='kick'){
          deckLVSet(url,{live:!!v.live,viewers:v.live?.viewers,title:v.live?.title,game:v.live?.game});
        }
        if(v.live?.url&&k.platform==='youtube'){
          const video=parseUrl(v.live.url);if(video?.id)ytLiveVideo[url]=video.id;
        }
        window.dispatchEvent(new CustomEvent('deck-media-info',{detail:{urls:[url]}}));
        return v;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:304', e); }
    return null;});
    deckChanPrevPending.set(key,job);
    try{return await job;}finally{deckChanPrevPending.delete(key);}
  }
  function deckDateLine(ms) {
    try {
      const d = new Date(ms);
      const days = (Date.now() - ms) / 86400000;
      const date = deckDate(d);
      return days < 30 ? date + ' (' + deckAgo(ms) + ')' : date;
    } catch (e) { return ''; }
  }
  // One canonical video/stream meta line, same segments and order
  // everywhere: views · date · duration. Only known segments are shown.
  function deckMetaLine(o) {
    o = o || {};
    const segs = [];
    try { const views = deckCountValue(o.views); if (views != null) segs.push(deckCompactViewers(views) + ' views'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:320', e); }
    try {
      const pre = o.streamed ? 'Streamed ' : 'Uploaded ';
      if (o.dateMs) { const dl = deckDateLine(o.dateMs); if (dl) segs.push(pre + dl); }
      else if (o.dateText) segs.push(/^streamed|^uploaded/i.test(o.dateText) ? o.dateText : (pre + o.dateText));
      else if (o.agoText) segs.push(/^streamed|^uploaded/i.test(o.agoText) ? o.agoText : (pre + o.agoText));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:326', e); }
    try { if (o.durSec != null && isFinite(+o.durSec) && +o.durSec > 0) segs.push(fmtTime(o.durSec)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:327', e); }
    return segs;
  }
  const DECK_CHANNEL_KINDS = { twitch: 1, kick: 1, 'youtube-channel': 1, 'rumble-channel': 1, trovo: 1, facebook: 1 };

  // Visible facts shared by Continue watching in the library and the home shelf.
  // Missing provider data stays absent; a local file's watch date is never an upload date.
  function deckVideoFactsHtml(url, duration) {
    const v = deckVinfoGet(url), lines = [];
    if (v.channel) lines.push('<span class="media-creator">' + escHtml(v.channel) + '</span>');
    const date = new Date(v.pubMs || NaN), prefix = v.pastLive ? 'Streamed ' : 'Uploaded ';
    if (Number.isFinite(date.getTime())) lines.push('<span>' + prefix + '<time datetime="' + date.toISOString() + '" title="' + escHtml(date.toLocaleString()) + '">' + escHtml(deckDateLine(date.getTime())) + '</time></span>');
    else if (v.pubText) lines.push('<span>' + escHtml(/^(?:streamed|uploaded)\b/i.test(v.pubText) ? v.pubText : prefix + v.pubText) + '</span>');
    const dur = Number(duration) > 0 ? Number(duration) : v.durSec;
    const facts = deckMetaLine({ views:v.views, durSec:dur });
    if (facts.length) lines.push('<span>' + escHtml(facts.join(' · ')) + '</span>');
    return lines.length ? '<span class="media-details">' + lines.join('') + '</span>' : '';
  }
  function deckContinueDetails(card) {
    const html = deckVideoFactsHtml(card.dataset.tipUrl, card._resumeDuration);
    let details = card.querySelector(':scope > .cc-details');
    if (!html) { details?.remove(); return; }
    if (!details) { details = document.createElement('div'); details.className = 'cc-details'; card.querySelector('.cc-sub')?.insertAdjacentElement('afterend', details); }
    if (details.innerHTML !== html) details.innerHTML = html;
  }
  function deckCardUploadDate(card,url){
    const v=deckVinfoGet(url);let date=card.querySelector('.media-upload-date');
    if(v.live===true){date?.remove();return;}
    let text='';if(v.pubMs&&Number.isFinite(new Date(v.pubMs).getTime()))text=(v.pastLive?'Streamed ':'Uploaded ')+deckDateLine(v.pubMs);else if(v.pubText)text=/^(?:streamed|uploaded)\b/i.test(v.pubText)?v.pubText:(v.pastLive?'Streamed ':'Uploaded ')+v.pubText;
    if(!text)return;
    if(!date){date=document.createElement('div');date.className='media-upload-date';card.querySelector('.rel-meta')?.append(date);}
    date.textContent=text;date.title=v.pubMs?deckDateTime(v.pubMs):text;
  }
  function deckKickVideoFacts(url, d, channel) {
    if (!d || typeof d !== 'object') return;
    const ls = d.livestream || {}, rawDate = ls.start_time || d.start_time || d.created_at;
    let stamp = String(rawDate || '').trim().replace(' ','T');
    if (stamp && !/(?:Z|[+-]\d\d:?\d\d)$/i.test(stamp)) stamp += 'Z';
    const pubMs = Date.parse(stamp), thumbnail = d.thumbnail || ls.thumbnail;
    deckVinfoSet(url, { title:kickVodTitle(d), channel:channel || ls.channel?.slug || d.channel?.slug,
      pubMs:Number.isFinite(pubMs) ? pubMs : null, durSec:Number(d.duration || ls.duration) > 0 ? Math.round(Number(d.duration || ls.duration) / 1000) : null,
      views:d.views ?? d.view_count ?? d.video?.views, thumb:typeof thumbnail === 'string' ? thumbnail : thumbnail?.src || thumbnail?.url,
      pastLive:1 });
  }
  const deckFactsAttempts = new Map(), deckFactsPending = new Map();
  const deckFactsObserved=new WeakSet();
  const deckFactsObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){deckFactsObserver.unobserve(e.target);deckVideoFactsFetch(e.target.dataset.tipUrl);}}, {rootMargin:'100px'}):null;
  function deckVideoFactsObserve(card){if(!card?.dataset.tipUrl||deckFactsObserved.has(card))return;deckFactsObserved.add(card);if(deckFactsObserver)deckFactsObserver.observe(card);else deckVideoFactsFetch(card.dataset.tipUrl);}
  const deckFactsRoots=new WeakSet();
  function deckVideoFactsWatch(root){
    if(!deckFactsObserver||!root||deckFactsRoots.has(root))return;deckFactsRoots.add(root);
    new MutationObserver(records=>{for(const r of records)for(const node of r.removedNodes)if(node.nodeType===1)for(const card of [node,...node.querySelectorAll('.rel-item,.wl-card,.hs-stream-media')]){deckFactsObserver.unobserve(card);deckFactsObserved.delete(card);}}).observe(root,{childList:true,subtree:true});
  }
  for(const id of ['relatedList','wlList'])deckVideoFactsWatch(document.getElementById(id));
  function deckVideoFactsFetch(url) {
    // Resume cards fetch missing facts through the existing bounded read queue.
    // Errors leave the playable card intact; retries are limited to once per five minutes.
    let p;
    try { p = parseUrl(url); } catch (e) { return; }
    if (!p || !['youtube','kick-vod','twitch-vod'].includes(p.kind)) return;
    const key = deckVinfoKey(url), v = deckVinfoGet(url);
    if (v.channel && (v.pubMs || v.pubText) && v.durSec && (p.kind==='youtube'||v.thumb) || deckFactsPending.has(key) || Date.now() - (deckFactsAttempts.get(key) || 0) < 300000) return;
    deckFactsAttempts.set(key,Date.now());
    if (deckFactsAttempts.size > 100) deckFactsAttempts.delete(deckFactsAttempts.keys().next().value);
    const request = p.kind === 'youtube' ? deckVinfoFetch(url,{facts:true}) : deckVinfoSchedule(key,async () => {
      if (p.kind === 'kick-vod' && window.deck?.fetchJson) {
        const r = await window.deck.fetchJson('https://kick.com/api/v1/video/' + encodeURIComponent(p.video));
        if (r?.ok && r.data) deckKickVideoFacts(url,r.data,p.channel);
      } else if (p.kind === 'twitch-vod' && window.deck?.twitchPublic) {
        const r = await window.deck.twitchPublic({op:'info',video:p.video});
        if (r?.ok) deckVinfoSet(url,r.info);
      }
    });
    if (!request) return;
    deckFactsPending.set(key,request);
    Promise.resolve(request).catch(() => {}).finally(() => deckFactsPending.delete(key));
  }

  const deckTipAvatarPending = new Map();
  function deckMediaTipFetch(url,options){
    const p=parseUrl(String(url||''));
    if(p&&DECK_CHANNEL_KINDS[p.kind])return deckChanPrev(url);
    deckVideoFactsFetch(url);
    return deckVinfoFetch(url,options);
  }
  function deckMediaTipAvatarLoad(url) {
    if (!url || avatarCacheGet(url)) return;
    const now=Date.now(),info=deckVinfoGet(url),signature=[info.channelId,info.channelUrl,info.authorUrl,info.avatar].join('|'),last=deckTipAvatarPending.get(url);
    if(last&&last.signature===signature&&now-last.at<60000)return;
    const p=parseUrl(url);if(!p || !/^https?:/i.test(url))return;
    deckTipAvatarPending.set(url,{at:now,signature});
    const channel=info.channelId?'https://www.youtube.com/channel/'+info.channelId:info.channelUrl||info.authorUrl||'';
    const cached=info.avatar || (channel && avatarCacheGet(channel));
    const request=cached?Promise.resolve(cached):info.channelId&&window.deck?.ytChannelAvatar
      ? window.deck.ytChannelAvatar(info.channelId).then(r=>r?.ok?r.url:null)
      : typeof deckAvatarResolve==='function'?deckAvatarResolve(url):Promise.resolve(null);
    Promise.resolve(request).then(img=>{
      if(!img)return;
      avatarCacheSet(url,img);
      window.dispatchEvent(new CustomEvent('deck-media-info',{detail:{urls:[url]}}));
    }).catch(()=>{});
    if(deckTipAvatarPending.size>200)deckTipAvatarPending.delete(deckTipAvatarPending.keys().next().value);
  }
  function deckMediaTipHtml(url, hint, fallbackLabel) {
    const esc = (s) => escHtml(String(s == null ? '' : s));
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:335', e); }
    const kind = (p && p.kind) || '';
    const v = deckVinfoGet(url);
    let av = '';
    try { const a = avatarCacheGet(url) || v.avatar || (v.channelId && avatarCacheGet('https://www.youtube.com/channel/'+v.channelId)); if (a) av = '<img loading="lazy" class="mt-av" alt="" src="' + esc(a) + '">'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:339', e); }
    let label = '';
    try { label = displayTitle({ url, label: (p && p.label) || '' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:341', e); }
    const rows = [];
    if (DECK_CHANNEL_KINDS[kind]) {
      // Channel card: who, live now?, newest upload. The name you saved it
      // under wins; then the Twitch / Kick login; then YouTube's channel
      // title (a raw UC… id is never shown as the name).
      let favName = '';
      try { const fv = (favorites || []).find(x => x.url === url) || (recent || []).find(x => x.url === url); if (fv && fv.label) favName = fv.label; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:348', e); }
      const strip = (x) => String(x || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '');
      const isId = (x) => /^UC[\w-]{10,}/.test(strip(x));
      const cands = [favName, kind === 'twitch' || kind === 'kick' ? (p && p.channel) : '', v.channel, p && p.handle ? '@' + p.handle : '', label];
      const name = strip(cands.find(x => x && !isId(x)) || cands.find(Boolean) || url);
      const platName = kind === 'youtube-channel' ? 'YouTube' : kind.charAt(0).toUpperCase() + kind.slice(1);
      let prev = null;
      try { prev = deckChanPrevSync(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:355', e); }
      if (prev && prev.banner) rows.push('<img loading="lazy" class="mt-ban" alt="" src="' + esc(prev.banner) + '">');
      rows.push('<div class="mt-chan mt-chan-big">' + av + '<span>' + esc(name) + '</span><em>' + deckPlatSvg(kind) + esc(platName) + '</em></div>');
      if (prev && prev.subs != null) {
        let subsTxt = '';
        try { subsTxt = deckCompactViewers(prev.subs) + ' ' + (prev.subsLabel || ''); } catch (e) { subsTxt = String(prev.subs); }
        rows.push('<div class="mt-line mt-subs">' + esc(subsTxt) + '</div>');
      }
      let st = '';
      try { st = liveStatus[url]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:364', e); }
      let lm = null;
      try { lm = liveMeta[url]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:366', e); }
      const freshLive=typeof v.live==='boolean'&&Date.now()-(v.liveAt||0)<90000;
      const isLive = freshLive?v.live:st === 'on';
      if (isLive) rows.push('<div class="mt-line mt-live">🔴 LIVE' + (lm && lm.viewers != null ? ' · <span data-vv-url="' + esc(url) + '" data-vv-fmt="full">' + esc(Number(lm.viewers).toLocaleString()) + ' watching</span>' : '') + (lm && lm.game ? ' · ' + esc(lm.game) : '') + '</div>');
      else if (freshLive&&v.live===false||st === 'off') rows.push('<div class="mt-line">Offline</div>');
      // Live stream row first (when live): plays the live stream itself,
      // alongside the latest VODs — same click / drag / right-click as rows.
      let liveRow = null;
      if (isLive) {
        try {
          const pl = (prev && prev.live) || {};
          const liveUrl = pl.url || url;
          const bits = [];
          const vv = pl.viewers != null ? pl.viewers : (lm && lm.viewers);
          if (vv != null) { try { bits.push(deckCompactViewers(vv) + ' watching'); } catch (e) { bits.push(String(vv)); } }
          const gm = pl.game || (lm && lm.game);
          if (gm) bits.push(gm);
          liveRow = { url: liveUrl, title: pl.title || (typeof deckLiveTitle === 'function' && deckLiveTitle(url)) || (name + ' — live now'), thumb: pl.thumb || (typeof deckLiveThumb === 'function' ? deckLiveThumb(url) : '') || '', bits: bits.join(' · ') };
        } catch (e) { liveRow = null; }
      }
      try {
        const up = deckUploads[url];
        const nv = deckUploadsNew(url);
        const plast = (prev && prev.latest && prev.latest.length) ? prev.latest.slice(0, liveRow ? 2 : 3) : null;
        const last = plast ? null : (up && up.videos && up.videos.slice().sort((a, b) => b.ts - a.ts)[0]);
        if (last) rows.push('<div class="mt-line">Latest upload: ' + esc(last.title) + ' · ' + esc(deckAgo(last.ts)) + '</div>');
        if (nv.length) rows.push('<div class="mt-line mt-new">' + nv.length + ' new (last 7 days, under 5% watched)</div>');
        if (plast || liveRow) rows.push('<div class="mt-latest">' + (liveRow ? '<div class="mt-li mt-liverow" data-drag-url="' + esc(liveRow.url || '') + '">' + (liveRow.thumb ? '<img loading="lazy" alt="" src="' + esc(liveRow.thumb) + '">' : '') + '<span><b>🔴 ' + esc(liveRow.title || 'Live now') + '</b><em>' + esc(liveRow.bits || 'Live now') + '</em></span></div>' : '') + (plast || []).map(function(v) {
          const bits = [];
          try { if (v.dur) bits.push(fmtTime(v.dur)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:394', e); }
          try { if (v.views != null) bits.push(deckCompactViewers(v.views) + ' views'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:395', e); }
          try { const ag = v.ago || (v.ts ? deckAgo(v.ts) : ''); if (ag) bits.push(ag); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:396', e); }
          return '<div class="mt-li" data-drag-url="' + esc(v.url || '') + '">' + (v.thumb ? '<img loading="lazy" alt="" src="' + esc(v.thumb) + '">' : '') + '<span><b>' + esc(v.title || '') + '</b><em>' + esc(bits.join(', ')) + '</em></span></div>';
        }).join('') + '</div>');
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:399', e); }
    } else {
      let thumb = v.thumb || '';
      try { if(!thumb)thumb = deckTipThumb(url) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:402', e); }
      if (thumb) {
        let bar = '';
        try { if (typeof rydBar === 'function') bar = rydBar(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:405', e); }
        rows.push(bar
          ? '<span class="ryd-wrap mt-thumbwrap"><img loading="lazy" class="mt-thumb" alt="" src="' + esc(thumb) + '">' + bar + '</span>'
          : '<img loading="lazy" class="mt-thumb" alt="" src="' + esc(thumb) + '">');
      }
      rows.push('<div class="mt-title">' + esc(v.title || fallbackLabel || label || deckShortUrl(url)) + '</div>');
      let chan = v.channel || (p && p.channel) || '';
      const plat = deckPlatOf(url);
      if (chan || av || plat) rows.push('<div class="mt-chan">' + av + '<span>' + esc(chan || '…') + '</span>' + (plat ? '<em>' + deckPlatSvg(plat) + esc(plat === 'youtube' ? 'YouTube' : plat === 'twitch' ? 'Twitch' : 'Kick') + '</em>' : '') + '</div>');
      const meta = [];
      const streamed = kind === 'twitch-vod' || kind === 'kick-vod' || v.pastLive === 1;
      if (v.pastLive === 1 && kind === 'youtube') rows.push('<div class="mt-line mt-kind">Past live stream (auto-saved VOD)</div>');
      let dur = v.durSec || 0;
      let w = null, r = null;
      try { w = deckWatchInfo(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:419', e); }
      try { r = getResume(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:420', e); }
      if (!dur && w && w.dur) dur = w.dur;
      // Live now: concurrent viewers (slot stats / live checks); else total views.
      let live = null;
      try { if (v.live === true) live = deckCountValue(v.viewers); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:424', e); }
      try { const vs = deckViewStats[url]; if (vs && vs.live && vs.viewers != null) live = vs.viewers; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:425', e); }
      try { if (live == null && liveStatus[url] === 'on' && liveMeta[url] && liveMeta[url].viewers != null) live = liveMeta[url].viewers; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:426', e); }
      if (live != null || v.live === true) rows.push('<div class="mt-line mt-live">● LIVE' + (live != null ? ' · <span data-vv-url="' + esc(url) + '" data-vv-fmt="watching">' + esc(deckCompactViewers(live)) + ' watching</span>' : '') + '</div>');
      else {
        const views = v.views;
        try { if (typeof deckMetaLine === 'function') meta.push.apply(meta, deckMetaLine({ views, dateMs: v.pubMs, dateText: v.pubText, streamed, durSec: dur })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:430', e); }
        if (!meta.length && views != null) meta.push(deckCompactViewers(views) + ' views');
      }
      if (meta.length) rows.push('<div class="mt-line mt-facts">' + meta.map((x, i, a) => '<span>' + esc(x) + (i < a.length - 1 ? '<i class="mt-sep"> · </i>' : '') + '</span>').join('') + '</div>');
      try { if (typeof rydTag === 'function') { const tag = rydTag(url); if (tag) rows.push('<div class="mt-line">' + tag + '</div>'); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:434', e); }
      if (w && w.done) {
        rows.push('<div class="mt-watch done">✓ Watched to the end · ' + esc(deckAgo(w.last)) + '</div>');
      } else if (w || r) {
        const at = (r && r.t) || (w && w.max) || 0;
        const pct = dur ? Math.max(0, Math.min(100, Math.round(at / dur * 100))) : (w && w.pct);
        const bits = ['Watched ' + (pct != null ? pct + '%' : 'partly')];
        if (at >= 10) bits.push('stopped at ' + fmtTime(at));
        if (dur && at) bits.push(fmtTime(Math.max(0, dur - at)) + ' left');
        const when = (w && w.last) || (r && r.ts);
        if (when) bits.push(deckAgo(when));
        rows.push('<div class="mt-watch mt-facts">' + bits.map((x, i, a) => '<span>' + esc(x) + (i < a.length - 1 ? '<i class="mt-sep"> · </i>' : '') + '</span>').join('') + '</div>' +
          (pct != null ? '<div class="mt-bar"><i style="width:' + pct + '%"></i></div>' : ''));
      } else if (kind === 'youtube' || kind === 'twitch-vod' || kind === 'kick-vod') {
        rows.push('<div class="mt-line mt-dim">Not watched yet</div>');
      }
      if (w || r) rows.push(deckWatchDatesHtml(w || { last: r.ts }));
    }
    if (hint) rows.push('<div class="mt-hint">' + esc(hint) + '</div>');
    return rows.join('');
  }

  // ——— Drag anything into the media queue ———
  // Cards and rows with data-drag-url drag their URL (thumbnails no longer
  // drag the image instead). The queue takes: library items, Up Next rows,
  // slots (what that slot is playing), links / thumbnails from a browser,
  // several links at once, and local media files.
  document.addEventListener('dragstart', (e) => {
    try {
      const el = e.target && e.target.closest ? e.target.closest('[data-drag-url]') : null;
      if (!el) return;
      const u = el.getAttribute('data-drag-url');
      if (!u) return;
      const dt = e.dataTransfer;
      try { dt.clearData(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:468', err); }
      dt.setData('application/x-deck-url', u);
      dt.setData('text/uri-list', u);
      dt.setData('text/plain', u);
      dt.effectAllowed = 'copyMove';
      document.body.classList.add('deck-dragging');
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:474', err); }
  }, true);
  const deckObserveDraggables = () => {
    try { document.querySelectorAll('[data-drag-url]:not([draggable="true"])').forEach(el => { el.draggable = true; el.querySelectorAll('img').forEach(im => { im.draggable = false; }); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:477', e); }
  };

  // A dropped/entered string → media URLs Deck can play.
  function deckUrlsFromText(txt) {
    const out = [];
    String(txt || '').split(/\s+|(?=https?:\/\/)/i).forEach(s => {
      s = s.trim().replace(/^[<("']+|[>)"',]+$/g, '');
      if (!/^https?:\/\//i.test(s)) return;
      const th = s.match(/i\d?\.ytimg\.com\/(?:vi|vi_webp)\/([A-Za-z0-9_-]{11})\//);   // a YouTube thumbnail
      if (th) s = 'https://www.youtube.com/watch?v=' + th[1];
      let ok = false;
      try { ok = !!parseUrl(s); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:489', e); }
      if (ok && out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }
  function deckSlotNowUrl(i) {
    const s = slots[i];
    if (!s) return '';
    return s.url || '';
  }
  function deckBestLabel(url, fallback) {
    const v = deckVinfoGet(url);
    let t = v.title || '';
    if (!t) { try { t = displayTitle({ url, label: fallback || '' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:502', e); } }
    return t || fallback || url;
  }
  function deckQueueLabel(item) {
    try {
      const p = parseUrl(item.url);
      if (p && (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube-channel')) {
        const label = String(item.label || '').trim();
        if (label && !deckRawName(label, p.kind) && !/^(YouTube|Twitch|Kick) channel$/.test(label)) return label;
        return deckChannelNoticeIdentity(item.url).name;
      }
      return deckFriendlyLabel(item.url, item.label || '');
    } catch (e) { return String(item.label || item.url || ''); }
  }
  // Channel queue links resolve to watch/VOD URLs at playback. Match their
  // retained channel parse/owner so Next and preload recognize the item.
  function deckQueueItemMatchesSlot(item, slot) {
    if (!item || !slot || !item.url || !slot.url) return false;
    try {
      if (deckCanonUrl(item.url) === deckCanonUrl(slot.url)) return true;
      const s = slot.parsed || parseUrl(slot.url);
      if (item.blobUrl && s && s.blobUrl === item.blobUrl) return true;
      const p = parseUrl(item.url);
      if (!p || !s) return false;
      if (item.id && s.id === item.id && String(p.kind).split('-')[0] === String(s.kind).split('-')[0]) return true;
      if (p.kind === 'youtube-channel' && /^youtube/.test(s.kind)) {
        if (p.channelId && s.channelId === p.channelId) return true;
        return ['handle', 'legacy'].some(key => p[key] && s[key] && String(p[key]).toLowerCase() === String(s[key]).toLowerCase());
      }
      if (p.kind === 'twitch' && s.kind === 'twitch-vod') {
        const owner = s.channel || deckVodChannel[String(s.video)];
        return !!(p.channel && owner && String(p.channel).toLowerCase() === String(owner).toLowerCase());
      }
      if (p.kind === 'kick' && s.kind === 'kick-vod') return !!(p.channel && s.channel && String(p.channel).toLowerCase() === String(s.channel).toLowerCase());
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:536', e); }
    return false;
  }
  // Add one item; returns 'added' | 'dup' | 'bad'.
  function deckQueueAddItem(url, label, extra) {
    if (!url) return 'bad';
    let p = null;
    try { p = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:543', e); }
    const local = extra && extra.blobUrl;
    if (!p && !local) return 'bad';
    try { if (!local && deckInQueue(url) >= 0) return 'dup'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:546', e); }
    // A deliberate add lifts an earlier "removed from the queue" block.
    try { if (typeof deckSmartFillAllowItems === 'function') deckSmartFillAllowItems([url]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:auto-allow', e); }
    const isChannel = !!(p && (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube-channel'));
    let channelName = '';
    try { if (isChannel) channelName = deckChannelNoticeIdentity(url).name; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:549', e); }
    const best = local ? (label || url) : channelName || deckBestLabel(url, label || (p && p.label));
    let finalLabel = (!local && best === url && p && p.label) ? p.label : best;
    try { if (!local && !isChannel && typeof deckFriendlyLabel === 'function') finalLabel = deckFriendlyLabel(url, finalLabel); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:552', e); }
    const item = Object.assign({ url, label: finalLabel, kind: (p && p.kind) || (extra && extra.kind) || 'url', id: p && p.id }, extra || {});
    if (p && p.kind === 'spotify' && p.type === 'track') item.spUri = 'spotify:track:' + p.id;
    try { if (!local && typeof deckIsWatched === 'function' && deckIsWatched(url)) item.keepWatchedAt = Date.now(); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    ytQueue.push(item);
    try { if (!local && typeof deckPreconvertLocal === 'function') deckPreconvertLocal(url); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    // Title not known yet (dropped link): fill it in when it arrives.
    // A channel entry follows that channel; don't rename it to a transient
    // broadcast title or resolve a video until the user actually plays it.
    if (!local && !isChannel && !deckVinfoGet(url).title) {
      try {
        const f = deckVinfoFetch(url);
        if (f) f.then(() => {
          const t = deckVinfoGet(url).title;
          if (t && ytQueue.indexOf(item) >= 0 && item.label !== t) { item.label = t; saveQueue(); renderQueue(); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:566', e); }
    }
    return 'added';
  }
  // Automatic adders (binge mode, feed top-ups, upload watchers) go through
  // this instead of deckQueueAddItem: a video the viewer took out of the queue
  // stays out. Only that video is vetoed; other automatic adds continue.
  function deckQueueAutoAdd(url, label, extra) {
    try {
      if (typeof deckSmartFillExcluded === 'function' && deckSmartFillExcluded(url)) return 'vetoed';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:auto-check', e); }
    return deckQueueAddItem(url, label, extra);
  }
  function deckQueueReport(res, what, opts) {
    const n = res.filter(r => r === 'added').length, d = res.filter(r => r === 'dup').length, b = res.filter(r => r === 'bad').length;
    // Adding never re-opens a queue the viewer deliberately hid. Only the
    // queue's own toggle / handle / menu entry changes its visibility.
    if (n) { saveQueue(); renderQueue(); }
    errorLine.textContent = n
      ? 'Queued ' + (n === 1 && what ? what : n + ' item' + (n === 1 ? '' : 's')) + (d ? ' · ' + d + ' already in the queue' : '') + (b ? ' · ' + b + ' not playable' : '') + '.'
      : (d ? 'Already in the queue.' : 'Nothing playable to queue there.');
  }
  // Remove one item by URL (canonical match). The playing pointer stays on
  // the same item. Detached windows forward to the main window.
  function deckQueueRemoveUrl(url, what) {
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'queue-remove', url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qrm', e); }
      try { deckSecondarySay('Removing from the main queue…'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qrm2', e); }
      return true;
    }
    const at = deckQueueFind(url);
    if (at < 0) { errorLine.textContent = 'Not in the queue.'; return false; }
    let item = null;
    try { item = JSON.parse(JSON.stringify(ytQueue[at])); } catch (e) { item = ytQueue[at] || null; }
    try { deckSmartFillExcludeItems([ytQueue[at]], { aiMemory: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qrm3', e); }
    ytQueue.splice(at, 1);
    if (at < ytQueueIndex) ytQueueIndex--;
    if (ytQueueIndex >= ytQueue.length) ytQueueIndex = Math.max(0, ytQueue.length - 1);
    saveQueue(); renderQueue();
    const text = 'Removed ' + (what ? what + ' ' : '') + 'from the Media queue.';
    // The notice names the video, so it also shows it: channel portrait with
    // its platform badge and the video's own artwork.
    let identity = null;
    try { identity = (typeof deckToastMediaIdentity === 'function') ? deckToastMediaIdentity(url, item) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qrm-identity', e); }
    // Undo puts the exact item back at its old position and lifts the
    // auto-add exclusion that this removal just recorded.
    const undo = () => {
      try {
        if (!item) return;
        try { if (typeof deckSmartFillAllowItems === 'function') deckSmartFillAllowItems([item]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:undo-allow', e); }
        if (ytQueue.some(q => q && q.url === item.url)) return;
        const back = Math.max(0, Math.min(at, ytQueue.length));
        ytQueue.splice(back, 0, item);
        if (back <= ytQueueIndex) ytQueueIndex++;
        if (ytQueueIndex < 0) ytQueueIndex = 0;
        if (ytQueueIndex >= ytQueue.length) ytQueueIndex = Math.max(0, ytQueue.length - 1);
        const restoring = (typeof UNDO !== 'undefined') ? UNDO.restoring : false;
        if (typeof UNDO !== 'undefined') UNDO.restoring = true;
        try { saveQueue(); renderQueue(); } finally { if (typeof UNDO !== 'undefined') UNDO.restoring = restoring; }
        errorLine.textContent = 'Queue item restored.';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:undo', e); }
    };
    try {
      if (identity && typeof undoToast === 'function') undoToast(text, undo, undefined, identity);
      else if (typeof undoToast === 'function') undoToast(text, undo);
      else if (typeof deckToast === 'function') deckToast(text, 'info', Object.assign({}, identity || {}, { action: { label: 'Undo', run: undo } }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qrm-toast', e); }
    try { errorLine.textContent = text; } catch (e) { /* status line is optional */ }
    return true;
  }
  // Add when absent, remove when present. Returns 'added' | 'removed' | …
  function deckQueueToggle(url, label) {
    let name = String(label || '');
    try { if (typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(url, name || url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qtg', e); }
    const what = name && name !== url ? '“' + String(name).slice(0, 50) + '”' : '';
    if (deckInQueue(url) >= 0) return deckQueueRemoveUrl(url, what) ? 'removed' : 'missing';
    const r = deckQueueAddItem(url, label || '');
    deckQueueReport([r], what);
    return r;
  }
  // Every "＋" add button tagged data-q-btn="<url>" shows ✓ while its item is
  // in the Media library or Media queue, and opens a two-option popover to add
  // or remove from Media library and/or Media queue without closing on click.
  let deckAddMenuEl = null;
  let deckAddMenuCtx = null;
  let deckAddMenuObs = null;
  let deckAddMenuPoll = 0;
  const DECK_ADD_PARENT_SEL = '.slot-popup, .more-menu, .deck-ctx-menu, .modal-backdrop, .palette-backdrop, #vodBrowser, .deck-copy-menu, .pl-menu, .sp-menu, .tg-menu, .setx-pop, .dm-chap-pop, .slot-more-menu, .queue-tools-pop';
  function deckAddMenuAnchorVisible(anchor) {
    if (!anchor || !anchor.isConnected) return false;
    try {
      const parent = anchor.closest(DECK_ADD_PARENT_SEL);
      if (parent) {
        if (!parent.isConnected || parent.hidden) return false;
        if (parent.matches('.more-menu, .modal-backdrop, .palette-backdrop') && !parent.classList.contains('open')) return false;
        const pcs = getComputedStyle(parent);
        if (pcs.display === 'none' || pcs.visibility === 'hidden' || parseFloat(pcs.opacity) < 0.05) return false;
      }
      const cs = getComputedStyle(anchor);
      if (anchor.hidden || cs.display === 'none') return false;
      if (anchor.offsetParent === null && cs.position !== 'fixed') return false;
      const r = anchor.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return false;
      return true;
    } catch (_e) {
      return false;
    }
  }
  function deckAddMenuStopWatch() {
    if (deckAddMenuObs) { try { deckAddMenuObs.disconnect(); } catch (_e) {} deckAddMenuObs = null; }
    if (deckAddMenuPoll) { clearInterval(deckAddMenuPoll); deckAddMenuPoll = 0; }
  }
  function deckAddMenuWatch(anchor) {
    deckAddMenuStopWatch();
    if (!anchor) return;
    const check = () => {
      if (!deckAddMenuCtx || !deckAddMenuEl || deckAddMenuEl.hidden) { deckAddMenuStopWatch(); return; }
      if (!deckAddMenuAnchorVisible(deckAddMenuCtx.anchor)) deckAddMenuClose();
    };
    try {
      const parent = anchor.closest(DECK_ADD_PARENT_SEL);
      const obs = new MutationObserver(check);
      if (parent) {
        obs.observe(parent, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        if (parent.parentNode) obs.observe(parent.parentNode, { childList: true });
      }
      if (anchor.parentNode && anchor.parentNode !== parent) {
        obs.observe(anchor.parentNode, { childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
      }
      deckAddMenuObs = obs;
    } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    deckAddMenuPoll = setInterval(check, 180);
  }
  function deckAddMenuClose() {
    deckAddMenuStopWatch();
    if (!deckAddMenuEl) return;
    deckAddMenuEl.classList.remove('open');
    deckAddMenuEl.hidden = true;
    if (deckAddMenuCtx?.anchor) {
      deckAddMenuCtx.anchor.setAttribute('aria-expanded', 'false');
      deckAddMenuCtx.anchor.classList.remove('deck-add-open');
    }
    deckAddMenuCtx = null;
  }
  try { if (window.__deck25) Object.assign(window.__deck25, { addMenuOpen: (a, u, l, o) => deckAddMenuOpen(a, u, l, o), addMenuClose: () => deckAddMenuClose() }); } catch (_e) {}
  function deckAddMenuSets() {
    const canon = (u) => {
      const s = String(u || '').trim();
      if (!s) return '';
      try { if (typeof deckCanonUrl === 'function') return deckCanonUrl(s) || s; } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
      return s;
    };
    const libSet = new Set();
    try {
      if (Array.isArray(ytQueue)) {
        for (let i = 0; i < ytQueue.length; i++) {
          const u = ytQueue[i] && ytQueue[i].url;
          if (u) libSet.add(canon(u));
        }
      }
    } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    const pqSet = new Set();
    try {
      const pq = window.DeckPlayQueue;
      const items = pq && typeof pq.state === 'function' ? pq.state().items : null;
      if (Array.isArray(items)) {
        for (let i = 0; i < items.length; i++) {
          const u = items[i] && items[i].url;
          if (u) pqSet.add(canon(u));
        }
      }
    } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    return { canon, libSet, pqSet };
  }
  function deckAddMenuPaint() {
    if (!deckAddMenuEl || !deckAddMenuCtx) return;
    const libBtn = deckAddMenuEl.querySelector('[data-add-dest="library"]');
    const pqBtn = deckAddMenuEl.querySelector('[data-add-dest="queue"]');
    const { canon, libSet, pqSet } = deckAddMenuSets();
    if (deckAddMenuCtx.mode === 'many') {
      const { entries, opts, doneLib, donePq } = deckAddMenuCtx;
      const n = entries ? entries.length : 0;
      const inLibN = n > 0 ? entries.filter(it => libSet.has(canon(it.url))).length : 0;
      const inPqN = n > 0 ? entries.filter(it => pqSet.has(canon(it.url))).length : 0;
      const allLib = n > 0 ? (inLibN === n) : !!doneLib;
      const allPq = n > 0 ? (inPqN === n) : !!donePq;
      const libText = opts?.libLabel || (n > 0
        ? (allLib ? 'In Media library (' + n + ')' : (inLibN > 0 ? 'Add to Media library (' + inLibN + '/' + n + ')' : 'Add ' + n + ' to Media library'))
        : 'Add to Media library');
      const pqText = opts?.pqLabel || (n > 0
        ? (allPq ? 'In Media queue (' + n + ')' : (inPqN > 0 ? 'Add to Media queue (' + inPqN + '/' + n + ')' : 'Add ' + n + ' to Media queue'))
        : 'Add to Media queue');
      if (libBtn) {
        libBtn.classList.toggle('on', allLib);
        libBtn.setAttribute('aria-pressed', allLib ? 'true' : 'false');
        libBtn.querySelector('.am-mark').textContent = allLib ? '✓' : '＋';
        libBtn.querySelector('.am-label').textContent = allLib && opts?.libDoneLabel ? opts.libDoneLabel : libText;
      }
      if (pqBtn) {
        pqBtn.classList.toggle('on', allPq);
        pqBtn.setAttribute('aria-pressed', allPq ? 'true' : 'false');
        pqBtn.querySelector('.am-mark').textContent = allPq ? '✓' : '＋';
        pqBtn.querySelector('.am-label').textContent = allPq && opts?.pqDoneLabel ? opts.pqDoneLabel : pqText;
      }
      return;
    }
    const { url } = deckAddMenuCtx;
    const cu = canon(url);
    const inLib = libSet.has(cu);
    const inPq = pqSet.has(cu);
    if (libBtn) {
      libBtn.classList.toggle('on', inLib);
      libBtn.setAttribute('aria-pressed', inLib ? 'true' : 'false');
      libBtn.querySelector('.am-mark').textContent = inLib ? '✓' : '＋';
      libBtn.querySelector('.am-label').textContent = inLib ? 'In Media library' : 'Add to Media library';
    }
    if (pqBtn) {
      pqBtn.classList.toggle('on', inPq);
      pqBtn.setAttribute('aria-pressed', inPq ? 'true' : 'false');
      pqBtn.querySelector('.am-mark').textContent = inPq ? '✓' : '＋';
      pqBtn.querySelector('.am-label').textContent = inPq ? 'In Media queue' : 'Add to Media queue';
    }
  }
  function deckAddMenuPlace(anchor) {
    if (!deckAddMenuEl || !anchor || !anchor.isConnected) return;
    const r = anchor.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) { deckAddMenuClose(); return; }
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
      deckAddMenuClose();
      return;
    }
    const mw = deckAddMenuEl.offsetWidth || 196;
    const mh = deckAddMenuEl.offsetHeight || 86;
    const gap = 4;
    let left;
    if (r.right + gap + mw <= window.innerWidth - 8) {
      left = r.right + gap;
    } else if (r.left - gap - mw >= 8) {
      left = r.left - gap - mw;
    } else {
      left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw));
    }
    const top = Math.max(8, Math.min(window.innerHeight - mh - 8, r.top));
    deckAddMenuEl.style.left = Math.round(left) + 'px';
    deckAddMenuEl.style.top = Math.round(top) + 'px';
  }
  function deckAddMenuEnsure() {
    if (deckAddMenuEl) return deckAddMenuEl;
    const el = document.createElement('div');
    el.id = 'deckAddMenu';
    el.className = 'deck-add-menu';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Add video destination');
    el.setAttribute('data-no-tooltip', '');
    el.hidden = true;
    el.innerHTML =
      '<button type="button" class="am-opt" data-add-dest="library"><span class="am-mark" aria-hidden="true">＋</span><span class="am-label">Add to Media library</span></button>' +
      '<button type="button" class="am-opt" data-add-dest="queue"><span class="am-mark" aria-hidden="true">＋</span><span class="am-label">Add to Media queue</span></button>';
    el.addEventListener('keydown', (e) => {
      const opts = Array.from(el.querySelectorAll('button[data-add-dest]'));
      if (!opts.length) return;
      const cur = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        opts[(cur + 1 + opts.length) % opts.length].focus({ preventScroll: true });
      } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
        e.preventDefault();
        opts[(cur - 1 + opts.length) % opts.length].focus({ preventScroll: true });
      } else if (e.key === 'Home') {
        e.preventDefault();
        opts[0].focus({ preventScroll: true });
      } else if (e.key === 'End') {
        e.preventDefault();
        opts[opts.length - 1].focus({ preventScroll: true });
      }
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('button[data-add-dest]');
      if (!btn || !deckAddMenuCtx) return;
      const dest = btn.dataset.addDest;
      if (deckAddMenuCtx.mode === 'many') {
        const { entries, opts } = deckAddMenuCtx;
        const { canon, libSet, pqSet } = deckAddMenuSets();
        const n = entries ? entries.length : 0;
        if (dest === 'library') {
          if (typeof opts?.onLibrary === 'function') {
            if (opts?.onBeforeAdd) opts.onBeforeAdd(entries, 'library');
            opts.onLibrary(entries);
            deckAddMenuCtx.doneLib = true;
          } else if (n > 0) {
            const allIn = entries.every(it => libSet.has(canon(it.url)));
            if (allIn) {
              let removed = 0;
              entries.forEach(it => {
                const idx = deckInQueue(it.url);
                if (idx >= 0) { ytQueue.splice(idx, 1); removed++; }
              });
              if (removed) {
                try { saveQueue(); renderQueue(); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
                const msg = 'Removed ' + removed + (removed === 1 ? ' item' : ' items') + ' from Media library.';
                try { if (typeof deckToast === 'function') deckToast(msg); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
                try { errorLine.textContent = msg; } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
              }
              deckAddMenuCtx.doneLib = false;
            } else {
              if (opts?.onBeforeAdd) opts.onBeforeAdd(entries, 'library');
              const res = entries.map(it => deckQueueAddItem(it.url, it.label || ''));
              deckQueueReport(res, opts?.what || '');
              deckAddMenuCtx.doneLib = res.every(r => r === 'added' || r === 'dup');
            }
          }
        } else if (dest === 'queue') {
          if (typeof opts?.onQueue === 'function') {
            if (opts?.onBeforeAdd) opts.onBeforeAdd(entries, 'queue');
            opts.onQueue(entries);
            deckAddMenuCtx.donePq = true;
          } else if (n > 0 && window.DeckPlayQueue) {
            const allIn = entries.every(it => pqSet.has(canon(it.url)));
            if (allIn && typeof window.DeckPlayQueue.remove === 'function') {
              let removed = 0;
              entries.forEach(it => { if (window.DeckPlayQueue.remove(it.url, { silent: true })) removed++; });
              if (removed) {
                const msg = 'Removed ' + removed + (removed === 1 ? ' item' : ' items') + ' from Media queue.';
                try { if (typeof deckToast === 'function') deckToast(msg); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
              }
              deckAddMenuCtx.donePq = false;
            } else if (typeof window.DeckPlayQueue.addMany === 'function') {
              if (opts?.onBeforeAdd) opts.onBeforeAdd(entries, 'queue');
              window.DeckPlayQueue.addMany(entries, opts?.pqOpts);
              const after = deckAddMenuSets().pqSet;
              deckAddMenuCtx.donePq = entries.every(it => after.has(canon(it.url)));
            }
          }
        }
        deckAddMenuPaint();
        deckQueueBtnSync();
        return;
      }
      const { url, label, opts } = deckAddMenuCtx;
      const resolvedLabel = typeof label === 'function' ? label() : label;
      if (dest === 'library') {
        if (opts?.onBeforeAdd) opts.onBeforeAdd(url, resolvedLabel, 'library');
        deckQueueToggle(url, resolvedLabel);
      } else if (dest === 'queue' && window.DeckPlayQueue) {
        if (window.DeckPlayQueue.has(url)) window.DeckPlayQueue.remove(url);
        else {
          if (opts?.onBeforeAdd) opts.onBeforeAdd(url, resolvedLabel, 'queue');
          window.DeckPlayQueue.add(url, resolvedLabel);
        }
      }
      deckAddMenuPaint();
      deckQueueBtnSync();
    });
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('mousedown', (e) => e.stopPropagation());
    document.body.appendChild(el);
    try {
      if (getComputedStyle(el).position !== 'fixed') {
        el.style.position = 'fixed';
        el.style.zIndex = '99999';
      }
    } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    document.addEventListener('pointerdown', (e) => {
      if (!deckAddMenuCtx || deckAddMenuEl.hidden) return;
      if (deckAddMenuEl.contains(e.target) || (deckAddMenuCtx.anchor && deckAddMenuCtx.anchor.contains(e.target))) return;
      deckAddMenuClose();
    }, true);
    document.addEventListener('scroll', (e) => {
      if (!deckAddMenuCtx || deckAddMenuEl.hidden) return;
      if (deckAddMenuEl.contains(e.target)) return;
      if (deckAddMenuCtx.anchor) deckAddMenuPlace(deckAddMenuCtx.anchor);
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && deckAddMenuCtx && !deckAddMenuEl.hidden) {
        e.preventDefault();
        e.stopPropagation();
        const back = deckAddMenuCtx.anchor;
        deckAddMenuClose();
        try { if (back && back.isConnected) back.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
      }
    }, true);
    window.addEventListener('resize', () => { if (deckAddMenuCtx?.anchor) deckAddMenuPlace(deckAddMenuCtx.anchor); });
    window.addEventListener('blur', () => { if (deckAddMenuCtx && !deckAddMenuEl.hidden) deckAddMenuClose(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && deckAddMenuCtx && !deckAddMenuEl.hidden) deckAddMenuClose(); });
    deckAddMenuEl = el;
    return el;
  }
  function deckAddMenuOpen(anchor, url, label, opts) {
    if (!anchor || !url) return;
    const el = deckAddMenuEnsure();
    if (deckAddMenuCtx && deckAddMenuCtx.anchor === anchor && !el.hidden) {
      deckAddMenuClose();
      return;
    }
    if (deckAddMenuCtx?.anchor) {
      deckAddMenuCtx.anchor.setAttribute('aria-expanded', 'false');
      deckAddMenuCtx.anchor.classList.remove('deck-add-open');
    }
    try { document.dispatchEvent(new Event('deck-hide-tooltip')); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    deckAddMenuCtx = { mode: 'single', anchor, url, label, opts: opts || null };
    anchor.setAttribute('aria-expanded', 'true');
    anchor.classList.add('deck-add-open');
    deckAddMenuPaint();
    el.hidden = false;
    el.classList.add('open');
    deckAddMenuPlace(anchor);
    deckAddMenuWatch(anchor);
    try { const first = el.querySelector('button[data-add-dest]'); if (first) first.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
  }
  function deckAddManyMenuOpen(anchor, entriesOrFn, opts) {
    if (!anchor) return;
    const el = deckAddMenuEnsure();
    if (deckAddMenuCtx && deckAddMenuCtx.anchor === anchor && !el.hidden) {
      deckAddMenuClose();
      return;
    }
    const raw = typeof entriesOrFn === 'function' ? entriesOrFn() : entriesOrFn;
    const seen = new Set();
    const { canon } = deckAddMenuSets();
    const entries = Array.isArray(raw) ? raw.filter(it => {
      if (!it || !it.url) return false;
      const k = canon(it.url);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).map(it => ({ url: it.url, label: it.label || it.title || '' })) : [];
    if (!entries.length && !(opts && (opts.onLibrary || opts.onQueue))) {
      if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = (opts && opts.emptyText) || 'Nothing to add.';
      return;
    }
    if (deckAddMenuCtx?.anchor) {
      deckAddMenuCtx.anchor.setAttribute('aria-expanded', 'false');
      deckAddMenuCtx.anchor.classList.remove('deck-add-open');
    }
    try { document.dispatchEvent(new Event('deck-hide-tooltip')); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
    deckAddMenuCtx = { mode: 'many', anchor, entries, opts: opts || null, doneLib: false, donePq: false };
    anchor.setAttribute('aria-expanded', 'true');
    anchor.classList.add('deck-add-open');
    deckAddMenuPaint();
    el.hidden = false;
    el.classList.add('open');
    deckAddMenuPlace(anchor);
    deckAddMenuWatch(anchor);
    try { const first = el.querySelector('button[data-add-dest]'); if (first) first.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
  }
  function deckQueueBtnPaint(b, sets) {
    const url = b.getAttribute('data-q-btn');
    let inLib = false, inPq = false;
    if (sets) {
      const cu = sets.canon(url);
      inLib = sets.libSet.has(cu);
      inPq = sets.pqSet.has(cu);
    } else {
      inLib = deckInQueue(url) >= 0;
      inPq = !!(window.DeckPlayQueue && typeof window.DeckPlayQueue.has === 'function' && window.DeckPlayQueue.has(url));
    }
    const on = inLib || inPq;
    b.classList.toggle('in-queue', on);
    const wantMark = on ? '✓' : '＋';
    const mark = b.querySelector('.q-mark');
    if (mark) { if (mark.textContent !== wantMark) mark.textContent = wantMark; }
    else if (!b.querySelector('svg:not(.dk-action-icon), img')) { if (b.textContent !== wantMark) b.textContent = wantMark; }
    const wantState = on ? 'on' : 'off';
    if (b.dataset.qState !== wantState) b.dataset.qState = wantState;
    b.title = inLib && inPq
      ? 'In Media library & Media queue — click to manage'
      : inLib
        ? 'In Media library — click to add to Media queue or remove'
        : inPq
          ? 'In Media queue — click to add to Media library or remove'
          : 'Add to Media library or Media queue';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function deckQueueBtnSync(root) {
    try {
      const sets = deckAddMenuSets();
      (root || document).querySelectorAll('[data-q-btn]').forEach(b => deckQueueBtnPaint(b, sets));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qbs', e); }
    try { if (deckAddMenuCtx && deckAddMenuEl && !deckAddMenuEl.hidden) deckAddMenuPaint(); } catch (_e) { deckDebugCatch('36-media-tips-drag-queue', _e); }
  }
  function deckQueueBtnBind(b, url, label) {
    if (!b || !url) return b;
    b.setAttribute('data-q-btn', url);
    b.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); deckAddMenuOpen(b, url, label); });
    try { deckQueueBtnPaint(b); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qbb', e); }
    return b;
  }
  try { deckHookAfter('renderQueue', '36-queue-btn-sync', () => { deckQueueBtnSync(); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qbh', e); }
  window.addEventListener('deck-play-queue-changed', () => { deckQueueBtnSync(); });
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      queueToggle: (u, l) => deckQueueToggle(u, l),
      queueAutoAdd: (u, l) => deckQueueAutoAdd(u, l),
      qaQueueAdd: (u, l) => deckQueueAddItem(u, l),
      qaChanPrevSeed: (u, v) => { try { const k = deckChanPrevKey(u); if (!k) return false; deckChanPrevCache.set(k.platform + ':' + k.ref, { at: Date.now(), v }); if (v && v.desc) deckVinfoSet(u, { channel: v.name, channelDesc: v.desc }); return true; } catch (e) { return false; } },
      // QA: a detached ＋ button bound to a URL, appended to <body>.
      qaQueueBtn: (u) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'vb-add qa-qbtn'; document.body.appendChild(b); deckQueueBtnBind(b, u, 'QA'); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:qbqa', e); }
  function deckQueueDrop(e) {
    const dt = e.dataTransfer;
    if (!dt) return;
    const types = Array.from(dt.types || []);
    // Row reordering inside the queue has its own handler.
    if (types.indexOf('application/x-deck-qreorder') >= 0 || types.indexOf('application/x-deck-queue') >= 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    try { document.getElementById('queuePanel').classList.remove('drag-over'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:585', err); }
    const res = [];
    let what = '';
    // Local media files
    const files = Array.from(dt.files || []).filter(f => /^(video|audio)\//.test(f.type) || /\.(mp4|mkv|webm|mov|avi|m4v|mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(f.name));
    files.forEach(f => {
      const fu = deckLocalUrlForFile(f);
      if (fu) { res.push(deckQueueAddItem(fu, f.name)); what = f.name; return; }
      const blob = URL.createObjectURL(f);
      const isVideo = /^video\//.test(f.type) || /\.(mp4|mkv|webm|mov|avi|m4v)$/i.test(f.name);
      res.push(deckQueueAddItem(blob, f.name, { blobUrl: blob, kind: isVideo ? 'local-video' : 'local-audio' }));
      what = f.name;
    });
    if (!files.length && dt.files && dt.files.length) { errorLine.textContent = 'Only video / audio files can be queued.'; return; }
    if (!files.length) {
      // A slot dragged in: queue what it is playing.
      const slotIdx = dt.getData('application/x-deck-slot');
      let urls = [];
      if (slotIdx !== '' && slotIdx != null && isFinite(+slotIdx)) {
        const su = deckSlotNowUrl(+slotIdx);
        if (su) urls = [su];
        else { errorLine.textContent = 'Slot ' + (+slotIdx + 1) + ' is empty.'; return; }
      } else {
        const direct = dt.getData('application/x-deck-url') || dt.getData('application/x-deck-fav') || dt.getData('application/x-deck-recent');
        urls = direct ? [direct] : deckUrlsFromText(dt.getData('text/uri-list') + '\n' + dt.getData('text/plain'));
        if (!urls.length) {
          const html = dt.getData('text/html') || '';
          const hrefs = []; html.replace(/(?:href|src)="([^"]+)"/g, (m, h) => { hrefs.push(h.replace(/&amp;/g, '&')); return m; });
          urls = deckUrlsFromText(hrefs.join(' '));
        }
      }
      urls.forEach(u => { res.push(deckQueueAddItem(u, '')); const q = ytQueue[ytQueue.length - 1]; what = (q && q.url === u && q.label) || u; });
      urls.forEach(u => { try { deckVinfoFetch(u); } catch (err) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:617', err); } });
    }
    if (!res.length) { errorLine.textContent = 'Nothing playable to queue there — drop a video, stream, link or media file.'; return; }
    deckQueueReport(res, what ? '"' + String(what).slice(0, 60) + '"' : '');
  }
  try {
    const qp = document.getElementById('queuePanel');
    if (qp) {
      // Capture: runs before the older favorites-only drop handler.
      qp.addEventListener('drop', deckQueueDrop, true);
      qp.addEventListener('dragover', (e) => {
        const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
        if (types.indexOf('application/x-deck-qreorder') >= 0) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:631', err); }
        qp.classList.add('drag-over');
      }, true);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:635', e); }

  // ——— "Add current": what the focused slot is playing, not the URL box ———
  // The slot's URL follows in-player navigation (YouTube end screens, series
  // autoplay), so this is the video actually on screen.
  function deckQueueAddCurrent() {
    const s = slots[activeSlot];
    const typed = (typeof input !== 'undefined' && input && input.value) ? input.value.trim() : '';
    if ((!s || !s.url) && typed) {
      const r = deckQueueAddItem(typed);
      try { deckVinfoFetch(typed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:649', e); }
      deckQueueReport([r], '"' + String(deckBestLabel(typed, typed)).slice(0, 60) + '"');
      return;
    }
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty — play something there first (or drag anything into the queue).'; return; }
    let r;
    if (s.kind === 'local-video' || s.kind === 'local-audio' || (s.parsed && s.parsed.blobUrl)) {
      const blob = (s.parsed && s.parsed.blobUrl) || s.url;
      r = deckQueueAddItem(blob, s.label, { blobUrl: blob, kind: s.kind || (s.parsed && s.parsed.kind) });
    } else {
      r = deckQueueAddItem(s.url, s.label);
      try { deckVinfoFetch(s.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:649', e); }
    }
    deckQueueReport([r], '"' + String(deckBestLabel(s.url, s.label)).slice(0, 60) + '" from slot ' + (activeSlot + 1));
  }
  try {
    const qa = document.getElementById('queueAddBtn');
    if (qa) {
      // Capture + stopImmediatePropagation: replaces the older URL-box handlers.
      qa.addEventListener('click', (e) => { e.stopImmediatePropagation(); e.preventDefault(); deckQueueAddCurrent(); }, true);
      const tip = () => { const s = slots[activeSlot]; qa.title = s && s.url ? 'Queue what slot ' + (activeSlot + 1) + ' is playing: ' + deckBestLabel(s.url, s.label) : 'Queue what the focused slot is playing (slot ' + (activeSlot + 1) + ' is empty)'; qa.removeAttribute('data-tip'); };
      qa.addEventListener('mouseenter', tip, true);
      tip();
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:662', e); }

  // ★ next to the URL box: the focused slot's current media unless the box
  // holds a different link you typed/pasted and have not played.
  const deckLastLoaded = {};
  try {
    const fb = document.getElementById('favAddBtn');
    if (fb) fb.addEventListener('click', (e) => {
      try {
        const s = slots[activeSlot];
        const raw = input.value.trim();
        const typedOther = raw && !slots.some((x, i) => x && (x.url === raw || deckLastLoaded[i] === raw));
        if (typedOther || !s || !s.url || !parseUrl(s.url)) return;   // older handler favorites the box
        e.stopImmediatePropagation(); e.preventDefault();
        const p = parseUrl(s.url);
        const dup = deckFindFavorite(s.url);
        if (dup) { let dn = dup.label || dup.url; try { if (typeof deckFriendlyLabel === 'function') dn = deckFriendlyLabel(dup.url, dn); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:678', e); } errorLine.textContent = 'Already in ★ favorites (' + dn + ').'; return; }
        let k = 'youtube';
        ['twitch', 'kick', 'rumble', 'trovo', 'facebook', 'spotify'].forEach(x => { if (p.kind.startsWith(x)) k = x; });
        toggleFavorite({ url: s.url, label: deckBestLabel(s.url, s.label || p.label), kind: k });
        let addedName = deckBestLabel(s.url, s.label);
        try { if (typeof deckFriendlyLabel === 'function') addedName = deckFriendlyLabel(s.url, addedName); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:683', e); }
        errorLine.textContent = '★ Added slot ' + (activeSlot + 1) + ': ' + addedName;
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:685', err); }
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:687', e); }

  // ——— Wiring: tooltip + drag attributes on every library list ———
  function deckTagLists() {
    try {
      // Not #favChips: its inspector strips tooltip attributes on arrival,
      // so tagging them there only ping-ponged attributes on every render.
      document.querySelectorAll('#chips .chip[data-url], #historyChips .chip[data-url]').forEach(c => {
        if (c.dataset.tipUrl !== c.dataset.url) c.dataset.tipUrl = c.dataset.url;
        c.dataset.tipHint = 'Click to play · drag to slot or queue' + (c.closest('#favChips') ? ' · Alt+click to tag' : '');
      });
      deckQueueRows().forEach((row, idx) => { const it = ytQueue[idx]; if (it && it.url && !it.blobUrl) row.dataset.tipUrl = it.url; });
      document.querySelectorAll('#wlList .wl-card').forEach((card, idx) => { const w = watchLater[idx]; if (w && w.url) { card.dataset.tipUrl = w.url; card.dataset.dragUrl = w.url;deckContinueDetails(card);deckVideoFactsObserve(card); } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:700', e); }
    deckObserveDraggables();
  }
  (function() {
    const wrap = (name, orig) => function() { const r = orig.apply(this, arguments); try { deckTagLists(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:704', e); } return r; };
    try { renderQueue = wrap('q', renderQueue); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:705', e); }
    try { renderChips = wrap('c', renderChips); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:706', e); }
    try { renderFavorites = wrap('f', renderFavorites); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:707', e); }
    try { renderWL = wrap('w', renderWL); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:708', e); }

    deckHook('loadUrl', '36-media-tips-drag-queue-__loadUrlTips', function(next, args) { const __loadUrlTips = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
      try { deckLastLoaded[typeof targetSlot === 'number' ? targetSlot : activeSlot] = String(raw || '').trim(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:711', e); }
      return __loadUrlTips.apply(this, arguments);
    }).apply(this, args); }, { order: deckWrapperOrder() });
    // Cards rendered by other code paths (Continue, Up Next, VODs) tag
    // themselves; this picks up their drag state.
    try { deckBodyObserve(() => deckObserveDraggables()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:716', e); }
    deckTagLists();
    try {
      const empty = 'Library empty — right-click a video or channel → Add to Library, drop favorites, links or files here, or press “Add current”.';

      deckHook('renderQueue', '36-media-tips-drag-queue-__rq', function(next, args) { const __rq = function() { return next(Array.from(arguments)); }; return (function() { const r = __rq.apply(this, arguments); try { if (!ytQueue.length && queueList.firstElementChild && !queueList.querySelector('.queue-item')) queueList.firstElementChild.textContent = empty; } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:721', e); } return r; }).apply(this, args); }, { order: deckWrapperOrder() });
      renderQueue();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('36-media-tips-drag-queue:723', e); }
  })();
