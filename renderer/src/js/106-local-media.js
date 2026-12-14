  // ═══ Local media: real paths, frame thumbnails, Show in folder ═══
  // Local files open through their real path (file:///…), never a session
  // blob:, so a file reopens after a restart, resumes where it stopped and
  // can use sidecar / embedded subtitles. Every list that shows a picture
  // (Continue watching, queue, recent, history, hover cards, sleeping slots)
  // gets a frame grabbed from the file itself.
  const LM = { thumbs: {}, order: [], pending: {}, failed: {}, repaintTimer: null };
  const LM_THUMB_MAX = 100;
  function lmThumbPut(u, data) {
    if (!u || !data) return;
    LM.thumbs[u] = data;
    const idx = LM.order.indexOf(u);
    if (idx >= 0) LM.order.splice(idx, 1);
    LM.order.push(u);
    while (LM.order.length > LM_THUMB_MAX) {
      const evict = LM.order.shift();
      if (evict && evict !== u) delete LM.thumbs[evict];
    }
  }
  try { DECK_ICON_PATHS.folder = 'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:8', e); }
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
  // Open real paths: when `slot` is empty, one file plays in `slot` and several
  // files go into the media queue in natural name order with the first one
  // playing. When `slot` is already occupied, ask whether to add the file(s) to
  // the queue or replace the occupied slot (unless opts.replace or opts.queue
  // explicitly chooses).
  function deckOpenLocalPaths(paths, slot, opts) {
    opts = opts || {};
    let list = (paths || []).filter(Boolean);
    if (list.length > 1) {
      const seen = new Set();
      list = list.filter(p => { const k = String(p).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => baseName(a).localeCompare(baseName(b), undefined, { numeric: true, sensitivity: 'base' }));
    }
    const urls = list.map(p => pathToFileUrl(p));
    if (!urls.length) return;
    const si = typeof slot === 'number' ? slot : activeSlot;
    const labels = list.map(p => baseName(p));
    const queueOnly = () => {
      let added = 0;
      const pq = typeof window !== 'undefined' ? window.DeckPlayQueue : null;
      if (pq && typeof pq.add === 'function') {
        urls.forEach((u, idx) => { if (pq.add(u, labels[idx] || baseName(fileUrlToPath(u)), { silent: true }) === 'added') added++; });
      } else {
        urls.forEach((u) => { if (deckQueueAddItem(u, baseName(fileUrlToPath(u))) === 'added') added++; });
        try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:queue-only-save', e); }
      }
      const had = urls.length - added;
      try {
        if (urls.length === 1) {
          errorLine.textContent = (added ? ('Added ' + labels[0] + ' to Media queue') : ('“' + labels[0] + '” is already in Media queue')) + ' · kept slot ' + (si + 1) + ' playing.';
        } else {
          errorLine.textContent = 'Added ' + (added === urls.length ? ('all ' + urls.length) : (added + ' of ' + urls.length)) + ' files to Media queue' + (had ? (' (' + had + ' were already there)') : '') + ' · kept slot ' + (si + 1) + ' playing.';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:queue-only-msg', e); }
      return 'queue';
    };
    const libraryOnly = () => {
      let added = 0;
      urls.forEach((u, idx) => {
        if (deckQueueAddItem(u, labels[idx] || baseName(fileUrlToPath(u))) === 'added') added++;
      });
      try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:library-only-save', e); }
      const had = urls.length - added;
      try {
        if (urls.length === 1) {
          errorLine.textContent = (added ? ('Added ' + labels[0] + ' to Media library') : ('“' + labels[0] + '” is already in Media library')) + ' · kept slot ' + (si + 1) + ' playing.';
        } else {
          errorLine.textContent = 'Added ' + (added === urls.length ? ('all ' + urls.length) : (added + ' of ' + urls.length)) + ' files to Media library' + (had ? (' (' + had + ' were already there)') : '') + ' · kept slot ' + (si + 1) + ' playing.';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:library-only-msg', e); }
      return 'library';
    };
    const playAndQueue = (targetSlot) => {
      const dst = typeof targetSlot === 'number' ? targetSlot : si;
      try { setActiveSlot(dst); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:41', e); }
      try { input.value = urls[0]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:42', e); }
      if (urls.length > 1) {
        // Every file is in the Media queue, the playing one included; ones already
        // there stay where they are.
        let added = 0;
        const pq = typeof window !== 'undefined' ? window.DeckPlayQueue : null;
        if (pq && typeof pq.add === 'function') {
          urls.forEach((u, idx) => { if (pq.add(u, labels[idx] || baseName(fileUrlToPath(u)), { silent: true }) === 'added') added++; });
        } else {
          urls.forEach((u) => { if (deckQueueAddItem(u, baseName(fileUrlToPath(u))) === 'added') added++; });
          try { const k = deckInQueue(urls[0]); if (k >= 0) ytQueueIndex = k; } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:48', e); }
          try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:49', e); }
        }
        loadUrl(urls[0], dst);
        const had = urls.length - added;
        errorLine.textContent = 'Playing ' + labels[0] + ' in slot ' + (dst + 1) + ' · all ' + urls.length + ' files are in Media queue' + (had ? ' (' + had + ' were already there)' : '') + '.';
        return dst === si ? 'replace' : ('slot:' + dst);
      }
      loadUrl(urls[0], dst);
      return dst === si ? 'replace' : ('slot:' + dst);
    };
    const openInNewSlot = () => {
      const maxS = typeof MAX_SLOTS === 'number' ? MAX_SLOTS : slots.length;
      const free = Array.from({ length: maxS }, (_, k) => k).find(k => !(slots[k] && slots[k].url));
      if (!Number.isInteger(free)) {
        try { errorLine.textContent = 'All slots are in use. Close a slot or add to Media queue.'; } catch (_e) { deckDebugCatch('106-local-media', _e); }
        return 'cancel';
      }
      if (typeof layoutCount === 'number' && free >= layoutCount) {
        try { if (typeof deckReserveSlot === 'function') deckReserveSlot(free); } catch (_e) { deckDebugCatch('106-local-media', _e); }
        layoutCount = Math.max(layoutCount, (typeof layoutAutoFit !== 'undefined' && layoutAutoFit && typeof minimalLayoutFor === 'function') ? minimalLayoutFor(free + 1) : (free + 1));
        try { if (typeof applyLayout === 'function') applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:new-slot-layout', e); }
      }
      playAndQueue(free);
      return 'new-slot';
    };
    if (opts.queue || opts.action === 'queue') return queueOnly();
    if (opts.library || opts.action === 'library') return libraryOnly();
    const occupied = !!(slots[si] && slots[si].url);
    if (occupied && !opts.replace && opts.action !== 'replace' && urls.length === 1) {
      const sameFile = (() => {
        try {
          if (typeof deckCanonUrl === 'function') return deckCanonUrl(slots[si].url) === deckCanonUrl(urls[0]);
          return String(slots[si].url).toLowerCase() === String(urls[0]).toLowerCase();
        } catch (_) { return false; }
      })();
      if (sameFile) {
        try { setActiveSlot(si); } catch (_e) { deckDebugCatch('106-local-media', _e); }
        try { errorLine.textContent = 'Already playing ' + labels[0] + ' in slot ' + (si + 1) + '.'; } catch (_e) { deckDebugCatch('106-local-media', _e); }
        return 'same';
      }
    }
    if (occupied && !opts.replace && opts.action !== 'replace' && typeof deckConfirmLocalSlotAction === 'function') {
      return deckConfirmLocalSlotAction(si, urls, labels).then((choice) => {
        if (choice === 'queue') return queueOnly();
        if (choice === 'library') return libraryOnly();
        if (choice === 'replace') return playAndQueue(si);
        if (choice === 'new-slot') return openInNewSlot();
        if (typeof choice === 'string' && choice.indexOf('slot:') === 0) {
          const picked = parseInt(choice.slice(5), 10);
          if (Number.isInteger(picked) && picked >= 0) return playAndQueue(picked);
        }
        try { errorLine.textContent = 'Kept slot ' + (si + 1) + ' as it was.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:cancel-msg', e); }
        return 'cancel';
      });
    }
    return playAndQueue(si);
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:83', e); }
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
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:100', e); }
      try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:101', e); }
      try { if (window.DeckPlayQueue && typeof window.DeckPlayQueue.render === 'function') window.DeckPlayQueue.render(); } catch (_e) { deckDebugCatch('106-local-media', _e); }
      try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:102', e); }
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
      if (r && r.ok && r.data) { lmThumbPut(u, r.data); deckLocalThumbRepaint(); }
      else LM.failed[u] = true;
    }).catch(() => { delete LM.pending[u]; LM.failed[u] = true; });
    return null;
  }
  // <img> when the frame is ready, else a film-strip placeholder that swaps
  // itself for the frame when it arrives.
  function deckLocalThumbHtml(u, cls) {
    const d = deckLocalThumb(u);
    if (d) return '<img loading="lazy" decoding="async" class="' + escHtml(cls || '') + '" alt="" src="' + escHtml(d) + '">';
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:133', e); }
  }
  // Every list's thumbnail lookup knows local files now.
  try {
    const __tipThumbLm = deckTipThumb;
    deckTipThumb = function(url) {
      const r = __tipThumbLm.apply(this, arguments);
      if (r) return r;
      return deckLocalThumb(url);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:143', e); }
  // Avatar spots (recent chips, history, favorites, dupes…) show the frame
  // as a small 16:9 tile instead of an empty circle.
  try {
    const __avatarLm = deckAvatarTag;
    deckAvatarTag = function(url, size) {
      if (!deckLocalReal(url)) return __avatarLm.apply(this, arguments);
      const h = Math.max(12, size || 16);
      const st = 'width:' + Math.round(h * 16 / 9) + 'px;height:' + h + 'px';
      const d = deckLocalThumb(url);
      if (d) return '<img loading="lazy" decoding="async" class="deck-av deck-av-local" style="' + st + '" src="' + escHtml(d) + '" alt="">';
      return '<span class="deck-av deck-av-local deck-av-ph" style="' + st + '"' + (LM.failed[url] ? '' : ' data-lthumb="' + escHtml(url) + '" data-lcls="deck-av deck-av-local"') + '></span>';
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:156', e); }
  try {
    const __slpThumbLm = slpThumb;
    slpThumb = function(s) {
      const r = __slpThumbLm.apply(this, arguments);
      if (r) return r;
      return (s && deckLocalThumb(s.url)) || '';
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:164', e); }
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
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:183', e); }
      return wrap;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:186', e); }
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
          o.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); try { window.deck.localOpen(url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('106-local-media:205', err); } });
          deckCtxEl.insertBefore(o, b.nextSibling);
          // A local file has no web page to open.
          deckCtxEl.querySelectorAll('.ctx-item').forEach((it) => { if (/^Open in browser$/.test(it.textContent.trim())) it.remove(); });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:210', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:213', e); }
  // Entries saved before Deck kept real paths ('file://Name.mkv') can't be
  // found again: say so instead of failing with a generic load error.
  try {

    deckHook('loadUrl', '106-local-media-__loadUrlLm', function(next, args) { const __loadUrlLm = function() { return next(Array.from(arguments)); }; return (function(raw) {
      const t = String(raw || '').trim();
      if (/^file:\/\//i.test(t) && !deckLocalReal(t)) {
        let nm = t.replace(/^file:\/+/i, '');
        try { nm = decodeURIComponent(nm); } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:222', e); }
        errorLine.textContent = 'Deck no longer knows where “' + nm.slice(0, 60) + '” is — open it again with File (from now on Deck remembers the location).';
        return Promise.resolve(false);
      }
      return __loadUrlLm.apply(this, arguments);
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:228', e); }
  // Playing from the queue left the link box showing the previous item.
  try {
    const __pqiLm = playQueueIndex;
    playQueueIndex = function(idx) {
      const r = __pqiLm.apply(this, arguments);
      try { const it = ytQueue[idx]; if (it && it.url && !it.blobUrl && !/^blob:/i.test(it.url)) input.value = it.url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:234', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:237', e); }
  // Files dropped straight onto a slot play there (real path, so they resume).
  try {
    frames.forEach((f) => {
      f.addEventListener('drop', (e) => {
        try {
          const dt = e.dataTransfer;
          const files = Array.from((dt && dt.files) || []);
          if (!files.length) return;
          const paths = files.map(x => { try { return window.deck.pathForFile(x) || ''; } catch (err) { return ''; } }).filter(Boolean);
          if (!paths.length) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          const to = +f.getAttribute('data-slot');
          if (to >= layoutCount) return;
          deckOpenLocalPaths(paths, to);
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('106-local-media:253', err); }
      }, true);
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:256', e); }
  try {
    Object.assign(window.__deck25, {
      localReal: (u) => deckLocalReal(u),
      localName: (u) => deckLocalNiceName(u),
      localThumb: (u) => deckLocalThumb(u),
      openLocalPaths: (p, i, opts) => deckOpenLocalPaths(p, i, opts),
      slotInfo: (i) => { const s = slots[i]; return s ? { url: s.url, kind: s.kind || '', pkind: (s.parsed && s.parsed.kind) || '', file: (s.parsed && s.parsed.file) || null, blob: !!(s.parsed && s.parsed.blobUrl) } : null; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('106-local-media:265', e); }
