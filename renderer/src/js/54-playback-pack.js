  // ═══ Playback pack ═══
  //   • Speed defaults per channel and per platform (per-video memory still
  //     wins), Shift+wheel over a slot nudges its speed in fine steps
  //   • YouTube native player (HLS-direct) where YouTube offers a stream:
  //     real speed / volume / EQ / preview like Kick and Twitch VODs; falls
  //     back to the embed by itself when the stream is refused
  //   • A-B loop: I = start, O = end + loop, Shift+O clears — kept per video
  //   • Frame step: , / . on a paused native player, Shift+, / . anywhere
  //     (embeds emulate it with a one-frame seek)
  //   • Skip silence (native players) and SponsorBlock (YouTube)
  //   • Quality ladder 1080 › 720 › 480 driven by the bandwidth guard, stalls
  //     and the measured bandwidth, stepping back up when there is room
  //   • The next queue item pre-buffers (muted) so it starts instantly;
  //     optional 0–3 s crossfade between queue items
  //   • Alt+I: playback stats on every slot
  const PB = { fade: {}, yt: {}, sil: {}, stats: false, shift: false };
  function pbGet(key, def) { try { const v = localStorage.getItem(key); return v == null ? def : v; } catch (e) { return def; } }
  function pbPut(key, v) { try { localStorage.setItem(key, String(v)); } catch (e) {} }
  function pbNum(key, def, lo, hi) { const v = parseFloat(pbGet(key, '')); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def; }
  function pbSlotOfEl(el) { for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && el && screens[k].contains(el)) return k; return -1; }
  function pbFrameEl(i) { return document.querySelector('.screen-frame[data-slot="' + i + '"]'); }
  function pbKind(i) { const s = slots[i]; return (s && s.parsed && s.parsed.kind) || ''; }
  function pbIsYT(i) { const k = pbKind(i); return k === 'youtube' || k === 'youtube-channel'; }
  function pbLive(i) {
    const s = slots[i], k = pbKind(i);
    if (!s) return false;
    if (k === 'twitch' || k === 'kick') return true;
    try { if ((k === 'youtube' || k === 'youtube-channel') && deckYtSlotLive(s)) return true; } catch (e) {}
    const m = pbMedia(i);
    return !!(m && m._ytnLive);
  }
  // The slot's own media element (native players, local files) — never a
  // pre-buffer, which lives outside the slots.
  function pbMedia(i) {
    const sc = screens[i];
    if (!sc || !slots[i]) return null;
    return sc.querySelector('.nv-main') || sc.querySelector('video, audio');
  }
  function pbYtFrame(i) { return (pbIsYT(i) && screens[i] && screens[i].querySelector('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]')) || null; }
  function pbTwApi(i) { try { const c = screens[i] && screens[i].querySelector('.twapi-wrap'); return c && c._twPlayer && c._twReady && !c._twApiFailed ? c._twPlayer : null; } catch (e) { return null; } }
  function pbYtPage(i) { return (screens[i] && screens[i].querySelector('webview[data-yt-page]')) || null; }
  function pbYtCmd(f, func, args) { try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*'); } catch (e) {} }
  function pbFlash(t) { try { if (typeof deckFlashMsg === 'function') deckFlashMsg(t); else errorLine.textContent = t; } catch (e) {} }

  // YouTube embeds report position / state / quality / buffer: keep the
  // latest per slot so position can be predicted between reports.
  window.addEventListener('message', (event) => {
    try {
      let d = event.data;
      if (typeof d === 'string') { if (d.indexOf('"event"') < 0) return; d = JSON.parse(d); }
      if (!d || !event.source) return;
      if (PL.rec && PL.rec.type === 'yt' && PL.rec.el.contentWindow === event.source) { plYtMessage(d); return; }
      for (let i = 0; i < MAX_SLOTS; i++) {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (!f || f.contentWindow !== event.source) continue;
        const y = PB.yt[i] || (PB.yt[i] = {});
        if (d.event === 'onStateChange' && typeof d.info === 'number') y.state = d.info;
        const info = d.info && typeof d.info === 'object' ? d.info : null;
        if (info) {
          if (typeof info.currentTime === 'number') { y.t = info.currentTime; y.at = Date.now(); }
          if (typeof info.playerState === 'number') y.state = info.playerState;
          if (typeof info.playbackRate === 'number') y.rate = info.playbackRate;
          if (typeof info.videoLoadedFraction === 'number') y.loaded = info.videoLoadedFraction;
          if (typeof info.volume === 'number') y.vol = info.volume;
          if (typeof info.muted === 'boolean') y.muted = info.muted;
          if (info.playbackQuality) y.quality = info.playbackQuality;
          if (typeof info.duration === 'number' && info.duration > 0) y.dur = info.duration;
        }
        return;
      }
    } catch (e) {}
  });
  // Where a slot is: { type, el, t, dur, paused, rate } — native media, YouTube
  // embed (predicted between reports), Twitch player API, YouTube page player.
  function pbPos(i) {
    const s = slots[i];
    if (!s) return null;
    try {
      const m = pbMedia(i);
      if (m) return { type: 'media', el: m, t: m.currentTime || 0, dur: isFinite(m.duration) && m.duration > 0 ? m.duration : null, paused: !!m.paused, rate: m.playbackRate || 1 };
      const f = pbYtFrame(i);
      if (f) {
        const y = PB.yt[i] || {};
        const rate = y.rate || slotSpeed(i) || 1;
        let t = typeof s.ytTime === 'number' ? s.ytTime : null;
        if (y.at && typeof y.t === 'number') t = y.t + (y.state === 1 ? Math.min(3, (Date.now() - y.at) / 1000) * rate : 0);
        if (s._pbSeekAt && Date.now() - s._pbSeekAt < 900 && typeof s._pbSeekT === 'number') t = s._pbSeekT + (y.state === 1 ? (Date.now() - s._pbSeekAt) / 1000 * rate : 0);
        if (t == null) return null;
        // State events can be missed (late listener attach, consent walls):
        // advancing currentTime proves playback regardless of the last flag.
        try {
          if (typeof y.t === 'number' && typeof y._pt === 'number' && y.t > y._pt + 0.05 && Date.now() - (y._pa || 0) < 4000) y.state = 1;
          if (typeof y.t === 'number') { y._pt = y.t; y._pa = Date.now(); }
        } catch (e) {}
        return { type: 'yt', el: f, t, dur: s.ytDur || y.dur || null, paused: y.state !== 1, rate };
      }
      const tw = pbTwApi(i);
      if (tw) {
        const t = tw.getCurrentTime(), d = tw.getDuration ? tw.getDuration() : null;
        return { type: 'tw', el: tw, t: isFinite(t) ? t : 0, dur: isFinite(d) && d > 0 ? d : null, paused: tw.isPaused ? !!tw.isPaused() : false, rate: 1 };
      }
      const w = pbYtPage(i);
      if (w && typeof s.ytTime === 'number') return { type: 'page', el: w, t: s.ytTime, dur: s.ytDur || null, paused: false, rate: slotSpeed(i) };
    } catch (e) {}
    return null;
  }
  function pbSeek(i, t) {
    const p = pbPos(i), s = slots[i];
    if (!p || !s) return false;
    t = Math.max(0, p.dur ? Math.min(p.dur - 0.05, t) : t);
    try {
      if (p.type === 'media') p.el.currentTime = t;
      else if (p.type === 'yt') { pbYtCmd(p.el, 'seekTo', [t, true]); s.ytTime = t; }
      else if (p.type === 'tw') p.el.seek(t);
      else if (p.type === 'page') Promise.resolve(p.el.executeJavaScript('(() => { const v = document.querySelector("#movie_player video"); if (v) v.currentTime = ' + t + '; })()')).catch(() => {});
      s._pbSeekAt = Date.now(); s._pbSeekT = t;
    } catch (e) { return false; }
    try { deckVodChatNudge(i); } catch (e) {}
    return true;
  }

  // ——— 1. Speed defaults: per channel, per platform ———
  const SPD_KEY = 'deck_speed_defaults_v1';
  function spdAll() {
    try { const o = JSON.parse(localStorage.getItem(SPD_KEY) || '{}') || {}; return { chan: o.chan || {}, plat: o.plat || {} }; } catch (e) { return { chan: {}, plat: {} }; }
  }
  function spdSave(o) { try { localStorage.setItem(SPD_KEY, JSON.stringify(o)); } catch (e) {} try { spdPaintSettings(); } catch (e) {} }
  const SPD_PLAT_NAME = { youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', local: 'local files' };
  function spdPlat(i) { const p = deckUpNextPlat(pbKind(i)); return SPD_PLAT_NAME[p] ? p : null; }
  // Only videos / VODs / files have a speed; live streams never get one.
  function spdApplies(i) {
    const k = pbKind(i);
    if (!k || pbLive(i)) return false;
    return k === 'youtube' || k === 'youtube-channel' || k === 'twitch-vod' || k === 'kick-vod' || k.indexOf('local') === 0;
  }
  function spdChan(i) {
    try {
      if (typeof spdChanExtra === 'function') { const x = spdChanExtra(i); if (x) return x; }
      const s = slots[i];
      const ch = s && deckChannelOf(s.url);
      if (!ch) return null;
      if (ch.channel) return { key: ch.platform + ':' + String(ch.channel).toLowerCase(), name: ch.name || ch.channel };
      if (ch.name) return { key: ch.platform + ':name:' + String(ch.name).toLowerCase(), name: ch.name };
    } catch (e) {}
    return null;
  }
  function spdDefault(i) {
    if (!spdApplies(i)) return null;
    const o = spdAll();
    const ch = spdChan(i);
    if (ch && o.chan[ch.key] && isFinite(o.chan[ch.key].v)) return { v: o.chan[ch.key].v, src: 'channel', name: ch.name };
    const pl = spdPlat(i);
    if (pl && isFinite(o.plat[pl])) return { v: o.plat[pl], src: 'platform', name: SPD_PLAT_NAME[pl] };
    return null;
  }
  const __slotSpeedPb = slotSpeed;
  slotSpeed = function(i) {
    const s = slots[i];
    if (s && typeof s.speed === 'number') return s.speed;
    try { const d = spdDefault(i); if (d) return d.v; } catch (e) {}
    return __slotSpeedPb.apply(this, arguments);
  };
  function spdSetChan(i, v) {
    const ch = spdChan(i);
    if (!ch) { errorLine.textContent = 'The channel of this video is not known yet — try again in a moment.'; return false; }
    const o = spdAll();
    if (v == null) delete o.chan[ch.key];
    else o.chan[ch.key] = { v: Math.round(v * 100) / 100, name: String(ch.name || '').slice(0, 60), ts: Date.now() };
    spdSave(o);
    errorLine.textContent = v == null ? 'Forgot the default speed for ' + ch.name + '.' : 'Videos from ' + ch.name + ' now open at ' + (+v).toFixed(2) + '× (a video you set yourself keeps its own speed).';
    return true;
  }
  function spdSetPlat(i, v) {
    const pl = spdPlat(i);
    if (!pl) return false;
    const o = spdAll();
    if (v == null) delete o.plat[pl];
    else o.plat[pl] = Math.round(v * 100) / 100;
    spdSave(o);
    errorLine.textContent = v == null ? 'Default speed for ' + SPD_PLAT_NAME[pl] + ' cleared.' : SPD_PLAT_NAME[pl] + ' now opens at ' + (+v).toFixed(2) + '× unless a channel or video has its own speed.';
    return true;
  }
  // Native players and YouTube embeds (driven directly past YouTube's 2×
  // cap, below) go to 4×; other embeds keep their player's range.
  function spdLimit(i) { return pbMedia(i) || pbYtFrame(i) ? [0.1, 4] : [0.25, 2]; }
  function spdNudge(i, delta) {
    const s = slots[i];
    if (!s || !spdApplies(i)) { pbFlash('Speed is not available for live streams.'); return false; }
    const [lo, hi] = spdLimit(i);
    const v = Math.max(lo, Math.min(hi, Math.round((slotSpeed(i) + delta) * 100) / 100));
    s.speed = v;
    applySlotSpeed(i);
    pbOsd(i, v.toFixed(2) + '×');
    pbFlash('Speed ' + v.toFixed(2) + '× · slot ' + (i + 1));
    try { if (slotPopupEl && slotPopupSlot === i) { const sl = slotPopupEl.querySelector('#slotSpeedSlider'), sv = slotPopupEl.querySelector('#slotSpeedVal'); if (sl) { sl.value = String(v); sl.dispatchEvent(new Event('input')); } if (sv) sv.textContent = v.toFixed(2) + '×'; } } catch (e) {}
    return true;
  }
  function pbOsd(i, text) {
    const fr = pbFrameEl(i);
    if (!fr) return;
    let o = fr.querySelector('.pb-osd');
    if (!o) { o = document.createElement('div'); o.className = 'pb-osd'; fr.appendChild(o); }
    o.textContent = text;
    o.classList.add('show');
    clearTimeout(o._t);
    o._t = setTimeout(() => o.classList.remove('show'), 900);
  }
  // Shift+wheel over a slot. Embeds swallow wheel events, so while Shift is
  // held a transparent layer covers every slot to catch them.
  function spdWheelStep() { return pbNum('deck_speed_wheel_step', 0.05, 0.01, 0.25); }
  document.addEventListener('wheel', (e) => {
    try {
      if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const fr = e.target && e.target.closest ? e.target.closest('.screen-frame') : null;
      if (!fr) return;
      const i = +fr.getAttribute('data-slot');
      if (!(i >= 0) || !slots[i]) return;
      const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;   // Shift turns the wheel horizontal
      if (!dy) return;
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - (PB.wheelAt || 0) < 45) return;
      PB.wheelAt = now;
      spdNudge(i, (dy < 0 ? 1 : -1) * spdWheelStep());
    } catch (err) {}
  }, { passive: false, capture: true });
  function pbShift(on) {
    PB.shift = !!on;
    document.body.classList.toggle('pb-shift', PB.shift);
    if (!PB.shift) return;
    for (let i = 0; i < layoutCount; i++) {
      const fr = pbFrameEl(i), sc = screens[i];
      if (!fr || !sc || !slots[i] || !sc.querySelector('iframe, webview')) continue;
      let w = fr.querySelector('.pb-wheel');
      if (!w) { w = document.createElement('div'); w.className = 'pb-wheel'; w.title = 'Shift+wheel: playback speed'; fr.appendChild(w); }
      w.style.left = sc.offsetLeft + 'px'; w.style.top = sc.offsetTop + 'px';
      w.style.width = sc.offsetWidth + 'px'; w.style.height = sc.offsetHeight + 'px';
    }
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Shift' && !PB.shift) pbShift(true); }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') pbShift(false); }, true);
  window.addEventListener('blur', () => pbShift(false));
  try { if (window.deck && window.deck.onEmbedShift) window.deck.onEmbedShift((down) => pbShift(down)); } catch (e) {}
  // A channel resolves a moment after its video opens: re-apply the default then.
  function spdLateApply(i, url) {
    [2500, 7000].forEach(ms => setTimeout(() => {
      try {
        const s = slots[i];
        if (!s || s.url !== url || typeof s.speed === 'number') return;
        const want = slotSpeed(i);
        if (Math.abs(want - (s._pbSpdApplied || 1)) > 0.001) { s._pbSpdApplied = want; applySlotSpeed(i); }
      } catch (e) {}
    }, ms));
  }

  // ——— 2. YouTube native player (HLS-direct) ———
  const YTN = { cache: {}, fail: {}, want: {}, slotPref: {} };
  function ytnMode() { const m = pbGet('deck_yt_native', 'off'); return m === 'live' || m === 'all' ? m : 'off'; }
  function ytnFresh(id) {
    const h = YTN.cache[id];
    if (!h || !h.hls) return null;
    if (h.exp && h.exp - Date.now() < 5 * 60 * 1000) return null;
    if (Date.now() - h.at > 3 * 3600 * 1000) return null;
    return h;
  }
  async function ytnResolve(id) {
    if (!window.deck || !window.deck.ytHls) return null;
    const f = ytnFresh(id);
    if (f) return f;
    const bad = YTN.fail[id];
    if (bad && Date.now() - bad.at < 30 * 60 * 1000) return null;
    let r = null;
    try { r = await window.deck.ytHls({ id }); } catch (e) {}
    if (r && r.ok && r.hls) { YTN.cache[id] = { hls: r.hls, live: !!r.live, exp: r.exp || null, at: Date.now() }; return YTN.cache[id]; }
    YTN.fail[id] = { at: Date.now(), why: (r && r.error) || 'not offered' };
    return null;
  }
  function ytnWanted(slot, live) {
    const pref = YTN.slotPref[slot];
    if (pref === 'native') return true;
    if (pref === 'embed') return false;
    const m = ytnMode();
    return m === 'all' || (m === 'live' && !!live);
  }
  function ytnMediaOf(i) { const sc = screens[i]; return (sc && sc.querySelector('.ytn-wrap .nv-main')) || null; }
  function ytnBuild(parsed, muted, hit) {
    const wrap = deckBuildNativePlayer({ hlsUrl: hit.hls, muted, urlKey: null, label: parsed.label });
    wrap.classList.add('ytn-wrap');
    wrap.setAttribute('data-ytn', parsed.id);
    const v = wrap.querySelector('.nv-main');
    v._ytnId = parsed.id;
    v._ytnLive = !!hit.live;
    const start = (!hit.live && parsed._resumeStart) ? parsed._resumeStart : 0;
    if (start > 5 && !v._pbPre) v.addEventListener('loadedmetadata', () => { try { v.currentTime = start; } catch (e) {} }, { once: true });
    v.addEventListener('timeupdate', () => {
      const si = pbSlotOfEl(v);
      const s = si >= 0 ? slots[si] : null;
      if (!s || !s.parsed || s.parsed.id !== parsed.id) return;
      s.ytTime = v.currentTime;
      if (!hit.live && isFinite(v.duration) && v.duration > 0) s.ytDur = v.duration;
      try { if (typeof wdAlive === 'function') wdAlive(si); } catch (e) {}
    });
    // The native player's own end handler plays the queue; series next here.
    // Secondary windows never advance playback (main owns the slots).
    v.addEventListener('ended', () => {
      try {
        if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return;
        const si = pbSlotOfEl(v);
        if (si < 0) return;
        if (queueAutoplay && queueAutoplay.checked && ytQueue.length && ytQueueIndex + 1 < ytQueue.length) return;
        if (deckAutoNextEffective(si)) playNextInSeries(si);
      } catch (e) {}
    });
    try {
      if (v._deckHls && window.Hls) v._deckHls.on(Hls.Events.ERROR, (_ev, d) => { if (d && d.fatal) ytnFallback(v, parsed.id, d.details || 'stream error'); });
    } catch (e) {}
    const t0 = Date.now();
    const chk = setInterval(() => {
      const el = Date.now() - t0;
      if (el > 3000 && !v.isConnected) { clearInterval(chk); return; }
      if (v.readyState >= 3 || v.currentTime > 0.3) { clearInterval(chk); return; }
      if (el > 14000) { clearInterval(chk); ytnFallback(v, parsed.id, 'no picture after 14 s'); }
    }, 1000);
    return wrap;
  }
  function ytnFallback(v, id, why) {
    YTN.want[id] = false;
    YTN.fail[id] = { at: Date.now(), why: String(why || 'refused') };
    const si = pbSlotOfEl(v);
    const s = si >= 0 ? slots[si] : null;
    if (!s || !s.parsed || s.parsed.id !== id || v._ytnGone) return;
    v._ytnGone = true;
    const t = v.currentTime || s.ytTime || 0;
    if (t > 5 && !v._ytnLive) s.parsed._resumeStart = Math.floor(t);
    rebuildSlotMedia(si);
    ytnHandshake(si);
    errorLine.textContent = 'Slot ' + (si + 1) + ': YouTube refused the native stream (' + why + ') — back on the YouTube player.';
  }
  function ytnHandshake(si) {
    setTimeout(() => {
      try {
        const f = pbYtFrame(si);
        if (!f) return;
        f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: si, channel: 'deck' }), '*');
        pbYtCmd(f, 'addEventListener', ['onStateChange']);
      } catch (e) {}
    }, 1000);
  }
  // Per-slot switch (popup / shortcut / palette), remembered for the session.
  async function ytnToggleSlot(i) {
    const s = slots[i];
    if (!s || !pbIsYT(i) || !s.parsed.id) { errorLine.textContent = 'The native player is for YouTube videos and streams.'; return; }
    const id = s.parsed.id;
    const nowNative = !!ytnMediaOf(i);
    const pos = pbPos(i);
    const t = pos && !pbLive(i) ? Math.floor(pos.t) : 0;
    if (nowNative) {
      YTN.slotPref[i] = 'embed';
      YTN.want[id] = false;
      if (t > 5) s.parsed._resumeStart = t;
      rebuildSlotMedia(i);
      ytnHandshake(i);
      errorLine.textContent = 'Slot ' + (i + 1) + ': back on the YouTube player.';
      return;
    }
    errorLine.textContent = 'Slot ' + (i + 1) + ': looking for a native stream…';
    delete YTN.fail[id];
    const hit = await ytnResolve(id);
    if (!slots[i] || slots[i] !== s) return;
    if (!hit) { errorLine.textContent = 'YouTube offers no native stream for this video (' + ((YTN.fail[id] && YTN.fail[id].why) || 'refused') + ') — it stays on the YouTube player.'; return; }
    YTN.slotPref[i] = 'native';
    YTN.want[id] = true;
    if (t > 5) s.parsed._resumeStart = t;
    rebuildSlotMedia(i);
    errorLine.textContent = 'Slot ' + (i + 1) + ': native player — speed, volume, EQ and seek preview work like on Kick / Twitch VODs.';
  }
  const __buildIframeYtn = buildIframe;
  buildIframe = function(parsed, muted) {
    try {
      if (parsed && (parsed.kind === 'youtube' || parsed.kind === 'youtube-channel') && parsed.id) {
        if (YTN.want[parsed.id]) { const hit = ytnFresh(parsed.id); if (hit) return ytnBuild(parsed, muted, hit); }
        const pre = plTakeYt(parsed.id);
        if (pre) return pre;
      }
    } catch (e) {}
    return __buildIframeYtn.apply(this, arguments);
  };
  // Native YouTube joins the per-slot audio graph (volume, EQ, meters…).
  try {
    const __nativeMediaPb = deckNativeMedia;
    deckNativeMedia = function(i) { return __nativeMediaPb.apply(this, arguments) || ytnMediaOf(i); };
    const __audioStatePb = applyAudioState;
    applyAudioState = function(i) {
      const m = ytnMediaOf(i);
      if (m && slots[i]) {
        const mu = effectiveMuted(i);
        if (slots[i]._appliedMuted === mu) return;
        slots[i]._appliedMuted = mu;
        try { deckAttachSlotAudio(i); } catch (e) {}
        try { deckApplySlotAudio(i); } catch (e) {}
        return;
      }
      return __audioStatePb.apply(this, arguments);
    };
  } catch (e) {}
  const __applySlotSpeedPb = applySlotSpeed;
  applySlotSpeed = function(i) {
    const r = __applySlotSpeedPb.apply(this, arguments);
    try {
      const m = ytnMediaOf(i);
      if (m && !(PB.sil[i] && PB.sil[i].fast)) m.playbackRate = slotSpeed(i);
      if (slots[i]) slots[i]._pbSpdApplied = slotSpeed(i);
      if (slotSpeed(i) > 2 || slotSpeed(i) < 0.25) ytFastRate(i, true);
    } catch (e) {}
    return r;
  };
  // YouTube's API stops at 2× (and 0.25×): beyond that the embed's own
  // <video> is set from the main process, and kept there.
  function ytFastRate(i, now) {
    const s = slots[i], f = pbYtFrame(i);
    if (!s || !f || !s.parsed.id || !window.deck || !window.deck.setFrameRate) return;
    const rate = slotSpeed(i);
    const go = () => { try { if (slots[i] === s && pbYtFrame(i)) window.deck.setFrameRate({ match: 'embed/' + s.parsed.id, rate: slotSpeed(i) }).catch(() => {}); } catch (e) {} };
    if (now) { go(); setTimeout(go, 1800); } else go();
    return rate;
  }
  setInterval(async () => {
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i];
      if (!s || !pbYtFrame(i) || !s.parsed.id || !window.deck || !window.deck.getFrameRate) continue;
      const want = slotSpeed(i);
      if (want <= 2 && want >= 0.25) continue;
      try {
        const r = await window.deck.getFrameRate({ match: 'embed/' + s.parsed.id });
        if (r && r.ok && Math.abs(r.rate - want) > 0.01 && slots[i] === s) ytFastRate(i, false);
      } catch (e) {}
    }
  }, 3000);

  // ——— 3. A-B loop ———
  const AB_KEY = 'deck_ab_loops_v1';
  function abAll() { try { return JSON.parse(localStorage.getItem(AB_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function abKey(url) { try { return resumeKeyFor(url); } catch (e) { return String(url || ''); } }
  function abPersist(i) {
    const s = slots[i];
    if (!s || !s.url || pbLive(i)) return;
    try {
      const m = abAll(), k = abKey(s.url);
      if (s._ab && s._ab.a != null && s._ab.b != null) m[k] = { a: Math.round(s._ab.a * 1000) / 1000, b: Math.round(s._ab.b * 1000) / 1000, label: String(s.label || '').slice(0, 80), ts: Date.now() };
      else delete m[k];
      const ks = Object.keys(m);
      if (ks.length > 500) ks.sort((x, y) => (m[x].ts || 0) - (m[y].ts || 0)).slice(0, ks.length - 500).forEach(x => delete m[x]);
      localStorage.setItem(AB_KEY, JSON.stringify(m));
    } catch (e) {}
  }
  function abNeedPos(i) {
    const p = pbPos(i);
    if (!p) { errorLine.textContent = 'A-B loop needs a video or VOD whose position Deck can read (not live embeds).'; return null; }
    if (pbLive(i)) { errorLine.textContent = 'A-B loop is for videos and VODs, not live streams.'; return null; }
    return p;
  }
  function abSetIn(i) {
    const s = slots[i], p = s && abNeedPos(i);
    if (!p) return;
    s._ab = Object.assign({}, s._ab || {}, { a: p.t });
    if (s._ab.b != null && s._ab.b <= s._ab.a + 0.3) s._ab.b = null;
    s._ab.on = s._ab.b != null;
    abPersist(i); pbPaintPills(i); pbPaintBar(i);
    pbFlash(s._ab.on ? 'Loop ' + fmtTime(s._ab.a) + ' – ' + fmtTime(s._ab.b) + ' (new start).' : 'Loop start (A) at ' + fmtTime(s._ab.a) + ' — press O at the end point.');
  }
  function abSetOut(i) {
    const s = slots[i], p = s && abNeedPos(i);
    if (!p) return;
    const a = s._ab && s._ab.a != null ? s._ab.a : 0;
    if (p.t <= a + 0.3) { errorLine.textContent = 'The loop end (O) must come after its start (I at ' + fmtTime(a) + ').'; return; }
    s._ab = { a, b: p.t, on: true };
    abPersist(i); pbPaintPills(i); pbPaintBar(i);
    pbSeek(i, a);
    pbFlash('Looping ' + fmtTime(a) + ' – ' + fmtTime(p.t) + ' · Shift+O clears.');
  }
  function abClear(i) {
    const s = slots[i];
    if (!s || !s._ab) { pbFlash('No A-B loop on slot ' + (i + 1) + '.'); return; }
    s._ab = null;
    abPersist(i); pbPaintPills(i); pbPaintBar(i);
    pbFlash('A-B loop cleared on slot ' + (i + 1) + '.');
  }
  function abRestore(i) {
    const s = slots[i];
    if (!s || !s.url) return;
    const e = abAll()[abKey(s.url)];
    if (!e || !(e.b > e.a)) return;
    s._ab = { a: e.a, b: e.b, on: true };
    pbPaintPills(i);
    setTimeout(() => { try { if (slots[i] === s) errorLine.textContent = 'Slot ' + (i + 1) + ': your A-B loop ' + fmtTime(e.a) + ' – ' + fmtTime(e.b) + ' is back (Shift+O clears).'; } catch (err) {} }, 1400);
  }
  function abTick() {
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i];
      if (!s || !s._ab || !s._ab.on) continue;
      if (s._pbSeekAt && Date.now() - s._pbSeekAt < 700) continue;
      const p = pbPos(i);
      if (!p || p.paused) continue;
      const lead = p.type === 'media' ? 0.04 : 0.2;
      if (p.t >= s._ab.b - lead || (p.dur && s._ab.b >= p.dur - 0.3 && p.t >= p.dur - 0.5)) pbSeek(i, s._ab.a);
    }
  }
  setInterval(abTick, 120);

  // ——— 4. Frame step ———
  // Native players measure their frame rate while playing (frame callbacks);
  // embeds assume 30 fps.
  function pbFps(el) { return (el && el._pbFps) || 30; }
  function pbMeasureFps(v) {
    if (!v || v._pbFpsBusy || v._pbFps || typeof v.requestVideoFrameCallback !== 'function') return;
    v._pbFpsBusy = true;
    const ts = [];
    const step = (_now, md) => {
      if (v.paused || v.seeking) { v._pbFpsBusy = false; return; }
      ts.push(md.mediaTime);
      if (ts.length < 16) { v.requestVideoFrameCallback(step); return; }
      const d = [];
      for (let k = 1; k < ts.length; k++) { const x = ts[k] - ts[k - 1]; if (x > 0.004 && x < 0.2) d.push(x); }
      d.sort((a, b) => a - b);
      const med = d.length ? d[Math.floor(d.length / 2)] : 0;
      if (med > 0) {
        const raw = 1 / med;
        const common = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60];
        let best = raw;
        common.forEach(c => { if (Math.abs(c - raw) < Math.abs(best - raw) || Math.abs(best - raw) === 0 && Math.abs(c - raw) < 0.8) best = Math.abs(c - raw) < 0.8 ? c : best; });
        v._pbFps = best;
      }
      v._pbFpsBusy = false;
    };
    try { v.requestVideoFrameCallback(step); } catch (e) { v._pbFpsBusy = false; }
  }
  setInterval(() => { for (let i = 0; i < layoutCount; i++) { const m = pbMedia(i); if (m && m.tagName === 'VIDEO' && !m.paused) pbMeasureFps(m); } }, 3000);
  function pbStepFrame(i, dir) {
    const s = slots[i];
    if (!s) { errorLine.textContent = 'No video in the active slot.'; return false; }
    if (pbLive(i) && !pbMedia(i)) { errorLine.textContent = 'Frame step is for videos and VODs.'; return false; }
    try {
      const m = pbMedia(i);
      if (m && m.tagName === 'VIDEO') {
        const fps = pbFps(m);
        if (!m.paused) m.pause();
        s.userPaused = true;
        const frame = Math.round((m.currentTime || 0) * fps);
        let t = (frame + dir) / fps + 0.001;
        t = Math.max(0, isFinite(m.duration) ? Math.min(m.duration - 0.02, t) : t);
        m.currentTime = t;
        pbFlash('Frame ' + (dir > 0 ? '+1' : '−1') + ' · ' + fmtTime(t) + '.' + String(Math.floor((t % 1) * 1000)).padStart(3, '0') + ' (' + (Math.round(fps * 100) / 100) + ' fps)');
        try { deckVodChatNudge(i); } catch (e) {}
        return true;
      }
      // Embeds: pause, then seek one frame from a cursor that survives the
      // player's slow position reports (so repeated presses keep stepping).
      const p = pbPos(i);
      if (!p) { errorLine.textContent = 'Frame step needs a video or VOD in the active slot.'; return false; }
      const base = (s._pbFrameAt && Date.now() - s._pbFrameAt < 6000 && typeof s._pbFrameT === 'number') ? s._pbFrameT : p.t;
      const t = Math.max(0, base + dir / 30);
      s.userPaused = true;
      if (p.type === 'yt') { pbYtCmd(p.el, 'pauseVideo'); pbYtCmd(p.el, 'seekTo', [t, true]); s.ytTime = t; }
      else if (p.type === 'tw') { try { p.el.pause(); } catch (e) {} p.el.seek(t); }
      else if (p.type === 'page') Promise.resolve(p.el.executeJavaScript('(() => { const v = document.querySelector("#movie_player video"); if (v) { v.pause(); v.currentTime = ' + t + '; } })()')).catch(() => {});
      s._pbFrameT = t; s._pbFrameAt = Date.now();
      if (PB.yt[i]) { PB.yt[i].t = t; PB.yt[i].at = Date.now(); PB.yt[i].state = 2; }
      pbFlash('Frame ' + (dir > 0 ? '+1' : '−1') + ' · ' + fmtTime(t) + ' (embed: one-frame seek)');
      try { deckVodChatNudge(i); } catch (e) {}
      return true;
    } catch (e) {}
    errorLine.textContent = 'Frame step failed on this player.';
    return false;
  }
  deckStepFrame = function(i, dir) { return pbStepFrame(i, dir); };
  // Shift+, / Shift+. arrive as "<" / ">" — map shifted punctuation back to
  // its key so bindings like shift+, fire. A binding recorded the old way
  // ("shift+<") still works.
  const PB_UNSHIFT = { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\' };
  const __comboOfPb = deckComboOf;
  deckComboOf = function(e) {
    const raw = __comboOfPb.apply(this, arguments);
    try {
      if (!raw || !e || !e.shiftKey || !PB_UNSHIFT[e.code]) return raw;
      const parts = [];
      if (e.ctrlKey || e.metaKey) parts.push('ctrl');
      if (e.altKey) parts.push('alt');
      parts.push('shift', PB_UNSHIFT[e.code]);
      const norm = parts.join('+');
      if (norm === raw || DECK_SC.recording) return norm;
      if (DECK_SC.byCombo[norm] || DECK_SC.byDefault[norm]) return norm;
      if (DECK_SC.byCombo[raw] || DECK_SC.byDefault[raw]) return raw;
      return norm;
    } catch (err) { return raw; }
  };

  // ——— 5a. Skip silence (native players) ———
  function silOn() { return pbGet('deck_skip_silence', '0') === '1'; }
  function silDb() { return pbNum('deck_silence_db', -50, -80, -20); }
  function silMs() { return pbNum('deck_silence_ms', 700, 200, 5000); }
  function silRate() { return pbNum('deck_silence_rate', 3, 1.5, 4); }
  const silBuf = new Float32Array(256);
  setInterval(() => {
    const on = silOn();
    for (let i = 0; i < MAX_SLOTS; i++) {
      const st = PB.sil[i] || (PB.sil[i] = { quiet: 0, fast: false, saved: 0 });
      const s = slots[i];
      const m = s ? pbMedia(i) : null;
      const ok = on && m && !m.paused && i < layoutCount && spdApplies(i) && !(s._ab && s._ab.on);
      if (!ok) {
        if (st.fast) { st.fast = false; try { if (m) m.playbackRate = slotSpeed(i); } catch (e) {} pbPaintPills(i); }
        st.quiet = 0;
        if (!s) st.saved = 0;
        continue;
      }
      let nodes = deckAudioNodes && deckAudioNodes[i];
      if (!nodes) { try { deckAttachSlotAudio(i); } catch (e) {} continue; }
      let rms = 0;
      try {
        nodes.analyser.getFloatTimeDomainData(silBuf);
        for (let k = 0; k < silBuf.length; k++) rms += silBuf[k] * silBuf[k];
        rms = Math.sqrt(rms / silBuf.length);
      } catch (e) { continue; }
      const db = rms > 0 ? 20 * Math.log10(rms) : -120;
      const now = Date.now();
      const base = slotSpeed(i);
      if (db < silDb()) {
        if (!st.quiet) st.quiet = now;
        if (!st.fast && now - st.quiet >= silMs()) { st.fast = true; pbPaintPills(i); }
        if (st.fast) {
          const r = Math.max(base, silRate());
          if (Math.abs(m.playbackRate - r) > 0.01) m.playbackRate = r;
          st.saved += 0.1 * (1 - base / r);
        }
      } else {
        st.quiet = 0;
        if (st.fast) { st.fast = false; m.playbackRate = base; pbPaintPills(i); }
      }
    }
  }, 100);

  // ——— 5b. SponsorBlock (YouTube) ———
  const SB = { segs: {}, loading: {}, done: {}, allow: {} };
  const SB_CATS = { sponsor: 'Sponsor', selfpromo: 'Self-promotion', interaction: 'Like / subscribe reminder', intro: 'Intro', outro: 'Outro / end cards', preview: 'Preview / recap', music_offtopic: 'Non-music part', filler: 'Filler / tangent' };
  function sbOn() { return pbGet('deck_sb_on', '1') === '1'; }
  function sbCats() { try { const a = JSON.parse(pbGet('deck_sb_cats', '') || 'null'); if (Array.isArray(a)) return a; } catch (e) {} return ['sponsor', 'selfpromo', 'interaction']; }
  function sbAuto() { return pbGet('deck_sb_mode', 'auto') !== 'manual'; }
  async function sbFetch(id) {
    if (SB.segs[id] || SB.loading[id] || !window.deck || !window.deck.fetchJson) return;
    SB.loading[id] = true;
    try {
      // Privacy: only the first 4 hex chars of the id's SHA-256 leave Deck.
      const dig = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
      const hex = Array.from(new Uint8Array(dig)).map(b => b.toString(16).padStart(2, '0')).join('');
      const r = await window.deck.fetchJson('https://sponsor.ajay.app/api/skipSegments/' + hex.slice(0, 4) + '?categories=' + encodeURIComponent(JSON.stringify(Object.keys(SB_CATS))));
      if (r && (r.ok || r.status === 404)) {
        const hit = Array.isArray(r.data) ? r.data.find(x => x && x.videoID === id) : null;
        SB.segs[id] = ((hit && hit.segments) || [])
          .filter(g => g && Array.isArray(g.segment) && (!g.actionType || g.actionType === 'skip') && g.segment[1] > g.segment[0])
          .map(g => ({ a: +g.segment[0], b: +g.segment[1], cat: g.category, uuid: g.UUID || (g.segment[0] + '-' + g.category) }));
      }
    } catch (e) {}
    delete SB.loading[id];
  }
  function sbActive(i) {
    const s = slots[i];
    if (!sbOn() || !s || !pbIsYT(i) || !s.parsed.id || pbLive(i)) return null;
    const segs = SB.segs[s.parsed.id];
    if (!segs) { sbFetch(s.parsed.id); return null; }
    const cats = sbCats();
    return segs.filter(g => cats.indexOf(g.cat) >= 0);
  }
  function sbSkip(i, g, auto) {
    const s = slots[i];
    if (!s) return;
    const key = s.parsed.id + '|' + g.uuid;
    SB.done[key] = Date.now();
    pbSeek(i, g.b + 0.05);
    const secs = Math.round(g.b - g.a);
    pbToast(i, (auto ? 'Skipped ' : '') + (SB_CATS[g.cat] || g.cat).toLowerCase() + ' · ' + secs + ' s', auto ? 'Undo' : null, () => { SB.allow[key] = true; pbSeek(i, g.a); });
  }
  function sbSkipNow(i) {
    const p = pbPos(i), list = sbActive(i);
    if (!p || !list) { pbFlash('No SponsorBlock segment here.'); return; }
    const g = list.find(x => p.t >= x.a - 0.5 && p.t < x.b);
    if (g) sbSkip(i, g, false); else pbFlash('No SponsorBlock segment at this point.');
  }
  setInterval(() => {
    try { SB.ticks = (SB.ticks | 0) + 1; } catch (e) {}
    for (let i = 0; i < layoutCount; i++) {
      const list = sbActive(i);
      if (!list || !list.length) { pbSbButton(i, null); continue; }
      const s = slots[i];
      if (s._pbSeekAt && Date.now() - s._pbSeekAt < 900) continue;
      const p = pbPos(i);
      if (!p || p.paused) continue;
      const g = list.find(x => p.t >= x.a && p.t < x.b - 0.4 && !SB.allow[s.parsed.id + '|' + x.uuid]);
      if (!g) { pbSbButton(i, null); continue; }
      const key = s.parsed.id + '|' + g.uuid;
      if (sbAuto()) { if (!SB.done[key] || Date.now() - SB.done[key] > 4000) sbSkip(i, g, true); }
      else pbSbButton(i, g);
    }
  }, 250);
  function pbSbButton(i, g) {
    const fr = pbFrameEl(i);
    if (!fr) return;
    let b = fr.querySelector('.pb-sbbtn');
    if (!g) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.className = 'pb-sbbtn';
      b.addEventListener('click', (e) => { e.stopPropagation(); const cur = b._g; if (cur) sbSkip(i, cur, false); b.remove(); });
      fr.appendChild(b);
    }
    b._g = g;
    b.textContent = 'Skip ' + (SB_CATS[g.cat] || g.cat).toLowerCase() + ' ▸';
  }
  function pbToast(i, text, action, fn) {
    const fr = pbFrameEl(i);
    if (!fr) return;
    let t = fr.querySelector('.pb-toast');
    if (!t) { t = document.createElement('div'); t.className = 'pb-toast'; fr.appendChild(t); }
    t.innerHTML = '<span></span>' + (action ? '<button type="button"></button>' : '');
    t.querySelector('span').textContent = text;
    if (action) {
      const b = t.querySelector('button');
      b.textContent = action;
      b.addEventListener('click', (e) => { e.stopPropagation(); t.classList.remove('show'); try { fn(); } catch (err) {} });
    }
    t.classList.add('show');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('show'), 5000);
  }

  // ——— 6. Quality ladder 1080 › 720 › 480 ———
  const QL = [1080, 720, 480];
  // Players whose quality Deck can steer: native HLS, YouTube embeds, the
  // Twitch player API (VODs). Live Twitch / Kick embeds have no such API.
  function qlCan(i) {
    const k = pbKind(i);
    if (k === 'youtube' || k === 'youtube-channel' || k === 'kick-vod' || k === 'twitch-vod') return true;
    const m = screens[i] && screens[i].querySelector('.nv-main');
    return !!(m && m._deckHls);
  }
  function qlReset(i) {
    const c = slots[i];
    if (!c) return;
    c._qlRung = 0; c._qCap = null;
    const mm = screens[i] && screens[i].querySelector('.nv-main');
    if (mm) __kickQualityPb(mm, c.quality && c.quality !== 'auto' && c.quality !== 'ladder' ? c.quality : 'auto');
    else { const f = pbYtFrame(i); if (f) pbYtCmd(f, 'setPlaybackQuality', ['default']); }
    qlBadge(i);
  }
  function qlOn(i) {
    const s = slots[i];
    if (!s || !qlCan(i)) return false;
    if (s.quality === 'ladder') return true;
    return (!s.quality || s.quality === 'auto') && pbGet('deck_qladder_default', '0') === '1';
  }
  function qlBadge(i) {
    const s = slots[i], el = document.getElementById('health' + i);
    if (!s || !el) return;
    const r = s._qlRung || 0;
    if (r > 0) {
      el.textContent = 'Q↓' + QL[r];   // "Q↓…" is left alone by the latency / watchdog painters
      el.className = 'health show warn';
      el.title = 'Quality ladder at ' + QL[r] + 'p (' + ({ pool: 'bandwidth guard', stutter: 'stalls', bw: 'slow connection' }[s._qCap] || 'bandwidth') + ') — steps back up when there is room';
    } else if (/^Q↓\d/.test(el.textContent || '')) setHealth(i, 'ok');
  }
  const __qBadgePb = deckQBadge;
  deckQBadge = function(i, on) {
    if (on && qlOn(i) && slots[i] && slots[i]._qlRung > 0) { qlBadge(i); return; }
    return __qBadgePb.apply(this, arguments);
  };
  function pbApplyHeight(i, h) {
    const s = slots[i];
    if (!s) return false;
    try {
      const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (m && m._deckHls) return deckApplyKickQuality(m, String(h));
      const f = pbYtFrame(i);
      if (f) { pbYtCmd(f, 'setPlaybackQuality', [ytQualityParam(String(h)) || 'default']); return true; }
      const tw = pbTwApi(i);
      if (tw && tw.getQualities) {
        const qs = tw.getQualities() || [];
        let best = null;
        qs.forEach(q => { const hh = parseInt(q.height || q.name, 10); if (hh && hh <= h && (!best || hh > best.h)) best = { h: hh, g: q.group }; });
        if (best) { tw.setQuality(best.g); return true; }
      }
    } catch (e) {}
    return false;
  }
  function qlSetRung(i, rung, reason) {
    const s = slots[i];
    if (!s) return;
    rung = Math.max(0, Math.min(QL.length - 1, rung));
    const was = s._qlRung || 0;
    s._qlRung = rung;
    s._qlAt = Date.now();
    s._qCap = rung > 0 ? (reason || s._qCap || 'pool') : null;
    s._qCapAt = Date.now();
    pbApplyHeight(i, QL[rung]);
    qlBadge(i);
    pbPaintPills(i);
    if (rung !== was) errorLine.textContent = 'Quality ladder: slot ' + (i + 1) + ' ' + (rung > was ? '↓' : '↑') + ' ' + QL[rung] + 'p' + (rung > was ? ' (' + ({ pool: 'bandwidth guard', stutter: 'stalls', bw: 'slow connection' }[reason] || reason) + ')' : '') + '.';
  }
  // A ladder slot's "ladder" quality means its current rung.
  const __kickQualityPb = deckApplyKickQuality;
  deckApplyKickQuality = function(v, q) {
    if (q === 'ladder') {
      const si = pbSlotOfEl(v);
      q = String(QL[(si >= 0 && slots[si] && slots[si]._qlRung) || 0]);
    }
    return __kickQualityPb.call(this, v, q);
  };
  const __degradePb = deckDegradeSlot;
  deckDegradeSlot = function(i, reason) {
    const s = slots[i];
    if (s && qlOn(i)) {
      const r = s._qlRung || 0;
      if (r >= QL.length - 1) return false;       // bottom rung: the guard pauses instead
      qlSetRung(i, r + 1, reason || 'pool');
      return true;
    }
    if (s && !s._qCap && ytnMediaOf(i)) {
      const m = ytnMediaOf(i);
      if (m._deckHls && __kickQualityPb(m, 480)) { s._qCap = reason || 'pool'; s._qCapAt = Date.now(); deckQBadge(i, true); return true; }
    }
    return __degradePb.apply(this, arguments);
  };
  const __undegradePb = deckUndegradeSlot;
  deckUndegradeSlot = function(i) {
    const s = slots[i];
    if (s && qlOn(i)) {
      if ((s._qlRung || 0) > 0 && Date.now() - (s._qlAt || 0) > 30000) qlSetRung(i, s._qlRung - 1, s._qCap);
      return;
    }
    if (s && ytnMediaOf(i)) { const m = ytnMediaOf(i); __kickQualityPb(m, s.quality && s.quality !== 'auto' ? s.quality : 'auto'); s._qCap = null; deckQBadge(i, false); return; }
    return __undegradePb.apply(this, arguments);
  };
  const __poolPb = deckPoolCandidates;
  deckPoolCandidates = function(except) {
    const out = __poolPb.apply(this, arguments);
    try {
      for (let i = layoutCount - 1; i >= 0; i--) {
        const s = slots[i];
        if (i === except || i === activeSlot || !s || s.bwPaused || !qlOn(i) || (s._qlRung || 0) >= QL.length - 1) continue;
        if (out.indexOf(i) < 0) out.push(i);
      }
    } catch (e) {}
    return out;
  };
  const __recoverPb = deckPoolRecover;
  deckPoolRecover = function() {
    try {
      const headroom = (appSettings.maxConcurrent || 4) - countLoaded();
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !qlOn(i) || !(s._qlRung > 0)) continue;
        const since = Date.now() - (s._qlAt || 0);
        if ((s._qCap === 'pool' && headroom > 0 && since > 30000) || (s._qCap !== 'pool' && since > 60000)) { qlSetRung(i, s._qlRung - 1, s._qCap); return; }
      }
    } catch (e) {}
    return __recoverPb.apply(this, arguments);
  };
  const __stallPb = deckAutoQStall;
  deckAutoQStall = function(i) {
    const s = slots[i];
    if (s && qlOn(i)) {
      if (Date.now() - (s._qlAt || 0) < 20000) return;
      if ((s._qlRung || 0) < QL.length - 1) qlSetRung(i, (s._qlRung || 0) + 1, 'stutter');
      return;
    }
    return __stallPb.apply(this, arguments);
  };
  // Every native player's mid-play stalls count (not only Kick's hls path).
  document.addEventListener('waiting', (e) => {
    try {
      const v = e.target;
      if (!v || !v.classList || !v.classList.contains('nv-main') || v.seeking || v.currentTime < 2) return;
      const si = pbSlotOfEl(v);
      if (si >= 0) deckAutoQStall(si);
    } catch (err) {}
  }, true);
  // Measured bandwidth (hls.js estimate) steps a ladder slot down or up.
  setInterval(() => {
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i];
      if (!s || !qlOn(i)) continue;
      const m = screens[i] && screens[i].querySelector('.nv-main');
      const h = m && m._deckHls;
      if (!h || !h.levels || !h.levels.length || !isFinite(h.bandwidthEstimate)) continue;
      const rateAt = (hh) => { let br = 0; h.levels.forEach(l => { if ((l.height || 0) <= hh) br = Math.max(br, l.bitrate || 0); }); return br; };
      const r = s._qlRung || 0;
      const since = Date.now() - (s._qlAt || 0);
      if (r < QL.length - 1 && rateAt(QL[r]) && h.bandwidthEstimate < rateAt(QL[r]) * 1.15 && since > 15000) qlSetRung(i, r + 1, 'bw');
      else if (r > 0 && s._qCap === 'bw' && since > 45000 && h.bandwidthEstimate > rateAt(QL[r - 1]) * 1.6) qlSetRung(i, r - 1, 'bw');
    }
  }, 5000);

  // ——— 7 + 8. Queue pre-buffer, gapless start, crossfade ———
  const PL = { rec: null };
  const XF = { on: null };
  const plHolder = document.createElement('div');
  plHolder.id = 'pbPreloadHolder';
  plHolder.setAttribute('aria-hidden', 'true');
  document.body.appendChild(plHolder);
  function plOn() { return pbGet('deck_preload_next', '1') === '1'; }
  function plLead() { return pbNum('deck_preload_lead', 30, 10, 120); }
  function xfSecs() { return pbNum('deck_xfade', 0, 0, 3); }
  function plSame(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    try { return deckCanonUrl(a) === deckCanonUrl(b); } catch (e) { return false; }
  }
  function plQueueSlot() {
    const cur = ytQueue[ytQueueIndex];
    if (!cur) return -1;
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i];
      if (!s) continue;
      if (plSame(s.url, cur.url) || (cur.blobUrl && s.parsed && s.parsed.blobUrl === cur.blobUrl) || (cur.id && s.parsed && s.parsed.id === cur.id)) return i;
    }
    return -1;
  }
  function plNext() { return (queueAutoplay && queueAutoplay.checked && ytQueue[ytQueueIndex + 1]) || null; }
  function plDrop() {
    const r = PL.rec;
    PL.rec = null;
    if (!r || !r.el) return;
    try {
      if (r.type === 'media') { try { if (r.el._deckHls) r.el._deckHls.destroy(); } catch (e) {} r.el._deckHls = null; r.el.pause(); r.el.removeAttribute('src'); try { r.el.load(); } catch (e) {} }
      r.el.remove();
    } catch (e) {}
  }
  function plMediaEl(isAudio) {
    const v = document.createElement(isAudio ? 'audio' : 'video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    v._pbPre = true;
    plHolder.appendChild(v);
    return v;
  }
  async function plStart(item, slot) {
    plDrop();
    const rec = { url: item.url, item, slot, type: null, el: null, ready: false, at: Date.now() };
    PL.rec = rec;
    const alive = () => PL.rec === rec;
    let rs = null;
    try { rs = getResume(item.url); } catch (e) {}
    const start = rs && rs.t > 10 ? Math.max(0, rs.t - 2) : 0;
    const withHls = (hls) => {
      if (!alive() || !hls) return;
      const v = plMediaEl(false);
      rec.type = 'media'; rec.el = v; rec.hls = hls;
      try {
        if (window.Hls && Hls.isSupported()) {
          const h = new Hls({ enableWorker: true, backBufferLength: 30, startPosition: start > 0 ? start : -1 });
          h.on(Hls.Events.ERROR, (_e, d) => { if (d && d.fatal && PL.rec === rec) plDrop(); });
          h.loadSource(hls); h.attachMedia(v);
          v._deckHls = h;
        } else { v.src = hls; if (start) v.addEventListener('loadedmetadata', () => { try { v.currentTime = start; } catch (e) {} }, { once: true }); }
      } catch (e) { plDrop(); return; }
      v.addEventListener('canplay', () => { rec.ready = true; }, { once: true });
    };
    try {
      if (item.blobUrl || String(item.kind || '').indexOf('local') === 0) {
        const src = item.blobUrl || item.url;
        const isVideo = item.kind === 'local-video' || /\.(mp4|webm|mkv|mov|m4v)$/i.test(item.label || '');
        if (!isVideo) { rec.type = 'none'; return; }
        const v = plMediaEl(false);
        rec.type = 'media'; rec.el = v; rec.src = src;
        v.src = src;
        if (start) v.addEventListener('loadedmetadata', () => { try { v.currentTime = start; } catch (e) {} }, { once: true });
        v.addEventListener('canplay', () => { rec.ready = true; }, { once: true });
        try { v.load(); } catch (e) {}
        return;
      }
      const p = parseUrl(item.url);
      if (!p) { rec.type = 'none'; return; }
      if (p.kind === 'kick-vod' && p.video) { const hit = await resolveKickHls(p.video, item.url, p.channel); withHls(hit && hit.hls); return; }
      if (p.kind === 'twitch-vod' && p.video && twitchClientId()) { const hit = await resolveTwitchHls(p.video); withHls(hit && hit.hls); return; }
      if (p.kind === 'youtube' && p.id) {
        if (ytnMode() !== 'off' || YTN.slotPref[slot] === 'native') {
          const hit = await ytnResolve(p.id);
          if (!alive()) return;
          if (hit && ytnWanted(slot, hit.live)) { YTN.want[p.id] = true; withHls(hit.hls); return; }
        }
        if (!alive()) return;
        const f = document.createElement('iframe');
        f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write';
        f.allowFullscreen = true;
        f.src = 'https://www.youtube.com/embed/' + encodeURIComponent(p.id) + '?autoplay=1&mute=1&rel=0&enablejsapi=1&origin=' +
          encodeURIComponent(location.origin || 'http://127.0.0.1') + (start ? '&start=' + Math.floor(start) : '');
        f._pbKeep = true;
        rec.type = 'yt'; rec.el = f; rec.id = p.id; rec.start = start;
        f.addEventListener('load', () => {
          [300, 1500, 4000].forEach(ms => setTimeout(() => {
            try { if (PL.rec !== rec) return; f.contentWindow.postMessage(JSON.stringify({ event: 'listening', channel: 'deck-pre' }), '*'); pbYtCmd(f, 'addEventListener', ['onStateChange']); } catch (e) {}
          }, ms));
        });
        plHolder.appendChild(f);
        return;
      }
      rec.type = 'none';
    } catch (e) { if (alive()) plDrop(); }
  }
  // Pre-buffer iframe: once it has started (muted), hold it at its start
  // point until it is needed — buffered and ready.
  function plYtMessage(d) {
    const rec = PL.rec;
    if (!rec) return;
    if (d.event === 'onError') { if (!rec.xf) plDrop(); return; }
    const st = d.event === 'onStateChange' && typeof d.info === 'number' ? d.info : (d.info && typeof d.info === 'object' ? d.info.playerState : null);
    if (typeof st === 'number') rec.ystate = st;
    if (d.info && typeof d.info === 'object' && typeof d.info.currentTime === 'number') { rec.yt = d.info.currentTime; rec.ytAt = Date.now(); }
    if (st === 1 && !rec.ready && !rec.live) {
      rec.ready = true;
      if (!rec.xf) { pbYtCmd(rec.el, 'pauseVideo'); pbYtCmd(rec.el, 'seekTo', [rec.start || 0, true]); }
    }
  }
  function plTakeMedia(hls, src) {
    const r = PL.rec;
    if (!r || r.type !== 'media' || !r.el) return null;
    if (!((hls && r.hls === hls) || (src && r.src === src))) return null;
    PL.rec = null;
    return r.el;
  }
  function plTakeYt(id) {
    const r = PL.rec;
    if (!r || r.type !== 'yt' || r.id !== id || !r.el) return null;
    PL.rec = null;
    r.el.removeAttribute('style');
    r.el._pbTaken = { xf: !!r.xf, state: r.ystate, t: r.yt, at: r.ytAt };
    return r.el;
  }
  // Native players adopt a matching pre-buffered element.
  const __buildNativePb = deckBuildNativePlayer;
  deckBuildNativePlayer = function(opts) {
    try {
      if (opts && !opts.video) {
        const pre = plTakeMedia(opts.hlsUrl, opts.src);
        if (pre) opts = Object.assign({}, opts, { video: pre });
      }
    } catch (e) {}
    return __buildNativePb.call(this, opts);
  };
  // Slots move a pre-buffered iframe in with moveBefore(), which keeps it
  // loaded (a plain append would reload it from scratch).
  screens.forEach((sc) => {
    if (!sc || sc._pbAppend) return;
    sc._pbAppend = true;
    const nativeAppend = sc.appendChild;
    sc.appendChild = function(n) {
      if (n && n._pbKeep && n.isConnected && typeof this.moveBefore === 'function') {
        try { this.moveBefore(n, null); return n; } catch (e) {}
      }
      return nativeAppend.call(this, n);
    };
  });
  // Local videos from the queue: adopt the pre-buffer, and advance at the end.
  const __pqiPb = playQueueIndex;
  playQueueIndex = function(idx) {
    const item = ytQueue[idx];
    const r = __pqiPb.apply(this, arguments);
    try {
      if (item && (item.blobUrl || String(item.kind || '').indexOf('local') === 0)) {
        const slot = activeSlot;
        const nv = screens[slot] && screens[slot].querySelector('video');
        const pre = nv ? plTakeMedia(null, item.blobUrl || item.url) : null;
        let v = nv;
        if (nv && pre) {
          pre.controls = true;
          pre.style.cssText = nv.style.cssText;
          try { deckTeardownSlotAudio(slot); } catch (e) {}
          nv.replaceWith(pre);
          try { nv.pause(); nv.removeAttribute('src'); nv.load(); } catch (e) {}
          pre.muted = false;
          pre.playbackRate = slotSpeed(slot);
          const pr = pre.play(); if (pr && pr.catch) pr.catch(() => {});
          try { if (typeof wdAttach === 'function') wdAttach(slot, pre); } catch (e) {}
          try { deckAttachSlotAudio(slot); } catch (e) {}
          v = pre;
        }
        if (v && !v._pbEnd) {
          v._pbEnd = true;
          v.addEventListener('ended', () => {
            try { if (slots[slot] && plSame(slots[slot].url, item.url) && plNext()) playQueueIndex(ytQueueIndex + 1); } catch (e) {}
          });
        }
      }
    } catch (e) {}
    return r;
  };
  function pbSlotVol(i) {
    try {
      const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
      const v = sl ? parseInt(sl.value, 10) : NaN;
      if (isFinite(v)) return Math.max(0, Math.min(100, v));
    } catch (e) {}
    const s = slots[i];
    return s && typeof s.volume === 'number' ? s.volume : 100;
  }
  // Crossfade: the outgoing slot fades through the focus scale (native audio
  // graph) or YouTube's volume; the pre-buffer plays alongside, fading in.
  const __focusScalePb = deckFocusScale;
  deckFocusScale = function(i) { const f = PB.fade[i]; return __focusScalePb.apply(this, arguments) * (f == null ? 1 : f); };
  function xfSetOut(i, f) {
    PB.fade[i] = f;
    try {
      if (deckAudioNodes && deckAudioNodes[i]) { deckApplySlotAudio(i); return; }
      const fr = pbYtFrame(i);
      if (fr) { pbYtCmd(fr, 'setVolume', [Math.round(pbSlotVol(i) * __focusScalePb(i) * f)]); return; }
      const tw = pbTwApi(i);
      if (tw) tw.setVolume(Math.max(0, Math.min(1, pbSlotVol(i) / 100 * f)));
    } catch (e) {}
  }
  function xfSetIn(rec, f, muted, vol) {
    try {
      if (rec.type === 'media') { rec.el.muted = muted; rec.el.volume = Math.max(0, Math.min(1, f * Math.pow(vol / 100, 2))); }
      else if (rec.type === 'yt') pbYtCmd(rec.el, 'setVolume', [Math.round(f * vol)]);
    } catch (e) {}
  }
  function xfStart(i) {
    const rec = PL.rec;
    const s = slots[i];
    if (!rec || !s || XF.on) return;
    const dur = xfSecs() * 1000;
    const muted = effectiveMuted(i);
    const vol = pbSlotVol(i);
    rec.xf = true;
    const x = { slot: i, url: s.url, rec, t0: performance.now(), dur, timer: 0 };
    XF.on = x;
    try {
      if (rec.type === 'media') { xfSetIn(rec, 0, muted, vol); const pr = rec.el.play(); if (pr && pr.catch) pr.catch(() => {}); }
      else if (rec.type === 'yt') { pbYtCmd(rec.el, 'setVolume', [0]); if (!muted) pbYtCmd(rec.el, 'unMute'); pbYtCmd(rec.el, 'playVideo'); }
    } catch (e) {}
    x.timer = setInterval(() => {
      const k = Math.max(0, Math.min(1, (performance.now() - x.t0) / Math.max(1, dur)));
      if (!slots[i] || !plSame(slots[i].url, x.url)) { xfEnd(x, false); return; }
      xfSetOut(i, Math.cos(k * Math.PI / 2));
      xfSetIn(rec, Math.sin(k * Math.PI / 2), muted, vol);
      const p = pbPos(i);
      const rem = p && p.dur ? (p.dur - p.t) / (p.rate || 1) : 0;
      if (k >= 1 || rem <= 0.25) xfEnd(x, true);
    }, 50);
  }
  function xfEnd(x, advance) {
    clearInterval(x.timer);
    if (XF.on === x) XF.on = null;
    const i = x.slot;
    const restore = () => { PB.fade[i] = 1; try { if (deckAudioNodes && deckAudioNodes[i]) deckApplySlotAudio(i); } catch (e) {} };
    if (advance && slots[i] && plSame(slots[i].url, x.url) && plNext()) {
      if (activeSlot !== i) setActiveSlot(i);
      playQueueIndex(ytQueueIndex + 1);
      // The next item may still be opening: keep the old one silent until
      // the load hook resets the fade; never leave the pre-buffer playing.
      setTimeout(() => { if (PB.fade[i] !== 1) restore(); if (PL.rec === x.rec) plDrop(); }, 8000);
      return;
    }
    restore();
    if (PL.rec === x.rec) plDrop();
  }
  setInterval(() => {
    try {
      const qs = plQueueSlot(), next = plNext();
      if (!plOn() || qs < 0 || !next) { if (PL.rec && !XF.on) plDrop(); return; }
      // Metered connections: pre-buffering is paused (life pack setting).
      if (window.__deckNoPreload && window.__deckNoPreload()) { if (PL.rec && !XF.on) plDrop(); return; }
      const p = pbPos(qs);
      if (!p || !p.dur) return;
      const rem = (p.dur - p.t) / (p.rate || 1);
      if (rem <= Math.max(plLead(), xfSecs() + 8) && (!PL.rec || !plSame(PL.rec.url, next.url))) plStart(next, qs);
      const xf = xfSecs();
      if (xf > 0 && !XF.on && PL.rec && PL.rec.ready && plSame(PL.rec.url, next.url) && !p.paused && rem <= xf && rem > 0.3) xfStart(qs);
    } catch (e) {}
  }, 250);

  // ——— Load hook: per-video state for all of the above ———
  const __loadUrlPb = loadUrl;
  loadUrl = async function(raw, targetSlot) {
    const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
    try {
      const p = parseUrl(raw);
      if (p && p.kind === 'youtube' && p.id && YTN.slotPref[slot] !== 'embed' && (ytnMode() !== 'off' || YTN.slotPref[slot] === 'native')) {
        let hit = ytnFresh(p.id);
        if (!hit && !(YTN.fail[p.id] && Date.now() - YTN.fail[p.id].at < 30 * 60 * 1000)) {
          const msg = 'Checking for a native YouTube stream…';
          errorLine.textContent = msg;
          hit = await Promise.race([ytnResolve(p.id), new Promise(r => setTimeout(() => r(null), 4000))]);
          if (errorLine.textContent === msg) errorLine.textContent = '';
        }
        YTN.want[p.id] = !!(hit && ytnWanted(slot, hit.live));
      }
    } catch (e) {}
    const out = await __loadUrlPb.apply(this, arguments);
    try {
      let si = slot;
      if (!slots[si] || slots[si].url !== raw) si = slots.findIndex(x => x && x.url === raw);
      const s = si >= 0 ? slots[si] : null;
      if (s) {
        PB.fade[si] = 1;
        delete PB.yt[si];
        if (PB.sil[si]) PB.sil[si] = { quiet: 0, fast: false, saved: 0 };
        s._qlRung = 0;
        abRestore(si);
        const mm = pbMedia(si);
        if (mm && mm._pbPre) {
          // An adopted pre-buffer: route it through the slot's audio graph.
          mm._pbPre = false;
          try { deckAttachSlotAudio(si); } catch (e) {}
          if (!(deckAudioNodes && deckAudioNodes[si])) { mm.muted = effectiveMuted(si); mm.volume = 1; }
          try { mm.playbackRate = slotSpeed(si); } catch (e) {}
        }
        spdLateApply(si, s.url);
        if (ytnMediaOf(si)) {
          try { deckAttachSlotAudio(si); } catch (e) {}
          applySlotSpeed(si);
          if (!pbGet('deck_ytn_told', '')) { pbPut('deck_ytn_told', '1'); setTimeout(() => { errorLine.textContent = 'YouTube is playing in Deck’s native player — ⚙ ▸ Player switches back to the embed.'; }, 1200); }
        }
        const f = screens[si] && screens[si].querySelector('iframe');
        if (f && f._pbTaken) {
          // A pre-buffered YouTube player just moved in: wake it up.
          const tk = f._pbTaken;
          const wasXf = tk.xf;
          delete f._pbTaken;
          // YouTube reports state changes only: carry over what it last said.
          PB.yt[si] = { state: wasXf ? 1 : tk.state, t: tk.t, at: tk.at };
          f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: si, channel: 'deck' }), '*');
          pbYtCmd(f, 'addEventListener', ['onStateChange']);
          if (!effectiveMuted(si)) pbYtCmd(f, 'unMute');
          pbYtCmd(f, 'setVolume', [Math.round(pbSlotVol(si) * deckFocusScale(si))]);
          if (!wasXf) pbYtCmd(f, 'playVideo');
          applySlotSpeed(si);
        }
        if (qlOn(si) && s.quality === 'ladder') setTimeout(() => { try { if (slots[si] === s) pbApplyHeight(si, QL[s._qlRung || 0]); } catch (e) {} }, 2500);
        pbPaintPills(si);
      }
    } catch (e) {}
    return out;
  };

  // ——— 9. Playback stats overlay (Alt+I) ———
  function pbStatsToggle(force) {
    PB.stats = force == null ? !PB.stats : !!force;
    document.body.classList.toggle('pb-stats-on', PB.stats);
    if (!PB.stats) document.querySelectorAll('.pb-stats').forEach(el => el.remove());
    else pbStatsPaint();
    pbFlash('Playback stats ' + (PB.stats ? 'on (Alt+I hides)' : 'off') + '.');
  }
  function pbBufAhead(m) {
    try {
      const b = m.buffered, t = m.currentTime;
      for (let k = 0; k < b.length; k++) if (b.start(k) <= t + 0.2 && b.end(k) >= t) return b.end(k) - t;
    } catch (e) {}
    return 0;
  }
  function pbStatsLines(i) {
    const s = slots[i];
    if (!s) return null;
    const L = [];
    const k = pbKind(i);
    const m = pbMedia(i);
    const plat = { youtube: 'YouTube', 'youtube-channel': 'YouTube', twitch: 'Twitch', 'twitch-vod': 'Twitch VOD', 'twitch-clip': 'Twitch clip', kick: 'Kick', 'kick-vod': 'Kick VOD' }[k] || (k.indexOf('local') === 0 ? 'Local file' : k || '?');
    const live = pbLive(i);
    const vol = pbSlotVol(i);
    const muted = effectiveMuted(i);
    if (m) {
      const h = m._deckHls;
      L.push(['Player', plat + ' · native ' + (h ? 'HLS' : 'file') + (live ? ' · live' : '')]);
      if (m.tagName === 'VIDEO') L.push(['Video', (m.videoWidth ? m.videoWidth + '×' + m.videoHeight : '—') + (m._pbFps ? ' @ ' + (Math.round(m._pbFps * 100) / 100) + ' fps' : '')]);
      if (h && h.levels && h.levels.length) {
        const lv = h.levels[h.currentLevel >= 0 ? h.currentLevel : (h.loadLevel >= 0 ? h.loadLevel : 0)];
        L.push(['Level', (lv ? (lv.height || '?') + 'p · ' + Math.round((lv.bitrate || 0) / 1000) + ' kb/s' : '—') + (h.autoLevelEnabled ? ' (auto)' : '') + (isFinite(h.bandwidthEstimate) ? ' · net ≈ ' + (h.bandwidthEstimate / 1e6).toFixed(1) + ' Mb/s' : '')]);
      }
      try {
        const q = m.getVideoPlaybackQuality && m.getVideoPlaybackQuality();
        if (q) L.push(['Dropped', q.droppedVideoFrames + ' / ' + q.totalVideoFrames + (q.totalVideoFrames ? ' (' + (q.droppedVideoFrames / q.totalVideoFrames * 100).toFixed(1) + '%)' : '')]);
      } catch (e) {}
      L.push(['Buffered', '+' + pbBufAhead(m).toFixed(1) + ' s']);
      L.push(['Speed', (m.playbackRate || 1).toFixed(2) + '×' + (PB.sil[i] && PB.sil[i].fast ? ' (skipping silence)' : '')]);
      if (live) {
        let lat = null;
        try { if (h && isFinite(h.latency) && h.latency > 0) lat = h.latency; else if (h && isFinite(h.liveSyncPosition)) lat = h.liveSyncPosition - m.currentTime; } catch (e) {}
        L.push(['Latency', lat != null ? lat.toFixed(1) + ' s behind live' : '—']);
      }
    } else if (pbYtFrame(i)) {
      const y = PB.yt[i] || {};
      L.push(['Player', 'YouTube embed' + (live ? ' · live' : '')]);
      const qn = { hd2160: '2160p', hd1440: '1440p', hd1080: '1080p', hd720: '720p', large: '480p', medium: '360p', small: '240p', tiny: '144p' }[y.quality] || y.quality;
      L.push(['Video', qn || '—']);
      const p = pbPos(i);
      if (p && p.dur && typeof y.loaded === 'number') L.push(['Buffered', '+' + Math.max(0, y.loaded * p.dur - p.t).toFixed(1) + ' s']);
      L.push(['Speed', ((y.rate || slotSpeed(i)) || 1).toFixed(2) + '×']);
      L.push(['Dropped', 'n/a (embed)']);
      if (live) L.push(['Latency', 'n/a (embed)']);
    } else if (pbTwApi(i)) {
      const tw = pbTwApi(i);
      L.push(['Player', 'Twitch player API']);
      try {
        const st = tw.getPlaybackStats && tw.getPlaybackStats();
        if (st) {
          L.push(['Video', (st.videoResolution || '—') + (st.fps ? ' @ ' + st.fps + ' fps' : '')]);
          if (st.skippedFrames != null) L.push(['Dropped', String(st.skippedFrames)]);
          if (st.bufferSize != null) L.push(['Buffered', '+' + (+st.bufferSize).toFixed(1) + ' s']);
          if (st.hlsLatencyBroadcaster != null) L.push(['Latency', (+st.hlsLatencyBroadcaster).toFixed(1) + ' s']);
        } else L.push(['Video', tw.getQuality ? tw.getQuality() : '—']);
      } catch (e) {}
    } else {
      L.push(['Player', plat + ' embed' + (live ? ' · live' : '')]);
      L.push(['Video', 'n/a (the embed exposes no stats)']);
    }
    L.push(['Volume', muted ? 'muted' : vol + '%' + (deckAudioNodes && deckAudioNodes[i] ? ' · Deck mixer' : '')]);
    const p = pbPos(i);
    if (p && !live) L.push(['Position', fmtTime(p.t) + (p.dur ? ' / ' + fmtTime(p.dur) : '')]);
    const extra = [];
    if (s._ab && s._ab.b != null) extra.push('loop ' + fmtTime(s._ab.a) + '–' + fmtTime(s._ab.b));
    if (qlOn(i)) extra.push('ladder ' + QL[s._qlRung || 0] + 'p');
    if (PB.sil[i] && PB.sil[i].saved > 1) extra.push('silence saved ' + Math.round(PB.sil[i].saved) + ' s');
    try { const sb = sbActive(i); if (sb && sb.length) extra.push(sb.length + ' SponsorBlock segment' + (sb.length === 1 ? '' : 's')); } catch (e) {}
    if (extra.length) L.push(['Extras', extra.join(' · ')]);
    return L;
  }
  function pbStatsPaint() {
    if (!PB.stats) return;
    for (let i = 0; i < MAX_SLOTS; i++) {
      const fr = pbFrameEl(i);
      if (!fr) continue;
      let box = fr.querySelector('.pb-stats');
      const L = i < layoutCount ? pbStatsLines(i) : null;
      if (!L) { if (box) box.remove(); continue; }
      if (!box) { box = document.createElement('div'); box.className = 'pb-stats'; fr.appendChild(box); }
      box.innerHTML = '<div class="pb-stats-h">Slot ' + (i + 1) + '</div>' + L.map(([a, b]) => '<div><span>' + escHtml(a) + '</span><b>' + escHtml(String(b)) + '</b></div>').join('');
    }
  }
  setInterval(pbStatsPaint, 1000);

  // ——— Slot chrome: pills + loop / segment marks on the native seek bar ———
  function pbPaintPills(i) {
    try {
      const fr = pbFrameEl(i);
      if (!fr) return;
      const s = slots[i];
      const bits = [];
      if (s) {
        if (s._ab && s._ab.b != null) bits.push('<span class="pb-pill ab" title="A-B loop — Shift+O clears">A-B ' + fmtTime(s._ab.a) + '–' + fmtTime(s._ab.b) + '</span>');
        if (PB.sil[i] && PB.sil[i].fast) bits.push('<span class="pb-pill sil" title="Speeding through silence">⏩ silence</span>');
        if (ytnMediaOf(i)) bits.push('<span class="pb-pill ytn" title="YouTube in Deck’s native player (⚙ ▸ Player)">native</span>');
        if (s._drops) bits.push('<span class="pb-pill drops" title="Twitch Drops are enabled on this stream' + (s._dropsGame ? ' (' + String(s._dropsGame).replace(/[<>&"]/g, '') + ')' : '') + '">🎁 Drops</span>');
        if (qlOn(i)) bits.push('<span class="pb-pill ql" title="Quality ladder 1080 › 720 › 480">' + QL[s._qlRung || 0] + 'p ladder</span>');
      }
      let box = fr.querySelector('.pb-pills');
      if (!bits.length) { if (box) box.remove(); return; }
      if (!box) { box = document.createElement('div'); box.className = 'pb-pills'; fr.appendChild(box); }
      const html = bits.join('');
      if (box._html !== html) { box._html = html; box.innerHTML = html; }
    } catch (e) {}
  }
  function pbPaintBar(i) {
    try {
      const s = slots[i];
      const track = screens[i] && screens[i].querySelector('.nv-wrap .nv-track');
      const m = pbMedia(i);
      if (!track || !m || !(m.duration > 0) || !isFinite(m.duration)) return;
      const dur = m.duration;
      const marks = [];
      if (s && s._ab && s._ab.b != null) marks.push({ cls: 'pb-mark ab', a: s._ab.a, b: s._ab.b, tip: 'A-B loop' });
      try { (sbActive(i) || []).forEach(g => marks.push({ cls: 'pb-mark sb', a: g.a, b: g.b, tip: SB_CATS[g.cat] || g.cat })); } catch (e) {}
      const key = marks.map(x => x.cls + x.a + '-' + x.b).join('|') + '|' + Math.round(dur);
      if (track._pbKey === key) return;
      track._pbKey = key;
      track.querySelectorAll('.pb-mark').forEach(el => el.remove());
      marks.forEach(x => {
        const d = document.createElement('div');
        d.className = x.cls;
        d.title = x.tip + ' ' + fmtTime(x.a) + '–' + fmtTime(x.b);
        d.style.left = Math.max(0, x.a / dur * 100) + '%';
        d.style.width = Math.max(0.3, (Math.min(dur, x.b) - x.a) / dur * 100) + '%';
        track.appendChild(d);
      });
    } catch (e) {}
  }
  setInterval(() => { for (let i = 0; i < layoutCount; i++) { pbPaintBar(i); pbPaintPills(i); } }, 1000);

  // ——— Shortcuts ———
  (function() {
    try {
      [
        { id: 'loop-in', label: 'A-B loop: set start (A) at the current position', def: 'i' },
        { id: 'loop-out', label: 'A-B loop: set end (B) and loop', def: 'o' },
        { id: 'loop-clear', label: 'A-B loop: clear', def: 'shift+o' },
        { id: 'stats-overlay', label: 'Playback stats overlay (every slot)', def: 'alt+i' },
        { id: 'speed-fine-up', label: 'Speed +fine step (active slot)', def: '' },
        { id: 'speed-fine-down', label: 'Speed −fine step (active slot)', def: '' },
        { id: 'sponsor-skip', label: 'Skip the SponsorBlock segment now (active slot)', def: '' },
        { id: 'native-player', label: 'YouTube: native player ⇄ embed (active slot)', def: '' },
        { id: 'skip-silence', label: 'Skip silence on / off', def: '' }
      ].forEach(d => { if (!DECK_SC.defs.some(x => x.id === d.id)) DECK_SC.defs.push(d); });
      const lab = (id, t) => { const d = DECK_SC.defs.find(x => x.id === id); if (d) d.label = t; };
      lab('speed-down', 'Slower playback (active slot) — on a paused native player: 1 frame back');
      lab('speed-up', 'Faster playback (active slot) — on a paused native player: 1 frame forward');
      lab('frame-back', 'Step back 1 frame (any VOD — embeds seek one frame)');
      lab('frame-fwd', 'Step forward 1 frame (any VOD — embeds seek one frame)');
      deckRebuildShortcutIndex();
      try { deckRenderShortcutList(); } catch (e) {}
    } catch (e) {}
  })();
  const __runActionPb = deckRunAction;
  deckRunAction = function(id) {
    try {
      switch (id) {
        case 'speed-down': case 'speed-up': {
          const m = pbMedia(activeSlot);
          if (m && m.tagName === 'VIDEO' && m.paused && slots[activeSlot]) { pbStepFrame(activeSlot, id === 'speed-up' ? 1 : -1); return true; }
          break;
        }
        case 'loop-in': abSetIn(activeSlot); return true;
        case 'loop-out': abSetOut(activeSlot); return true;
        case 'loop-clear': abClear(activeSlot); return true;
        case 'stats-overlay': pbStatsToggle(); return true;
        case 'speed-fine-up': spdNudge(activeSlot, spdWheelStep()); return true;
        case 'speed-fine-down': spdNudge(activeSlot, -spdWheelStep()); return true;
        case 'sponsor-skip': sbSkipNow(activeSlot); return true;
        case 'native-player': ytnToggleSlot(activeSlot); return true;
        case 'skip-silence': { const on = !silOn(); pbPut('deck_skip_silence', on ? '1' : '0'); pbSettingsFill(); pbFlash('Skip silence ' + (on ? 'on' : 'off') + '.'); return true; }
      }
    } catch (e) {}
    return __runActionPb.apply(this, arguments);
  };
  try {
    [
      { label: 'Playback stats overlay (Alt+I)', run: () => pbStatsToggle(), hay: 'stats dropped frames buffer resolution latency info' },
      { label: 'A-B loop: clear on the active slot', run: () => abClear(activeSlot), hay: 'loop repeat section ab' },
      { label: 'YouTube: native player ⇄ embed (active slot)', run: () => ytnToggleSlot(activeSlot), hay: 'hls direct native youtube player' },
      { label: 'Skip silence on / off', run: () => deckRunAction('skip-silence'), hay: 'silence skip speed' },
      { label: 'SponsorBlock: skip segment now', run: () => sbSkipNow(activeSlot), hay: 'sponsor skip sponsorblock' }
    ].forEach(x => deckPaletteExtra.push(x));
  } catch (e) {}

  // ——— Slot ⚙ popup: speed defaults, player, loop, ladder ———
  try {
    const __openSlotPopupPb = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __openSlotPopupPb.apply(this, arguments);
      try {
        const pop = slotPopupEl, s = slots[i];
        if (!pop || !s || !s.parsed || slotPopupSlot !== i) return r;
        const rowOf = (label) => [...pop.querySelectorAll('.slot-popup-row')].find(x => (x.firstElementChild && x.firstElementChild.textContent.trim()) === label);
        const mkRow = (label, after) => {
          const row = document.createElement('div');
          row.className = 'slot-popup-row pb-row';
          row.innerHTML = '<span></span><span class="slot-popup-opts"></span>';
          row.firstElementChild.textContent = label;
          if (after) after.insertAdjacentElement('afterend', row); else pop.appendChild(row);
          return row;
        };
        const btn = (row, text, on, fn, tip) => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = text;
          if (on) b.classList.add('on');
          if (tip) b.title = tip;
          b.addEventListener('click', (e) => { e.stopPropagation(); try { fn(); } catch (err) {} openSlotPopupRefresh(i); });
          row.lastElementChild.appendChild(b);
          return b;
        };
        // Quality: ladder option.
        const qRow = rowOf('Quality');
        if (qRow && !qRow.querySelector('[data-pbq]')) {
          if (qlCan(i)) {
            const b = btn(qRow, '1080›720›480', s.quality === 'ladder', () => {
              const c = slots[i];
              if (!c) return;
              if (c.quality === 'ladder') { c.quality = 'auto'; qlReset(i); errorLine.textContent = 'Quality: auto.'; }
              else { c.quality = 'ladder'; c._qlRung = 0; c._qCap = null; pbApplyHeight(i, 1080); qlBadge(i); errorLine.textContent = 'Quality ladder on slot ' + (i + 1) + ': 1080p, stepping to 720 / 480 when bandwidth runs short.'; }
              try { imemCapture(i, true); } catch (err) {}
              pbPaintPills(i);
            }, 'Auto quality ladder: starts at 1080p, steps down under bandwidth pressure / stalls, back up when there is room');
            b.setAttribute('data-pbq', '1');
          }
        }
        // Speed defaults.
        const spdAnchor = pop.querySelector('.dk-speeds-row') || rowOf('Speed');
        if (spdAnchor && spdApplies(i)) {
          const o = spdAll(), ch = spdChan(i), pl = spdPlat(i);
          const cur = slotSpeed(i);
          const row = mkRow('Default', spdAnchor);
          const chV = ch && o.chan[ch.key] ? o.chan[ch.key].v : null;
          const plV = pl && isFinite(o.plat[pl]) ? o.plat[pl] : null;
          if (ch) btn(row, (chV != null ? 'Channel ' + chV + '×' : 'Channel = ' + cur.toFixed(2) + '×'), chV != null, () => spdSetChan(i, chV != null && Math.abs(chV - slotSpeed(i)) < 0.001 ? null : slotSpeed(i)), chV != null ? 'Default for ' + ch.name + ' — click to ' + (Math.abs(chV - cur) < 0.001 ? 'forget it' : 'set it to ' + cur.toFixed(2) + '×') : 'Open every video from ' + ch.name + ' at ' + cur.toFixed(2) + '×');
          if (pl) btn(row, (plV != null ? SPD_PLAT_NAME[pl] + ' ' + plV + '×' : 'All ' + SPD_PLAT_NAME[pl]), plV != null, () => spdSetPlat(i, plV != null && Math.abs(plV - slotSpeed(i)) < 0.001 ? null : slotSpeed(i)), plV != null ? 'Default for ' + SPD_PLAT_NAME[pl] + ' — click to ' + (Math.abs(plV - cur) < 0.001 ? 'forget it' : 'set it to ' + cur.toFixed(2) + '×') : 'Open everything on ' + SPD_PLAT_NAME[pl] + ' at ' + cur.toFixed(2) + '×');
          const note = document.createElement('div');
          note.className = 'slot-popup-note pb-note';
          const d = spdDefault(i);
          note.textContent = typeof s.speed === 'number'
            ? 'This ' + (pbIsYT(i) ? 'video' : 'VOD') + ' remembers ' + s.speed.toFixed(2) + '× (wins over defaults). Shift+wheel on the slot: fine steps.'
            : (d ? 'Now ' + d.v.toFixed(2) + '× from the ' + (d.src === 'channel' ? d.name + ' channel' : d.name) + ' default.' : 'Now the global default (Settings ▸ Playback speed).') + ' Shift+wheel on the slot: fine steps.';
          row.insertAdjacentElement('afterend', note);
        }
        // YouTube: embed / native.
        if (pbIsYT(i) && s.parsed.id) {
          const nat = !!ytnMediaOf(i);
          const row = mkRow('Player', rowOf('Captions') || rowOf('Quality'));
          btn(row, 'YouTube', !nat, () => { if (nat) ytnToggleSlot(i); }, 'YouTube’s own embedded player');
          btn(row, 'Native', nat, () => { if (!nat) ytnToggleSlot(i); }, 'Deck’s player on YouTube’s HLS stream (when YouTube offers one): real speed, volume, EQ, seek preview');
          const bad = YTN.fail[s.parsed.id];
          if (!nat && bad) { const n = document.createElement('div'); n.className = 'slot-popup-note pb-note'; n.textContent = 'Native stream unavailable: ' + bad.why + '.'; row.insertAdjacentElement('afterend', n); }
        }
        // A-B loop.
        if (!pbLive(i) && (pbMedia(i) || pbYtFrame(i) || pbTwApi(i) || pbYtPage(i))) {
          const row = mkRow('Loop', rowOf('Up-next') || rowOf('Speed'));
          const ab = s._ab;
          btn(row, 'A (I)' + (ab && ab.a != null ? ' ' + fmtTime(ab.a) : ''), !!(ab && ab.a != null), () => abSetIn(i), 'Loop start at the current position');
          btn(row, 'B (O)' + (ab && ab.b != null ? ' ' + fmtTime(ab.b) : ''), !!(ab && ab.on), () => abSetOut(i), 'Loop end at the current position — starts looping');
          if (ab) btn(row, '×', false, () => abClear(i), 'Clear the loop (Shift+O)');
        }
        const pr = pop.getBoundingClientRect();
        if (pr.bottom > innerHeight - 8) pop.style.top = Math.max(8, innerHeight - pr.height - 8) + 'px';
      } catch (e) {}
      return r;
    };
  } catch (e) {}

  // ——— Settings ———
  function spdPaintSettings() {
    const el = document.getElementById('pbChanSpeedCount');
    if (!el) return;
    const o = spdAll();
    const n = Object.keys(o.chan).length;
    el.textContent = n ? n + ' channel' + (n === 1 ? '' : 's') + ' with their own speed: ' + Object.keys(o.chan).slice(0, 6).map(k => (o.chan[k].name || k) + ' ' + o.chan[k].v + '×').join(', ') + (n > 6 ? '…' : '') : 'No channel defaults yet — set one in a slot’s ⚙ ▸ Default.';
    ['youtube', 'twitch', 'kick', 'local'].forEach(p => { const s = document.getElementById('pbPlatSpeed-' + p); if (s) s.value = isFinite(o.plat[p]) ? String(o.plat[p]) : ''; });
  }
  function pbSettingsFill() {
    const set = (id, v) => { const el = document.getElementById(id); if (!el) return; if (el.type === 'checkbox') el.checked = v === true || v === '1'; else el.value = String(v); };
    set('pbWheelStep', String(spdWheelStep()));
    set('pbYtNative', ytnMode());
    set('pbSilence', pbGet('deck_skip_silence', '0'));
    set('pbSilenceDb', String(silDb()));
    set('pbSilenceMs', String(silMs()));
    set('pbSilenceRate', String(silRate()));
    set('pbSbOn', pbGet('deck_sb_on', '1'));
    set('pbSbMode', sbAuto() ? 'auto' : 'manual');
    const cats = sbCats();
    document.querySelectorAll('#pbSbCats input[data-cat]').forEach(cb => { cb.checked = cats.indexOf(cb.getAttribute('data-cat')) >= 0; });
    set('pbLadderDefault', pbGet('deck_qladder_default', '0'));
    set('pbPreload', pbGet('deck_preload_next', '1'));
    set('pbPreloadLead', String(plLead()));
    set('pbXfade', String(xfSecs()));
    spdPaintSettings();
  }
  (function() {
    const cats = document.getElementById('pbSbCats');
    if (cats && !cats.children.length) {
      cats.innerHTML = Object.keys(SB_CATS).map(c => '<label class="pb-cat"><input type="checkbox" data-cat="' + c + '"> ' + escHtml(SB_CATS[c]) + '</label>').join('');
    }
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('change', () => { try { fn(el); } catch (e) {} }); };
    ['youtube', 'twitch', 'kick', 'local'].forEach(p => on('pbPlatSpeed-' + p, (el) => {
      const o = spdAll();
      const v = parseFloat(el.value);
      if (isFinite(v)) o.plat[p] = v; else delete o.plat[p];
      spdSave(o);
      for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && typeof slots[i].speed !== 'number' && spdPlat(i) === p) applySlotSpeed(i);
    }));
    const clr = document.getElementById('pbChanSpeedClear');
    if (clr) clr.addEventListener('click', () => { const o = spdAll(); o.chan = {}; spdSave(o); errorLine.textContent = 'Forgot every channel speed.'; });
    on('pbWheelStep', (el) => pbPut('deck_speed_wheel_step', el.value));
    on('pbYtNative', (el) => { pbPut('deck_yt_native', el.value); errorLine.textContent = el.value === 'off' ? 'YouTube plays in its own player (per slot: ⚙ ▸ Player ▸ Native).' : 'YouTube opens in Deck’s native player ' + (el.value === 'live' ? 'for live streams' : 'whenever YouTube offers a stream') + ' — from the next video you open.'; });
    on('pbSilence', (el) => pbPut('deck_skip_silence', el.checked ? '1' : '0'));
    on('pbSilenceDb', (el) => pbPut('deck_silence_db', el.value));
    on('pbSilenceMs', (el) => pbPut('deck_silence_ms', el.value));
    on('pbSilenceRate', (el) => pbPut('deck_silence_rate', el.value));
    on('pbSbOn', (el) => pbPut('deck_sb_on', el.checked ? '1' : '0'));
    on('pbSbMode', (el) => pbPut('deck_sb_mode', el.value));
    if (cats) cats.addEventListener('change', () => {
      const list = [...cats.querySelectorAll('input[data-cat]')].filter(cb => cb.checked).map(cb => cb.getAttribute('data-cat'));
      pbPut('deck_sb_cats', JSON.stringify(list));
    });
    on('pbLadderDefault', (el) => pbPut('deck_qladder_default', el.checked ? '1' : '0'));
    on('pbPreload', (el) => { pbPut('deck_preload_next', el.checked ? '1' : '0'); if (!el.checked) plDrop(); });
    on('pbPreloadLead', (el) => pbPut('deck_preload_lead', el.value));
    on('pbXfade', (el) => pbPut('deck_xfade', el.value));
    pbSettingsFill();
    try { if (settingsBtn) settingsBtn.addEventListener('click', () => setTimeout(pbSettingsFill, 0)); } catch (e) {}
  })();

  try {
    Object.assign(window.__deck25, {
      pbSpeedDefault: (i) => spdDefault(i),
      pbSetChanSpeed: (i, v) => spdSetChan(i, v),
      pbSetPlatSpeed: (i, v) => spdSetPlat(i, v),
      pbSpeedNudge: (i, d) => spdNudge(i, d),
      pbAb: (i) => (slots[i] && slots[i]._ab) || null,
      pbAbIn: (i) => abSetIn(i), pbAbOut: (i) => abSetOut(i), pbAbClear: (i) => abClear(i),
      pbStep: (i, d) => pbStepFrame(i, d),
      pbPos: (i) => { const p = pbPos(i); return p ? { type: p.type, t: p.t, dur: p.dur, paused: p.paused } : null; },
      pbStats: (on) => { pbStatsToggle(on); return PB.stats; },
      pbStatsLines: (i) => pbStatsLines(i),
      pbLadder: (i) => ({ on: qlOn(i), rung: (slots[i] && slots[i]._qlRung) || 0 }),
      pbDegrade: (i, why) => deckDegradeSlot(i, why || 'pool'),
      pbRecover: () => deckPoolRecover(),
      pbLadderAge: (i, ms) => { if (slots[i]) slots[i]._qlAt = Date.now() - ms; },
      pbPreload: () => (PL.rec ? { url: PL.rec.url, type: PL.rec.type, ready: PL.rec.ready } : null),
      pbCrossfading: () => !!XF.on,
      pbSilence: (i) => PB.sil[i] || null,
      pbSponsor: (i) => sbActive(i),
      sbTicks: () => { try { return SB.ticks | 0; } catch (e) { return -1; } },
      sbSeed: (id, segs) => { try { SB.segs[id] = segs; return true; } catch (e) { return false; } },
      ytnState: (i) => ({ native: !!ytnMediaOf(i), mode: ytnMode(), pref: YTN.slotPref[i] || null }),
      ytnToggle: (i) => ytnToggleSlot(i),
      ytnResolve: (id) => ytnResolve(id)
    });
  } catch (e) {}
