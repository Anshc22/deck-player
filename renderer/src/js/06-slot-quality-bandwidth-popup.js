  // ——— Per-slot quality / speed / captions / up-next + bandwidth pause ———
  const PAUSABLE = ['youtube', 'youtube-channel', 'local-video', 'local-audio'];
  // ——— Smart bandwidth pool: cap background quality (480p) before pausing ———
  function deckPoolCandidates(except) {
    const out = [];
    try {
      for (let i = 0; i < layoutCount; i++) {
        if (i === except || i === activeSlot || !slots[i] || slots[i].bwPaused || slots[i]._qCap) continue;
        const k = slots[i].parsed && slots[i].parsed.kind;
        if (k === 'kick-vod' || k === 'twitch-vod' || (k && k.startsWith('local')) || k === 'youtube' || k === 'youtube-channel') out.push(i);
      }
    } catch (e) {}
    out.sort((a, b) => b - a);
    return out;
  }
  function deckQBadge(i, on) {
    try {
      const el = document.getElementById('health' + i);
      if (!el) return;
      if (on) {
        el.textContent = 'Q↓';
        el.className = 'health show warn';
        el.title = 'Quality capped at 480p (' + (slots[i] && slots[i]._qCap === 'stutter' ? 'stutter guard' : 'bandwidth pool') + ') — recovers automatically';
      } else if (slots[i]) {
        setHealth(i, 'ok');
      }
    } catch (e) {}
  }
  function deckDegradeSlot(i, reason) {
    const s = slots[i];
    if (!s || !s.parsed || s._qCap) return false;
    const k = s.parsed.kind;
    try {
      if (k === 'kick-vod' || k === 'twitch-vod' || (k && k.startsWith('local'))) {
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        if (m && m._deckHls && deckApplyKickQuality(m, 480)) {
          s._qCap = reason || 'pool'; s._qCapAt = Date.now();
          deckQBadge(i, true);
          return true;
        }
        return false;
      }
      if (k === 'youtube' || k === 'youtube-channel') {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (f && f.contentWindow) {
          f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: ['large'] }), '*');
          s._qCap = reason || 'pool'; s._qCapAt = Date.now();
          deckQBadge(i, true);
          return true;
        }
      }
    } catch (e) {}
    return false;
  }
  function deckUndegradeSlot(i) {
    const s = slots[i];
    if (!s) return;
    try {
      const k = s.parsed && s.parsed.kind;
      if (k === 'kick-vod' || k === 'twitch-vod' || (k && k.startsWith('local'))) {
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        if (m) deckApplyKickQuality(m, (s.quality && s.quality !== 'auto') ? s.quality : 'auto');
      } else if (k === 'youtube' || k === 'youtube-channel') {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: ['default'] }), '*');
      }
    } catch (e) {}
    s._qCap = null;
    deckQBadge(i, false);
  }
  function deckPoolRecover() {
    try {
      const maxC = appSettings.maxConcurrent || 4;
      const headroom = maxC - countLoaded();
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s._qCap) continue;
        if (s._qCap === 'pool' && headroom > 0) { deckUndegradeSlot(i); return; }
        if (s._qCap === 'stutter' && Date.now() - (s._qCapAt || 0) > 3 * 60 * 1000) { deckUndegradeSlot(i); return; }
      }
    } catch (e) {}
  }
  // Stutter guard: hls.js stall → cap that slot at 480p (cooldown 60s).
  function deckAutoQStall(i) {
    try {
      if (!appSettings.autoQuality) return;
      const s = slots[i];
      if (!s || s._qCap) return;
      if (Date.now() - (s._aqAt || 0) < 60000) return;
      s._aqAt = Date.now();
      if (deckDegradeSlot(i, 'stutter')) errorLine.textContent = 'Stutter guard: capped slot ' + (i + 1) + ' at 480p (recovers automatically).';
    } catch (e) {}
  }
  function ytQualityParam(q) {
    return { '1080': 'hd1080', '720': 'hd720', '480': 'large', '360': 'medium' }[q] || null;
  }
  function twQualityParam(q) {
    // Undocumented but long-standing player.twitch.tv behavior; ignored if unsupported.
    return { '1080': '1080p', '720': '720p', '480': '480p', '360': '360p' }[q] || null;
  }
  function pickBandwidthVictim(target) {
    const maxC = appSettings.maxConcurrent || 4;
    if (countLoaded() < maxC) return -1;
    // Never pause the slot the user is watching — that is the "streams keep
    // pausing" complaint. Only background, pausable slots are candidates.
    for (let i = 0; i < layoutCount; i++) {
      if (i === target || i === activeSlot || !slots[i]) continue;
      if (slots[i].bwPaused) continue;
      if (!PAUSABLE.includes(slots[i].parsed && slots[i].parsed.kind)) continue;
      return i;
    }
    return -1;
  }
  function setBwBadge(i, on) {
    try {
      const el = document.getElementById('health' + i);
      if (!el) return;
      if (on) {
        el.textContent = '⏸ BW';
        el.className = 'health show warn';
        el.title = 'Paused for bandwidth — closes free it (or change max in Settings)';
      } else if (slots[i]) {
        setHealth(i, 'ok');
      }
    } catch (e) {}
  }
  function pauseSlotForBandwidth(i) {
    const s = slots[i];
    if (!s) return;
    s.bwPaused = true;
    try {
      if (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (f) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
      } else if (s.parsed.kind && s.parsed.kind.startsWith('local')) {
        const m = screens[i] && screens[i].querySelector('video, audio');
        if (m) m.pause();
      }
    } catch (e) {}
    setBwBadge(i, true);
    updateSlotChrome();
    errorLine.textContent = 'Bandwidth guard: paused slot ' + (i + 1) + ' (' + (s.label || '') + ') — close a slot to resume it.';
  }
  function resumeBandwidthVictims() {
    const maxC = appSettings.maxConcurrent || 4;
    if (countLoaded() > maxC) return;
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i];
      if (!s || !s.bwPaused) continue;
      s.bwPaused = false;
      try {
        if (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') {
          const f = screens[i] && screens[i].querySelector('iframe');
          if (f) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
        } else if (s.parsed.kind && s.parsed.kind.startsWith('local')) {
          const m = screens[i] && screens[i].querySelector('video, audio');
          if (m && m.paused) m.play().catch(() => {});
        }
      } catch (e) {}
      setBwBadge(i, false);
    }
    updateSlotChrome();
  }
  // Self-healing: if capacity allows, paused-for-bandwidth slots come back on
  // their own (previously they waited for a manual close/paste). Quality caps
  // lift too (pool caps with headroom, stutter caps after 3 min).
  setInterval(() => { try { resumeBandwidthVictims(); } catch (e) {} try { deckPoolRecover(); } catch (e) {} }, 12000);
  // One-shot resume nudge for freshly loaded YouTube slots: autoplay races and
  // live-edge buffering can leave the player paused even though nothing asked
  // it to pause. Never fights a deliberate pause (userPaused / bwPaused).
  function deckNudgeYouTube(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return;
      if (!(s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) return;
      if (s.userPaused || s.bwPaused || pausedGlobal) return;
      const f = screens[i] && screens[i].querySelector('iframe');
      if (!f) return;
      f.contentWindow.postMessage(JSON.stringify({ event: 'listening', channel: 'deck' }), '*');
      f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
    } catch (e) {}
  }
  function deckResumeAllSlots() {
    let n = 0;
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = slots[i];
      if (!s) continue;
      if (s.bwPaused) { s.bwPaused = false; setBwBadge(i, false); }
      s.userPaused = false;
      try {
        if (s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
          const f = screens[i] && screens[i].querySelector('iframe');
          if (f) {
            f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
            f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
          }
        } else if (s.parsed && s.parsed.kind && s.parsed.kind.startsWith('local')) {
          const m = screens[i] && screens[i].querySelector('video, audio');
          if (m && m.paused) m.play().catch(() => {});
        }
      } catch (e) {}
      n++;
    }
    pausedGlobal = false;
    try { syncToggle.classList.add('active'); } catch (e) {}
    updateSlotChrome();
    errorLine.textContent = 'Resumed ' + n + ' slot' + (n === 1 ? '' : 's') + '.';
    return n;
  }
  // Push the remembered per-slot volume to the player as soon as it talks
  // (load-time messages can arrive before the player is ready).
  function applySlotVolume(i) {
    try {
      const s = slots[i];
      if (!s) return;
      let v = (typeof s.volume === 'number') ? s.volume : null;
      if (v == null || !isFinite(v)) {
        try {
          const all = JSON.parse(localStorage.getItem('deck_volmem_v1') || '{}') || {};
          const key = (typeof deckVolMemKey === 'function') ? deckVolMemKey(i, s.parsed) : null;
          if (key && (key in all)) v = parseInt(all[key], 10);
        } catch (e) {}
      }
      if (v == null || !isFinite(v)) return;
      v = Math.max(0, Math.min(100, v));
      if (s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [v] }), '*');
      }
      try {
        const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
        if (sl) {
          sl.value = v;
          const lab = sl.parentElement && sl.parentElement.querySelector('.vol-val');
          if (lab) lab.textContent = String(v);
        }
      } catch (e) {}
    } catch (e) {}
  }
  function slotSpeed(i) {
    const s = slots[i];
    if (s && typeof s.speed === 'number') return s.speed;
    if (s && s.parsed && s.parsed.kind && s.parsed.kind.startsWith('local')) return appSettings.speedLocal || 1;
    return appSettings.speedYoutube || 1;
  }
  function applySlotSpeed(i) {
    const s = slots[i];
    if (!s) return;
    const rate = slotSpeed(i);
    try {
      if (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') {
        const url = s.url;
        setTimeout(() => {
          try {
            if (!slots[i] || slots[i].url !== url) return;
            const f = screens[i] && screens[i].querySelector('iframe');
            if (f) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [rate] }), '*');
          } catch (e) {}
        }, 1600);
      } else if (s.parsed.kind && s.parsed.kind.startsWith('local')) {
        const m = screens[i] && screens[i].querySelector('video, audio');
        if (m) m.playbackRate = rate;
      } else if (s.parsed.kind === 'kick-vod') {
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        if (m) { try { m.playbackRate = rate; } catch (e) {} }
      } else if (s.parsed.kind === 'twitch-vod') {
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        if (m) { try { m.playbackRate = rate; } catch (e) {} }
      }
    } catch (e) {}
  }
  // "Up next" resolution per platform (manual Next always; auto on detectable ends).
  // Up-next autoplay: per-slot override (true/false) wins; undefined follows
  // the global default + per-platform defaults (Settings).
  function deckUpNextPrefs() {
    try {
      const raw = localStorage.getItem('deck_upnext_v1');
      if (raw) {
        const o = JSON.parse(raw);
        if (o && typeof o === 'object') return { def: o.def !== false, plat: (o.plat && typeof o.plat === 'object') ? o.plat : {} };
      }
    } catch (e) {}
    return { def: true, plat: {} };
  }
  function deckUpNextPlat(kind) {
    kind = String(kind || '');
    if (kind.indexOf('youtube') === 0) return 'youtube';
    if (kind.indexOf('twitch') === 0) return 'twitch';
    if (kind.indexOf('kick') === 0) return 'kick';
    if (kind.indexOf('local') === 0) return 'local';
    return 'other';
  }
  function deckAutoNextEffective(i) {
    try {
      const s = slots[i];
      if (s && typeof s.autoNext === 'boolean') return s.autoNext;
      const p = deckUpNextPrefs();
      const k = deckUpNextPlat(s && s.parsed && s.parsed.kind);
      if (p.plat && typeof p.plat[k] === 'boolean') return p.plat[k];
      return p.def !== false;
    } catch (e) { return true; }
  }
  async function playNextInSeries(i) {
    const s = slots[i];
    if (!s || !s.parsed) return;
    const p = s.parsed;
    errorLine.textContent = 'Finding up next…';
    try {
      if (p.kind === 'twitch-vod' && p.video) {
        const cid = String(appSettings.twitchClientId || '').trim();
        if (!cid || !window.deck || !window.deck.fetchJson) { errorLine.textContent = 'Up-next needs Twitch Client-ID in Settings.'; return; }
        const v = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?id=' + encodeURIComponent(p.video));
        const cur = v && v.data && v.data.data && v.data.data[0];
        if (!cur) { errorLine.textContent = 'Could not read current VOD.'; return; }
        const list = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?user_id=' + encodeURIComponent(cur.user_id) + '&type=archive&first=20');
        const arr = (list && list.data && list.data.data) || [];
        arr.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        const at = arr.findIndex(x => x.id === cur.id);
        const nxt = at >= 0 && at + 1 < arr.length ? arr[at + 1] : null;
        if (!nxt) { errorLine.textContent = 'No newer VOD in this series.'; return; }
        loadUrl('https://www.twitch.tv/videos/' + nxt.id, i);
        return;
      }
      if (p.kind === 'kick-vod' && p.video) {
        const ch = p.channel || null;
        if (!ch || !window.deck || !window.deck.fetchJson) {
          errorLine.textContent = ch ? 'Up-next failed.' : 'Up-next needs the channel — paste a kick.com/<channel>/videos/ link.';
          return;
        }
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(ch) + '/videos');
        const arr0 = res && res.data && (Array.isArray(res.data) ? res.data : res.data.data);
        if (!Array.isArray(arr0) || !arr0.length) { errorLine.textContent = 'Could not read channel videos.'; return; }
        const arr = arr0.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        const thumbIds = (it) => {
          const th = it && it.thumbnail && (it.thumbnail.src || it.thumbnail.url || '');
          const m = th && th.match(/video_thumbnails\/([^/]+)\/([^/]+)/);
          return m ? [m[1], m[2]] : [];
        };
        const hit = kickHlsCache[p.video];
        const hlsIds = hit && hit.hls ? (String(hit.hls).match(/\/ivs\/v1\/\d+\/([^/]+)\/\d+\/\d+\/\d+\/\d+\/\d+\/([^/]+)\//) || []).slice(1) : [];
        const at = arr.findIndex(it =>
          (it.video && it.video.uuid === p.video) ||
          (hlsIds.length === 2 && thumbIds(it).join('/') === hlsIds.join('/')));
        const nxt = at >= 0 && at + 1 < arr.length ? arr[at + 1] : null;
        if (!nxt || !nxt.video || !nxt.video.uuid) { errorLine.textContent = 'No newer VOD in this series.'; return; }
        loadUrl('https://kick.com/' + ch + '/videos/' + nxt.video.uuid, i);
        return;
      }
      if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id) {
        // Key-free path first: the channel uploads feed already knows this
        // channel's videos, so "Next" works without a YouTube API key.
        if (window.deck && window.deck.ytChannelVideos) {
          try {
            const cv = await window.deck.ytChannelVideos(p.channelId || p.id);
            const list = (cv && cv.ok && cv.videos) || [];
            if (list.length) {
              const at = list.findIndex(v => v.videoId === p.id);
              if (at >= 0 && at + 1 < list.length) {
                loadUrl('https://www.youtube.com/watch?v=' + list[at + 1].videoId, i);
                return;
              }
              if (at === list.length - 1) { errorLine.textContent = 'That was the newest upload from this channel.'; return; }
            }
          } catch (e) {}
        }
        const key = String(appSettings.youtubeApiKey || '').trim();
        if (!key || !window.deck || !window.deck.fetchJson) { errorLine.textContent = 'Up-next needs YouTube API key in Settings.'; return; }
        let chId = p.channelId || null;
        if (!chId) {
          const v = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/videos?part=snippet&id=' + encodeURIComponent(p.id) + '&key=' + encodeURIComponent(key));
          chId = v && v.data && v.data.items && v.data.items[0] && v.data.items[0].snippet && v.data.items[0].snippet.channelId;
        }
        if (!chId) { errorLine.textContent = 'Could not resolve channel.'; return; }
        const ch = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=' + encodeURIComponent(chId) + '&key=' + encodeURIComponent(key));
        const upId = ch && ch.data && ch.data.items && ch.data.items[0] && ch.data.items[0].contentDetails && ch.data.items[0].contentDetails.relatedPlaylists && ch.data.items[0].contentDetails.relatedPlaylists.uploads;
        if (!upId) { errorLine.textContent = 'No uploads playlist found.'; return; }
        const pl = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=' + encodeURIComponent(upId) + '&maxResults=25&key=' + encodeURIComponent(key));
        const items = (pl && pl.data && pl.data.items) || [];
        const at = items.findIndex(it => it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId === p.id);
        const nxt = at >= 0 && at + 1 < items.length ? items[at + 1] : items[0];
        const nid = nxt && nxt.snippet && nxt.snippet.resourceId && nxt.snippet.resourceId.videoId;
        if (!nid || nid === p.id) { errorLine.textContent = 'No next upload found.'; return; }
        loadUrl('https://www.youtube.com/watch?v=' + nid, i);
        return;
      }
      if (p.kind && p.kind.startsWith('local')) {
        if (ytQueue.length && ytQueueIndex + 1 < ytQueue.length) { playQueueIndex(ytQueueIndex + 1); return; }
        errorLine.textContent = 'Nothing after this in the queue.';
        return;
      }
      errorLine.textContent = 'Up-next is available for YouTube, Twitch VODs and local files.';
    } catch (e) {
      errorLine.textContent = 'Up-next failed: ' + String((e && e.message) || e).slice(0, 120);
    }
  }

  // ——— Slot settings popup (⚙): quality / speed / captions / up-next ———
  let slotPopupEl = null, slotPopupSlot = -1;
  function closeSlotPopup() {
    try { if (slotPopupEl) slotPopupEl.remove(); } catch (e) {}
    slotPopupEl = null;
    slotPopupSlot = -1;
  }
  function rebuildSlotMedia(i) {
    const s = slots[i];
    if (!s || !s.parsed) return;
    try {
      if ((s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
        if (s.quality && s.quality !== 'auto') s.parsed._vq = ytQualityParam(s.quality);
        else delete s.parsed._vq;
        if (s.cc) s.parsed._cc = 1;
        else delete s.parsed._cc;
      }
      if ((s.parsed.kind === 'twitch' || s.parsed.kind === 'twitch-vod')) {
        if (s.quality && s.quality !== 'auto') s.parsed._tq = twQualityParam(s.quality);
        else delete s.parsed._tq;
      }
      try { destroySlotMedia(i); } catch (e) {}
      screens[i].innerHTML = '';
      screens[i].appendChild(buildIframe(s.parsed, !!s.muted));
      wireHealth(i, screens[i].querySelector('iframe, webview, video, audio'));
      try { deckAttachSlotAudio(i); } catch (e) {}
      applySlotSpeed(i);
      updateSlotChrome();
      try { deckChaptersRefresh(i); } catch (e) {}
    } catch (e) {}
  }
  function openSlotPopup(i, anchorBtn) {
    const s = slots[i];
    if (!s) return;
    if (slotPopupEl && slotPopupSlot === i) { closeSlotPopup(); return; }
    closeSlotPopup();
    slotPopupSlot = i;
    const kind = (s.parsed && s.parsed.kind) || '';
    const isYT = kind === 'youtube' || kind === 'youtube-channel';
    const isTW = kind === 'twitch' || kind === 'twitch-vod';
    const isLocal = kind && kind.startsWith('local');
    const isKickVod = kind === 'kick-vod';
    const isTwitchVod = kind === 'twitch-vod';
    const canQ = isYT || isTW || isKickVod;
    const canSpeed = isYT || isLocal || isKickVod || isTwitchVod;
    const canCC = isYT;
    const canNext = isYT || kind === 'twitch-vod' || isLocal || isKickVod;
    const pop = document.createElement('div');
    pop.className = 'slot-popup';
    const qOpts = isTW ? ['auto', '1080', '720', '480', '360'] : ['auto', '1080', '720', '480', '360'];
    const qLabel = v => v === 'auto' ? (isTW ? 'Auto' : 'Auto') : v + 'p';
    let html = '<div class="slot-popup-title">Slot ' + (i + 1) + ' · ' + (s.label || kind) + '</div>';
    html += '<div class="slot-popup-row"><span>Quality</span><span class="slot-popup-opts" data-k="quality">' +
      qOpts.map(v => '<button type="button" data-v="' + v + '" class="' + ((s.quality || 'auto') === v ? 'on' : '') + '"' + (canQ ? '' : ' disabled') + '>' + qLabel(v) + '</button>').join('') + '</span></div>';
    if (!canQ) html += '<div class="slot-popup-note">Quality is embedded-controlled for this source.</div>';
    html += '<div class="slot-popup-row"><span>Speed</span><span class="slot-popup-opts" data-k="speed">' +
      '<input type="range" id="slotSpeedSlider" min="0" max="3" step="0.01" value="' + slotSpeed(i).toFixed(2) + '"' + (canSpeed ? '' : ' disabled') + ' style="width:130px;accent-color:var(--focus)" title="0 to 3× in 0.01 steps">' +
      '<span class="slot-popup-note" id="slotSpeedVal" style="margin:0;min-width:44px;text-align:right">' + slotSpeed(i).toFixed(2) + '×</span></span></div>';
    if (!canSpeed) html += '<div class="slot-popup-note">Speed needs a YouTube / local / Kick VOD player (live embeds have no speed API).</div>';
    html += '<div class="slot-popup-row"><span>Captions</span><span class="slot-popup-opts" data-k="cc">' +
      '<button type="button" data-v="1" class="' + (s.cc ? 'on' : '') + '"' + (canCC ? '' : ' disabled') + '>CC on</button>' +
      '<button type="button" data-v="0" class="' + (!s.cc ? 'on' : '') + '"' + (canCC ? '' : ' disabled') + '>Off</button></span></div>';
    html += '<div class="slot-popup-row"><span>Up-next</span><span class="slot-popup-opts" data-k="autoNext">' +
      '<button type="button" data-v="auto" class="' + (s.autoNext === undefined ? 'on' : '') + '"' + (canNext ? '' : ' disabled') + '>Auto</button>' +
      '<button type="button" data-v="1" class="' + (s.autoNext === true ? 'on' : '') + '"' + (canNext ? '' : ' disabled') + '>On</button>' +
      '<button type="button" data-v="0" class="' + (s.autoNext === false ? 'on' : '') + '"' + (canNext ? '' : ' disabled') + '>Off</button>' +
      (canNext ? '<button type="button" data-v="next">Next ▶</button>' : '') + '</span></div>';
    html += '<div class="slot-popup-row"><span>Sleep</span><span class="slot-popup-opts" data-k="sleep">' +
      '<button type="button" data-v="0" class="' + (!s.slotSleepUntil ? 'on' : '') + '">Off</button>' +
      '<button type="button" data-v="15">15</button>' +
      '<button type="button" data-v="30">30</button>' +
      '<button type="button" data-v="60">60</button>' +
      '<button type="button" data-v="custom">…</button></span></div>';
    try {
      if (s.slotSleepUntil) {
        const left = Math.max(0, Math.round((s.slotSleepUntil - Date.now()) / 1000));
        const ends = (typeof deckSleepClock === 'function') ? deckSleepClock(s.slotSleepUntil) : '';
        html += '<div class="slot-popup-note">⏱ Slot sleeps in ' + fmtTime(left) + (ends ? ' (ends ' + ends + ')' : '') + '.</div>';
      }
    } catch (e) {}
    // Platform extras: like/sub/chapters/details (YT), events/follow (Twitch), modes (Kick), recap (VODs).
    const isKick = kind === 'kick';
    const isYTVideo = kind === 'youtube' && s.parsed && s.parsed.id;
    const isYTChan = kind === 'youtube-channel';
    let extras = '';
    if (isYTVideo) extras += '<button type="button" data-v="like">♥ Like</button><button type="button" data-v="chapters">Chapters</button><button type="button" data-v="details">Details</button>';
    if (isYTVideo || isYTChan) extras += '<button type="button" data-v="sub">Subscribe ±</button>';
    if (isTW && kind === 'twitch') extras += '<button type="button" data-v="events">Events</button><button type="button" data-v="follow">Follow ±</button>';
    if (isKick) extras += '<button type="button" data-v="modes">Chat modes</button>';
    // Follow / unfollow on Kick, and on the channel behind a Twitch / Kick VOD.
    if (isKick || kind === 'kick-vod' || kind === 'twitch-vod') extras += '<button type="button" data-v="follow">Follow ±</button>';
    if (isYTVideo || isKickVod || isTwitchVod || isLocal) extras += '<button type="button" data-v="recap">Recap ⚡</button>';
    try { if (typeof deckSlotChannel === 'function' && deckSlotChannel(i)) extras += '<button type="button" data-v="chandef">Channel default</button>'; } catch (ed) {}
    if (extras) html += '<div class="slot-popup-row"><span>Extras</span><span class="slot-popup-opts" data-k="extras">' + extras + '</span></div><div class="slot-popup-note" id="slotExtrasOut"></div>';
    if (s.bwPaused) html += '<div class="slot-popup-note">⏸ Paused for bandwidth — close another slot to resume.</div>';
    const zz = deckZoomState(i) || { mode: 'fit', z: 1, x: 0, y: 0 };
    html += '<div class="slot-popup-row"><span>Zoom</span><span class="slot-popup-opts" data-k="zoom">' +
      ['fit', 'fill', 'stretch'].map(m => '<button type="button" data-v="mode:' + m + '" class="' + (zz.mode === m ? 'on' : '') + '">' + m + '</button>').join('') +
      '<button type="button" data-v="zin">+</button><button type="button" data-v="zout">−</button>' +
      '<button type="button" data-v="reset">1:1</button></span></div>';
    html += '<div class="slot-popup-row"><span>Pan</span><span class="slot-popup-opts" data-k="zoom">' +
      '<button type="button" data-v="left">←</button><button type="button" data-v="up">↑</button>' +
      '<button type="button" data-v="down">↓</button><button type="button" data-v="right">→</button></span></div>';
    html += '<div class="slot-popup-row"><span>Name</span><span class="slot-popup-opts" data-k="name">' +
      '<button type="button" data-v="rename">' + escHtml(s.customLabel ? s.customLabel.slice(0, 14) : 'Rename…') + '</button>' +
      (s.customLabel ? '<button type="button" data-v="clearname">×</button>' : '') + '</span></div>';
    html += '<div class="slot-popup-row"><span>Color</span><span class="slot-popup-opts" data-k="color">' +
      ['#ff5a36', '#ffb64a', '#53fc18', '#4fc3ff', '#9147ff', '#ff6ad5'].map(c =>
        '<button type="button" class="sw' + (s.color === c ? ' on' : '') + '" data-v="' + c + '" title="' + c + '" aria-label="Color ' + c + '" style="background:' + c + '33;border-color:' + c + '">●</button>').join('') +
      '<button type="button" class="sw sw-none' + (!s.color ? ' on' : '') + '" data-v="" title="No color" aria-label="No color"></button></span></div>';
    try {
      const loaded = [];
      for (let k = 0; k < MAX_SLOTS; k++) {
        if (k !== i && slots[k]) loaded.push('<button type="button" data-v="' + k + '">' + escHtml(deckSlotDisplayName(k)) + '</button>');
      }
      html += '<div class="slot-popup-row"><span>Note</span><input type="text" class="note-input" id="slotNoteInp" placeholder="Note for this slot…" autocomplete="off" value="' + escHtml(s.note || '') + '"></div>';
    html += '<div class="slot-popup-row"><span>Tags</span><input type="text" class="note-input" id="slotTagsInp" placeholder="tag1, tag2…" autocomplete="off" value="' + escHtml(s.tags || '') + '"></div>';
    html += '<div class="slot-popup-row" title="Volume this slot drops to when another slot becomes active (audio focus: duck others). Auto uses the global amount."><span>Duck to</span><span class="slot-popup-opts" data-k="duck">' +
      '<button type="button" data-v="auto" class="' + (s.duckLevel == null ? 'on' : '') + '">Auto</button>' +
      [0.1, 0.2, 0.3, 0.5].map(v => '<button type="button" data-v="' + v + '" class="' + (s.duckLevel === v ? 'on' : '') + '">' + Math.round(v * 100) + '%</button>').join('') + '</span></div>';
    html += '<div class="slot-popup-row" title="Play this slot\'s picture with the sound of another slot"><span>Audio from</span><span class="slot-popup-opts" data-k="audiofrom">' +
        '<button type="button" data-v="-1" class="' + (deckAudioFrom(i) < 0 ? 'on' : '') + '">This slot</button>' + loaded.join('') + '</span></div>';
    } catch (e) {}
    pop.innerHTML = html;
    document.body.appendChild(pop);
    slotPopupEl = pop;
    try {
      const spd = pop.querySelector('#slotSpeedSlider');
      const spdVal = pop.querySelector('#slotSpeedVal');
      if (spd) spd.addEventListener('input', () => {
        const c = slots[i];
        if (!c) return;
        const v = Math.max(0, Math.min(3, Math.round(parseFloat(spd.value || '1') * 100) / 100));
        c.speed = v;
        applySlotSpeed(i);
        if (spdVal) spdVal.textContent = v.toFixed(2) + '×';
        errorLine.textContent = 'Speed ' + v.toFixed(2) + '× on slot ' + (i + 1) + '.';
      });
    } catch (e) {}
    try {
      const noteInp = pop.querySelector('#slotNoteInp');
      if (noteInp) noteInp.addEventListener('change', () => {
        const c = slots[i];
        if (c) {
          c.note = String(noteInp.value || '').slice(0, 120);
          try { deckSlotNoteSet(c.url, c.note, c.tags, c.label); } catch (e) {}
          try { updateSlotChrome(); } catch (e2) {}
        }
      });
      const tagsInp = pop.querySelector('#slotTagsInp');
      if (tagsInp) tagsInp.addEventListener('change', () => {
        const c = slots[i];
        if (c) {
          c.tags = String(tagsInp.value || '').slice(0, 120);
          try { deckSlotNoteSet(c.url, c.note, c.tags, c.label); } catch (e) {}
          try { updateSlotChrome(); } catch (e2) {}
        }
      });
    } catch (e) {}
    try {
      const r = (anchorBtn || document.querySelector('.screen-frame[data-slot="' + i + '"] .slot-settings-btn')).getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(window.innerWidth - 322, r.left - 120)) + 'px';
      pop.style.top = Math.max(8, Math.min(window.innerHeight - 260, r.bottom + 6)) + 'px';
      // Tall popup: lift it so it fits (it scrolls past the window height).
      requestAnimationFrame(() => { try { const h = pop.offsetHeight; const t = parseFloat(pop.style.top) || 8; if (t + h > window.innerHeight - 12) pop.style.top = Math.max(12, window.innerHeight - 12 - h) + 'px'; } catch (e) {} });
    } catch (e) {}
    pop.addEventListener('mousedown', (e) => e.stopPropagation());
    pop.addEventListener('click', (e) => e.stopPropagation());
    pop.querySelectorAll('.slot-popup-opts').forEach(group => {
      const key = group.getAttribute('data-k');
      group.querySelectorAll('button').forEach(b => {
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const v = b.getAttribute('data-v');
          const cur = slots[i];
          if (!cur) { closeSlotPopup(); return; }
          if (v === 'next') { closeSlotPopup(); playNextInSeries(i); return; }
          if (key === 'quality') {
            cur.quality = v;
            const nativeHere = cur.parsed && (cur.parsed.kind === 'kick-vod' || cur.parsed.kind === 'twitch-vod') &&
              screens[i] && screens[i].querySelector('.nv-main');
            if (nativeHere) {
              deckSetKickQuality(i, v);
            } else {
              rebuildSlotMedia(i);
              errorLine.textContent = v === 'auto' ? 'Quality: auto' : 'Quality set to ' + v + 'p (stream reloaded).';
            }
          } else if (key === 'speed') {
            cur.speed = parseFloat(v);
            applySlotSpeed(i);
            errorLine.textContent = 'Speed ' + v + '× on slot ' + (i + 1) + '.';
          } else if (key === 'cc') {
            cur.cc = v === '1';
            rebuildSlotMedia(i);
            errorLine.textContent = cur.cc ? 'Captions on (stream reloaded).' : 'Captions off.';
          } else if (key === 'autoNext') {
            if (v === 'auto') { delete cur.autoNext; }
            else cur.autoNext = v === '1';
            const eff = deckAutoNextEffective(i);
            errorLine.textContent = 'Up-next ' + (cur.autoNext === undefined ? 'follows defaults (now ' + (eff ? 'on' : 'off') + ')' : (cur.autoNext ? 'forced on' : 'forced off')) + ' for slot ' + (i + 1) + '.';
            try { openSlotPopupRefresh(i); } catch (e) {}
          } else if (key === 'duck') {
            if (v === 'auto') { delete cur.duckLevel; }
            else cur.duckLevel = Math.max(0.05, Math.min(1, parseFloat(v) || 0.3));
            try { deckApplyAudioFocus(); } catch (e) {}
            errorLine.textContent = 'Slot ' + (i + 1) + ' duck level: ' + (cur.duckLevel == null ? 'global (' + Math.round(deckDuckAmount(i) * 100) + '%)' : Math.round(cur.duckLevel * 100) + '%') + '.';
            try { openSlotPopupRefresh(i); } catch (e) {}
          } else if (key === 'sleep') {
            if (v === 'custom') { closeSlotPopup(); deckAskSlotSleep(i); return; }
            deckSetSlotSleep(i, parseFloat(v));
          } else if (key === 'zoom') {
            const z = deckZoomState(i);
            if (z) {
              if (v.indexOf('mode:') === 0) { const m = v.slice(5); z.mode = m; if (m !== 'custom') { z.z = 1; z.x = 0; z.y = 0; } }
              else if (v === 'zin') { z.mode = 'custom'; z.z = Math.max(1, Math.min(4, Math.round((z.z + 0.1) * 20) / 20)); }
              else if (v === 'zout') { z.mode = 'custom'; z.z = Math.max(1, Math.min(4, Math.round((z.z - 0.1) * 20) / 20)); if (z.z === 1) { z.x = 0; z.y = 0; } }
              else if (v === 'reset') { z.mode = 'fit'; z.z = 1; z.x = 0; z.y = 0; }
              else if (v === 'left') deckZoomPan(i, -5, 0);
              else if (v === 'right') deckZoomPan(i, 5, 0);
              else if (v === 'up') deckZoomPan(i, 0, -5);
              else if (v === 'down') deckZoomPan(i, 0, 5);
              if (v === 'zin' || v === 'zout' || v === 'reset' || v.indexOf('mode:') === 0) deckApplyZoom(i);
              errorLine.textContent = 'Slot ' + (i + 1) + ' zoom: ' + z.mode + (z.mode === 'custom' ? ' ' + z.z.toFixed(1) + '×' : '') + '.';
            }
          } else if (key === 'name') {
            if (v === 'clearname') {
              const s2 = slots[i];
              if (s2) { delete s2.customLabel; deckSlotMetaSave(s2); }
              deckPaintSlotLabels();
            } else {
              closeSlotPopup();
              deckRenameSlot(i);
              return;
            }
          } else if (key === 'color') {
            deckSetSlotColor(i, v || null);
          } else if (key === 'audiofrom') {
            deckSetAudioFrom(i, parseInt(v, 10));
          } else if (key === 'extras') {
            closeSlotPopup();
            if (v === 'like') deckSlotLike(i);
            else if (v === 'sub') deckSlotSubToggle(i);
            else if (v === 'chapters') deckSlotChapters(i);
            else if (v === 'details') deckSlotDetails(i);
            else if (v === 'events') deckSlotEvents(i);
            else if (v === 'follow') deckSlotFollowToggle(i);
            else if (v === 'modes') deckSlotModes(i);
            else if (v === 'recap') deckOpenRecap(i);
            else if (v === 'chandef') { try { chDefFromSlot(i); } catch (err2) {} }
            return;
          }
          updateSlotChrome();
          openSlotPopupRefresh(i);
        });
      });
    });
  }
  function openSlotPopupRefresh(i) {
    try {
      const btn = document.querySelector('.screen-frame[data-slot="' + i + '"] .slot-settings-btn');
      openSlotPopupForce(i, btn);
    } catch (e) {}
  }
  function openSlotPopupForce(i, btn) {
    closeSlotPopup();
    openSlotPopup(i, btn);
  }
