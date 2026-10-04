  // Offline → latest VOD for Twitch / Kick
  async function resolveOfflineVod(raw) {
    const parsed = parseUrl(raw);
    if (!parsed) return null;
    if (parsed.kind === 'twitch' && parsed.channel && appSettings.twitchClientId && window.deck) {
      try {
        const ures = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(parsed.channel.toLowerCase())
        );
        const user = ures && ures.data && ures.data.data && ures.data.data[0];
        if (!user) return null;
        // live?
        const live = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/streams?user_id=' + encodeURIComponent(user.id)
        );
        if (live && live.data && live.data.data && live.data.data.length) return null; // is live
        const vods = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/videos?user_id=' + encodeURIComponent(user.id) + '&type=archive&first=1'
        );
        const v = vods && vods.data && vods.data.data && vods.data.data[0];
        if (v && v.id) {
          try { deckVodChannel[String(v.id)] = parsed.channel; } catch (e) {}
          return { url: 'https://www.twitch.tv/videos/' + v.id, label: 'VOD · ' + (v.title || parsed.channel).slice(0, 40), kind: 'twitch-vod' };
        }
      } catch(e){}
    }
    if (parsed.kind === 'kick' && parsed.channel && window.deck) {
      try {
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(parsed.channel));
        const d = res && res.data;
        if (d && d.livestream) return null; // live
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
          const key = first.slug || id;
          const url = 'https://kick.com/' + parsed.channel + '/videos/' + key;
          try {
            if (first.source && /^https?:/i.test(first.source)) {
              kickHlsCache[key] = { hls: first.source, title: (first.session_title || first.title || '').slice(0, 80) || null };
            }
            const st = first.start_time ? Date.parse(String(first.start_time).replace(' ', 'T') + 'Z') : NaN;
            if (first.channel_id && isFinite(st)) kickChatMeta[key] = { channelId: first.channel_id, vodStartMs: st };
          } catch (e) {}
          return { url: url, label: 'Kick VOD · ' + parsed.channel, kind: 'kick-vod' };
        }
      } catch(e){}
    }
    return null;
  }
  // Offline-swap channel memory: twitch.tv/videos/<id> URLs carry no
  // channel, so remember it for related/browser lookups.
  const deckVodChannel = {};

  const __loadUrlVod = loadUrl;
  loadUrl = async function(raw, targetSlot) {
    // youtube-channel handled by previous wrapper; add VOD fallback for offline live channels
    const parsed = parseUrl(raw);
    if (parsed && (parsed.kind === 'twitch' || parsed.kind === 'kick')) {
      // Only swap to VOD if we know they're offline (optional soft try)
      try {
        const vod = await resolveOfflineVod(raw);
        if (vod && vod.url) {
          errorLine.textContent = 'Channel offline — playing latest VOD';
          setTimeout(() => { errorLine.textContent = ''; }, 2500);
          return __loadUrlVod(vod.url, targetSlot);
        }
      } catch(e){}
    }
    return __loadUrlVod(raw, targetSlot);
  };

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
      const url = e.dataTransfer.getData('application/x-deck-fav') ||
        e.dataTransfer.getData('application/x-deck-recent') ||
        e.dataTransfer.getData('text/plain');
      if (url) {
        queuePanelEl.classList.add('open');
        addToQueue(url);
      }
    });
  }
  // Make recent chips draggable with data
  const __rcDrag = renderChips;
  renderChips = function() {
    __rcDrag();
    stripDots(chips);
    chips.querySelectorAll('.chip').forEach((chip, idx) => {
      const item = recent.filter(itemMatches ? (x => true) : () => true)[idx] || recent[idx];
      chip.draggable = true;
      chip.addEventListener('dragstart', (e) => {
        const u = item && item.url;
        if (!u) return;
        e.dataTransfer.setData('application/x-deck-recent', u);
        e.dataTransfer.setData('text/plain', u);
        e.dataTransfer.effectAllowed = 'copy';
      });
    });
    // fix icons
    chips.querySelectorAll('.chip').forEach((chip) => {
      const label = chip.querySelector('.label');
      const text = label ? label.textContent : '';
      let pk = 'youtube';
      if (/\.(mp3|wav|ogg|m4a|flac|mp4|mkv|webm|mov|avi)\b/i.test(text)) pk = 'local';
      else if (/spotify/i.test(text)) pk = 'spotify';
      else if (/twitch/i.test(text)) pk = 'twitch';
      else if (/kick/i.test(text)) pk = 'kick';
      else if (/rumble/i.test(text)) pk = 'rumble';
      let ico = chip.querySelector('.platform-ico');
      if (!ico && label) {
        ico = document.createElement('img');
        ico.className = 'platform-ico';
        chip.insertBefore(ico, label);
      }
      if (ico) ico.src = PLATFORM_ICON[pk] || PLATFORM_ICON.youtube;
      chip.classList.add('kind-' + pk);
    });
  };

  try { renderChips(); renderFavorites(); } catch(e){}


  // Dedicated tooltip helper
  function tip(el, text, pos) {
    if (!el || !text) return el;
    el.setAttribute('data-tip', text);
    if (pos) el.setAttribute('data-tip-pos', pos);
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
    return new Promise((resolve) => {
      const back = document.getElementById('askModal');
      const tEl = document.getElementById('askTitle');
      const hEl = document.getElementById('askHint');
      const inp = document.getElementById('askInput');
      if (!back || !inp) { resolve(null); return; }
      __askResolve = resolve;
      if (tEl) tEl.textContent = title || 'Input';
      if (hEl) { hEl.textContent = hint || ''; hEl.style.display = hint ? 'block' : 'none'; }
      inp.value = (initial === undefined || initial === null) ? '' : String(initial);
      back.classList.add('open');
      setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) {} }, 40);
    });
  }
  function deckConfirm(title, hint, okLabel) {
    const inp = document.getElementById('askInput');
    const okB = document.getElementById('askOk');
    if (inp) inp.style.display = 'none';
    if (okB) okB.textContent = okLabel || 'OK';
    setTimeout(() => { try { okB && okB.focus(); } catch (e) {} }, 60);
    return askText(title, '', hint).then((v) => {
      if (inp) inp.style.display = '';
      if (okB) okB.textContent = 'OK';
      return v !== null;
    });
  }
  function __askClose(val) {
    const back = document.getElementById('askModal');
    if (back) back.classList.remove('open');
    const r = __askResolve; __askResolve = null;
    if (r) r(val);
  }
  (function __wireAsk() {
    const back = document.getElementById('askModal');
    const inp = document.getElementById('askInput');
    const ok = document.getElementById('askOk');
    const cancel = document.getElementById('askCancel');
    if (!back || !inp) return;
    if (ok) ok.addEventListener('click', () => __askClose(inp.value));
    if (cancel) cancel.addEventListener('click', () => __askClose(null));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); __askClose(inp.value); }
      else if (e.key === 'Escape') { e.preventDefault(); __askClose(null); }
    });
    back.addEventListener('mousedown', (e) => { if (e.target === back) __askClose(null); });
  })();

  // Avatar via main-process proxy (avoids CDN/load issues)
  async function loadAvatarImg(url) {
    if (!url || !window.deck || !window.deck.fetchImageData) return url;
    try {
      const res = await window.deck.fetchImageData(url);
      if (res && res.ok && res.dataUrl) return res.dataUrl;
    } catch(e){}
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
    } catch (e) {}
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
  } catch (e) {}

  fetchTwitchAvatar = function(login) {
    if (!login || !window.deck) return Promise.resolve(null);
    const key = 'twitch:' + String(login).toLowerCase();
    return avatarOnce(key, () => fetchTwitchAvatarNow(login, key));
  };
  async function fetchTwitchAvatarNow(login, key) {
    const save = (img) => { try { if (typeof avatarCacheWrite === 'function') avatarCacheWrite(key, img); else { avatarCache[key] = img; saveAvatars(); } } catch (e) {} };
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
    } catch(e){}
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
    } catch(e){}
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
        try { if (typeof avatarCacheWrite === 'function') avatarCacheWrite(key, img); else { avatarCache[key] = img; saveAvatars(); } } catch (e) {}
        return img;
      }
    } catch(e){}
    return null;
  }

  // Re-apply avatars aggressively on favorites
  const __rfAv2 = renderFavorites;
  renderFavorites = function() {
    __rfAv2();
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
      if (img) { try { deckAvatarImgSet(av, img); } catch (e) {} return; }
      try {
        if (url && typeof deckAvatarResolve === 'function') {
          img = await deckAvatarResolve(url);
        } else if (url && typeof parseUrl === 'function') {
          const p = parseUrl(url);
          if (p && p.kind === 'twitch' && p.channel && typeof fetchTwitchAvatar === 'function') img = await fetchTwitchAvatar(p.channel);
          else if (p && p.kind === 'kick' && p.channel && typeof fetchKickAvatar === 'function') img = await fetchKickAvatar(p.channel);
        }
      } catch (e) { img = null; }
      if (img) {
        try {
          if (typeof deckAvatarImgSet === 'function') deckAvatarImgSet(av, img);
          else { av.src = img; av.style.display = 'block'; av.dataset.loaded = '1'; }
        } catch (e2) {}
      }
    });
  };

  // Status line tip for Spotify login
  tip(document.getElementById('urlInput'), 'Paste YouTube, Twitch, Kick, Spotify, or local file path', 'below');

  // Force-refresh avatars after settings load
  setTimeout(() => { try { renderFavorites(); } catch(e){} }, 2500);
  setTimeout(() => { try { renderFavorites(); } catch(e){} }, 8000);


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
    } catch (e) {}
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
      } catch (e) {}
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
          // Prefer > 180s; never fall back to a short if a long exists
          let pick = dets.find(v => parseDur(v.contentDetails && v.contentDetails.duration) > 180);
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
      } catch (e) {}
    }
    parsed.channelId = channelId || parsed.channelId;
    return parsed;
  };

  // Block direct /shorts/ URLs under 180s when API key present
  const __loadUrlShorts = loadUrl;
  loadUrl = async function(raw, targetSlot) {
    try {
      const u = new URL(String(raw).trim());
      const host = u.hostname.replace(/^www\./, '');
      if ((host === 'youtube.com' || host === 'youtu.be') && appSettings.youtubeApiKey && window.deck) {
        let vid = null;
        if (host === 'youtu.be') vid = u.pathname.slice(1).split('/')[0];
        else if (u.pathname.startsWith('/shorts/')) vid = u.pathname.split('/')[2];
        else if (u.pathname === '/watch') vid = u.searchParams.get('v');
        if (vid) {
          const det = await window.deck.fetchJson(
            'https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=' + encodeURIComponent(vid) +
            '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
          );
          const item = det && det.data && det.data.items && det.data.items[0];
          if (item) {
            const m = String((item.contentDetails && item.contentDetails.duration) || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
            const secs = m ? ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) : 9999;
            if (secs <= 180) {
              errorLine.textContent = 'Skipped Short (≤3 min). Opening channel long-form instead…';
              const ch = item.snippet && item.snippet.channelId;
              if (ch) {
                return __loadUrlShorts('https://www.youtube.com/channel/' + ch, targetSlot);
              }
              errorLine.textContent = 'This is a YouTube Short (≤3 min). Paste a longer video or a channel URL.';
              return;
            }
          }
        }
      }
    } catch (e) {}
    const result = __loadUrlShorts(raw, targetSlot);
    return result;
  };

  // Recent chips: avatars + no dots + platform icons
  const __rcFinal = renderChips;
  renderChips = function() {
    __rcFinal();
    // Rebuild enrichment on #chips children
    const nodes = chips.querySelectorAll('.chip');
    const list = recent.filter(item => {
      try {
        if (typeof matchesQuery === 'function') return matchesQuery(item.label) || matchesQuery(item.url);
      } catch (e) {}
      return true;
    }).slice(0, 6);

    nodes.forEach(async (chip, idx) => {
      const item = list[idx];
      if (!item) return;
      // remove color dots
      chip.querySelectorAll('.dot').forEach(d => d.remove());
      chip.classList.add('kind-' + (item.kind || 'other'));
      chip.draggable = true;

      const label = chip.querySelector('.label');
      // platform icon
      let ico = chip.querySelector('.platform-ico');
      const pk = (item.kind || '').startsWith('twitch') ? 'twitch'
        : (item.kind || '').startsWith('kick') ? 'kick'
        : (item.kind || '').startsWith('spotify') ? 'spotify'
        : (item.kind || '').startsWith('youtube') ? 'youtube'
        : (item.kind || '').startsWith('local') ? 'local'
        : /twitch/i.test(item.url || '') ? 'twitch'
        : /kick\.com/i.test(item.url || '') ? 'kick'
        : /spotify/i.test(item.url || '') ? 'spotify'
        : 'youtube';
      if (!ico && label) {
        ico = document.createElement('img');
        ico.className = 'platform-ico';
        chip.insertBefore(ico, label);
      }
      if (ico && typeof PLATFORM_ICON !== 'undefined') ico.src = PLATFORM_ICON[pk] || PLATFORM_ICON.youtube;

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

  try { renderChips(); } catch (e) {}


  // Floating tooltips for thin controls (resizers)
  (function() {
    let tipEl = document.getElementById('deckFloatTip');
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.id = 'deckFloatTip';
      tipEl.className = 'deck-float-tip';
      document.body.appendChild(tipEl);
    }
    function showFloatTip(target, text, e) {
      tipEl.textContent = text;
      tipEl.classList.add('show');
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
    }
    function hideFloatTip() { tipEl.classList.remove('show'); }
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
    let lastXY = null;
    let hideT = 0;
    // Grace period: crossing the gap between the element and its card must
    // not kill an interactive card before the pointer reaches its rows.
    function hideSoon() {
      try { clearTimeout(hideT); } catch (e) {}
      hideT = setTimeout(() => { try { hide(); } catch (err) {} }, 280);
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
        } catch (e) {}
      }, 60);
    }
    function place() {
      if (!cur || !document.contains(cur)) { try { hideSoon(); rehover(); } catch (e) {} return; }
      // Pointer is on the bubble's own rows: freeze position or the card
      // slides out from under the click (images arriving resize it).
      try { if (tipEl.matches(':hover')) return; } catch (e) {}
      tipEl.classList.add('show');
      // Clamp the box to the window BEFORE measuring, so the maths below can
      // never push it off-screen (long URLs used to widen it past the edge).
      const maxW = Math.max(140, window.innerWidth - 24);
      tipEl.style.maxWidth = Math.min(tipEl.classList.contains('media-tip') ? 300 : 320, maxW) + 'px';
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
      const rail = cur.closest && cur.closest('#queuePanel, #relatedPanel');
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
      if ((below && fitsBelow) || (!below && !fitsAbove && fitsBelow)) top = r.bottom + 8;
      else if (fitsAbove) top = r.top - th - 8;
      if (top != null) {
        left = r.left + (r.width / 2) - (tw / 2);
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
    function show(el) {
      try { clearTimeout(hideT); } catch (e) {}
      // Promote a native title the same way the fallback listener does, so
      // image-only rows (data-tip-img without data-tip yet) still get text.
      try {
        if (!el.hasAttribute('data-tip') && el.hasAttribute('title')) {
          const tt = el.getAttribute('title');
          if (tt) { el.setAttribute('data-tip', tt); el.setAttribute('data-nat-tip', '1'); }
        }
      } catch (e) {}
      // Media card (videos / channels): see deckMediaTipHtml.
      if (el.hasAttribute('data-tip-url')) {
        if (cur && cur !== el) hide();
        cur = el;
        if (el.hasAttribute('title')) {
          el.setAttribute('data-orig-title', el.getAttribute('title'));
          el.removeAttribute('title');
        }
        const paint = () => {
          if (cur !== el) return;
          try { tipEl.innerHTML = deckMediaTipHtml(el.getAttribute('data-tip-url'), el.getAttribute('data-tip-hint') || ''); } catch (e) { tipEl.textContent = el.getAttribute('data-tip-url'); }
          try { if (typeof rydPaint === 'function') rydPaint(tipEl); } catch (e) {}
          tipEl.querySelectorAll('img').forEach(im => { im.onerror = () => { try { im.remove(); } catch (e) {} }; im.onload = () => place(); });
          tipEl.classList.add('media-tip');
          try { tipEl.classList.toggle('has-rows', !!tipEl.querySelector('.mt-li[data-drag-url]')); } catch (e) {}
          place();
        };
        paint();
        // Channel cards go solid immediately (rows arrive async): otherwise
        // a repaint + re-place mid-travel drops the pointer through onto the
        // chips underneath and swaps the card out from under it.
        try {
          const ku = el.getAttribute('data-tip-url');
          const kk = ((typeof parseUrl === 'function' && parseUrl(ku)) || {}).kind || '';
          if (DECK_CHANNEL_KINDS[kk]) tipEl.classList.add('has-rows');
        } catch (e) {}
        try { const f = deckVinfoFetch(el.getAttribute('data-tip-url')); if (f) f.then(paint); } catch (e) {}
        // One merged hover card: channel targets enrich in place with banner,
        // subscribers and latest uploads (same source the old popup used).
        try {
          const u = el.getAttribute('data-tip-url');
          let kind = '';
          try { kind = ((typeof parseUrl === 'function' && parseUrl(u)) || {}).kind || ''; } catch (e) {}
          let previews = true;
          try { previews = localStorage.getItem('deck_chan_preview') !== '0'; } catch (e) {}
          if (previews && DECK_CHANNEL_KINDS[kind] && typeof deckChanPrev === 'function') {
            const pr = deckChanPrev(u);
            if (pr) pr.then(() => { if (cur === el) paint(); }).catch(() => {});
          }
        } catch (e) {}
        return;
      }
      const text = tipSafe(el.getAttribute('data-tip'));
      if (!text && !el.hasAttribute('data-tip-img')) return;
      if (cur && cur !== el) hide();
      cur = el;
      if (el.hasAttribute('title')) {
        el.setAttribute('data-orig-title', el.getAttribute('title'));
        el.removeAttribute('title');
      }
      // Optional video thumbnail above the text (up-next / queue rows).
      let img = '';
      try {
        const u = el.getAttribute('data-tip-img');
        if (u && /^https?:\/\//i.test(u)) img = u;
      } catch (e) {}
      tipEl.innerHTML = '';
      if (img) {
        const im = document.createElement('img');
        im.className = 'tip-thumb';
        im.loading = 'lazy';
        im.alt = '';
        im.src = img;
        im.onerror = () => { try { im.remove(); } catch (e) {} };
        tipEl.appendChild(im);
      }
      const tx = document.createElement('div');
      tx.textContent = text;
      tipEl.appendChild(tx);
      tipEl.classList.add('show');
      place();
    }
    function hide() {
      if (!cur) return;
      const el = cur; cur = null;
      tipEl.classList.remove('show', 'media-tip', 'has-rows');
      if (el.hasAttribute('data-orig-title')) {
        el.setAttribute('title', el.getAttribute('data-orig-title'));
        el.removeAttribute('data-orig-title');
      }
      // Native-title fallback (below): drop the temporary promotion.
      if (el.hasAttribute('data-nat-tip')) {
        el.removeAttribute('data-tip');
        el.removeAttribute('data-nat-tip');
      }
    }
    // The bubble grows when its thumbnail / avatar / details arrive: place it
    // again so it never spreads over the element it describes.
    try { new ResizeObserver(() => { if (cur && tipEl.classList.contains('show')) place(); }).observe(tipEl); } catch (e) {}
    document.addEventListener('mouseover', (e) => {
      // Entering the bubble itself (its rows) cancels a pending hide.
      try { if (e.target && e.target.closest && e.target.closest('#deckFloatTip')) { clearTimeout(hideT); return; } } catch (err) {}
      const t = e.target && e.target.closest ? e.target.closest('[data-tip], [data-tip-img], [data-tip-url]') : null;
      if (!t || t.id === 'resizer' || t.id === 'vResizer') return;
      if (t === cur) return;
      show(t);
    });
    // Native title= fallback: promote to a temporary data-tip so EVERY
    // tooltip renders through the same custom bubble (consistent UI).
    // hide() above demotes it back, restoring the native attribute.
    document.addEventListener('mouseover', (e) => {
      try {
        if (cur) return;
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
      } catch (err) {}
    });
    document.addEventListener('mouseout', (e) => {
      if (!cur) return;
      const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-tip], [data-tip-img], [data-tip-url]') : null;
      if (to === cur) return;
      // Moving onto the bubble's own rows (latest uploads) keeps the card;
      // anywhere else gets a grace period so gaps don't kill it mid-travel.
      try { if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#deckFloatTip')) return; } catch (err) {}
      hideSoon();
    });
    document.addEventListener('mousemove', (e) => { lastXY = [e.clientX, e.clientY]; if (cur) place(); }, { passive: true });
    document.addEventListener('mouseleave', () => { lastXY = null; });
    // Right-click must not dismiss the card first (it opens the row's menu);
    // neither must a left press on a row (the click that plays it follows).
    document.addEventListener('mousedown', (e) => {
      if (e && e.button === 2) return;
      try { if (e.target && e.target.closest && e.target.closest('#deckFloatTip .mt-li')) return; } catch (err) {}
      hide();
    }, true);
    // Click a latest-upload row in the merged channel card: play it here.
    tipEl.addEventListener('click', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.mt-li[data-drag-url]') : null;
      if (!row) return;
      const u = row.getAttribute('data-drag-url');
      if (!u) return;
      e.stopPropagation();
      try { hide(); } catch (err) {}
      try { if (typeof input !== 'undefined' && input) input.value = u; } catch (err) {}
      try { loadUrl(u, typeof activeSlot === 'number' ? activeSlot : 0); } catch (err) {}
    });
    // Only a scroll that moves the described element hides the bubble (chat
    // and lists scrolling elsewhere must not), and only a real loss of focus
    // (an embedded player taking focus inside the window is not one).
    document.addEventListener('scroll', (e) => {
      if (!cur) return;
      const t = e.target;
      if (t === document || t === document.documentElement || t === document.body || (t && t.contains && t.contains(cur))) hide();
    }, true);
    window.addEventListener('blur', () => { setTimeout(() => { try { if (!document.hasFocus()) hide(); } catch (e) { hide(); } }, 0); });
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
          } catch (e) {}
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
          try { if (f.isConnected) f.reload(); } catch (e) {}
        });
      } catch (e) {
        errorLine.textContent = String(e.message || e);
      }
    });
  }


