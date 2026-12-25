  // ——— Kick VOD & Live HLS (native hls.js playback for full HD quality) ———
  const kickHlsCache = {};
  const kickLiveHlsCache = {};
  const kickLiveHlsInflight = new Map();
  async function resolveKickLiveHls(channel, opts) {
    const slug = String(channel || '').trim().toLowerCase();
    if (!slug || !window.deck || !window.deck.fetchJson) return null;
    const force = !!(opts && opts.force);
    const hit = kickLiveHlsCache[slug];
    if (!force && hit && (Date.now() - (hit.ts || 0)) < 60000) return hit.hls ? hit : null;
    if (!force && kickLiveHlsInflight.has(slug)) return kickLiveHlsInflight.get(slug);
    const job = (async () => {
      try {
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug));
        const d = res && res.data;
        const hls = d && d.livestream && typeof d.playback_url === 'string' && /^https:\/\//i.test(d.playback_url) ? d.playback_url : null;
        const entry = {
          hls,
          title: (d && d.livestream && d.livestream.session_title) ? String(d.livestream.session_title).replace(/\s+/g, ' ').trim().slice(0, 120) : null,
          viewers: (d && d.livestream && typeof d.livestream.viewer_count === 'number') ? d.livestream.viewer_count : null,
          ts: Date.now()
        };
        kickLiveHlsCache[slug] = entry;
        return entry.hls ? entry : null;
      } catch (e) {
        if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:live-hls', e);
        return null;
      }
    })();
    kickLiveHlsInflight.set(slug, job);
    try { return await job; } finally { kickLiveHlsInflight.delete(slug); }
  }
  // Persist resolved HLS URLs (24h TTL) so revisits — even after a restart —
  // skip the slow hidden-window resolve.
  const KICK_HLS_Persist_KEY = 'deck_kickhls_v1';
  try {
    const saved = JSON.parse(localStorage.getItem(KICK_HLS_Persist_KEY) || '{}') || {};
    const now = Date.now();
    Object.keys(saved).forEach(k => {
      const e = saved[k];
      if (e && e.hls && (now - (e.ts || 0)) < 24 * 3600 * 1000) kickHlsCache[k] = { hls: e.hls, title: e.title || null };
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:13', e); }
  function kickHlsPersist() {
    try {
      const out = {}, now = Date.now();
      Object.keys(kickHlsCache).forEach(k => {
        const e = kickHlsCache[k];
        if (e && e.hls) out[k] = { hls: e.hls, title: e.title || null, ts: now };
      });
      localStorage.setItem(KICK_HLS_Persist_KEY, JSON.stringify(out));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:22', e); }
  }
  function kickVodTitle(d) {
    try {
      const t = (d && d.livestream && d.livestream.session_title) || (d && (d.session_title || d.title));
      return t ? String(t).replace(/\s+/g, ' ').trim().slice(0, 80) : null;
    } catch (e) { return null; }
  }
  function kickVodLabel(title, chan) {
    if (title) return 'Kick VOD · ' + String(title).replace(/\s+/g, ' ').trim().slice(0, 42);
    if (chan) return 'Kick VOD · ' + chan;
    return null;
  }
  // Full VOD meta for chat sync (v2 list match by HLS session/video ids).
  async function kickVodMeta(channel, hlsUrl) {
    if (!channel || !hlsUrl || !window.deck || !window.deck.fetchJson) return null;
    try {
      const m = String(hlsUrl).match(/\/ivs\/v1\/\d+\/([^/]+)\/\d+\/\d+\/\d+\/\d+\/\d+\/([^/]+)\//);
      if (!m) return null;
      const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(channel) + '/videos');
      const arr = res && res.data && (Array.isArray(res.data) ? res.data : res.data.data);
      if (!Array.isArray(arr)) return null;
      const item = arr.find(v => {
        const th = v && v.thumbnail && (v.thumbnail.src || v.thumbnail.url || '');
        return th && th.includes(m[1]) && th.includes(m[2]);
      });
      if (!item) return null;
      const t = item.session_title || (item.livestream && item.livestream.session_title);
      const st = item.start_time ? Date.parse(String(item.start_time).replace(' ', 'T') + 'Z') : NaN;
      return {
        title: t ? String(t).replace(/\s+/g, ' ').trim().slice(0, 80) : null,
        channelId: item.channel_id || null,
        vodStartMs: isFinite(st) ? st : null
      };
    } catch (e) { return null; }
  }
  function kickChannelFromUrl(u) {
    try {
      const m = String(u || '').match(/kick\.com\/([A-Za-z0-9_-]+)\/videos\//i);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }
  const kickHlsInflight = new Map();
  const kickChatMeta = (function() {
    try { return JSON.parse(localStorage.getItem('deck_kick_chat_meta_v1') || '{}') || {}; } catch (_) { return {}; }
  })();
  function kickChatMetaSave() {
    try { localStorage.setItem('deck_kick_chat_meta_v1', JSON.stringify(kickChatMeta)); } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
  }
  function kickParseStartMs(raw) {
    if (!raw) return NaN;
    const norm = String(raw).trim().replace(' ', 'T');
    return Date.parse(/([Zz]|[+-]\d{2}:?\d{2})$/.test(norm) ? norm : norm + 'Z');
  }
  // Current Kick VOD list (returns playable ULIDs under `id`).
  async function kickFetchWebVideos(channel, channelId) {
    if (!window.deck || !window.deck.fetchJson) return [];
    try {
      let cid = channelId;
      if (!cid && channel) {
        const chRes = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(channel));
        cid = chRes && chRes.data && chRes.data.id;
      }
      if (!cid) return [];
      const r = await window.deck.fetchJson('https://web.kick.com/api/v1/channels/' + encodeURIComponent(cid) + '/videos');
      const d = r && r.data;
      const arr = Array.isArray(d) ? d : (d && (Array.isArray(d.videos) ? d.videos : Array.isArray(d.data) ? d.data : []));
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      if (typeof deckWarn === 'function') deckWarn('23-kick-vod:web-videos', e);
      return [];
    }
  }
  function kickMatchWebVideo(webList, v2Item) {
    if (!Array.isArray(webList) || !webList.length || !v2Item) return null;
    const tMs = kickParseStartMs(v2Item.start_time || v2Item.created_at || (v2Item.video && v2Item.video.created_at));
    if (isFinite(tMs)) {
      const byTime = webList.find(w => {
        const wMs = kickParseStartMs(w && w.start_time);
        return isFinite(wMs) && Math.abs(wMs - tMs) <= 15000;
      });
      if (byTime) return byTime;
    }
    const wantTitle = String(v2Item.session_title || v2Item.title || '').trim().toLowerCase();
    if (wantTitle) {
      const byTitle = webList.find(w => String((w && (w.title || w.session_title)) || '').trim().toLowerCase() === wantTitle);
      if (byTitle) return byTitle;
    }
    return null;
  }
  async function resolveKickHls(uuid, rawUrl, channel) {
    if (!uuid) return null;
    const hit = kickHlsCache[uuid];
    if (hit && hit.hls) {
      if (!kickChatMeta[uuid] && typeof ensureKickVodChatMeta === 'function') {
        ensureKickVodChatMeta(uuid, { url: rawUrl, parsed: { channel: channel || kickChannelFromUrl(rawUrl) } }).catch(() => {});
      }
      return hit;
    }
    if (kickHlsInflight.has(uuid)) return kickHlsInflight.get(uuid);
    const job = (async () => {
    // Channel list: map legacy video.uuid / slug to current web-v1 ULID (Kick's
    // /api/v1/video/<uuid> now returns 405 and v2 /videos returns empty source).
    const listCh = channel || kickChannelFromUrl(rawUrl);
    let resolveUrl = rawUrl;
    let knownTitle = null;
    let knownChatMeta = null;
    if (listCh && window.deck && window.deck.fetchJson) {
      try {
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(listCh) + '/videos');
        const list = res && res.data, arr = Array.isArray(list) ? list : (list && list.data) || [];
        const hit2 = arr.find(v => v && [v.slug, v.uuid, v.id, v.video && v.video.uuid].some(k => k != null && String(k) === String(uuid)));
        const cid = (hit2 && hit2.channel_id) || (arr[0] && arr[0].channel_id) || null;
        if (hit2 && hit2.source && /^https?:/i.test(hit2.source)) {
          try { deckKickVideoFacts(rawUrl || 'https://kick.com/' + listCh + '/videos/' + uuid, hit2, listCh); } catch (e) { /* Optional card metadata. */ }
          const out = { hls: hit2.source, title: (hit2.session_title || hit2.title || '').slice(0, 80) || null };
          kickHlsCache[uuid] = out;
          try { kickHlsPersist(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod:list-persist', e); }
          try {
            const st = kickParseStartMs(hit2.start_time);
            if (hit2.channel_id && isFinite(st)) { kickChatMeta[uuid] = { channelId: hit2.channel_id, vodStartMs: st, channelSlug: String(listCh).toLowerCase() }; kickChatMetaSave(); }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod:list-meta', e); }
          return out;
        }
        const webList = await kickFetchWebVideos(listCh, cid);
        if (webList.length) {
          let webHit = webList.find(w => w && String(w.id) === String(uuid));
          if (!webHit && hit2) webHit = kickMatchWebVideo(webList, hit2);
          if (webHit && webHit.id) {
            resolveUrl = 'https://kick.com/' + encodeURIComponent(listCh) + '/videos/' + encodeURIComponent(webHit.id);
            knownTitle = String(webHit.title || (hit2 && (hit2.session_title || hit2.title)) || '').replace(/\s+/g, ' ').trim().slice(0, 80) || null;
            const st = kickParseStartMs(webHit.start_time || (hit2 && hit2.start_time));
            const metaCid = (webHit.channel && webHit.channel.id) || cid;
            if (metaCid && isFinite(st)) knownChatMeta = { channelId: metaCid, vodStartMs: st, channelSlug: String(listCh).toLowerCase() };
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod:list', e); }
    }
    // Slow path: /<channel>/videos/<ulid> resolves through the watch page itself —
    // a hidden window captures its master playlist.
    if (window.deck && window.deck.resolveKickVod && resolveUrl) {
      try {
        errorLine.textContent = 'Resolving Kick VOD… (one-time page check, ~10s)';
        const r = await window.deck.resolveKickVod(resolveUrl);
        if (r && r.ok && r.hls) {
          const ch = channel || kickChannelFromUrl((r && r.finalUrl) || resolveUrl);
          const meta = ch ? await kickVodMeta(ch, r.hls) : null;
          const title = knownTitle || (meta && meta.title) || null;
          const out = { hls: r.hls, title };
          kickHlsCache[uuid] = out;
          try { kickHlsPersist(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:99', e); }
          const cm = knownChatMeta || (meta && meta.channelId && meta.vodStartMs ? { channelId: meta.channelId, vodStartMs: meta.vodStartMs, channelSlug: String(ch || '').toLowerCase() } : null);
          if (cm) {
            kickChatMeta[uuid] = cm;
            kickChatMetaSave();
          }
          if (errorLine.textContent && errorLine.textContent.startsWith('Resolving Kick VOD')) errorLine.textContent = '';
          return out;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:106', e); }
    }
    return null;
    })();
    kickHlsInflight.set(uuid, job);
    try { return await job; } finally { kickHlsInflight.delete(uuid); }
  }
  // VOD playlists get a deeper forward buffer than the multi-slot grid cap:
  // the seek bar can then show a useful "loaded ahead" region. Live playlists
  // keep their low-latency buffer. Called after the level playlist is known
  // and whenever active slot count changes:
  //   • 1–2 active media slots: 240 s (4 min) target, 600 s (10 min) max,
  //     140 MB size cap (safely under Chromium's ~150 MB MSE SourceBuffer
  //     ceiling), 60 s back-buffer for instant -10 s rewinds.
  //   • 3+ active media slots: 90 s target, 300 s max, 64 MB size cap, 30 s
  //     back-buffer so multi-slot grids stay light on RAM and bandwidth.
  function deckVodActiveMediaSlots() {
    try {
      const cap = typeof layoutCount === 'number' && layoutCount > 0 ? layoutCount : 4;
      if (Array.isArray(slots)) {
        const n = slots.filter((s, idx) => {
          if (!s || idx >= cap || !s.url) return false;
          const k = s.parsed && s.parsed.kind;
          return k !== 'website' && k !== 'twitch' && k !== 'kick' && k !== 'youtube-channel';
        }).length;
        if (n > 0) return n;
      }
      if (typeof countLoaded === 'function') {
        const c = countLoaded();
        if (c > 0) return c;
      }
    } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
    return 1;
  }
  function deckTuneVodBuffer(hls) {
    try {
      if (!hls || hls._deckHover || !hls.config) return false;
      if (typeof window !== 'undefined' && window.DeckRamBudget && typeof window.DeckRamBudget.state === 'function' && window.DeckRamBudget.state().pressure > 0) return false;
      const levels = hls.levels;
      if (!levels || !levels.length) return false;
      const details = levels.map(l => l && l.details).filter(Boolean);
      if (!details.length || details.some(d => d.live)) return false;
      const multiGrid = deckVodActiveMediaSlots() >= 3;
      const targetLen = multiGrid ? 90 : 240;
      const maxLen = multiGrid ? 300 : 600;
      const maxBytes = (multiGrid ? 64 : 140) * 1000 * 1000;
      const backLen = multiGrid ? 30 : 60;
      if (hls.config.maxBufferLength !== targetLen) hls.config.maxBufferLength = targetLen;
      if (hls.config.maxMaxBufferLength !== maxLen) hls.config.maxMaxBufferLength = maxLen;
      if (hls.config.maxBufferSize !== maxBytes) hls.config.maxBufferSize = maxBytes;
      if (hls.config.backBufferLength !== backLen) hls.config.backBufferLength = backLen;
      return true;
    } catch (e) { return false; }
  }
  function deckLiveBackBufferSec() {
    const n = deckVodActiveMediaSlots();
    if (n >= 4) return 15;
    if (n >= 3) return 30;
    if (n >= 2) return 60;
    return 120;
  }
  function deckRetuneVodBuffers() {
    try {
      if (!Array.isArray(screens)) return;
      const liveBack = deckLiveBackBufferSec();
      screens.forEach(sc => {
        if (!sc) return;
        const v = sc.querySelector('video.nv-main') || sc.querySelector('video');
        if (v && v._deckHls) {
          if (v._deckHls._deckLive && v._deckHls.config) {
            if (!(typeof window !== 'undefined' && window.DeckRamBudget && typeof window.DeckRamBudget.state === 'function' && window.DeckRamBudget.state().pressure > 0)) {
              if (v._deckHls.config.backBufferLength !== liveBack) v._deckHls.config.backBufferLength = liveBack;
              if (v._deckHls.config.maxBufferLength !== 25) v._deckHls.config.maxBufferLength = 25;
              if (v._deckHls.config.maxMaxBufferLength !== 45) v._deckHls.config.maxMaxBufferLength = 45;
              if (v._deckHls.config.maxBufferSize !== 36 * 1000 * 1000) v._deckHls.config.maxBufferSize = 36 * 1000 * 1000;
            }
          } else {
            deckTuneVodBuffer(v._deckHls);
          }
        }
      });
    } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
  }
  try {
    if (typeof deckHookAfter === 'function') {
      deckHookAfter('updateSlotChrome', '23-vod-buffer-retune', deckRetuneVodBuffers);
    }
  } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
  async function deckAttachHlsVideo(v, hlsUrl, tag, opts) {
    opts = opts || {};
    const request = v._deckHlsRequest = {};
    if (!await deckLoadHls() || !v.isConnected || v._deckHlsRequest !== request) return;
    tag = tag || 'Video';
    try { if (v._deckHls) { try { v._deckHls.destroy(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:114', e); } v._deckHls = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:114', e); }
    try {
      if (window.Hls && typeof Hls.isSupported === 'function' && Hls.isSupported() && /^https?:/i.test(hlsUrl)) {
        const isHover = tag === 'Hover';
        const hlsCfg = isHover
          ? { enableWorker: true, maxBufferLength: 12, maxMaxBufferLength: 24, maxBufferSize: 12 * 1000 * 1000, backBufferLength: 8 }
          : opts.live
            ? { enableWorker: true, backBufferLength: deckLiveBackBufferSec(), maxBufferLength: 25, maxMaxBufferLength: 45, maxBufferSize: 36 * 1000 * 1000, liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 15, startLevel: -1, abrEwmaDefaultEstimate: 10000000 }
            : { enableWorker: true, backBufferLength: 30 };
        const hls = new Hls(hlsCfg);
        const hlsAttachedAt = Date.now();
        if (isHover) hls._deckHover = true;
        if (opts.live) { hls._deckLive = true; v._deckLiveAttachedAt = hlsAttachedAt; }
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (data && data.fatal) {
            if (typeof opts.onFatal === 'function') {
              try {
                if (opts.onFatal(data, hls) === true) return;
              } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:onFatal', err); }
            }
            try { errorLine.textContent = tag + (opts.live ? ' live' : ' VOD') + ' playback error - use Retry in the slot.'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:120', err); }
            try { hls.destroy(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:121', err); }
            try { if (v) v._deckHls = null; } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:122', err); }
            return;
          }
          // Stutter guard: buffer stalls step the slot down to 480p (skip initial live ramp-up and manual quality switches).
          try {
            if (data && (data.details === 'bufferStalledError' || data.details === 'bufferNudgeOnStall')) {
              if (opts.live && (Date.now() - hlsAttachedAt) < 12000) return;
              if (v && v._deckManualQualityAt && (Date.now() - v._deckManualQualityAt) < 10000) return;
              let si = -1;
              for (let k = 0; k < MAX_SLOTS; k++) {
                const mv = screens[k] && (screens[k].querySelector('.nv-main') || screens[k].querySelector('video'));
                if (mv === v) { si = k; break; }
              }
              if (si >= 0 && typeof deckAutoQStall === 'function') deckAutoQStall(si);
            }
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:135', err); }
        });
        hls.loadSource(hlsUrl);
        hls.attachMedia(v);
        v._deckHls = hls;
        v.dispatchEvent(new Event('deck-hls-attached'));
        const tuneVod = () => { try { deckTuneVodBuffer(hls); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:vod-buffer', e); } };
        try { hls.on(Hls.Events.MANIFEST_PARSED, tuneVod); hls.on(Hls.Events.LEVEL_LOADED, tuneVod); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:vod-buffer-events', e); }
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          try {
            let wantQ = v && v._deckQuality;
            if (!wantQ || wantQ === 'auto') {
              for (let k = 0; k < MAX_SLOTS; k++) {
                if (screens[k] && screens[k].contains(v) && slots[k] && slots[k].quality && slots[k].quality !== 'auto') {
                  wantQ = slots[k].quality;
                  break;
                }
              }
            }
            if (wantQ && wantQ !== 'auto') deckApplyKickQuality(v, wantQ);
            else if (opts.live && hls.levels && hls.levels.length > 1) {
              // Start live Kick streams at the highest HD variant right away.
              let topIdx = hls.levels.length - 1, topH = 0;
              hls.levels.forEach((lv, idx) => { const hh = (lv && lv.height) || 0; if (hh >= topH) { topH = hh; topIdx = idx; } });
              hls.startLevel = topIdx;
              hls.nextLoadLevel = topIdx;
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:142', e); }
        });
      } else if (v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl')) {
        v.src = hlsUrl;
      } else {
        errorLine.textContent = 'HLS playback unavailable (player library failed to load).';
        return;
      }
      const pr = v.play && v.play();
      if (pr && pr.catch) pr.catch(() => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:152', e); }
  }
  // Kick VOD quality: seamless hls.js level switch (no reload).
  function deckApplyKickQuality(v, q) {
    try {
      if (v) v._deckQuality = q;
      const h = v && v._deckHls;
      if (!h || !h.levels || !h.levels.length) return false;
      if (!q || q === 'auto') { try { h.currentLevel = -1; } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:160', e); } return true; }
      const want = parseInt(q, 10);
      let best = -1;
      h.levels.forEach((lv, idx) => {
        const hgt = lv && (lv.height || 0);
        if (hgt && hgt <= want) best = idx;
      });
      if (best < 0) {
        let bi = 0, bh = Infinity;
        h.levels.forEach((lv, idx) => {
          const hgt = (lv && lv.height) || Infinity;
          if (hgt < bh) { bh = hgt; bi = idx; }
        });
        best = bi;
      }
      try { h.currentLevel = best; } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:175', e); }
      return true;
    } catch (e) { return false; }
  }
  function deckSetKickQuality(i, q) {
    const s = slots[i];
    if (!s) return;
    s.quality = q;
    const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
    if (m) {
      m._deckManualQualityAt = Date.now();
      deckApplyKickQuality(m, q);
    }
    errorLine.textContent = (!q || q === 'auto') ? 'Quality: auto' : 'Quality set to ' + q + 'p (applies live, no reload).';
  }
  function destroySlotMedia(i) {
    // Playback telemetry belongs to this player instance, never its replacement.
    // Otherwise relative seeks can use the previous video's clock for seconds.
    try { delete PB.yt[i]; delete PB.sil[i]; delete TWS[i]; } catch (e) { /* Early boot precedes playback stores. */ }
    try { deckTeardownSlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:188', e); }
    try {
      const wraps = screens[i] && screens[i].querySelectorAll ? screens[i].querySelectorAll('.nv-wrap') : [];
      wraps.forEach(w => { try { if (typeof w._pvCleanup === 'function') w._pvCleanup(); } catch (_) {} });
      const all = screens[i] && screens[i].querySelectorAll('video, audio');
      all.forEach(m => {
        try { if (typeof plBridgeStop === 'function') plBridgeStop(m); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:plBridgeStop', e); }
        try {
          const tracks = m.querySelectorAll ? m.querySelectorAll('track') : [];
          tracks.forEach(tr => {
            try {
              const src = tr && (tr.getAttribute('src') || tr.src || '');
              if (src && src.startsWith('blob:') && typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(src);
            } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
          });
          if (m._deckSub && typeof m._deckSub === 'string' && m._deckSub.startsWith('blob:') && typeof URL !== 'undefined' && URL.revokeObjectURL) {
            URL.revokeObjectURL(m._deckSub);
            m._deckSub = null;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:sub-revoke', e); }
        try { if (m._deckHls) m._deckHls.destroy(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:192', e); }
        m._deckHls = null; m._deckHlsRequest = null;
        try { if (m._deckDash) { m._deckDash.reset(); m._deckDash = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:194', e); }
        try { m.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:195', e); }
        try { m.removeAttribute('src'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:196', e); }
        try { m.srcObject = null; m.load(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:197', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:199', e); }
    // Webviews: stop loading BEFORE detachment. Ripping a live guest out of
    // the DOM makes Electron's own disconnectedCallback throw async
    // "Invalid guestInstanceId" noise — an idle guest destroys cleanly.
    // (Do NOT navigate to about:blank here: the extra navigation fails with
    // ERR_FAILED and adds its own console error.)
    try {
      const guests = screens[i] && screens[i].querySelectorAll('webview');
      guests.forEach(w => {
        try { if (typeof w.stop === 'function') w.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:208', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:210', e); }
  }
  async function deckResolveAndPlayKick(v, parsed) {
    try {
      if (!v || !document.contains(v)) return;
      const uuid = parsed && parsed.video;
      if (!uuid) return;
      // Find the owning slot for its raw URL (hidden-path resolve needs it).
      let rawUrl = null;
      try {
        for (let si = 0; si < MAX_SLOTS; si++) {
          if (screens[si] && screens[si].contains(v) && slots[si] && slots[si].url) { rawUrl = slots[si].url; break; }
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:223', err); }
      const hit = await resolveKickHls(uuid, rawUrl, parsed && parsed.channel);
      if (!hit || !hit.hls) {
        errorLine.textContent = 'Kick VOD not found — it may be deleted, private, or sub-only.';
        return;
      }
      if (!document.contains(v)) return;
      if (!v._deckHls) deckAttachHlsVideo(v, hit.hls, 'Kick');
      try {
        const wrapEl = v.parentElement;
        const pvEl = wrapEl && wrapEl.querySelector('.nv-hidden-pv');
        if (pvEl) deckAttachPreviewHls(pvEl, hit.hls);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:235', err); }
      if (hit.title) {
        const label = kickVodLabel(hit.title, parsed.channel);
        if (label) {
          let touched = false;
          try {
            slots.forEach(s => {
              if (s && s.parsed && s.parsed.kind === 'kick-vod' && s.parsed.video === uuid &&
                  (isBareKickVodLabel(s.label) || s.label === parsed.label)) { s.label = label; touched = true; }
            });
            ytQueue.forEach(q => { if (q.url && q.url.includes(uuid) && isBareKickVodLabel(q.label)) { q.label = label; touched = true; } });
            recent.forEach(r => { if (r.url && r.url.includes(uuid) && isBareKickVodLabel(r.label)) { r.label = label; touched = true; } });
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:247', err); }
          if (touched) {
            try { saveRecent(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:249', err); }
            try { saveQueue(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:250', err); }
            try { renderChips(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:251', err); }
            try { renderQueue(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:252', err); }
            try { updateSlotChrome(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:253', err); }
            try { updateSlotPicker(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:254', err); }
          }
        }
      }
      // Resume and playback preferences belong to the VOD URL, even when
      // Kick's response has no title. A restart wrapper owns its own seek.
      for (let si = 0; si < MAX_SLOTS; si++) {
        const s = slots[si];
        if (!s || !screens[si] || !screens[si].contains(v)) continue;
        if (!s._liveRestart) attachResumeRestore(v, s.url, s.label);
        if (s.quality && s.quality !== 'auto') deckApplyKickQuality(v, s.quality);
        const spd = slotSpeed(si);
        v.defaultPlaybackRate = spd;
        v.playbackRate = spd;
        break;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:268', e); }
  }
  async function deckResolveAndPlayKickLive(v, parsed) {
    try {
      if (!v || !document.contains(v) || !parsed || !parsed.channel) return;
      for (let si = 0; si < MAX_SLOTS; si++) {
        const s = slots[si];
        if (!s || !screens[si] || !screens[si].contains(v)) continue;
        if (s.quality && s.quality !== 'auto') deckApplyKickQuality(v, s.quality);
        try { deckAttachSlotAudio(si); deckApplySlotAudio(si); } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
        break;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:live-play', e); }
  }
  // Pre-resolve before the inner loadUrl chain builds the slot, so first
  // paint already has the stream + a real title. Dead links stop here.

  deckHook('loadUrl', '23-kick-vod-copy-native-player-__loadUrlKickHls', function(next, args) { const __loadUrlKickHls = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    try {
      let parsed = null;
      try { parsed = parseUrl(raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:276', e); }
      if (parsed && parsed.kind === 'kick' && parsed.channel) {
        const kslug = String(parsed.channel).toLowerCase();
        const hit = kickLiveHlsCache[kslug];
        if (!hit || (Date.now() - (hit.ts || 0)) >= 60000) {
          await Promise.race([
            resolveKickLiveHls(parsed.channel).catch(() => null),
            new Promise(r => setTimeout(r, 4000))
          ]);
        }
      }
      if (parsed && parsed.kind === 'kick-vod' && parsed.video &&
          !(kickHlsCache[parsed.video] && kickHlsCache[parsed.video].hls)) {
        const si = typeof targetSlot === 'number' ? targetSlot : activeSlot;
        const sc = screens && screens[si];
        let badge = null;
        if (sc) {
          sc.querySelector('.kick-vod-resolving')?.remove();
          badge = document.createElement('div');
          badge.className = 'kick-vod-resolving';
          badge.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62);color:#fff;font-size:13px;font-weight:600;z-index:5;pointer-events:none;';
          badge.textContent = 'Resolving Kick VOD…';
          sc.appendChild(badge);
        }
        errorLine.textContent = 'Resolving Kick VOD…';
        let r = null;
        try {
          r = await resolveKickHls(parsed.video, raw, parsed.channel);
        } finally {
          try { badge?.remove(); } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
        }
        if (!r || !r.hls) {
          errorLine.textContent = 'Kick VOD not found — it may be deleted, private, or sub-only.';
          if (typeof duSlotLoadFailure === 'function') duSlotLoadFailure(si, raw, errorLine.textContent);
          return;
        }
        errorLine.textContent = '';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:287', e); }
    return __loadUrlKickHls(raw, targetSlot, arguments[2]);
  }).apply(this, args); }, { order: deckWrapperOrder() });
  // ——— Kick VOD titles (key-free via kick.com/api/v1/video/<uuid>) ———
  function isBareKickVodLabel(label) {
    return /^Kick VOD · ([0-9a-f-]{8,}|[A-Za-z0-9_-]{6,})$/.test(String(label || ''));
  }
  async function enrichKickVodTitle(slotIdx) {
    try {
      const s = slots[slotIdx];
      if (!s || !s.parsed || s.parsed.kind !== 'kick-vod' || !s.parsed.video) return;
      if (s.label && !isBareKickVodLabel(s.label)) return;
      const hit = await resolveKickHls(s.parsed.video, s.url, s.parsed.channel);
      if (!hit) return;
      const label = kickVodLabel(hit.title, s.parsed.channel) || s.label;
      if (label && label !== s.label) {
        s.label = label;
        try {
          recent.forEach(r => { if (r.url === s.url && isBareKickVodLabel(r.label)) r.label = label; });
          saveRecent(); renderChips();
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:307', err); }
        try { if (typeof updateSlotChrome === 'function') updateSlotChrome(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:308', err); }
        try { if (typeof updateSlotPicker === 'function') updateSlotPicker(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:309', err); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:311', e); }
  }

  deckHook('loadUrl', '23-kick-vod-copy-native-player-__loadUrlKickVod', function(next, args) { const __loadUrlKickVod = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    const out = await __loadUrlKickVod(raw, targetSlot, arguments[2]);
    try {
      const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
      const s = slots[slot];
      if (s && s.parsed && s.parsed.kind === 'kick-vod') enrichKickVodTitle(slot);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:320', e); }
    return out;
  }).apply(this, args); }, { order: deckWrapperOrder() });
  // Watchdog existence probe for Kick VODs: none — v1 only knows video.uuids
  // (page-uuids 404 there while perfectly playable), and watch pages block
  // server-side probes. Dead links are caught at resolve time with a clear
  // message; broken streams surface through the player error + stall paths.
  try {
    const __wdProbeTarget = (typeof wdProbeTarget === 'function') ? wdProbeTarget : null;
    if (__wdProbeTarget) {
      wdProbeTarget = function(parsed) {
        try {
          if (parsed && parsed.kind === 'kick-vod') return null;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:333', e); }
        return __wdProbeTarget(parsed);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:337', e); }
  // ——— Copy URLs: queue ⧉ button + right-click menu (queue, chips, slots, dash) ———
  let deckCopyMsgTimer = null;
  function deckCopyMsg(t) {
    try {
      errorLine.textContent = t;
      clearTimeout(deckCopyMsgTimer);
      deckCopyMsgTimer = setTimeout(() => { if (errorLine.textContent === t) errorLine.textContent = ''; }, 2500);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:345', e); }
  }
  async function deckCopyUrl(url, title) {
    url = String(url || '');
    if (!url) return false;
    try {
      await navigator.clipboard.writeText(url);
      deckCopyMsg('Copied URL');
      return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:354', e); }
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) { deckCopyMsg('Copied URL'); return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:364', e); }
    try { input.value = url; input.focus(); input.select(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:365', err); }
    deckCopyMsg('Copy blocked — URL placed in the address bar, press Ctrl+C');
    return false;
  }
  let deckCopyMenuEl = null;
  function deckHideCopyMenu() {
    if (deckCopyMenuEl) { try { deckCopyMenuEl.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:371', e); } deckCopyMenuEl = null; }
  }
  function deckShowCopyMenu(x, y, url, title) {
    deckHideCopyMenu();
    const menu = document.createElement('div');
    menu.className = 'deck-copy-menu';
    const addBtn = (label, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); deckHideCopyMenu(); fn(); });
      menu.appendChild(b);
    };
    addBtn('Copy URL', () => deckCopyUrl(url));
    if (title && title !== url) addBtn('Copy title', () => deckCopyUrl(title));
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    deckCopyMenuEl = menu;
  }
  document.addEventListener('contextmenu', (e) => {
    try {
      const tag = (e.target && e.target.tagName) || '';
      // Never hijack editable fields — they need the native cut/copy/paste menu.
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
      if (!e.target || !e.target.closest) return;
      let url = null, title = '';
      const row = e.target.closest('.queue-item');
      const frame = e.target.closest('.screen-frame');
      const chip = e.target.closest('.chip');
      const dataBtn = e.target.closest('button[data-url]');
      if (row && queueList && queueList.contains(row)) {
        const idx = Array.from(deckQueueRows()).indexOf(row);
        const item = (idx >= 0 && ytQueue[idx]) || null;
        url = (item && item.url) || row.dataset.url || null;
        if (item) { try { title = fullTitle(item); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:406', err); } }
      } else if (frame) {
        const i = +(frame.getAttribute('data-slot') || -1);
        const s = (i >= 0 && slots[i]) || null;
        if (s && s.url) { url = s.url; title = s.label || ''; }
      } else if (chip) {
        url = chip.dataset.url || null;
        const lab = chip.querySelector('.label');
        title = lab ? lab.textContent : '';
      } else if (dataBtn) {
        url = dataBtn.getAttribute('data-url') || null;
      }
      if (!url) return; // everywhere else keeps the native menu
      e.preventDefault();
      deckShowCopyMenu(e.clientX, e.clientY, url, title);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:421', err); }
  });
  document.addEventListener('click', (e) => {
    if (deckCopyMenuEl && !deckCopyMenuEl.contains(e.target)) deckHideCopyMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') deckHideCopyMenu(); });
  document.addEventListener('scroll', () => deckHideCopyMenu(), true);
  window.addEventListener('resize', () => deckHideCopyMenu());

    // ——— Video playback controls: play/pause/seek for every controllable slot ———
  // Native media (Kick VOD HLS, local files) is driven directly. YouTube is
  // driven through its iframe API (needs playback to have started so the
  // position is known). Twitch live / Kick live / Spotify live inside their
  // own embeds and expose no seek/play API to us.
  let deckFlashTimer = null;
  // Passive flashes (automatic notes like "… now opens at 1.25×") wait for a
  // message written in the last few seconds instead of wiping it — a
  // bandwidth pause notice used to vanish under one in the same instant.
  // Flashes answering a key press (passive false) show at once.
  const DECK_FLASH_YIELD_MS = 4000;
  let deckFlashLast = '', deckStatusSeen = '', deckStatusAt = 0;
  try {
    new MutationObserver(() => {
      const cur = errorLine.textContent || '';
      if (cur !== deckStatusSeen) { deckStatusSeen = cur; deckStatusAt = Date.now(); }
    }).observe(errorLine, { childList: true, characterData: true, subtree: true });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:447', e); }
  function deckFlashMsg(t, passive, waited) {
    try {
      const cur = errorLine.textContent || '';
      // Unseen text was written moments ago in this same step (the observer
      // hasn't run yet); seen text counts from when it appeared.
      const fresh = cur && cur !== deckFlashLast && (cur !== deckStatusSeen || Date.now() - deckStatusAt < DECK_FLASH_YIELD_MS);
      if (passive && fresh && !waited) {
        const wait = cur !== deckStatusSeen ? DECK_FLASH_YIELD_MS : DECK_FLASH_YIELD_MS - (Date.now() - deckStatusAt);
        setTimeout(() => deckFlashMsg(t, true, true), Math.max(200, wait));
        return;
      }
      deckFlashLast = t;
      errorLine.textContent = t;
      clearTimeout(deckFlashTimer);
      deckFlashTimer = setTimeout(() => { if (errorLine.textContent === t) errorLine.textContent = ''; }, 1800);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:463', e); }
  }
  function deckSpeedActive(delta) {
    const s = slots[activeSlot];
    if (!s || !s.parsed) {
      errorLine.textContent = 'No video loaded in the active slot.';
      return false;
    }
    const kind = s.parsed.kind || '';
    const controllable = kind === 'youtube' || kind === 'youtube-channel' ||
      kind === 'kick-vod' || kind === 'twitch-vod' || (kind && kind.startsWith('local'));
    if (!controllable) {
      errorLine.textContent = 'Speed is not available for live embeds.';
      return false;
    }
    const cur = slotSpeed(activeSlot);
    const isYt = kind === 'youtube' || kind === 'youtube-channel';
    const lo = isYt ? 0.25 : 0.1, hi = isYt ? 4 : 8;
    let next = Math.max(lo, Math.min(hi, Math.round((cur + delta) * 100) / 100));
    s.speed = next;
    if (kind === 'kick-vod' || kind === 'twitch-vod' || (kind && kind.startsWith('local'))) {
      const m = screens[activeSlot].querySelector('.nv-main') || screens[activeSlot].querySelector('video, audio');
      if (!m) {
        errorLine.textContent = kind === 'twitch-vod'
          ? 'Speed needs the native Twitch player — this VOD could not be opened natively (sub-only or deleted?).'
          : 'Speed is not available here.';
        return false;
      }
      if (m) { try { m.defaultPlaybackRate = next; m.playbackRate = next; } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:491', e); } }
    } else {
      applySlotSpeed(activeSlot);
    }
    deckFlashMsg('Speed ' + next + '× · slot ' + (activeSlot + 1));
    try { if (slotPopupEl && slotPopupSlot === activeSlot) openSlotPopupRefresh(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:496', e); }
    try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:497', e); }
    return true;
  }
  function deckActiveAV() {
    const s = slots[activeSlot];
    if (!s || !screens[activeSlot]) return null;
    const media = screens[activeSlot].querySelector('.nv-main') ||
      screens[activeSlot].querySelector('video, audio');
    if (media) return { type: 'media', el: media, slot: s };
    const iframe = screens[activeSlot].querySelector('iframe');
    if (iframe && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
      return { type: 'youtube', el: iframe, slot: s };
    }
    return null;
  }
  function deckYtCommand(iframe, func, args) {
    try {
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', channel: 'deck' }), '*');
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:517', e); }
  }
  function deckPlayActive(mode) {
    const t = deckActiveAV();
    if (!t) {
      errorLine.textContent = 'No controllable video in the active slot (live embeds are player-controlled).';
      return false;
    }
    if (t.type === 'media') {
      if (mode === 'play') { t.slot.userPaused = false; const p = t.el.play && t.el.play(); if (p && p.catch) p.catch(() => {}); }
      else if (mode === 'pause') { t.slot.userPaused = true; try { t.el.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:527', e); } }
      else { if (t.el.paused) { t.slot.userPaused = false; const p = t.el.play && t.el.play(); if (p && p.catch) p.catch(() => {}); } else { t.slot.userPaused = true; try { t.el.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:528', e); } } }
      return true;
    }
    // YouTube
    let play;
    if (mode === 'play') play = true;
    else if (mode === 'pause') play = false;
    else play = !(t.slot._deckPlaying !== false);
    t.slot._deckPlaying = play;
    t.slot.userPaused = !play;
    deckYtCommand(t.el, play ? 'playVideo' : 'pauseVideo');
    return true;
  }
  function deckSeekActive(delta) {
    const t = deckActiveAV();
    if (!t) {
      errorLine.textContent = 'No controllable video in the active slot (live embeds are player-controlled).';
      return false;
    }
    const step = Math.abs(delta) || (appSettings.seekSeconds || 10);
    const dir = delta < 0 ? -1 : 1;
    if (t.type === 'media') {
      try {
        const dur = t.el.duration;
        const cur = t.el.currentTime || 0;
        let next = cur + dir * step;
        if (isFinite(dur)) next = Math.max(0, Math.min(dur - 0.2, next));
        else next = Math.max(0, next);
        t.el.currentTime = next;
        deckFlashMsg((dir < 0 ? '⏪ -' : '⏩ +') + step + 's → ' + fmtTime(next));
        try { deckVodChatNudge(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:558', e); }
        return true;
      } catch (e) {
        errorLine.textContent = 'Seek failed on this video.';
        return false;
      }
    }
    // YouTube: relative seek from the last reported position.
    const base = (t.slot && typeof t.slot.ytTime === 'number') ? t.slot.ytTime : null;
    if (base == null) {
      errorLine.textContent = 'Position unknown yet — let the video play a moment, then seek.';
      return false;
    }
    const next = Math.max(0, base + dir * step);
    t.slot._pbSeekAt = Date.now(); t.slot._pbSeekT = next;
    deckYtCommand(t.el, 'seekTo', [next, true]);
    t.slot.ytTime = next;
    deckFlashMsg((dir < 0 ? '⏪ -' : '⏩ +') + step + 's → ' + fmtTime(next));
    try { deckVodChatNudge(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:575', e); }
    return true;
  }

  async function deckAttachPreviewHls(pv, hlsUrl, now) {
    try {
      if (!pv || pv._deckHls || !hlsUrl) return;
      // The seek-preview stream is a second player per slot: only start it
      // when the pointer first reaches the seek bar.
      if (!now) {
        pv._pvHlsUrl = hlsUrl;
        const prog = pv.parentElement && pv.parentElement.querySelector('.nv-progress');
        if (prog && !prog._pvLazy) {
          prog._pvLazy = true;
          prog.addEventListener('pointerenter', () => { try { deckAttachPreviewHls(pv, pv._pvHlsUrl, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:589', e); } }, { once: true });
          return;
        }
        if (prog) return;
      }
      if (!await deckLoadHls() || !pv.isConnected || pv._deckHls) return;
      if (window.Hls && typeof Hls.isSupported === 'function' && Hls.isSupported()) {
        const h = new Hls({ enableWorker: true, backBufferLength: 10, maxBufferLength: 8, capLevelToPlayerSize: true });
        h._deckHover = true;
        h.loadSource(hlsUrl);
        h.attachMedia(pv);
        pv._deckHls = h;
      } else if (pv.canPlayType && pv.canPlayType('application/vnd.apple.mpegurl')) {
        pv.src = hlsUrl;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:603', e); }
  }
  // ——— Native player with hover seek preview (Kick VOD HLS + local video) ———
  function deckBuildNativePlayer(opts) {
    opts = opts || {};
    const wrap = document.createElement('div');
    wrap.className = 'nv-wrap' + (opts.live ? ' nv-live' : '');
    // opts.video: an already-buffered element (queue pre-buffer) — adopted
    // as-is so the next item starts instantly instead of loading again.
    const adopted = !!(opts.video && (opts.video._deckHls || opts.video.src));
    const v = adopted ? opts.video : document.createElement('video');
    if (adopted && v._deckHls) {
      try {
        deckTuneVodBuffer(v._deckHls);
        if (window.Hls && Hls.Events) {
          v._deckHls.on(Hls.Events.MANIFEST_PARSED, () => deckTuneVodBuffer(v._deckHls));
          v._deckHls.on(Hls.Events.LEVEL_LOADED, () => deckTuneVodBuffer(v._deckHls));
        }
      } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
    }
    v.className = 'nv-main';
    v.removeAttribute('style');
    v.playsInline = true;
    if (!adopted) v.muted = !!opts.muted;
    v.preload = 'auto';
    // Cross-origin sources (direct URLs) need CORS to reach the Web Audio mixer.
    if (opts.crossOrigin && !adopted) v.crossOrigin = opts.crossOrigin;
    wrap.appendChild(v);

    const bar = document.createElement('div');
    bar.className = 'nv-bar';
    const playBtn = document.createElement('button');
    playBtn.type = 'button'; playBtn.textContent = '▶';
    playBtn.setAttribute('aria-label', 'Play or pause');
    playBtn.setAttribute('data-sc-id', 'video-toggle');
    playBtn.setAttribute('data-sc-base', 'Play / pause');
    playBtn.title = typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Play / pause', 'video-toggle') : 'Play / pause';
    const timeEl = document.createElement('span');
    timeEl.className = 'nv-time'; timeEl.textContent = '0:00 / 0:00';
    const prog = document.createElement('div');
    prog.className = 'nv-progress';
    // The timeline already owns the hover thumbnail and timestamp. Keep
    // instructions out of title=, which would paint another bubble over it.
    // It is also the keyboard seek control: role=slider + arrow/Home/End keys
    // so the timeline is usable without a pointer.
    prog.setAttribute('role', 'slider');
    prog.setAttribute('tabindex', '0');
    prog.setAttribute('aria-valuemin', '0');
    prog.setAttribute('aria-valuemax', '0');
    prog.setAttribute('aria-valuenow', '0');
    prog.setAttribute('aria-label', 'Seek timeline');
    const __skB = typeof deckShortcutKey === 'function' ? deckShortcutKey('seek-back') : 'J';
    const __skF = typeof deckShortcutKey === 'function' ? deckShortcutKey('seek-fwd') : 'L';
    prog.setAttribute('aria-description', 'Drag to scrub; Arrow keys seek, Home/End jump to the start or end' + (__skB || __skF ? ' (' + [__skB, __skF].filter(Boolean).join(' / ') + ')' : ''));
    prog.setAttribute('data-no-tooltip', 'timeline-preview');
    prog.addEventListener('mouseenter', () => document.dispatchEvent(new Event('deck-hide-tooltip')));
    prog.innerHTML = '<div class="nv-track"><div class="nv-played"></div></div><div class="nv-spikes"></div>' +
      '<canvas class="nv-preview" width="160" height="90"></canvas><div class="nv-bubble"></div><div class="nv-pvspin"></div>';
    const fullBtn = document.createElement('button');
    fullBtn.type = 'button'; fullBtn.textContent = '⛶'; fullBtn.title = 'Fullscreen'; fullBtn.setAttribute('aria-label', 'Toggle fullscreen');
    let liveBtn = null, qualBtn = null;
    if (opts.live) {
      liveBtn = document.createElement('button');
      liveBtn.type = 'button'; liveBtn.className = 'nv-live-btn'; liveBtn.textContent = '● LIVE';
      liveBtn.setAttribute('aria-label', 'Jump to live edge');
      liveBtn.title = 'Live stream — click to jump to the live edge';
      liveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          const h = v._deckHls;
          if (h && h.config) h.config.liveMaxLatencyDurationCount = 15;
          if (h && isFinite(h.liveSyncPosition)) v.currentTime = h.liveSyncPosition;
          else if (v.seekable && v.seekable.length) v.currentTime = v.seekable.end(v.seekable.length - 1);
          if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
        } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
      });
      qualBtn = document.createElement('button');
      qualBtn.type = 'button'; qualBtn.className = 'nv-qual-btn'; qualBtn.textContent = 'HD';
      qualBtn.setAttribute('aria-label', 'Stream quality');
      qualBtn.title = 'Stream quality (click to cycle Auto / 1080p / 720p / 480p / 360p)';
      qualBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          let si = -1;
          for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && screens[k].contains(v)) { si = k; break; }
          const order = ['auto', '1080', '720', '480', '360'];
          const curQ = (si >= 0 && slots[si] && slots[si].quality) || v._deckQuality || 'auto';
          const nextQ = order[(order.indexOf(String(curQ)) + 1) % order.length] || 'auto';
          if (si >= 0) deckSetKickQuality(si, nextQ);
          else deckApplyKickQuality(v, nextQ);
          paintQual();
        } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
      });
      bar.appendChild(playBtn); bar.appendChild(liveBtn); bar.appendChild(prog); bar.appendChild(qualBtn); bar.appendChild(fullBtn);
    } else {
      bar.appendChild(playBtn); bar.appendChild(timeEl); bar.appendChild(prog); bar.appendChild(fullBtn);
    }
    wrap.appendChild(bar);
    function paintQual() {
      if (!qualBtn) return;
      try {
        const h = v._deckHls;
        const lv = h && h.levels && h.currentLevel >= 0 ? h.levels[h.currentLevel] : null;
        const curH = (lv && lv.height) || v.videoHeight || 0;
        const autoMode = !v._deckQuality || v._deckQuality === 'auto';
        qualBtn.textContent = autoMode ? (curH ? (curH + 'p') : 'HD') : (v._deckQuality + 'p ★');
        qualBtn.title = 'Quality: ' + (autoMode ? 'Auto' : (v._deckQuality + 'p')) + (curH ? ' (' + curH + 'p active)' : '') + ' — click to switch';
      } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
    }
    // ±10 s skip (opts.skip: Kick VODs and local videos only), either side of play.
    if (opts.skip) {
      const mkSkip = (d) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'nv-skip ' + (d < 0 ? 'nv-skip-back' : 'nv-skip-fwd');
        b.textContent = d < 0 ? '−10' : '+10';
        const scId = d < 0 ? 'seek-back' : 'seek-fwd';
        const base = d < 0 ? 'Back 10 seconds' : 'Forward 10 seconds';
        b.setAttribute('data-sc-id', scId);
        b.setAttribute('data-sc-base', base);
        b.setAttribute('data-sc-aria', '1');
        b.title = typeof deckShortcutTitle === 'function' ? deckShortcutTitle(base, scId) : base;
        b.setAttribute('aria-label', b.title);
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          try {
            const dur = v.duration;
            const end = isFinite(dur) && dur > 0 ? Math.max(0, dur - 0.25) : Infinity;
            const target = Math.max(0, Math.min(end, (v.currentTime || 0) + d));
            const owner = typeof pbSlotOfEl === 'function' ? pbSlotOfEl(v) : -1;
            if (owner >= 0 && typeof ptSeek === 'function') ptSeek(owner, target, { label: 'Skip' }); else v.currentTime = target;
            for (let k = 0; k < MAX_SLOTS; k++) {
              if (screens[k] && screens[k].contains(v)) { try { deckVodChatNudge(k); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:653', err); } break; }
            }
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:655', err); }
        });
        return b;
      };
      bar.insertBefore(mkSkip(-10), playBtn);
      bar.insertBefore(mkSkip(10), timeEl);
    }

    const track = prog.querySelector('.nv-track');
    const played = prog.querySelector('.nv-played');
    const canvas = prog.querySelector('.nv-preview');
    const bubble = prog.querySelector('.nv-bubble');
    const pvspin = prog.querySelector('.nv-pvspin');
    // Hidden preview element: lazily attached on seek-bar hover and released
    // after idle so each slot never holds a second GPU video decoder when idle.
    const pv = document.createElement('video');
    pv.muted = true; pv.preload = 'none'; pv.className = 'nv-hidden-pv';
    if (opts.crossOrigin) pv.crossOrigin = opts.crossOrigin;
    pv.pause();
    wrap.appendChild(pv);
    let pvIdleTimer = null;
    function pvRelease() {
      clearTimeout(pvIdleTimer); pvIdleTimer = null;
      if (pvHover || drag) return;
      try {
        if (pv._deckHls) { pv._deckHls.destroy(); pv._deckHls = null; }
        if (pv.getAttribute('src')) { pv.pause(); pv.removeAttribute('src'); pv.load(); }
        pv._lastT = null;
      } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
    }
    pv._deckReleasePreview = pvRelease;
    function pvEnsureAttached() {
      clearTimeout(pvIdleTimer); pvIdleTimer = null;
      if (pv._pvHlsUrl && !pv._deckHls) {
        try { deckAttachPreviewHls(pv, pv._pvHlsUrl, true); } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
      } else if (pv._pvSrc && !pv.getAttribute('src')) {
        pv.preload = 'metadata';
        pv.src = pv._pvSrc;
        pv.addEventListener('loadedmetadata', () => {
          try { if (pvTarget != null && pvHover) { pv._lastT = pvTarget; pv.currentTime = pvTarget; } } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
        }, { once: true });
      }
    }
    function pvScheduleRelease() {
      clearTimeout(pvIdleTimer);
      pvIdleTimer = setTimeout(pvRelease, 12000);
    }
    // Buffering overlay for the main video.
    const loading = document.createElement('div');
    loading.className = 'nv-loading';
    loading.setAttribute('role', 'status');
    loading.setAttribute('aria-live', 'polite');
    loading.setAttribute('aria-label', 'Buffering video');
    wrap.appendChild(loading);
    let pvTarget = null;
    let drag = null;

    function liveRange() {
      if (!opts.live) return null;
      let start = NaN, end = NaN;
      try {
        if (v.seekable && v.seekable.length) {
          start = v.seekable.start(0);
          end = v.seekable.end(v.seekable.length - 1);
        }
        if (v.buffered && v.buffered.length) {
          const bs = v.buffered.start(0), be = v.buffered.end(v.buffered.length - 1);
          if (!isFinite(start) || !isFinite(end) || end - start < 1.5) { start = bs; end = be; }
          else { start = Math.min(start, bs); end = Math.max(end, be); }
        }
        const h = v._deckHls;
        if (h && isFinite(h.liveSyncPosition)) end = Math.max(isFinite(end) ? end : 0, h.liveSyncPosition);
      } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
      if (!isFinite(start) || !isFinite(end) || end - start < 1.5) return null;
      return { start, end, span: end - start };
    }
    function liveSeekTo(target) {
      const lr = liveRange();
      if (!lr) return false;
      const clamped = Math.max(lr.start + 0.1, Math.min(lr.end - 0.1, target));
      const h = v._deckHls;
      if (h && h.config) {
        const behindLive = lr.end - clamped > 6;
        h.config.liveMaxLatencyDurationCount = behindLive ? Infinity : 15;
      }
      v.currentTime = clamped;
      return true;
    }

    function paint() {
      try {
        if (opts.live) {
          const lr = liveRange();
          const h = v._deckHls;
          const livePos = (h && isFinite(h.liveSyncPosition)) ? h.liveSyncPosition : (lr ? lr.end : NaN);
          const lag = isFinite(livePos) ? Math.max(0, livePos - (v.currentTime || 0)) : 0;
          if (liveBtn) {
            const behind = lag > 6;
            liveBtn.classList.toggle('behind', behind);
            liveBtn.textContent = behind ? ('−' + fmtTime(lag) + ' · LIVE') : '● LIVE';
          }
          if (lr) {
            if (!drag) played.style.width = Math.max(0, Math.min(100, ((v.currentTime - lr.start) / lr.span) * 100)) + '%';
            prog.setAttribute('aria-valuemin', '0');
            prog.setAttribute('aria-valuemax', String(Math.round(lr.span)));
            prog.setAttribute('aria-valuenow', String(Math.round(Math.max(0, v.currentTime - lr.start))));
            prog.setAttribute('aria-valuetext', lag <= 2 ? 'Live' : ('−' + fmtTime(lag) + ' behind live'));
            prog.setAttribute('aria-disabled', 'false');
          } else {
            played.style.width = '100%';
            prog.setAttribute('aria-disabled', 'true');
          }
          paintQual();
          return;
        }
        const dur = v.duration;
        if (dur && isFinite(dur)) {
          if (!drag) played.style.width = Math.max(0, Math.min(100, (v.currentTime / dur) * 100)) + '%';
          timeEl.textContent = fmtTime(v.currentTime) + ' / ' + fmtTime(dur);
          prog.setAttribute('aria-valuemax', String(dur));
          prog.setAttribute('aria-valuenow', String(v.currentTime || 0));
          prog.setAttribute('aria-valuetext', fmtTime(v.currentTime) + ' / ' + fmtTime(dur));
          prog.setAttribute('aria-disabled', 'false');
        } else {
          timeEl.textContent = fmtTime(v.currentTime) + ' / --:--';
          prog.setAttribute('aria-valuemax', '0');
          prog.setAttribute('aria-valuenow', String(v.currentTime || 0));
          prog.setAttribute('aria-valuetext', fmtTime(v.currentTime) + ' / unknown length');
          prog.setAttribute('aria-disabled', 'true');
        }
        // Chat-spike density strip (native VODs with replay data).
        try {
          let si = -1;
          for (let k = 0; k < MAX_SLOTS; k++) {
            if (screens[k] && screens[k].contains(v)) { si = k; break; }
          }
          if (si >= 0 && typeof deckSpikeBuckets === 'function') {
            const st = vodChatState[si];
            const spikesEl = prog.querySelector('.nv-spikes');
            const key = (st ? st.msgs.length : 0) + '|' + Math.round(v.duration || 0);
            if (spikesEl && st && st.msgs.length > 10 && prog._spikeKey !== key) {
              prog._spikeKey = key;
              const buckets = deckSpikeBuckets(si, 60, v.duration || null);
              const max = Math.max.apply(null, buckets.map(b => b.n).concat([1]));
              spikesEl.innerHTML = buckets.map(b =>
                '<span style="height:' + Math.max(15, Math.round((b.n / max) * 100)) + '%"' +
                (b.n >= max * 0.7 ? ' class="hot"' : '') + ' aria-label="' + fmtTime(b.t) + ' · ' + Number(b.n) + ' msgs"></span>'
              ).join('');
            }
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:709', err); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:710', e); }
    }
    function syncBtn() {
      playBtn.textContent = v.paused ? '▶' : '⏸';
      wrap.classList.toggle('paused', !!v.paused);
    }
    v.addEventListener('play', syncBtn);
    v.addEventListener('pause', syncBtn);
    v.addEventListener('timeupdate', paint);
    v.addEventListener('loadedmetadata', paint);
    v.addEventListener('durationchange', paint);
    // Buffering overlay + post-seek rate preservation across all native players
    // (Kick Live/VOD, Twitch VOD, YouTube Native HLS, Direct HLS/MP4, Local).
    const keepNativeRate = () => {
      try {
        const want = v.defaultPlaybackRate;
        if (!Number.isFinite(want) || want <= 0 || Math.abs(v.playbackRate - want) <= 0.001) return;
        let si = -1;
        for (let k = 0; k < MAX_SLOTS; k++) { if (screens[k] && screens[k].contains(v)) { si = k; break; } }
        if (si >= 0 && typeof PB !== 'undefined' && PB.sil && PB.sil[si] && PB.sil[si].fast) return;
        v.playbackRate = want;
      } catch (_) {}
    };
    v.addEventListener('waiting', () => loading.classList.add('show'));
    v.addEventListener('seeking', () => { v._deckLastSeekAt = Date.now(); loading.classList.add('show'); });
    v.addEventListener('loadstart', () => loading.classList.add('show'));
    const hideLoading = () => { try { if (!v.seeking) loading.classList.remove('show'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:725', e); } };
    v.addEventListener('playing', () => { loading.classList.remove('show'); keepNativeRate(); });
    // canplay means playback can continue: clear the spinner even if the
    // element still reports a seek in progress.
    v.addEventListener('canplay', () => { try { loading.classList.remove('show'); keepNativeRate(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:canplay', e); } });
    v.addEventListener('loadedmetadata', keepNativeRate);
    v.addEventListener('seeked', () => { v._deckLastSeekAt = Date.now(); hideLoading(); keepNativeRate(); });
    v.addEventListener('error', () => loading.classList.remove('show'));
    v.addEventListener('ended', () => {
      // Live streams do not advance the queue on hiccups/end.
      if (opts.live) return;
      // Native end (Kick VOD, local file): queue next first, else series.
      // Secondary windows never advance playback (main owns the slots).
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return;
      try {
        let si = -1;
        for (let k = 0; k < MAX_SLOTS; k++) {
          if (screens[k] && screens[k].contains(v)) { si = k; break; }
        }
        if (si < 0) return;
        try { if (slots[si]) deckWatchMarkDone(slots[si].url, slots[si].label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:740', e); }
        deckAutoplayNext(si);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:742', e); }
    });
    playBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      else v.pause();
    });
    fullBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        // Exit through the shared helper: stacked levels (slot frame + player)
        // need one exit per level, a single exitFullscreen leaves one behind.
        const targetEl = (wrap.closest && wrap.closest('.screen-frame')) || wrap;
        if (document.fullscreenElement) {
          window.__deckFsExitedAt = Date.now();
          if (typeof deckExitFullscreen === 'function') deckExitFullscreen();
          else document.exitFullscreen();
        } else {
          window.__deckFsAt = Date.now();
          if (targetEl && targetEl.requestFullscreen) targetEl.requestFullscreen();
          else if (v.requestFullscreen) v.requestFullscreen();
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:757', err); }
    });
    function fracAt(e) {
      const r = track.getBoundingClientRect();
      if (!r.width) return 0;
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    }
    prog.addEventListener('click', (e) => {
      // Pointer clicks (detail > 0) already committed through the drag path
      // below, or were cancelled with Escape; only synthetic clicks seek here.
      if (e.detail > 0) return;
      if (opts.live) {
        const lr = liveRange();
        if (lr) { liveSeekTo(lr.start + fracAt(e) * lr.span); paint(); }
        return;
      }
      if (!v.duration || !isFinite(v.duration)) return;
      try {
        const owner=pbSlotOfEl(v),target=fracAt(e)*v.duration;
        if(!(owner>=0&&typeof ptSeek==='function'&&ptSeek(owner,target,{label:'Seek bar'})))v.currentTime=target;
        try {
          for (let k = 0; k < MAX_SLOTS; k++) {
            if (screens[k] && screens[k].contains(v)) { deckVodChatNudge(k); break; }
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:772', err); }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:773', err); }
    });
    // Preview hover: rAF-throttled (one seek decision per frame), always
    // retargets the in-flight seek so fast scrubbing stays live. The bubble
    // updates on rAF without synchronous double-reflow per mousemove.
    let pvRaf = 0;
    let pvHover = null;
    let pvBubbleW = 48;
    let pvBubbleText = '';
    function pvPlace(x, trackW, showSpin) {
      if (bubble.style.display !== 'block') bubble.style.display = 'block';
      const half = Math.max(24, pvBubbleW / 2);
      bubble.style.left = Math.max(half, Math.min(trackW - half, x)) + 'px';
      if (canvas.style.display !== 'block') canvas.style.display = 'block';
      canvas.style.maxWidth = Math.max(60, Math.min(160, trackW)) + 'px';
      canvas.style.left = Math.max(0, Math.min(Math.max(0, trackW - 160), x - 80)) + 'px';
      if (showSpin) {
        pvspin.style.display = 'block';
        pvspin.style.left = Math.max(0, Math.min(trackW - 22, x - 11)) + 'px';
      } else if (!pv.seeking) {
        pvspin.style.display = 'none';
      }
    }
    function pvStep() {
      pvRaf = 0;
      if (!pvHover) return;
      pvEnsureAttached();
      const t = pvHover.t;
      if (pvBubbleText !== pvHover.text) {
        pvBubbleText = pvHover.text;
        bubble.textContent = pvHover.text;
        pvBubbleW = bubble.offsetWidth || pvBubbleW;
      }
      pvTarget = t;
      let willSeek = false;
      try {
        if (pv.readyState >= 1) {
          if (Math.abs((pv._lastT == null ? -99 : pv._lastT) - t) > pvHover.tol) {
            pv._lastT = t;
            pv.currentTime = t;
            willSeek = true;
          }
        } else {
          willSeek = true;
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:805', err); }
      pvPlace(pvHover.x, pvHover.w, willSeek || !!pv.seeking);
    }
    // One hover/scrub position: near a chapter, saved marker, loop point or
    // sponsor edge the time snaps to it (230-scrub-bar supplies the marks).
    const slotOfV = () => typeof pbSlotOfEl === 'function' ? pbSlotOfEl(v) : -1;
    function scrubStamp(t, fine) { return fine ? fmtTime(Math.floor(t)) + '.' + Math.floor((t % 1) * 10) : fmtTime(t); }
    function scrubAt(t, w, rate, note) {
      const si = slotOfV(), dur = v.duration;
      let title = '';
      if (rate === 1 && si >= 0 && typeof deckScrubSnap === 'function') {
        const snap = deckScrubSnap(si, t, 7 / w * dur);
        if (snap) { t = snap.t; title = snap.title; }
      }
      if (!title && si >= 0 && typeof deckScrubChapterAt === 'function') title = deckScrubChapterAt(si, t);
      pvHover = { t, x: t / dur * w, w, tol: rate < 1 ? 0.04 : 0.4, text: [scrubStamp(t, rate < 1), title, note].filter(Boolean).join(' · ') };
      if (!pvRaf) pvRaf = requestAnimationFrame(pvStep);
      return t;
    }
    function liveBubbleAt(x, w, lr, t) {
      const behind = Math.max(0, lr.end - t);
      bubble.textContent = behind < 2 ? 'LIVE' : ('−' + fmtTime(behind));
      bubble.style.display = 'block';
      const half = Math.max(24, bubble.offsetWidth / 2);
      bubble.style.left = Math.max(half, Math.min(w - half, x)) + 'px';
      canvas.style.display = 'none';
      pvspin.style.display = 'none';
    }
    prog.addEventListener('mousemove', (e) => {
      if (drag) return;
      const r = track.getBoundingClientRect();
      if (!r.width) return;
      const x = Math.max(0, Math.min(r.width, e.clientX - r.left));
      if (opts.live) {
        const lr = liveRange();
        if (!lr) return;
        liveBubbleAt(x, r.width, lr, lr.start + (x / r.width) * lr.span);
        return;
      }
      if (!v.duration || !isFinite(v.duration)) return;
      scrubAt((x / r.width) * v.duration, r.width, 1, '');
    });
    // Drag to scrub: the thumbnail, bubble and played bar follow the pointer;
    // the video seeks once on release. Pulling the pointer away from the bar
    // slows the scrub rate for precise positioning. Escape cancels.
    const SCRUB_RATES = [[0, 1, ''], [40, 0.5, 'Half-speed scrubbing'], [100, 0.25, 'Quarter-speed scrubbing'], [170, 0.1, 'Fine scrubbing']];
    function dragMove(e) {
      const r = track.getBoundingClientRect();
      if (!drag || !r.width) return;
      const x = Math.max(0, Math.min(r.width, e.clientX - r.left));
      if (drag.live) {
        const lr = liveRange();
        if (!lr) return;
        const frac = x / r.width;
        drag.t = lr.start + frac * lr.span;
        played.style.width = (frac * 100) + '%';
        liveBubbleAt(x, r.width, lr, drag.t);
        return;
      }
      const dur = v.duration;
      if (!dur || !isFinite(dur)) return;
      const dy = Math.abs(e.clientY - (r.top + r.height / 2));
      let level = SCRUB_RATES[0];
      for (const lv of SCRUB_RATES) if (dy >= lv[0]) level = lv;
      // Re-anchor on each rate change so the time never jumps.
      if (level[1] !== drag.rate) { drag.t0 = drag.t; drag.x0 = x; drag.rate = level[1]; }
      const t = Math.max(0, Math.min(dur, drag.t0 + (x - drag.x0) / r.width * dur * drag.rate));
      drag.t = scrubAt(t, r.width, drag.rate, level[2]);
      played.style.width = (drag.t / dur * 100) + '%';
      prog.dataset.scrubRate = String(drag.rate);
    }
    function dragEnd(commit) {
      const d = drag;
      if (!d) return;
      drag = null;
      prog.classList.remove('nv-scrubbing'); delete prog.dataset.scrubRate;
      canvas.style.display = 'none'; bubble.style.display = 'none'; pvspin.style.display = 'none';
      pvTarget = null; pvHover = null;
      if (commit) {
        if (d.live) {
          try { liveSeekTo(d.t); } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
        } else {
          const si = slotOfV();
          try {
            if (!(si >= 0 && typeof ptSeek === 'function' && ptSeek(si, d.t, { label: 'Seek bar' }))) v.currentTime = d.t;
            if (si >= 0) deckVodChatNudge(si);
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:scrub-commit', err); }
        }
      }
      paint();
    }
    window.DeckDragControls.bind(prog, { start: e => {
      if (drag) return false;
      const r = track.getBoundingClientRect();
      if (!r.width) return false;
      const x = Math.max(0, Math.min(r.width, e.clientX - r.left));
      if (opts.live) {
        const lr = liveRange();
        if (!lr) return false;
        e.preventDefault(); e.stopPropagation();
        const t = lr.start + (x / r.width) * lr.span;
        drag = { id: e.pointerId, live: true, x0: x, t0: t, t, rate: 1 };
        prog.classList.add('nv-scrubbing');
        dragMove(e);
        return;
      }
      if (!v.duration || !isFinite(v.duration)) return false;
      e.preventDefault(); e.stopPropagation();
      drag = { id: e.pointerId, x0: x, t0: x / r.width * v.duration, t: x / r.width * v.duration, rate: 1 };
      prog.classList.add('nv-scrubbing');
      dragMove(e);
    }, move: (_context,e) => dragMove(e), end: (_context,e,reason) => dragEnd(reason === 'up') });
    const pvAc = typeof AbortController !== 'undefined' ? new AbortController() : null;
    wrap._pvCleanup = () => {
      try { if (pvAc) pvAc.abort(); } catch (_) {}
      try { clearTimeout(pvIdleTimer); pvIdleTimer = 0; } catch (_) {}
    };
    const hideScrubPreview = () => {
      if (!prog.isConnected) { if (pvAc) pvAc.abort(); return; }
      if (drag) return;
      canvas.style.display = 'none';
      bubble.style.display = 'none';
      pvspin.style.display = 'none';
      pvTarget = null;
      pvHover = null;
      pvScheduleRelease();
    };
    prog.addEventListener('pointerenter', () => { pvEnsureAttached(); });
    prog.addEventListener('mouseleave', hideScrubPreview);
    const pvSig = pvAc ? { signal: pvAc.signal } : undefined;
    window.addEventListener('blur', hideScrubPreview, pvSig);
    document.addEventListener('mouseleave', hideScrubPreview, pvSig);
    document.addEventListener('visibilitychange', () => { if (document.hidden) hideScrubPreview(); }, pvSig);
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') hideScrubPreview(); }, pvSig);
    // Keyboard seeking. Stops the key from reaching the global playback
    // shortcuts, so arrows move the timeline instead of toggling playback.
    prog.addEventListener('keydown', (e) => {
      try {
        const step = 5;
        if (opts.live) {
          const lr = liveRange();
          if (!lr) return;
          const cur = isFinite(v.currentTime) ? v.currentTime : lr.end;
          let target = null;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') target = Math.min(lr.end, cur + step);
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') target = Math.max(lr.start, cur - step);
          else if (e.key === 'PageUp') target = Math.min(lr.end, cur + 30);
          else if (e.key === 'PageDown') target = Math.max(lr.start, cur - 30);
          else if (e.key === 'Home') target = lr.start;
          else if (e.key === 'End') target = lr.end;
          if (target == null) return;
          e.preventDefault();
          e.stopPropagation();
          liveSeekTo(target);
          paint();
          return;
        }
        const dur = v.duration;
        if (!dur || !isFinite(dur)) return;
        let target = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') target = Math.min(Math.max(0, dur - 0.05), (v.currentTime || 0) + step);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') target = Math.max(0, (v.currentTime || 0) - step);
        else if (e.key === 'PageUp') target = Math.min(Math.max(0, dur - 0.05), (v.currentTime || 0) + 60);
        else if (e.key === 'PageDown') target = Math.max(0, (v.currentTime || 0) - 60);
        else if (e.key === 'Home') target = 0;
        else if (e.key === 'End') target = Math.max(0, dur - 0.05);
        if (target == null) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'End' && !v.paused) { try { v.pause(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:timeline-key', err); } }
        const owner=pbSlotOfEl(v);
        if(!(owner>=0&&typeof ptSeek==='function'&&ptSeek(owner,target,{label:'Timeline keyboard'})))v.currentTime=target;
        paint();
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:timeline-key', err); }
    });
    pv.addEventListener('seeking', () => { pvspin.style.display = 'block'; });
    pv.addEventListener('error', () => { pvspin.style.display = 'none'; });
    pv.addEventListener('seeked', () => {
      try {
        const ctx = canvas.getContext('2d');
        ctx.drawImage(pv, 0, 0, canvas.width, canvas.height);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:829', err); }
      pvspin.style.display = 'none';
      try {
        if (pvTarget != null && Math.abs(pvTarget - pv.currentTime) > (pvHover ? pvHover.tol : 0.4)) {
          pv._lastT = pvTarget;
          pvspin.style.display = 'block';
          pv.currentTime = pvTarget;
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:837', err); }
    });

    // Source wiring (preview gets its own lightweight HLS instance for thumbs)
    try {
      if (adopted) {
        if (opts.hlsUrl && !opts.live) deckAttachPreviewHls(pv, opts.hlsUrl);
        else if (opts.src) pv._pvSrc = opts.src;
      } else if (opts.hlsUrl) {
        let liveRetries = 0;
        const hlsOpts = opts.live ? {
          live: true,
          onFatal: (_data, hlsInst) => {
            if (!opts.kickChannel || !v.isConnected) return false;
            try { hlsInst.destroy(); } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
            v._deckHls = null;
            if (liveRetries < 3) {
              liveRetries++;
              resolveKickLiveHls(opts.kickChannel, { force: true }).then((fresh) => {
                if (!v.isConnected) return;
                if (fresh && fresh.hls) {
                  deckAttachHlsVideo(v, fresh.hls, opts.label, hlsOpts);
                } else {
                  // Stream went offline or playback_url unavailable: fall back to Kick embed.
                  for (let si = 0; si < MAX_SLOTS; si++) {
                    if (screens[si] && screens[si].contains(v) && slots[si] && slots[si].parsed && slots[si].parsed.kind === 'kick') {
                      slots[si].parsed._forceEmbed = true;
                      rebuildSlotMedia(si);
                      break;
                    }
                  }
                }
              }).catch(() => {});
              return true;
            }
            for (let si = 0; si < MAX_SLOTS; si++) {
              if (screens[si] && screens[si].contains(v) && slots[si] && slots[si].parsed && slots[si].parsed.kind === 'kick') {
                slots[si].parsed._forceEmbed = true;
                rebuildSlotMedia(si);
                return true;
              }
            }
            return false;
          }
        } : undefined;
        deckAttachHlsVideo(v, opts.hlsUrl, opts.label, hlsOpts).then(() => {
          if (!v.isConnected || !v._deckHls) return;
          if (opts.live && window.Hls && Hls.Events) {
            try {
              v._deckHls.on(Hls.Events.LEVEL_SWITCHED, paintQual);
              v._deckHls.on(Hls.Events.MANIFEST_PARSED, paintQual);
            } catch (_e) { deckDebugCatch('23-kick-vod-copy-native-player', _e); }
          }
          if (!opts.live) deckAttachPreviewHls(pv, opts.hlsUrl);
        });
      } else if (opts.src) {
        v.src = opts.src; pv._pvSrc = opts.src;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:850', e); }
    if (opts.urlKey) { try { attachResumeRestore(v, opts.urlKey, opts.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:851', e); } }
    // VODs/files restored by their URL above must seek once, to that video's
    // own saved position. The label fallback only belongs to live DVR slots.
    if (!adopted && !opts.urlKey && opts.resumeByLabel !== false) try {
      // Live slots use urlKey null; match by label/channel via resume map scan.
      const _rk = (opts && opts.urlKey) || null;
      let _rs = _rk ? getResume(_rk) : null;
      if (!_rs && opts && opts.label) {
        try {
          const _mm = loadResumeMap();
          const _ks = Object.keys(_mm);
          for (let _ki = 0; _ki < _ks.length; _ki++) {
            const _e = _mm[_ks[_ki]];
            if (_e && _e.label && opts.label && _e.label === opts.label && _e.t >= 10) { _rs = _e; break; }
          }
        } catch (e9) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:866', e9); }
      }
      if (_rs && _rs.t >= 10) {
        const _ft = (typeof fmtTime === 'function') ? fmtTime : function(x){ x = Math.floor(x); var hh = Math.floor(x/3600), mm = Math.floor(x%3600/60), ss = x%60; return (hh ? hh + ':' + String(mm).padStart(2,'0') : mm) + ':' + String(ss).padStart(2,'0'); };
        const _rsT = _rs.t;
        v.addEventListener('loadedmetadata', function _deckRs() {
          try { v.currentTime = Math.max(0, _rsT - 2); } catch (e9) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:872', e9); }
          try { v.removeEventListener('loadedmetadata', _deckRs); } catch (e9) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:873', e9); }
        });
        try { errorLine.textContent = 'Resumed ' + (opts.label || 'stream') + ' from ' + _ft(_rsT) + ' (DVR window).'; } catch (e9) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:875', e9); }
      }
    } catch (e9) { if (typeof deckWarn === 'function') deckWarn('23-kick-vod-copy-native-player:877', e9); }
    syncBtn(); paint();
    const pr = v.play && v.play();
    if (pr && pr.catch) pr.catch(() => {});
    return wrap;
  }

