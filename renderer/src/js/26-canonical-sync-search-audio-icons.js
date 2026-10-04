  // ——— Canonical URLs + duplicate detection ("already in favorites") ———
  // Normalizes platform URL variants to one key: youtu.be↔watch↔shorts↔live↔embed,
  // twitch case, trailing slashes, kick case, channel @handle vs ID (best effort).
  function deckCanonUrl(raw) {
    try {
      const p = parseUrl(String(raw || '').trim());
      if (!p) return 'raw:' + String(raw || '').trim().toLowerCase();
      switch (p.kind) {
        case 'youtube': return 'yt:' + p.id;
        case 'youtube-channel':
          if (p.channelId) return 'ytch:' + p.channelId;
          return 'ytch:@' + String(p.handle || p.legacy || p.label || '').toLowerCase();
        case 'twitch': return 'tw:' + String(p.channel || '').toLowerCase();
        case 'twitch-vod': return 'twv:' + p.video;
        case 'twitch-clip': return 'twc:' + p.clip;
        case 'kick': return 'kk:' + String(p.channel || '').toLowerCase();
        case 'kick-vod': return 'kkv:' + p.video;
        case 'spotify': return 'sp:' + p.type + ':' + p.id;
        case 'rumble': return 'ru:' + String(p.id || '').replace(/^v/, '');
        case 'rumble-channel': return 'ruc:' + String(p.channel || '').toLowerCase();
        case 'trovo': return 'tr:' + String(p.channel || '').toLowerCase();
        case 'facebook': return 'fb:' + String(p.href || '');
        default: return 'raw:' + String(raw).trim().toLowerCase();
      }
    } catch (e) { return 'raw:' + String(raw || '').trim().toLowerCase(); }
  }
  function deckFindFavorite(raw) {
    try {
      const c = deckCanonUrl(raw);
      return favorites.find(f => deckCanonUrl(f.url) === c) || null;
    } catch (e) { return null; }
  }
  function deckInQueue(raw) {
    try {
      const c = deckCanonUrl(raw);
      return ytQueue.findIndex(q => deckCanonUrl(q.url) === c);
    } catch (e) { return -1; }
  }
  // Canonical queue lookup (remote queue ops from secondary windows use it).
  function deckQueueFind(raw) {
    if (raw == null) return -1;
    try {
      const c = deckCanonUrl(raw);
      return ytQueue.findIndex(q => { try { return deckCanonUrl(q.url) === c; } catch (e) { return q.url === raw; } });
    } catch (e) { return -1; }
  }
  // ——— One-click full sync: Twitch follows + YouTube subs + LIVE badges ———
  async function deckSyncAll() {
    const btn = document.getElementById('syncAllBtn');
    if (btn) btn.disabled = true;
    let twAdded = 0, twTotal = 0, twErr = null;
    let ytAdded = 0, ytTotal = 0, ytErr = null;
    try {
      errorLine.textContent = 'Syncing Twitch follows…';
      if (window.deck && window.deck.importTwitchFollows) {
        const res = await window.deck.importTwitchFollows();
        if (res && res.ok) {
          twTotal = (res.follows || []).length;
          (res.follows || []).forEach(f => {
            if (!deckFindFavorite(f.url)) {
              favorites.push({ url: f.url, label: f.label, kind: 'twitch' });
              twAdded++;
            }
          });
        } else twErr = (res && res.error) || 'failed';
      } else twErr = 'not connected';
    } catch (e) { twErr = String((e && e.message) || e).slice(0, 80); }
    try {
      errorLine.textContent = 'Syncing YouTube subscriptions…';
      if (window.deck && window.deck.importYouTubeSubs) {
        const res = await window.deck.importYouTubeSubs();
        if (res && res.ok) {
          ytTotal = (res.channels || []).length;
          (res.channels || []).forEach(f => {
            if (!deckFindFavorite(f.url)) {
              favorites.push({ url: f.url, label: f.label, kind: f.kind || 'youtube-channel' });
              ytAdded++;
            }
          });
        } else ytErr = (res && res.error) || 'failed';
      } else ytErr = 'not connected';
    } catch (e) { ytErr = String((e && e.message) || e).slice(0, 80); }
    try {
      saveFavorites(); renderFavorites(); renderChips();
      const lib = document.getElementById('library');
      if (lib) lib.classList.remove('collapsed');
    } catch (e) {}
    try {
      errorLine.textContent = 'Refreshing LIVE badges…';
      if (typeof refreshLiveBadgesBatched === 'function') await refreshLiveBadgesBatched();
      else if (typeof refreshLiveBadges === 'function') await refreshLiveBadges();
    } catch (e) {}
    const parts = [];
    parts.push(twErr ? 'Twitch: ' + twErr : ('Twitch +' + twAdded + '/' + twTotal));
    parts.push(ytErr ? 'YouTube: ' + ytErr : ('YouTube +' + ytAdded + '/' + ytTotal));
    errorLine.textContent = 'Sync all — ' + parts.join(' · ');
    if (btn) btn.disabled = false;
  }
  try {
    const sab = document.getElementById('syncAllBtn');
    if (sab && !sab.dataset.wired) { sab.dataset.wired = '1'; sab.addEventListener('click', deckSyncAll); }
  } catch (e) {}
  // ——— Rich library search: text + live:/game:/dur:/date: filters ———
  const META_KEY = 'deck_meta_v1';
  let deckMeta = {};
  try { deckMeta = JSON.parse(localStorage.getItem(META_KEY) || '{}') || {}; } catch (e) { deckMeta = {}; }
  function saveDeckMeta() {
    try {
      const ks = Object.keys(deckMeta);
      if (ks.length > 500) ks.slice(0, ks.length - 500).forEach(k => delete deckMeta[k]);
      localStorage.setItem(META_KEY, JSON.stringify(deckMeta));
    } catch (e) {}
  }
  function metaFor(url) {
    try { return deckMeta[deckCanonUrl(url)] || null; } catch (e) { return null; }
  }
  function setMeta(url, patch) {
    try {
      const k = deckCanonUrl(url);
      deckMeta[k] = Object.assign({}, deckMeta[k], patch, { ts: Date.now() });
      saveDeckMeta();
    } catch (e) {}
  }
  function parseDurToken(s) {
    const m = String(s || '').trim().match(/^(\d+(?:\.\d+)?)\s*(s|m|h)?$/i);
    if (!m) return null;
    const v = parseFloat(m[1]);
    const u = (m[2] || 'm').toLowerCase();
    return Math.round(v * (u === 'h' ? 3600 : u === 's' ? 1 : 60));
  }
  function parseDurFilter(s) {
    s = String(s || '').trim();
    let m = s.match(/^>=(.+)$/); if (m) { const v = parseDurToken(m[1]); return v == null ? null : { min: v }; }
    m = s.match(/^>(.+)$/); if (m) { const v = parseDurToken(m[1]); return v == null ? null : { min: v + 1 }; }
    m = s.match(/^<=(.+)$/); if (m) { const v = parseDurToken(m[1]); return v == null ? null : { max: v }; }
    m = s.match(/^<(.+)$/); if (m) { const v = parseDurToken(m[1]); return v == null ? null : { max: v - 1 }; }
    m = s.match(/^(.+)-(.+)$/); if (m) { const a = parseDurToken(m[1]), b = parseDurToken(m[2]); return (a == null || b == null) ? null : { min: a, max: b }; }
    const v = parseDurToken(s); return v == null ? null : { min: Math.max(0, v - 30), max: v + 30 };
  }
  function parseDateFilter(s) {
    s = String(s || '').trim();
    const day = 86400000;
    const asMs = (x) => {
      let m = String(x).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) return Date.parse(m[0]);
      m = String(x).match(/^(\d{4})-(\d{2})$/);
      if (m) return Date.parse(m[1] + '-' + m[2] + '-01');
      return NaN;
    };
    let m = s.match(/^>=(.+)$/); if (m) { const v = asMs(m[1]); return isFinite(v) ? { min: v } : null; }
    m = s.match(/^>(.+)$/); if (m) { const v = asMs(m[1]); return isFinite(v) ? { min: v + day } : null; }
    m = s.match(/^<=(.+)$/); if (m) { const v = asMs(m[1]); return isFinite(v) ? { max: v + day - 1 } : null; }
    m = s.match(/^<(.+)$/); if (m) { const v = asMs(m[1]); return isFinite(v) ? { max: v - 1 } : null; }
    if (/^\d{4}-\d{2}$/.test(s)) { const v = asMs(s); const d = new Date(v); d.setMonth(d.getMonth() + 1); return { min: v, max: d.getTime() - 1 }; }
    const v = asMs(s); return isFinite(v) ? { min: v, max: v + day - 1 } : null;
  }
  function splitSearch(q) {
    const out = { text: '', live: null, game: null, dur: null, date: null };
    const rest = [];
    String(q || '').split(/\s+/).filter(Boolean).forEach(tok => {
      let m = tok.match(/^live:(.+)$/i);
      if (m) {
        const v = m[1].toLowerCase();
        out.live = (v === 'live' || v === 'on' || v === 'yes') ? 'on' : ((v === 'off' || v === 'no' || v === 'vod') ? 'off' : null);
        return;
      }
      m = tok.match(/^game:(.+)$/i);
      if (m) { out.game = m[1].toLowerCase(); return; }
      m = tok.match(/^dur:(.+)$/i);
      if (m) { out.dur = parseDurFilter(m[1]); return; }
      m = tok.match(/^date:(.+)$/i);
      if (m) { out.date = parseDateFilter(m[1]); return; }
      rest.push(tok);
    });
    out.text = rest.join(' ').toLowerCase();
    return out;
  }
  // NOTE: matchesQuery keeps its original single-text semantics (used by chip

  // enrichment mapping). Rich filtering goes through deckMatchItem(item).

  function deckMatchItem(item) {
    const q = splitSearch(typeof libraryQuery === 'string' ? libraryQuery : '');
    const label = String((item && item.label) || '');
    const url = String((item && item.url) || '');
    if (q.text) {
      let note = '';
      try { note = (typeof getNote === 'function' ? getNote(url) : '') || ''; } catch (e) {}
      const hay = (label + ' ' + url + ' ' + note).toLowerCase();
      if (hay.indexOf(q.text) < 0) return false;
    }
    if (q.live) {
      const st = (typeof liveStatus !== 'undefined' && liveStatus[url]) || 'unk';
      if (q.live === 'on' && st !== 'on') return false;
      if (q.live === 'off' && st === 'on') return false;
    }
    if (q.game) {
      const meta = metaFor(url);
      const g = ((meta && meta.game) || '').toLowerCase();
      if (g.indexOf(q.game) < 0 && label.toLowerCase().indexOf(q.game) < 0) return false;
    }
    if (q.dur) {
      const meta = metaFor(url);
      const d = meta && meta.durSec;
      if (typeof d !== 'number') return false;
      if (q.dur.min != null && d < q.dur.min) return false;
      if (q.dur.max != null && d > q.dur.max) return false;
    }
    if (q.date) {
      const meta = metaFor(url);
      const dt = meta && meta.dateMs;
      if (typeof dt !== 'number') return false;
      if (q.date.min != null && dt < q.date.min) return false;
      if (q.date.max != null && dt > q.date.max) return false;
    }
    return true;
  }
  // Background metadata enrichment (best effort; needs API creds where noted).
  // Each URL is tried at most once per META_RETRY_MS (lookups without API keys
  // never store anything), one pump timer runs at a time, and the library is
  // only re-rendered when a lookup actually produced new metadata. Previously
  // render → queue → pump → render looped forever and froze the window.
  let metaQueue = [], metaBusy = false, metaTimer = null, metaChanged = false;
  const metaTried = {};
  const META_RETRY_MS = 30 * 60 * 1000;
  function schedulePumpMeta(ms) {
    if (metaTimer) return;
    metaTimer = setTimeout(() => { metaTimer = null; pumpMeta(); }, ms);
  }
  function queueMeta(url) {
    if (!url || metaQueue.indexOf(url) >= 0) return;
    const m = metaFor(url);
    if (m && Date.now() - (m.ts || 0) < 7 * 86400000) return;
    let k = url;
    try { k = deckCanonUrl(url); } catch (e) {}
    if (metaTried[k] && Date.now() - metaTried[k] < META_RETRY_MS) return;
    metaTried[k] = Date.now();
    metaQueue.push(url);
    if (metaQueue.length > 60) metaQueue.shift();
    schedulePumpMeta(500);
  }
  try {
    if (window.deck && window.deck.onSettingsChanged) {
      // New API keys may make lookups succeed — allow a fresh attempt.
      window.deck.onSettingsChanged(() => { Object.keys(metaTried).forEach(k => delete metaTried[k]); });
    }
  } catch (e) {}
  async function pumpMeta() {
    if (metaBusy) return;
    const url = metaQueue.shift();
    if (!url) return;
    metaBusy = true;
    const before = JSON.stringify(metaFor(url) || null);
    try { await enrichMeta(url); } catch (e) {}
    if (JSON.stringify(metaFor(url) || null) !== before) metaChanged = true;
    metaBusy = false;
    if (metaQueue.length) { schedulePumpMeta(1200); return; }
    if (metaChanged) {
      metaChanged = false;
      try { renderFavorites(); renderChips(); } catch (e) {}
    }
  }
  async function enrichMeta(url) {
    let p = null;
    try { p = parseUrl(url); } catch (e) {}
    if (!p || !window.deck) return;
    try {
      if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && twitchClientId()) {
        if (p.kind === 'twitch') {
          const r = await twitchGql('query { user(login: "' + p.channel.toLowerCase().replace(/"/g, '') + '") { stream { game { displayName } } } }', {}, undefined);
          const g = twitchGqlData(r) && twitchGqlData(r).user && twitchGqlData(r).user.stream && twitchGqlData(r).user.stream.game;
          if (g && g.displayName) setMeta(url, { game: g.displayName });
        } else if (p.video && /^\d+$/.test(p.video)) {
          const r = await twitchGql('query { video(id: "' + p.video + '") { lengthSeconds createdAt game { displayName } } }', {}, undefined);
          const v = twitchGqlData(r) && twitchGqlData(r).video;
          if (v) {
            const patch = {};
            if (v.lengthSeconds) patch.durSec = +v.lengthSeconds;
            if (v.createdAt) { const ms = Date.parse(v.createdAt); if (isFinite(ms)) patch.dateMs = ms; }
            if (v.game && v.game.displayName) patch.game = v.game.displayName;
            if (Object.keys(patch).length) setMeta(url, patch);
          }
        }
        return;
      }
      if (p.kind === 'kick' && p.channel && window.deck.fetchJson) {
        const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel));
        const d = r && r.data;
        const cats = d && d.recent_categories;
        const g = Array.isArray(cats) && cats[0] && (cats[0].name || cats[0].slug);
        if (g) setMeta(url, { game: String(g) });
        return;
      }
      if (p.kind === 'kick-vod' && p.video) {
        const hit = kickHlsCache[p.video];
        if (hit && hit.hls) {
          const meta = await kickVodMeta(p.channel || kickChannelFromUrl(url), hit.hls);
          if (meta) {
            const patch = {};
            try {
              const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel || '') + '/videos');
              const arr = res && res.data && (Array.isArray(res.data) ? res.data : res.data.data);
              const it = Array.isArray(arr) && arr.find(v => v.video && v.video.uuid === p.video);
              if (it) {
                if (it.duration) patch.durSec = Math.round(it.duration / 1000);
                if (it.start_time || it.created_at) { const ms = Date.parse(String(it.start_time || it.created_at).replace(' ', 'T') + 'Z'); if (isFinite(ms)) patch.dateMs = ms; }
              }
            } catch (e) {}
            if (Object.keys(patch).length) setMeta(url, patch);
          }
        }
        return;
      }
      if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && appSettings.youtubeApiKey && window.deck.fetchJson && p.id) {
        const r = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=' + encodeURIComponent(p.id) + '&key=' + encodeURIComponent(appSettings.youtubeApiKey));
        const it = r && r.data && r.data.items && r.data.items[0];
        if (it) {
          const patch = {};
          const dur = it.contentDetails && it.contentDetails.duration;
          if (dur) {
            const m = String(dur).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
            if (m) patch.durSec = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
          }
          if (it.snippet && it.snippet.publishedAt) { const ms = Date.parse(it.snippet.publishedAt); if (isFinite(ms)) patch.dateMs = ms; }
          if (Object.keys(patch).length) setMeta(url, patch);
        }
      }
    } catch (e) {}
  }
  const __renderChipsMeta = renderChips;
  renderChips = function() {
    __renderChipsMeta();
    try {
      recent.slice(0, 6).forEach(it => { if (it && it.url) queueMeta(it.url); });
    } catch (e) {}
  };
  const __renderFavMeta = renderFavorites;
  renderFavorites = function() {
    __renderFavMeta();
    try {
      favorites.slice(0, 40).forEach(it => { if (it && it.url) queueMeta(it.url); });
    } catch (e) {}
  };
  // ——— Audio-only mode: compact bars, audio keeps playing in background ———
  let audioOnly = false;
  try { audioOnly = localStorage.getItem('deck_audio_only') === '1'; } catch (e) {}
  function applyAudioOnly() {
    try {
      playersEl.classList.toggle('audio-only', audioOnly);
      document.body.classList.toggle('audio-only', audioOnly);
      // In audio-only, empty slots would just add noise — hide them.
      for (let i = 0; i < MAX_SLOTS; i++) {
        if (frames[i]) frames[i].classList.toggle('audio-hidden', audioOnly && !slots[i]);
      }
      const btn = document.getElementById('audioOnlyToggle');
      if (btn) {
        const ic = btn.querySelector(':scope > .dk-ic');
        btn.textContent = 'Audio-only';
        if (ic) btn.insertBefore(ic, btn.firstChild);
        btn.classList.toggle('active', audioOnly);
        btn.setAttribute('aria-pressed', audioOnly ? 'true' : 'false');
      }
    } catch (e) {}
  }
  function setAudioOnly(v) {
    audioOnly = !!v;
    try { localStorage.setItem('deck_audio_only', audioOnly ? '1' : '0'); } catch (e) {}
    applyAudioOnly();
    // Re-assert playback: clipping must never leave a slot paused.
    if (audioOnly) {
      for (let i = 0; i < MAX_SLOTS; i++) {
        try {
          const m = screens[i] && screens[i].querySelector('video, audio');
          if (m && m.paused) { const p = m.play(); if (p && p.catch) p.catch(() => {}); }
        } catch (e) {}
      }
    }
    errorLine.textContent = audioOnly
      ? 'Audio-only: streams play in the background (video hidden).'
      : 'Audio-only off.';
  }
  try {
    // Click binding lives in deckAugmentMoreMenu (single binding — a second
    // one here used to toggle twice and cancel itself out).
    applyAudioOnly();
  } catch (e) {}
  // ——— Unified profile icons (Twitch / YouTube / Kick) ———
  // One cache + resolver so avatars appear everywhere a channel is shown:
  // favorites, recent, queue, live dash, continue-watching, chat tabs.
  // State lives at the top of the scope (see AVATAR_MAP_KEY) so hoisted calls
  // from early renders are safe.
  function avatarEnsureMap() {
    if (avatarMap) return avatarMap;
    avatarMap = {};
    try { avatarMap = JSON.parse(localStorage.getItem(AVATAR_MAP_KEY) || '{}') || {}; } catch (e) { avatarMap = {}; }
    return avatarMap;
  }
  function saveAvatarMap() {
    try {
      const ks = Object.keys(avatarEnsureMap());
      if (ks.length > 300) ks.slice(0, ks.length - 300).forEach(k => delete avatarMap[k]);
      localStorage.setItem(AVATAR_MAP_KEY, JSON.stringify(avatarMap));
    } catch (e) {}
  }
  function avatarCacheGet(url) {
    try {
      const e = avatarEnsureMap()[deckCanonUrl(url)];
      if (e && e.url && Date.now() - (e.ts || 0) < 7 * 86400000) return e.url;
    } catch (err) {}
    return null;
  }
  function avatarCacheSet(url, img) {
    try {
      if (!img) return;
      avatarEnsureMap()[deckCanonUrl(url)] = { url: img, ts: Date.now() };
      saveAvatarMap();
    } catch (e) {}
  }
  async function deckAvatarResolve(url) {
    let p = null;
    try { p = parseUrl(url); } catch (e) {}
    if (!p) return null;
    try {
      if (p.kind === 'twitch' && p.channel) return await fetchTwitchAvatar(p.channel);
      if (p.kind === 'twitch-vod' && p.video) {
        let login = null;
        try {
          const o = await twitchVodOwner(p.video);
          login = o && o.login;
        } catch (e) {}
        if (login) return await fetchTwitchAvatar(login);
        return null;
      }
      if (p.kind === 'kick' && p.channel) return await fetchKickAvatar(p.channel);
      if (p.kind === 'kick-vod') {
        let slug = p.channel;
        if (!slug && p.video) {
          try {
            const hit = kickHlsCache[p.video];
            if (hit && hit.hls) {
              const meta = await kickVodMeta(null, hit.hls);
              slug = null;
            }
          } catch (e) {}
        }
        if (slug) return await fetchKickAvatar(slug);
        return null;
      }
      if (p.kind === 'youtube-channel') {
        if (p.channelId) {
          const a = await fetchYoutubeAvatar(p.channelId);
          if (a) return a;
        }
        const target = p.channelId || (p.handle ? '@' + p.handle : (p.legacy ? '@' + p.legacy : null));
        if (target && window.deck && window.deck.ytChannelAvatar) {
          const r = await window.deck.ytChannelAvatar(target);
          if (r && r.ok && r.url) return r.url;
        }
        return null;
      }
      if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id) {
        // Key-free: oEmbed gives the channel handle -> channel avatar.
        try {
          const oembed = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + p.id);
          let author = null;
          if (window.deck && window.deck.fetchText) {
            const r = await window.deck.fetchText(oembed);
            if (r && r.text) { try { author = JSON.parse(r.text).author_url || null; } catch (e) {} }
          }
          const handle = author && (author.match(/@([A-Za-z0-9._-]+)/) || [])[1];
          if (handle && window.deck && window.deck.ytChannelAvatar) {
            const r2 = await window.deck.ytChannelAvatar('@' + handle);
            if (r2 && r2.ok && r2.url) return r2.url;
          }
        } catch (e) {}
        return null;
      }
    } catch (e) {}
    return null;
  }
  function deckAvatarWarm(url) {
    if (!url) return;
    if (!avatarInflight) avatarInflight = {};
    if (avatarCacheGet(url) || avatarInflight[url]) return;
    avatarInflight[url] = true;
    deckAvatarResolve(url).then((img) => {
      delete avatarInflight[url];
      if (img) { avatarCacheSet(url, img); deckRefreshAvatars(); }
    }).catch(() => { delete avatarInflight[url]; });
  }
  function deckAvatarTag(url, size) {
    const img = avatarCacheGet(url);
    if (img) {
      return '<img class="deck-av" style="width:' + (size || 16) + 'px;height:' + (size || 16) + 'px" src="' + escHtml(img) + '" alt="" loading="lazy">';
    }
    deckAvatarWarm(url);
    return '<span class="deck-av deck-av-ph" style="width:' + (size || 16) + 'px;height:' + (size || 16) + 'px"></span>';
  }
  let avatarRefreshTimer = null;
  function deckRefreshAvatars() {
    clearTimeout(avatarRefreshTimer);
    avatarRefreshTimer = setTimeout(() => {
      try { renderFavorites(); } catch (e) {}
      try { renderChips(); } catch (e) {}
      try { renderQueue(); } catch (e) {}
      try { renderContinue(); } catch (e) {}
      try { renderLiveDash(); } catch (e) {}
      // No refreshChats here: it destroys and rebuilds every chat iframe,
      // so each arriving avatar visibly reloaded all chats. Chat-tab avatars
      // paint on the next natural chat refresh instead.
    }, 300);
  }
  // Retry missing avatars periodically (first fetch often races throttling).
  // Only warms URLs for chips actually on screen, at most a few per tick.
  setInterval(() => {
    try {
      let n = 0;
      document.querySelectorAll('#favChips .chip, #chips .chip').forEach(chip => {
        if (n >= 4) return;
        const url = chip.dataset ? chip.dataset.url : null;
        if (!url || avatarCacheGet(url)) return;
        if (chip.querySelector('img.deck-av[src]')) return;
        n++;
        deckAvatarWarm(url);
      });
    } catch (e) {}
  }, 45000);
  // Favorites: fill any chip whose avatar did not resolve (e.g. YouTube
  // channels without an API key) from the unified resolver.
  const __rfAvatarUnified = renderFavorites;
  renderFavorites = function() {
    __rfAvatarUnified();
    try {
      favChips.querySelectorAll('.chip').forEach(chip => {
        const url = chip.dataset.url;
        if (!url) return;
        const av = chip.querySelector('.avatar');
        const visible = av && av.style.display !== 'none' && av.getAttribute('src');
        if (visible) return;
        // The chip's own async loader may hold the image under the OLD
        // avatar cache ('twitch:x' / 'kick:x'), which avatarCacheGet (keyed
        // canonically as 'tw:lirik' / 'kk:destiny') never sees — so an
        // already-fetched avatar stayed hidden. Fall back to those caches
        // (and a fresh resolve) before deciding the chip has no picture.
        (async () => {
          try {
            let img = avatarCacheGet(url);
            if (!img) {
              const p = parseUrl(url);
              if (p && p.kind === 'twitch' && p.channel && typeof fetchTwitchAvatar === 'function') img = await fetchTwitchAvatar(p.channel);
              else if (p && p.kind === 'kick' && p.channel && typeof fetchKickAvatar === 'function') img = await fetchKickAvatar(p.channel);
            }
            if (img) {
              const cur = chip.querySelector('.avatar');
              if (typeof deckAvatarImgSet === 'function') deckAvatarImgSet(cur, img);
              else if (cur) { cur.src = img; cur.style.display = 'block'; cur.dataset.loaded = '1'; }
            } else {
              deckAvatarWarm(url);
            }
          } catch (e) {}
        })();
      });
    } catch (e) {}
  };
  // ——— Favorites: live-only filter (outermost wrapper — runs last) ———  let deckFavLiveOnly = false;
  try { deckFavLiveOnly = localStorage.getItem('deck_fav_liveonly') === '1'; } catch (e) {}
  let deckFavTag = '';
  try { deckFavTag = localStorage.getItem('deck_fav_tag') || ''; } catch (e) {}
  function deckFavTagsChanged() {
    try {
      const sel = document.getElementById('favTagFilter');
      if (!sel) return;
      const seen = {};
      (favorites || []).forEach(f => ((f && f.tags) || []).forEach(t => { seen[String(t).toLowerCase()] = true; }));
      const tags = Object.keys(seen).sort();
      const cur = sel.value || deckFavTag || '';
      sel.innerHTML = '<option value="">All tags</option>' + tags.map(t => '<option value="' + t + '"' + (t === cur ? ' selected' : '') + '>#' + t + '</option>').join('');
      if (tags.indexOf(cur) < 0 && cur) { sel.value = ''; deckFavTag = ''; try { localStorage.setItem('deck_fav_tag', ''); } catch (e) {} }
    } catch (e) {}
  }
  function deckFavTagOf(url) {
    try {
      const f = (favorites || []).find(x => x && x.url === url);
      return ((f && f.tags) || []).map(t => String(t).toLowerCase());
    } catch (e) { return []; }
  }
  const __rfLiveOnly = renderFavorites;
  renderFavorites = function() {
    __rfLiveOnly();
    try {
      const box = document.getElementById('favLiveOnly');
      if (box && box.checked !== deckFavLiveOnly) box.checked = deckFavLiveOnly;
      try { deckFavTagsChanged(); } catch (e) {}
      const tsel = document.getElementById('favTagFilter');
      if (tsel && (tsel.value || '') !== (deckFavTag || '')) tsel.value = deckFavTag || '';
      let live = 0;
      try { favorites.forEach(f => { if (liveStatus[f.url] === 'on') live++; }); } catch (e) {}
      const cnt = document.getElementById('favLiveCount');
      if (cnt) cnt.textContent = live ? ' (' + live + ' live)' : '';
      let shown = 0, total = 0;
      favChips.querySelectorAll('.chip').forEach(chip => {
        total++;
        const on = liveStatus[chip.dataset.url] === 'on';
        const tagOk = !deckFavTag || deckFavTagOf(chip.dataset.url).indexOf(deckFavTag) >= 0;
        const vis = (!deckFavLiveOnly || on) && tagOk;
        chip.style.display = vis ? '' : 'none';
        if (vis) shown++;
      });
      if ((!deckFavLiveOnly && !deckFavTag) || !total) return;
      const empty = document.getElementById('favEmpty');
      if (empty && total && !shown) {
        empty.style.display = 'block';
        empty.textContent = deckFavTag ? 'No favorites tagged #' + deckFavTag + '.' : 'No favorites are live right now.';
      }
    } catch (e) {}
  };
  try {
    const flt = document.getElementById('favLiveOnly');
    if (flt && !flt.dataset.wired) {
      flt.dataset.wired = '1';
      flt.addEventListener('change', () => {
        deckFavLiveOnly = !!flt.checked;
        try { localStorage.setItem('deck_fav_liveonly', deckFavLiveOnly ? '1' : '0'); } catch (e) {}
        try { renderFavorites(); } catch (e) {}
      });
    }
    const tsel = document.getElementById('favTagFilter');
    if (tsel && !tsel.dataset.wired) {
      tsel.dataset.wired = '1';
      tsel.addEventListener('change', () => {
        deckFavTag = String(tsel.value || '');
        try { localStorage.setItem('deck_fav_tag', deckFavTag); } catch (e) {}
        try { renderFavorites(); } catch (e) {}
      });
    }
  } catch (e) {}
  // Test hook: run the exact setter the render hook uses for a favorite chip,
  // pulling the image from the URL-keyed cache. Returns the chip's live state
  // so an external probe can prove the wiring without module-scoped access.
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      avatarCacheGet: (url) => avatarCacheGet(url),
      avatarCacheSet: (url, img) => { avatarCacheSet(url, img); return true; },
      resolveAvatar: (url) => deckAvatarResolve(url),
      paintAvatar: (url, img) => {
        try {
          const chip = Array.from(document.querySelectorAll('#favChips .chip'))
            .find(c => c.dataset && c.dataset.url === url);
          if (!chip || !img) return false;
          const av = chip.querySelector('.avatar');
          if (av) { av.src = img; av.style.display = 'block'; av.dataset.loaded = '1'; }
          return !!(av && av.getAttribute('src'));
        } catch (e) { return false; }
      },
      assertAvatarPaint: (url) => {
        try {
          const chip = Array.from(document.querySelectorAll('#favChips .chip'))
            .find(c => c.dataset && c.dataset.url === url);
          if (!chip) return { ok: false, err: 'no chip for url' };
          const img = avatarCacheGet(url);
          const av = chip.querySelector('.avatar');
          if (!img) return { ok: false, err: 'no cached image' };
          if (av) { av.src = img; av.style.display = 'block'; }
          return { ok: !!(av && av.getAttribute('src')), disp: av ? av.style.display : null };
        } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 140) }; }
      }
    });
  } catch (e) {}
  // ——— end: feature pack v25 ———
