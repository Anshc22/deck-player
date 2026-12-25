  // ——— Settings remembered per video / VOD / stream ———
  // Change the speed (or volume, quality, captions, zoom, autoplay) of one
  // video and it comes back the next time that video opens — YouTube videos,
  // Twitch and Kick VODs, local files; live channels keep volume / quality /
  // zoom. Everything else uses the defaults (Settings ▸ Playback), not
  // whatever the previous video in the slot used. Speed changed inside the
  // player itself (YouTube's gear menu, the Twitch player) counts too.
  // Right-click ▸ "Forget saved settings", Ctrl+K, Settings ▸ Forget all.
  const IMEM_KEY = 'deck_item_prefs_v1';
  const IMEM_MAX = 3000;
  function imemOn() { try { return localStorage.getItem('deck_item_mem') !== '0'; } catch (e) { return true; } }
  function imemAllCached() {
    if (typeof deckJsonCacheGet === 'function') return deckJsonCacheGet(IMEM_KEY, raw => { try { return JSON.parse(raw || '{}') || {}; } catch (_) { return {}; } });
    try { return JSON.parse(localStorage.getItem(IMEM_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function imemAll() { return Object.assign({}, imemAllCached()); }
  function imemSave(m) {
    try {
      const ks = Object.keys(m);
      if (ks.length > IMEM_MAX) ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)).slice(0, ks.length - IMEM_MAX).forEach(k => delete m[k]);
      localStorage.setItem(IMEM_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:18', e); }
    try { imemPaintCount(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:19', e); }
  }
  function imemKey(url) {
    try {
      const k = resumeKeyFor(url);
      if (/^yt:/.test(k)) return k;
      return typeof deckCanonUrl === 'function' ? deckCanonUrl(url) : String(url || '');
    } catch (e) { return String(url || ''); }
  }
  function imemGet(url) { const m = imemAllCached()[imemKey(url)]; return m || null; }
  // What the viewer has set on a slot (explicit values only).
  function imemSnap(s) {
    const o = {};
    if (typeof s.speed === 'number' && isFinite(s.speed)) o.speed = Math.round(s.speed * 100) / 100;
    if (!s._sleepFading && typeof s.volume === 'number' && isFinite(s.volume)) o.volume = Math.round(s.volume);
    if (!s._sleepFading) o.muted = !!s.muted;
    o.quality = s.quality || 'auto';
    o.cc = !!s.cc;
    try { const si = slots.indexOf(s); if (si >= 0 && typeof DECK_SLOT_THEATER !== 'undefined' && DECK_SLOT_THEATER.slot === si) o.theater = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:37', e); }
    if (typeof s.autoNext === 'boolean') o.autoNext = s.autoNext;
    if (s.zoom) o.zoom = { mode: s.zoom.mode || 'fit', z: s.zoom.z || 1, x: s.zoom.x || 0, y: s.zoom.y || 0, rot: s.zoom.rot || 0, fh: !!s.zoom.fh, fv: !!s.zoom.fv };
    return o;
  }
  function imemDescribe(o) {
    if (!o) return '';
    const b = [];
    if (o.speed != null) b.push(o.speed + '×');
    if (o.quality) b.push(o.quality === 'auto' ? 'auto quality' : (String(o.quality).endsWith('p') ? String(o.quality) : o.quality + 'p'));
    if (o.cc) b.push('captions');
    if (o.volume != null) b.push('volume ' + o.volume);
    if (o.muted) b.push('muted');
    if (o.theater) b.push('theater');
    if (o.zoom && (o.zoom.mode && o.zoom.mode !== 'fit' || (Number(o.zoom.z) || 1) !== 1 || o.zoom.x || o.zoom.y || o.zoom.rot || o.zoom.fh || o.zoom.fv)) b.push('zoom');
    if (typeof o.autoNext === 'boolean') b.push('autoplay ' + (o.autoNext ? 'on' : 'off'));
    return b.join(' · ');
  }
  // Save when the viewer changes something on a slot.
  // explicit: a change made with Deck's own controls (always saved); the poll
  // only compares against what the slot opened with.
  const IMEM_LOADING = {};
  function imemCapture(i, explicit) {
    try {
      const s = slots[i];
      if (!s || !s.url) return;
      // The loader applies the opening settings itself: not a viewer change.
      if (IMEM_LOADING[i] || s._defaultsApplying) return;
      // The workspace/restore layer is only the opening state. Once the viewer
      // changes the audio, mirror it there too: otherwise the next defaults
      // refresh restores the old level and the volume slider snaps back.
      try {
        if (s._playbackSession && s._imemBase != null) {
          const opening = JSON.parse(s._imemBase || '{}') || {};
          const now = imemSnap(s);
          for (const field of ['volume', 'muted']) {
            if (now[field] !== undefined && JSON.stringify(opening[field]) !== JSON.stringify(now[field])) {
              if (s._playbackSession) s._playbackSession[field] = now[field];
            }
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:session-audio', e); }
      // A workspace's opening speed is no longer authoritative after the
      // viewer changes it. Keep that session override current even when
      // remembering per-video settings is disabled.
      if (s._playbackSession && Object.hasOwn(s._playbackSession, 'speed') && s._imemBase != null) {
        const opening = JSON.parse(s._imemBase || '{}');
        if (opening.speed !== s.speed) {
          if (Number.isFinite(s.speed)) s._playbackSession.speed = s.speed;
          else delete s._playbackSession.speed;
        }
      }
      if (!imemOn()) return;
      if (s._imemBase == null) {
        // A slot some loaders build a second time (Kick VODs resolve first):
        // start from what it has now.
        if (!explicit) { s._imemBase = JSON.stringify(imemSnap(s)); return; }
        s._imemBase = '{}';
      }
      const snap = imemSnap(s);
      const js = JSON.stringify(snap);
      if (js === s._imemBase) return;
      const before = (() => { try { return JSON.parse(s._imemBase || '{}') || {}; } catch (e) { return {}; } })();
      s._imemBase = js;
      const m = imemAll();
      const k = imemKey(s.url);
      // Store only settings that changed, not the other values inherited
      // when the player opened. Explicit false/auto values are overrides too.
      const saved = Object.assign({}, m[k] || {});
      for (const field of new Set([...Object.keys(before), ...Object.keys(snap)])) {
        if (JSON.stringify(before[field]) === JSON.stringify(snap[field])) continue;
        if (snap[field] === undefined) delete saved[field]; else saved[field] = snap[field];
      }
      if (!Object.keys(saved).some(field => !['ts', 'label'].includes(field))) delete m[k];
      else m[k] = Object.assign(saved, { ts: Date.now(), label: String(s.label || '').slice(0, 80) });
      imemSave(m);
      try { cprefLearn(i, snap, before); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-learn', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:77', e); }
  }

  // ——— Channel defaults, learned ———
  // The volume and quality you set on one video of a channel become how
  // that channel's other videos, VODs and streams open — unless a video has
  // its own saved settings. Speed is learned per channel by 112-round6 (same
  // key, deck_speed_defaults_v1); it is shown and forgotten together here.
  const CPREF_KEY = 'deck_chan_prefs_v1';
  function cprefOn() { try { return localStorage.getItem('deck_chan_learn') !== '0'; } catch (e) { return true; } }
  function cprefAll() { try { return JSON.parse(localStorage.getItem(CPREF_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function cprefSave(o) {
    try {
      const ks = Object.keys(o);
      if (ks.length > 1500) ks.sort((a, b) => (o[a].ts || 0) - (o[b].ts || 0)).slice(0, ks.length - 1500).forEach(x => delete o[x]);
      localStorage.setItem(CPREF_KEY, JSON.stringify(o));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-save', e); }
    try { cprefPaintCount(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-count', e); }
  }
  // Same key the per-channel speed defaults use ("twitch:destiny").
  function cprefOfUrl(url) {
    try {
      const ch = deckChannelOf(url);
      if (!ch) return null;
      if (ch.channel) return { key: ch.platform + ':' + String(ch.channel).toLowerCase(), name: ch.name || ch.channel };
      if (ch.name) return { key: ch.platform + ':name:' + String(ch.name).toLowerCase(), name: ch.name };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-of', e); }
    return null;
  }
  function cprefGet(url) {
    const c = cprefOfUrl(url);
    if (!c) return null;
    const rec = Object.assign({}, cprefAll()[c.key] || {});
    try { const sp = spdAll().chan[c.key]; if (sp && isFinite(sp.v)) rec.speed = sp.v; } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-spd', e); }
    if (rec.volume == null && !rec.quality && rec.speed == null) return null;
    return Object.assign(rec, { key: c.key, name: rec.name || c.name });
  }
  function cprefDescribe(r) {
    if (!r) return '';
    const b = [];
    if (r.speed != null) b.push(r.speed + '×');
    if (r.volume != null) b.push('volume ' + r.volume);
    if (r.quality) b.push(r.quality === 'auto' ? 'auto quality' : (String(r.quality).endsWith('p') ? String(r.quality) : r.quality + 'p'));
    return b.join(' · ');
  }
  // Learn only what the viewer just changed (not what the slot opened with).
  function cprefLearn(i, snap, before) {
    if (!cprefOn()) return;
    const s = slots[i];
    const c = s && cprefOfUrl(s.url);
    if (!c) return;
    const o = cprefAll();
    const r = Object.assign({}, o[c.key] || {});
    let changed = false;
    if (snap.volume != null && snap.volume !== before.volume) { r.volume = snap.volume; changed = true; }
    if ((snap.quality || '') !== (before.quality || '')) { if (snap.quality) r.quality = snap.quality; else delete r.quality; changed = true; }
    if (changed) { r.name = String(c.name || '').slice(0, 60); r.ts = Date.now(); o[c.key] = r; cprefSave(o); }
  }
  function cprefForget(url) {
    const c = cprefOfUrl(url);
    if (!c) return false;
    const o = cprefAll();
    let hit = !!o[c.key];
    delete o[c.key];
    cprefSave(o);
    try { const sp = spdAll(); if (sp.chan[c.key]) { hit = true; delete sp.chan[c.key]; spdSave(sp); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-forget', e); }
    errorLine.textContent = hit ? 'Forgot ' + (c.name || 'this channel') + '’s usual settings — its videos open with the defaults.' : 'Nothing saved for this channel.';
    return hit;
  }
  function cprefPaintCount() {
    const el = document.getElementById('chanMemCount');
    if (!el) return;
    const keys = new Set(Object.keys(cprefAll()));
    try { Object.keys(spdAll().chan).forEach(k => keys.add(k)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-count2', e); }
    el.textContent = keys.size ? keys.size + ' channel' + (keys.size === 1 ? '' : 's') + ' with usual settings.' : 'Nothing learned yet.';
  }
  // A YouTube video's channel is often only known once its details arrive:
  // apply the channel's volume / speed then, if nothing was changed since.
  function cprefLateApply(i, url) {
    const s = slots[i];
    if (!s || s.url !== url || s._chanTried || !cprefOn() || imemGet(url)) return;
    const r = cprefGet(url);
    if (!r) return;
    s._chanTried = true;
    if (s._imemBase != null && s._imemBase !== JSON.stringify(imemSnap(s))) return;   // viewer already changed something
    let any = false;
    if (r.volume != null && s.volume !== r.volume) { s.volume = r.volume; try { applySlotVolume(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-vol', e); } any = true; }
    if (r.speed != null && typeof s.speed !== 'number') { try { applySlotSpeed(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-speed', e); } any = true; }
    if (r.quality && s.quality !== r.quality) {
      s.quality = r.quality;
      try {
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        if (m && m._deckHls && typeof deckApplyKickQuality === 'function') deckApplyKickQuality(m, r.quality);
        else if (s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
          const f = screens[i] && screens[i].querySelector('iframe');
          const vq = r.quality === 'auto' ? 'default' : (typeof ytQualityParam === 'function' ? ytQualityParam(r.quality) : null);
          if (f && f.contentWindow && vq) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: [vq] }), '*');
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-qual', e); }
      any = true;
    }
    s._imemBase = JSON.stringify(imemSnap(s));
    if (any) cprefSay(i, r);
  }
  function cprefSay(i, r) {
    const d = cprefDescribe(r);
    if (d) setTimeout(() => { try { errorLine.textContent = 'Slot ' + (i + 1) + ': ' + (r.name || 'this channel') + '’s usual settings — ' + d + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-say', e); } }, 1200);
  }
  window.addEventListener('deck-media-info', (event) => {
    try {
      const urls = (event.detail && event.detail.urls) || [];
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (s && s.url && !s._chanTried && urls.some(u => imemKey(u) === imemKey(s.url))) cprefLateApply(i, s.url);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-info', e); }
  });
  // Loading: this item's saved settings, else the defaults for the fields
  // that belong to one video (speed, quality, captions, zoom).
  try {

    deckHook('loadUrl', '50-per-item-settings-__loadUrlImem', function(next, args) { const __loadUrlImem = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
      if (typeof deckSessionRequestCurrent === 'function' && !deckSessionRequestCurrent(arguments[2])) return;
      let slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
      let mem = null, chanMem = null;
      try {
        const parsedRaw = parseUrl(raw);
        if (parsedRaw) {
          const pend = pendingSlotFlagsMap[slot] || null;   // workspaces / restores win
          const cur = slots[slot];
          const same = cur && cur.url && imemKey(cur.url) === imemKey(raw);
          const defQ = typeof deckDefaultQualityFor === 'function' ? deckDefaultQualityFor(parsedRaw.kind) : 'auto';
          if (imemOn()) {
            mem = imemGet(raw);
            if (mem) {
              const f = {};
              ['speed', 'volume', 'muted', 'quality', 'cc', 'autoNext', 'zoom', 'theater'].forEach(k => { if (mem[k] !== undefined) f[k] = mem[k]; });
              pendingSlotFlagsMap[slot] = Object.assign(f, pend || {});
            } else if (!pend && !same) {
              pendingSlotFlagsMap[slot] = { speed: undefined, quality: defQ, cc: false, muted: false, theater: false, zoom: { mode: 'fit', z: 1, x: 0, y: 0 } };
              // No settings of its own: open the way its channel usually plays
              // (remembered channel quality overrides the platform default).
              try {
                const cr = cprefOn() ? cprefGet(raw) : null;
                if (cr) {
                  if (cr.volume != null) pendingSlotFlagsMap[slot].volume = cr.volume;
                  if (cr.quality) pendingSlotFlagsMap[slot].quality = cr.quality;
                  chanMem = cr;
                }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-load', e); }
            }
          } else if (!pend && !same) {
            const f = { quality: defQ };
            try {
              const cr = cprefOn() ? cprefGet(raw) : null;
              if (cr) {
                if (cr.volume != null) f.volume = cr.volume;
                if (cr.quality) f.quality = cr.quality;
                chanMem = cr;
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-load2', e); }
            pendingSlotFlagsMap[slot] = f;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:101', e); }
      IMEM_LOADING[slot] = true;
      let r;
      try { r = __loadUrlImem.apply(this, arguments); } finally { delete IMEM_LOADING[slot]; }
      try {
        let si = slot;
        if (!slots[si] || slots[si].url !== raw) si = slots.findIndex(x => x && x.url === raw);
        const s = si >= 0 ? slots[si] : null;
        if (s) {
          // Channel values land on the player a moment later: count them as
          // the starting point, or the poll would save them as this video's.
          const base = chanMem ? Object.assign({}, s, chanMem.volume != null ? { volume: chanMem.volume } : {}, chanMem.quality ? { quality: chanMem.quality } : {}) : s;
          s._imemBase = JSON.stringify(imemSnap(base));
          s._rateOk = false; s._rateAt = 0; s._ytRateOk = false;
          s._chanTried = !!(mem || chanMem);
          if (chanMem) cprefSay(si, chanMem);
          if (mem) {
            const d = imemDescribe(mem);
            if (d) setTimeout(() => { try { if (slots[si] === s) errorLine.textContent = 'Slot ' + (si + 1) + ': your settings for this ' + (/live|twitch$|kick$/.test(s.kind || '') && !/vod/.test((s.parsed && s.parsed.kind) || '') ? 'stream' : 'video') + ' — ' + d + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:112', e); } }, 900);
            [1800, 4500, 9000].forEach(ms => setTimeout(() => { try { if (slots[si] === s && !s._rateOk && !s._ytRateOk) { applySlotSpeed(si); applySlotVolume(si); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:113', e); } }, ms));
            // Retry delivery only while mute is still the current choice.
            if (mem.muted) [900, 2500, 6000].forEach(ms => setTimeout(() => { try { if (slots[si] === s && s.muted) { applyAudioStates(); try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:114', e); } } } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:114', e); } }, ms));
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:117', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:120', e); }
  // Deck's own controls: save right away.
  try {
    const __applySlotSpeedImem = applySlotSpeed;
    applySlotSpeed = function(i) {
      const r = __applySlotSpeedImem.apply(this, arguments);
      // Until the player reports this speed, its reports are not the viewer's.
      try { if (slots[i]) slots[i]._ytRateOk = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:127', e); }
      try { imemFrameRate(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:128', e); }
      try { imemCapture(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:129', e); }
      return r;
    };
    const __rebuildImem = rebuildSlotMedia;
    rebuildSlotMedia = function(i) { const r = __rebuildImem.apply(this, arguments); try { imemCapture(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:133', e); } return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:134', e); }
  // Volume slider, zoom, native-player keys…: picked up within 2 s.
  setInterval(() => { for (let i = 0; i < MAX_SLOTS; i++) { try { imemCapture(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:136', e); } } }, 2000);

  // ——— Speed inside players without a speed API ———
  // Twitch VOD player / YouTube page player (webview): set via the main process.
  function imemRateMatch(i) {
    const s = slots[i];
    const p = s && s.parsed;
    if (!p || !screens[i]) return null;
    if (p.kind === 'twitch-vod' && p.video && !screens[i].querySelector('.nv-main')) return String(p.video);
    if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id && screens[i].querySelector('webview')) return 'watch?v=' + p.id;
    return null;
  }
  function imemFrameRate(i, force) {
    const s = slots[i], p = s && s.parsed;
    const m = imemRateMatch(i) || (p && (p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id && screens[i]?.querySelector('iframe') ? 'embed/' + p.id : null);
    if (!m || !window.deck || !window.deck.setFrameRate) return;
    const iframe = screens[i]?.querySelector('iframe');
    if (iframe && ['youtube', 'youtube-channel'].includes(p.kind) && !iframe._deckRateLoadBound) {
      iframe._deckRateLoadBound = true;
      iframe.addEventListener('load', () => {
        // Resolve the current slot after swaps, and reinstall even when an
        // iframe reload lost its first onReady message.
        for (let si = 0; si < MAX_SLOTS; si++) {
          if (screens[si]?.querySelector('iframe') !== iframe || !['youtube', 'youtube-channel'].includes(slots[si]?.parsed?.kind)) continue;
          slots[si]._ytRateOk = false;
          imemFrameRate(si, false);
          break;
        }
      });
    }
    if (force) { s._rateAt = Date.now(); s._rateOk = false; }
    window.deck.setFrameRate({ ...imemRateTarget(i, m), rate: slotSpeed(i) }).catch(() => {});
  }
  function imemRateTarget(i, match) {
    const f = screens[i]?.querySelector('iframe');
    if (f?.name) return { match, frameName: f.name };
    const w = screens[i]?.querySelector('webview');
    try { if (w?.getWebContentsId) return { match, webContentsId: w.getWebContentsId() }; } catch (_) { return { match, webContentsId: -1 }; }
    return { match };
  }
  // Keep them at the wanted speed while they start; afterwards a different
  // speed means the viewer changed it in the player — remember that.
  let imemRatePolling = false;
  setInterval(async () => {
    if (imemRatePolling) return;
    imemRatePolling = true;
    try {
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        const m = s && imemRateMatch(i);
        if (!m || !window.deck || !window.deck.getFrameRate) continue;
        let r = null;
        try { r = await window.deck.getFrameRate(imemRateTarget(i, m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:163', e); }
        if (!r || !r.ok || slots[i] !== s) continue;
        if (r.choiceId && r.choiceId !== s._rateChoiceId && r.userRateAt >= (s._rateAt || 0) && Number.isFinite(r.userRate) && r.userRate > 0 && r.userRate <= 4) {
          s._rateChoiceId = r.choiceId;
          s.speed = r.userRate;
          imemCapture(i);
          if (typeof chanLearn === 'function') chanLearn(i, s.speed);
        }
        const want = slotSpeed(i);
        if (r.transient) { imemFrameRate(i, false); continue; }
        if (Math.abs(r.rate - want) < 0.01) { s._rateOk = true; continue; }
        if (r.controlled) { imemFrameRate(i, false); continue; }
        if (!s._rateOk || Date.now() - (s._rateAt || 0) < 6000) { if (!s._rateAt) s._rateAt = Date.now(); imemFrameRate(i, false); }
        else { s.speed = Math.round(r.rate * 100) / 100; imemCapture(i); if (typeof chanLearn === 'function') chanLearn(i, s.speed); }
      }
    } finally { imemRatePolling = false; }
  }, 3000);
  // YouTube embeds report their speed: a change made in YouTube's own menu
  // is remembered once. Buffering, reloads and seeks can also report 1x;
  // restore the chosen rate instead of learning those temporary resets.
  const IMEM_YT_RATE_STATE = new WeakMap();
  window.addEventListener('message', (event) => {
    try {
      let d = event.data;
      if (typeof d === 'string') { if (!/playbackRate|onPlaybackRateChange|onStateChange|onReady|playerState|currentTime/.test(d)) return; d = JSON.parse(d); }
      if (!d || !event.source) return;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (!f || f.contentWindow !== event.source) continue;
        const s = slots[i];
        if (!s || !['youtube', 'youtube-channel'].includes(s.parsed?.kind)) return;
        let st = IMEM_YT_RATE_STATE.get(f);
        if (!st || st.owner !== s || st.url !== s.url) { st = { owner: s, url: s.url, ready: false }; IMEM_YT_RATE_STATE.set(f, st); }
        const now = Date.now(), info = d.info && typeof d.info === 'object' ? d.info : {};
        const state = d.event === 'onStateChange' ? d.info : info.playerState;
        if (d.event === 'onReady') { st.ready = false; st.recovering = true; }
        if (typeof state === 'number') { st.state = state; if (state === 3 || state === -1) st.recovering = true; }
        if (Number.isFinite(info.currentTime)) {
          const elapsed = st.at == null ? 0 : Math.max(0, (now - st.at) / 1000);
          const expected = st.state === 1 ? elapsed * (st.rate || slotSpeed(i)) : 0;
          if (st.t != null && Math.abs(info.currentTime - st.t - expected) > 3) st.recovering = true;
          st.t = info.currentTime; st.at = now;
        }
        const rate = d.event === 'onPlaybackRateChange' ? d.info : info.playbackRate;
        if (!Number.isFinite(rate) || rate <= 0 || rate > 4) return;
        if (d.event === 'deckPlaybackRateChange' && typeof info.choiceId === 'string' && window.deck?.getFrameRate && s.parsed.id) {
          // The in-frame controller saw a real speed-menu/keyboard action.
          // Confirm its identity rather than treating buffering reports as
          // choices, including while old startup commands are still pending.
          const choiceId = info.choiceId, requestedAt = s._rateAt;
          Promise.resolve(window.deck.getFrameRate(imemRateTarget(i, 'embed/' + s.parsed.id))).then(r => {
            if (slots[i] !== s || st.url !== s.url || screens[i]?.querySelector('iframe') !== f || IMEM_YT_RATE_STATE.get(f) !== st || s._rateAt !== requestedAt || st.choiceId === choiceId) return;
            if (!r?.ok || r.choiceId !== choiceId || r.userRateAt < (s._rateAt || 0) || Math.abs(r.userRate - rate) > .001) return;
            st.choiceId = choiceId; st.rate = s.speed = rate;
            st.ready = s._ytRateOk = true;
            st.recovering = false;
            applySlotSpeed(i);
          }).catch(() => {});
          return;
        }
        const serial = st.check = (st.check || 0) + 1;
        const want = slotSpeed(i);
        if (Math.abs(rate - want) < 0.01) {
          s._ytRateOk = st.ready = true; st.rate = rate;
          if (st.state === 1 || st.state === 2) st.recovering = false;
          return;
        }
        const seeking = s._pbSeekAt && now - s._pbSeekAt < 1500;
        if (!st.ready || !s._ytRateOk || st.recovering || seeking) {
          if (st.restoreAt == null || now - st.restoreAt >= 250) {
            st.restoreAt = now;
            f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [want] }), '*');
            imemFrameRate(i, false);
          }
          return;
        }
        const remember = () => {
          if (slots[i] !== s || st.url !== s.url || IMEM_YT_RATE_STATE.get(f) !== st || screens[i]?.querySelector('iframe') !== f || slotSpeed(i) !== want || st.recovering) return;
          s.speed = Math.round(rate * 100) / 100;
          st.rate = s.speed;
          imemCapture(i);
          if (typeof chanLearn === 'function') chanLearn(i, s.speed);
        };
        // A rate event can arrive before the seek/state report. Confirm the
        // actual media rate so that event ordering cannot poison memory.
        if (window.deck?.getFrameRate && s.parsed.id) {
          Promise.resolve(window.deck.getFrameRate(imemRateTarget(i, 'embed/' + s.parsed.id))).then(r => {
            if (st.check === serial && r?.ok && !r.controlled && !r.transient && Math.abs(r.rate - rate) < 0.01) remember();
          }).catch(() => {});
        } else remember();
        return;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:189', e); }
  });

  // ——— Forget ———
  function imemForget(url) {
    const m = imemAll();
    const k = imemKey(url);
    if (!m[k]) return false;
    delete m[k];
    imemSave(m);
    // Older playback controls kept a second per-URL speed map. Forgetting an
    // item must clear its entries too, or the next load restores the old rate.
    try {
      const speeds = JSON.parse(localStorage.getItem('deck_speed_mem_v1') || '{}') || {};
      Object.keys(speeds).forEach(url => { if (imemKey(url) === k) delete speeds[url]; });
      localStorage.setItem('deck_speed_mem_v1', JSON.stringify(speeds));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:205', e); }
    for (let i = 0; i < MAX_SLOTS; i++) { const s = slots[i]; if (s && s.url && imemKey(s.url) === k) s._imemBase = JSON.stringify(imemSnap(s)); }
    errorLine.textContent = 'Forgot the saved settings for this — it opens with the defaults next time.';
    return true;
  }
  function imemPaintCount() {
    const el = document.getElementById('itemMemCount');
    if (el) { const n = Object.keys(imemAll()).length; el.textContent = n ? n + ' video' + (n === 1 ? '' : 's') + ' / stream' + (n === 1 ? '' : 's') + ' with their own settings.' : 'Nothing saved yet.'; }
  }
  (function() {
    const cb = document.getElementById('setItemMem');
    if (cb) { cb.checked = imemOn(); cb.addEventListener('change', () => { try { localStorage.setItem('deck_item_mem', cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:216', e); } }); }
    const clr = document.getElementById('itemMemClear');
    if (clr) clr.addEventListener('click', () => { imemSave({}); try { localStorage.removeItem('deck_speed_mem_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:218', e); } for (let i = 0; i < MAX_SLOTS; i++) { const s = slots[i]; if (s) s._imemBase = JSON.stringify(imemSnap(s)); } errorLine.textContent = 'Forgot every per-video setting.'; });
    imemPaintCount();
    const cl = document.getElementById('setChanLearn');
    if (cl) { cl.checked = cprefOn(); cl.addEventListener('change', () => { try { localStorage.setItem('deck_chan_learn', cl.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-toggle', e); } }); }
    const cc = document.getElementById('chanMemClear');
    if (cc) cc.addEventListener('click', () => {
      cprefSave({});
      try { const sp = spdAll(); sp.chan = {}; spdSave(sp); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:chan-clear', e); }
      cprefPaintCount();
      errorLine.textContent = 'Forgot every channel’s usual settings.';
    });
    cprefPaintCount();
    const lab = document.querySelector('label[for="setSpeedYoutube"]');
    if (lab) lab.textContent = 'Default speed for videos and VODs (YouTube, Twitch, Kick)';
  })();
  try {
    const __ctxOpenImem = deckCtxOpen;
    deckCtxOpen = function(x, y, tg) {
      const r = __ctxOpenImem.apply(this, arguments);
      try {
        const mem = tg && tg.url && imemGet(tg.url);
        const m = deckCtxEl;
        if (mem && m && !m.querySelector('.ctx-imem')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctx-item ctx-imem';
          b.innerHTML = deckIcon('refresh') + '<span></span>';
          b.querySelector('span').textContent = 'Forget saved settings (' + imemDescribe(mem) + ')';
          b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); imemForget(tg.url); });
          m.appendChild(b);
          const rr = m.getBoundingClientRect();
          if (rr.bottom > innerHeight - 8) m.style.top = Math.max(8, innerHeight - rr.height - 8) + 'px';
        }
        // The channel's learned settings (any video / stream of it).
        const cr = tg && tg.url && cprefGet(tg.url);
        if (cr && m && !m.querySelector('.ctx-chanmem')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctx-item ctx-chanmem';
          b.innerHTML = deckIcon('refresh') + '<span></span>';
          b.querySelector('span').textContent = 'Forget ' + (cr.name || 'channel') + '’s usual settings (' + cprefDescribe(cr) + ')';
          b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); cprefForget(tg.url); });
          m.appendChild(b);
          const rr = m.getBoundingClientRect();
          if (rr.bottom > innerHeight - 8) m.style.top = Math.max(8, innerHeight - rr.height - 8) + 'px';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:241', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:244', e); }
  try {
    const __bpiImem = buildPaletteItems;
    buildPaletteItems = function(q) {
      for (let k = deckPaletteExtra.length - 1; k >= 0; k--) if (deckPaletteExtra[k] && deckPaletteExtra[k].__imem) deckPaletteExtra.splice(k, 1);
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i], mem = s && s.url && imemGet(s.url);
        if (!mem) continue;
        deckPaletteExtra.push({ label: 'Forget saved settings: S' + (i + 1) + ' ' + (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(s.url, String(s.label || '').slice(0, 40)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:252', e); } return String(s.label || '').slice(0, 40); })() + ' (' + imemDescribe(mem) + ')', run: ((u) => () => imemForget(u))(s.url), icon: 'refresh', hay: 'speed volume quality remember per video reset', __imem: true });
      }
      return __bpiImem.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:256', e); }
  try {
    Object.assign(window.__deck25, {
      itemMem: (url) => imemGet(url),
      itemMemCount: () => Object.keys(imemAll()).length,
      slotSpeedOf: (i) => slotSpeed(i),
      setSlotSpeed: (i, v) => { if (!slots[i]) return false; slots[i].speed = v; applySlotSpeed(i); return true; },
      chanMem: (url) => cprefGet(url),
      chanForget: (url) => cprefForget(url),
      // QA: a viewer change on a slot (volume / quality), saved like the poll does.
      qaSlotUserSet: (i, patch) => { const s = slots[i]; if (!s) return false; Object.assign(s, patch || {}); imemCapture(i, true); return true; },
      qaSlotPrefs: (i) => { const s = slots[i]; return s ? { volume: s.volume, quality: s.quality || 'auto', speed: slotSpeed(i) } : null; },
      frameRate: async (i) => { const m = imemRateMatch(i); if (!m) return null; const r = await window.deck.getFrameRate({ match: m }); return r && r.ok ? r.rate : null; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('50-per-item-settings:265', e); }
