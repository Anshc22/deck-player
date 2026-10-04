  // ——— Settings remembered per video / VOD / stream ———
  // Change the speed (or volume, quality, captions, zoom, autoplay) of one
  // video and it comes back the next time that video opens — YouTube videos,
  // Twitch and Kick VODs, local files; live channels keep volume / quality /
  // zoom. Everything else uses the defaults (Settings ▸ Playback speed), not
  // whatever the previous video in the slot used. Speed changed inside the
  // player itself (YouTube's gear menu, the Twitch player) counts too.
  // Right-click ▸ "Forget saved settings", Ctrl+K, Settings ▸ Forget all.
  const IMEM_KEY = 'deck_item_prefs_v1';
  const IMEM_MAX = 3000;
  function imemOn() { try { return localStorage.getItem('deck_item_mem') !== '0'; } catch (e) { return true; } }
  function imemAll() { try { return JSON.parse(localStorage.getItem(IMEM_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function imemSave(m) {
    try {
      const ks = Object.keys(m);
      if (ks.length > IMEM_MAX) ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)).slice(0, ks.length - IMEM_MAX).forEach(k => delete m[k]);
      localStorage.setItem(IMEM_KEY, JSON.stringify(m));
    } catch (e) {}
    try { imemPaintCount(); } catch (e) {}
  }
  function imemKey(url) {
    try {
      const k = resumeKeyFor(url);
      if (/^yt:/.test(k)) return k;
      return typeof deckCanonUrl === 'function' ? deckCanonUrl(url) : String(url || '');
    } catch (e) { return String(url || ''); }
  }
  function imemGet(url) { const m = imemAll()[imemKey(url)]; return m || null; }
  // What the viewer has set on a slot (explicit values only).
  function imemSnap(s) {
    const o = {};
    if (typeof s.speed === 'number' && isFinite(s.speed)) o.speed = Math.round(s.speed * 100) / 100;
    if (!s._sleepFading && typeof s.volume === 'number' && isFinite(s.volume)) o.volume = Math.round(s.volume);
    if (!s._sleepFading && s.muted === true) o.muted = true;
    if (s.quality && s.quality !== 'auto') o.quality = s.quality;
    if (s.cc) o.cc = true;
    try { const si = slots.indexOf(s); if (si >= 0 && typeof DECK_SLOT_THEATER !== 'undefined' && DECK_SLOT_THEATER.slot === si) o.theater = true; } catch (e) {}
    if (typeof s.autoNext === 'boolean') o.autoNext = s.autoNext;
    if (s.zoom && (s.zoom.mode !== 'fit' || (s.zoom.z || 1) !== 1 || s.zoom.x || s.zoom.y || s.zoom.rot || s.zoom.fh || s.zoom.fv)) o.zoom = { mode: s.zoom.mode || 'fit', z: s.zoom.z || 1, x: s.zoom.x || 0, y: s.zoom.y || 0, rot: s.zoom.rot || 0, fh: !!s.zoom.fh, fv: !!s.zoom.fv };
    return o;
  }
  function imemDescribe(o) {
    if (!o) return '';
    const b = [];
    if (o.speed != null) b.push(o.speed + '×');
    if (o.quality) b.push(o.quality + 'p');
    if (o.cc) b.push('captions');
    if (o.volume != null) b.push('volume ' + o.volume);
    if (o.muted) b.push('muted');
    if (o.theater) b.push('theater');
    if (o.zoom) b.push('zoom');
    if (typeof o.autoNext === 'boolean') b.push('autoplay ' + (o.autoNext ? 'on' : 'off'));
    return b.join(' · ');
  }
  // Save when the viewer changes something on a slot.
  // explicit: a change made with Deck's own controls (always saved); the poll
  // only compares against what the slot opened with.
  function imemCapture(i, explicit) {
    try {
      const s = slots[i];
      if (!s || !s.url || !imemOn()) return;
      if (s._imemBase == null) {
        // A slot some loaders build a second time (Kick VODs resolve first):
        // start from what it has now.
        if (!explicit) { s._imemBase = JSON.stringify(imemSnap(s)); return; }
        s._imemBase = '{}';
      }
      const snap = imemSnap(s);
      const js = JSON.stringify(snap);
      if (js === s._imemBase) return;
      s._imemBase = js;
      const m = imemAll();
      const k = imemKey(s.url);
      if (!Object.keys(snap).length) delete m[k];
      else m[k] = Object.assign(snap, { ts: Date.now(), label: String(s.label || '').slice(0, 80) });
      imemSave(m);
    } catch (e) {}
  }
  // Loading: this item's saved settings, else the defaults for the fields
  // that belong to one video (speed, quality, captions, zoom).
  try {
    const __loadUrlImem = loadUrl;
    loadUrl = function(raw, targetSlot) {
      let slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
      let mem = null;
      try {
        if (imemOn() && parseUrl(raw)) {
          mem = imemGet(raw);
          const pend = pendingSlotFlagsMap[slot] || null;   // workspaces / restores win
          const cur = slots[slot];
          const same = cur && cur.url && imemKey(cur.url) === imemKey(raw);
          if (mem) {
            const f = {};
            ['speed', 'volume', 'muted', 'quality', 'cc', 'autoNext', 'zoom', 'theater'].forEach(k => { if (mem[k] !== undefined) f[k] = mem[k]; });
            pendingSlotFlagsMap[slot] = Object.assign(f, pend || {});
          } else if (!pend && !same) {
            pendingSlotFlagsMap[slot] = { speed: undefined, quality: 'auto', cc: false, muted: false, theater: false, zoom: { mode: 'fit', z: 1, x: 0, y: 0 } };
          }
        }
      } catch (e) {}
      const r = __loadUrlImem.apply(this, arguments);
      try {
        let si = slot;
        if (!slots[si] || slots[si].url !== raw) si = slots.findIndex(x => x && x.url === raw);
        const s = si >= 0 ? slots[si] : null;
        if (s) {
          s._imemBase = JSON.stringify(imemSnap(s));
          s._rateOk = false; s._rateAt = 0; s._ytRateOk = false;
          if (mem) {
            const d = imemDescribe(mem);
            if (d) setTimeout(() => { try { if (slots[si] === s) errorLine.textContent = 'Slot ' + (si + 1) + ': your settings for this ' + (/live|twitch$|kick$/.test(s.kind || '') && !/vod/.test((s.parsed && s.parsed.kind) || '') ? 'stream' : 'video') + ' — ' + d + '.'; } catch (e) {} }, 900);
            [1800, 4500, 9000].forEach(ms => setTimeout(() => { try { if (slots[si] === s && !s._rateOk && !s._ytRateOk) { applySlotSpeed(si); applySlotVolume(si); } } catch (e) {} }, ms));
            if (mem.muted) [900, 2500, 6000].forEach(ms => setTimeout(() => { try { if (slots[si] === s && !s.muted) { s.muted = true; applyAudioStates(); try { updateSlotChrome(); } catch (e) {} } } catch (e) {} }, ms));
          }
        }
      } catch (e) {}
      return r;
    };
  } catch (e) {}
  // Deck's own controls: save right away.
  try {
    const __applySlotSpeedImem = applySlotSpeed;
    applySlotSpeed = function(i) {
      const r = __applySlotSpeedImem.apply(this, arguments);
      // Until the player reports this speed, its reports are not the viewer's.
      try { if (slots[i]) slots[i]._ytRateOk = false; } catch (e) {}
      try { imemFrameRate(i, true); } catch (e) {}
      try { imemCapture(i, true); } catch (e) {}
      return r;
    };
    const __rebuildImem = rebuildSlotMedia;
    rebuildSlotMedia = function(i) { const r = __rebuildImem.apply(this, arguments); try { imemCapture(i, true); } catch (e) {} return r; };
  } catch (e) {}
  // Volume slider, zoom, native-player keys…: picked up within 2 s.
  setInterval(() => { for (let i = 0; i < MAX_SLOTS; i++) { try { imemCapture(i); } catch (e) {} } }, 2000);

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
    const m = imemRateMatch(i);
    if (!m || !window.deck || !window.deck.setFrameRate) return;
    const s = slots[i];
    if (force) { s._rateAt = Date.now(); s._rateOk = false; }
    window.deck.setFrameRate({ match: m, rate: slotSpeed(i) }).catch(() => {});
  }
  // Keep them at the wanted speed while they start; afterwards a different
  // speed means the viewer changed it in the player — remember that.
  setInterval(async () => {
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i];
      const m = s && imemRateMatch(i);
      if (!m || !window.deck || !window.deck.getFrameRate) continue;
      let r = null;
      try { r = await window.deck.getFrameRate({ match: m }); } catch (e) {}
      if (!r || !r.ok || slots[i] !== s) continue;
      const want = slotSpeed(i);
      if (Math.abs(r.rate - want) < 0.01) { s._rateOk = true; continue; }
      if (!s._rateOk || Date.now() - (s._rateAt || 0) < 6000) { if (!s._rateAt) s._rateAt = Date.now(); imemFrameRate(i, false); }
      else { s.speed = Math.round(r.rate * 100) / 100; imemCapture(i); }
    }
  }, 3000);
  // YouTube embeds report their speed: a change made in YouTube's own menu
  // (after Deck's speed took hold) is remembered too.
  window.addEventListener('message', (event) => {
    try {
      let d = event.data;
      if (typeof d === 'string') { if (d.indexOf('playbackRate') < 0) return; d = JSON.parse(d); }
      const rate = d && d.info && d.info.playbackRate;
      if (typeof rate !== 'number' || !event.source) return;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (!f || f.contentWindow !== event.source) continue;
        const s = slots[i];
        if (!s) return;
        const want = slotSpeed(i);
        if (Math.abs(rate - want) < 0.01) { s._ytRateOk = true; return; }
        if (s._ytRateOk) { s.speed = Math.round(rate * 100) / 100; imemCapture(i); }
        return;
      }
    } catch (e) {}
  });

  // ——— Forget ———
  function imemForget(url) {
    const m = imemAll();
    const k = imemKey(url);
    if (!m[k]) return false;
    delete m[k];
    imemSave(m);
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
    if (cb) { cb.checked = imemOn(); cb.addEventListener('change', () => { try { localStorage.setItem('deck_item_mem', cb.checked ? '1' : '0'); } catch (e) {} }); }
    const clr = document.getElementById('itemMemClear');
    if (clr) clr.addEventListener('click', () => { imemSave({}); for (let i = 0; i < MAX_SLOTS; i++) { const s = slots[i]; if (s) s._imemBase = JSON.stringify(imemSnap(s)); } errorLine.textContent = 'Forgot every per-video setting.'; });
    imemPaintCount();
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
      } catch (e) {}
      return r;
    };
  } catch (e) {}
  try {
    const __bpiImem = buildPaletteItems;
    buildPaletteItems = function(q) {
      for (let k = deckPaletteExtra.length - 1; k >= 0; k--) if (deckPaletteExtra[k] && deckPaletteExtra[k].__imem) deckPaletteExtra.splice(k, 1);
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i], mem = s && s.url && imemGet(s.url);
        if (!mem) continue;
        deckPaletteExtra.push({ label: 'Forget saved settings: S' + (i + 1) + ' ' + (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(s.url, String(s.label || '').slice(0, 40)); } catch (e) {} return String(s.label || '').slice(0, 40); })() + ' (' + imemDescribe(mem) + ')', run: ((u) => () => imemForget(u))(s.url), icon: 'refresh', hay: 'speed volume quality remember per video reset', __imem: true });
      }
      return __bpiImem.apply(this, arguments);
    };
  } catch (e) {}
  try {
    Object.assign(window.__deck25, {
      itemMem: (url) => imemGet(url),
      itemMemCount: () => Object.keys(imemAll()).length,
      slotSpeedOf: (i) => slotSpeed(i),
      setSlotSpeed: (i, v) => { if (!slots[i]) return false; slots[i].speed = v; applySlotSpeed(i); return true; },
      frameRate: async (i) => { const m = imemRateMatch(i); if (!m) return null; const r = await window.deck.getFrameRate({ match: m }); return r && r.ok ? r.rate : null; }
    });
  } catch (e) {}
