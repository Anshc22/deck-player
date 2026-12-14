  // ═══ Full-app audit fixes (real profile, real streams) ═══

  // ——— Twitch embeds in small slots ———
  // Twitch's player refuses to autoplay below 400×300 or when it starts
  // hidden; in a 2×2 grid every Twitch slot sat paused at 0:00. After each
  // Twitch frame loads, ask the main process to press the player's own play
  // button. It only touches a player that never started (main side checks
  // currentTime), so a stream the viewer pauses stays paused.
  function deckTwitchMatch(src) {
    try {
      const u = new URL(src);
      if (u.hostname !== 'player.twitch.tv') return '';
      if (u.searchParams.get('channel')) return 'channel=' + u.searchParams.get('channel');
      if (u.searchParams.get('video')) return 'video=' + u.searchParams.get('video');
    } catch (e) {}
    return '';
  }
  function deckTwitchWire(f) {
    if (!f || f._deckTwStart || !window.deck || !window.deck.twitchStart) return;
    const match = deckTwitchMatch(f.src);
    if (!match) return;
    f._deckTwStart = true;
    let timers = [], done = false;
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const slotPaused = () => {
      try {
        const sc = f.closest && f.closest('.screen');
        const idx = sc && typeof screens !== 'undefined' ? screens.indexOf(sc) : -1;
        if (idx >= 0 && slots[idx] && slots[idx].userPaused) return true;
        if (new URL(f.src).searchParams.get('autoplay') === 'false') return true;
      } catch (_e) { deckDebugCatch('211-audit-fixes', _e); }
      return false;
    };
    const kick = () => {
      clear();
      done = false;
      const src = f.src;
      if (slotPaused()) return;
      timers = [1200, 3000, 5500, 9000, 14000].map((ms) => setTimeout(() => {
        if (done || !f.isConnected || f.src !== src || slotPaused()) return;
        window.deck.twitchStart({ match }).then((r) => {
          if (r && r.ok) { done = true; clear(); }
        }).catch(() => {});
      }, ms));
    };
    f.addEventListener('load', kick);
    kick();
  }
  try {
    document.querySelectorAll('iframe[src*="player.twitch.tv"]').forEach(deckTwitchWire);
    deckBodyObserve((records) => {
      for (const r of records) for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.tagName === 'IFRAME') deckTwitchWire(n);
        else if (n.querySelectorAll) n.querySelectorAll('iframe[src*="player.twitch.tv"]').forEach(deckTwitchWire);
      }
    });
  } catch (e) { deckWarn('211-audit-fixes:twitch', e); }

  // ——— End of startup ———
  // Early parts render before later parts define their caches and icon
  // tables; repaint those lists once everything exists.
  setTimeout(() => {
    deckBootDone = true;
    window.__deckCoreInitialized=true;DeckStartup.mark('first-collection-paint');
    try { renderQueue(); } catch (e) { deckWarn('211-audit-fixes:boot-queue', e); }
    try { renderFavorites(); } catch (e) { deckWarn('211-audit-fixes:boot-favorites', e); }
    // Defer secondary rails by one frame so first-usable-frame paints without waiting on below-the-fold lists.
    requestAnimationFrame(() => {
      for(const paint of [renderChips,renderWL,renderContinue,deckPlRenderReel,renderRelated])try{paint();}catch(error){deckWarn('startup.collection',error);}
    });
  }, 0);

  // ——— Avatar caches: no full-size inline images in localStorage ———
  // Twitch/Kick portraits come through the main-process image proxy as data:
  // URLs (often 300×300 PNG, 100–250 KB). Stored as-is they made the avatar
  // caches 25 MB; every write was copied to every open Deck window. Inline
  // images are redrawn at 96×96 WebP (a few KB) before they are kept.
  const DECK_AV_LIMIT = 12000;
  const DECK_AV_SMALL = new Map();
  const deckAvBig = (v) => typeof v === 'string' && v.length > DECK_AV_LIMIT && /^data:image\//i.test(v);
  function deckAvShrink(src) {
    if (DECK_AV_SMALL.has(src)) return Promise.resolve(DECK_AV_SMALL.get(src));
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const s = 96, c = document.createElement('canvas'); c.width = c.height = s;
          const k = Math.max(s / (img.naturalWidth || s), s / (img.naturalHeight || s));
          const w = (img.naturalWidth || s) * k, h = (img.naturalHeight || s) * k;
          c.getContext('2d').drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
          const out = c.toDataURL('image/webp', 0.85);
          DECK_AV_SMALL.set(src, out); resolve(out);
        } catch (e) { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  // Shrinks every oversized entry of a map in place, then saves once.
  function deckAvCompact(map, save) {
    if (!map) return;
    let pending = 0;
    Object.keys(map).forEach((k) => {
      const e = map[k], u = e && typeof e === 'object' ? e.url : e;
      if (!deckAvBig(u)) return;
      pending++;
      deckAvShrink(u).then((small) => {
        const cur = map[k], cu = cur && typeof cur === 'object' ? cur.url : cur;
        if (cu === u) {
          if (!small) delete map[k];   // undecodable: refetch next time
          else if (cur && typeof cur === 'object') cur.url = small;
          else map[k] = small;
        }
        if (--pending === 0) { try { save(); } catch (err) { deckWarn('211-audit-fixes:avatar-save', err); } }
      });
    });
  }
  let deckAvT = 0;
  function deckAvCompactSoon() {
    clearTimeout(deckAvT);
    deckAvT = setTimeout(() => {
      try { deckAvCompact(avatarCache, deckAvSaveV1); } catch (e) { deckWarn('211-audit-fixes:avatar-v1', e); }
      try { deckAvCompact(avatarEnsureMap(), deckAvSaveV2); } catch (e) { deckWarn('211-audit-fixes:avatar-v2', e); }
    }, 400);
  }
  const deckAvSaveV1 = saveAvatars, deckAvSaveV2 = saveAvatarMap;
  saveAvatars = function() { deckAvCompactSoon(); return deckAvSaveV1.apply(this, arguments); };
  saveAvatarMap = function() { deckAvCompactSoon(); return deckAvSaveV2.apply(this, arguments); };
  // Existing oversized entries from earlier versions.
  setTimeout(() => { if (typeof requestIdleCallback === 'function') requestIdleCallback(deckAvCompactSoon, { timeout: 4000 }); else deckAvCompactSoon(); }, 3000);
