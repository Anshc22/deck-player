  // Offline → latest VOD for Twitch / Kick
  async function resolveOfflineVod(raw) {
    const parsed = parseUrl(raw);
    if (!parsed) return null;
    // Never swap to an offline VOD when live status already confirms the channel is live.
    try {
      const canon = typeof deckCanonUrl === 'function' ? deckCanonUrl(raw) : raw;
      if (typeof liveStatus !== 'undefined' && (liveStatus[raw] === 'on' || liveStatus[canon] === 'on')) return null;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:live-guard', e); }
    if (parsed.kind === 'twitch' && parsed.channel && deckTwitchReads() && window.deck) {
      try {
        const ures = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(parsed.channel.toLowerCase())
        );
        const user = ures && ures.ok !== false && ures.data && ures.data.data && ures.data.data[0];
        if (!user) return null;
        // live? Only treat as offline when Helix explicitly succeeded with an empty list.
        const live = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/streams?user_id=' + encodeURIComponent(user.id)
        );
        if (!live || live.ok === false || !live.data || !Array.isArray(live.data.data)) return null;
        if (live.data.data.length) return null; // is live
        const vods = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/videos?user_id=' + encodeURIComponent(user.id) + '&type=archive&first=1'
        );
        const v = vods && vods.ok !== false && vods.data && vods.data.data && vods.data.data[0];
        if (v && v.id) {
          try { deckVodChannel[String(v.id)] = parsed.channel; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:22', e); }
          return { url: 'https://www.twitch.tv/videos/' + v.id, label: 'VOD · ' + (v.title || parsed.channel).slice(0, 40), kind: 'twitch-vod' };
        }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:25', e); }
    }
    if (parsed.kind === 'kick' && parsed.channel && window.deck) {
      try {
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(parsed.channel));
        if (!res || res.ok === false || !res.data || typeof res.data !== 'object') return null;
        const d = res.data;
        if (d.livestream) return null; // live
        // recent VODs endpoint
        const vids = await window.deck.fetchJson(
          'https://kick.com/api/v2/channels/' + encodeURIComponent(parsed.channel) + '/videos'
        );
        const list = vids && vids.data;
        const arr = Array.isArray(list) ? list : (list && list.data) || [];
        const first = arr[0];
        if (first && (first.video && first.video.uuid || first.id || first.uuid || first.slug)) {
          const id = (first.video && first.video.uuid) || first.uuid || first.id;
          // Prefer the channel-scoped page form (keeps the channel for
          // related/browser/chat) and pre-seed HLS + chat meta from the
          // list item so no hidden-window resolve is needed.
          // The uuid, not the slug: after a restart the address is all that is
          // left, and Kick's video API looks VODs up by uuid only.
          const key = id || first.slug;
          const url = 'https://kick.com/' + parsed.channel + '/videos/' + key;
          try {
            if (first.source && /^https?:/i.test(first.source)) {
              kickHlsCache[key] = { hls: first.source, title: (first.session_title || first.title || '').slice(0, 80) || null };
              try { kickHlsPersist(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod:persist', e); }
            }
            const st = first.start_time ? Date.parse(String(first.start_time).replace(' ', 'T') + 'Z') : NaN;
            if (first.channel_id && isFinite(st)) kickChatMeta[key] = { channelId: first.channel_id, vodStartMs: st };
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:52', e); }
          return { url: url, label: 'Kick VOD · ' + parsed.channel, kind: 'kick-vod' };
        }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:55', e); }
    }
    return null;
  }
  // Offline-swap channel memory: twitch.tv/videos/<id> URLs carry no
  // channel, so remember it for related/browser lookups.
  const deckVodChannel = {};


  deckHook('loadUrl', '13-offline-vod-drag-tooltips-__loadUrlVod', function(next, args) { const __loadUrlVod = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    // youtube-channel handled by previous wrapper; add VOD fallback for offline live channels
    const parsed = parseUrl(raw);
    if (parsed && (parsed.kind === 'twitch' || parsed.kind === 'kick')) {
      // Only swap to VOD if we know they're offline (optional soft try)
      try {
        const vod = await resolveOfflineVod(raw);
        if (vod && vod.url) {
          errorLine.textContent = 'Channel offline — playing latest VOD';
          setTimeout(() => { errorLine.textContent = ''; }, 2500);
          return __loadUrlVod(vod.url, targetSlot, arguments[2]);
        }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:76', e); }
    }
    return __loadUrlVod(raw, targetSlot, arguments[2]);
  }).apply(this, args); }, { order: deckWrapperOrder() });

  // Queue drag-drop from favorites / recent
  const queuePanelEl = document.getElementById('queuePanel');
  if (queuePanelEl) {
    ['dragover', 'dragenter'].forEach(ev => {
      queuePanelEl.addEventListener(ev, (e) => {
        e.preventDefault();
        queuePanelEl.classList.add('drag-over');
      });
    });
    queuePanelEl.addEventListener('dragleave', () => queuePanelEl.classList.remove('drag-over'));
    queuePanelEl.addEventListener('drop', (e) => {
      e.preventDefault();
      queuePanelEl.classList.remove('drag-over');
      const uriList = (e.dataTransfer.getData('text/uri-list') || '').split(/\r?\n/).map(s => s.trim()).find(s => s && !s.startsWith('#')) || '';
      const url = e.dataTransfer.getData('application/x-deck-fav') ||
        e.dataTransfer.getData('application/x-deck-recent') ||
        e.dataTransfer.getData('text/plain') ||
        uriList;
      if (url) {
        queuePanelEl.classList.add('open');
        const wd = window.__deckWebDrag;
        const lbl = (wd && wd.url === url && wd.title) ? wd.title : undefined;
        addToQueue(url, lbl);
      }
    });
  }
  // Make recent chips draggable with data
  const __rcDrag = renderChips;
  renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return;
    __rcDrag();
    stripDots(chips);
    chips.querySelectorAll('.chip').forEach((chip, idx) => {
      const item = deckRecentItemOf(chip, idx);
      chip.draggable = true;
      chip.addEventListener('dragstart', (e) => {
        const u = item && item.url;
        if (!u) return;
        e.dataTransfer.setData('application/x-deck-recent', u);
        e.dataTransfer.setData('text/plain', u);
        e.dataTransfer.effectAllowed = 'copy';
      });
    });
    // fix icons: resolve from the chip URL, never label-sniffing with a
    // YouTube default (X / TikTok / direct links got the wrong brand).
    chips.querySelectorAll('.chip').forEach((chip) => {
      const label = chip.querySelector('.label');
      const url = (chip.dataset && chip.dataset.url) || '';
      let pk = 'other';
      try { pk = (typeof deckSiteKey === 'function') ? deckSiteKey(url) : 'other'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:125', e); }
      let html = '';
      try { html = (typeof deckSiteIcon === 'function') ? deckSiteIcon(url, '', 'dk-plat') : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:127', e); }
      if (html) {
        const tmp = document.createElement('span');
        tmp.innerHTML = html;
        const node = tmp.firstChild;
        if (node) {
          node.classList.add('platform-ico');
          const old = chip.querySelector('.platform-ico');
          if (old) old.replaceWith(node);
          else if (label) chip.insertBefore(node, label);
        }
      }
      chip.classList.add('kind-' + pk);
    });
  };

  // Initial chips/favorites render runs once in 211-audit-fixes after all decorators install.


  // Dedicated tooltip helper
  function tip(el, text, pos) {
    if (!el || !text) return el;
    if (el.hasAttribute('data-no-tooltip') || (el.closest && el.closest('#favChips'))) return el;
    if (el.getAttribute('data-tip') !== text) el.setAttribute('data-tip', text);
    if (pos && el.getAttribute('data-tip-pos') !== pos) el.setAttribute('data-tip-pos', pos);
    return el;
  }
  // Apply tips to static controls
  tip(document.getElementById('layoutToggle'), 'Cycle 1 / 2 / 4 stream layout');
  tip(document.getElementById('focusToggle'), 'Focus active slot (dim others)');
  tip(document.getElementById('chatToggle'), 'Show or hide chat panel');
  tip(document.getElementById('settingsBtn'), 'Settings — API keys, OAuth, speeds');
  tip(document.getElementById('pinToggle'), 'Keep window always on top');
  tip(document.getElementById('moreBtn'), 'More actions', 'below');
  tip(document.getElementById('pasteBtn'), 'Paste a URL from the clipboard into the address bar');
  tip(document.getElementById('openFileBtn'), 'Open local MP3 / MP4 / media file');
  tip(document.getElementById('favAddBtn'), 'Pin current URL to favorites');
  tip(document.getElementById('stopBtn'), 'Stop all streams');
  tip(document.getElementById('undoCloseBtn'), 'Undo last closed stream');
  // resizer uses float tip
  // vResizer uses float tip
  tip(document.getElementById('libraryToggle'), 'Collapse or expand library');
  tip(document.getElementById('presetsBtn'), 'Save / load layout presets');
  tip(document.getElementById('librarySearch'), 'Search favorites, recent, history, notes', 'below');

  // askText — Electron has no window.prompt (it silently returns undefined),
  // so every text input goes through this small modal instead. Resolves with
  // the string, or null when cancelled.
  let __askResolve = null;
  function askText(title, initial, hint) {
    __wireAsk();
    return new Promise((resolve) => {
      const back = document.getElementById('askModal');
      const tEl = document.getElementById('askTitle');
      const hEl = document.getElementById('askHint');
      const inp = document.getElementById('askInput');
      if (!back || !inp) { resolve(null); return; }
      if (__askResolve) { const prev = __askResolve; __askResolve = null; try { prev(null); } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); } }
      __askResolve = resolve;
      // A long title with instructions in brackets ("Sleep timer (minutes, or
      // "end" …)") wraps into a wall: the brackets move to the hint line.
      const m = String(title || '').match(/^(.{3,}?)\s*\(([^()]{4,})\)\s*$/);
      if (m && title.length > 34) {
        title = m[1];
        const note = m[2].charAt(0).toUpperCase() + m[2].slice(1);
        hint = note + (/[.!?]$/.test(note) ? '' : '.') + (hint ? ' ' + hint : '');
      }
      if (tEl) tEl.textContent = title || 'Input';
      if (hEl) { hEl.textContent = hint || ''; hEl.style.display = hint ? 'block' : 'none'; }
      inp.value = (initial === undefined || initial === null) ? '' : String(initial);
      back.classList.add('open');
      setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:196', e); } }, 40);
    });
  }
  function deckConfirm(title, hint, okLabel) {
    __wireAsk();
    document.dispatchEvent(new Event('deck-hide-tooltip'));
    const inp = document.getElementById('askInput');
    const okB = document.getElementById('askOk');
    if (inp) inp.style.display = 'none';
    if (okB) okB.textContent = okLabel || 'OK';
    setTimeout(() => { try { okB && okB.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:204', e); } }, 60);
    return askText(title, '', hint).then((v) => {
      if (inp) inp.style.display = '';
      if (okB) okB.textContent = 'OK';
      return v !== null;
    });
  }
  function __askClose(val) {
    const back = document.getElementById('askModal');
    const alt = document.getElementById('askAlt');
    if (alt) { alt.style.display = 'none'; alt.textContent = 'Add to queue'; }
    const alt2 = document.getElementById('askAlt2');
    if (alt2) { alt2.style.display = 'none'; alt2.textContent = 'Add to library'; }
    if (back) back.classList.remove('open');
    const r = __askResolve; __askResolve = null;
    if (r) r(val);
  }
  function __wireAsk() {
    const mounted = deckMountTemplate('askModal');
    if (!mounted || mounted.dataset.wired) return;
    mounted.dataset.wired = '1';
    const back = document.getElementById('askModal');
    const inp = document.getElementById('askInput');
    const ok = document.getElementById('askOk');
    const alt = document.getElementById('askAlt');
    const cancel = document.getElementById('askCancel');
    if (!back || !inp) return;
    if (ok) ok.addEventListener('click', () => __askClose(inp.value));
    if (alt) alt.addEventListener('click', () => __askClose('__alt__'));
    const alt2 = document.getElementById('askAlt2');
    if (alt2) alt2.addEventListener('click', () => __askClose('__alt2__'));
    if (cancel) cancel.addEventListener('click', () => __askClose(null));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); __askClose(inp.value); }
      else if (e.key === 'Escape') { e.preventDefault(); __askClose(null); }
    });
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && back.classList.contains('open')) { e.preventDefault(); e.stopPropagation(); __askClose(null); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && __askResolve && back.classList.contains('open')) { e.preventDefault(); e.stopPropagation(); __askClose(null); }
    }, true);
    back.addEventListener('mousedown', (e) => { if (e.target === back) __askClose(null); });
  }
  // Avatar via main-process proxy (avoids CDN/load issues)
  async function loadAvatarImg(url) {
    if (!url || !window.deck || !window.deck.fetchImageData) return url;
    try {
      const res = await window.deck.fetchImageData(url);
      if (res && res.ok && res.dataUrl) return res.dataUrl;
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:240', e); }
    return url;
  }

  // Failed lookups are remembered for a while and concurrent lookups share one
  // request — without this every chip re-render re-fired the IPC calls.
  const avatarMiss = {};
  const avatarInflightMap = {};
  const AVATAR_MISS_MS = 30 * 60 * 1000;
  function avatarOnce(key, fn) {
    try {
      const hit = (typeof avatarCacheRead === 'function') ? avatarCacheRead(key) : avatarCache[key];
      if (hit) return Promise.resolve(hit);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:253', e); }
    if (avatarMiss[key] && Date.now() - avatarMiss[key] < AVATAR_MISS_MS) return Promise.resolve(null);
    if (avatarInflightMap[key]) return avatarInflightMap[key];
    const p = Promise.resolve().then(fn).catch(() => null).then((img) => {
      delete avatarInflightMap[key];
      if (!img) avatarMiss[key] = Date.now();
      return img || null;
    });
    avatarInflightMap[key] = p;
    return p;
  }
  try {
    if (window.deck && window.deck.onSettingsChanged) {
      window.deck.onSettingsChanged(() => { Object.keys(avatarMiss).forEach(k => delete avatarMiss[k]); });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:268', e); }

  fetchTwitchAvatar = function(login) {
    if (!login || !window.deck) return Promise.resolve(null);
    const key = 'twitch:' + String(login).toLowerCase();
    return avatarOnce(key, () => fetchTwitchAvatarNow(login, key));
  };
  async function fetchTwitchAvatarNow(login, key) {
    const save = (img) => { try { if (typeof avatarCacheWrite === 'function') avatarCacheWrite(key, img); else { avatarCache[key] = img; saveAvatars(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:276', e); } };
    try {
      // Dedicated main-process Helix call (Client-ID + optional OAuth)
      let row = null;
      if (window.deck.twitchUser) {
        const res = await window.deck.twitchUser(login);
        row = res && res.data && res.data.data && res.data.data[0];
      }
      if (!row) {
        const res = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(String(login).toLowerCase())
        );
        row = res && res.data && res.data.data && res.data.data[0];
      }
      let img = row && row.profile_image_url;
      if (img) {
        img = await loadAvatarImg(img);
        save(img);
        return img;
      }
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:296', e); }
    // Key-free public reader (no Client-ID needed).
    try {
      if (window.deck.twitchPublic) {
        const r = await window.deck.twitchPublic({ op: 'user', login: String(login).toLowerCase() });
        if (r && r.ok && r.avatar) {
          const img = await loadAvatarImg(r.avatar);
          save(img);
          return img;
        }
      }
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:307', e); }
    return null;
  }

  fetchKickAvatar = function(slug) {
    if (!slug || !window.deck) return Promise.resolve(null);
    const key = 'kick:' + String(slug).toLowerCase();
    return avatarOnce(key, () => fetchKickAvatarNow(slug, key));
  };
  async function fetchKickAvatarNow(slug, key) {
    try {
      const res = await window.deck.fetchJson(
        'https://kick.com/api/v2/channels/' + encodeURIComponent(slug)
      );
      const d = res && res.data;
      // Profile photo only — never banners/thumbnails (wrong image).
      let img = d && d.user && (d.user.profile_pic || d.user.profilepic);
      if (typeof img === 'object' && img && img.url) img = img.url;
      if (img) {
        img = await loadAvatarImg(String(img));
        try { if (typeof avatarCacheWrite === 'function') avatarCacheWrite(key, img); else { avatarCache[key] = img; saveAvatars(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:327', e); }
        return img;
      }
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:330', e); }
    return null;
  }

  // Retry missing artwork on mounted rows without rebuilding the Library.
  function deckFavAvatarDecorate() {
    favChips.querySelectorAll('.chip').forEach(async (chip) => {
      tip(chip, (chip.title || chip.querySelector('.label')?.textContent || '') + ' — drag to slot or queue', 'below');
      const labelEl = chip.querySelector('.label');
      let av = chip.querySelector('.avatar');
      if (!av) {
        av = document.createElement('img');
        av.className = 'avatar';
        av.alt = '';
        av.style.display = 'none';
        if (labelEl) chip.insertBefore(av, labelEl);
      }
      if (av.dataset.loaded === '1') return;
      // Resolve from the chip URL — never from display text (labels carry
      // "Platform · " prefixes like "Twitch · lirik" that poison login/slug
      // lookups with bogus keys such as "Twitch" or "Kick · x").
      const url = (chip.dataset && chip.dataset.url) || '';
      let img = null;
      // Cached avatars go in synchronously, before the first paint: awaiting
      // them made every re-render paint the chips bare, then pop the avatars
      // in (chips visibly blinked and shifted on each live-status refresh).
      try { img = url && typeof avatarCacheGet === 'function' ? avatarCacheGet(url) : null; } catch (e) { img = null; }
      if (img) { try { deckAvatarImgSet(av, img); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:359', e); } return; }
      if (!await deckNear(chip) || !chip.isConnected) return;
      try {
        if (url && typeof deckAvatarResolve === 'function') {
          img = await deckAvatarResolve(url);
        } else if (url && typeof parseUrl === 'function') {
          const p = parseUrl(url);
          if (p && p.kind === 'twitch' && p.channel && typeof fetchTwitchAvatar === 'function') img = await fetchTwitchAvatar(p.channel);
          else if (p && p.kind === 'kick' && p.channel && typeof fetchKickAvatar === 'function') img = await fetchKickAvatar(p.channel);
        }
      } catch (e) { img = null; }
      if (img && chip.isConnected) {
        try {
          if (typeof deckAvatarImgSet === 'function') deckAvatarImgSet(av, img);
          else { av.src = img; av.style.display = 'block'; av.dataset.loaded = '1'; }
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:373', e2); }
      }
    });
  }
  const __rfAv2 = renderFavorites;
  renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return; const result=__rfAv2.apply(this,arguments);deckFavAvatarDecorate();return result; };

  // Status line tip for Spotify login
  tip(document.getElementById('urlInput'), 'Paste YouTube, Twitch, Kick, Spotify, or local file path', 'below');

  // Settings/cache initialization can finish after the first list paint.
  setTimeout(() => { try { deckFavAvatarDecorate(); } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:382', e); } }, 2500);
  setTimeout(() => { try { deckFavAvatarDecorate(); } catch(e){ if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:383', e); } }, 8000);


  // FINAL YouTube channel resolver — skip Shorts (≤180s), prefer live then long-form
  resolveYoutubeChannel = async function(parsed) {
    if (!parsed || parsed.kind !== 'youtube-channel') return parsed;
    if (parsed.id && parsed._longFormOk) return parsed;
    parsed._resolveError = null;
    // Live first: a key-free detection already pinned the live video id.
    try {
      const liveId = (parsed.channelId && ytLiveVideo['https://www.youtube.com/channel/' + parsed.channelId]) ||
        (parsed.handle && ytLiveVideo['https://www.youtube.com/@' + parsed.handle]);
      if (liveId) {
        parsed.id = liveId;
        parsed._longFormOk = true;
        parsed._isLive = true;
        if (!parsed.label || /youtube\.com|YouTube · /i.test(parsed.label)) parsed.label = 'LIVE · ' + (parsed.handle || parsed.channelId || 'YouTube channel');
        return parsed;
      }
      if (window.deck && window.deck.ytChannelLive) {
        const target = parsed.channelId || (parsed.handle ? '@' + parsed.handle : (parsed.legacy ? '@' + parsed.legacy : null));
        if (target) {
          const lr = await window.deck.ytChannelLive(target);
          if (lr && lr.ok && lr.live && lr.videoId) {
            parsed.id = lr.videoId;
            parsed._longFormOk = true;
            parsed._isLive = true;
            if (!parsed.label || /youtube\.com|YouTube · /i.test(parsed.label)) parsed.label = 'LIVE · ' + (parsed.handle || target);
            return parsed;
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:415', e); }
    const noteApiErr = (r) => {
      if (r && r.ok === false && !parsed._resolveError) {
        parsed._resolveError = String(r.error || ('HTTP ' + r.status) || 'YouTube API error').slice(0, 140);
      }
    };
    let channelId = parsed.channelId;
    if (!channelId && appSettings.youtubeApiKey && window.deck) {
      try {
        if (parsed.handle) {
          const res = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/channels?part=id,snippet&forHandle=' + encodeURIComponent(parsed.handle) +
            '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          if (res && res.ok && res.data && res.data.items && res.data.items[0]) {
            channelId = res.data.items[0].id;
            parsed.channelId = channelId;
            if (res.data.items[0].snippet && res.data.items[0].snippet.title)
              parsed.label = 'YouTube · ' + res.data.items[0].snippet.title;
          }
        } else if (parsed.legacy) {
          const res = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&q=' + encodeURIComponent(parsed.legacy) +
            '&maxResults=1&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          const id = res && res.data && res.data.items && res.data.items[0] && res.data.items[0].snippet && res.data.items[0].snippet.channelId;
          if (id) { channelId = id; parsed.channelId = id; }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:443', e); }
    }
    if (!channelId && parsed.channelId) channelId = parsed.channelId;

    function parseDur(iso) {
      const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
      if (!m) return 0;
      return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    }

    if (channelId && appSettings.youtubeApiKey && window.deck) {
      try {
        // 1) Live
        let res = await window.deck.fetchJson(
          'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
          '&eventType=live&type=video&maxResults=1&key=' + encodeURIComponent(appSettings.youtubeApiKey)
        );
        noteApiErr(res);
        let vid = res && res.data && res.data.items && res.data.items[0] && res.data.items[0].id && res.data.items[0].id.videoId;
        if (vid) {
          parsed.id = vid;
          parsed._longFormOk = true;
          if (res.data.items[0].snippet) parsed.label = 'LIVE · ' + (res.data.items[0].snippet.title || '').slice(0, 40);
          return parsed;
        }

        // 2) Latest up to 15 videos, then keep only duration > 180s
        res = await window.deck.fetchJson(
          'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
          '&order=date&type=video&maxResults=15&key=' + encodeURIComponent(appSettings.youtubeApiKey)
        );
        noteApiErr(res);
        const items = (res && res.data && res.data.items) || [];
        const ids = items.map(it => it.id && it.id.videoId).filter(Boolean);
        if (ids.length) {
          const det = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=' + ids.map(encodeURIComponent).join(',') +
            '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          noteApiErr(det);
          const dets = (det && det.data && det.data.items) || [];
          // Skip actual YouTube Shorts when Shorts are hidden, but keep regular
          // horizontal videos <=3 min (such as trailers or clips).
          const allowShorts = typeof deckShowShorts === 'function' && deckShowShorts();
          let shortSet = new Set();
          if (!allowShorts) {
            const shortCands = dets.filter(v => {
              const d = parseDur(v.contentDetails && v.contentDetails.duration);
              return d > 0 && d <= 180;
            }).map(v => v.id).filter(Boolean);
            if (shortCands.length && window.deck && typeof window.deck.ytShorts === 'function') {
              try {
                const sr = await window.deck.ytShorts(shortCands);
                if (sr && sr.shorts && typeof sr.shorts === 'object') {
                  Object.keys(sr.shorts).forEach(k => { if (sr.shorts[k]) shortSet.add(k); });
                }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:ytShorts', e); }
            }
          }
          let pick = dets.find(v => allowShorts || !shortSet.has(v.id));
          if (!pick) {
            // Try medium/long search as extra pass
            for (const dur of ['medium', 'long']) {
              const r2 = await window.deck.fetchJson(
                'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
                '&order=date&type=video&videoDuration=' + dur + '&maxResults=5&key=' + encodeURIComponent(appSettings.youtubeApiKey)
              );
              noteApiErr(r2);
              const id2 = r2 && r2.data && r2.data.items && r2.data.items[0] && r2.data.items[0].id && r2.data.items[0].id.videoId;
              if (id2) {
                const d2 = await window.deck.fetchJson(
                  'https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=' + encodeURIComponent(id2) +
                  '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
                );
                noteApiErr(d2);
                const v2 = d2 && d2.data && d2.data.items && d2.data.items[0];
                if (v2 && parseDur(v2.contentDetails && v2.contentDetails.duration) > 180) {
                  pick = v2;
                  break;
                }
              }
            }
          }
          if (pick) {
            parsed.id = pick.id;
            parsed._longFormOk = true;
            parsed.label = 'YouTube · ' + ((pick.snippet && pick.snippet.title) || '').slice(0, 40);
          } else {
            // No long-form found — do not pick a short; leave id empty so UI can show message
            parsed.id = null;
            parsed._noLongForm = true;
          }
        } else if (!parsed._resolveError) {
          parsed._resolveError = 'channel returned no recent videos';
        }
      } catch (e) {
        if (!parsed._resolveError) parsed._resolveError = String((e && e.message) || e).slice(0, 140);
      }
    }
    // No API key (or API failed): RSS fallback gives the latest video id.
    // RSS has no durations/live info — plain latest, clearly labeled.
    if (!parsed.id && channelId && /^UC[\w-]{20,}$/.test(channelId) && window.deck && window.deck.fetchText) {
      try {
        const rss = await window.deck.fetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId));
        const m = rss && rss.text && rss.text.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
        if (m) {
          parsed.id = m[1];
          parsed._rssFallback = true;
          parsed._longFormOk = true;
          parsed.label = (parsed.label || 'YouTube') + ' · latest';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:537', e); }
    }
    parsed.channelId = channelId || parsed.channelId;
    return parsed;
  };

  // Explicit video URLs (including clips ≤3 min and direct /shorts/ links) must
  // always open the exact video requested — never hijack them to another upload
  // from the same channel. Discovery lists still filter Shorts via deckShowShorts().
  // YouTube clip URLs (youtube.com/clip/<id>) resolve to their source videoId
  // and start time so they play in the native YouTube embed instead of a webpage.
  deckHook('loadUrl', '13-offline-vod-drag-tooltips-__loadUrlYtClip', function(next, args) {
    const __loadUrlYtClip = function() { return next(Array.from(arguments)); };
    return (async function(raw, targetSlot) {
      const parsed = typeof parseUrl === 'function' ? parseUrl(raw) : null;
      if (parsed && parsed.kind === 'youtube-clip' && parsed.clipId && window.deck && window.deck.fetchText) {
        try {
          errorLine.textContent = 'Resolving YouTube clip…';
          const res = await window.deck.fetchText('https://www.youtube.com/clip/' + encodeURIComponent(parsed.clipId));
          errorLine.textContent = '';
          const html = (res && res.text) || '';
          const tm = html.match(/"startTimeMs"\s*:\s*"(\d+)"/);
          const idM = html.match(/"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/);
          if (idM && idM[1]) {
            const startSec = tm && tm[1] ? Math.floor(Number(tm[1]) / 1000) : 0;
            const watchUrl = 'https://www.youtube.com/watch?v=' + idM[1] + (startSec > 0 ? '&t=' + startSec + 's' : '');
            return __loadUrlYtClip(watchUrl, targetSlot, arguments[2]);
          }
        } catch (e) {
          errorLine.textContent = '';
          if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:ytclip', e);
        }
        if (typeof deckWebsiteOpen === 'function') return deckWebsiteOpen(raw, targetSlot, arguments[2]);
      }
      return __loadUrlYtClip.apply(this, arguments);
    }).apply(this, args);
  }, { order: deckWrapperOrder() });

  // Recent chips: avatars + no dots + platform icons
  const __rcFinal = renderChips;
  renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return;
    __rcFinal();
    // Rebuild enrichment on #chips children
    const nodes = chips.querySelectorAll('.chip');
    const list = recent.filter(item => {
      try {
        if (typeof matchesQuery === 'function') return matchesQuery(item.label) || matchesQuery(item.url);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:589', e); }
      return true;
    }).slice(0, 6);

    nodes.forEach(async (chip, idx) => {
      const item = deckRecentItemOf(chip, idx) || list[idx];
      if (!item) return;
      // remove color dots
      chip.querySelectorAll('.dot').forEach(d => d.remove());
      chip.classList.add('kind-' + (item.kind || 'other'));
      chip.draggable = true;

      const label = chip.querySelector('.label');
      // platform icon from the URL (label-sniffing defaulted everything
      // unknown to YouTube — X posts, TikTok, direct links).
      let pk = 'other';
      try { pk = (typeof deckSiteKey === 'function') ? deckSiteKey(item.url, item.kind) : 'other'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:605', e); }
      let html = '';
      try { html = (typeof deckSiteIcon === 'function') ? deckSiteIcon(item.url, item.kind, 'dk-plat') : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:607', e); }
      if (html) {
        const tmp = document.createElement('span');
        tmp.innerHTML = html;
        const node = tmp.firstChild;
        if (node) {
          node.classList.add('platform-ico');
          const old = chip.querySelector('.platform-ico');
          if (old) old.replaceWith(node);
          else if (label) chip.insertBefore(node, label);
        }
      }

      // avatar
      let av = chip.querySelector('.avatar');
      if (!av && label) {
        av = document.createElement('img');
        av.className = 'avatar';
        av.alt = '';
        av.style.display = 'none';
        chip.insertBefore(av, label);
      }
      if (av && !av.dataset.loaded) {
        if (!await deckNear(chip)) return;
        let img = null;
        if (pk === 'twitch') {
          const login = ((item.url || '').match(/twitch\.tv\/([A-Za-z0-9_]+)/i) || [])[1]
            || ((item.label || '').match(/twitch\.tv\/([A-Za-z0-9_]+)/i) || [])[1];
          if (login && typeof fetchTwitchAvatar === 'function') img = await fetchTwitchAvatar(login);
        } else if (pk === 'kick') {
          const slug = ((item.url || '').match(/kick\.com\/([A-Za-z0-9_]+)/i) || [])[1];
          if (slug && typeof fetchKickAvatar === 'function') img = await fetchKickAvatar(slug);
        } else if (pk === 'youtube') {
          const ch = ((item.url || '').match(/channel\/(UC[\w-]+)/) || [])[1];
          if (ch && typeof fetchYoutubeAvatar === 'function') img = await fetchYoutubeAvatar(ch);
        }
        if (img) {
          av.src = img;
          av.style.display = 'block';
          av.dataset.loaded = '1';
        }
      }

      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-deck-recent', item.url);
        e.dataTransfer.setData('text/plain', item.url);
        e.dataTransfer.effectAllowed = 'copy';
      });
    });
  };

  try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:657', e); }


  // Floating tooltips for thin controls (resizers)
  (function() {
    let tipEl = document.getElementById('deckFloatTip');
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.id = 'deckFloatTip';
      tipEl.className = 'deck-float-tip';
      document.body.appendChild(tipEl);
    }
    let resizerHideT = 0;
    function showFloatTip(target, text, e) {
      if(typeof deckCtxPreviewOwner==='function'&&deckCtxPreviewOwner()===tipEl)return;
      // Release the shared media-card owner before the resizer uses its box.
      document.dispatchEvent(new Event('deck-hide-tooltip'));
      clearTimeout(resizerHideT);
      tipEl._resizerTipSource=target;
      tipEl.textContent = text;
      if (!tipEl.classList.contains('show')) tipEl.classList.add('show');
      const maxW = Math.max(140, window.innerWidth - 24);
      tipEl.style.maxWidth = Math.min(320, maxW) + 'px';
      const tw = tipEl.offsetWidth;
      const th = tipEl.offsetHeight;
      const x = (e && e.clientX) || (target.getBoundingClientRect().left + 12);
      const y = (e && e.clientY) || target.getBoundingClientRect().top;
      const pad = 12;
      let left = x + pad;
      if (left + tw > window.innerWidth - 8) left = x - tw - pad;
      let top = y - 40;
      if (top < 8) top = y + 20;
      const maxTop = window.innerHeight - th - 8;
      if (top > maxTop) top = Math.max(8, maxTop);
      left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
      tipEl.style.left = left + 'px';
      tipEl.style.top = top + 'px';
      try {
        const rawAh = localStorage.getItem('deck_tooltip_autohide');
        const parsedAh = rawAh == null || rawAh === '' ? 1500 : Number(rawAh);
        const ahMs = Number.isFinite(parsedAh) ? Math.max(0, Math.min(30000, parsedAh)) : 1500;
        if (ahMs > 0) resizerHideT = setTimeout(hideFloatTip, ahMs);
      } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); }
    }
    function hideFloatTip() {
      clearTimeout(resizerHideT); resizerHideT = 0;
      if(!tipEl._resizerTipSource)return;
      tipEl._resizerTipSource=null;
      tipEl.classList.remove('show');
    }
    document.addEventListener('mouseleave', hideFloatTip);
    window.addEventListener('blur', hideFloatTip);
    document.addEventListener('visibilitychange', () => { if (document.hidden) hideFloatTip(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideFloatTip(); });
    const pairs = [
      [document.getElementById('resizer'), 'Drag left/right to resize chat · double-click to reset'],
      [document.getElementById('vResizer'), 'Drag up/down to resize player height · double-click to reset']
    ];
    pairs.forEach(([el, text]) => {
      if (!el) return;
      el.removeAttribute('data-tip');
      el.removeAttribute('data-tip-pos');
      el.addEventListener('mouseenter', (e) => showFloatTip(el, text, e));
      el.addEventListener('mousemove', (e) => showFloatTip(el, text, e));
      el.addEventListener('mouseleave', hideFloatTip);
      el.addEventListener('mousedown', hideFloatTip);
    });
  })();

  // Unified data-tip tooltips — rendered in the body-level float tip so
  // overflow:auto/scroll ancestors (chips, library, chat) and stacking
  // contexts can never clip or cover them. Covers every data-tip element,
  // including ones added later (chips re-render). Native title attributes
  // are suppressed while the custom bubble is up to avoid doubles.
  (function() {
    const tipEl = document.getElementById('deckFloatTip');
    if (!tipEl) return;
    let cur = null;
    let tipSession = 0;
    let mediaPaint = null;
    function suppressTitle(el) {
      if (el && el.hasAttribute && el.hasAttribute('title')) {
        el.setAttribute('data-orig-title', el.getAttribute('title'));
        el.removeAttribute('title');
      }
    }
    let pinned = false, showTimer = 0, pendingTip = null;
    let describedSource = null, ownsDescription = false;
    function describeTextTip(el) {
      const ids=(el.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);
      describedSource=el;ownsDescription=!ids.includes(tipEl.id);
      if(ownsDescription)el.setAttribute('aria-describedby',[...ids,tipEl.id].join(' '));
      tipEl.setAttribute('role','tooltip');
    }
    function clearTextDescription() {
      if(describedSource&&ownsDescription){const ids=(describedSource.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!==tipEl.id);if(ids.length)describedSource.setAttribute('aria-describedby',ids.join(' '));else describedSource.removeAttribute('aria-describedby');}
      describedSource=null;ownsDescription=false;tipEl.removeAttribute('role');
    }
    // Observe only the active source and its ancestors, not every style
    // mutation in the app. Closing/collapsing a panel must release its card
    // and player even when the pointer has not moved (or the card is pinned).
    let sourceUrl = null;
    function sourceVisible(el) {
      const dialog=typeof uaTopDialog==='function'?uaTopDialog():null;
      return !!(el && !el.closest('[data-no-tooltip]') && (!dialog||dialog.contains(el)) && el.isConnected && el.getClientRects().length &&
        el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
    }
    // A preview being read or scrolled with the pointer/keyboard must not be
    // dismissed because its source row briefly re-rendered underneath it.
    function tipMenuHeld() {
      return typeof deckCtxPreviewOwner==='function'&&deckCtxPreviewOwner()===tipEl;
    }
    let watchClickHoldUntil = 0;
    document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('#deckThumbWatchBtn')) { watchClickHoldUntil = Date.now() + 900; clearTimeout(hideT); } }, true);
    function inTipOrWatch(el) { return !!(el && (tipEl.contains(el) || (el.closest && el.closest('#deckThumbWatchBtn')))); }
    function tipPointerHeld() {
      try { const wb = document.getElementById('deckThumbWatchBtn'); const wbHeld = !!(wb && wb.classList.contains('show') && (wb.matches(':hover') || wb.matches(':focus-visible'))); return !!(Date.now() < watchClickHoldUntil || tipMenuHeld() || tipEl.matches(':hover') || isKeyboardFocused(tipEl) || wbHeld); } catch (_) { return false; }
    }
    const sourceObserver = new MutationObserver(() => {
      if (!cur || cur === tipEl) return;
      const sameNode = cur.isConnected && sourceVisible(cur);
      const nowUrl = cur.getAttribute ? cur.getAttribute('data-tip-url') : null;
      if (sameNode) {
        // Same node still on screen:
        // - Adding data-tip-url to a plain-tip element upgrades it to a media card.
        // - Stripping data-tip-url drops the stale media card (re-showing as plain tip if applicable).
        // - Unchanged data-tip-url (both null or same URL) just re-places without flashing.
        // - A recycled node for a different URL falls through to hide/rehover.
        if (nowUrl && !sourceUrl) { showNow(cur); return; }
        if (nowUrl === null && sourceUrl) {
          if (!tipPointerHeld()) {
            const target = cur;
            const hasPlain = target.hasAttribute('data-tip') || target.hasAttribute('data-tip-img');
            const follow = !pinned && !document.hidden;
            hide(true);
            if (hasPlain && sourceVisible(target)) showNow(target);
            else if (follow) rehover();
          }
          return;
        }
        if (nowUrl === sourceUrl) { place(); return; }
      }
      if (!sameNode) {
        const list=tipEl.classList.contains('section-preview')&&tipEl.querySelector('.section-preview-items');
        const replacement=list?Array.from(list._box?.querySelectorAll(':scope > .lg-head')||[]).find(head=>head.dataset.lgKey===list._key):null;
        // A heading can briefly retain detached members during regrouping.
        // Its final replacement is followed after the list finishes rebuilding.
        if(replacement&&replacement!==cur&&sourceVisible(replacement)&&replacement._lgItems?.some(el=>typeof DeckWindowedList!=='undefined'?DeckWindowedList.contains(el):el.isConnected)){show(replacement);return;}
        if (tipPointerHeld()) return;
        // Identity follow: lists rebuild rows constantly (live badges tick,
        // thumbnails land). Adopt the replacement node for the same item
        // instead of flashing hide+show on every rebuild.
        const idAttr = cur.getAttribute ? (cur.getAttribute('data-tip-url') || cur.getAttribute('data-url') || cur.getAttribute('data-drag-url')) : null;
        if (idAttr) {
          let scope = cur.parentElement;
          while (scope && !scope.isConnected) scope = scope.parentElement;
          const pool = Array.from((scope || document).querySelectorAll('[data-tip-url], [data-url], [data-drag-url]'));
          const cand = pool.find(el => el !== cur && el !== tipEl && !tipEl.contains(el) && (el.getAttribute('data-tip-url') || el.getAttribute('data-url') || el.getAttribute('data-drag-url')) === idAttr && sourceVisible(el) && (!lastXY || (() => { const r = el.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - lastXY[0]) < 200 && Math.abs(r.top + r.height / 2 - lastXY[1]) < 200; })()));
          if (cand) {
            const prevSourceUrl = sourceUrl;
            cur = cand;
            suppressTitle(cand);
            watchSource(cand);
            if (!sourceUrl && prevSourceUrl && tipEl.classList.contains('media-tip')) sourceUrl = prevSourceUrl;
            try { clearTimeout(hideT); } catch (_) {}
            place();
            return;
          }
        }
      }
      if (tipPointerHeld()) return;
      const follow = !pinned && !document.hidden;
      hide(true);
      if (follow) rehover();
    });
    function watchSource(el) {
      sourceObserver.disconnect(); sourceUrl = el.getAttribute('data-tip-url');
      for (let node = el; node; node = node.parentElement) {
        sourceObserver.observe(node, { childList: true, attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'open', 'data-tip-url'] });
      }
    }
    const tipPreference = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch (_) { return fallback; } };
    function decorateTip(el) {
      if(el?.classList.contains('lg-head'))DeckStartup.ensure('preview-tools');
      document.dispatchEvent(new CustomEvent('deck-tooltip-shown', { detail: { source: el } }));
      const ready=()=>document.dispatchEvent(new CustomEvent('deck-tooltip-ready',{detail:{source:el}}));
      tipEl.style.fontSize = tipPreference('deck_tooltip_size', 'normal') === 'large' ? '14px' : tipPreference('deck_tooltip_size', 'normal') === 'compact' ? '11px' : '';
      if (tipPreference('deck_tooltip_pin', '1') === '0' || !tipEl.matches('.media-tip,.tip-rich')) {ready();return;}
      let controls = tipEl.querySelector('.deck-tooltip-actions');
      if (!controls) {
        controls = document.createElement('div'); controls.className = 'deck-tooltip-actions';
        const pin = document.createElement('button'); pin.type = 'button'; pin.className = 'deck-tip-pin';
        pin.onclick = event => { event.stopPropagation(); pinned = !pinned; decorateTip(cur||el); };
        const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close'; close.onclick = () => hide(true);
        close.title='Close this preview';
        controls.append(pin, close); tipEl.append(controls);
      }
      const pin = controls.querySelector('.deck-tip-pin'); pin.textContent = pinned ? 'Unpin preview' : 'Pin preview'; pin.setAttribute('aria-pressed', String(pinned));
      pin.title=pinned?'Let this preview close when you leave it':'Keep this preview open while using other controls';
      tipEl.classList.toggle('tip-pinned', pinned);
      ready();
    }
    const refreshMedia = event => {
      try {
        const url = cur && (cur.getAttribute('data-tip-url') || sourceUrl);
        if (url && mediaPaint && ((event?.detail?.all) || (Array.isArray(event?.detail?.urls) && event.detail.urls.some(u => deckVinfoKey(u) === deckVinfoKey(url))))) mediaPaint();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:719', e); }
    };
    window.addEventListener('deck-media-info',refreshMedia);
    window.addEventListener('deck-tooltip-refresh',refreshMedia);
    window.addEventListener('deck-watch-changed',refreshMedia);
    let lastXY = null;
    let hideT = 0;
    function isInteractiveCard() {
      return tipEl.classList.contains('media-tip') || tipEl.classList.contains('section-preview') || tipEl.classList.contains('has-rows') || !!tipEl.querySelector('.deck-tooltip-actions');
    }
    function isKeyboardFocused(el) {
      try { return !!(el && el.contains(document.activeElement) && document.activeElement?.matches?.(':focus-visible')); } catch (_) { return false; }
    }
    // Plain text tooltips dismiss immediately on leave; interactive cards get a
    // short grace period so crossing the gap onto their rows does not kill them.
    function hideSoon() {
      const holdLeft = watchClickHoldUntil - Date.now();
      if (holdLeft <= 0 && (tipPointerHeld() || isKeyboardFocused(pendingTip) || isKeyboardFocused(cur))) return;
      clearTimeout(showTimer); pendingTip = null;
      try { clearTimeout(tipEl._autoHideT); tipEl._autoHideT = 0; } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); }
      if (pinned) return;
      try { clearTimeout(hideT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:726', e); }
      if (!isInteractiveCard() && holdLeft <= 0) { hide(); return; }
      hideT = setTimeout(() => { try { if (tipPointerHeld()) return; hide(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:727', err); } }, Math.max(200, holdLeft + 50));
    }
    // Lists re-render under the pointer (titles / avatars / live badges
    // arriving): follow the replacement element instead of dropping the tip.
    function rehover() {
      setTimeout(() => {
        try {
          if (cur || !lastXY) return;
          // Peek through our own (possibly solid) bubble to the element below.
          let t = null;
          try {
            const prev = tipEl.style.pointerEvents;
            tipEl.style.pointerEvents = 'none';
            t = document.elementFromPoint(lastXY[0], lastXY[1]);
            tipEl.style.pointerEvents = prev;
          } catch (e) { t = document.elementFromPoint(lastXY[0], lastXY[1]); }
          const el = t && t.closest ? t.closest('[data-tip], [data-tip-img], [data-tip-url]') : null;
          if (el) show(el);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:745', e); }
      }, 60);
    }
    function place(force = false) {
      if (!sourceVisible(cur)) {
        if (tipPointerHeld()) return;
        try { hide(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:749', e); } return;
      }
      // Pointer is on the bubble's own rows: freeze position or the card
      // slides out from under the click (images arriving resize it).
      try { if (!force && (tipMenuHeld()||tipEl.matches(':hover'))) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:752', e); }
      if (!tipEl.classList.contains('show')) tipEl.classList.add('show');
      // Clamp the box to the window BEFORE measuring, so the maths below can
      // never push it off-screen (long URLs used to widen it past the edge).
      const maxW = Math.max(140, window.innerWidth - 24);
      const size = tipPreference('deck_tooltip_size', 'normal');
      let wantMaxW = Math.min(size === 'large' ? 460 : size === 'compact' ? 280 : tipEl.classList.contains('media-tip') ? 300 : 360, maxW);
      // A narrow drawer leaves less room than the normal preview width.
      // Use the available side space so another group remains reachable.
      const rail=cur.closest?.('#queuePanel, #relatedPanel');
      if(rail){const bounds=rail.getBoundingClientRect(),side=Math.max(innerWidth-bounds.right-18,bounds.left-18);if(side>=200)wantMaxW=Math.min(wantMaxW,side);}
      const wantMaxWStr = wantMaxW + 'px';
      if (tipEl.style.maxWidth !== wantMaxWStr) tipEl.style.maxWidth = wantMaxWStr;
      const wantMaxHStr = Math.max(90, window.innerHeight - 24) + 'px';
      if (tipEl.style.maxHeight !== wantMaxHStr) tipEl.style.maxHeight = wantMaxHStr;
      const r = cur.getBoundingClientRect();
      const below = cur.getAttribute('data-tip-pos') === 'below';
      const th = tipEl.offsetHeight;
      const tw = tipEl.offsetWidth;
      const vw = window.innerWidth, vh = window.innerHeight;
      // Preferred side first, then the other side; if neither fits, sit
      // beside the element. The bubble never covers what it describes.
      const fitsBelow = r.bottom + 8 + th <= vh - 8;
      const fitsAbove = r.top - th - 8 >= 8;
      let top, left;
      const maxLeft = vw - tw - 8;
      // Side rails (Media queue, Up next): open beside the rail, level with
      // the row, so the list stays visible while you browse it.
      if (rail) {
        const rr = rail.getBoundingClientRect();
        const right = rr.right + 10, leftSide = rr.left - tw - 10;
        if (right + tw <= vw - 8 || leftSide >= 8) {
          left = right + tw <= vw - 8 ? right : leftSide;
          top = Math.max(8, Math.min(r.top + r.height / 2 - th / 2, vh - th - 8));
          tipEl.style.left = left + 'px';
          tipEl.style.top = top + 'px';
          return;
        }
      }
      const stuckSide = tipEl._placeSide;
      if (stuckSide === 'below' && fitsBelow) top = r.bottom + 8;
      else if (stuckSide === 'above' && fitsAbove) top = r.top - th - 8;
      else if ((below && fitsBelow) || (!below && !fitsAbove && fitsBelow)) { top = r.bottom + 8; tipEl._placeSide = 'below'; }
      else if (fitsAbove) { top = r.top - th - 8; tipEl._placeSide = 'above'; }
      if (top != null) {
        left = r.left + (r.width / 2) - (tw / 2);
        // Wide rows (history, library, VOD lists): centring put the card in
        // the middle of the list, far from the video it describes. Line it up
        // with the row's thumbnail instead, else with the pointer.
        if (r.width > tw * 1.4) {
          let tr = null;
          try {
            const th = cur.querySelector('img, [class*="thumb"]');
            const b = th && th.getBoundingClientRect();
            if (b && b.width >= 24 && b.left >= r.left - 1 && b.right <= r.right + 1) tr = b;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:796', e); }
          if (tr) left = tr.left;
          else if (lastXY) left = lastXY[0] - tw / 2;
        }
        left = Math.max(8, Math.min(left, maxLeft));
      } else {
        const right = r.right + 10, leftSide = r.left - tw - 10;
        left = right + tw <= vw - 8 ? right : leftSide >= 8 ? leftSide : Math.max(8, Math.min(r.left, maxLeft));
        top = Math.max(8, Math.min(r.top + r.height / 2 - th / 2, vh - th - 8));
      }
      tipEl.style.left = left + 'px';
      tipEl.style.top = top + 'px';
    }
    // Never surface raw links in a tooltip: they overflow the bubble and are
    // noise. Keep the human-readable part, drop http(s)/www URLs.
    function tipSafe(raw) {
      let s = String(raw == null ? '' : raw);
      s = s.replace(/\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi, '');
      s = s.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' · ').trim();
      s = s.replace(/^(?:\s*·\s*)+/, '').replace(/(?:\s*·\s*)+$/, '');
      s = s.replace(/\s*·\s*(?=\s*·)/g, ' · ');
      s = s.replace(/·\s*·/g, '·').trim();
      return s;
    }
    // Multi-line tips keep their lines: first = heading, the rest = a list.
    function tipLines(raw) {
      return String(raw == null ? '' : raw).split(/\n+/).map(tipSafe).filter(Boolean);
    }
    function show(el) {
      // Grouping replaces its heading and restores source focus during normal
      // metadata updates. Transfer ownership without rebuilding a card being
      // read: rebuilding discards its scroll, active row and focused controls.
      const section=tipEl.classList.contains('show')&&tipEl.classList.contains('section-preview')&&tipEl.querySelector('.section-preview-items');
      if(section&&el.classList.contains('lg-head')&&section._box===el.parentElement&&section._key===el.dataset.lgKey){
        clearTimeout(hideT);cur=el;watchSource(el);
        if(el.hasAttribute('title')){el.setAttribute('data-orig-title',el.getAttribute('title'));el.removeAttribute('title');}
        decorateTip(el);place();return;
      }
      if (pinned && cur !== el) return;
      if(tipMenuHeld())return;
      // Dismissing an owned menu exposes whatever was under the pointer.
      // Keep the interactive card while focus has returned to its controls.
      if(cur&&tipEl.classList.contains('show')&&cur!==el&&tipEl.contains(document.activeElement)&&!tipEl.contains(el)){
        // Explicitly entering another group releases focus left in the old
        // card. Pinning and an owned context menu still retain their preview.
        if(!el.classList.contains('lg-head'))return;
        document.activeElement.blur();
      }
      if (pendingTip === el) return;
      clearTimeout(showTimer);
      const userDelay = Math.max(0, Math.min(2000, Number(tipPreference('deck_tooltip_delay', '0')) || 0));
      const delay = el.matches?.('.dk-home-card') ? Math.max(450, userDelay) : userDelay;
      if (!delay || cur === el) { pendingTip = null; showNow(el); return; }
      pendingTip = el;
      showTimer = setTimeout(() => { if (pendingTip === el && el.isConnected) { pendingTip = null; showNow(el); } }, delay);
    }
    function showNow(el) {
      if (!sourceVisible(el)||tipMenuHeld()) return;
      tipEl._resizerTipSource=null;
      try { tipEl.classList.remove('tip-rich'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:rich0', e); }
      try { clearTimeout(hideT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:821', e); }
      try { clearTimeout(tipEl._autoHideT); tipEl._autoHideT = 0; } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); }
      // Promote a native title the same way the fallback listener does, so
      // image-only rows (data-tip-img without data-tip yet) still get text.
      try {
        if (!el.hasAttribute('data-tip') && el.hasAttribute('title')) {
          const tt = el.getAttribute('title');
          if (tt) { el.setAttribute('data-tip', tt); el.setAttribute('data-nat-tip', '1'); }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:829', e); }
      // Media card (videos / channels): see deckMediaTipHtml.
      if (el.hasAttribute('data-tip-url')) {
        if (cur && cur !== el) hide();
        clearTextDescription();
        cur = el;
        const sess = ++tipSession;
        watchSource(el);
        const paintedUrl = el.getAttribute('data-tip-url');
        suppressTitle(el);
        let mediaMarkupKey=null;
        const paint = () => {
          const active = cur;
          if (!active || sess !== tipSession) return;
          const activeUrl = active.getAttribute('data-tip-url') || active.getAttribute('data-url') || active.getAttribute('data-drag-url') || '';
          if (activeUrl !== paintedUrl) return;
          const scroll=mediaMarkupKey===null?0:tipEl.scrollTop;
          const actionIndex=mediaMarkupKey===null?-1:Array.from(tipEl.querySelectorAll('.deck-tooltip-actions button')).indexOf(document.activeElement);
          const preview = tipEl.querySelector('.hp-hov');
          try {
            const html = deckMediaTipHtml(paintedUrl, active.getAttribute('data-tip-hint') || '', active.getAttribute('data-tip-label') || '');
            const key=typeof deckVisualMarkupKey==='function'?deckVisualMarkupKey(html):html;
            if(key!==mediaMarkupKey){
             if (preview) {
              // Statistics can arrive while the muted preview is playing.
              // Keep its original thumbnail and player nodes in place.
              const next = document.createElement('div'); next.innerHTML = html;
              Array.from(tipEl.children).forEach(node => { if (node !== preview && !node.contains(preview) && !node.matches('.mt-thumb, .mt-thumbwrap')) node.remove(); });
              Array.from(next.children).forEach(node => { if (!node.matches('.mt-thumb, .mt-thumbwrap')) tipEl.appendChild(node); });
             } else tipEl.innerHTML = html;
             mediaMarkupKey=key;
            }
          } catch (e) { if (!preview) tipEl.textContent = paintedUrl; }
          try { if (typeof rydPaint === 'function') rydPaint(tipEl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:851', e); }
          tipEl.querySelectorAll('img').forEach(im => { im.onerror = () => { try { im.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:852', e); } }; im.onload = () => place(); });
          tipEl.classList.remove('section-preview');
          tipEl.classList.add('media-tip');
          if (paintedUrl) tipEl.dataset.tipUrl = paintedUrl;
          decorateTip(active);
          try { tipEl.classList.toggle('has-rows', !!tipEl.querySelector('.mt-li[data-drag-url]')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:854', e); }
          place();
          tipEl.scrollTop=scroll;
          if(actionIndex>=0)tipEl.querySelectorAll('.deck-tooltip-actions button')[actionIndex]?.focus({preventScroll:true});
          try { if (!preview && typeof deckTipPreviewArm === 'function') deckTipPreviewArm(tipEl, active); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:856', e); }
        };
        mediaPaint = paint;
        paint();
        try { if (typeof deckMediaTipAvatarLoad==='function') deckMediaTipAvatarLoad(paintedUrl); } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); }
        // Channel cards go solid immediately (rows arrive async): otherwise
        // a repaint + re-place mid-travel drops the pointer through onto the
        // chips underneath and swaps the card out from under it.
        try {
          const ku = paintedUrl;
          const kk = ((typeof parseUrl === 'function' && parseUrl(ku)) || {}).kind || '';
          if (DECK_CHANNEL_KINDS[kk]) tipEl.classList.add('has-rows');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:867', e); }
        try { const f = deckVinfoFetch(paintedUrl, { priority: true }); if (f) f.then(()=>{if(sess!==tipSession||!cur||!cur.isConnected)return;paint();if(typeof deckMediaTipAvatarLoad==='function')deckMediaTipAvatarLoad(paintedUrl);}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:868', e); }
        // One merged hover card: channel targets enrich in place with banner,
        // subscribers and latest uploads (same source the old popup used).
        try {
          const u = paintedUrl;
          let kind = '';
          try { kind = ((typeof parseUrl === 'function' && parseUrl(u)) || {}).kind || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:874', e); }
          let previews = true;
          try { previews = localStorage.getItem('deck_chan_preview') !== '0'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:876', e); }
          if (previews && DECK_CHANNEL_KINDS[kind] && typeof deckChanPrev === 'function') {
            const pr = deckChanPrev(u);
            if (pr) pr.then(() => { if (sess === tipSession && cur) paint(); }).catch(() => {});
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:881', e); }
        return;
      }
      const rawTip = el.hasAttribute('data-tip-raw');
      const rawText = String(el.getAttribute('data-tip') || '').trim();
      const text = rawTip ? rawText : tipSafe(rawText);
      if (!text && !el.hasAttribute('data-tip-img')) return;
      if (cur && cur !== el) hide();
      cur = el;
      const textSess = ++tipSession;
      watchSource(el);
      suppressTitle(el);
      // Optional video thumbnail above the text (up-next / queue rows).
      let img = '';
      try {
        const u = el.getAttribute('data-tip-img');
        if (u && /^https?:\/\//i.test(u)) img = u;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:897', e); }
      tipEl.innerHTML = '';
      if (img) {
        const im = document.createElement('img');
        im.className = 'tip-thumb';
        im.loading = 'lazy';
        im.alt = '';
        im.src = img;
        im.onerror = () => { try { im.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:905', e); } };
        tipEl.appendChild(im);
      }
      // Structured layout: heading, bullet rows, then a dim footer for the
      // click / key hints (data-tip-foot) so they don't run into the content.
      const lines = rawTip ? rawText.split(/\n+/).map(x => x.trim()).filter(Boolean) : tipLines(rawText);
      const foot = tipSafe(el.getAttribute('data-tip-foot') || '');
      if (lines.length > 1 || foot) {
        tipEl.classList.add('tip-rich');
        const hd = document.createElement('div');
        hd.className = 'tip-h';
        hd.textContent = lines[0] || text;
        tipEl.appendChild(hd);
        if (lines.length > 1) {
          const ul = document.createElement('ul');
          ul.className = 'tip-list';
          lines.slice(1).forEach((ln) => { const li = document.createElement('li'); li.textContent = ln; ul.appendChild(li); });
          tipEl.appendChild(ul);
        }
        if (foot) {
          const ft = document.createElement('div');
          ft.className = 'tip-foot';
          ft.textContent = foot;
          tipEl.appendChild(ft);
        }
      } else {
        const tx = document.createElement('div');
        tx.textContent = text;
        tipEl.appendChild(tx);
      }
      if (!tipEl.classList.contains('show')) tipEl.classList.add('show');
      clearTextDescription();
      if(!img&&lines.length<2&&!foot)describeTextTip(el);
      decorateTip(el);
      place();
      try { if (img && typeof deckTipPreviewArm === 'function') deckTipPreviewArm(tipEl, el); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:913', e); }
      try {
        clearTimeout(tipEl._autoHideT);
        tipEl._autoHideT = 0;
        if (!img && !pinned && !tipEl.classList.contains('media-tip') && !tipEl.classList.contains('section-preview') && !tipEl.classList.contains('has-rows')) {
          const rawAh = tipPreference('deck_tooltip_autohide', '1500');
          const parsedAh = Number(rawAh);
          const ahMs = (rawAh === '' || !Number.isFinite(parsedAh)) ? 1500 : Math.max(0, Math.min(30000, parsedAh));
          if (ahMs > 0) {
            tipEl._autoHideT = setTimeout(() => {
              if (textSess === tipSession && cur && !isKeyboardFocused(cur) && !pinned && !tipMenuHeld() && !tipEl.classList.contains('media-tip') && !tipEl.classList.contains('section-preview') && !tipEl.classList.contains('has-rows')) hide();
            }, ahMs);
          }
        }
      } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); }
    }
    function hide(force = false) {
      tipEl._placeSide = null;
      clearTimeout(showTimer); pendingTip = null;
      try { clearTimeout(tipEl._autoHideT); tipEl._autoHideT = 0; } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); }
      if ((pinned||tipMenuHeld()) && !force) return;
      if(force&&tipMenuHeld())deckCtxClose();
      clearTextDescription();
      sourceObserver.disconnect(); sourceUrl = null;
      pinned = false; tipEl.classList.remove('tip-pinned');
      clearTimeout(hideT);
      hideT = 0;
      try { if (typeof deckHoverStopIn === 'function') deckHoverStopIn(tipEl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:916', e); }
      if (!cur) return;
      const el = cur; cur = null;
      tipSession++;
      mediaPaint = null;
      tipEl.classList.remove('show', 'media-tip', 'has-rows', 'tip-rich', 'section-preview');
      delete tipEl.dataset.tipUrl;
      if (el.hasAttribute('data-orig-title')) {
        if(!el.getAttribute('title'))el.setAttribute('title', el.getAttribute('data-orig-title'));
        el.removeAttribute('data-orig-title');
      }
      // Native-title fallback (below): drop the temporary promotion.
      if (el.hasAttribute('data-nat-tip')) {
        el.removeAttribute('data-tip');
        el.removeAttribute('data-nat-tip');
      }
    }
    document.addEventListener('deck-hide-tooltip', () => hide(true));
    document.addEventListener('deck-hide-unpinned-tooltip', () => {
      if (pinned) return;
      tipEl.style.transition = 'none';
      hide();
      tipEl.innerHTML = '';
      void tipEl.offsetWidth;
      tipEl.style.removeProperty('transition');
    });
    document.addEventListener('pointerdown', (e) => {
      if (cur && tipEl.classList.contains('show') && !inTipOrWatch(e.target) && !pinned && !tipEl.classList.contains('media-tip') && !tipEl.classList.contains('section-preview') && !tipEl.classList.contains('has-rows')) hide();
    }, true);
    let lastInputWasKey = false;
    document.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && ['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) lastInputWasKey = true; }, true);
    document.addEventListener('pointerdown', () => { lastInputWasKey = false; }, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(true); });
    document.addEventListener('focusin', event => {
      if (inTipOrWatch(event.target)) { clearTimeout(hideT); return; }
      if (!lastInputWasKey) return;
      const control=event.target.closest?.('button,input,select,textarea,a,[role="button"],[role="tab"]');
      const own=control&&(['title','data-tip','data-tip-url','data-tip-img'].some(k=>control.getAttribute(k)));
      const el = own ? control : event.target.closest?.('.lg-head, [data-tip-url], [data-tip-img], [data-tip], [title]');
      if (!el) return;
      const richTarget = el.classList.contains('lg-head') || el.hasAttribute('data-tip-url') || el.hasAttribute('data-tip-img');
      if (!richTarget && !el.matches?.(':focus-visible')) return;
      clearTimeout(hideT); show(el);
    });
    document.addEventListener('focusout', event => {
      if (pendingTip?.contains(event.target) && !pendingTip.contains(event.relatedTarget) && !inTipOrWatch(event.relatedTarget)) {
        clearTimeout(showTimer); pendingTip = null;
      try { clearTimeout(tipEl._autoHideT); tipEl._autoHideT = 0; } catch (_e) { deckDebugCatch('13-offline-vod-drag-tooltips', _e); }
      }
      if (!cur || !(cur.contains(event.target) || inTipOrWatch(event.target))) return;
      if (event.relatedTarget && (cur.contains(event.relatedTarget) || inTipOrWatch(event.relatedTarget))) return;
      if (!cur.matches(':hover') && !tipPointerHeld()) hideSoon();
    });
    document.addEventListener('keydown', event => { if (event.key === '?' && event.target.closest?.('.lg-head')) { event.preventDefault(); showNow(event.target.closest('.lg-head')); } });
    // The bubble grows when its thumbnail / avatar / details arrive: place it
    // again so it never spreads over the element it describes.
    try { new ResizeObserver(() => { if (cur && tipEl.classList.contains('show')) place(); }).observe(tipEl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:934', e); }
    document.addEventListener('mouseover', (e) => {
      lastXY = [e.clientX, e.clientY];
      // Entering an embedded player iframe/webview leaves the host DOM; dismiss
      // plain tooltips immediately so they never linger over the stream.
      if (e.target && (e.target.tagName === 'IFRAME' || e.target.tagName === 'WEBVIEW') && cur && !cur.contains(e.target) && !tipEl.contains(e.target)) {
        if (isInteractiveCard()) hideSoon(); else hide();
        return;
      }
      // Entering the bubble itself (its rows) cancels a pending hide.
      try { if (e.target && e.target.closest && e.target.closest('#deckFloatTip, #deckThumbWatchBtn')) { clearTimeout(hideT); return; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:937', err); }
      if (typeof window.__deckLastScrollAt === 'number' && Date.now() - window.__deckLastScrollAt < 220) return;
      const t = e.target && e.target.closest ? e.target.closest('[data-tip], [data-tip-img], [data-tip-url]') : null;
      if (!t || t.id === 'resizer' || t.id === 'vResizer') return;
      // A group header is one hover target. Its title and badges carry their own
      // tip attributes, and resolving those paints a channel card instead of the
      // group's preview depending on which pixel the pointer lands on.
      const group = e.target.closest?.('.lg-head');
      const source = group && t !== group && group.contains(t) ? group : t;
      const action=e.target.closest?.('button,input,select,textarea,a,[role="button"],[role="tab"]');
      if(action&&action!==t&&(action.title||action.getAttribute('aria-label')))return;
      // Returning before the grace period expires still owns the same card.
      // Cancel the old dismissal even when no repaint is needed.
      clearTimeout(hideT);
      if (source === cur) { place(); return; }
      show(source);
    });
    // Native title= fallback: promote to a temporary data-tip so EVERY
    // tooltip renders through the same custom bubble (consistent UI).
    // hide() above demotes it back, restoring the native attribute.
    document.addEventListener('mouseover', (e) => {
      try {
        // The first listener owns media cards and their nested labels. A
        // different native-title control must still be able to take over.
        if (typeof window.__deckLastScrollAt === 'number' && Date.now() - window.__deckLastScrollAt < 220) return;
        if (tipEl.contains(e.target)) return;
        if (e.target && e.target.closest && e.target.closest('#deckThumbWatchBtn') && (e.target.closest('#deckThumbWatchBtn[data-in-tip="1"]') || isInteractiveCard())) return;
        const action=e.target.closest?.('button,input,select,textarea,a,[role="button"],[role="tab"]');
        if(cur&&cur.contains(e.target)&&(!action||action===cur))return;
        let t = e.target && e.target.closest ? e.target.closest('[title]:not([data-tip])') : null;
        // Icon buttons labelled only for screen readers get the same bubble.
        let text = t ? t.getAttribute('title') : '';
        if (!t && e.target && e.target.closest) {
          t = e.target.closest('button[aria-label]:not([data-tip]), [role="button"][aria-label]:not([data-tip])');
          if (t && t.closest('#favChips')) t = null;
          text = t ? t.getAttribute('aria-label') : '';
        }
        if (!t || t.id === 'resizer' || t.id === 'vResizer') return;
        if (!text) return;
        t.setAttribute('data-tip', text);
        t.setAttribute('data-nat-tip', '1');
        show(t);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:962', err); }
    });
    document.addEventListener('mouseout', (e) => {
      if (pendingTip && !pendingTip.contains(document.activeElement) && !(e.relatedTarget && pendingTip.contains(e.relatedTarget))) {
        clearTimeout(showTimer);
        if (pendingTip.hasAttribute('data-nat-tip')) { pendingTip.removeAttribute('data-tip'); pendingTip.removeAttribute('data-nat-tip'); }
        pendingTip = null;
      }
      if (!cur) return;
      const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-tip], [data-tip-img], [data-tip-url]') : null;
      if (to === cur) return;
      // Row rebuilt under the pointer: the replacement may have no tip stamp
      // yet but carries the same item identity — not a leave.
      try {
        const rel = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-url], [data-drag-url]') : null;
        const rid = rel && (rel.getAttribute('data-tip-url') || rel.getAttribute('data-url') || rel.getAttribute('data-drag-url'));
        const cid = cur.getAttribute('data-tip-url') || cur.getAttribute('data-url') || cur.getAttribute('data-drag-url');
        if (rid && cid && rid === cid) return;
      } catch (_) {}
      // Moving onto the bubble's own rows (latest uploads) keeps the card;
      // anywhere else gets a grace period so gaps don't kill it mid-travel.
      try { if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#deckFloatTip, #deckThumbWatchBtn')) return; } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:970', err); }
      hideSoon();
    });
    document.addEventListener('mousemove', (e) => {
      lastXY = [e.clientX, e.clientY];
      const head=e.target.closest?.('.lg-head[data-tip]');
      if(head&&head!==cur&&!tipEl.contains(head))show(head);
    }, { passive: true });
    document.addEventListener('mouseleave', () => {
      lastXY = null;
      if (cur && !pinned && !tipMenuHeld()) {
        if (isInteractiveCard()) hideSoon();
        else hide();
      }
    });
    window.addEventListener('resize', () => { if (cur) place(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(true); });
    // Right-click must not dismiss the card first (it opens the row's menu);
    // neither must a left press on a row (the click that plays it follows).
    document.addEventListener('mousedown', (e) => {
      if (e && e.button === 2) return;
      if(tipMenuHeld()&&deckCtxEl.contains(e.target))return;
      try { if (e.target && e.target.closest && e.target.closest('#deckFloatTip, #deckThumbWatchBtn')) return; } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:979', err); }
      hide();
    }, true);
    // If the source row vanished while the pointer was inside the card, the
    // card stays until the pointer leaves it; then it closes normally.
    tipEl.addEventListener('pointerleave', () => {
      // A row removal can shrink the metadata preview away from the pointer
      // while its keyboard reader is still focused inside the remaining list.
      if (cur && !sourceVisible(cur) && !tipPointerHeld()) hide(true);
    });
    // Click a latest-upload row in the merged channel card: play it here.
    tipEl.addEventListener('click', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.mt-li[data-drag-url]') : null;
      if (!row) return;
      const u = row.getAttribute('data-drag-url');
      if (!u) return;
      e.stopPropagation();
      try { hide(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:989', err); }
      try { if (typeof input !== 'undefined' && input) input.value = u; } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:990', err); }
      try { loadUrl(u, typeof activeSlot === 'number' ? activeSlot : 0); } catch (err) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:991', err); }
    });
    // Only a scroll that moves the described element hides the bubble (chat
    // and lists scrolling elsewhere must not), and only a real loss of focus
    // (an embedded player taking focus inside the window is not one).
    document.addEventListener('scroll', (e) => {
      // Focusing a new row may scroll its list while the old card is still
      // visible. That scroll must not clear the new row's delayed preview.
      if (pendingTip?.contains(document.activeElement)) return;
      if (!cur) return;
      const t = e.target;
      if (t === document || t === document.documentElement || t === document.body || (t && t.contains && t.contains(cur))) {
        if (!pinned && !cur.contains(document.activeElement) && !tipEl.contains(document.activeElement) && typeof window.__deckLastScrollAt === 'number' && Date.now() - window.__deckLastScrollAt < 300) { hide(); return; }
        // Scroll-into-view and scroll anchoring can fire just after hover.
        // Keep the card when the pointer still owns it; dismiss it once the
        // source actually scrolls away from the pointer.
        const hit = lastXY && document.elementFromPoint(lastXY[0], lastXY[1]);
        if (cur.contains(document.activeElement) || tipEl.contains(document.activeElement) || (hit && (cur.contains(hit) || tipEl.contains(hit)))) place();
        else hide();
      }
    }, true);
    window.addEventListener('blur', () => {
      if (cur && !isInteractiveCard()) { hide(); return; }
      setTimeout(() => { try { if (!document.hasFocus() || document.activeElement?.matches?.('iframe, webview')) hide(); } catch (e) { hide(); } }, 0);
    });
  })();

  // Explicit Spotify login
  const spotifyLoginBtn = document.getElementById('spotifyLoginBtn');
  if (spotifyLoginBtn && window.deck && window.deck.openSpotifyLogin) {
    let spLoginOpenedAt = 0;
    spotifyLoginBtn.addEventListener('click', async () => {
      errorLine.textContent = 'Opening Spotify login… Sign in, then return and press Play on the embed.';
      try {
        spLoginOpenedAt = Date.now();
        await window.deck.openSpotifyLogin();
      } catch (e) {
        errorLine.textContent = String(e.message || e);
      }
    });
    if (window.deck.onSpotifyLoginClosed) {
      window.deck.onSpotifyLoginClosed(() => {
        // A login window closed within seconds was opened by mistake (or
        // closed without signing in) — reloading every Spotify embed then
        // restarts playing slots for nothing. Real logins take longer.
        if (Date.now() - (spLoginOpenedAt || 0) < 8000) {
          errorLine.textContent = 'Spotify login closed — embeds untouched.';
          return;
        }
        // Reload spotify guests so they pick up cookies
        document.querySelectorAll('webview[partition="persist:spotify"], iframe[src*="spotify.com"]').forEach(f => {
          try {
            if (f.tagName === 'WEBVIEW' && f.reload) { if (f.isConnected) f.reload(); }
            else if (f.src) f.src = f.src;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:1031', e); }
        });
        errorLine.textContent = 'Spotify session updated. If you still see Preview, a Premium account is required for full tracks.';
      });
    }
  }


  const spotifyLogoutBtn = document.getElementById('spotifyLogoutBtn');
  if (spotifyLogoutBtn && window.deck && window.deck.spotifyLogout) {
    spotifyLogoutBtn.addEventListener('click', async () => {
      try {
        await window.deck.spotifyLogout();
        errorLine.textContent = 'Spotify session cleared. Use Log in to Spotify again if needed.';
        document.querySelectorAll('webview[partition="persist:spotify"]').forEach(f => {
          try { if (f.isConnected) f.reload(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('13-offline-vod-drag-tooltips:1046', e); }
        });
      } catch (e) {
        errorLine.textContent = String(e.message || e);
      }
    });
  }


