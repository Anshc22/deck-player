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
    } catch (e) {}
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
      try { deckVinfoFetch(s.url); } catch (e) {}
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
    } catch (e) {}
  }, 20000);

  // Channels to draw suggestions from, strongest first: remembered channels
  // with 2+ minutes watched (favorites included — you follow them for a reason).
  function deckSuggestChannels(platform, excludeId) {
    const m = deckViewedChannels();
    return Object.keys(m).map(k => m[k])
      .filter(e => e.platform === platform && (e.secs || 0) >= 120 && e.id !== excludeId)
      .sort((a, b) => ((b.secs || 0) * 0.5 + (b.last || 0) / 3.6e6) - ((a.secs || 0) * 0.5 + (a.last || 0) / 3.6e6))
      .slice(0, 6);
  }
  const deckChanFeedCache = {};
  async function deckChannelFeed(e) {
    const hit = deckChanFeedCache[e.platform + ':' + e.id];
    if (hit && Date.now() - hit.at < 30 * 60000) return hit.items;
    let items = [];
    try {
      if (e.platform === 'youtube' && window.deck && window.deck.ytChannelVideos) {
        const r = await window.deck.ytChannelVideos(e.id);
        if (r && r.ok) items = (r.videos || []).map(v => ({
          url: v.short ? 'https://www.youtube.com/shorts/' + v.videoId : 'https://www.youtube.com/watch?v=' + v.videoId,
          title: v.title, thumb: v.thumb || ('https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg'),
          pubMs: Date.parse(v.published) || null, views: v.views || null, short: !!v.short, channel: e.name, channelId: e.id, tag: 'video'
        }));
      } else if (e.platform === 'twitch' || e.platform === 'kick') {
        const vods = await deckVodFetch({ kind: e.platform, channel: e.id });
        items = (vods || []).map(v => ({ url: v.url, title: v.title, thumb: v.thumb, pubMs: v.ts || null, views: v.views, channel: e.name, tag: 'vod' }));
      }
    } catch (err) {}
    deckChanFeedCache[e.platform + ':' + e.id] = { at: Date.now(), items };
    return items;
  }

  function deckRelKeep(it, curUrl) {
    if (!it || !it.url || it.info) return true;
    if (curUrl && it.url === curUrl) return false;
    if (!deckShowShorts() && deckIsShortItem(it)) return false;
    if (deckHideWatched() && deckIsWatched(it.url)) return false;
    try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo(it)) return false; } catch (e) {}
    return true;
  }
  async function deckUpNextAugment(slot) {
    if (!Array.isArray(deckRelItems)) return;
    const s = slots[slot];
    const p = s && s.parsed;
    const cur = s && s.url;
    const note = deckRelItems.find(it => it && it.info && /watched video/.test(it.info));
    let items = deckRelItems.filter(it => it !== note);
    // Channels you watch
    try {
      if (deckRememberChannels() && p) {
        const plat = p.kind === 'youtube' ? 'youtube' : (p.kind === 'twitch' || p.kind === 'twitch-vod') ? 'twitch' : (p.kind === 'kick' || p.kind === 'kick-vod') ? 'kick' : null;
        const curCh = deckSlotChannel(slot);
        const chans = plat ? deckSuggestChannels(plat, curCh && curCh.id) : [];
        const have = {};
        items.forEach(it => { have[it.url] = true; });
        const extra = [];
        const feeds = await Promise.all(chans.map(c => deckChannelFeed(c).then(list => ({ c, list })).catch(() => ({ c, list: [] }))));
        feeds.forEach(({ c, list }) => {
          list.filter(it => !have[it.url] && deckRelKeep(it, cur)).slice(0, 3).forEach(it => {
            have[it.url] = true;
            extra.push(Object.assign({}, it, { sub: 'Channel you watch · ' + (c.name || it.channel || ''), fromWatched: true }));
          });
        });
        // Round-robin across channels, newest first within each.
        const byCh = {};
        extra.forEach(it => { (byCh[it.channel] = byCh[it.channel] || []).push(it); });
        const rr = [];
        let more = true;
        while (more) { more = false; Object.keys(byCh).forEach(k => { const x = byCh[k].shift(); if (x) { rr.push(x); more = true; } }); }
        if (rr.length) {
          const mixed = [];
          let k = 0;
          items.forEach((it, idx) => { mixed.push(it); if ((idx + 1) % 3 === 0 && k < rr.length) mixed.push(rr[k++]); });
          while (k < rr.length && mixed.length < 48) mixed.push(rr[k++]);
          items = mixed;
        }
        try { items.forEach(it => { if (it.fromWatched) deckVinfoSeed(it); }); } catch (e) {}
      }
    } catch (e) {}
    items = items.slice(0, 48);
    if (note) items.push(note);   // the "N watched hidden" line stays last
    deckRelItems = items;
    renderRelated();
  }
  // Every Up Next render drops fully watched videos and Shorts (per
  // Settings) — so the list never flashes them before the extras arrive.
  (function() {
    const __renderRelatedKeep = renderRelated;
    renderRelated = function() {
      try {
        if (Array.isArray(deckRelItems)) {
          const s = slots[deckRelFor >= 0 ? deckRelFor : activeSlot];
          const cur = s && s.url;
          // A later render (Up Next extras arriving) keeps the earlier count.
          const prev = deckRelItems.find(it => it && it.info && /watched video/.test(it.info));
          const prevN = prev ? parseInt(prev.info, 10) || 0 : 0;
          const base = deckRelItems.filter(it => it !== prev);
          const kept = base.filter(it => deckRelKeep(it, cur));
          const hidden = prevN + base.length - kept.length;
          if (hidden > 0 && deckHideWatched()) kept.push({ info: hidden + ' watched video' + (hidden === 1 ? '' : 's') + ' hidden (Settings → Library & recommendations).' });
          deckRelItems = kept;
        }
      } catch (e) {}
      return __renderRelatedKeep.apply(this, arguments);
    };
  })();
  (function() {
    const __relFetchAug = deckRelatedFetch;
    deckRelatedFetch = async function(slot) {
      const r = await __relFetchAug.apply(this, arguments);
      try { await deckUpNextAugment(typeof slot === 'number' ? slot : activeSlot); } catch (e) {}
      return r;
    };
  })();
