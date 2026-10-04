  // ═══ Local media: real paths, frame thumbnails, Show in folder ═══
  // Local files open through their real path (file:///…), never a session
  // blob:, so a file reopens after a restart, resumes where it stopped and
  // can use sidecar / embedded subtitles. Every list that shows a picture
  // (Continue watching, queue, recent, history, hover cards, sleeping slots)
  // gets a frame grabbed from the file itself.
  const LM = { thumbs: {}, pending: {}, failed: {}, repaintTimer: null };
  try { DECK_ICON_PATHS.folder = 'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z'; } catch (e) {}
  function deckLocalFolderSvg() {
    try { return deckIcon('folder'); } catch (e) { return '📁'; }
  }
  // file:// URL with a real absolute path (not the old 'file://Name.mkv'
  // label blob-opened files used to get).
  function deckLocalReal(u) {
    try {
      const s = String(u || '');
      if (!/^file:\/\//i.test(s)) return false;
      const p = fileUrlToPath(s);
      return /^[A-Za-z]:\\/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p) || (!isWin && /^\/./.test(p));
    } catch (e) { return false; }
  }
  function deckLocalUrlForFile(f) {
    try {
      const p = (window.deck && window.deck.pathForFile) ? window.deck.pathForFile(f) : '';
      return p ? pathToFileUrl(p) : '';
    } catch (e) { return ''; }
  }
  // Open real paths: one file just plays in `slot`. Several files all go
  // into the media queue in name order (Episode 2 before Episode 10, not in
  // the order the file dialog hands them over), and the first one plays.
  function deckOpenLocalPaths(paths, slot) {
    let list = (paths || []).filter(Boolean);
    if (list.length > 1) {
      const seen = new Set();
      list = list.filter(p => { const k = String(p).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => baseName(a).localeCompare(baseName(b), undefined, { numeric: true, sensitivity: 'base' }));
    }
    const urls = list.map(p => pathToFileUrl(p));
    if (!urls.length) return;
    const si = typeof slot === 'number' ? slot : activeSlot;
    try { setActiveSlot(si); } catch (e) {}
    try { input.value = urls[0]; } catch (e) {}
    if (urls.length > 1) {
      // Every file is in the queue, the playing one included; ones already
      // there stay where they are.
      let added = 0;
      urls.forEach((u) => { if (deckQueueAddItem(u, baseName(fileUrlToPath(u))) === 'added') added++; });
      try { const k = deckInQueue(urls[0]); if (k >= 0) ytQueueIndex = k; } catch (e) {}
      try { saveQueue(); renderQueue(); document.body.classList.remove('queue-hidden'); } catch (e) {}
      loadUrl(urls[0], si);
      const had = urls.length - added;
      errorLine.textContent = 'Playing ' + baseName(list[0]) + ' · all ' + urls.length + ' files are in the queue' + (had ? ' (' + had + ' were already there)' : '') + '.';
      return;
    }
    loadUrl(urls[0], si);
  }
  // "Special.Ops.Lioness.S01E07.1080p.x265-ELiTE[EZTVx.to].mkv" →
  // "Special Ops Lioness · S01E07"; "Some.Movie.2020.1080p.WEB.mp4" →
  // "Some Movie (2020)". The full file name stays in tooltips.
  function deckLocalNiceName(u) {
    try {
      const file = baseName(fileUrlToPath(u));
      const g = subQueryFrom(file);
      const p2 = (n) => String(n).padStart(2, '0');
      if (g.season != null && g.q) return g.q + ' · S' + p2(g.season) + 'E' + p2(g.episode);
      const t = file.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/\[[^\]]*\]/g, ' ').replace(/[._]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
      const y = t.match(/\b(19|20)\d{2}\b/);
      if (y && y.index > 0) return t.slice(0, y.index).replace(/[\s(-]+$/, '').trim() + ' (' + y[0] + ')';
      return g.q || t || file;
    } catch (e) { return ''; }
  }
  try {
    const __displayTitleLm = displayTitle;
    displayTitle = function(item) {
      if (item && deckLocalReal(item.url)) { const n = deckLocalNiceName(item.url); if (n) return condenseTitle(n); }
      return __displayTitleLm.apply(this, arguments);
    };
    const __friendlyLm = deckFriendlyLabel;
    deckFriendlyLabel = function(url) {
      if (deckLocalReal(url)) { const n = deckLocalNiceName(url); if (n) return condenseTitle(n, 60); }
      return __friendlyLm.apply(this, arguments);
    };
  } catch (e) {}
  // ——— Thumbnails ———
  function deckLocalThumbRepaint() {
    clearTimeout(LM.repaintTimer);
    LM.repaintTimer = setTimeout(() => {
      // Placeholders already on screen swap in place; lists that build their
      // own <img> (queue, recent, history) re-render once.
      try {
        document.querySelectorAll('[data-lthumb]').forEach((ph) => {
          const d = LM.thumbs[ph.getAttribute('data-lthumb')];
          if (!d) return;
          const img = document.createElement('img');
          img.className = ph.getAttribute('data-lcls') || '';
          img.alt = '';
          img.src = d;
          ph.replaceWith(img);
        });
      } catch (e) {}
      try { renderQueue(); } catch (e) {}
      try { renderChips(); } catch (e) {}
    }, 250);
  }
  function deckLocalThumb(u) {
    if (!deckLocalReal(u)) return null;
    if (LM.thumbs[u]) return LM.thumbs[u];
    if (LM.pending[u] || LM.failed[u] || !window.deck || !window.deck.localThumb) return null;
    if (/\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wma)$/i.test(u)) { LM.failed[u] = true; return null; }
    LM.pending[u] = true;
    window.deck.localThumb(u).then((r) => {
      delete LM.pending[u];
      if (r && r.ok && r.data) { LM.thumbs[u] = r.data; deckLocalThumbRepaint(); }
      else LM.failed[u] = true;
    }).catch(() => { delete LM.pending[u]; LM.failed[u] = true; });
    return null;
  }
  // <img> when the frame is ready, else a film-strip placeholder that swaps
  // itself for the frame when it arrives.
  function deckLocalThumbHtml(u, cls) {
    const d = deckLocalThumb(u);
    if (d) return '<img class="' + escHtml(cls || '') + '" alt="" src="' + escHtml(d) + '">';
    const audio = /\.(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wma)$/i.test(String(u || ''));
    return '<span class="lthumb-ph ' + escHtml(cls || '') + '"' + (LM.failed[u] ? '' : ' data-lthumb="' + escHtml(u) + '" data-lcls="' + escHtml(cls || '') + '"') + '>' +
      (audio ? '<span class="lthumb-note">♪</span>' : deckIcon('film')) + '</span>';
  }
  async function deckLocalReveal(u) {
    try {
      if (!deckLocalReal(u)) { errorLine.textContent = 'Deck does not know where this file lives — open it again with File.'; return; }
      const r = await window.deck.localReveal(u);
      if (r && r.ok && r.missing) errorLine.textContent = 'The file is no longer there — opened the folder it was in.';
      else if (!r || !r.ok) errorLine.textContent = 'File not found: ' + baseName(fileUrlToPath(u)) + ' was moved or deleted.';
    } catch (e) {}
  }
  // Every list's thumbnail lookup knows local files now.
  try {
    const __tipThumbLm = deckTipThumb;
    deckTipThumb = function(url) {
      const r = __tipThumbLm.apply(this, arguments);
      if (r) return r;
      return deckLocalThumb(url);
    };
  } catch (e) {}
  // Avatar spots (recent chips, history, favorites, dupes…) show the frame
  // as a small 16:9 tile instead of an empty circle.
  try {
    const __avatarLm = deckAvatarTag;
    deckAvatarTag = function(url, size) {
      if (!deckLocalReal(url)) return __avatarLm.apply(this, arguments);
      const h = Math.max(12, size || 16);
      const st = 'width:' + Math.round(h * 16 / 9) + 'px;height:' + h + 'px';
      const d = deckLocalThumb(url);
      if (d) return '<img class="deck-av deck-av-local" style="' + st + '" src="' + escHtml(d) + '" alt="">';
      return '<span class="deck-av deck-av-local deck-av-ph" style="' + st + '"' + (LM.failed[url] ? '' : ' data-lthumb="' + escHtml(url) + '" data-lcls="deck-av deck-av-local"') + '></span>';
    };
  } catch (e) {}
  try {
    const __slpThumbLm = slpThumb;
    slpThumb = function(s) {
      const r = __slpThumbLm.apply(this, arguments);
      if (r) return r;
      return (s && deckLocalThumb(s.url)) || '';
    };
  } catch (e) {}
  // ——— Show in folder: native player bar + right-click menu ———
  try {
    const __buildNvLm = deckBuildNativePlayer;
    deckBuildNativePlayer = function(opts) {
      const wrap = __buildNvLm.apply(this, arguments);
      try {
        const key = opts && opts.urlKey;
        const bar = wrap.querySelector('.nv-bar');
        if (bar && deckLocalReal(key) && !bar.querySelector('.nv-reveal')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'nv-reveal';
          b.title = 'Show in folder';
          b.innerHTML = deckLocalFolderSvg();
          b.addEventListener('click', (e) => { e.stopPropagation(); deckLocalReveal(key); });
          const full = bar.querySelector('button[title="Fullscreen"]');
          bar.insertBefore(b, full || null);
        }
      } catch (e) {}
      return wrap;
    };
  } catch (e) {}
  try {
    const __ctxOpenLm = deckCtxOpen;
    deckCtxOpen = function(x, y, tg) {
      const r = __ctxOpenLm.apply(this, arguments);
      try {
        const url = tg && tg.url;
        if (deckCtxEl && deckLocalReal(url)) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctx-item';
          b.innerHTML = deckLocalFolderSvg() + '<span>Show in folder</span>';
          b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); deckLocalReveal(url); });
          const head = deckCtxEl.querySelector('.ctx-head');
          deckCtxEl.insertBefore(b, head ? head.nextSibling : deckCtxEl.firstChild);
          const o = document.createElement('button');
          o.type = 'button';
          o.className = 'ctx-item';
          o.innerHTML = deckIcon('window') + '<span>Open in default app</span>';
          o.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); try { window.deck.localOpen(url); } catch (err) {} });
          deckCtxEl.insertBefore(o, b.nextSibling);
          // A local file has no web page to open.
          deckCtxEl.querySelectorAll('.ctx-item').forEach((it) => { if (/^Open in browser$/.test(it.textContent.trim())) it.remove(); });
        }
      } catch (e) {}
      return r;
    };
  } catch (e) {}
  // Entries saved before Deck kept real paths ('file://Name.mkv') can't be
  // found again: say so instead of failing with a generic load error.
  try {
    const __loadUrlLm = loadUrl;
    loadUrl = function(raw) {
      const t = String(raw || '').trim();
      if (/^file:\/\//i.test(t) && !deckLocalReal(t)) {
        let nm = t.replace(/^file:\/+/i, '');
        try { nm = decodeURIComponent(nm); } catch (e) {}
        errorLine.textContent = 'Deck no longer knows where “' + nm.slice(0, 60) + '” is — open it again with File (from now on Deck remembers the location).';
        return Promise.resolve(false);
      }
      return __loadUrlLm.apply(this, arguments);
    };
  } catch (e) {}
  // Playing from the queue left the link box showing the previous item.
  try {
    const __pqiLm = playQueueIndex;
    playQueueIndex = function(idx) {
      const r = __pqiLm.apply(this, arguments);
      try { const it = ytQueue[idx]; if (it && it.url && !it.blobUrl && !/^blob:/i.test(it.url)) input.value = it.url; } catch (e) {}
      return r;
    };
  } catch (e) {}
  // Files dropped straight onto a slot play there (real path, so they resume).
  try {
    frames.forEach((f) => {
      f.addEventListener('drop', (e) => {
        try {
          const dt = e.dataTransfer;
          const files = Array.from((dt && dt.files) || []).filter(x => /^(video|audio)\//.test(x.type) || /\.(mp4|mkv|webm|mov|avi|m4v|mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(x.name));
          if (!files.length) return;
          const paths = files.map(x => { try { return window.deck.pathForFile(x) || ''; } catch (err) { return ''; } }).filter(Boolean);
          if (!paths.length) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          const to = +f.getAttribute('data-slot');
          if (to >= layoutCount) return;
          deckOpenLocalPaths(paths, to);
        } catch (err) {}
      }, true);
    });
  } catch (e) {}
  try {
    Object.assign(window.__deck25, {
      localReal: (u) => deckLocalReal(u),
      localName: (u) => deckLocalNiceName(u),
      localThumb: (u) => deckLocalThumb(u),
      openLocalPaths: (p, i) => deckOpenLocalPaths(p, i),
      slotInfo: (i) => { const s = slots[i]; return s ? { url: s.url, kind: s.kind || '', pkind: (s.parsed && s.parsed.kind) || '', file: (s.parsed && s.parsed.file) || null, blob: !!(s.parsed && s.parsed.blobUrl) } : null; }
    });
  } catch (e) {}
