  // Profile image cache (v1, per-login). Entries carry a timestamp; anything
  // older than 7 days — or from before timestamps existed — is re-resolved
  // instead of serving a possibly dead URL forever.
  const AVATAR_KEY = 'deck_avatars_v1';
  const AVATAR_TTL = 7 * 24 * 3600 * 1000;
  let __avatarData = null, avatarSaveTimer = 0, avatarDirty = false;
  function avatarCacheEnsure() {
    if (__avatarData) return __avatarData;
    try { __avatarData = JSON.parse(localStorage.getItem(AVATAR_KEY) || '{}') || {}; } catch(e){ __avatarData = {}; if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:7', e); }
    return __avatarData;
  }
  const avatarCache = new Proxy({}, {
    get(_t, p) { return avatarCacheEnsure()[p]; },
    set(_t, p, v) { avatarCacheEnsure()[p] = v; return true; },
    deleteProperty(_t, p) { return delete avatarCacheEnsure()[p]; },
    has(_t, p) { return p in avatarCacheEnsure(); },
    ownKeys() { return Reflect.ownKeys(avatarCacheEnsure()); },
    getOwnPropertyDescriptor(_t, p) { return Object.getOwnPropertyDescriptor(avatarCacheEnsure(), p); }
  });
  function saveAvatarsNow() {
    clearTimeout(avatarSaveTimer); avatarSaveTimer = 0;
    if (!__avatarData || !avatarDirty) return;
    avatarDirty = false;
    try { localStorage.setItem(AVATAR_KEY, JSON.stringify(__avatarData)); } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:8', e); }
  }
  function saveAvatars() {
    avatarDirty = true;
    clearTimeout(avatarSaveTimer);
    avatarSaveTimer = setTimeout(saveAvatarsNow, 1500);
  }
  window.addEventListener('pagehide', saveAvatarsNow);
  function avatarCacheRead(key) {
    try {
      const e = avatarCacheEnsure()[key];
      const url = (e && typeof e === 'object') ? e.url : e;
      if (!url) return null;
      return url;
    } catch (e) { return null; }
  }
  function avatarCacheWrite(key, url) {
    try { if (url) { avatarCacheEnsure()[key] = { url, ts: Date.now() }; saveAvatars(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:22', e); }
  }
  // Drop every cached entry pointing at a dead image, then re-warm it.
  function avatarCacheEvictUrl(deadUrl) {
    try {
      const map = avatarCacheEnsure();
      Object.keys(map).forEach(k => {
        const e = map[k];
        const u = (e && typeof e === 'object') ? e.url : e;
        if (u && u === deadUrl) delete map[k];
      });
      saveAvatars();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:33', e); }
  }

  async function fetchTwitchAvatar(login) {
    if (!login) return null;
    const key = 'twitch:' + login.toLowerCase();
    const hit = avatarCacheRead(key);
    if (hit) return hit;
    // Helix first (needs Client-ID).
    if (deckTwitchReads() && window.deck) {
      try {
        const res = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(login.toLowerCase())
        );
        const img = res && res.data && res.data.data && res.data.data[0] && res.data.data[0].profile_image_url;
        if (img) { avatarCacheWrite(key, img); return img; }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:49', e); }
    }
    // No page-scrape fallback: first-match image regexes on a foreign page
    // can return another user's photo. The override below adds the key-free
    // public API tier instead.
    return null;
  }

  async function fetchYoutubeAvatar(channelId) {
    if (!channelId || !appSettings.youtubeApiKey || !window.deck) return null;
    const key = 'yt:' + channelId;
    const hit = avatarCacheRead(key);
    if (hit) return hit;
    try {
      const res = await window.deck.fetchJson(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet&id=' + encodeURIComponent(channelId) +
        '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
      );
      const img = res && res.data && res.data.items && res.data.items[0] &&
        res.data.items[0].snippet && res.data.items[0].snippet.thumbnails &&
        (res.data.items[0].snippet.thumbnails.default || res.data.items[0].snippet.thumbnails.medium);
      if (img && img.url) { avatarCacheWrite(key, img.url); return img.url; }
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:71', e); }
    return null;
  }

  async function resolveYoutubeChannel(parsed) {
    // Returns { id: videoId, channelId, title }
    if (!parsed || parsed.kind !== 'youtube-channel') return parsed;
    if (parsed.id) return parsed;
    let channelId = parsed.channelId;
    // Key-free first (no API key needed): the channel /live page is authoritative
    // for "is it live right now", and the uploads feed gives the newest video
    // when it is not. This is what makes a pasted channel link actually play —
    // without it the slot stayed blank (about:blank) for anyone without a key.
    const target = parsed.channelId || (parsed.handle ? '@' + parsed.handle : (parsed.legacy ? '@' + parsed.legacy : null));
    if (target && window.deck && window.deck.ytChannelLive) {
      try {
        const r = await window.deck.ytChannelLive(target);
        if (r && r.ok && r.live && r.videoId) {
          parsed.id = r.videoId;
          parsed.channelId = channelId || parsed.channelId;
          parsed.label = 'LIVE · ' + String(parsed.label || target).replace(/^YouTube · /, '').slice(0, 40);
          return parsed;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:94', e); }
    }
    if (target && window.deck && window.deck.ytChannelVideos) {
      try {
        const r = await window.deck.ytChannelVideos(target);
        if (r && r.ok) {
          if (r.channelId) channelId = channelId || r.channelId;
          if (r.videos && r.videos.length) {
            parsed.id = r.videos[0].videoId;
            if (r.videos[0].title) parsed.label = 'YouTube · ' + r.videos[0].title.slice(0, 40);
            parsed.channelVideos = r.videos.slice(0, 15);
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:107', e); }
    }
    if (parsed.id) { parsed.channelId = channelId || parsed.channelId; return parsed; }
    // Resolve @handle or legacy via API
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
            if (res.data.items[0].snippet && res.data.items[0].snippet.title) {
              parsed.label = 'YouTube · ' + res.data.items[0].snippet.title;
            }
          }
        } else if (parsed.legacy) {
          const res = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&q=' + encodeURIComponent(parsed.legacy) +
            '&maxResults=1&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          const id = res && res.data && res.data.items && res.data.items[0] && res.data.items[0].snippet && res.data.items[0].snippet.channelId;
          if (id) channelId = id;
          parsed.channelId = channelId;
        }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:134', e); }
    }
    // Prefer live video, else latest upload
    if (channelId && appSettings.youtubeApiKey && window.deck) {
      try {
        let res = await window.deck.fetchJson(
          'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
          '&eventType=live&type=video&maxResults=1&key=' + encodeURIComponent(appSettings.youtubeApiKey)
        );
        let vid = res && res.data && res.data.items && res.data.items[0] && res.data.items[0].id && res.data.items[0].id.videoId;
        if (!vid) {
          res = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
            '&order=date&type=video&maxResults=1&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          vid = res && res.data && res.data.items && res.data.items[0] && res.data.items[0].id && res.data.items[0].id.videoId;
          if (res && res.data && res.data.items && res.data.items[0] && res.data.items[0].snippet) {
            parsed.label = 'YouTube · ' + (res.data.items[0].snippet.title || '').slice(0, 40);
          }
        } else if (res.data.items[0].snippet) {
          parsed.label = 'LIVE · ' + (res.data.items[0].snippet.title || '').slice(0, 40);
        }
        if (vid) parsed.id = vid;
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:157', e); }
    }
    parsed.channelId = channelId || parsed.channelId;
    return parsed;
  }

  // Wrap loadUrl to resolve channels
  deckHook('loadUrl', '12-avatars-favorites-groups-__loadUrlCh', function(next, args) { const __loadUrlCh = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    let parsed = parseUrl(raw);
    if (parsed && parsed.kind === 'youtube-channel') {
      if (!(parsed.id && parsed._longFormOk)) {
        errorLine.textContent = 'Resolving YouTube channel…';
        parsed = await resolveYoutubeChannel(parsed);
        errorLine.textContent = '';
      }
      if (typeof deckSessionRequestCurrent === 'function' && !deckSessionRequestCurrent(arguments[2])) return;
      if (parsed._noLongForm) {
        errorLine.textContent = 'No long-form video (>3 min) found on this channel.';
        return;
      }
      if (!parsed.id) {
        errorLine.textContent = parsed._resolveError
          ? 'Channel resolve failed: ' + parsed._resolveError
          : (parsed.channelId
            ? 'No playable video found. Add YouTube API key in Settings for live + long-form picks, or paste a /watch?v= link.'
            : 'Could not resolve channel. Add YouTube API key in Settings, or paste a /watch?v= link.');
        return;
      }
      // synthetic URL for slot state
      const playUrl = parsed.id
        ? ('https://www.youtube.com/watch?v=' + parsed.id)
        : raw;
      // Call original with watch URL after injecting resolved into parse - simpler path:
      const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
      setActiveSlot(slot);
      if (layoutCount > (appSettings.maxConcurrent || 4)) { /* noop */ }
      const filled = slots.filter((s,i) => s && i < layoutCount).length;
      const playback = deckSlotPlaybackFlags(slot);
      saveResumeForSlot(slot, true);
      try { destroySlotMedia(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:replace', e); }
      slots[slot] = {
        url: playUrl,
        label: parsed.label,
        kind: parsed.id ? 'youtube' : 'youtube-channel',
        parsed: parsed,
        ...playback,
        ...pendingSlotFlagsMap[slot],
        muted: pendingSlotFlagsMap[slot]?.muted ?? !!playback.muted
      };
      delete pendingSlotFlagsMap[slot];
      screens[slot].innerHTML = '';
      const resume = getResume(playUrl);
      if (resume?.t > 0) { parsed._resumeStart = Math.floor(resume.t); slots[slot].ytTime = parsed._resumeStart; }
      screens[slot].appendChild(buildIframe(parsed, !!slots[slot].muted));
      try { wireHealth(slot, screens[slot].querySelector('iframe, webview, video, audio')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:207', e); }
      try { deckChaptersRefresh(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:208', e); }
      // recent
      try {
        recent = recent.filter(r => r.url !== playUrl && r.url !== raw);
        recent.unshift({ url: playUrl, label: parsed.label, kind: 'youtube' });
        saveRecent(); renderChips();
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:214', e); }
      updateStatus(); updateSlotPicker(); updateSlotChrome(); refreshChats();
      try { deckRefreshMixerIfOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:216', e); }
      stopBtn.disabled = false;
      persistLayoutCrash && persistLayoutCrash();
      // The slot holds a synthetic watch URL, which nothing live-checks —
      // without this, live channels pasted here never flip to live chat.
      // Check the CHANNEL (key-free /live page), mirror onto the watch URL.
      try {
        if (typeof checkLive === 'function') {
          checkLive({ url: raw }).then(() => {
            try {
              if (liveStatus[raw] === 'on' && slots[slot] && slots[slot].url === playUrl) liveStatus[playUrl] = 'on';
              if (slots[slot] && slots[slot].url === playUrl) refreshChats();
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:228', e); }
          }).catch(() => {});
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:231', e); }
      return;
    }
    return __loadUrlCh(raw, targetSlot, arguments[2]);
  }).apply(this, args); }, { order: deckWrapperOrder() });

  // Live check for youtube-channel favorites + twitch improvement
  const __checkLive = checkLive;
  checkLive = async function(item) {
    const parsed = parseUrl(item.url) || (item.kind === 'youtube-channel' ? { kind: 'youtube-channel', channelId: item.channelId } : null);
    if (parsed && parsed.kind === 'youtube-channel' && window.deck && window.deck.ytChannelLive) {
      // Key-free + accurate: the channel /live page, not the stale Data API
      // (which reports live channels as offline).
      const target = parsed.channelId || (parsed.handle ? '@' + parsed.handle : (parsed.legacy ? '@' + parsed.legacy : null));
      if (target) {
        try {
          let r = await window.deck.ytChannelLive(target);
          // A live channel read as not-live is usually a throttled page from
          // the batched burst of /live fetches; the next poll said live again,
          // so badges and queue rows blinked "Offline" for a second. Confirm
          // on → off with one more read after a pause before believing it.
          if (r && r.ok && !r.live && r.page !== false && liveStatus[item.url] === 'on') {
            await new Promise(res => setTimeout(res, 2500));
            try { const r2 = await window.deck.ytChannelLive(target); if (r2 && r2.ok) r = r2; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:254', e2); }
          }
          if (r && r.ok) {
            // Never let a throttled/consent page (no ytInitialData) mark a
            // channel offline — that was the "live but shows not-live" report.
            if (r.live) {
              liveStatus[item.url] = 'on';
              try { if (r.startedAt && typeof deckLiveStartNote === 'function') deckLiveStartNote(item.url, r.startedAt); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:260', e2); }
              try { deckTrackLive(item.url, 'on', parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:261', e2); }
              // Key-free viewer count (used by chips + the live dashboard).
              try {
                if (typeof liveMeta !== 'undefined' && r.viewers != null) {
                  deckLiveMetaStore(item.url,{ viewers: +r.viewers || 0, game: '' });
                }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:267', e); }
            } else if (r.page !== false) {
              liveStatus[item.url] = 'off';
              try { deckTrackLive(item.url, 'off', parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:270', e2); }
            } else if (liveStatus[item.url] !== 'on' && liveStatus[item.url] !== 'off') {
              // A limited/consent page is not a verdict: keep the last one.
              liveStatus[item.url] = 'unk';
            }
            if (!r.live && !r.limited) { try { delete ytLiveVideo[item.url]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:274', e); } }
            if (r.live && r.videoId) {
              try {
                ytLiveVideo[item.url] = r.videoId;
                // Cache for the live-video resolver so Play opens the stream now.
                emoteCache['ytlive:' + deckCanonUrl(item.url)] = { id: r.videoId, ts: Date.now() };
                saveEmoteCache();
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:281', e); }
            }
            // YouTube blocked the check (rate limit): try the Data API key
            // below instead of settling on "unknown".
            if (!(r.limited && !r.live && appSettings.youtubeApiKey)) return;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:287', e); }
      }
    }
    // Fall back to the Data API path (also resolves channelId) when needed.
    if (parsed && parsed.kind === 'youtube-channel' && appSettings.youtubeApiKey && window.deck) {
      try {
        let channelId = parsed.channelId;
        if (!channelId && parsed.handle) {
          const r = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=' + encodeURIComponent(parsed.handle) +
            '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          channelId = r && r.data && r.data.items && r.data.items[0] && r.data.items[0].id;
        }
        if (channelId) {
          const res = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
            '&eventType=live&type=video&maxResults=1&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          const live = res && res.ok && res.data && res.data.items && res.data.items.length > 0;
          // Only trust a positive API hit; never let the API force "off"
          // (false OFF is the reported bug) — leave unknown as unknown.
          if (live) { liveStatus[item.url] = 'on'; try { deckTrackLive(item.url, 'on', parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:309', e2); } }
          else if (liveStatus[item.url] !== 'on' && liveStatus[item.url] !== 'off') liveStatus[item.url] = 'unk';
          return;
        }
      } catch(e) {
        if (liveStatus[item.url] !== 'on' && liveStatus[item.url] !== 'off') liveStatus[item.url] = 'unk';
        return;
      }
    }
    await __checkLive(item);
  };

  // Grouped favorites with avatars
  function platformKey(item) {
    try {
      if (typeof deckSiteKey === 'function') {
        const k = deckSiteKey(item.url, item.kind);
        // One LOCAL group (audio files fold into it, as before).
        if (k === 'local-audio') return 'local-video';
        return k;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:327', e); }
    const k = item.kind || (parseUrl(item.url) || {}).kind || 'other';
    if (k === 'youtube-channel') return 'youtube';
    if (k && k.startsWith('local')) return 'local-video';
    if (k && k.startsWith('twitch')) return 'twitch';
    return k;
  }

  // Favorites sort: A-Z, live-first, or most-viewed (persisted). Sections
  // stay grouped by platform; the sort orders chips within the reel.
  function deckFavSortMode() {
    try {
      const v = localStorage.getItem('deck_fav_sort') || 'az';
      return (v === 'live' || v === 'views' || v === 'next') ? v : 'az';
    } catch (e) { return 'az'; }
  }
  function deckFavViews(url) {
    try {
      const st = (typeof liveStatus !== 'undefined') ? liveStatus[url] : null;
      if (st === 'on') {
        let n = null;
        try { const m = (typeof liveMeta !== 'undefined' && liveMeta[url]) || {}; if (m.viewers != null) n = +m.viewers; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:348', e); }
        return { live: true, n };
      }
      let n = null;
      try { const vs = (typeof deckViewStats !== 'undefined') ? deckViewStats[url] : null; if (vs && vs.views != null) n = +vs.views; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:352', e); }
      try { if (n == null && typeof deckVinfoGet === 'function') { const vi = deckVinfoGet(url) || {}; if (vi.views != null) n = +vi.views; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:353', e); }
      return { live: false, n };
    } catch (e) { return { live: false, n: null }; }
  }
  function deckFavSort(list) {
    const mode = deckFavSortMode();
    const az = (a, b) => String(a.label || a.url || '').localeCompare(String(b.label || b.url || ''), undefined, { sensitivity: 'base' });
    if (mode === 'live') {
      const rank = (x) => { try { return liveStatus[x.url] === 'on' ? 0 : 1; } catch (e) { return 1; } };
      list.sort((a, b) => (rank(a) - rank(b)) || az(a, b));
    } else if (mode === 'next') {
      // Live first, then whoever is expected to go live soonest (170), then A–Z.
      const at = (x) => { try { const t = typeof deckLiveNextAt === 'function' ? deckLiveNextAt(x.url) : 0; return t || Infinity; } catch (e) { return Infinity; } };
      list.sort((a, b) => (at(a) - at(b)) || az(a, b));
    } else if (mode === 'views') {
      const num = (x) => { const v = deckFavViews(x.url).n; return (v == null || !isFinite(v)) ? -1 : v; };
      list.sort((a, b) => (num(b) - num(a)) || az(a, b));
    } else {
      list.sort(az);
    }
    return list;
  }
  try {
    const fsel = document.getElementById('favSort');
    if (fsel && !fsel.dataset.wired) {
      fsel.dataset.wired = '1';
      try { fsel.value = deckFavSortMode(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:379', e); }
      fsel.addEventListener('change', () => {
        try { localStorage.setItem('deck_fav_sort', fsel.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:381', e); }
        try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:382', e); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:385', e); }

  renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
    favReel.style.display = 'block';
    const hasLive = favorites.some(item => liveStatus[item.url] === 'on');
    favChips.classList.toggle('no-live-icons', !hasLive);
    let list = favorites.filter(item => {
      try {
        if (typeof deckMatchItem === 'function') return deckMatchItem(item);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:394', e); }
      if (!libraryQuery) return true;
      const n = (typeof getNote === 'function' ? getNote(item.url) : '') || '';
      return (item.label || '').toLowerCase().includes(libraryQuery) ||
        (item.url || '').toLowerCase().includes(libraryQuery) ||
        n.toLowerCase().includes(libraryQuery);
    });
    // Strict A–Z by name within the reel (platform sections stay grouped).
    // Live status still shows on every chip via its LIVE/OFF badge.
    deckFavSort(list);
    favChips.innerHTML = '';
    const favEmpty = document.getElementById('favEmpty');
    if (!list.length) {
      if (favEmpty) {
        favEmpty.style.display = 'block';
        favEmpty.textContent = favorites.length ? 'No favorites match your search' : 'No favorites yet — play a stream and press ★';
      }
      return;
    }
    if (favEmpty) favEmpty.style.display = 'none';

    const groups = {};
    list.forEach(item => {
      const pk = platformKey(item);
      if (!groups[pk]) groups[pk] = [];
      groups[pk].push(item);
    });

    const container = document.createElement('div');
    Object.keys(groups).sort((a,b) => {
      const ia = PLATFORM_ORDER.indexOf(a), ib = PLATFORM_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }).forEach(pk => {
      const g = document.createElement('div');
      g.className = 'fav-group';
      const lab = document.createElement('div');
      lab.className = 'fav-group-label';
      let headIcon = '';
      try { headIcon = (typeof deckSiteIcon === 'function') ? deckSiteIcon('', pk, 'dk-plat') : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:432', e); }
      if (!headIcon) headIcon = DeckActionIcons.svg('globe');
      lab.innerHTML = headIcon + (PLATFORM_TITLE[pk] || pk.toUpperCase());
      g.appendChild(lab);
      const chipsWrap = document.createElement('div');
      chipsWrap.className = 'chips';
      groups[pk].forEach(item => {
        const effectiveKind = (item.kind === 'website' && pk && pk !== 'website') ? pk : (item.kind || pk);
        if (item.kind === 'website' && pk && pk !== 'website') item.kind = pk;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip kind-' + effectiveKind;
        chip.draggable = true;
        chip.dataset.url = item.url;
        const note = typeof getNote === 'function' ? getNote(item.url) : '';
        const meta = (typeof liveMeta !== 'undefined' && liveMeta[item.url]) || {};
        const viewers = liveStatus[item.url] === 'on' && meta.viewers != null
          ? '<span class="fav-viewers" data-vv-url="' + escHtml(item.url) + '" data-vv-fmt="eye" title="' + Number(meta.viewers).toLocaleString() + ' watching now">' + deckCompactViewers(meta.viewers) + ' 👁</span>' : '';
        const cachedAv = (typeof avatarCacheGet === 'function' ? avatarCacheGet(item.url) : null) || '';
        const avValid = !!(cachedAv && /^(https?:\/\/|data:image\/[a-z0-9.+-]+;base64,)/i.test(cachedAv));
        chip.innerHTML = badgeHtml(item.url) +
          '<span class="platform-ico">' + (function() { try { return (typeof deckSiteIcon === 'function') ? deckSiteIcon(item.url, effectiveKind, 'dk-plat') : ''; } catch (e) { return ''; } })() + '</span>' +
          '<img loading="lazy" class="avatar" data-url="' + escHtml(item.url) + '"' + (avValid ? ' src="' + escHtml(cachedAv) + '" data-loaded="1" style="display:block"' : ' style="display:none"') + ' alt="">' +
          '<span class="dot" style="background:'+kindColor(effectiveKind)+'"></span>' +
          '<span class="label"></span>' + viewers + '<button type="button" class="remove">×</button>';
        // The group header already names the platform: drop "Twitch · " etc.
        chip.querySelector('.label').textContent = (function() {
          let l = item.label;
          // Channels keep their saved name (the friendly label can turn into
          // the current stream title while live); videos get the nicer title.
          let isChan = false;
          try { const pk = parseUrl(item.url); isChan = !!pk && /^(twitch|kick|youtube-channel)$/.test(pk.kind) && !!item.label; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:459', e); }
          try { if (!isChan && typeof deckFriendlyLabel === 'function') l = deckFriendlyLabel(item.url, item.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:460', e); }
          return String(l || '').replace(/^(twitch|kick|youtube|rumble|trovo|facebook|spotify|x|tiktok|dgg)\s*[·:|-]\s*/i, '') || String(l || '');
        })() + (note ? ' · ' + note : '');
        chip.title = (note ? note + ' \u2014 ' : '') + deckShortUrl(item.url);
        chip.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('application/x-deck-fav', item.url);
          e.dataTransfer.effectAllowed = 'copy';
        });
        chip.addEventListener('click', async (e) => {
          if (e.target.classList.contains('remove')) return;
          if (e.altKey && typeof setNote === 'function') {
            const n = await askText('Note for ' + item.label, getNote(item.url));
            if (n !== null) { setNote(item.url, n.trim()); renderFavorites(); }
            return;
          }
          input.value = item.url;
          loadUrl(item.url, e.shiftKey ? Math.min(activeSlot+1, layoutCount-1) : activeSlot);
        });
        chip.querySelector('.remove').addEventListener('click', (e) => {
          e.stopPropagation();
          favorites = favorites.filter(f => f.url !== item.url);
          saveFavorites(); renderFavorites(); renderChips();
        });
        chipsWrap.appendChild(chip);
        // async avatar
        (async () => {
          const parsed = parseUrl(item.url);
          let img = null;
          if (parsed && parsed.kind === 'twitch' && parsed.channel) img = await fetchTwitchAvatar(parsed.channel);
          else if (parsed && parsed.kind === 'kick' && parsed.channel && typeof fetchKickAvatar === 'function') img = await fetchKickAvatar(parsed.channel);
          if (parsed && (parsed.kind === 'youtube-channel' || parsed.kind === 'youtube') && parsed.channelId) img = await fetchYoutubeAvatar(parsed.channelId);
          if (parsed && parsed.kind === 'youtube-channel' && !img && parsed.channelId) img = await fetchYoutubeAvatar(parsed.channelId);
          // youtube favorites from import store channel id in url
          if (!img && item.url && item.url.includes('youtube.com/channel/')) {
            const m = item.url.match(/channel\/(UC[\w-]+)/);
            if (m) img = await fetchYoutubeAvatar(m[1]);
          }
          try {
            const av = chip.querySelector('.avatar');
            if (img && av) {
              try { if (typeof avatarCacheSet === 'function') avatarCacheSet(item.url, img); } catch (_e) { deckDebugCatch('12-avatars-favorites-groups', _e); }
              if (typeof deckAvatarImgSet === 'function') deckAvatarImgSet(av, img);
              else { av.src = img; av.style.display = 'block'; av.dataset.loaded = '1'; }
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:501', e); }
        })();
      });
      g.appendChild(chipsWrap);
      container.appendChild(g);
    });
    favChips.appendChild(container);
  };

  // Auto-import Twitch follows on startup + every 15 min
  async function syncTwitchFollows(silent) {
    if (!window.deck || !window.deck.importTwitchFollows) return;
    try {
      const st = await window.deck.getOAuthStatus();
      if (!st || !st.twitch) return;
      if (!silent) errorLine.textContent = 'Syncing Twitch follows…';
      const res = await window.deck.importTwitchFollows();
      if (!res || !res.ok) {
        if (!silent) errorLine.textContent = res && res.error ? res.error : 'Follow sync failed';
        return;
      }
      let added = 0;
      (res.follows || []).forEach(f => {
        if (!deckFindFavorite(f.url)) {
          favorites.push({ url: f.url, label: f.label, kind: 'twitch' });
          added++;
        }
      });
      // Optional: remove unfollowed? keep them (user may have pinned)
      if (added) { saveFavorites(); renderFavorites(); }
      if (!silent) errorLine.textContent = added ? ('Twitch follows: +' + added + ' new') : 'Twitch follows up to date';
      // refresh live + avatars
      refreshLiveBadgesBatched && refreshLiveBadgesBatched();
    } catch(e) {
      if (!silent) errorLine.textContent = String(e.message || e);
    }
  }
  async function syncYouTubeSubs(silent) {
    if (!window.deck || !window.deck.importYouTubeSubs || !window.deck.getOAuthStatus) return;
    try {
      const st = await window.deck.getOAuthStatus();
      if (!st || !st.youtube) return;
      if (!silent) errorLine.textContent = 'Syncing YouTube subscriptions…';
      const res = await window.deck.importYouTubeSubs();
      if (!res || !res.ok) {
        if (!silent) errorLine.textContent = (res && res.error) || 'Subscription sync failed';
        return;
      }
      let added = 0;
      (res.channels || []).forEach(f => {
        if (!deckFindFavorite(f.url)) {
          favorites.push({ url: f.url, label: f.label, kind: f.kind || 'youtube-channel' });
          added++;
        }
      });
      if (added) { saveFavorites(); renderFavorites(); }
      if (!silent) errorLine.textContent = added ? ('YouTube subscriptions: +' + added + ' new') : 'YouTube subscriptions up to date';
      try { refreshLiveBadgesBatched && refreshLiveBadgesBatched(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:558', e); }
    } catch (e) {
      if (!silent) errorLine.textContent = String((e && e.message) || e);
    }
  }
  setTimeout(() => syncTwitchFollows(true), 4000);
  setTimeout(() => syncYouTubeSubs(true), 8000);
  setInterval(() => {
    syncTwitchFollows(true);
    syncYouTubeSubs(true);
  }, 60 * 60 * 1000);

  // Improve recent chips with platform icon + kind class
  const __renderChips2 = renderChips;
  renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return;
    __renderChips2();
    // enhance chips after render
    chips.querySelectorAll('.chip').forEach((chip, idx) => {
      const item = deckRecentItemOf(chip, idx);
      if (!item) return;
      chip.classList.add('kind-' + (item.kind || 'other'));
      if (!chip.querySelector('.platform-ico')) {
        let html = '';
        try { html = (typeof deckSiteIcon === 'function') ? deckSiteIcon(item.url, item.kind, 'dk-plat') : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:581', e); }
        if (!html) return;
        const tmp = document.createElement('span');
        tmp.innerHTML = html;
        const node = tmp.firstChild;
        if (!node) return;
        node.classList.add('platform-ico');
        const label = chip.querySelector('.label');
        if (label) chip.insertBefore(node, label);
        else chip.appendChild(node);
      }
    });
  };
  // Initial chips/favorites render runs once in 211-audit-fixes after all decorators install.


  // Remove colored dots from chips (platform icons are enough)
  function stripDots(root) {
    if (!root) return;
    root.querySelectorAll('.chip .dot').forEach(d => d.remove());
  }
  const __rfStrip = renderFavorites;
  renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
    __rfStrip();
    stripDots(favChips);
  };
  const __rcStrip = renderChips;
  renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return;
    __rcStrip();
    stripDots(chips);
    // Platform icons on recent chips, resolved from each chip's own URL:
    // label-sniffing defaulted everything unknown to YouTube (X posts,
    // TikTok, direct links all wore the wrong brand).
    chips.querySelectorAll('.chip').forEach((chip) => {
      const label = chip.querySelector('.label');
      let url = (chip.dataset && chip.dataset.url) || '';
      let clsKind = '';
      try {
        if (!url && typeof recent !== 'undefined' && chips) {
          const idx = Array.prototype.indexOf.call(chips.children, chip);
          if (recent[idx] && recent[idx].url) url = recent[idx].url;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:623', e); }
      try {
        const m = (chip.className.match(/kind-([a-z-]+)/) || [])[1] || '';
        if (m && m !== 'other') clsKind = m;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:627', e); }
      let pk = 'other';
      try { pk = (typeof deckSiteKey === 'function') ? deckSiteKey(url, clsKind) : 'other'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:629', e); }
      let html = '';
      try { html = (typeof deckSiteIcon === 'function') ? deckSiteIcon(url, clsKind, 'dk-plat') : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:631', e); }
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

  // Hide a dead avatar image entirely (never a broken-image glyph or an
  // empty circle): success shows it, anything else keeps it hidden.
  // Accepts remote https URLs AND data:image URLs from the main-process
  // image proxy (fetchImageData) — Twitch/Kick avatars arrive as data: URLs,
  // and rejecting them is what left those chips blank.
  function deckAvatarImgSet(av, img) {
    try {
      if (!av) return false;
      if (!img || !/^(https?:\/\/|data:image\/[a-z0-9.+-]+;base64,)/i.test(img)) { av.removeAttribute('src'); av.style.display = 'none'; return false; }
      av.onerror = () => {
        try {
          const dead = av.getAttribute('src') || img;
          const url = av.dataset.url || av.dataset.avatarUrl || av.closest?.('[data-url]')?.dataset?.url || '';
          if (dead && !/^data:/i.test(dead)) {
            avatarCacheEvictUrl(dead);
            if (typeof avatarMapEvictUrl === 'function') avatarMapEvictUrl(dead);
          }
          if (url && !av.dataset.avRetried && typeof deckAvatarResolve === 'function') {
            av.dataset.avRetried = '1';
            deckAvatarResolve(url).then((fresh) => {
              if (fresh && fresh !== dead && av.isConnected) {
                if (typeof avatarCacheSet === 'function') avatarCacheSet(url, fresh);
                deckAvatarImgSet(av, fresh);
              }
            }).catch(() => {});
          }
          av.removeAttribute('src');
          av.style.display = 'none';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:656', e); }
      };
      av.src = img;
      av.style.display = 'block';
      av.dataset.loaded = '1';
      return true;
    } catch (e) { return false; }
  }

  // Stronger Twitch + Kick avatars: Helix with a Client-ID first, then the
  // key-free public reader, then the channel-page scrape.
  fetchTwitchAvatar = async function(login) {
    if (!login || !window.deck) return null;
    login = String(login).toLowerCase();
    const key = 'twitch:' + login;
    const hit = avatarCacheRead(key);
    if (hit) return hit;
    if (deckTwitchReads()) {
      try {
        const res = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(login)
        );
        const row = res && res.data && (res.data.data && res.data.data[0] || res.data[0]);
        // Profile photo only — never the offline banner (wrong image).
        const img = row && row.profile_image_url;
        if (img) { avatarCacheWrite(key, img); return img; }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:681', e); }
    }
    if (window.deck.twitchPublic) {
      try {
        const r = await window.deck.twitchPublic({ op: 'user', login });
        if (r && r.ok && r.avatar) { avatarCacheWrite(key, r.avatar); return r.avatar; }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:687', e); }
    }
    // No page-scrape fallback: first-match image regexes on a foreign page
    // can return another user's photo. Helix + public API cover all cases.
    return null;
  };

  async function fetchKickAvatar(slug) {
    if (!slug || !window.deck) return null;
    const key = 'kick:' + String(slug).toLowerCase();
    const hit = avatarCacheRead(key);
    if (hit) return hit;
    try {
      const res = await window.deck.fetchJson(
        'https://kick.com/api/v2/channels/' + encodeURIComponent(slug)
      );
      const d = res && res.data;
      // Profile photo only — never banners/thumbnails (wrong image).
      const img = d && d.user && (d.user.profile_pic || d.user.profilepic);
      if (img) { avatarCacheWrite(key, img); return img; }
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:707', e); }
    return null;
  }

  // Hook avatar loading for all platforms in grouped favorites
  const __rfAv = renderFavorites;
  renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
    __rfAv();
    stripDots(favChips);
    favChips.querySelectorAll('.chip').forEach(async (chip) => {
      const label = chip.querySelector('.label');
      const text = (label && label.textContent) || '';
      let av = chip.querySelector('.avatar');
      if (!av) {
        av = document.createElement('img');
        av.className = 'avatar';
        av.style.display = 'none';
        chip.insertBefore(av, label);
      }
      if (av.dataset.loaded) return;
      // Resolve from the chip URL — never from display text (labels carry
      // "Platform · " prefixes that poison login lookups with bogus keys).
      const url = chip.dataset.url || '';
      let img = null;
      try {
        if (url && typeof avatarCacheGet === 'function') img = avatarCacheGet(url);
        if (!img && !await deckNear(chip)) return;
        if (!img && url && typeof deckAvatarResolve === 'function') img = await deckAvatarResolve(url);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:734', e); }
      if (img) {
        try { if (url && typeof avatarCacheSet === 'function') avatarCacheSet(url, img); } catch (err) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:736', err); }
        try {
          if (typeof deckAvatarImgSet === 'function') deckAvatarImgSet(av, img);
          else { av.src = img; av.style.display = 'block'; av.dataset.loaded = '1'; }
        } catch (err2) { if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:740', err2); }
      }
    });
  };

  // YouTube: skip Shorts — pick medium/long duration
  resolveYoutubeChannel = async function(parsed) {
    if (!parsed || parsed.kind !== 'youtube-channel') return parsed;
    if (parsed.id) return parsed;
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
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:771', e); }
    }
    if (channelId && appSettings.youtubeApiKey && window.deck) {
      try {
        // Live first
        let res = await window.deck.fetchJson(
          'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
          '&eventType=live&type=video&maxResults=1&key=' + encodeURIComponent(appSettings.youtubeApiKey)
        );
        let vid = res && res.data && res.data.items && res.data.items[0] && res.data.items[0].id && res.data.items[0].id.videoId;
        if (vid) {
          parsed.id = vid;
          if (res.data.items[0].snippet) parsed.label = 'LIVE · ' + (res.data.items[0].snippet.title || '').slice(0, 40);
          return parsed;
        }
        // Latest videos then filter out Shorts (<= 60s)
        res = await window.deck.fetchJson(
          'https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=' + encodeURIComponent(channelId) +
          '&order=date&type=video&maxResults=8&key=' + encodeURIComponent(appSettings.youtubeApiKey)
        );
        const items = (res && res.data && res.data.items) || [];
        const ids = items.map(it => it.id && it.id.videoId).filter(Boolean);
        if (ids.length) {
          const det = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=' + ids.map(encodeURIComponent).join(',') +
            '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          const dets = (det && det.data && det.data.items) || [];
          const parseDur = (iso) => {
            const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
            if (!m) return 0;
            return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
          };
          let pick = dets.find(v => parseDur(v.contentDetails && v.contentDetails.duration) > 180);
          if (!pick) pick = dets[0];
          if (pick) {
            parsed.id = pick.id;
            parsed.label = 'YouTube · ' + ((pick.snippet && pick.snippet.title) || '').slice(0, 40);
          }
        }
      } catch(e){ if (typeof deckWarn === 'function') deckWarn('12-avatars-favorites-groups:811', e); }
    }
    parsed.channelId = channelId || parsed.channelId;
    return parsed;
  };

