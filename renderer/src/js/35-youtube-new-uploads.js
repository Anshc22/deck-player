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
  const UPLOADS_EVERY = 15 * 60 * 1000;
  const UPLOADS_MAX_AGE = 7 * 24 * 3600 * 1000;    // older uploads are never "new"
  const UPLOADS_WATCHED_PCT = 5;                   // watched this much → not new
  const AUTOQUEUE_KEY = 'deck_autoqueue_uploads';   // '1' = auto-add new uploads to the Media queue (default off)
  // Session floor: only videos published while the app is running may
  // auto-queue. Backlog from before launch (first seeding check, restart
  // with persisted state) still shows badges/notifications — it just never
  // lands in the queue unasked.
  const deckBootTs = Date.now();
  const AUTOQUEUE_SKEW_MS = 5 * 60 * 1000;
  // Gated by the Settings checkbox. YouTube uploads only — livestreams
  // (YouTube live, Twitch, Kick) never auto-queue.
  function deckAutoQueueUploadsOn() { try { return localStorage.getItem(AUTOQUEUE_KEY) === '1'; } catch (e) { return false; } }
  let deckUploads = {};
  try { deckUploads = JSON.parse(localStorage.getItem(UPLOADS_KEY) || '{}') || {}; } catch (e) { deckUploads = {}; }
  function deckUploadsSave() { try { localStorage.setItem(UPLOADS_KEY, JSON.stringify(deckUploads)); } catch (e) {} }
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
  function deckUploadWatchedPct(id) {
    try {
      const url = 'https://www.youtube.com/watch?v=' + id;
      let at = 0, dur = 0;
      const w = deckWatchInfo(url);
      if (w && w.done) return 100;
      if (w) { at = w.max || 0; dur = w.dur || 0; }
      try { const r = getResume(url); if (r && r.t > at) at = r.t; if (r && r.dur && !dur) dur = r.dur; } catch (e) {}
      if (!at) return 0;
      if (!dur) { try { dur = deckVinfoGet(url).durSec || 0; } catch (e) {} }
      if (!dur) return at >= 60 ? 100 : 0;   // length unknown: a minute counts as watched
      return Math.min(100, at / dur * 100);
    } catch (e) { return 0; }
  }
  function deckUploadsNew(url) {
    const u = deckUploads[url];
    if (!u || !u.videos) return [];
    const floor = Math.max(u.since || 0, Date.now() - UPLOADS_MAX_AGE);
    return u.videos.filter(v => {
      if (!(v.ts > floor)) return false;
      if (v.short && !deckShowShorts()) return false;
      if (u.seen && u.seen[v.id]) return false;
      if (!(deckUploadWatchedPct(v.id) < UPLOADS_WATCHED_PCT)) return false;
      try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo({ url, title: v.title })) return false; } catch (e) {}
      return true;
    }).sort((a, b) => b.ts - a.ts);
  }

  async function deckUploadsCheck(url) {
    const target = deckUploadsTarget(url);
    if (!target || !window.deck || !window.deck.ytChannelVideos) return;
    const r = await window.deck.ytChannelVideos(target);
    if (!r || !r.ok || !Array.isArray(r.videos)) return;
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
    // Auto-queue runs on later checks only (not the first seeding check), and
    // only when the setting is on. Uploads only — live/upcoming never queue.
    if (!first && fresh.length) deckUploadsAutoQueue(url, fresh);
    if (!first && fresh.length && appSettings.notifyLive !== false && typeof deckNotify === 'function') {
      const fav = (favorites || []).find(f => f.url === url);
      const name = String((fav && fav.label) || 'YouTube').replace(/^YouTube\s*·\s*/, '');
      const notifyList = fresh.filter(v => deckUploadNotifyOnce(v.id));
      if (!notifyList.length) return;
      let favAv = null;
      try { if (typeof avatarCacheGet === 'function') favAv = avatarCacheGet(url) || null; } catch (e) {}
      try {
        deckNotify({ title: 'New video · ' + name, body: notifyList[0].title + (notifyList.length > 1 ? ' (+' + (notifyList.length - 1) + ' more)' : ''), url: 'https://www.youtube.com/watch?v=' + notifyList[0].id, avatar: favAv });
      } catch (e) {}
    }
  }

  // Auto-add fresh YouTube uploads to the Media queue (setting-gated).
  // Only plain uploads: live streams, upcoming premieres and Shorts (when
  // Shorts are hidden) never queue. Idempotent per video id; skips videos
  // already in the queue. Returns how many were added.
  function deckUploadsAutoQueue(favUrl, fresh) {
    try {
      if (!deckAutoQueueUploadsOn()) return 0;
      // Secondary windows don't own the queue (main applies removals there).
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return 0;
      if (typeof ytQueue === 'undefined' || typeof saveQueue !== 'function') return 0;
      const u = deckUploads[favUrl];
      if (!u) return 0;
      if (!u.queued) u.queued = {};
      const have = {};
      try { ytQueue.forEach(q => { if (q && q.url) have[q.url] = true; if (q && q.id) have[q.id] = true; }); } catch (e) {}
      let added = 0;
      (fresh || []).forEach(v => {
        if (!v || !v.id) return;
        if (v.live || v.upcoming) return;                    // no livestreams
        if (!(v.ts > 0) || v.ts < deckBootTs - AUTOQUEUE_SKEW_MS) return;  // published while running only
        if (v.short && !deckShowShorts()) return;            // Shorts follow their own setting
        if (u.queued[v.id]) return;                          // already auto-queued once
        const watchUrl = 'https://www.youtube.com/watch?v=' + v.id;
        if (have[watchUrl] || have[v.id]) { u.queued[v.id] = true; return; }
        ytQueue.push({ url: watchUrl, label: v.title || v.id, id: v.id });
        have[watchUrl] = true; have[v.id] = true;
        u.queued[v.id] = true;
        added++;
      });
      if (added) {
        try { saveQueue(); } catch (e) {}
        try { if (typeof renderQueue === 'function') renderQueue(); } catch (e) {}
        try { document.body.classList.remove('queue-hidden'); } catch (e) {}
        try { errorLine.textContent = 'Auto-queued ' + added + ' new upload' + (added === 1 ? '' : 's') + ' from favorites.'; } catch (e) {}
        deckUploadsSave();
      }
      return added;
    } catch (e) { return 0; }
  }

  let deckUploadsBusy = false;
  async function deckUploadsCheckAll() {
    if (deckUploadsBusy) return;
    deckUploadsBusy = true;
    try {
      const favs = (favorites || []).filter(f => deckUploadsTarget(f.url));
      for (const f of favs) {
        try { await deckUploadsCheck(f.url); } catch (e) {}
        await new Promise(r => setTimeout(r, 400));   // gentle on YouTube
      }
      // Drop state of channels no longer in favorites.
      Object.keys(deckUploads).forEach(url => { if (!favs.some(f => f.url === url)) delete deckUploads[url]; });
      deckUploadsSave();
    } finally { deckUploadsBusy = false; }
    deckUploadsDecorate();
  }

  function deckUploadsDecorate() {
    try {
      let total = 0;
      favChips.querySelectorAll('.chip[data-url]').forEach(chip => {
        const url = chip.dataset.url;
        const nv = deckUploadsTarget(url) ? deckUploadsNew(url) : [];
        let b = chip.querySelector('.new-uploads');
        chip.classList.toggle('has-new', nv.length > 0);
        if (!nv.length) { if (b) b.remove(); return; }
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
        b.textContent = nv.length + ' new';
        b.title = 'Uploaded in the last 7 days, less than 5% watched — click to play the newest:\n' +
          nv.slice(0, 6).map(v => { const pc = deckUploadWatchedPct(v.id); return '• ' + v.title + ' (' + deckAgo(v.ts) + (pc >= 1 ? ', ' + Math.round(pc) + '% watched' : '') + ')'; }).join('\n') +
          (nv.length > 6 ? '\n…and ' + (nv.length - 6) + ' more' : '') + '\nOpening the channel marks all as seen.';
      });
      const cnt = document.getElementById('favLiveCount');
      if (cnt) {
        let n = cnt.querySelector('.fav-new-count');
        if (total) {
          if (!n) { n = document.createElement('span'); n.className = 'fav-new-count'; cnt.appendChild(n); }
          n.textContent = ' · ' + total + ' new video' + (total === 1 ? '' : 's');
        } else if (n) n.remove();
      }
    } catch (e) {}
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
    } catch (e) {}
  }

  (function() {
    const __loadUrlUp = loadUrl;
    loadUrl = function(raw, targetSlot) { const r = __loadUrlUp.apply(this, arguments); deckUploadsMarkSeen(raw); return r; };
    const __renderFavUp = renderFavorites;
    let started = false, soon = 0;
    renderFavorites = function() {
      const r = __renderFavUp.apply(this, arguments);
      deckUploadsDecorate();
      // A channel favorited since the last check: look it up shortly.
      try {
        if (started && !soon && (favorites || []).some(f => deckUploadsTarget(f.url) && !deckUploads[f.url])) {
          soon = setTimeout(() => { soon = 0; deckUploadsCheckAll(); }, 3000);
        }
      } catch (e) {}
      return r;
    };
    deckUploadsDecorate();
    setTimeout(() => { started = true; deckUploadsCheckAll(); }, 20000);
    setInterval(() => { deckUploadsCheckAll(); }, UPLOADS_EVERY);
    // Refresh "2h ago" in tooltips and pick up favorites added since.
    setInterval(() => { deckUploadsDecorate(); }, 15000);   // also picks up watch progress
  })();

  // ——— Settings wiring: checkbox in the Library & recommendations section ———
  function deckAutoQueueSyncSettings() {
    try { const cb = document.getElementById('setAutoQueueUploads'); if (cb) cb.checked = deckAutoQueueUploadsOn(); } catch (e) {}
  }
  function deckAutoQueueSaveSettings() {
    try { const cb = document.getElementById('setAutoQueueUploads'); if (cb) localStorage.setItem(AUTOQUEUE_KEY, cb.checked ? '1' : '0'); } catch (e) {}
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(deckAutoQueueSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) ssave.addEventListener('click', () => setTimeout(deckAutoQueueSaveSettings, 0));
  } catch (e) {}
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      autoQueueUploads: (v) => {
        if (v !== undefined) { try { localStorage.setItem(AUTOQUEUE_KEY, v ? '1' : '0'); } catch (e) {} }
        return deckAutoQueueUploadsOn();
      },
      autoQueueOnce: (favUrl, fresh) => {
        try { if (favUrl && !deckUploads[favUrl]) deckUploads[favUrl] = { since: 0, seen: {}, notified: {}, queued: {}, videos: [] }; } catch (e) {}
        return deckUploadsAutoQueue(favUrl, fresh);
      },
      notifyOnce: (id) => deckUploadNotifyOnce(id)
    });
  } catch (e) {}
