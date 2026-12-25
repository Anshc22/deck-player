  // ═══ Universal Thumbnail Hover Watched Toggle ═══
  // Shows a compact watched-toggle button on hover over any video thumbnail
  // across the app (Home, Continue Watching, Up Next, VOD Browser, Media
  // Library, Media Queue, Watch History, Watch Later, Playlists, Clips,
  // Command Palette) without mutating card/grid DOM or nesting buttons.
  (function() {
    if (document.getElementById('deckThumbWatchBtn')) return;
    const THUMB_SEL = [
      '.dk-home-th',
      '.vb-thumb',
      '.cc-thumb',
      '.q-thumb',
      '.pq-thumb',
      '.rel-thumb',
      '.rel-thumb-wrap',
      '.hs-thumb',
      '.hs-stream-media',
      '.hist-thumb',
      '.cat-th',
      '.pal-th:not(.pal-av)',
      '.section-preview-row > img',
      '.section-video-preview .mt-thumb',
      '.mt-li[data-drag-url] > img',
      '#deckFloatTip .mt-thumb',
      '.di-row > img',
      '.di-detail .mt-thumb'
    ].join(',');
    const HOST_SEL = '.mt-li[data-drag-url], [data-url], [data-tip-url], [data-drag-url], .palette-item, .dk-home-card, .vb-card, .continue-card, .queue-item, .pq-item, .rel-item, .hs-row, .hist-bar-row, .pl-row, .cat-card, .section-preview-row, .section-video-preview, #deckFloatTip.media-tip, .di-row, .di-detail';
    const SKIP_IMG_SEL = '.deck-av,.pal-av,.av,.chan-av,.chat-av,.ctx-thumb,.replace-art img,.replace-avatar img,.dk-avp img';
    const LIVE_KINDS = new Set(['twitch', 'kick', 'youtube-channel', 'website']);
    // Small controls that share a thumbnail's corners (add "+", close "x",
    // selection ticks, watched check). The toggle must sit beside them, not
    // on top of them.
    const CONTROL_SEL = 'button, a[href], input[type="checkbox"], [role="button"], .deck-bulk-box, .cat-ck, .cc-x, .cc-done, .cc-reveal, .wl-check, .vb-x, .vb3-ck, .pl-x, .du-card-more';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'deckThumbWatchBtn';
    btn.className = 'dk-thumb-watch-btn';
    btn.setAttribute('data-no-action-icon', '');
    btn.setAttribute('aria-label', 'Toggle watched status');
    btn.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5" class="tw-ring"/><path d="M6.7 10.2l2.2 2.3 4.6-4.8" class="tw-tick"/></svg>';
    document.body.appendChild(btn);

    let curThumb = null;
    let curUrl = '';
    let curLabel = '';
    let hideT = 0;

    function isWatchableVideoUrl(url, host) {
      if (!url || !/^(https?:|file:)/i.test(url)) return false;
      if (host) {
        if (host.classList.contains('cc-live')) return false;
        if (host.querySelector('.dk-home-live, .live-badge.on')) return false;
      }
      try {
        const canon = typeof deckCanonUrl === 'function' ? deckCanonUrl(url) : url;
        if (typeof liveStatus === 'object' && liveStatus && (liveStatus[url] === 'on' || liveStatus[canon] === 'on')) return false;
        if (typeof deckVinfoGet === 'function') {
          const vi = deckVinfoGet(url);
          if (vi && vi.live) return false;
        }
        if (typeof slots !== 'undefined' && Array.isArray(slots) && typeof deckYtSlotLive === 'function') {
          if (slots.some(s => s && s.url && (s.url === url || (typeof deckCanonUrl === 'function' && deckCanonUrl(s.url) === canon)) && deckYtSlotLive(s))) return false;
        }
      } catch (_e) {}
      try {
        if (typeof parseUrl === 'function') {
          const p = parseUrl(url);
          if (p && LIVE_KINDS.has(p.kind)) return false;
        }
      } catch (_e) {}
      return true;
    }

    function resolveTarget(el) {
      if (!el || el.nodeType !== 1) return null;
      if (el.closest('#deckThumbWatchBtn, .deck-ctx-menu, .replace-media-list, #askModal')) return null;
      let thumb = el.closest(THUMB_SEL);
      if (!thumb && el.tagName === 'IMG' && !el.matches(SKIP_IMG_SEL)) {
        const r = el.getBoundingClientRect();
        if (r.width >= 32 && r.height >= 18) thumb = el;
      }
      if (!thumb) return null;
      const host = thumb.closest(HOST_SEL);
      if (!host) return null;
      let url = host.getAttribute('data-url') || host.getAttribute('data-tip-url') || host.getAttribute('data-drag-url') || thumb.getAttribute('data-lthumb') || '';
      if (!url && host._paletteItem && host._paletteItem.url) url = host._paletteItem.url;
      if (!isWatchableVideoUrl(url, host)) return null;
      const lblEl = host.querySelector('.dk-home-txt b, .vb-title, .cc-label, .q-title, .pq-title, .rel-title, .hs-title, .pal-row-label, .section-preview-play');
      const label = (lblEl && lblEl.textContent ? lblEl.textContent.trim() : '') || host.getAttribute('title') || '';
      return { thumb, host, url, label };
    }

    function paintState() {
      if (!curUrl) return;
      const watched = typeof deckIsWatched === 'function' ? deckIsWatched(curUrl) : !!deckWatchInfo(curUrl)?.done;
      const actual = typeof deckWatchActualProgress === 'function' ? deckWatchActualProgress(curUrl) : { pct: 0 };
      btn.classList.toggle('is-watched', watched);
      btn.setAttribute('aria-pressed', String(watched));
      const tip = watched
        ? (actual.pct > 0 ? ('Watched — click to restore actual watch time (' + actual.pct + '%)') : 'Watched — click to mark as unwatched')
        : (actual.pct > 0 ? ('Mark as fully watched (actual: ' + actual.pct + '%)') : 'Mark as fully watched');
      btn.title = tip;
      btn.setAttribute('aria-label', tip);
    }

    function thumbControls(thumb, host) {
      if (!host) return [];
      const r = thumb.getBoundingClientRect();
      const out = [];
      for (const el of host.querySelectorAll(CONTROL_SEL)) {
        if (el === btn || el.contains(btn)) continue;
        let b;
        try { b = el.getBoundingClientRect(); } catch (_e) { continue; }
        if (b.width < 8 || b.height < 8 || b.width > 48 || b.height > 48) continue;
        if (b.bottom <= r.top || b.top >= r.bottom || b.right <= r.left || b.left >= r.right) continue;
        let cs;
        try { cs = getComputedStyle(el); } catch (_e) { cs = null; }
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) continue;
        out.push(b);
      }
      return out;
    }

    let lastPosThumb = null, lastPosHost = null, lastPosRect = null, lastPosX = null, lastPosY = null;
    function resetPosCache() { lastPosThumb = null; lastPosHost = null; lastPosRect = null; lastPosX = null; lastPosY = null; }

    function positionFor(thumb, host, force) {
      if (!thumb || !thumb.isConnected) { hideNow(); return false; }
      const r = thumb.getBoundingClientRect();
      if (r.width < 20 || r.height < 16 || r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
        hideNow();
        return false;
      }
      if (!force && lastPosThumb === thumb && lastPosHost === host && lastPosRect &&
          Math.abs(r.left - lastPosRect.left) < 0.5 && Math.abs(r.top - lastPosRect.top) < 0.5 &&
          Math.abs(r.width - lastPosRect.width) < 0.5 && Math.abs(r.height - lastPosRect.height) < 0.5) {
        return true;
      }
      lastPosThumb = thumb;
      lastPosHost = host;
      lastPosRect = { left: r.left, top: r.top, width: r.width, height: r.height };
      const compact = r.height < 44 || r.width < 72;
      btn.classList.toggle('is-compact', compact);
      const size = compact ? 20 : 26;
      const pad = compact ? 2 : 6;
      const gap = compact ? 3 : 6;
      const controls = thumbControls(thumb, host);
      const fits = (x, y) => x >= r.left + pad - 1 && x + size <= r.right - pad + 1 && y >= r.top + pad - 1 && y + size <= r.bottom - pad + 1;
      const collides = (x, y) => controls.some(b => x < b.right + gap && x + size > b.left - gap && y < b.bottom + gap && y + size > b.top - gap);
      const clampX = x => Math.max(2, Math.min(window.innerWidth - size - 2, x));
      const clampY = y => Math.max(2, Math.min(window.innerHeight - size - 2, y));
      const x0 = Math.round(clampX(r.right - size - pad));
      const y0 = Math.round(clampY(r.top + pad));
      // Preferred spot is the thumbnail's top-right corner, but the same
      // corner often holds a card's own control (add "+", close "x",
      // selection tick, watched check). Slide left of whatever is there
      // instead of covering it, then fall back below the top strip.
      const topHits = controls.filter(b => x0 < b.right + gap && x0 + size > b.left - gap && y0 < b.bottom + gap && y0 + size > b.top - gap);
      const candidates = [[x0, y0]];
      if (topHits.length) candidates.push([Math.floor(clampX(Math.min(...topHits.map(b => b.left)) - size - gap)), y0]);
      const column = controls.filter(b => x0 < b.right + gap && x0 + size > b.left - gap);
      if (column.length) {
        const below = Math.round(clampY(Math.max(...column.map(b => b.bottom + gap))));
        candidates.push([x0, below]);
        if (topHits.length) candidates.push([Math.floor(clampX(Math.min(...topHits.map(b => b.left)) - size - gap)), below]);
      }
      let picked = null;
      for (const [x, y] of candidates) {
        if (fits(x, y) && !collides(x, y)) { picked = [x, y]; break; }
      }
      if (!picked) {
        for (const [x, y] of candidates) {
          if (fits(x, y)) { picked = [x, y]; break; }
        }
      }
      if (!picked) picked = [x0, y0];
      if (lastPosX !== picked[0]) { btn.style.left = picked[0] + 'px'; lastPosX = picked[0]; }
      if (lastPosY !== picked[1]) { btn.style.top = picked[1] + 'px'; lastPosY = picked[1]; }
      return true;
    }

    function showFor(info) {
      clearTimeout(hideT);
      if (curThumb !== info.thumb) resetPosCache();
      curThumb = info.thumb;
      curUrl = info.url;
      curLabel = info.label;
      btn.dataset.inTip = info.thumb.closest('#deckFloatTip') ? '1' : '0';
      paintState();
      if (positionFor(info.thumb, info.host)) {
        btn.classList.add('show');
        startTrack();
      }
    }

    // Panels slide/fade open (Media library, queue popup) and scrollable
    // ancestors can move a thumbnail after the first placement. Follow the
    // hovered thumbnail while the button is visible so it never drifts onto a
    // row control or outside a compact 50x28 library thumbnail.
    function rebindThumb() {
      if (curThumb && curThumb.isConnected) return true;
      if (!curUrl) return false;
      const canon = typeof deckCanonUrl === 'function' ? deckCanonUrl(curUrl) : curUrl;
      const matchHost = (h) => {
        if (!h) return false;
        const u = h.getAttribute('data-url') || h.getAttribute('data-tip-url') || h.getAttribute('data-drag-url') || '';
        return !!u && (u === curUrl || (typeof deckCanonUrl === 'function' && deckCanonUrl(u) === canon));
      };
      if (btn.dataset.inTip === '1') {
        const tip = document.getElementById('deckFloatTip');
        if (tip && tip.classList.contains('show')) {
          const cand = tip.querySelector('.section-video-preview .mt-thumb, .mt-thumb');
          if (cand && cand.isConnected) {
            const h = cand.closest(HOST_SEL);
            if (!h || matchHost(h)) { curThumb = cand; return true; }
          }
          for (const th of tip.querySelectorAll(THUMB_SEL)) {
            if (matchHost(th.closest(HOST_SEL))) { curThumb = th; return true; }
          }
        }
      }
      for (const th of document.querySelectorAll(THUMB_SEL)) {
        if (th.isConnected && matchHost(th.closest(HOST_SEL))) {
          const r = th.getBoundingClientRect();
          if (r.width >= 20 && r.height >= 16) { curThumb = th; return true; }
        }
      }
      return false;
    }

    let trackRaf = 0, trackUntil = 0;
    function trackFrame() {
      trackRaf = 0;
      if (!btn.classList.contains('show')) return;
      if (!rebindThumb()) { hideNow(); return; }
      if (positionFor(curThumb, curThumb.closest(HOST_SEL)) && performance.now() < trackUntil) {
        trackRaf = requestAnimationFrame(trackFrame);
      }
    }
    function startTrack() {
      trackUntil = performance.now() + 360;
      if (!trackRaf) trackRaf = requestAnimationFrame(trackFrame);
    }
    function stopTrack() {
      if (trackRaf) cancelAnimationFrame(trackRaf);
      trackRaf = 0;
      trackUntil = 0;
    }

    function hideNow() {
      clearTimeout(hideT);
      stopTrack();
      resetPosCache();
      btn.classList.remove('show');
      if (document.activeElement === btn) try { btn.blur(); } catch (_e) {}
      delete btn.dataset.inTip;
      curThumb = null;
      curUrl = '';
      curLabel = '';
    }

    function scheduleHide() {
      clearTimeout(hideT);
      hideT = setTimeout(() => {
        if (!btn.matches(':hover')) hideNow();
      }, 110);
    }

    document.addEventListener('pointerover', (e) => {
      if (e.target && e.target.closest && e.target.closest('#deckThumbWatchBtn')) { clearTimeout(hideT); return; }
      if (typeof window.__deckLastScrollAt === 'number' && Date.now() - window.__deckLastScrollAt < 180) return;
      const info = resolveTarget(e.target);
      if (info) showFor(info);
      else if (curThumb && (!e.target || !curThumb.contains(e.target))) scheduleHide();
    }, true);

    btn.addEventListener('pointerenter', () => {
      clearTimeout(hideT);
      if (btn.dataset.inTip !== '1') {
        const ft = document.getElementById('deckFloatTip');
        const richOpen = !!(ft && ft.classList.contains('show') && (ft.classList.contains('section-preview') || ft.classList.contains('media-tip') || ft.classList.contains('has-rows')));
        if (!richOpen) {
          try { document.dispatchEvent(new Event('deck-hide-tooltip')); } catch (_e) {}
        }
      }
    });
    document.addEventListener('deck-hide-tooltip', () => {
      if (btn.dataset.inTip === '1') hideNow();
    });
    btn.addEventListener('pointerleave', scheduleHide);

    btn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!curUrl || typeof deckWatchToggle !== 'function') return;
      const url = curUrl, label = curLabel;
      deckWatchToggle(url, label);
      paintState();
    });

    window.addEventListener('deck-watch-changed', () => {
      try { if (typeof vbRenderSoon === 'function' && document.querySelector('#vodBrowserModal.open, #vodBrowser.open')) vbRenderSoon(); } catch (_e) {}
      try { if (typeof deckHistRender === 'function' && document.querySelector('#historyModal.open, #hsModal.open, .hs-modal.open')) deckHistRender(); } catch (_e) {}
      if (!btn.classList.contains('show')) return;
      if (!rebindThumb()) { hideNow(); return; }
      if (curUrl) paintState();
      positionFor(curThumb, curThumb.closest(HOST_SEL));
    });
    window.addEventListener('scroll', () => {
      if (btn.classList.contains('show')) {
        if (!curThumb || !curThumb.isConnected) hideNow();
        else if (btn.dataset.inTip !== '1' && typeof window.__deckLastScrollAt === 'number' && Date.now() - window.__deckLastScrollAt < 250) {
          hideNow();
        } else {
          btn.dataset.inTip = curThumb.closest('#deckFloatTip') ? '1' : '0';
          startTrack();
        }
      }
    }, true);
    window.addEventListener('resize', hideNow);
    document.addEventListener('mousedown', (e) => {
      if (btn.classList.contains('show') && !btn.contains(e.target)) hideNow();
    }, true);

    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        thumbWatch: {
          showForEl: (el) => { const info = resolveTarget(el); if (!info) return false; showFor(info); return true; },
          state: () => ({
            visible: btn.classList.contains('show'),
            watched: btn.classList.contains('is-watched'),
            compact: btn.classList.contains('is-compact'),
            url: curUrl,
            title: btn.title
          }),
          toggle: (u, l) => typeof deckWatchToggle === 'function' ? deckWatchToggle(u, l) : null
        }
      });
    } catch (_e) {}
  })();
