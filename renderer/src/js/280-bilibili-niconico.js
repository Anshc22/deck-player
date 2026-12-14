  // ═══ #437 Bilibili and Niconico connectors ═══
  // Search, play, metadata, on-page chat/danmaku and an honest per-source
  // capability matrix for Bilibili (VOD + Live) and Niconico (VOD + Live).
  const BN = { searchProvider: null };
  const BN_KINDS = { bilibili: 1, 'bilibili-live': 1, niconico: 1, 'niconico-live': 1 };
  const BN_NAME = { bilibili: 'Bilibili', 'bilibili-live': 'Bilibili LIVE', niconico: 'Niconico', 'niconico-live': 'Niconico LIVE' };
  const BN_COLOR = { bilibili: '#00a1d6', 'bilibili-live': '#00a1d6', niconico: '#252525', 'niconico-live': '#252525' };
  const BN_CAPS = {
    bilibili: [
      { id: 'search', label: 'Search', state: 'available', reason: 'Public Bilibili video search API (subject to regional rate limits).' },
      { id: 'playback', label: 'Playback', state: 'available', reason: 'Official Bilibili embed player (or native direct stream via yt-dlp).' },
      { id: 'transport', label: 'Play / pause & seek', state: 'conditional', reason: 'Controlled inside the official player; full Deck seek when using yt-dlp native mode.' },
      { id: 'danmaku', label: 'Danmaku / comments', state: 'available', reason: 'Native danmaku overlay supported in the official Bilibili player.' },
      { id: 'quality', label: 'Quality selection', state: 'conditional', reason: 'Up to 720p/1080p in embed; higher bitrates require provider sign-in or yt-dlp.' },
      { id: 'dsp', label: 'Audio DSP & EQ', state: 'conditional', reason: 'Available when resolved via yt-dlp native stream; unavailable in cross-origin iframe.' }
    ],
    'bilibili-live': [
      { id: 'search', label: 'Live room lookup', state: 'available', reason: 'Room status, title and viewer metadata via public live room API.' },
      { id: 'playback', label: 'Live playback', state: 'available', reason: 'Hosts the live room page in Deck session with mute/volume control.' },
      { id: 'chat', label: 'Live danmaku chat', state: 'available', reason: 'On-page live chat pane; sending messages requires Bilibili sign-in.' },
      { id: 'seek', label: 'DVR / rewind', state: 'unavailable', reason: 'Bilibili Live does not expose a public client-side DVR buffer.' },
      { id: 'dsp', label: 'Audio DSP & EQ', state: 'unavailable', reason: 'Webview audio stays outside Deck’s WebAudio DSP graph.' }
    ],
    niconico: [
      { id: 'search', label: 'Search', state: 'available', reason: 'Official Niconico Snapshot Search API v2 (keywords, views, tags, duration).' },
      { id: 'playback', label: 'Playback', state: 'available', reason: 'Official Niconico embed player with postMessage JS API.' },
      { id: 'transport', label: 'Play / pause, seek & volume', state: 'available', reason: 'Controlled directly by Deck via Niconico embed JS API.' },
      { id: 'danmaku', label: 'Scrolling comments', state: 'available', reason: 'Niconico comment overlay runs inside the official embed player.' },
      { id: 'quality', label: 'Quality selection', state: 'conditional', reason: 'Adaptive quality handled by Niconico player; premium bitrates require sign-in.' },
      { id: 'dsp', label: 'Audio DSP & EQ', state: 'unavailable', reason: 'Cross-origin embed audio is outside Deck’s WebAudio DSP graph.' }
    ],
    'niconico-live': [
      { id: 'search', label: 'Broadcast lookup', state: 'conditional', reason: 'Direct lv-ID links supported; search covers VOD catalog.' },
      { id: 'playback', label: 'Live playback', state: 'available', reason: 'Hosts the Niconico Live watch page in Deck session.' },
      { id: 'chat', label: 'Live comments / chat', state: 'available', reason: 'On-page live chat pane; posting requires a Niconico account.' },
      { id: 'seek', label: 'Timeshift / seek', state: 'conditional', reason: 'Timeshift depends on broadcast settings and Niconico account tier.' },
      { id: 'dsp', label: 'Audio DSP & EQ', state: 'unavailable', reason: 'Webview audio stays outside Deck’s WebAudio DSP graph.' }
    ]
  };
  function bnCapabilities(kindOrUrl) {
    let k = String(kindOrUrl || '');
    if (/^https?:\/\//i.test(k)) {
      const p = bnParse(k);
      k = p ? p.kind : '';
    }
    return (BN_CAPS[k] || []).map(row => Object.assign({}, row));
  }
  function bnParse(raw) {
    let url;
    try { url = new URL(String(raw || '').trim()); } catch (_) { return null; }
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.toLowerCase().replace(/^www\.|^m\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (host === 'bilibili.com' || host === 'b23.tv' || host === 'player.bilibili.com') {
      let bvid = url.searchParams.get('bvid') || '';
      let aid = url.searchParams.get('aid') || '';
      if (!bvid && !aid) {
        const bm = url.pathname.match(/\/(?:video\/)?(BV[0-9A-Za-z]{8,14})/i);
        if (bm) bvid = bm[1];
        else {
          const am = url.pathname.match(/\/(?:video\/)?av(\d{3,14})/i);
          if (am) aid = am[1];
        }
      }
      if (bvid || aid) {
        const page = Math.max(1, parseInt(url.searchParams.get('p') || url.searchParams.get('page') || '1', 10) || 1);
        const id = bvid || ('av' + aid);
        return {
          kind: 'bilibili', id, bvid: bvid || '', aid: aid || '', page,
          url: 'https://www.bilibili.com/video/' + id + (page > 1 ? '?p=' + page : ''),
          label: 'Bilibili · ' + id
        };
      }
      return null;
    }
    if (host === 'live.bilibili.com') {
      const rm = (parts[0] === 'h5' ? parts[1] : parts[0]) || '';
      if (/^\d{1,12}$/.test(rm)) {
        return { kind: 'bilibili-live', id: rm, roomId: rm, live: true, url: 'https://live.bilibili.com/' + rm, label: 'Bilibili LIVE · ' + rm };
      }
      return null;
    }
    if (host === 'nicovideo.jp' || host === 'sp.nicovideo.jp' || host === 'nico.ms' || host === 'embed.nicovideo.jp') {
      let vid = '';
      if (host === 'nico.ms' && parts[0] && /^(sm|nm|so)\d+$/i.test(parts[0])) vid = parts[0].toLowerCase();
      else {
        const vm = url.pathname.match(/\/watch\/((?:sm|nm|so)\d+)/i);
        if (vm) vid = vm[1].toLowerCase();
      }
      if (vid) {
        return { kind: 'niconico', id: vid, url: 'https://www.nicovideo.jp/watch/' + vid, label: 'Niconico · ' + vid };
      }
      return null;
    }
    if (host === 'live.nicovideo.jp' || host === 'live2.nicovideo.jp') {
      const lm = url.pathname.match(/\/watch\/(lv\d+)/i);
      if (lm) {
        const id = lm[1].toLowerCase();
        return { kind: 'niconico-live', id, live: true, url: 'https://live.nicovideo.jp/watch/' + id, label: 'Niconico LIVE · ' + id };
      }
      return null;
    }
    return null;
  }
  const __parseUrlBn = parseUrl;
  parseUrl = function(raw) {
    try {
      if (!(typeof deckWebsiteMode === 'function' && deckWebsiteMode(raw) === 'website')) {
        const p = bnParse(raw);
        if (p) return p;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('280-bilibili-niconico:parse', e); }
    return __parseUrlBn.apply(this, arguments);
  };
  try {
    deckHook('loadUrl', '280-bilibili-niconico-__loadUrlB23', function(next, args) {
      const raw = String(args[0] || '').trim();
      const targetSlot = args[1];
      const opts = args[2];
      let isB23Short = false;
      try {
        const u = new URL(raw);
        const h = u.hostname.toLowerCase().replace(/^www\./, '');
        if (h === 'b23.tv' && !bnParse(raw) && /^\/[0-9A-Za-z]{4,16}\/?$/.test(u.pathname)) isB23Short = true;
      } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
      if (!isB23Short || !(window.deck && typeof window.deck.fetchText === 'function')) return next(args);
      return (async () => {
        try {
          const r = await window.deck.fetchText(raw);
          const resolved = (r && r.url && bnParse(r.url)) ? r.url : '';
          if (resolved) return next([resolved, targetSlot, opts]);
        } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
        return next(args);
      })();
    }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('280-bilibili-niconico:b23', e); }

  // ——— Niconico Embed JS API Controller ———
  function bnCtlNew(frame, opts) {
    const c = {
      kind: 'niconico', frame, t: 0, at: Date.now(), dur: (opts && opts.dur) || null,
      paused: true, ready: false, vol: 100, muted: !!(opts && opts.muted), ended: false, started: false
    };
    c.post = (eventName, data) => {
      try {
        frame.contentWindow.postMessage({ sourceConnectorType: 1, playerId: '1', eventName, data: data || {} }, 'https://embed.nicovideo.jp');
      } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
    };
    c.play = () => c.post('play');
    c.pause = () => c.post('pause');
    c.seek = (t) => { const s = Math.max(0, Number(t) || 0); c.post('seek', { time: Math.round(s * 1000) }); c.t = s; c.at = Date.now(); };
    c.setVolume = (v) => { c.vol = Math.max(0, Math.min(100, Number(v) || 0)); c.post('volumeChange', { volume: c.vol / 100 }); };
    c.setMuted = (m) => { c.muted = !!m; c.post('mute', { mute: c.muted }); };
    frame._bn = c;
    return c;
  }
  function bnCtl(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed || s.parsed.kind !== 'niconico' || !screens[i]) return null;
      const f = screens[i].querySelector('iframe');
      return (f && f._bn) || null;
    } catch (_) { return null; }
  }
  function bnSlotOfWin(w) {
    for (let k = 0; k < MAX_SLOTS; k++) {
      try { const f = screens[k] && screens[k].querySelector('iframe'); if (f && f._bn && f.contentWindow === w) return k; } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
    }
    return -1;
  }
  window.addEventListener('message', (e) => {
    try {
      if (e.origin !== 'https://embed.nicovideo.jp') return;
      const i = bnSlotOfWin(e.source);
      if (i < 0) return;
      const c = bnCtl(i);
      if (!c) return;
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      const ev = d.eventName || '';
      const info = d.data || {};
      if (ev === 'loadComplete') { c.ready = true; if (c.muted) c.setMuted(true); }
      else if (ev === 'playerMetadataChange') {
        if (Number.isFinite(info.currentTime)) { c.t = info.currentTime / 1000; c.at = Date.now(); }
        if (Number.isFinite(info.duration) && info.duration > 0) c.dur = info.duration / 1000;
      } else if (ev === 'playerStatusChange') {
        const st = Number(info.playerStatus);
        if (st === 2) { c.paused = false; c.started = true; c.ended = false; c.at = Date.now(); }
        else if (st === 3) c.paused = true;
        else if (st === 4) { const wasEnded = c.ended; c.paused = true; c.ended = true; if (!wasEnded && typeof deckAutoplayNext === 'function') deckAutoplayNext(i); }
      }
    } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
  });

  // ——— Building Bilibili & Niconico players ———
  function bnSlotOfEl(el) { for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && el && screens[k].contains(el)) return k; return -1; }
  const __buildIframeBn = buildIframe;
  buildIframe = function(parsed, muted) {
    if (!parsed || !BN_KINDS[parsed.kind]) return __buildIframeBn.apply(this, arguments);
    const k = parsed.kind;
    if (k === 'bilibili') {
      const f = document.createElement('iframe');
      f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
      f.allowFullscreen = true;
      f.referrerPolicy = 'no-referrer';
      const q = parsed.bvid ? ('bvid=' + encodeURIComponent(parsed.bvid)) : ('aid=' + encodeURIComponent(parsed.aid));
      f.src = 'https://player.bilibili.com/player.html?' + q + '&page=' + (parsed.page || 1) + '&high_quality=1&danmaku=1&autoplay=1';
      f.className = 'bn-embed bn-bilibili';
      return f;
    }
    if (k === 'niconico') {
      const f = document.createElement('iframe');
      f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
      f.allowFullscreen = true;
      f.src = 'https://embed.nicovideo.jp/watch/' + encodeURIComponent(parsed.id) + '?jsapi=1&playerId=1';
      f.className = 'bn-embed bn-niconico';
      bnCtlNew(f, { muted });
      return f;
    }
    const w = document.createElement('webview');
    w.setAttribute('allowfullscreen', 'true');
    w.setAttribute('webpreferences', 'autoplayPolicy=no-user-gesture-required');
    w.style.cssText = 'width:100%;height:100%;border:0;background:#000;';
    w.dataset.bnLive = parsed.kind;
    w.src = parsed.url;
    w.addEventListener('dom-ready', () => {
      try { const i = bnSlotOfEl(w); if (i >= 0) w.setAudioMuted(!!effectiveMuted(i)); } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
    });
    return w;
  };

  // ——— Metadata fetch ———
  function bnLabel(i, title, author, thumb, dur) {
    try {
      if (i < 0) return;
      const s = slots[i];
      if (!s) return;
      if (typeof deckVinfoSet === 'function') deckVinfoSet(s.url, { title: title || null, channel: author || null, thumb: thumb || null, durSec: dur > 0 ? Math.round(dur) : null });
      if (title && (!s.label || s.label === s.parsed.label || s.label === s.url)) s.label = String(title).slice(0, 120);
      if (thumb) s.thumb = thumb;
      try { updateSlotPicker(); updateSlotChrome(); if (typeof deckPaintSlotLabels === 'function') deckPaintSlotLabels(); } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
    } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
  }
  async function bnMeta(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed || !BN_KINDS[s.parsed.kind] || !window.deck) return;
      const p = s.parsed;
      if (p.kind === 'bilibili' && window.deck.fetchJson) {
        const q = p.bvid ? ('bvid=' + encodeURIComponent(p.bvid)) : ('aid=' + encodeURIComponent(p.aid));
        const r = await window.deck.fetchJson('https://api.bilibili.com/x/web-interface/view?' + q);
        const d = r && r.ok && r.data && r.data.data;
        if (d && slots[i] === s) bnLabel(i, d.title, d.owner && d.owner.name, d.pic ? String(d.pic).replace(/^http:/, 'https:') : '', d.duration || 0);
      } else if (p.kind === 'bilibili-live' && window.deck.fetchJson) {
        const r = await window.deck.fetchJson('https://api.live.bilibili.com/room/v1/Room/get_info?room_id=' + encodeURIComponent(p.roomId));
        const d = r && r.ok && r.data && r.data.data;
        if (d && slots[i] === s) bnLabel(i, d.title, 'Room ' + p.roomId, d.user_cover || d.keyframe || '', 0);
      } else if (p.kind === 'niconico' && window.deck.fetchText) {
        const r = await window.deck.fetchText('https://ext.nicovideo.jp/api/getthumbinfo/' + encodeURIComponent(p.id));
        const xml = r && r.text ? String(r.text) : '';
        const tag = (n) => { const m = new RegExp('<' + n + '>([\\s\\S]*?)</' + n + '>', 'i').exec(xml); return m ? m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim() : ''; };
        const title = tag('title');
        if (title && slots[i] === s) {
          const len = tag('length');
          const lm = /^(\d+):(\d+)$/.exec(len);
          const dur = lm ? (+lm[1]) * 60 + (+lm[2]) : 0;
          bnLabel(i, title, tag('user_nickname') || tag('ch_name'), tag('thumbnail_url'), dur);
        }
      }
    } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
  }
  deckHook('loadUrl', '280-bn-meta', function(next, args) {
    const r = next(args);
    try {
      const p = parseUrl(String(args[0] || ''));
      if (p && BN_KINDS[p.kind]) {
        const at = typeof args[1] === 'number' ? args[1] : activeSlot;
        setTimeout(() => bnMeta(at), 500);
      }
    } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
    return r;
  }, { order: deckWrapperOrder() });

  // ——— Transport & Audio hooks ———
  try {
    const __pbPosBn = pbPos;
    pbPos = function(i) {
      const c = bnCtl(i);
      if (c) {
        const t = c.t + (!c.paused && c.started ? Math.min(5, (Date.now() - c.at) / 1000) : 0);
        return { type: 'emb', el: c, t, dur: c.dur || null, paused: !!c.paused, rate: 1 };
      }
      return __pbPosBn.apply(this, arguments);
    };
    const __pbSeekBn = pbSeek;
    pbSeek = function(i, t) {
      const c = bnCtl(i);
      if (c) { c.seek(t); return true; }
      return __pbSeekBn.apply(this, arguments);
    };
    const __pbLiveBn = pbLive;
    pbLive = function(i) {
      const s = slots[i];
      if (s && s.parsed && (s.parsed.kind === 'bilibili-live' || s.parsed.kind === 'niconico-live')) return true;
      return __pbLiveBn.apply(this, arguments);
    };
    const __playActiveBn = deckPlayActive;
    deckPlayActive = function(mode) {
      const c = bnCtl(activeSlot);
      if (c) {
        const play = mode === 'play' || (mode !== 'pause' && c.paused);
        try { slots[activeSlot].userPaused = !play; } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
        if (play) c.play(); else c.pause();
        return true;
      }
      return __playActiveBn.apply(this, arguments);
    };
    const __applyAudioBn = applyAudioState;
    applyAudioState = function(i) {
      const s = slots[i], k = s && s.parsed && s.parsed.kind;
      if (k && BN_KINDS[k] && screens[i]) {
        const m = effectiveMuted(i);
        if (s._appliedMuted === m) return;
        s._appliedMuted = m;
        const c = bnCtl(i);
        if (c) { c.setMuted(m); return; }
        const wv = screens[i].querySelector('webview');
        if (wv) { try { wv.setAudioMuted(m); } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); } }
        return;
      }
      return __applyAudioBn.apply(this, arguments);
    };
    const __kindColorBn = kindColor;
    kindColor = function(kind) { return BN_COLOR[kind] || __kindColorBn.apply(this, arguments); };
    const __platOfBn = deckPlatOf;
    deckPlatOf = function(url) {
      try {
        const k = (parseUrl(String(url || '')) || {}).kind;
        if (k === 'bilibili' || k === 'bilibili-live') return 'bilibili';
        if (k === 'niconico' || k === 'niconico-live') return 'niconico';
      } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
      return __platOfBn.apply(this, arguments);
    };
    if (typeof PLATFORM_TITLE === 'object' && PLATFORM_TITLE) {
      PLATFORM_TITLE.bilibili = 'Bilibili';
      PLATFORM_TITLE.niconico = 'Niconico';
    }
    if (typeof wuSlotCapabilities === 'function') {
      const __wuCapsBn = wuSlotCapabilities;
      wuSlotCapabilities = function(i = activeSlot) {
        const s = slots[i];
        if (s && s.parsed && BN_KINDS[s.parsed.kind]) {
          return { slot: i, url: s.url || '', route: s.parsed.kind, rows: bnCapabilities(s.parsed.kind) };
        }
        return __wuCapsBn.apply(this, arguments);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('280-bilibili-niconico:hooks', e); }

  // ——— Search across Bilibili & Niconico ———
  async function bnSearch(query, source) {
    const q = String(query || '').trim();
    const src = ['all', 'bilibili', 'niconico'].includes(source) ? source : 'all';
    if (!q) return { ok: true, items: [], warnings: [] };
    if (typeof BN.searchProvider === 'function') return await BN.searchProvider(q, src);
    const items = [], warnings = [];
    if ((src === 'all' || src === 'niconico') && window.deck && window.deck.fetchJson) {
      try {
        const u = 'https://api.search.nicovideo.jp/api/v2/snapshot/video/contents/search?q=' + encodeURIComponent(q) + '&targets=title,tags&fields=contentId,title,viewCounter,commentCounter,lengthSeconds,thumbnailUrl&_sort=-viewCounter&_limit=12&_context=deck-player';
        const r = await window.deck.fetchJson(u);
        if (r && r.ok && r.data && Array.isArray(r.data.data)) {
          r.data.data.forEach(it => {
            if (!it || !it.contentId) return;
            items.push({
              platform: 'niconico', kind: 'niconico', id: it.contentId,
              url: 'https://www.nicovideo.jp/watch/' + it.contentId,
              title: String(it.title || it.contentId),
              author: 'Niconico',
              thumb: it.thumbnailUrl || '',
              durSec: Number(it.lengthSeconds) || 0,
              views: Number(it.viewCounter) || 0,
              comments: Number(it.commentCounter) || 0
            });
          });
        } else warnings.push('Niconico search returned no data (HTTP ' + ((r && r.status) || '?') + ').');
      } catch (e) { warnings.push('Niconico search unavailable.'); }
    }
    if ((src === 'all' || src === 'bilibili') && window.deck && window.deck.fetchJson) {
      try {
        const u = 'https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=' + encodeURIComponent(q) + '&page_size=12';
        const r = await window.deck.fetchJson(u, { Referer: 'https://www.bilibili.com/' });
        const list = (r && r.ok && r.data && r.data.data && Array.isArray(r.data.data.result)) ? r.data.data.result : [];
        if (list.length) {
          list.forEach(it => {
            const bvid = it.bvid || (it.aid ? 'av' + it.aid : '');
            if (!bvid) return;
            const title = String(it.title || bvid).replace(/<[^>]+>/g, '');
            const dm = String(it.duration || '').split(':').map(Number);
            const durSec = dm.length === 2 ? dm[0] * 60 + dm[1] : (dm.length === 3 ? dm[0] * 3600 + dm[1] * 60 + dm[2] : 0);
            const pic = it.pic ? (String(it.pic).startsWith('//') ? 'https:' + it.pic : String(it.pic).replace(/^http:/, 'https:')) : '';
            items.push({
              platform: 'bilibili', kind: 'bilibili', id: bvid,
              url: 'https://www.bilibili.com/video/' + bvid,
              title, author: String(it.author || 'Bilibili'), thumb: pic,
              durSec, views: Number(it.play) || 0, comments: Number(it.video_review) || 0
            });
          });
        } else warnings.push('Bilibili search API requires browser cookies or is rate-limited — paste any BV/av or live.bilibili.com URL directly.');
      } catch (_) { warnings.push('Bilibili search unavailable.'); }
    }
    return { ok: true, items, warnings };
  }

  // ——— On-page Chat / Danmaku Pane ———
  function bnChatOpen(slotIdx) {
    const i = typeof slotIdx === 'number' ? slotIdx : activeSlot;
    const s = slots[i];
    if (!s || !s.parsed || !BN_KINDS[s.parsed.kind]) {
      errorLine.textContent = 'Slot ' + (i + 1) + ' is not a Bilibili or Niconico source.';
      return null;
    }
    const name = BN_NAME[s.parsed.kind] || 'Provider';
    const bd = msModal('bnChatModal',
      '<h2>' + escHtml(name) + ' chat &amp; danmaku — Slot ' + (i + 1) + '</h2>' +
      '<p class="hint">Hosts the provider’s live room / comment page in the Deck session so you can read and post where the provider allows it.</p>' +
      '<div class="vm-live" style="height:min(56vh,480px)"><webview style="width:100%;height:100%;border:0"></webview></div>' +
      '<div class="actions"><button type="button" id="bnChatExt">Open in browser…</button><button type="button" class="primary" id="bnChatClose">Done</button></div>', 'ms-modal');
    const wv = bd.querySelector('webview');
    try { wv.src = s.url; } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
    bd.querySelector('#bnChatExt').addEventListener('click', () => { try { window.deck?.openExternal(s.url); } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); } });
    bd.querySelector('#bnChatClose').addEventListener('click', () => bd.remove());
    return bd;
  }

  // ——— Connector Search, Play & Capability Dialog ———
  function bnConnectorOpen(prefill) {
    const bd = msModal('bnConnectorModal',
      '<h2>Bilibili &amp; Niconico Connectors</h2>' +
      '<p class="hint">Search Bilibili and Niconico, open BV/av/sm/lv links, launch live chat panes, and inspect per-source capabilities.</p>' +
      '<form class="bn-search-bar" id="bnSearchForm">' +
        '<input type="search" id="bnSearchQ" placeholder="Search keywords or paste a Bilibili / Niconico URL…" value="' + escHtml(prefill || '') + '">' +
        '<select id="bnSearchSrc"><option value="all">All (Bilibili + Niconico)</option><option value="bilibili">Bilibili</option><option value="niconico">Niconico</option></select>' +
        '<button type="submit" class="primary" id="bnSearchBtn">Search</button>' +
      '</form>' +
      '<div class="hint" id="bnSearchStatus" role="status"></div>' +
      '<div id="bnResults" class="bn-results"></div>' +
      '<div class="sb-section-head">Source capability matrix</div>' +
      '<div id="bnCapsGrid" class="bn-caps-grid"></div>' +
      '<div class="actions"><button type="button" id="bnOpenChatBtn">Open chat / danmaku for active slot</button><button type="button" class="primary" id="bnCloseBtn">Done</button></div>', 'ms-modal bn-modal');
    const grid = bd.querySelector('#bnCapsGrid');
    ['bilibili', 'bilibili-live', 'niconico', 'niconico-live'].forEach(k => {
      const card = document.createElement('div');
      card.className = 'bn-cap-card';
      card.innerHTML = '<h4><span class="bn-badge ' + (k.startsWith('bilibili') ? 'bilibili' : 'niconico') + '">' + escHtml(BN_NAME[k]) + '</span></h4>' +
        bnCapabilities(k).map(c => '<div class="bn-cap-item" title="' + escHtml(c.reason) + '"><span>' + escHtml(c.label) + '</span><span class="bn-cap-state" data-state="' + escHtml(c.state) + '">' + escHtml(c.state) + '</span></div>').join('');
      grid.appendChild(card);
    });
    const resBox = bd.querySelector('#bnResults');
    const stEl = bd.querySelector('#bnSearchStatus');
    const runSearch = async () => {
      const q = bd.querySelector('#bnSearchQ').value.trim();
      const src = bd.querySelector('#bnSearchSrc').value;
      if (!q) return;
      const direct = bnParse(q);
      if (direct) {
        loadUrl(direct.url, activeSlot);
        stEl.textContent = 'Opening ' + direct.label + ' in Slot ' + (activeSlot + 1) + '.';
        return;
      }
      stEl.textContent = 'Searching ' + (src === 'all' ? 'Bilibili & Niconico' : src) + '…';
      resBox.innerHTML = '';
      const r = await bnSearch(q, src);
      const list = (r && r.items) || [];
      stEl.textContent = list.length
        ? (list.length + ' result' + (list.length === 1 ? '' : 's') + (r.warnings && r.warnings.length ? ' · ' + r.warnings.join(' ') : ''))
        : ((r && r.warnings && r.warnings.length) ? r.warnings.join(' ') : 'No results found.');
      list.forEach(it => {
        const row = document.createElement('div');
        row.className = 'bn-row';
        row.innerHTML = (it.thumb ? '<img loading="lazy" class="bn-thumb" src="' + escHtml(it.thumb) + '" alt="">' : '<div class="bn-thumb"></div>') +
          '<div class="bn-meta"><b><span class="bn-badge ' + escHtml(it.platform) + '">' + escHtml(it.platform) + '</span>' + escHtml(it.title) + '</b>' +
          '<small>' + escHtml(it.author || '') + (it.durSec ? ' · ' + fmtTime(it.durSec) : '') + (it.views ? ' · ' + Number(it.views).toLocaleString() + ' views' : '') + (it.comments ? ' · ' + Number(it.comments).toLocaleString() + ' comments' : '') + '</small></div>' +
          '<div class="wu-inline"><button type="button" data-bn="play" class="primary">Play</button><button type="button" data-bn="queue" title="Add to Media library or Media queue">＋ Add</button></div>';
        row.querySelector('[data-bn="play"]').addEventListener('click', () => { loadUrl(it.url, activeSlot); bd.remove(); });
        row.querySelector('[data-bn="queue"]').addEventListener('click', (e) => {
          e.stopPropagation();
          if (typeof deckAddMenuOpen === 'function') { deckAddMenuOpen(e.currentTarget, it.url, it.title); return; }
          if (typeof deckQueueAddItem === 'function') { deckQueueAddItem(it.url, it.title); saveQueue(); renderQueue(); }
          stEl.textContent = 'Queued: ' + it.title;
        });
        resBox.appendChild(row);
      });
    };
    bd.querySelector('#bnSearchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
    bd.querySelector('#bnOpenChatBtn').addEventListener('click', () => { bd.remove(); bnChatOpen(activeSlot); });
    bd.querySelector('#bnCloseBtn').addEventListener('click', () => bd.remove());
    if (prefill) runSearch();
    return bd;
  }

  try {
    deckPaletteExtra.push(
      { label: 'Bilibili & Niconico: search, play & capabilities…', run: () => bnConnectorOpen(), hay: 'bilibili niconico nicovideo danmaku search play connector capabilities' },
      { label: 'Bilibili / Niconico chat & danmaku pane (active slot)…', run: () => bnChatOpen(activeSlot), hay: 'bilibili niconico chat danmaku live pane' }
    );
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      bnParse, bnCapabilities, bnSearch, bnConnectorOpen, bnChatOpen,
      bnSetSearchProvider: (fn) => { BN.searchProvider = typeof fn === 'function' ? fn : null; }
    });
  } catch (_e) { deckDebugCatch('280-bilibili-niconico', _e); }
