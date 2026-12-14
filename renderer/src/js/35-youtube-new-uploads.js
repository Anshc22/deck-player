  // ——— YouTube favorites: new uploads ———
  // Each YouTube channel favorite is checked against the channel's upload feed
  // (key-free RSS, Shorts skipped). "New" = uploaded in the last 7 days, after
  // you last opened the channel, and less than 5% watched (Deck's watch log /
  // resume point). They show as a "N new" badge on the chip; hover lists
  // them, clicking the badge plays the newest. Opening the channel itself
  // clears the channel. New uploads found by a later check also raise a
  // desktop notification (same setting as go-live alerts).
  const UPLOADS_KEY = 'deck_uploads_v1';
  const UPLOADS_FIRST_WINDOW = 24 * 3600 * 1000;   // first check: last day's uploads count as new
  const UPLOADS_EVERY = 60 * 1000;
  const UPLOADS_MAX_AGE = 7 * 24 * 3600 * 1000;    // older uploads are never "new"
  const UPLOADS_WATCHED_PCT = 5;                   // watched this much → not new
  const AUTOQUEUE_KEY = 'deck_autoqueue_uploads';   // '1' = auto-add new uploads to the Media queue (default off)
  // Session floor: only videos published while the app is running may
  // notify or auto-queue. Backlog from before launch (first seeding check,
  // restart with persisted state) still shows badges — it just never toasts
  // nor lands in the queue unasked. The timestamp is owned by the earliest
  // script (01-core-state-settings.js) so every notifier shares one clock.
  const deckBootTs = (function() { try { if (typeof deckSessionBootTs === 'number') return deckSessionBootTs; if (window.__deckBootTs) return window.__deckBootTs; } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:20', e); } return Date.now(); })();
  const AUTOQUEUE_SKEW_MS = 5 * 60 * 1000;
  // Gated by the Settings checkbox. YouTube uploads only — livestreams
  // (YouTube live, Twitch, Kick) never auto-queue.
  function deckAutoQueueUploadsOn() { try { return localStorage.getItem(AUTOQUEUE_KEY) === '1'; } catch (e) { return false; } }
  let deckUploads = {};
  const deckUploadsQueueTasks = new Map();
  function deckUploadsBounded(task, ms = 8000) {
    let timer;
    return Promise.race([task,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]).finally(()=>clearTimeout(timer));
  }
  try { deckUploads = JSON.parse(localStorage.getItem(UPLOADS_KEY) || '{}') || {}; } catch (e) { deckUploads = {}; }
  let __deckUploadsSaveT = 0, __deckUploadsDirty = false;
  function deckUploadsSaveNow() {
    clearTimeout(__deckUploadsSaveT); __deckUploadsSaveT = 0;
    if (!__deckUploadsDirty) return;
    __deckUploadsDirty = false;
    try { localStorage.setItem(UPLOADS_KEY, JSON.stringify(deckUploads)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:27', e); }
  }
  function deckUploadsSave() {
    __deckUploadsDirty = true;
    clearTimeout(__deckUploadsSaveT);
    __deckUploadsSaveT = setTimeout(deckUploadsSaveNow, 1200);
  }
  window.addEventListener('pagehide', deckUploadsSaveNow);
  // Same video favorited twice (channel URL + handle): only the first
  // favorite entry may raise the notification for it (one OS toast total).
  const deckUploadNotifiedIds = {};
  function deckUploadNotifyOnce(id) {
    try {
      const now = Date.now();
      if (deckUploadNotifiedIds[id] && now - deckUploadNotifiedIds[id] < 24 * 3600 * 1000) return false;
      deckUploadNotifiedIds[id] = now;
      const ks = Object.keys(deckUploadNotifiedIds);
      if (ks.length > 200) ks.slice(0, ks.length - 200).forEach(k => delete deckUploadNotifiedIds[k]);
      return true;
    } catch (e) { return true; }
  }

  function deckUploadsTarget(url) {
    try {
      const p = parseUrl(url);
      if (!p || p.kind !== 'youtube-channel') return '';
      return p.channelId || ('@' + (p.handle || p.legacy || ''));
    } catch (e) { return ''; }
  }
  // Unseen uploads of one favorite, newest first.
  // How much of an upload you watched, 0–100 (watch log, else resume point).
  function deckUploadWatchedPct(id, snapshot) {
    try {
      const url = 'https://www.youtube.com/watch?v=' + id;
      let at = 0, dur = 0;
      const w = deckWatchInfo(url, snapshot);
      if (w && w.done) return 100;
      if (w) { at = w.max || 0; dur = w.dur || 0; }
      try { const r = getResume(url, snapshot); if (r && r.t > at) at = r.t; if (r && r.dur && !dur) dur = r.dur; } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:58', e); }
      if (!at) return 0;
      if (!dur) { try { dur = deckVinfoGet(url).durSec || 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:60', e); } }
      if (!dur) return at >= 60 ? 100 : 0;   // length unknown: a minute counts as watched
      return Math.min(100, at / dur * 100);
    } catch (e) { return 0; }
  }
  function deckUploadsNew(url, snapshot) {
    const u = deckUploads[url];
    if (!u || !u.videos) return [];
    snapshot ||= deckWatchSnapshot(true);
    const floor = Math.max(u.since || 0, Date.now() - UPLOADS_MAX_AGE);
    return u.videos.filter(v => {
      if (!(v.ts > floor)) return false;
      if (v.short && !deckShowShorts()) return false;
      if (u.seen && u.seen[v.id]) return false;
      if (!(deckUploadWatchedPct(v.id, snapshot) < UPLOADS_WATCHED_PCT)) return false;
      try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo({ url, title: v.title })) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:74', e); }
      return true;
    }).sort((a, b) => b.ts - a.ts);
  }

  async function deckUploadsCheck(url) {
    const target = deckUploadsTarget(url);
    if (!target || !window.deck || !window.deck.ytChannelVideos) return;
    const r = await window.deck.ytChannelVideos(target,{maxAgeMs:30000});
    if (!r || !r.ok || !Array.isArray(r.videos)) return;
    if (!(favorites || []).some(f=>f.url===url)) return;
    const first = !deckUploads[url];
    const u = deckUploads[url] || (deckUploads[url] = { since: Date.now() - UPLOADS_FIRST_WINDOW, seen: {}, notified: {} });
    if (!u.queued) u.queued = {};
    u.videos = r.videos.filter(v => v.videoId && (!v.short || deckShowShorts())).map(v => ({ id: v.videoId, title: v.title || v.videoId, ts: Date.parse(v.published) || 0, short: !!v.short, live: !!v.live, upcoming: !!v.upcoming })).slice(0, 15);
    u.checked = Date.now();
    // Forget seen/notified ids that dropped out of the feed.
    const inFeed = {}; u.videos.forEach(v => { inFeed[v.id] = true; });
    ['seen', 'notified', 'queued'].forEach(k => { Object.keys(u[k] || {}).forEach(id => { if (!inFeed[id]) delete u[k][id]; }); });
    const fresh = deckUploadsNew(url).filter(v => !u.notified[v.id]);
    fresh.forEach(v => { u.notified[v.id] = true; });
    deckUploadsSave();
    // The initial feed still excludes pre-launch backlog, but an upload
    // published after launch must not be lost during the seeding check.
    const eligible = first ? fresh.filter(v=>v.ts>=deckBootTs) : fresh;
    const retry = Object.keys(u.pendingQ || {}).map(id => u.pendingQ[id]).filter(v => v && inFeed[v.id]);
    if (eligible.length || retry.length) deckUploadsAutoQueue(url, eligible.concat(retry.filter(v => !eligible.some(f => f.id === v.id))));
    if (eligible.length && appSettings.notifyLive !== false && typeof deckNotify === 'function') {
      const fav = (favorites || []).find(f => f.url === url);
      const name = String((fav && fav.label) || 'YouTube').replace(/^YouTube\s*·\s*/, '');
      // Same floor as the Media queue: only uploads published while the app
      // is running toast. Older backlog stays badge-only (still marked
      // notified above so it never toasts later either).
      const notifyList = eligible.filter(v => v && v.ts > 0 && v.ts >= deckBootTs - AUTOQUEUE_SKEW_MS && deckUploadNotifyOnce(v.id));
      if (!notifyList.length) return;
      let favAv = null;
      try { if (typeof avatarCacheGet === 'function') favAv = avatarCacheGet(url) || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:108', e); }
      // The feed lists a stream that just went live like an upload: check the
      // watch page so the notice says what it is (live / scheduled / video).
      const top = notifyList[0], topUrl = 'https://www.youtube.com/watch?v=' + top.id;
      let kind = top.upcoming ? 'upcoming' : top.live ? 'live' : '';
      let liveInfo = null;
      if (!kind && window.deck && window.deck.ytVideoLive) {
        try {
          const r = await deckUploadsBounded(window.deck.ytVideoLive(top.id));
          if (r && r.ok) { liveInfo = r; kind = r.upcoming ? 'upcoming' : r.live ? 'live' : r.liveContent ? 'vod' : ''; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:kind', e); }
      }
      if (!(favorites || []).some(f=>f.url===url)) return;
      const head = kind === 'live' ? '🔴 LIVE now · ' : kind === 'upcoming' ? 'Stream scheduled · ' : kind === 'vod' ? 'Stream VOD · ' : 'New video · ';
      // Show when it was published and, for a live stream, how many are
      // watching. The body is also the useful second line on Windows.
      const ago = top.ts > 0 && typeof deckAgo === 'function' ? deckAgo(top.ts) : '';
      const watching = liveInfo && liveInfo.viewers != null
        ? (typeof deckCompactViewers === 'function' ? deckCompactViewers(liveInfo.viewers) : String(liveInfo.viewers)) + ' watching' : '';
      const meta = kind === 'live' ? (watching || 'Live now')
        : kind === 'upcoming' ? 'Scheduled'
        : kind === 'vod' ? (ago ? 'Streamed ' + ago : 'Stream replay')
        : (ago ? 'Uploaded ' + ago : '');
      try {
        deckNotify({ title: head + name, body: top.title + (meta ? ' · ' + meta : '') + (notifyList.length > 1 ? ' (+' + (notifyList.length - 1) + ' more)' : ''), url: topUrl,
          avatar: favAv, channelUrl: url, channelName: name,
          // Shares the channel's go-live claim: one alert per stream, not two.
          liveKey: kind === 'live' ? url : undefined,
          // A live stream can't be queued for later; offer just "Watch live".
          actions: kind === 'live' ? [{ id: 'watch', title: 'Watch live' }] : undefined });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:112', e); }
    }
  }

  // Auto-add fresh YouTube uploads to the Media queue (setting-gated).
  // Only plain uploads: live streams, upcoming premieres and Shorts (when
  // Shorts are hidden) never queue. Idempotent per video id; skips videos
  // already in the queue. Returns how many were added.
  // The RSS feed doesn't say which entries are livestreams: a stream that
  // just went live (or is scheduled) looks like an upload. Each candidate is
  // checked on its watch page first; unknown answers retry on the next check.
  function deckUploadsAutoQueue(favUrl, fresh) {
    const prior=deckUploadsQueueTasks.get(favUrl);
    if(prior)return prior.then(()=>deckUploadsAutoQueue(favUrl,fresh));
    const pending=deckUploadsAutoQueueBatch(favUrl,fresh).finally(()=>deckUploadsQueueTasks.delete(favUrl));
    deckUploadsQueueTasks.set(favUrl,pending);
    return pending;
  }
  async function deckUploadsAutoQueueBatch(favUrl, fresh) {
    try {
      if (!deckAutoQueueUploadsOn()) return 0;
      if (typeof deckQueueAutoAllowed === 'function' && !deckQueueAutoAllowed()) return 0;
      const u0 = deckUploads[favUrl];
      if (!u0) return 0;
      if (!u0.pendingQ) u0.pendingQ = {};
      const ok = [];
      for (const v of (fresh || [])) {
        if (!v || !v.id || v.live || v.upcoming || u0.queued?.[v.id]) continue;
        if (!(v.ts>0) || v.ts<deckBootTs-AUTOQUEUE_SKEW_MS) continue;
        let live = null;
        try { live = typeof deckLiveNowCheck === 'function' ? await deckUploadsBounded(deckLiveNowCheck('https://www.youtube.com/watch?v=' + v.id, v)) : null; } catch (e) { live = null; }
        if (live === false) { delete u0.pendingQ[v.id]; ok.push(v); }
        else if (live === true) { delete u0.pendingQ[v.id]; u0.queued = u0.queued || {}; u0.queued[v.id] = true; }   // a livestream: never auto-queued
        else u0.pendingQ[v.id] = v;
      }
      // AI queue picks (193): skip uploads this viewer is unlikely to want
      // (marked queued, so they aren't reconsidered). Any failure keeps all.
      // AI queue memory adds videos removed before finishing as negative
      // examples, so uploads clearly like them are skipped too — only while the
      // memory is applied, not merely recorded.
      let keep = ok;
      const aiPicks = typeof deckAiFeat === 'function' && deckAiFeat('queue');
      const aiMemory = typeof deckAiQueueMemoryUseOn === 'function' && deckAiQueueMemoryUseOn() && typeof deckAiQueueRemoved === 'function' && deckAiQueueRemoved().length > 0;
      if (ok.length && (aiPicks || aiMemory) && typeof deckAiUploadFilter === 'function') {
        try {
          const r = await deckAiUploadFilter(favUrl, ok, { picks: aiPicks, memory: aiMemory });
          if (r && Array.isArray(r.keep)) {
            keep = r.keep;
            const skipped = ok.filter(v => keep.indexOf(v) < 0);
            if (skipped.length) {
              u0.queued = u0.queued || {};
              skipped.forEach(v => { u0.queued[v.id] = true; });
              try { errorLine.textContent = 'AI skipped ' + skipped.length + ' new upload' + (skipped.length === 1 ? '' : 's') + ': ' + skipped.map(v => '“' + String(v.title || v.id).slice(0, 40) + '”').join(', ') + (r.why ? ' — ' + r.why : ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:151', e); }
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:154', e); }
      }
      if(deckUploads[favUrl]!==u0)return 0;
      deckUploadsSave();
      return deckUploadsAutoQueueNow(favUrl, keep);
    } catch (e) { return 0; }
  }
  function deckUploadsAutoQueueNow(favUrl, fresh) {
    try {
      if (!deckAutoQueueUploadsOn()) return 0;
      if (typeof deckQueueAutoAllowed === 'function' && !deckQueueAutoAllowed()) return 0;
      // Secondary windows don't own the queue (main applies removals there).
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return 0;
      if (!(favorites || []).some(f=>f.url===favUrl)) return 0;
      if (typeof ytQueue === 'undefined' || typeof saveQueue !== 'function') return 0;
      const u = deckUploads[favUrl];
      if (!u) return 0;
      if (!u.queued) u.queued = {};
      const have = {};
      try { ytQueue.forEach(q => { if (q && q.url) have[q.url] = true; if (q && q.id) have[q.id] = true; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:171', e); }
      let added = 0;
      (fresh || []).forEach(v => {
        if (!v || !v.id) return;
        if (v.live || v.upcoming) return;                    // no livestreams
        if (!(v.ts > 0) || v.ts < deckBootTs - AUTOQUEUE_SKEW_MS) return;  // published while running only
        if (v.short && !deckShowShorts()) return;            // Shorts follow their own setting
        if (u.queued[v.id]) return;                          // already auto-queued once
        const watchUrl = 'https://www.youtube.com/watch?v=' + v.id;
        if (have[watchUrl] || have[v.id]) { u.queued[v.id] = true; return; }
        // Taken out of the queue by hand: never auto-queue it again. Other
        // channels' uploads are unaffected.
        try {
          if (typeof deckSmartFillExcluded === 'function' && deckSmartFillExcluded(watchUrl)) { u.queued[v.id] = true; return; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:177', e); }
        // AI queue memory: a removal before finishing is a lasting rejection,
        // applied only while the memory's use switch is on.
        try {
          if (typeof deckAiQueueMemoryUseOn === 'function' && deckAiQueueMemoryUseOn() && typeof deckAiQueueMemoryHas === 'function' && deckAiQueueMemoryHas(watchUrl)) { u.queued[v.id] = true; return; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:ai-memory', e); }
        ytQueue.push({ url: watchUrl, label: v.title || v.id, id: v.id });

        have[watchUrl] = true; have[v.id] = true;
        u.queued[v.id] = true;
        added++;
      });
      if (added) {
        try { saveQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:187', e); }
        try { if (typeof renderQueue === 'function') renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:188', e); }
        // A hidden queue stays hidden: new uploads arrive on their own, so
        // they must never override the viewer's choice to fold the panel.
        try { errorLine.textContent = 'Auto-queued ' + added + ' new upload' + (added === 1 ? '' : 's') + ' from favorites.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:190', e); }
        deckUploadsSave();
      }
      return added;
    } catch (e) { return 0; }
  }

  let deckUploadsBusy = false;
  async function deckUploadsCheckAll() {
    if (deckUploadsBusy || (typeof deckSecondaryAll === 'function' && deckSecondaryAll())) return;
    deckUploadsBusy = true;
    try {
      const favs = (favorites || []).filter(f => deckUploadsTarget(f.url));
      let next=0;
      await Promise.all(Array.from({length:Math.min(3,favs.length)},async()=>{
        while(next<favs.length){const f=favs[next++];
          try { await deckUploadsCheck(f.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:204', e); }
        }
      }));
      // Drop state of channels no longer in favorites.
      Object.keys(deckUploads).forEach(url => { if (!(favorites || []).some(f => f.url === url)) delete deckUploads[url]; });
      deckUploadsSave();
    } finally { deckUploadsBusy = false; }
    deckUploadsDecorate();
  }

  function deckUploadsDecorate() {
    try {
      const snapshot = deckWatchSnapshot(true);
      let total = 0;
      favChips.querySelectorAll('.chip[data-url]').forEach(chip => {
        const url = chip.dataset.url;
        const nv = deckUploadsTarget(url) ? deckUploadsNew(url, snapshot) : [];
        let b = chip.querySelector('.new-uploads');
        const hasNew = nv.length > 0;
        if (chip.classList.contains('has-new') !== hasNew) chip.classList.toggle('has-new', hasNew);
        if (!hasNew) { if (b) b.remove(); return; }
        total += nv.length;
        if (!b) {
          b = document.createElement('button');
          b.type = 'button';
          b.className = 'new-uploads';
          b.addEventListener('click', (e) => {
            e.stopPropagation(); e.preventDefault();
            const list = deckUploadsNew(chip.dataset.url);
            if (list[0]) { input.value = 'https://www.youtube.com/watch?v=' + list[0].id; loadUrl(input.value, activeSlot); }
          });
          b.addEventListener('mousedown', (e) => e.stopPropagation());
          const lb = chip.querySelector('.live-badge');
          if (lb) lb.insertAdjacentElement('afterend', b); else chip.insertBefore(b, chip.firstChild);
        }
        const nextTxt = nv.length + ' new';
        if (b.textContent !== nextTxt) b.textContent = nextTxt;
        const nextTitle = 'Uploaded in the last 7 days, less than 5% watched — click to play the newest:\n' +
          nv.slice(0, 6).map(v => { const pc = deckUploadWatchedPct(v.id, snapshot); return '• ' + v.title + ' (' + deckAgo(v.ts) + (pc >= 1 ? ', ' + Math.round(pc) + '% watched' : '') + ')'; }).join('\n') +
          (nv.length > 6 ? '\n…and ' + (nv.length - 6) + ' more' : '') + '\nOpening the channel marks all as seen.';
        if (b.title !== nextTitle) b.title = nextTitle;
      });
      const cnt = document.getElementById('favLiveCount');
      if (cnt) {
        let n = cnt.querySelector('.fav-new-count');
        if (total) {
          if (!n) {
            n = document.createElement('button'); n.type = 'button'; n.className = 'fav-new-count';
            n.addEventListener('click', (e) => {
              e.stopPropagation(); e.preventDefault();
              const channels = [], newUploads = [];
              favChips.querySelectorAll('.chip[data-url]').forEach(chip => {
                const url = chip.dataset.url, fresh = deckUploadsTarget(url) ? deckUploadsNew(url) : [];
                if (!fresh.length) return;
                channels.push(url);
                fresh.forEach(v => newUploads.push('https://www.youtube.com/watch?v=' + v.id));
              });
              deckVodBrowserOpen({ platform: 'all', channel: 'favorites', tab: 'youtube', filters: {
                channels, newUploads, range: '7d', sort: 'date', onlyNew: true, hideWatched: true, q: ''
              } });
            });
            cnt.appendChild(n);
          }
          n.textContent = ' · ' + total + ' new video' + (total === 1 ? '' : 's');
          n.title = 'Browse new uploads from favorites — last 7 days, less than 5% watched';
          n.setAttribute('aria-label', 'Browse ' + total + ' new video' + (total === 1 ? '' : 's') + ' in the VOD browser');
        } else if (n) n.remove();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:268', e); }
  }

  // Seen: playing a video from a channel's list, or opening the channel.
  function deckUploadsMarkSeen(raw) {
    try {
      const p = parseUrl(String(raw || '').trim());
      if (!p) return;
      let changed = false;
      Object.keys(deckUploads).forEach(url => {
        const u = deckUploads[url];
        if (p.kind === 'youtube-channel' && deckUploadsTarget(url) && deckUploadsTarget(url) === deckUploadsTarget(raw)) {
          u.since = Date.now(); u.seen = {}; changed = true;
        }
      });
      if (changed) { deckUploadsSave(); deckUploadsDecorate(); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:284', e); }
  }

  (function() {

    deckHook('loadUrl', '35-youtube-new-uploads-__loadUrlUp', function(next, args) { const __loadUrlUp = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) { const r = __loadUrlUp.apply(this, arguments); deckUploadsMarkSeen(raw); return r; }).apply(this, args); }, { order: deckWrapperOrder() });
    const __renderFavUp = renderFavorites;
    let started = false, soon = 0;
    renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
      const r = __renderFavUp.apply(this, arguments);
      deckUploadsDecorate();
      // A channel favorited since the last check: look it up shortly.
      try {
        if (started && !soon && (favorites || []).some(f => deckUploadsTarget(f.url) && !deckUploads[f.url])) {
          soon = setTimeout(() => { soon = 0; deckUploadsCheckAll(); }, 3000);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:300', e); }
      return r;
    };
    deckUploadsDecorate();
    setTimeout(() => { started = true; deckUploadsCheckAll(); }, 3000);
    setInterval(() => { deckUploadsCheckAll(); }, UPLOADS_EVERY);
    const catchUp=()=>{if(started)deckUploadsCheckAll();};
    window.addEventListener('online',catchUp);
    window.addEventListener('focus',catchUp);
    // Only the main window polls, but detached Library windows still need
    // fresh badges when the owner saves a feed result.
    window.addEventListener('storage',event=>{
      if(event.key!==UPLOADS_KEY || event.storageArea && event.storageArea!==localStorage)return;
      try{
        const next=JSON.parse(event.newValue||'{}');
        if(!next||typeof next!=='object'||Array.isArray(next))return;
        deckUploads=next;deckUploadsDecorate();
      }catch(e){if(typeof deckWarn==='function')deckWarn('35-youtube-new-uploads:storage',e);}
    });
    // Refresh "2h ago" in tooltips and pick up favorites added since.
    deckEvery(15000, () => { deckUploadsDecorate(); });   // also picks up watch progress
  })();

  // ——— Settings wiring: checkbox in the Library & recommendations section ———
  function deckAutoQueueSyncSettings() {
    try { const cb = document.getElementById('setAutoQueueUploads'); if (cb) cb.checked = deckAutoQueueUploadsOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:312', e); }
  }
  function deckAutoQueueSaveSettings() {
    try { const cb = document.getElementById('setAutoQueueUploads'); if (cb) localStorage.setItem(AUTOQUEUE_KEY, cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:315', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(deckAutoQueueSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, deckAutoQueueSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:322', e); }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      autoQueueUploads: (v) => {
        if (v !== undefined) { try { localStorage.setItem(AUTOQUEUE_KEY, v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:326', e); } }
        return deckAutoQueueUploadsOn();
      },
      autoQueueOnce: async (favUrl, fresh) => {
        try { if (favUrl && !deckUploads[favUrl]) deckUploads[favUrl] = { since: 0, seen: {}, notified: {}, queued: {}, videos: [] }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:330', e); }
        return deckUploadsAutoQueue(favUrl, fresh);
      },
      notifyOnce: (id) => deckUploadNotifyOnce(id)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('35-youtube-new-uploads:335', e); }
