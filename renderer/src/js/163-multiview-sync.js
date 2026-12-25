  // ═══ Multi-view sync: live latency alignment, spoiler shield, slot
  // groups, audio follows focus ═══
  // Shared per-slot helpers first: play/pause, paused state and raw player
  // volume for every player type Deck runs (native, YouTube embed, Twitch
  // live embed, Twitch API player, Vimeo / SoundCloud / Dailymotion, page
  // player). Twitch live embeds talk the Twitch embed protocol directly
  // (UPDATE_STATE in, numeric commands out: 2 pause, 3 play, 11 volume).
  const TWS = {};
  const TW_NS = 'twitch-embed-player-proxy';
  window.addEventListener('message', (e) => {
    try {
      if (e.origin !== 'https://player.twitch.tv') return;
      const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (!d || d.namespace !== TW_NS || d.eventName !== 'UPDATE_STATE' || !d.params) return;
      const i = deckSlotOfSource(e.source);
      if (i < 0) return;
      const vs = (d.params.stats && d.params.stats.videoStats) || {};
      TWS[i] = { at: Date.now(), playback: d.params.playback, lat: +vs.hlsLatencyBroadcaster || 0, buf: +vs.bufferSize || 0, vol: d.params.volume, muted: d.params.muted, channel: d.params.channelName };
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:19', err); }
  });
  function dkTwFrame(i) {
    const s = slots[i];
    if (!s || !s.parsed || s.parsed.kind !== 'twitch' || !screens[i]) return null;
    return screens[i].querySelector('iframe[src*="player.twitch.tv"]');
  }
  function dkTwCmd(i, ev, params) {
    const f = dkTwFrame(i);
    if (!f) return false;
    try { f.contentWindow.postMessage({ eventName: ev, params: params === undefined ? null : params, namespace: TW_NS }, '*'); return true; } catch (e) { return false; }
  }
  function dkSlotPaused(i) {
    try {
      const p = pbPos(i);
      if (p) {
        if (p.type === 'media' && p.el.ended || p.type === 'yt' && PB.yt[i]?.state === 0 || p.type === 'page' && slots[i]?.ytEnded) return false;
        // A fresh iframe has no reported state yet; that is not a user pause.
        if (p.type === 'yt' && !Number.isFinite(PB.yt[i]?.state)) return !!slots[i]?.userPaused;
        return !!p.paused;
      }
      const tw = TWS[i];
      if (dkTwFrame(i) && tw && Date.now() - tw.at < 5000) {
        if (tw.playback === 'Playing' || tw.playback === 'Buffering' || tw.playback === 'Ready') return false;
        if (tw.playback === 'Idle' && !tw.buf && !tw.lat) return !!slots[i]?.userPaused;
        return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:37', e); }
    return slots[i] ? !!slots[i].userPaused : null;
  }
  function dkSlotPlay(i, play) {
    try {
      if (!slots[i]) return false;
      slots[i].userPaused = !play;
      slots[i]._deckPlaying = !!play;
      const p = pbPos(i);
      if (p) {
        if (p.type === 'media') { if (play) { const r = p.el.play(); if (r && r.catch) r.catch(() => {}); } else p.el.pause(); }
        else if (p.type === 'yt') { pbYtCmd(p.el, play ? 'playVideo' : 'pauseVideo'); if (PB.yt[i]) PB.yt[i].state = play ? 1 : 2; }
        else if (p.type === 'tw') { if (play) p.el.play(); else p.el.pause(); }
        else if (p.type === 'emb') { if (play) p.el.play(); else p.el.pause(); }
        else if (p.type === 'page') {
          slots[i].ytPaused=!play;slots[i]._ytPageCommand=(slots[i]._ytPageCommand||0)+1;
          p.el.send('deck-yt-transport',{play:!!play});
          if(!p.el._deckPlaybackBridge)Promise.resolve(p.el.executeJavaScript('(() => { const v = document.querySelector("#movie_player video"); if (v) ' + (play ? 'v.play()' : 'v.pause()') + '; })()')).catch(() => {});
        }
        return true;
      }
      const yf = pbYtFrame(i);
      if (yf) {
        pbYtCmd(yf, play ? 'playVideo' : 'pauseVideo');
        (PB.yt[i] || (PB.yt[i] = {})).state = play ? 1 : 2;
        return true;
      }
      return dkTwCmd(i, play ? 3 : 2);
    } catch (e) { return false; }
  }
  // Raw player volume 0..1, below Deck's own volume memory (fades only).
  // Never push volume commands to a slot while an ad is playing: Twitch's embed
  // player auto-unmutes <video> when it receives a setVolume(v > 0) command.
  function dkSetPlayerVol(i, v) {
    v = Math.max(0, Math.min(1, v));
    try {
      const sc = screens[i];
      if (!sc || !slots[i] || slots[i]._ad) return false;
      const c = (typeof mpCtl === 'function') ? mpCtl(i) : null;
      if (c) { c.vol = v * 100; if (c.kind === 'vimeo') c.cmd('setVolume', v); else if (c.kind === 'soundcloud') c.cmd('setVolume', Math.round(v * 100)); else c.cmd('volume=' + v.toFixed(2)); return true; }
      const m = pbMedia(i);
      if (m) { m.volume = v; return true; }
      const yf = pbYtFrame(i);
      if (yf) { pbYtCmd(yf, 'setVolume', [Math.round(v * 100)]); return true; }
      const tw = pbTwApi(i);
      if (tw) { tw.setVolume(v); return true; }
      if (dkTwFrame(i)) return dkTwCmd(i, 11, v);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:71', e); }
    return false;
  }
  function dkRamp(i, from, to, ms) {
    return new Promise((resolve) => {
      const steps = Math.max(1, Math.round(ms / 40));
      let k = 0;
      const tick = () => {
        k++;
        dkSetPlayerVol(i, from + (to - from) * (k / steps));
        if (k >= steps) resolve(); else setTimeout(tick, 40);
      };
      tick();
    });
  }
  function dkFrame(i) { return document.querySelector('.screen-frame[data-slot="' + i + '"]'); }

  // ═══ Live latency ═══
  // Seconds behind the broadcaster per live slot: native HLS from the
  // stream's program-date-time (or hls.js latency), Twitch embeds from the
  // player's own "latency to broadcaster", YouTube live embeds from the gap
  // to the live edge (+ a typical edge delay). Each slot has a manual trim
  // for what the players can't report (cross-platform encoders differ).
  const LAT = { on: false, tol: 0.7, trim: {}, ytEdge: 3.5, info: {}, cool: {}, timer: 0 };
  try {
    LAT.trim = JSON.parse(localStorage.getItem('deck_lat_trim_v1') || '{}') || {};
    LAT.on = localStorage.getItem('deck_lat_align') === '1';
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:98', e); }
  function latTrimKey(i) { try { const ch = deckChannelOf(slots[i].url); return ch ? ch.platform + ':' + String(ch.channel).toLowerCase() : String(slots[i].url); } catch (e) { return 'slot' + i; } }
  function latTrim(i) { const v = +LAT.trim[latTrimKey(i)]; return isFinite(v) ? v : 0; }
  function latTrimSet(i, v) {
    LAT.trim[latTrimKey(i)] = Math.round(Math.max(-30, Math.min(30, v)) * 10) / 10;
    try { localStorage.setItem('deck_lat_trim_v1', JSON.stringify(LAT.trim)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:103', e); }
  }
  // { lat, src, ctl: 'seek' | 'none', el }
  function latMeasure(i) {
    try {
      const s = slots[i];
      if (!s || (SLP.asleep && SLP.asleep[i]) || !pbLive(i)) return null;
      const m = pbMedia(i);
      if (m && m._deckHls) {
        const h = m._deckHls;
        let lat = null;
        try { if (h.playingDate) lat = (Date.now() - h.playingDate.getTime()) / 1000; } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:114', e); }
        if (lat == null || !isFinite(lat) || lat < 0 || lat > 600) { try { if (isFinite(h.latency) && h.latency > 0) lat = h.latency; } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:115', e); } }
        if (lat == null && isFinite(h.liveSyncPosition)) lat = h.liveSyncPosition - m.currentTime;
        if (lat != null && isFinite(lat)) return { lat: lat + latTrim(i), raw: lat, src: h.playingDate ? 'stream clock' : 'player', ctl: 'seek', el: m };
      }
      if (dkTwFrame(i)) {
        const t = TWS[i];
        if (t && Date.now() - t.at < 6000 && t.lat > 0) return { lat: t.lat + latTrim(i), raw: t.lat, src: 'Twitch player', ctl: 'none' };
        return null;
      }
      const yf = pbYtFrame(i);
      if (yf) {
        const y = PB.yt[i] || {};
        if (typeof y.t === 'number' && y.dur > 0 && y.dur >= y.t) {
          const raw = (y.dur - y.t) + LAT.ytEdge;
          return { lat: raw + latTrim(i), raw, src: 'YouTube (edge estimate)', ctl: 'seek', el: yf };
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:132', e); }
    return null;
  }
  function latAll() {
    const out = {};
    for (let i = 0; i < layoutCount; i++) { const m = latMeasure(i); if (m) out[i] = m; }
    LAT.info = out;
    return out;
  }
  function latAlignTick() {
    const all = latAll();
    const keys = Object.keys(all).map(Number);
    if (keys.length < 2) { latPaint(); return; }
    const target = Math.max.apply(null, keys.map(k => all[k].lat));
    keys.forEach((i) => {
      const e = all[i];
      const d = target - e.lat;
      e.behind = d;
      e.state = 'aligned';
      if (d <= LAT.tol) { latRate(i, e, 1); return; }
      if (e.ctl === 'none') { e.state = 'ahead'; return; }
      // Big gaps: one seek back (cooldown); small ones: slow down a bit.
      if (d > 2.5 && Date.now() - (LAT.cool[i] || 0) > 6000) {
        LAT.cool[i] = Date.now();
        try {
          if (e.el && e.el.tagName === 'VIDEO') {
            const h = e.el._deckHls;
            if (h && h.config) { try { h.config.maxLiveSyncPlaybackRate = 1; h.config.liveMaxLatencyDuration = 900; h.config.liveMaxLatencyDurationCount = Infinity; } catch (err) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:159', err); } }
            e.el.currentTime = Math.max(0, e.el.currentTime - d);
          } else if (e.el) {
            const y = PB.yt[i] || {};
            if (typeof y.t === 'number') { pbYtCmd(e.el, 'seekTo', [Math.max(0, y.t - d), true]); y.t = Math.max(0, y.t - d); y.at = Date.now(); }
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:165', err); }
        e.state = 'seeking';
      } else if (e.el && e.el.tagName === 'VIDEO') { latRate(i, e, 0.92); e.state = 'easing'; }
      else e.state = 'easing';
    });
    latPaint();
  }
  function latRate(i, e, r) {
    try {
      if (e.el && e.el.tagName === 'VIDEO') {
        if (Math.abs((e.el.playbackRate || 1) - r) > 0.001) e.el.playbackRate = r;
        e.el._latRate = r !== 1;
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:178', err); }
  }
  function latPaint() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      const fr = dkFrame(i);
      if (!fr) continue;
      let pill = fr.querySelector(':scope > .lat-pill');
      const e = LAT.info[i];
      if (!LAT.on || !e || !slots[i]) { if (pill) pill.remove(); continue; }
      if (!pill) { pill = document.createElement('div'); pill.className = 'lat-pill'; fr.appendChild(pill); }
      const ahead = e.state === 'ahead';
      pill.textContent = (ahead ? '⚠ ' : (e.state === 'aligned' ? '⇆ ' : '⧗ ')) + e.lat.toFixed(1) + ' s' + (ahead ? ' · ' + (e.behind || 0).toFixed(1) + ' s ahead' : '');
      pill.title = 'Latency ' + e.lat.toFixed(1) + ' s (' + e.src + (latTrim(i) ? ', trim ' + latTrim(i) + ' s' : '') + ')' + (ahead ? ' — this player can\'t be delayed; the spoiler shield can cover it' : '');
      pill.classList.toggle('ahead', ahead);
      pill.classList.toggle('ok', e.state === 'aligned');
    }
  }
  function latSet(on) {
    LAT.on = !!on;
    try { localStorage.setItem('deck_lat_align', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:197', e); }
    clearInterval(LAT.timer);
    if (on) { latAlignTick(); LAT.timer = setInterval(latAlignTick, 2000); }
    else {
      for (let i = 0; i < MAX_SLOTS; i++) { try { const m = pbMedia(i); if (m && m._latRate) { m.playbackRate = 1; m._latRate = false; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:201', e); } }
      latPaint();
    }
    errorLine.textContent = on ? 'Live latency alignment on — faster live slots wait for the slowest.' : 'Live latency alignment off.';
    return LAT.on;
  }
  function latPanel() {
    latAll();
    const rows = Object.keys(LAT.info).map(Number);
    const bd = msModal('latModal', '<div class="sub-head"><div><h2>Live latency</h2><div class="sub-file">Seconds behind the broadcaster per live slot · trim fixes what a player reports wrong</div></div><button type="button" class="sub-x" id="latX">×</button></div>' +
      '<div class="lat-list"></div>' +
      '<label class="res-ovl"><input type="checkbox" id="latOn"' + (LAT.on ? ' checked' : '') + '> Align: faster slots wait for the slowest</label>' +
      '<label class="res-ovl"><input type="checkbox" id="latShield"' + (SH.on ? ' checked' : '') + '> Spoiler shield on slots ahead of the active one</label>' +
      '<div class="actions"><span class="mem-foot">Native players and YouTube live are delayed by seeking back; Twitch and Kick embeds can only be measured (Twitch) — when they are ahead, the shield covers them.</span><button type="button" class="primary" id="latDone">Done</button></div>', 'ms-modal sub-modal lat-modal');
    const paint = () => {
      latAll();
      const list = bd.querySelector('.lat-list');
      const ks = Object.keys(LAT.info).map(Number);
      const all = []; for (let i = 0; i < layoutCount; i++) if (slots[i] && pbLive(i)) all.push(i);
      list.innerHTML = all.length ? all.map((i) => {
        const e = LAT.info[i];
        return '<div class="lat-row" data-i="' + i + '"><b></b><span class="lat-v">' + (e ? e.lat.toFixed(1) + ' s' : 'not measurable') + '</span><em>' + (e ? escHtml(e.src) : (dkTwFrame(i) ? 'waiting for the Twitch player' : 'this player reports no timing')) + '</em>' +
          '<span class="lat-trim"><button type="button" data-tr="-0.5">−</button><span>' + (latTrim(i) > 0 ? '+' : '') + latTrim(i).toFixed(1) + ' s</span><button type="button" data-tr="0.5">+</button></span></div>';
      }).join('') : '<div class="setx-empty">No live slots loaded.</div>';
      list.querySelectorAll('.lat-row').forEach((row) => { const i = +row.dataset.i; row.querySelector('b').textContent = 'Slot ' + (i + 1) + ' · ' + String((typeof deckFriendlyLabel === 'function' && deckFriendlyLabel(slots[i].url, slots[i].label)) || slots[i].label || '').slice(0, 50); });
      void ks;
    };
    let t = setInterval(() => { if (!bd.isConnected) { clearInterval(t); return; } paint(); }, 1500);
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.tr) { const i = +b.closest('.lat-row').dataset.i; latTrimSet(i, latTrim(i) + parseFloat(b.dataset.tr)); paint(); }
      else if (b.id === 'latX' || b.id === 'latDone') { clearInterval(t); bd.remove(); }
    });
    bd.addEventListener('change', (e) => {
      if (e.target.id === 'latOn') latSet(e.target.checked);
      if (e.target.id === 'latShield') shSet(e.target.checked);
    });
    paint();
    void rows;
    return bd;
  }

  // ═══ Spoiler shield ═══
  // A live slot that shows the event earlier than the active one (by more
  // than the threshold) gets its chat blurred and a blur box over where the
  // score sits (top band by default; per channel: top / bottom / corners /
  // whole picture). Click the box to peek for 4 s. Any slot can also be
  // shielded by hand.
  const SH = { on: false, thr: 1.5, region: {}, force: {}, peek: {}, timer: 0, ahead: {} };
  try {
    SH.on = localStorage.getItem('deck_spoiler_shield') === '1';
    SH.region = JSON.parse(localStorage.getItem('deck_spoiler_region_v1') || '{}') || {};
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:254', e); }
  const SH_REGIONS = ['top', 'bottom', 'tl', 'tr', 'full'];
  const SH_REGION_NAME = { top: 'top band', bottom: 'bottom band', tl: 'top-left corner', tr: 'top-right corner', full: 'whole picture' };
  function shRegion(i) { return SH.region[latTrimKey(i)] || 'top'; }
  function shRegionSet(i, r) { SH.region[latTrimKey(i)] = r; try { localStorage.setItem('deck_spoiler_region_v1', JSON.stringify(SH.region)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:258', e); } shApply(); }
  function shCompute() {
    const out = {};
    if (SH.on) {
      const all = LAT.on ? LAT.info : latAll();
      const a = all[activeSlot];
      if (a) Object.keys(all).forEach((k) => { const i = +k; if (i !== activeSlot && a.lat - all[i].lat > SH.thr) out[i] = a.lat - all[i].lat; });
    }
    Object.keys(SH.force).forEach((k) => { if (SH.force[k] && slots[+k]) out[+k] = out[+k] || 0; });
    SH.ahead = out;
    return out;
  }
  function shApply() {
    const on = shCompute();
    for (let i = 0; i < MAX_SLOTS; i++) {
      const fr = dkFrame(i);
      if (!fr) continue;
      let box = fr.querySelector(':scope > .spoil-box');
      const want = (i in on) && slots[i] && !(SH.peek[i] > Date.now());
      if (!want) { if (box) box.remove(); fr.classList.remove('spoil-on'); continue; }
      if (!box) {
        box = document.createElement('div');
        box.className = 'spoil-box';
        box.innerHTML = '<span></span>';
        box.addEventListener('click', (e) => { e.stopPropagation(); SH.peek[i] = Date.now() + 4000; shApply(); setTimeout(shApply, 4100); });
        box.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); const r = shRegion(i); shRegionSet(i, SH_REGIONS[(SH_REGIONS.indexOf(r) + 1) % SH_REGIONS.length]); });
        fr.appendChild(box);
      }
      fr.classList.add('spoil-on');
      box.dataset.region = shRegion(i);
      box.querySelector('span').textContent = 'Spoiler shield' + (on[i] ? ' · ' + on[i].toFixed(1) + ' s ahead' : '') + ' · click to peek · right-click moves it';
    }
    shChatCss(on);
  }
  function shChatCss(on) {
    try {
      let st = document.getElementById('spoilChatCss');
      if (!st) { st = document.createElement('style'); st.id = 'spoilChatCss'; document.head.appendChild(st); }
      const ids = Object.keys(on).filter(k => !(SH.peek[k] > Date.now()));
      let css = '';
      ids.forEach((k) => {
        css += '#chatBody .dk-ac-row[data-slot="' + k + '"], #chatBody [data-spoil-slot="' + k + '"] { filter: blur(6px); transition: filter .2s; }\n';
        if (typeof activeChatTab !== 'undefined' && +activeChatTab === +k && chatStackAll !== 'merged' && chatStackAll !== 'stack' && chatStackAll !== 'grid') css += '#chatBody > * { filter: blur(6px); }\n';
      });
      if (st.textContent !== css) st.textContent = css;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:303', e); }
  }
  // Stack / grid chats: tag each pane with its slot so the shield finds it.
  try {
    const __refreshChatsSh = refreshChats;
    refreshChats = function() {
      const r = __refreshChatsSh.apply(this, arguments);
      try {
        const list = [];
        for (let i = 0; i < layoutCount; i++) if (chatable(slots[i])) list.push(i);
        const grid = chatBody.querySelector('.chat-grid');
        if (grid) Array.from(grid.querySelectorAll(':scope > .chat-col')).forEach((c, k) => { if (list[k] != null) c.setAttribute('data-spoil-slot', String(list[k])); });
        else {
          const stack = chatBody.querySelector('.chat-stack');
          if (stack) Array.from(stack.children).forEach((c, k) => { if (list[k] != null) c.setAttribute('data-spoil-slot', String(list[k])); });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:319', e); }
      try { shChatCss(SH.ahead || {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:320', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:323', e); }
  function shSet(on) {
    SH.on = !!on;
    try { localStorage.setItem('deck_spoiler_shield', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:326', e); }
    shTimer();
    shApply();
    errorLine.textContent = on ? 'Spoiler shield on — slots ahead of the active one get blurred chat and score.' : 'Spoiler shield off.';
    return SH.on;
  }
  function shForce(i, on) {
    if (on == null) on = !SH.force[i];
    if (on) SH.force[i] = true; else delete SH.force[i];
    shTimer();
    shApply();
    errorLine.textContent = 'Slot ' + (i + 1) + ' spoiler shield ' + (on ? 'on' : 'off') + '.';
    return !!on;
  }
  function shTimer() {
    clearInterval(SH.timer);
    if (SH.on || Object.keys(SH.force).length) SH.timer = setInterval(shApply, 1500);
  }

  // ═══ Slot groups ═══
  // Link 2–4 slots: mute, volume, play / pause and quality changed on one
  // apply to the others. Up to four groups, each with its own color chip.
  const GRP_COLORS = ['#f59e0b', '#22d3ee', '#a78bfa', '#34d399'];
  const GRP = { map: {}, busy: false, last: {}, lockUntil: 0 };
  try { GRP.map = JSON.parse(localStorage.getItem('deck_slot_groups_v1') || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:350', e); }
  function grpOf(i) { const g = GRP.map[i]; return g == null ? null : +g; }
  function grpMembers(i) {
    const g = grpOf(i);
    if (g == null) return [];
    const out = [];
    for (let k = 0; k < MAX_SLOTS; k++) if (k !== i && grpOf(k) === g && k < layoutCount && slots[k]) out.push(k);
    return out;
  }
  function grpSave() { try { localStorage.setItem('deck_slot_groups_v1', JSON.stringify(GRP.map)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:359', e); } grpPaint(); }
  function grpSet(i, g) {
    if (g == null || g === '' || g < 0) { delete GRP.map[i]; grpSave(); return true; }
    g = +g;
    const n = Object.keys(GRP.map).filter(k => +GRP.map[k] === g && +k !== i).length;
    if (n >= 4) { errorLine.textContent = 'A group holds at most 4 slots.'; return false; }
    GRP.map[i] = g;
    grpSave();
    return true;
  }
  function grpPaint() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      const fr = dkFrame(i);
      if (!fr) continue;
      let chip = fr.querySelector(':scope > .grp-chip');
      const g = grpOf(i);
      const members = g == null ? 0 : Object.keys(GRP.map).filter(k => +GRP.map[k] === g).length;
      if (g == null || members < 2) { if (chip) chip.remove(); continue; }
      if (!chip) { chip = document.createElement('div'); chip.className = 'grp-chip'; fr.appendChild(chip); }
      chip.textContent = 'G' + (g + 1);
      chip.style.background = GRP_COLORS[g % GRP_COLORS.length];
      chip.title = 'Linked group ' + (g + 1) + ': mute, volume, play / pause and quality act on every slot in it';
    }
  }
  try {
    const __toggleMuteGrp = toggleMute;
    toggleMute = function(i) {
      const r = __toggleMuteGrp.apply(this, arguments);
      try {
        const mem = grpMembers(i);
        if (mem.length && slots[i]) {
          mem.forEach((k) => { slots[k].muted = slots[i].muted; if (!slots[k].muted) delete slots[k]._bgMuted; });
          applyAudioStates();
          updateSlotChrome();
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:394', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:397', e); }
  document.addEventListener('input', (e) => {
    try {
      const sl = e.target;
      if (GRP.busy || !sl || !sl.classList || !sl.classList.contains('vol-slider')) return;
      const i = +sl.getAttribute('data-slot');
      const mem = grpMembers(i);
      if (!mem.length) return;
      GRP.busy = true;
      mem.forEach((k) => {
        const o = document.querySelector('.vol-slider[data-slot="' + k + '"]');
        if (o && o.value !== sl.value) { o.value = sl.value; o.dispatchEvent(new Event('input', { bubbles: true })); }
      });
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:410', err); } finally { GRP.busy = false; }
  }, true);
  document.addEventListener('click', (e) => {
    try {
      const b = e.target && e.target.closest && e.target.closest('.slot-popup-opts[data-k="quality"] button');
      if (!b) return;
      const i = slotPopupSlot;
      const v = b.getAttribute('data-v');
      const mem = grpMembers(i);
      if (!mem.length || !v || v === 'next') return;
      setTimeout(() => {
        mem.forEach((k) => {
          try {
            const s = slots[k];
            if (!s || s.quality === v) return;
            s.quality = v;
            const nativeHere = s.parsed && (s.parsed.kind === 'kick-vod' || s.parsed.kind === 'kick' || s.parsed.kind === 'twitch-vod') && screens[k] && screens[k].querySelector('.nv-main');
            if (nativeHere) deckSetKickQuality(k, v); else rebuildSlotMedia(k);
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:428', err); }
        });
        errorLine.textContent = 'Quality ' + (v === 'auto' ? 'auto' : v + 'p') + ' on slot ' + (i + 1) + ' and its group (' + mem.map(k => k + 1).join(', ') + ').';
      }, 0);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:432', err); }
  }, true);
  // Play / pause: whichever member changes state (Deck keys, the player's
  // own button, the OS media flyout) carries the rest along.
  setInterval(() => {
    try {
      const groups = {};
      Object.keys(GRP.map).forEach((k) => { const i = +k; if (i < layoutCount && slots[i]) (groups[GRP.map[k]] = groups[GRP.map[k]] || []).push(i); });
      const now = Date.now();
      Object.keys(groups).forEach((g) => {
        const mem = groups[g];
        if (mem.length < 2) return;
        let changed = null;
        mem.forEach((i) => {
          const p = dkSlotPaused(i);
          if (p == null) return;
          if (GRP.last[i] != null && GRP.last[i] !== p && now > GRP.lockUntil && changed == null) changed = { i, paused: p };
          GRP.last[i] = p;
        });
        if (changed) {
          GRP.lockUntil = now + 1800;
          mem.forEach((k) => { if (k !== changed.i && dkSlotPaused(k) !== changed.paused) { dkSlotPlay(k, !changed.paused); GRP.last[k] = changed.paused; } });
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:456', e); }
  }, 400);
  function grpPanel() {
    const bd = msModal('grpModal', '<div class="sub-head"><div><h2>Slot groups</h2><div class="sub-file">Linked slots share mute, volume, play / pause and quality (2–4 slots per group)</div></div><button type="button" class="sub-x" id="grpX">×</button></div>' +
      '<div class="grp-list"></div><div class="actions"><button type="button" id="grpClear">Unlink all</button><button type="button" class="primary" id="grpDone">Done</button></div>', 'ms-modal sub-modal grp-modal');
    const paint = () => {
      const list = bd.querySelector('.grp-list');
      let html = '';
      for (let i = 0; i < layoutCount; i++) {
        const g = grpOf(i);
        html += '<div class="grp-row" data-i="' + i + '"><b></b><span class="grp-opts">' +
          '<button type="button" data-g=""' + (g == null ? ' class="on"' : '') + '>None</button>' +
          [0, 1, 2, 3].map(k => '<button type="button" data-g="' + k + '" style="--gc:' + GRP_COLORS[k] + '"' + (g === k ? ' class="on"' : '') + '>G' + (k + 1) + '</button>').join('') + '</span></div>';
      }
      list.innerHTML = html;
      list.querySelectorAll('.grp-row').forEach((row) => {
        const i = +row.dataset.i;
        const s = slots[i];
        const nameEl = row.querySelector('b');
        nameEl.textContent = 'Slot ' + (i + 1) + (s ? ' · ' + String((typeof deckFriendlyLabel === 'function' && deckFriendlyLabel(s.url, s.label)) || s.label || '') : ' · empty');
        nameEl.title = nameEl.textContent;
      });
    };
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.g != null && b.closest('.grp-row')) { grpSet(+b.closest('.grp-row').dataset.i, b.dataset.g === '' ? null : +b.dataset.g); paint(); }
      else if (b.id === 'grpClear') { GRP.map = {}; grpSave(); paint(); }
      else if (b.id === 'grpX' || b.id === 'grpDone') bd.remove();
    });
    paint();
    return bd;
  }

  // ═══ Audio follows focus ═══
  // Optional: pointing at a slot (after a short dwell) makes it the one you
  // hear — the old one fades out, the new one fades in. Its group mates
  // stay audible with it; explicit mutes still win; leaving the grid keeps
  // the last slot. Embeds without a volume control (Kick) just switch.
  const AF = { on: false, focus: null, pending: null, dwell: 280, fade: 350, timer: 0, gen: 0 };
  try { AF.on = localStorage.getItem('deck_audio_follow') === '1'; const f = parseInt(localStorage.getItem('deck_audio_follow_fade'), 10); if (f >= 0 && f <= 2000) AF.fade = f; } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:496', e); }
  try {
    const __effMutedAf = effectiveMuted;
    effectiveMuted = function(i) {
      if (AF.on && AF.focus != null && slots[AF.focus] && i !== AF.focus && slots[i] && !slots[i].solo) {
        if (grpOf(i) == null || grpOf(i) !== grpOf(AF.focus)) { if (!slots.some(x => x && x.solo)) return true; }
      }
      return __effMutedAf.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:505', e); }
  function afAudible() { const out = []; for (let i = 0; i < layoutCount; i++) if (slots[i] && !effectiveMuted(i)) out.push(i); return out; }
  async function afFocus(i) {
    if (!AF.on || AF.focus === i || AF.pending === i || !slots[i]) return;
    AF.pending = i;
    const gen = ++AF.gen;
    const before = afAudible();
    const fade = AF.fade;
    if (fade > 0) await Promise.all(before.filter(k => k !== i && !(grpOf(k) != null && grpOf(k) === grpOf(i))).map(k => dkRamp(k, pbSlotVol(k) / 100, 0, fade)));
    if (gen !== AF.gen) return;
    AF.focus = i;
    AF.pending = null;
    const wasMuted = before.indexOf(i) < 0;
    if (wasMuted && fade > 0) dkSetPlayerVol(i, 0);
    applyAudioStates();
    try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:520', e); }
    // Faded-out slots get their real volume back while muted, ready for later.
    setTimeout(() => { before.forEach((k) => { if (k !== i && effectiveMuted(k)) dkSetPlayerVol(k, pbSlotVol(k) / 100); }); }, 60);
    if (wasMuted && fade > 0) { await new Promise(r => setTimeout(r, 120)); if (gen === AF.gen) await dkRamp(i, 0, pbSlotVol(i) / 100, fade); }
  }
  function afSet(on) {
    AF.on = !!on;
    try { localStorage.setItem('deck_audio_follow', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:527', e); }
    AF.pending = null;
    if (!on) AF.focus = null;
    else AF.focus = slots[activeSlot] ? activeSlot : null;
    applyAudioStates();
    try { updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:532', e); }
    errorLine.textContent = on ? 'Audio follows focus: point at a slot to hear it.' : 'Audio follows focus off.';
    return AF.on;
  }
  try {
    // Embeds run in their own process: the page gets no mouse events (and
    // no :hover) while the pointer is inside one. So the pointer is polled
    // from the main process (OS cursor → page pixels) while this is on, with
    // :hover as the fallback when the bridge is missing.
    let hovSince = 0, hovSlot = -1, polling = false;
    AF.slotAt = (x, y) => {
      try {
        const el = document.elementFromPoint(x, y);
        const fr = el && el.closest && el.closest('#players .screen-frame');
        return fr ? +fr.getAttribute('data-slot') : -1;
      } catch (e) { return -1; }
    };
    AF.seen = (i) => {
      if (i !== hovSlot) { hovSlot = i; hovSince = Date.now(); return; }
      if (i >= 0 && i !== AF.focus && Date.now() - hovSince >= AF.dwell) afFocus(i);
    };
    setInterval(async () => {
      if (!AF.on || polling || document.hidden || AF.noPoll) return;
      polling = true;
      try {
        let i = -1;
        if (window.deck && window.deck.cursorPos) {
          const p = await window.deck.cursorPos();
          i = p ? AF.slotAt(p.x, p.y) : -1;
        } else {
          const fr = document.querySelector('#players .screen-frame:hover');
          i = fr ? +fr.getAttribute('data-slot') : -1;
        }
        AF.seen(i);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:566', e); }
      polling = false;
    }, 120);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:569', e); }
  // Settings rows (Playback ▸ Sleep & audio section).
  (function afRows() {
    try {
      const anchor = document.getElementById('setLevelSlots') || document.getElementById('setAutoDuck') || document.getElementById('setMediaSession');
      const row = anchor && anchor.closest('.row');
      if (!row || document.getElementById('setAudioFollow')) return;
      const r1 = document.createElement('div');
      r1.className = 'row';
      r1.innerHTML = '<label for="setAudioFollow">Audio follows focus <small class="set-hint">Point at a slot to hear it; the others fade out.</small></label><input type="checkbox" id="setAudioFollow">';
      const r2 = document.createElement('div');
      r2.className = 'row';
      r2.setAttribute('data-dep', 'setAudioFollow');
      r2.innerHTML = '<label for="setAudioFollowFade">Focus crossfade <small class="set-hint">How long the switch fades.</small></label><select id="setAudioFollowFade"><option value="0">Instant</option><option value="200">0.2 s</option><option value="350">0.35 s</option><option value="600">0.6 s</option><option value="1000">1 s</option></select>';
      row.insertAdjacentElement('afterend', r2);
      row.insertAdjacentElement('afterend', r1);
      const sync = () => {
        try {
          document.getElementById('setAudioFollow').checked = AF.on;
          const sel = document.getElementById('setAudioFollowFade');
          sel.value = String(AF.fade);
          if (sel.value !== String(AF.fade)) sel.value = '350';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:591', e); }
      };
      sync();
      settingsBtn.addEventListener('click', () => setTimeout(sync, 0));
      deckSettingsOnCommit(document.getElementById('settingsSave'), () => {
        try {
          const f = parseInt(document.getElementById('setAudioFollowFade').value, 10);
          if (f >= 0) { AF.fade = f; localStorage.setItem('deck_audio_follow_fade', String(f)); }
          const on = document.getElementById('setAudioFollow').checked;
          if (on !== AF.on) afSet(on);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:601', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:603', e); }
  })();

  // ——— Menu, palette, commands ———
  try {
    const menu = document.getElementById('moreMenu');
    const add = (id, text, title, fn, sec) => {
      if (!menu || document.getElementById(id)) return;
      const b = document.createElement('button');
      b.type = 'button'; b.id = id; b.textContent = text; b.title = title;
      b.addEventListener('click', fn);
      const s = (typeof deckMenuSection === 'function') ? deckMenuSection(sec) : null;
      (s || menu).appendChild(b);
    };
    add('latPanelBtn', 'Live latency & spoiler shield…', 'Align live slots to the same delay; blur chat and score on slots that are ahead', () => latPanel(), 'View & slots');
    add('grpPanelBtn', 'Slot groups…', 'Link 2–4 slots: mute, volume, play / pause and quality act together', () => grpPanel(), 'View & slots');
    add('afToggleBtn', 'Audio follows focus', 'Point at a slot to hear it (others fade out)', () => { afSet(!AF.on); try { document.getElementById('afToggleBtn').classList.toggle('active', AF.on); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:619', e); } }, 'Playback');
    try { document.getElementById('afToggleBtn').classList.toggle('active', AF.on); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:620', e); }
    Object.assign(DECK_MENU_ICONS, { latPanelBtn: 'latencyGauge', grpPanelBtn: 'link', afToggleBtn: 'audioFocus' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:622', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Live latency: align live slots on / off', run: () => latSet(!LAT.on), hay: 'latency delay sync align live spoiler behind ahead' },
      { label: 'Live latency & spoiler shield…', run: () => latPanel(), hay: 'latency delay trim align live spoiler shield panel' },
      { label: 'Spoiler shield on / off (slots ahead of the active one)', run: () => shSet(!SH.on), hay: 'spoiler shield blur score chat ahead' },
      { label: 'Spoiler shield: toggle on the active slot', run: () => shForce(activeSlot), hay: 'spoiler shield blur this slot score chat manual' },
      { label: 'Slot groups…', run: () => grpPanel(), hay: 'group link slots together mute volume pause quality' },
      { label: 'Audio follows focus on / off', run: () => afSet(!AF.on), hay: 'audio follow focus hover unmute crossfade' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:632', e); }
  try {
    const __runCmdMv = deckRunCommand;
    deckRunCommand = function(raw) {
      const line = String(raw || '').trim();
      let m = /^\/(latency|sync-live)\b\s*(\w*)/i.exec(line);
      if (m) { const a = (m[2] || '').toLowerCase(); if (a === 'on') latSet(true); else if (a === 'off') latSet(false); else latPanel(); return true; }
      m = /^\/spoiler\b\s*(\w*)\s*(\d*)/i.exec(line);
      if (m) { const a = (m[1] || '').toLowerCase(); if (a === 'on') shSet(true); else if (a === 'off') shSet(false); else if (a === 'slot') shForce(m[2] ? +m[2] - 1 : activeSlot); else shSet(!SH.on); return true; }
      m = /^\/link\b\s*([\d\s]*)$/i.exec(line);
      if (m) {
        const ns = (m[1] || '').trim().split(/\s+/).filter(Boolean).map(x => +x - 1).filter(x => x >= 0 && x < MAX_SLOTS);
        if (ns.length < 2) { grpPanel(); return true; }
        const used = Object.keys(GRP.map).map(k => +GRP.map[k]);
        let g = [0, 1, 2, 3].find(x => used.indexOf(x) < 0);
        if (g == null) g = 0;
        ns.slice(0, 4).forEach(k => { GRP.map[k] = g; });
        grpSave();
        errorLine.textContent = 'Linked slots ' + ns.slice(0, 4).map(k => k + 1).join(', ') + ' as group ' + (g + 1) + '.';
        return true;
      }
      if (/^\/unlink\b/i.test(line)) { GRP.map = {}; grpSave(); errorLine.textContent = 'All slot groups unlinked.'; return true; }
      if (/^\/follow-audio\b/i.test(line)) { afSet(!AF.on); return true; }
      return __runCmdMv.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:657', e); }
  try { if (LAT.on) setTimeout(() => latSet(true), 7000); if (SH.on) setTimeout(() => shTimer(), 7000); setTimeout(grpPaint, 3000); setInterval(grpPaint, 5000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:658', e); }
  try {
    Object.assign(window.__deck25, {
      dkSlotPlay: (i, p) => dkSlotPlay(i, p),
      dkSlotPaused: (i) => dkSlotPaused(i),
      twState: (i) => TWS[i] || null,
      latMeasure: (i) => { const m = latMeasure(i); return m ? { lat: m.lat, raw: m.raw, src: m.src, ctl: m.ctl } : null; },
      latSet: (on) => latSet(on),
      latInfo: () => { const o = {}; Object.keys(LAT.info).forEach(k => { const e = LAT.info[k]; o[k] = { lat: e.lat, state: e.state, behind: e.behind }; }); return o; },
      latTick: () => latAlignTick(),
      latTrimSet: (i, v) => latTrimSet(i, v),
      latPanel: () => !!latPanel(),
      shSet: (on) => shSet(on),
      shForce: (i, on) => shForce(i, on),
      shAhead: () => Object.assign({}, shCompute()),
      shRegionSet: (i, r) => shRegionSet(i, r),
      grpSet: (i, g) => grpSet(i, g),
      grpMembers: (i) => grpMembers(i),
      grpPanel: () => !!grpPanel(),
      afSet: (on) => afSet(on),
      afFocus: (i) => afFocus(i),
      afState: () => ({ on: AF.on, focus: AF.focus }),
      afPoll: (on) => { AF.noPoll = !on; return !AF.noPoll; },
      afPointAt: (x, y) => { const i = AF.slotAt(x, y); AF.seen(i); return i; },
      slotAudible: (i) => !!(slots[i] && !effectiveMuted(i))
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('163-multiview-sync:684', e); }
