  // ——— Live viewer counts, kept current everywhere ———
  // One ticker refreshes every live stream that is on screen (slots, chat
  // tabs, queue, Up Next, favorites, live dashboard, VOD browser "Live now",
  // Continue watching, hover cards) and writes the result into every store
  // those views read (deckVV, liveMeta, deckViewStats). Counts tagged with
  // data-vv-url are then repainted in place — no list re-render, no flicker.
  // Twitch is key-free (public GraphQL), Kick uses its channel API, YouTube
  // the watch / live page (or the Data API when a key is set).
  const LV = { due: {}, busy: {}, n: 0, paintT: 0, ytBackoff: 0, lastTick: 0, src: {} };
  function deckLVEveryMs() {
    try {
      const s = parseInt(localStorage.getItem('deck_viewers_s'), 10);
      if (isFinite(s)) return s <= 0 ? 0 : Math.max(15000, Math.min(300000, s * 1000));
    } catch (e) {}
    return 30000;
  }
  (function() {
    const sel = document.getElementById('setViewersEvery');
    if (!sel) return;
    const cur = deckLVEveryMs();
    sel.value = String(cur ? Math.round(cur / 1000) : 0);
    if (!sel.value) sel.value = '30';
    sel.addEventListener('change', () => { try { localStorage.setItem('deck_viewers_s', sel.value); } catch (e) {} LV.due = {}; deckLVTick(); });
  })();

  // Which kind of lookup a URL needs (null = never a live stream).
  function deckLVKind(url) {
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) {}
    if (!p) return null;
    if (p.kind === 'twitch' && p.channel) return { k: 'twitch', login: String(p.channel).toLowerCase() };
    if (p.kind === 'kick' && p.channel) return { k: 'kick', slug: p.channel };
    if (p.kind === 'youtube-channel') {
      const target = p.channelId || (p.handle ? '@' + p.handle : (p.legacy ? '@' + p.legacy : null));
      return target ? { k: 'ytc', target } : null;
    }
    if (p.kind === 'youtube' && p.id) return { k: 'ytv', id: p.id };
    return null;
  }
  // A YouTube video only counts when something already says it is live.
  function deckLVMaybeLive(url) {
    const kd = deckLVKind(url);
    if (!kd) return false;
    if (kd.k !== 'ytv') return true;
    try { if (liveStatus[url] === 'on') return true; } catch (e) {}
    try { const vs = deckViewStats[url]; if (vs && vs.live) return true; } catch (e) {}
    try { const c = deckVV[url]; if (c && c.viewers != null) return true; } catch (e) {}
    return false;
  }

  // → { live, viewers, game } or null when the lookup failed (keep old data).
  async function deckLVFetch(url) {
    const kd = deckLVKind(url);
    if (!kd || !window.deck) return null;
    try {
      if (kd.k === 'twitch') {
        if (window.deck.twitchPublic) {
          const r = await window.deck.twitchPublic({ op: 'stream', login: kd.login });
          if (r && r.ok) return { live: !!r.live, viewers: r.live ? (+r.viewers || 0) : null, game: r.game || '' };
        }
        if (appSettings.twitchClientId && window.deck.fetchJson) {
          const tr = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(kd.login));
          if (tr && tr.data && Array.isArray(tr.data.data)) {
            const d = tr.data.data[0];
            return { live: !!d, viewers: d ? (+d.viewer_count || 0) : null, game: d ? (d.game_name || '') : '' };
          }
        }
        return null;
      }
      if (kd.k === 'kick' && window.deck.fetchJson) {
        const kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(kd.slug));
        if (!kr || !kr.data || typeof kr.data !== 'object' || !('livestream' in kr.data)) return null;
        const ls = kr.data.livestream;
        if (!ls) return { live: false, viewers: null, game: '' };
        const v = ls.viewer_count != null ? ls.viewer_count : ls.viewers;
        return { live: true, viewers: v == null ? null : (+v || 0), game: (ls.categories && ls.categories[0] && ls.categories[0].name) || '' };
      }
      if (Date.now() < LV.ytBackoff) return null;
      if (kd.k === 'ytc' && window.deck.ytChannelLive) {
        const r = await window.deck.ytChannelLive(kd.target);
        if (!r || !r.ok) { if (r && /rate|sorry|unusual/i.test(String(r.error || ''))) LV.ytBackoff = Date.now() + 300000; return null; }
        if (r.limited && !r.live) { LV.ytBackoff = Date.now() + 300000; return null; }
        if (r.live) return { live: true, viewers: r.viewers != null ? (+r.viewers || 0) : null, game: '' };
        return r.page === false ? null : { live: false, viewers: null, game: '' };
      }
      if (kd.k === 'ytv' && window.deck.ytVideoDetails) {
        const d = await window.deck.ytVideoDetails(kd.id);
        if (!d || !d.ok || d.limited) { if (d && (d.limited || /rate|sorry/i.test(String(d.error || '')))) LV.ytBackoff = Date.now() + 300000; return null; }
        return { live: !!d.live, viewers: d.live && d.viewers != null ? (+d.viewers || 0) : null, game: '', views: d.viewCount };
      }
    } catch (e) {}
    return null;
  }

  // Write one result into every store the views read.
  function deckLVSet(url, r) {
    const now = Date.now();
    const v = r.live && r.viewers != null ? +r.viewers : null;
    const had = deckVVValue(url);
    try { deckVV[url] = { viewers: v, at: now }; LV.src[url] = now; } catch (e) {}
    // Confirmed live: badges / chips agree right away (going offline stays
    // with the regular live check, which also handles notifications).
    try { if (r.live && liveStatus[url] !== 'on') { liveStatus[url] = 'on'; (LV.struct = LV.struct || {})[url] = 1; } } catch (e) {}
    try {
      if (v != null) liveMeta[url] = { viewers: v, game: r.game || ((liveMeta[url] || {}).game) || '' };
      else if (liveMeta[url]) liveMeta[url].viewers = null;
    } catch (e) {}
    try {
      const vs = deckViewStats[url];
      if (vs || v != null) {
        deckViewStats[url] = Object.assign({ views: null }, vs || {}, { live: !!r.live && v != null, viewers: v, at: now });
        if (r.views != null) deckViewStats[url].views = r.views;
      }
    } catch (e) {}
    // Count appeared or vanished: lists that only render it once need a redraw.
    if ((had == null) !== (v == null)) (LV.struct = LV.struct || {})[url] = 1;
    if (v != null && had !== v) LV.changed = (LV.changed || 0) + 1;
  }

  // Freshest wins: a ticker result (even "offline") beats older sources.
  const __deckVVValueLV = deckVVValue;
  deckVVValue = function(url) {
    try {
      const at = LV.src[url];
      if (at && Date.now() - at < Math.max(90000, deckLVEveryMs() * 3)) {
        const c = deckVV[url];
        return c && c.viewers != null ? +c.viewers : null;
      }
    } catch (e) {}
    return __deckVVValueLV(url);
  };
  // The older on-demand lookup: same key-free sources as the ticker.
  deckVVSkipped = function(p) {
    if (!p) return true;
    if (p.kind === 'twitch') return !p.channel || !(window.deck && (window.deck.twitchPublic || appSettings.twitchClientId));
    if (p.kind === 'kick') return !p.channel;
    if (p.kind === 'youtube-channel') return !(p.channelId || p.handle || p.legacy);
    if (p.kind === 'youtube') return !p.id;
    return true;
  };
  deckVVFetch = async function(url) {
    const r = await deckLVFetch(url);
    if (!r) return null;
    try { deckLVSet(url, r); deckLVPaintSoon(); } catch (e) {}
    return r.live && r.viewers != null ? +r.viewers : null;
  };

  // Everything currently showing (or able to show) a live count.
  function deckLVTargets() {
    const out = [];
    const seen = {};
    // known = the page already shows it as live (skips the YouTube-video guess)
    const add = (u, pri, known) => { if (!u || seen[u] || !(known ? deckLVKind(u) : deckLVMaybeLive(u))) return; seen[u] = 1; out.push({ url: u, pri }); };
    try { for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && slots[i].url) add(slots[i].url, 0); } catch (e) {}
    try { document.querySelectorAll('[data-vv-url]').forEach((el) => { if (el.isConnected) add(el.getAttribute('data-vv-url'), 1, true); }); } catch (e) {}
    try { ytQueue.forEach((it) => { if (it && it.url && (liveStatus[it.url] === 'on' || deckVVValue(it.url) != null)) add(it.url, 1); }); } catch (e) {}
    try { (deckRelItems || []).forEach((it) => { if (it && it.url && (it.watching || it.tag === 'live')) add(it.url, 1, true); }); } catch (e) {}
    try { favorites.forEach((f) => { if (f && f.url && liveStatus[f.url] === 'on') add(f.url, 2); }); } catch (e) {}
    return out;
  }

  async function deckLVTick(force) {
    const every = deckLVEveryMs();
    if (!every) return;
    if (document.hidden && !force) return;
    LV.lastTick = Date.now();
    const now = Date.now();
    const list = deckLVTargets().filter((t) => !LV.busy[t.url] && (force || !LV.due[t.url] || now >= LV.due[t.url])).sort((a, b) => a.pri - b.pri || (LV.due[a.url] || 0) - (LV.due[b.url] || 0)).slice(0, 40);
    if (!list.length) return;
    let at = 0;
    const worker = async () => {
      while (at < list.length) {
        const t = list[at++];
        const kd = deckLVKind(t.url);
        // YouTube pages are heavy: never more often than once a minute.
        const gap = kd && (kd.k === 'ytc' || kd.k === 'ytv') ? Math.max(60000, every) : every;
        LV.busy[t.url] = 1;
        LV.due[t.url] = Date.now() + gap;
        try { const r = await deckLVFetch(t.url); if (r) deckLVSet(t.url, r); } catch (e) {}
        delete LV.busy[t.url];
        deckLVPaintSoon();
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    LV.n++;
  }

  function deckLVFmt(fmt, v) {
    if (fmt === 'eye') return deckCompactViewers(v) + ' 👁';
    if (fmt === 'badge') return '👁 ' + deckCompactViewers(v);
    if (fmt === 'full') return Number(v).toLocaleString() + ' watching';
    return deckCompactViewers(v) + ' watching';
  }
  function deckLVPaintSoon() { clearTimeout(LV.paintT); LV.paintT = setTimeout(deckLVPaint, 250); }
  function deckLVPaint() {
    try { deckSlotStatsPaint(); } catch (e) {}
    try { deckChatViewerPaint(); } catch (e) {}
    try { deckQueuePaintViewers(); } catch (e) {}
    try {
      document.querySelectorAll('[data-vv-url]').forEach((el) => {
        const u = el.getAttribute('data-vv-url');
        const v = deckVVValue(u);
        if (v == null) { if (LV.src[u]) el.style.display = 'none'; return; }
        el.style.display = '';
        const txt = deckLVFmt(el.getAttribute('data-vv-fmt'), v);
        if (el.textContent !== txt) {
          el.textContent = txt;
          el.classList.remove('vv-tick'); void el.offsetWidth; el.classList.add('vv-tick');
        }
        el.title = Number(v).toLocaleString() + ' watching now · updated ' + (LV.src[u] ? deckAgo(LV.src[u]) : 'just now');
      });
    } catch (e) {}
    // Up Next rows keep their item in sync, so a re-render shows the new count.
    try {
      (deckRelItems || []).forEach((it) => {
        if (!it || !it.url || !it.watching) return;
        const v = deckVVValue(it.url);
        if (v != null) it.views = v;
      });
    } catch (e) {}
    // A count appeared / disappeared: redraw only the lists that hold that
    // stream, and never under the pointer (a hover card would vanish).
    const urls = Object.keys(LV.struct || {});
    if (!urls.length) return;
    const hovered = (id) => { const el = document.getElementById(id); return !!(el && el.matches(':hover')); };
    const has = (list) => { try { return (list || []).some((it) => it && urls.indexOf(it.url) >= 0); } catch (e) { return false; } };
    const waitFor = [];
    if (has(favorites)) {
      if (hovered('favChips') || hovered('liveDash')) waitFor.push(1);
      else {
        try { renderFavorites(); } catch (e) {}
        try { if (document.getElementById('dashItems')) deckDashRenderItems(); } catch (e) {}
      }
    }
    if (has(deckRelItems)) {
      if (hovered('relatedList')) waitFor.push(1);
      else { try { deckRelItems.forEach((it) => { if (it) delete it.__vvDone; }); renderRelated(); } catch (e) {} }
    }
    if (waitFor.length) { clearTimeout(LV.structT); LV.structT = setTimeout(deckLVPaint, 1500); return; }
    LV.struct = {};
  }

  setInterval(() => { try { deckLVTick(); } catch (e) {} }, 5000);
  // Back to the window after a while: refresh right away.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - LV.lastTick > 10000) deckLVTick(); });
  window.addEventListener('focus', () => { if (Date.now() - LV.lastTick > 10000) deckLVTick(); });
  // A newly loaded slot gets its count now, not on the next cycle.
  try {
    const __loadUrlLV = loadUrl;
    loadUrl = function() {
      const r = __loadUrlLV.apply(this, arguments);
      setTimeout(() => { try { deckLVTick(); } catch (e) {} }, 1500);
      return r;
    };
  } catch (e) {}
  setTimeout(() => { try { deckLVTick(true); } catch (e) {} }, 3000);

  try {
    Object.assign(window.__deck25, {
      lvTick: (force) => deckLVTick(force !== false),
      lvTargets: () => deckLVTargets().map((t) => t.url),
      lvSet: (url, viewers, game) => { deckLVSet(url, { live: viewers != null, viewers, game: game || '' }); deckLVPaint(); },
      lvFetch: (url) => deckLVFetch(url),
      lvCount: () => LV.n,
      lvEvery: () => deckLVEveryMs(),
      lvLoad: (u, i) => { input.value = u; loadUrl(u, i); }
    });
  } catch (e) {}
