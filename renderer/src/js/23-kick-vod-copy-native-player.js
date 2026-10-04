  // ——— Kick VOD HLS (no iframe embed exists; play API source via hls.js) ———
  const kickHlsCache = {};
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
  } catch (e) {}
  function kickHlsPersist() {
    try {
      const out = {}, now = Date.now();
      Object.keys(kickHlsCache).forEach(k => {
        const e = kickHlsCache[k];
        if (e && e.hls) out[k] = { hls: e.hls, title: e.title || null, ts: now };
      });
      localStorage.setItem(KICK_HLS_Persist_KEY, JSON.stringify(out));
    } catch (e) {}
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
      const m = String(u || '').match(/kick\.com\/([A-Za-z0-9_]+)\/videos\//i);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }
  const kickChatMeta = {};
  async function resolveKickHls(uuid, rawUrl, channel) {
    if (!uuid) return null;
    const hit = kickHlsCache[uuid];
    if (hit && hit.hls) return hit;
    // Fast path: direct video record (uuids from kick.com/video/<uuid> links).
    if (window.deck && window.deck.fetchJson) {
      try {
        const res = await window.deck.fetchJson('https://kick.com/api/v1/video/' + encodeURIComponent(uuid));
        const d = res && res.data;
        if (d && d.source) {
          const out = { hls: d.source, title: kickVodTitle(d) };
          kickHlsCache[uuid] = out;
          try { kickHlsPersist(); } catch (e) {}
          try {
            const ls = d.livestream || {};
            const st = ls.start_time ? Date.parse(String(ls.start_time).replace(' ', 'T').replace(/(\+00:00|Z)$/, 'Z')) : NaN;
            if (ls.channel_id && isFinite(st)) kickChatMeta[uuid] = { channelId: ls.channel_id, vodStartMs: st };
          } catch (e) {}
          return out;
        }
      } catch (e) {}
    }
    // Slow path: /<channel>/videos/<page-uuid> links resolve only through the
    // watch page itself — a hidden window captures its master playlist.
    if (window.deck && window.deck.resolveKickVod && rawUrl) {
      try {
        errorLine.textContent = 'Resolving Kick VOD… (one-time page check, ~10s)';
        const r = await window.deck.resolveKickVod(rawUrl);
        if (r && r.ok && r.hls) {
          const ch = channel || kickChannelFromUrl((r && r.finalUrl) || rawUrl);
          const meta = ch ? await kickVodMeta(ch, r.hls) : null;
          const title = meta && meta.title;
          const out = { hls: r.hls, title };
          kickHlsCache[uuid] = out;
          try { kickHlsPersist(); } catch (e) {}
          if (meta && meta.channelId && meta.vodStartMs) {
            kickChatMeta[uuid] = { channelId: meta.channelId, vodStartMs: meta.vodStartMs };
          }
          errorLine.textContent = '';
          return out;
        }
      } catch (e) {}
    }
    return null;
  }
  function deckAttachHlsVideo(v, hlsUrl, tag) {
    tag = tag || 'Video';
    try { if (v._deckHls) { try { v._deckHls.destroy(); } catch (e) {} v._deckHls = null; } } catch (e) {}
    try {
      if (window.Hls && typeof Hls.isSupported === 'function' && Hls.isSupported() && /^https?:/i.test(hlsUrl)) {
        const hls = new Hls({ enableWorker: true, backBufferLength: 30 });
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (data && data.fatal) {
            try { errorLine.textContent = tag + ' VOD playback error - use Retry in the slot.'; } catch (err) {}
            try { hls.destroy(); } catch (err) {}
            try { if (v) v._deckHls = null; } catch (err) {}
            return;
          }
          // Stutter guard: buffer stalls step the slot down to 480p.
          try {
            if (data && (data.details === 'bufferStalledError' || data.details === 'bufferNudgeOnStall')) {
              let si = -1;
              for (let k = 0; k < MAX_SLOTS; k++) {
                const mv = screens[k] && (screens[k].querySelector('.nv-main') || screens[k].querySelector('video'));
                if (mv === v) { si = k; break; }
              }
              if (si >= 0 && typeof deckAutoQStall === 'function') deckAutoQStall(si);
            }
          } catch (err) {}
        });
        hls.loadSource(hlsUrl);
        hls.attachMedia(v);
        v._deckHls = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          try { if (v && v._deckQuality && v._deckQuality !== 'auto') deckApplyKickQuality(v, v._deckQuality); } catch (e) {}
        });
      } else if (v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl')) {
        v.src = hlsUrl;
      } else {
        errorLine.textContent = 'HLS playback unavailable (player library failed to load).';
        return;
      }
      const pr = v.play && v.play();
      if (pr && pr.catch) pr.catch(() => {});
    } catch (e) {}
  }
  // Kick VOD quality: seamless hls.js level switch (no reload).
  function deckApplyKickQuality(v, q) {
    try {
      if (v) v._deckQuality = q;
      const h = v && v._deckHls;
      if (!h || !h.levels || !h.levels.length) return false;
      if (!q || q === 'auto') { try { h.currentLevel = -1; } catch (e) {} return true; }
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
      try { h.currentLevel = best; } catch (e) {}
      return true;
    } catch (e) { return false; }
  }
  function deckSetKickQuality(i, q) {
    const s = slots[i];
    if (!s) return;
    s.quality = q;
    const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
    if (m) deckApplyKickQuality(m, q);
    errorLine.textContent = (!q || q === 'auto') ? 'Quality: auto' : 'Quality set to ' + q + 'p (applies live, no reload).';
  }
  function destroySlotMedia(i) {
    try { deckTeardownSlotAudio(i); } catch (e) {}
    try {
      const all = screens[i] && screens[i].querySelectorAll('video, audio');
      all.forEach(m => {
        try { if (m._deckHls) m._deckHls.destroy(); } catch (e) {}
        m._deckHls = null;
        try { if (m._deckDash) { m._deckDash.reset(); m._deckDash = null; } } catch (e) {}
        try { m.pause(); } catch (e) {}
        try { m.removeAttribute('src'); } catch (e) {}
      });
    } catch (e) {}
    // Webviews: stop loading BEFORE detachment. Ripping a live guest out of
    // the DOM makes Electron's own disconnectedCallback throw async
    // "Invalid guestInstanceId" noise — an idle guest destroys cleanly.
    // (Do NOT navigate to about:blank here: the extra navigation fails with
    // ERR_FAILED and adds its own console error.)
    try {
      const guests = screens[i] && screens[i].querySelectorAll('webview');
      guests.forEach(w => {
        try { if (typeof w.stop === 'function') w.stop(); } catch (e) {}
      });
    } catch (e) {}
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
      } catch (err) {}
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
      } catch (err) {}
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
          } catch (err) {}
          if (touched) {
            try { saveRecent(); } catch (err) {}
            try { saveQueue(); } catch (err) {}
            try { renderChips(); } catch (err) {}
            try { renderQueue(); } catch (err) {}
            try { updateSlotChrome(); } catch (err) {}
            try { updateSlotPicker(); } catch (err) {}
          }
          try {
            for (let si = 0; si < MAX_SLOTS; si++) {
              if (screens[si] && screens[si].contains(v) && slots[si]) {
                try { attachResumeRestore(v, slots[si].url, label); } catch (err) {}
                try {
                  const q = slots[si].quality;
                  if (q && q !== 'auto') deckApplyKickQuality(v, q);
                } catch (err) {}
                try { v.playbackRate = slotSpeed(si); } catch (err) {}
                break;
              }
            }
          } catch (err) {}
        }
      }
    } catch (e) {}
  }
  // Pre-resolve before the inner loadUrl chain builds the slot, so first
  // paint already has the stream + a real title. Dead links stop here.
  const __loadUrlKickHls = loadUrl;
  loadUrl = async function(raw, targetSlot) {
    try {
      let parsed = null;
      try { parsed = parseUrl(raw); } catch (e) {}
      if (parsed && parsed.kind === 'kick-vod' && parsed.video &&
          !(kickHlsCache[parsed.video] && kickHlsCache[parsed.video].hls)) {
        errorLine.textContent = 'Resolving Kick VOD…';
        const r = await resolveKickHls(parsed.video, raw, parsed.channel);
        if (!r || !r.hls) {
          errorLine.textContent = 'Kick VOD not found — it may be deleted, private, or sub-only.';
          return;
        }
        errorLine.textContent = '';
      }
    } catch (e) {}
    return __loadUrlKickHls(raw, targetSlot);
  };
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
        } catch (err) {}
        try { if (typeof updateSlotChrome === 'function') updateSlotChrome(); } catch (err) {}
        try { if (typeof updateSlotPicker === 'function') updateSlotPicker(); } catch (err) {}
      }
    } catch (e) {}
  }
  const __loadUrlKickVod = loadUrl;
  loadUrl = async function(raw, targetSlot) {
    const out = await __loadUrlKickVod(raw, targetSlot);
    try {
      const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
      const s = slots[slot];
      if (s && s.parsed && s.parsed.kind === 'kick-vod') enrichKickVodTitle(slot);
    } catch (e) {}
    return out;
  };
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
        } catch (e) {}
        return __wdProbeTarget(parsed);
      };
    }
  } catch (e) {}
  // ——— Copy URLs: queue ⧉ button + right-click menu (queue, chips, slots, dash) ———
  let deckCopyMsgTimer = null;
  function deckCopyMsg(t) {
    try {
      errorLine.textContent = t;
      clearTimeout(deckCopyMsgTimer);
      deckCopyMsgTimer = setTimeout(() => { if (errorLine.textContent === t) errorLine.textContent = ''; }, 2500);
    } catch (e) {}
  }
  async function deckCopyUrl(url, title) {
    url = String(url || '');
    if (!url) return false;
    try {
      await navigator.clipboard.writeText(url);
      deckCopyMsg('Copied URL');
      return true;
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) { deckCopyMsg('Copied URL'); return true; }
    } catch (e) {}
    try { input.value = url; input.focus(); input.select(); } catch (err) {}
    deckCopyMsg('Copy blocked — URL placed in the address bar, press Ctrl+C');
    return false;
  }
  let deckCopyMenuEl = null;
  function deckHideCopyMenu() {
    if (deckCopyMenuEl) { try { deckCopyMenuEl.remove(); } catch (e) {} deckCopyMenuEl = null; }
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
        const idx = Array.from(queueList.querySelectorAll('.queue-item')).indexOf(row);
        const item = (idx >= 0 && ytQueue[idx]) || null;
        url = (item && item.url) || row.dataset.url || null;
        if (item) { try { title = fullTitle(item); } catch (err) {} }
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
    } catch (err) {}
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
  function deckFlashMsg(t) {
    try {
      errorLine.textContent = t;
      clearTimeout(deckFlashTimer);
      deckFlashTimer = setTimeout(() => { if (errorLine.textContent === t) errorLine.textContent = ''; }, 1800);
    } catch (e) {}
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
          ? 'Speed needs the native Twitch player — set a Twitch Client-ID in Settings.'
          : 'Speed is not available here.';
        return false;
      }
      if (m) { try { m.playbackRate = next; } catch (e) {} }
    } else {
      applySlotSpeed(activeSlot);
    }
    deckFlashMsg('Speed ' + next + '× · slot ' + (activeSlot + 1));
    try { if (slotPopupEl && slotPopupSlot === activeSlot) openSlotPopupRefresh(activeSlot); } catch (e) {}
    try { updateSlotChrome(); } catch (e) {}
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
    } catch (e) {}
  }
  function deckPlayActive(mode) {
    const t = deckActiveAV();
    if (!t) {
      errorLine.textContent = 'No controllable video in the active slot (live embeds are player-controlled).';
      return false;
    }
    if (t.type === 'media') {
      if (mode === 'play') { t.slot.userPaused = false; const p = t.el.play && t.el.play(); if (p && p.catch) p.catch(() => {}); }
      else if (mode === 'pause') { t.slot.userPaused = true; try { t.el.pause(); } catch (e) {} }
      else { if (t.el.paused) { t.slot.userPaused = false; const p = t.el.play && t.el.play(); if (p && p.catch) p.catch(() => {}); } else { t.slot.userPaused = true; try { t.el.pause(); } catch (e) {} } }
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
        try { deckVodChatNudge(activeSlot); } catch (e) {}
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
    deckYtCommand(t.el, 'seekTo', [next, true]);
    t.slot.ytTime = next;
    deckFlashMsg((dir < 0 ? '⏪ -' : '⏩ +') + step + 's → ' + fmtTime(next));
    try { deckVodChatNudge(activeSlot); } catch (e) {}
    return true;
  }

  function deckAttachPreviewHls(pv, hlsUrl, now) {
    try {
      if (!pv || pv._deckHls || !hlsUrl) return;
      // The seek-preview stream is a second player per slot: only start it
      // when the pointer first reaches the seek bar.
      if (!now) {
        pv._pvHlsUrl = hlsUrl;
        const prog = pv.parentElement && pv.parentElement.querySelector('.nv-progress');
        if (prog && !prog._pvLazy) {
          prog._pvLazy = true;
          prog.addEventListener('pointerenter', () => { try { deckAttachPreviewHls(pv, pv._pvHlsUrl, true); } catch (e) {} }, { once: true });
          return;
        }
        if (prog) return;
      }
      if (window.Hls && typeof Hls.isSupported === 'function' && Hls.isSupported()) {
        const h = new Hls({ enableWorker: true, backBufferLength: 10, maxBufferLength: 8, capLevelToPlayerSize: true });
        h.loadSource(hlsUrl);
        h.attachMedia(pv);
        pv._deckHls = h;
      } else if (pv.canPlayType && pv.canPlayType('application/vnd.apple.mpegurl')) {
        pv.src = hlsUrl;
      }
    } catch (e) {}
  }
  // ——— Native player with hover seek preview (Kick VOD HLS + local video) ———
  function deckBuildNativePlayer(opts) {
    opts = opts || {};
    const wrap = document.createElement('div');
    wrap.className = 'nv-wrap';
    // opts.video: an already-buffered element (queue pre-buffer) — adopted
    // as-is so the next item starts instantly instead of loading again.
    const adopted = !!(opts.video && (opts.video._deckHls || opts.video.src));
    const v = adopted ? opts.video : document.createElement('video');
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
    playBtn.type = 'button'; playBtn.textContent = '▶'; playBtn.title = 'Play / pause (K)';
    const timeEl = document.createElement('span');
    timeEl.className = 'nv-time'; timeEl.textContent = '0:00 / 0:00';
    const prog = document.createElement('div');
    prog.className = 'nv-progress'; prog.title = 'Seek (J / L)';
    prog.innerHTML = '<div class="nv-track"><div class="nv-played"></div></div><div class="nv-spikes"></div>' +
      '<canvas class="nv-preview" width="160" height="90"></canvas><div class="nv-bubble"></div><div class="nv-pvspin"></div>';
    const fullBtn = document.createElement('button');
    fullBtn.type = 'button'; fullBtn.textContent = '⛶'; fullBtn.title = 'Fullscreen';
    bar.appendChild(playBtn); bar.appendChild(timeEl); bar.appendChild(prog); bar.appendChild(fullBtn);
    wrap.appendChild(bar);

    const track = prog.querySelector('.nv-track');
    const played = prog.querySelector('.nv-played');
    const canvas = prog.querySelector('.nv-preview');
    const bubble = prog.querySelector('.nv-bubble');
    const pvspin = prog.querySelector('.nv-pvspin');
    // Hidden preview element: seeks to the hovered time, frames drawn to canvas.
    const pv = document.createElement('video');
    pv.muted = true; pv.preload = 'auto'; pv.className = 'nv-hidden-pv';
    if (opts.crossOrigin) pv.crossOrigin = opts.crossOrigin;
    pv.pause();
    wrap.appendChild(pv);
    // Buffering overlay for the main video.
    const loading = document.createElement('div');
    loading.className = 'nv-loading';
    wrap.appendChild(loading);
    let pvTarget = null;

    function paint() {
      try {
        const dur = v.duration;
        if (dur && isFinite(dur)) {
          played.style.width = Math.max(0, Math.min(100, (v.currentTime / dur) * 100)) + '%';
          timeEl.textContent = fmtTime(v.currentTime) + ' / ' + fmtTime(dur);
        } else {
          timeEl.textContent = fmtTime(v.currentTime) + ' / --:--';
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
                (b.n >= max * 0.7 ? ' class="hot"' : '') + ' title="' + fmtTime(b.t) + ' · ' + b.n + ' msgs"></span>'
              ).join('');
            }
          }
        } catch (err) {}
      } catch (e) {}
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
    // Buffering overlay: show while stalled/seeking, hide once playing.
    v.addEventListener('waiting', () => loading.classList.add('show'));
    v.addEventListener('seeking', () => loading.classList.add('show'));
    v.addEventListener('loadstart', () => loading.classList.add('show'));
    const hideLoading = () => { try { if (!v.seeking) loading.classList.remove('show'); } catch (e) {} };
    v.addEventListener('playing', () => { loading.classList.remove('show'); });
    v.addEventListener('canplay', hideLoading);
    v.addEventListener('seeked', hideLoading);
    v.addEventListener('error', () => loading.classList.remove('show'));
    v.addEventListener('ended', () => {
      // Native end (Kick VOD, local file): queue next first, else series.
      // Secondary windows never advance playback (main owns the slots).
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return;
      try {
        let si = -1;
        for (let k = 0; k < MAX_SLOTS; k++) {
          if (screens[k] && screens[k].contains(v)) { si = k; break; }
        }
        if (si < 0) return;
        try { if (slots[si]) deckWatchMarkDone(slots[si].url, slots[si].label); } catch (e) {}
        if (queueAutoplay && queueAutoplay.checked && ytQueue.length) {
          const next = ytQueueIndex + 1;
          if (next < ytQueue.length) { playQueueIndex(next); return; }
        }
        const s = slots[si];
        if (s && deckAutoNextEffective(si) && s.parsed && s.parsed.kind === 'kick-vod') playNextInSeries(si);
      } catch (e) {}
    });
    playBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      else v.pause();
    });
    fullBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        if (document.fullscreenElement) document.exitFullscreen();
        else if (wrap.requestFullscreen) wrap.requestFullscreen();
        else if (v.requestFullscreen) v.requestFullscreen();
      } catch (err) {}
    });
    function fracAt(e) {
      const r = track.getBoundingClientRect();
      if (!r.width) return 0;
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    }
    prog.addEventListener('click', (e) => {
      if (!v.duration || !isFinite(v.duration)) return;
      try {
        v.currentTime = fracAt(e) * v.duration;
        try {
          for (let k = 0; k < MAX_SLOTS; k++) {
            if (screens[k] && screens[k].contains(v)) { deckVodChatNudge(k); break; }
          }
        } catch (err) {}
      } catch (err) {}
    });
    // Preview hover: rAF-throttled (one seek decision per frame), always
    // retargets the in-flight seek so fast scrubbing stays live. The bubble
    // updates instantly; the thumbnail follows as frames arrive.
    let pvRaf = 0;
    let pvHover = null;
    function pvPlace(x, trackW) {
      bubble.style.display = 'block';
      bubble.style.left = Math.max(24, Math.min(trackW - 24, x)) + 'px';
      canvas.style.display = 'block';
      canvas.style.maxWidth = Math.max(60, Math.min(160, trackW)) + 'px';
      canvas.style.left = Math.max(0, Math.min(Math.max(0, trackW - 160), x - 80)) + 'px';
      pvspin.style.display = 'block';
      pvspin.style.left = Math.max(0, Math.min(trackW - 22, x - 11)) + 'px';
    }
    function pvStep() {
      pvRaf = 0;
      if (!pvHover) return;
      const t = pvHover.t;
      bubble.textContent = fmtTime(t);
      pvPlace(pvHover.x, pvHover.w);
      pvTarget = t;
      try {
        // Retarget even mid-seek: the element aborts the stale seek and jumps
        // to the newest hover point instead of queueing behind it.
        if (Math.abs((pv._lastT == null ? -99 : pv._lastT) - t) > 0.4) {
          pv._lastT = t;
          pv.currentTime = t;
        } else if (!pv.seeking) {
          pvspin.style.display = 'none';
        }
      } catch (err) {}
    }
    prog.addEventListener('mousemove', (e) => {
      if (!v.duration || !isFinite(v.duration)) return;
      const r = track.getBoundingClientRect();
      if (!r.width) return;
      const x = Math.max(0, Math.min(r.width, e.clientX - r.left));
      pvHover = { t: (x / r.width) * v.duration, x, w: r.width };
      bubble.textContent = fmtTime(pvHover.t);
      pvPlace(x, r.width);
      if (!pvRaf) pvRaf = requestAnimationFrame(pvStep);
    });
    prog.addEventListener('mouseleave', () => {
      canvas.style.display = 'none';
      bubble.style.display = 'none';
      pvspin.style.display = 'none';
      pvTarget = null;
      pvHover = null;
    });
    pv.addEventListener('seeking', () => { pvspin.style.display = 'block'; });
    pv.addEventListener('seeked', () => {
      try {
        const ctx = canvas.getContext('2d');
        ctx.drawImage(pv, 0, 0, canvas.width, canvas.height);
      } catch (err) {}
      pvspin.style.display = 'none';
      try {
        if (pvTarget != null && Math.abs(pvTarget - pv.currentTime) > 0.4) {
          pv._lastT = pvTarget;
          pvspin.style.display = 'block';
          pv.currentTime = pvTarget;
        }
      } catch (err) {}
    });

    // Source wiring (preview gets its own lightweight HLS instance for thumbs)
    try {
      if (adopted) {
        if (opts.hlsUrl) deckAttachPreviewHls(pv, opts.hlsUrl);
        else if (opts.src) pv.src = opts.src;
      } else if (opts.hlsUrl) {
        if (window.Hls && typeof Hls.isSupported === 'function' && Hls.isSupported()) {
          const h1 = new Hls({ enableWorker: true, backBufferLength: 30 });
          h1.on(Hls.Events.ERROR, (_ev, data) => {
            if (data && data.fatal) {
              try { errorLine.textContent = 'Video playback error — use Retry in the slot.'; } catch (err) {}
              try { h1.destroy(); } catch (err) {}
              if (v) v._deckHls = null;
            }
          });
          h1.loadSource(opts.hlsUrl);
          h1.attachMedia(v);
          v._deckHls = h1;
          deckAttachPreviewHls(pv, opts.hlsUrl);
        } else if (v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl')) {
          v.src = opts.hlsUrl; pv.src = opts.hlsUrl;
        }
      } else if (opts.src) {
        v.src = opts.src; pv.src = opts.src;
      }
    } catch (e) {}
    if (opts.urlKey && !adopted) { try { attachResumeRestore(v, opts.urlKey, opts.label); } catch (e) {} }
    if (!adopted) try {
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
        } catch (e9) {}
      }
      if (_rs && _rs.t >= 10) {
        const _ft = (typeof fmtTime === 'function') ? fmtTime : function(x){ x = Math.floor(x); var hh = Math.floor(x/3600), mm = Math.floor(x%3600/60), ss = x%60; return (hh ? hh + ':' + String(mm).padStart(2,'0') : mm) + ':' + String(ss).padStart(2,'0'); };
        const _rsT = _rs.t;
        v.addEventListener('loadedmetadata', function _deckRs() {
          try { v.currentTime = Math.max(0, _rsT - 2); } catch (e9) {}
          try { v.removeEventListener('loadedmetadata', _deckRs); } catch (e9) {}
        });
        try { errorLine.textContent = 'Resumed ' + (opts.label || 'stream') + ' from ' + _ft(_rsT) + ' (DVR window).'; } catch (e9) {}
      }
    } catch (e9) {}
    syncBtn(); paint();
    const pr = v.play && v.play();
    if (pr && pr.catch) pr.catch(() => {});
    return wrap;
  }

