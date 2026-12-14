  // ——— Channels you watch → Up Next ———
  // Deck remembers the channels whose videos / VODs you actually watch (2+
  // minutes), favorites or not, and mixes their newest unwatched videos into
  // Up Next (one in every four rows, labelled "Channel you watch"). Up Next
  // also hides fully watched videos (Settings threshold) and Shorts unless
  // Settings says otherwise.
  const VIEWED_KEY = 'deck_viewed_channels_v1';
  function deckViewedChannels() {
    try { return JSON.parse(localStorage.getItem(VIEWED_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function deckViewedSave(m) {
    try {
      const ks = Object.keys(m);
      if (ks.length > 200) ks.sort((a, b) => (m[a].last || 0) - (m[b].last || 0)).slice(0, ks.length - 200).forEach(k => delete m[k]);
      localStorage.setItem(VIEWED_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:16', e); }
  }
  // Channel of what a slot is playing: { key, platform, id, name } or null.
  function deckSlotChannel(i) {
    const s = slots[i];
    const p = s && s.parsed;
    if (!p) return null;
    if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && p.channel) return { key: 'twitch:' + p.channel.toLowerCase(), platform: 'twitch', id: p.channel.toLowerCase(), name: p.channel };
    if ((p.kind === 'kick' || p.kind === 'kick-vod') && p.channel) return { key: 'kick:' + p.channel.toLowerCase(), platform: 'kick', id: p.channel.toLowerCase(), name: p.channel };
    if (p.kind === 'youtube' && p.id) {
      const v = deckVinfoGet(s.url);
      if (v.channelId) return { key: 'yt:' + v.channelId, platform: 'youtube', id: v.channelId, name: v.channel || '' };
      try { deckVinfoFetch(s.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:28', e); }
    }
    return null;
  }
  // Every 20s: add watch time to the channel of each slot whose position moved.
  const deckViewedLastT = {};
  setInterval(() => {
    try {
      if (!deckRememberChannels()) return;
      const m = deckViewedChannels();
      let changed = false;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s || !s.parsed) continue;
        let t = null;
        const k = s.parsed.kind;
        if (k === 'youtube') t = s.ytTime;
        else {
          const v = screens[i] && screens[i].querySelector('video.nv-main, video');
          if (v && !v.paused) t = v.currentTime || 0;
          else if ((k === 'twitch' || k === 'kick') && !s.userPaused) t = (deckViewedLastT[i] || 0) + 20;   // live embeds: time on screen
        }
        if (!(t >= 0)) continue;
        const prev = deckViewedLastT[i];
        deckViewedLastT[i] = t;
        const d = prev == null ? 0 : t - prev;
        if (!(d > 0 && d <= 60)) continue;
        const ch = deckSlotChannel(i);
        if (!ch) continue;
        const e = m[ch.key] || { platform: ch.platform, id: ch.id, name: ch.name, secs: 0, first: Date.now() };
        e.secs = Math.round((e.secs || 0) + d);
        e.last = Date.now();
        if (ch.name) e.name = ch.name;
        m[ch.key] = e;
        changed = true;
      }
      if (changed) deckViewedSave(m);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:65', e); }
  }, 20000);

  // Channels to draw suggestions from, strongest first: remembered channels
  // with 2+ minutes watched (favorites included — you follow them for a reason).
  function deckSuggestChannels(platform, excludeId) {
    const m = deckViewedChannels();
    return Object.keys(m).map(k => m[k])
      .filter(e => (!platform || platform === 'all' || e.platform === platform) && (e.secs || 0) >= 120 && e.id !== excludeId)
      .sort((a, b) => ((b.secs || 0) * 0.5 + (b.last || 0) / 3.6e6) - ((a.secs || 0) * 0.5 + (a.last || 0) / 3.6e6))
      .slice(0, 6);
  }
  // Cross-platform channel pool for Up Next: pulls remembered channels +
  // favorites across YouTube, Twitch, and Kick irrespective of the active
  // slot's platform, round-robined across platforms (other platforms first).
  function deckSuggestCrossPlatformChannels(excludePlat, excludeId, perPlatform = 3) {
    const plats = ['youtube', 'twitch', 'kick'];
    const exPlat = excludePlat ? String(excludePlat).toLowerCase() : '';
    const exId = excludeId ? String(excludeId).toLowerCase() : '';
    const byPlat = { youtube: [], twitch: [], kick: [] };
    const seen = new Set();
    const isExcluded = (plat, id) => !!(exPlat && exId && plat === exPlat && String(id || '').toLowerCase() === exId);
    const pushChan = (plat, id, name, score) => {
      if (!byPlat[plat] || !id) return;
      const normId = plat === 'youtube' ? String(id) : String(id).toLowerCase();
      if (isExcluded(plat, normId)) return;
      const key = plat + ':' + normId.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      byPlat[plat].push({ platform: plat, id: normId, name: name || normId, _score: score || 0 });
    };
    try {
      if (deckRememberChannels()) {
        const m = deckViewedChannels();
        Object.keys(m).map(k => m[k])
          .filter(e => e && byPlat[e.platform] && (e.secs || 0) >= 120 && e.id)
          .sort((a, b) => ((b.secs || 0) * 0.5 + (b.last || 0) / 3.6e6) - ((a.secs || 0) * 0.5 + (a.last || 0) / 3.6e6))
          .forEach(e => pushChan(e.platform, e.id, e.name || e.id, (e.secs || 0) * 0.5 + (e.last || 0) / 3.6e6));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:cross-viewed', e); }
    // Supplement from favorites so every platform the user follows contributes
    // even if recent watch time was concentrated on another platform.
    try {
      const favs = (typeof favorites !== 'undefined' && Array.isArray(favorites)) ? favorites.slice() : [];
      favs.sort((a, b) => {
        const la = (typeof liveStatus !== 'undefined' && liveStatus[a.url] === 'on') ? 1 : 0;
        const lb = (typeof liveStatus !== 'undefined' && liveStatus[b.url] === 'on') ? 1 : 0;
        return lb - la;
      });
      favs.forEach(f => {
        if (!f || !f.url) return;
        const p = parseUrl(f.url);
        if (!p) return;
        if (p.kind === 'youtube-channel') {
          const id = p.channelId || (p.handle ? '@' + p.handle : p.legacy ? '@' + p.legacy : '');
          if (id) pushChan('youtube', id, f.label || id, 1);
        } else if (p.kind === 'twitch' && p.channel) {
          pushChan('twitch', p.channel.toLowerCase(), f.label || p.channel, 1);
        } else if (p.kind === 'kick' && p.channel) {
          pushChan('kick', p.channel.toLowerCase(), f.label || p.channel, 1);
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:cross-favs', e); }
    // Order platforms with OTHER platforms first so cross-platform channels
    // always get slots even when the active platform already has 30+ items.
    const orderedPlats = plats.filter(pl => pl !== exPlat).concat(plats.filter(pl => pl === exPlat));
    const buckets = orderedPlats.map(pl => byPlat[pl].slice(0, pl === exPlat ? Math.max(1, perPlatform - 1) : perPlatform));
    const out = [];
    let more = true;
    while (more) {
      more = false;
      for (let i = 0; i < buckets.length; i++) {
        const next = buckets[i].shift();
        if (next) { out.push(next); more = true; }
      }
    }
    return out;
  }
  const deckChanFeedCache = {};
  async function deckChannelFeed(e) {
    const hit = deckChanFeedCache[e.platform + ':' + e.id];
    const cached = hit && Date.now() - hit.at < 30 * 60000;
    const livePromise = deckRelChannelLives({ kind: e.platform === 'youtube' ? 'youtube-channel' : e.platform,
      channelId: e.platform === 'youtube' ? e.id : undefined, channel: e.id });
    let items = cached ? hit.items.filter(it => !it.channelLive) : [];
    try {
      if (cached) {
        // Reuse uploads, but recheck live streams through their short cache.
      } else if (e.platform === 'youtube' && window.deck && window.deck.ytChannelVideos) {
        const r = await window.deck.ytChannelVideos(e.id);
        if (r && r.ok) items = (r.videos || []).map(v => ({
          url: v.short ? 'https://www.youtube.com/shorts/' + v.videoId : 'https://www.youtube.com/watch?v=' + v.videoId,
          title: v.title, thumb: v.thumb || ('https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg'),
          pubMs: Date.parse(v.published) || null, views: v.views || null, short: !!v.short, channel: e.name, channelId: e.id,
          tag: v.upcoming ? 'upcoming' : v.live ? 'live' : 'video', upcoming: !!v.upcoming, live: !!v.live, pastLive: v.pastLive
        }));
      } else if (e.platform === 'twitch' || e.platform === 'kick') {
        let vods = [];
        try { vods = await deckVodFetch({ kind: e.platform, channel: e.id }); } catch (_) { vods = []; }
        if (e.platform === 'twitch' && (!vods || !vods.length) && window.deck && window.deck.twitchPublic) {
          try {
            const pub = await window.deck.twitchPublic({ op: 'videos', login: e.id });
            if (pub && pub.ok && Array.isArray(pub.videos)) {
              vods = pub.videos.map(v => ({
                url: 'https://www.twitch.tv/videos/' + v.id,
                title: v.title || ('Twitch VOD ' + v.id),
                thumb: v.thumb || '',
                ts: Date.parse(v.publishedAt || '') || 0,
                views: v.views
              }));
            }
          } catch (_) {}
        }
        items = (vods || []).map(v => ({ url: v.url, title: v.title, thumb: v.thumb, pubMs: v.ts || null, views: v.views, channel: e.name || e.id, tag: 'vod', pastLive: true }));
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:99', err); }
    const live = await livePromise;
    items = deckRelPrioritize((live ? live.items : hit ? hit.items.filter(it => it.channelLive) : []).concat(items), 40);
    deckChanFeedCache[e.platform + ':' + e.id] = { at: cached ? hit.at : Date.now(), items };
    return items;
  }

  function deckRelKeep(it, curUrl, snapshot) {
    if (!it || !it.url || it.info) return true;
    if (curUrl && it.url === curUrl && !it.channelLive) return false;
    if (!deckShowShorts() && deckIsShortItem(it)) return false;
    if (deckHideWatched() && !it.channelLive && deckIsWatched(it.url, snapshot)) return false;
    try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo(it)) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:111', e); }
    return true;
  }
  async function deckUpNextAugment(slot) {
    if (!Array.isArray(deckRelItems)) return;
    const gen = deckRelFetchGen;
    const s = slots[slot];
    const p = s && s.parsed;
    const cur = s && s.url;
    const isLocalSlot = !!(p && p.kind === 'local') || (typeof deckLocalReal === 'function' && deckLocalReal(cur));
    if (isLocalSlot) return;
    const note = deckRelItems.find(it => it && it.info && /watched video/.test(it.info));
    let items = deckRelItems.filter(it => it !== note);
    // Cross-platform channels (YouTube, Twitch, Kick) irrespective of the selected slot's platform.
    try {
      const plat = p ? (p.kind === 'youtube' || p.kind === 'youtube-channel' ? 'youtube' : (p.kind === 'twitch' || p.kind === 'twitch-vod') ? 'twitch' : (p.kind === 'kick' || p.kind === 'kick-vod') ? 'kick' : null) : null;
      const curCh = deckSlotChannel(slot);
      const chans = deckSuggestCrossPlatformChannels(curCh?.platform || plat, curCh?.id, 3);
      if (chans.length) {
        const have = {};
        items.forEach(it => { if (it && it.url) have[it.url] = true; });
        const byPlatCh = { youtube: {}, twitch: {}, kick: {} };
        const feeds = await Promise.all(chans.map(c => deckChannelFeed(c).then(list => ({ c, list })).catch(() => ({ c, list: [] }))));
        if (gen !== deckRelFetchGen) return;
        const snapshot = deckWatchSnapshot(true);
        feeds.forEach(({ c, list }) => {
          const eligible = list.filter(it => !have[it.url] && deckRelKeep(it, cur, snapshot));
          const chKey = c.name || c.id;
          const platMap = byPlatCh[c.platform] || (byPlatCh[c.platform] = {});
          eligible.filter(it => it.channelLive).concat(eligible.filter(it => !it.channelLive).slice(0, 3)).forEach(it => {
            have[it.url] = true;
            const enriched = Object.assign({}, it, { channel: it.channel || chKey, sub: 'Channel you watch · ' + chKey, fromWatched: true });
            (platMap[chKey] = platMap[chKey] || []).push(enriched);
          });
        });
        // Round-robin within each platform across channels, then criss-cross across platforms.
        const platQueues = Object.keys(byPlatCh).map(pl => {
          const chMap = byPlatCh[pl];
          const q = [];
          let moreCh = true;
          while (moreCh) {
            moreCh = false;
            Object.keys(chMap).forEach(chKey => { const x = chMap[chKey].shift(); if (x) { q.push(x); moreCh = true; } });
          }
          return { pl, q };
        }).filter(b => b.q.length);
        // Put platforms other than the active slot first so cross-platform items criss-cross near the top.
        platQueues.sort((a, b) => (a.pl === plat ? 1 : 0) - (b.pl === plat ? 1 : 0));
        const rr = [];
        let morePl = true;
        while (morePl) {
          morePl = false;
          platQueues.forEach(b => { const x = b.q.shift(); if (x) { rr.push(x); morePl = true; } });
        }
        if (rr.length) {
          // Drop the "only YouTube/Twitch/Kick" placeholder when cross-platform suggestions are available.
          items = items.filter(it => !(it && it.info && /Related suggestions work for/i.test(it.info)));
          const mixed = [];
          let k = 0;
          items.forEach((it) => {
            mixed.push(it);
            if (k < rr.length) mixed.push(rr[k++]);
          });
          while (k < rr.length) mixed.push(rr[k++]);
          items = mixed;
        }
        try { items.forEach(it => { if (it.fromWatched) deckVinfoSeed(it); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:152', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:154', e); }
    if (gen !== deckRelFetchGen) return;
    items = deckRelPrioritize(items, 60);
    if (note) items.push(note);   // the "N watched hidden" line stays last
    deckRelItems = items;
    renderRelated();
  }
  // Every Up Next render drops fully watched videos and Shorts (per
  // Settings) — so the list never flashes them before the extras arrive.
  (function() {
    const __renderRelatedKeep = renderRelated;
    renderRelated = function() { if(!DeckPanelRuntime.owns('upnext'))return;
      try {
        if (Array.isArray(deckRelItems)) {
          const s = slots[deckRelFor >= 0 ? deckRelFor : activeSlot];
          const cur = s && s.url;
          // A later render (Up Next extras arriving) keeps the earlier count.
          const prev = deckRelItems.find(it => it && it.info && /watched video/.test(it.info));
          const prevN = prev ? parseInt(prev.info, 10) || 0 : 0;
          const base = deckRelItems.filter(it => it !== prev);
          const snapshot = deckWatchSnapshot(true);
          const kept = base.filter(it => deckRelKeep(it, cur, snapshot));
          const hidden = prevN + base.length - kept.length;
          if (hidden > 0 && deckHideWatched()) kept.push({ info: hidden + ' watched video' + (hidden === 1 ? '' : 's') + ' hidden (Settings → Library & recommendations).' });
          deckRelItems = kept;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:179', e); }
      return __renderRelatedKeep.apply(this, arguments);
    };
  })();
  (function() {
    const __relFetchAug = deckRelatedFetch;
    deckRelatedFetch = async function(slot) {
      const r = await __relFetchAug.apply(this, arguments);
      if (r === false) return r;
      try { await deckUpNextAugment(typeof slot === 'number' ? slot : activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('38-channels-upnext:188', e); }
      return r;
    };
  })();
