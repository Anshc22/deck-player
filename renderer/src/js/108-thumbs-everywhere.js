  // ═══ Local-file thumbnails everywhere ═══
  // Every surface that shows a picture for a YouTube video (history modals,
  // queue, playlists, hover cards, library table, favorites, toasts…) asks
  // deckTipThumb / deckAvatarTag / avatarCacheGet for it. For a local file
  // those returned nothing until ffmpeg had grabbed a frame, so lists painted
  // before that kept a film icon forever (only the queue and recent chips
  // re-rendered). Now a local file always gets an <img>: the cached frame, or
  // a 16:9 placeholder whose src carries "#lthumb=<file url>" and is swapped
  // in place as soon as the frame arrives. Frame data URLs end in "#lthumb"
  // (the fragment is ignored when the image loads) so CSS can size every local
  // thumbnail 16:9 / cover wherever it lands, even in round avatar spots.
  const R2 = { sweepT: null };
  const R2_AUDIO = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wma)$/i;
  function deckR2IsAudio(u) { try { return R2_AUDIO.test(String(u || '').split(/[?#]/)[0]); } catch (e) { return false; } }
  function deckR2Placeholder(audio) {
    const art = audio
      ? '<text x="80" y="59" font-size="34" font-family="sans-serif" text-anchor="middle" fill="#6b7280">&#9834;</text>'
      : '<g fill="none" stroke="#6b7280" stroke-width="3.5" stroke-linejoin="round"><rect x="62" y="29" width="36" height="32" rx="4"/><path d="M70 29v32M90 29v32M62 40h8M62 50h8M90 40h8M90 50h8"/></g>';
    return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice"><rect width="160" height="90" fill="#16181d"/>' + art + '</svg>');
  }
  const R2_PH = { v: deckR2Placeholder(false), a: deckR2Placeholder(true) };
  // Frame data URLs carry a marker fragment (CSS hook: img[src*="#lthumb"]).
  try {
    const __lthumbR2 = deckLocalThumb;
    deckLocalThumb = function(u) {
      const d = __lthumbR2.apply(this, arguments);
      return d ? (/#lthumb$/.test(d) ? d : d + '#lthumb') : d;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:29', e); }
  // Always a usable src for a real local file: the frame, else a placeholder.
  function deckLocalThumbSrc(u) {
    if (!deckLocalReal(u)) return '';
    const d = deckLocalThumb(u);
    if (d) return d;
    return (deckR2IsAudio(u) ? R2_PH.a : R2_PH.v) + '#lthumb=' + encodeURIComponent(u);
  }
  // Resolves with the frame (or null if it cannot be made).
  function deckLocalThumbWait(u, ms) {
    return new Promise((res) => {
      const t0 = Date.now();
      const tick = () => {
        const d = deckLocalThumb(u);
        if (d) return res(d);
        if (!deckLocalReal(u) || LM.failed[u] || Date.now() - t0 > (ms || 30000)) return res(null);
        setTimeout(tick, 250);
      };
      tick();
    });
  }
  // Swap placeholders that are already on screen (lists that don't re-render).
  function deckR2Sweep() {
    try {
      document.querySelectorAll('img[src*="#lthumb="]').forEach((img) => {
        try {
          const m = /#lthumb=(.*)$/.exec(img.getAttribute('src'));
          if (!m) return;
          const d = deckLocalThumb(decodeURIComponent(m[1]));
          if (d) img.src = d;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:59', e); }
      });
      document.querySelectorAll('[data-tip-img*="#lthumb="]').forEach((el) => {
        try {
          const m = /#lthumb=(.*)$/.exec(el.getAttribute('data-tip-img'));
          const d = m && deckLocalThumb(decodeURIComponent(m[1]));
          if (d) el.setAttribute('data-tip-img', d);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:66', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:68', e); }
  }
  try {
    const __repaintR2 = deckLocalThumbRepaint;
    deckLocalThumbRepaint = function() {
      const r = __repaintR2.apply(this, arguments);
      clearTimeout(R2.sweepT);
      R2.sweepT = setTimeout(deckR2Sweep, 280);
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:78', e); }
  // Lists that rebuild from cached items can paint an old placeholder again.
  // The check walks the whole document, so it runs when the renderer is idle
  // instead of competing with an active scroll.
  deckEvery(2500, () => { try { if (document.querySelector('img[src*="#lthumb="]')) { const idle = (fn) => { try { if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 2000 }); else setTimeout(fn, 400); } catch (e) { setTimeout(fn, 400); } }; idle(deckR2Sweep); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:80', e); } });

  // ——— Central hooks ———
  try {
    const __tipR2 = deckTipThumb;
    deckTipThumb = function(url) {
      if (deckLocalReal(url)) return deckLocalThumbSrc(url);
      return __tipR2.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:89', e); }
  // Avatar lookups (favorites chips, inspector dock, toasts, live alerts):
  // a local file's "avatar" is its frame. Never persisted (data URLs are big).
  try {
    const __acgR2 = avatarCacheGet;
    avatarCacheGet = function(url) {
      if (deckLocalReal(url)) return deckLocalThumb(url) || null;
      return __acgR2.apply(this, arguments);
    };
    const __acsR2 = avatarCacheSet;
    avatarCacheSet = function(url) {
      if (deckLocalReal(url)) return;
      return __acsR2.apply(this, arguments);
    };
    const __avResR2 = deckAvatarResolve;
    deckAvatarResolve = function(url) {
      if (deckLocalReal(url)) return deckLocalThumbWait(url);
      return __avResR2.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:108', e); }
  // Small avatar spots: the placeholder is an <img> too, so it swaps in place.
  try {
    const __avTagR2 = deckAvatarTag;
    deckAvatarTag = function(url, size) {
      if (!deckLocalReal(url)) return __avTagR2.apply(this, arguments);
      const h = Math.max(12, size || 16);
      return '<img loading="lazy" decoding="async" class="deck-av deck-av-local" style="width:' + Math.round(h * 16 / 9) + 'px;height:' + h + 'px" src="' + escHtml(deckLocalThumbSrc(url)) + '" alt="">';
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:117', e); }
  // History & stats modal (BY CHANNEL rows): a real thumbnail, not a tiny tile.
  try {
    const __histThumbR2 = deckHistThumb;
    deckHistThumb = function(url) {
      if (deckLocalReal(url)) return { thumb: deckLocalThumbSrc(url) };
      return __histThumbR2.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:125', e); }
  // …and a clean name instead of the raw file:/// path.
  try {
    const __histLabelR2 = deckHistLabel;
    deckHistLabel = function(k) {
      if (deckLocalReal(k)) {
        let full = String(k);
        try { full = baseName(fileUrlToPath(k)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:132', e); }
        return { text: deckLocalNiceName(k) || full, av: '', full };
      }
      return __histLabelR2.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:137', e); }
  // Library table / digest rows.
  try {
    const __libEnrichR2 = libEnrich;
    libEnrich = function() {
      const r = __libEnrichR2.apply(this, arguments);
      try { if (r && !r.thumb && deckLocalReal(r.url)) r.thumb = deckLocalThumbSrc(r.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:143', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:146', e); }
  // Up next / related rows (folder siblings of a playing file).
  try {
    const __relR2 = renderRelated;
    renderRelated = function() { if(!DeckPanelRuntime.owns('upnext'))return;
      try {
        (deckRelItems || []).forEach((it) => {
          if (it && it.url && deckLocalReal(it.url) && (!it.thumb || /#lthumb/.test(it.thumb))) it.thumb = deckLocalThumbSrc(it.url);
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:155', e); }
      return __relR2.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:158', e); }
  // Watch later cards: a local file gets the frame like Continue watching.
  try {
    const __wlR2 = renderWL;
    renderWL = function() { if(!DeckPanelRuntime.owns('watchlater'))return;
      const r = __wlR2.apply(this, arguments);
      try {
        document.querySelectorAll('#wlList .wl-card').forEach((card, i) => {
          const w = watchLater[i];
          if (!w || !deckLocalReal(w.url) || card.querySelector('img.cc-thumb')) return;
          const img = document.createElement('img');
          img.className = 'cc-thumb';
          img.alt = '';
          img.loading = 'lazy'; img.decoding = 'async';
          img.src = deckLocalThumbSrc(w.url);
          card.insertBefore(img, card.querySelector('.cc-head') || card.firstChild);
          card.classList.add('has-lthumb');
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:176', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:179', e); }

  // Recent / favorite chips: their avatar <img> shows the frame.
  function deckR2Chips(root) {
    try {
      if (!root) return;
      root.querySelectorAll('.chip[data-url]').forEach((chip) => {
        const u = chip.dataset.url;
        if (!deckLocalReal(u)) return;
        let av = chip.querySelector('img.avatar');
        if (!av) {
          av = document.createElement('img');
          av.className = 'avatar';
          av.alt = '';
          chip.insertBefore(av, chip.querySelector('.label'));
        }
        const src = deckLocalThumbSrc(u);
        if (av.getAttribute('src') !== src) av.src = src;
        av.style.display = 'block';
        av.dataset.loaded = '1';
        chip.classList.add('has-lthumb');
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:201', e); }
  }
  try {
    const __chipsR2 = renderChips;
    renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return; const r = __chipsR2.apply(this, arguments); deckR2Chips(chips); return r; };
    const __favR2 = renderFavorites;
    renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return; const r = __favR2.apply(this, arguments); deckR2Chips(favChips); return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:208', e); }
  // Lists painted during boot (before this part loaded) repaint once with
  // the hooks in place; the playlist reel caches its markup by signature.
  function deckR2RenderAll() {
    try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:212', e); }
    try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:213', e); }
    try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:214', e); }
    try { renderWL(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:215', e); }
    try { const pl = document.getElementById('plList'); if (pl) pl._sig = ''; deckPlRenderReel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:216', e); }
    try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:217', e); }
  }
  // Boot already runs all list renders in 211-audit-fixes once deckBootDone flips;
  // only re-run if 211 did not run yet after a reload/hot-patch.
  setTimeout(() => { if (typeof deckBootDone !== 'undefined' && deckBootDone) return; deckR2RenderAll(); }, 50);

  try {
    Object.assign(window.__deck25, {
      r2: {
        histOpen: () => deckHistOpen(),
        histStats: () => { try { deckHistSel = null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:225', e); } deckHistModal(); },
        evOpen: () => evOpen(),
        plOpen: (n) => deckPlOpen(n),
        libTable: () => libTableOpen(),
        render: () => deckR2RenderAll(),
        thumbSrc: (u) => deckLocalThumbSrc(u),
        ready: (u) => !!deckLocalThumb(u)
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:234', e); }

  // ——— Broken artwork fallback ———
  // Provider thumbnails and portraits disappear (404, DMCA, expired CDN
  // token) and used to leave Chrome's broken-image glyph or an empty box.
  // Every failed <img> gets a neutral frame: a film glyph for wide artwork, a
  // person glyph for square avatar spots. A later src (a refreshed proxy URL,
  // the local frame) still replaces it, and if that one fails the handler runs
  // again. Data URIs are never touched, so this cannot loop.
  const R2_BROKEN_PERSON = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#16181d"/>' +
    '<circle cx="32" cy="24" r="11" fill="#6b7280"/><path d="M11 60c2-14 10-21 21-21s19 7 21 21z" fill="#6b7280"/></svg>');
  // Broken-image swaps are collected and flushed once per frame. A failing
  // thumbnail grid can fire dozens of error events in one frame (offline, a
  // blocked host, a dead profile), and handling each inline forced a layout
  // read plus a class mutation per image, which dropped scroll frames. The
  // batch reads every box first, then writes, so one layout flush covers all.
  const R2_BROKEN_QUEUE = new Set();
  let r2BrokenFrame = 0, r2BrokenTimer = 0;
  function deckR2ScheduleBroken() {
    // Trailing 150 ms window: a grid that fails row by row during a scroll
    // collects every failure into one flush instead of one paused frame per
    // thumbnail.
    if (r2BrokenTimer || r2BrokenFrame) return;
    r2BrokenTimer = setTimeout(() => {
      r2BrokenTimer = 0;
      if (!r2BrokenFrame) r2BrokenFrame = requestAnimationFrame(deckR2FlushBroken);
    }, 150);
  }
  function deckR2ImgBrokenNow(img) {
    try {
      if (!img || img.tagName !== 'IMG') return false;
      const src = img.getAttribute('src') || '';
      if (!src || /^data:/i.test(src)) return false;
      const w = img.width || 0, h = img.height || 0;
      const square = w > 0 && h > 0 && Math.abs(w - h) <= Math.max(w, h) * 0.25;
      const next = square ? R2_BROKEN_PERSON : R2_PH.v;
      img._deckBrokenSrc = next;
      img.classList.add('deck-img-broken');
      img.src = next;
      return true;
    } catch (e) { return false; }
  }
  function deckR2FlushBroken() {
    r2BrokenFrame = 0;
    const queued = Array.from(R2_BROKEN_QUEUE); R2_BROKEN_QUEUE.clear();
    const jobs = [];
    for (const img of queued) {
      try {
        if (!img.isConnected || img.tagName !== 'IMG') continue;
        const src = img.getAttribute('src') || '';
        if (!src || /^data:/i.test(src)) continue;
        // Read pass: one layout flush for the whole batch.
        const w = img.width || 0, h = img.height || 0;
        jobs.push([img, w > 0 && h > 0 && Math.abs(w - h) <= Math.max(w, h) * 0.25 ? R2_BROKEN_PERSON : R2_PH.v]);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:broken-read', e); }
    }
    for (const [img, next] of jobs) {
      try {
        img._deckBrokenSrc = next;
        if (!img.classList.contains('deck-img-broken')) img.classList.add('deck-img-broken');
        img.src = next;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:broken-write', e); }
    }
  }
  // Explicit calls (tests, callers that need the swap immediately) stay sync.
  function deckR2ImgBroken(img) { return deckR2ImgBrokenNow(img); }
  function deckR2ImgBrokenSoon(img) {
    if (!img || img.tagName !== 'IMG' || R2_BROKEN_QUEUE.has(img)) return;
    R2_BROKEN_QUEUE.add(img);
    deckR2ScheduleBroken();
  }
  try {
    document.addEventListener('error', (e) => {
      const t = e.target;
      if (!t || t.tagName !== 'IMG') return;
      const dead = t.getAttribute('src') || '';
      if (dead && !/^data:/i.test(dead) && (t.classList.contains('avatar') || t.classList.contains('deck-av')) && !t.dataset.avRetried) {
        const url = t.dataset.avatarUrl || t.dataset.url || t.closest?.('[data-url]')?.dataset?.url || '';
        if (url && typeof deckAvatarResolve === 'function') {
          t.dataset.avRetried = '1';
          try { if (typeof avatarCacheEvictUrl === 'function') avatarCacheEvictUrl(dead); } catch (_e) { deckDebugCatch('108-thumbs-everywhere', _e); }
          try { if (typeof avatarMapEvictUrl === 'function') avatarMapEvictUrl(dead); } catch (_e) { deckDebugCatch('108-thumbs-everywhere', _e); }
          deckAvatarResolve(url).then((fresh) => {
            if (fresh && fresh !== dead && t.isConnected) {
              try { if (typeof avatarCacheSet === 'function') avatarCacheSet(url, fresh); } catch (_e) { deckDebugCatch('108-thumbs-everywhere', _e); }
              t.classList.remove('deck-img-broken');
              t.src = fresh;
              t.style.display = 'block';
            }
          }).catch(() => {});
        }
      }
      deckR2ImgBrokenSoon(t);
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:broken-listener', e); }
  function deckR2ImgSweep() {
    try {
      let queued = 0;
      document.querySelectorAll('img[src]:not([src^="data:"])').forEach((img) => {
        if (img.complete && img.naturalWidth === 0 && !R2_BROKEN_QUEUE.has(img)) { R2_BROKEN_QUEUE.add(img); queued++; }
      });
      if (queued) deckR2ScheduleBroken();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:broken-sweep', e); }
  }
  const deckR2Idle = (fn) => { try { if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 2000 }); else setTimeout(fn, 400); } catch (e) { setTimeout(fn, 400); } };
  setTimeout(() => deckR2Idle(deckR2ImgSweep), 2000);
  deckEvery(6000, () => deckR2Idle(deckR2ImgSweep), { when: () => !document.hidden });
  try {
    Object.assign(window.__deck25, { imgSweep: () => { deckR2ImgSweep(); return true; }, imgBroken: (el) => deckR2ImgBroken(el) });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('108-thumbs-everywhere:img-qa', e); }
