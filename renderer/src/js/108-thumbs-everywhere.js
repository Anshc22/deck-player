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
  } catch (e) {}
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
        } catch (e) {}
      });
      document.querySelectorAll('[data-tip-img*="#lthumb="]').forEach((el) => {
        try {
          const m = /#lthumb=(.*)$/.exec(el.getAttribute('data-tip-img'));
          const d = m && deckLocalThumb(decodeURIComponent(m[1]));
          if (d) el.setAttribute('data-tip-img', d);
        } catch (e) {}
      });
    } catch (e) {}
  }
  try {
    const __repaintR2 = deckLocalThumbRepaint;
    deckLocalThumbRepaint = function() {
      const r = __repaintR2.apply(this, arguments);
      clearTimeout(R2.sweepT);
      R2.sweepT = setTimeout(deckR2Sweep, 280);
      return r;
    };
  } catch (e) {}
  // Lists that rebuild from cached items can paint an old placeholder again.
  setInterval(() => { try { if (document.querySelector('img[src*="#lthumb="]')) deckR2Sweep(); } catch (e) {} }, 2500);

  // ——— Central hooks ———
  try {
    const __tipR2 = deckTipThumb;
    deckTipThumb = function(url) {
      if (deckLocalReal(url)) return deckLocalThumbSrc(url);
      return __tipR2.apply(this, arguments);
    };
  } catch (e) {}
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
  } catch (e) {}
  // Small avatar spots: the placeholder is an <img> too, so it swaps in place.
  try {
    const __avTagR2 = deckAvatarTag;
    deckAvatarTag = function(url, size) {
      if (!deckLocalReal(url)) return __avTagR2.apply(this, arguments);
      const h = Math.max(12, size || 16);
      return '<img class="deck-av deck-av-local" style="width:' + Math.round(h * 16 / 9) + 'px;height:' + h + 'px" src="' + escHtml(deckLocalThumbSrc(url)) + '" alt="">';
    };
  } catch (e) {}
  // History & stats modal (BY CHANNEL rows): a real thumbnail, not a tiny tile.
  try {
    const __histThumbR2 = deckHistThumb;
    deckHistThumb = function(url) {
      if (deckLocalReal(url)) return { thumb: deckLocalThumbSrc(url) };
      return __histThumbR2.apply(this, arguments);
    };
  } catch (e) {}
  // …and a clean name instead of the raw file:/// path.
  try {
    const __histLabelR2 = deckHistLabel;
    deckHistLabel = function(k) {
      if (deckLocalReal(k)) {
        let full = String(k);
        try { full = baseName(fileUrlToPath(k)); } catch (e) {}
        return { text: deckLocalNiceName(k) || full, av: '', full };
      }
      return __histLabelR2.apply(this, arguments);
    };
  } catch (e) {}
  // Library table / digest rows.
  try {
    const __libEnrichR2 = libEnrich;
    libEnrich = function() {
      const r = __libEnrichR2.apply(this, arguments);
      try { if (r && !r.thumb && deckLocalReal(r.url)) r.thumb = deckLocalThumbSrc(r.url); } catch (e) {}
      return r;
    };
  } catch (e) {}
  // Up next / related rows (folder siblings of a playing file).
  try {
    const __relR2 = renderRelated;
    renderRelated = function() {
      try {
        (deckRelItems || []).forEach((it) => {
          if (it && it.url && deckLocalReal(it.url) && (!it.thumb || /#lthumb/.test(it.thumb))) it.thumb = deckLocalThumbSrc(it.url);
        });
      } catch (e) {}
      return __relR2.apply(this, arguments);
    };
  } catch (e) {}
  // Watch later cards: a local file gets the frame like Continue watching.
  try {
    const __wlR2 = renderWL;
    renderWL = function() {
      const r = __wlR2.apply(this, arguments);
      try {
        document.querySelectorAll('#wlList .wl-card').forEach((card, i) => {
          const w = watchLater[i];
          if (!w || !deckLocalReal(w.url) || card.querySelector('img.cc-thumb')) return;
          const img = document.createElement('img');
          img.className = 'cc-thumb';
          img.alt = '';
          img.src = deckLocalThumbSrc(w.url);
          card.insertBefore(img, card.querySelector('.cc-head') || card.firstChild);
          card.classList.add('has-lthumb');
        });
      } catch (e) {}
      return r;
    };
  } catch (e) {}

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
    } catch (e) {}
  }
  try {
    const __chipsR2 = renderChips;
    renderChips = function() { const r = __chipsR2.apply(this, arguments); deckR2Chips(chips); return r; };
    const __favR2 = renderFavorites;
    renderFavorites = function() { const r = __favR2.apply(this, arguments); deckR2Chips(favChips); return r; };
  } catch (e) {}
  // Lists painted during boot (before this part loaded) repaint once with
  // the hooks in place; the playlist reel caches its markup by signature.
  function deckR2RenderAll() {
    try { renderQueue(); } catch (e) {}
    try { renderChips(); } catch (e) {}
    try { renderFavorites(); } catch (e) {}
    try { renderWL(); } catch (e) {}
    try { const pl = document.getElementById('plList'); if (pl) pl._sig = ''; deckPlRenderReel(); } catch (e) {}
    try { renderContinue(); } catch (e) {}
  }
  setTimeout(deckR2RenderAll, 0);

  try {
    Object.assign(window.__deck25, {
      r2: {
        histOpen: () => deckHistOpen(),
        histStats: () => deckHistModal(),
        evOpen: () => evOpen(),
        plOpen: (n) => deckPlOpen(n),
        libTable: () => libTableOpen(),
        render: () => deckR2RenderAll(),
        thumbSrc: (u) => deckLocalThumbSrc(u),
        ready: (u) => !!deckLocalThumb(u)
      }
    });
  } catch (e) {}
