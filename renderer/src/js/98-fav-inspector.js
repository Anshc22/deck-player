  // ——— Favorites inspector dock: hover previews without floating cards ———
  // The favorites reel is dense: floating hover cards (text bubble, channel
  // preview) inevitably cover neighboring chips or fire while sweeping
  // across. Instead, favorite chips show NOTHING on hover — one fixed dock
  // above the reel previews the hovered chip in place. It cannot overlap
  // anything because it never moves.
  (function() {
    if (typeof favChips === 'undefined' || !favChips || !favChips.isConnected || !favChips.parentElement) return;
    let dock = document.getElementById('favInspector');
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'favInspector';
      dock.className = 'fav-inspector';
      favChips.parentElement.insertBefore(dock, favChips);
    }
    let curUrl = null, intentT = 0, resetT = 0;
    const section = favChips.closest('.reel'), heading = section?.querySelector(':scope > .reel-label');
    if (heading && typeof ResizeObserver === 'function') {
      const sizeHeading = () => {
        // Batch all computed-style and geometry reads before mutating CSS variables/classes.
        let scroller = /auto|scroll/.test(getComputedStyle(section).overflowY) ? section : section.parentElement;
        while (scroller && !/auto|scroll|hidden/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
        const pad = (scroller ? parseFloat(getComputedStyle(scroller).paddingTop) || 0 : 0) + 'px';
        const headH = Math.ceil(heading.getBoundingClientRect().height);
        const dockH = dock.getBoundingClientRect().height;
        const library = document.getElementById('library');
        const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale')) || 1;
        const controls = library && scroller === library ? [...library.querySelectorAll(':scope > .library-head,:scope > .ux-library-bar')].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0) : 0;
        const scrollerH = scroller ? scroller.clientHeight : 0;
        const height = headH + 'px';
        const compact = !!scroller && headH + dockH + Math.max(80, 72 * scale) + controls + 24 > scrollerH;
        const stickyHead = compact ? '0px' : height;
        const reading = Math.ceil(headH + dockH + Math.max(80, 72 * scale) + 24) + 'px';
        if (section.style.getPropertyValue('--fi-scroll-pad') !== pad) section.style.setProperty('--fi-scroll-pad', pad);
        if (section.style.getPropertyValue('--fi-head-h') !== height) section.style.setProperty('--fi-head-h', height);
        if (section.classList.contains('fi-preview-only-sticky') !== compact) section.classList.toggle('fi-preview-only-sticky', compact);
        if (section.style.getPropertyValue('--fi-sticky-heading') !== stickyHead) section.style.setProperty('--fi-sticky-heading', stickyHead);
        if (library && library.style.getPropertyValue('--library-reading-height') !== reading) library.style.setProperty('--library-reading-height', reading);
      };
      const headingSize = new ResizeObserver(sizeHeading);
      [heading,dock,section,document.getElementById('library'),document.getElementById('libraryBody')].filter(Boolean).forEach(el => headingSize.observe(el));
      sizeHeading();
    }
    function hintHtml() {
      return '<span class="fi-hint">Hover a favorite to preview · click to play · drag onto a slot</span>';
    }
    function reset() {
      curUrl = null;
      try { dock.innerHTML = hintHtml(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:22', e); }
    }
    // Silence every floating-hover source on favorite chips. renderFavorites
    // + deckTagLists re-add these on each render — and 13's wrapper re-adds
    // data-tip from an ASYNC callback that runs after every synchronous
    // wrapper — so stripping once per render loses the race. A targeted
    // MutationObserver wins it permanently: any tip attribute appearing on
    // a favorite chip is removed on arrival.
    let stripping = false;
    function stripEl(ch) {
      try {
        // The AD badge is Deck chrome, not channel content: its countdown
        // tooltip must survive (it can only ever be a small native bubble,
        // never a channel card). Everything else still gets stripped.
        if (ch && ch.classList && ch.classList.contains('ad-badge')) return;
        // This surface intentionally owns its preview and suppresses generic
        // tooltips. Otherwise the shared decorator adds a title every frame
        // and this observer strips it again, cloning every favorite forever.
        if (!ch.hasAttribute('data-no-tooltip')) ch.setAttribute('data-no-tooltip','');
        ['data-tip', 'data-tip-pos', 'data-tip-url', 'data-tip-img', 'data-tip-hint', 'data-nat-tip', 'data-orig-title'].forEach((a) => {
          try { ch.removeAttribute(a); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:38', e); }
        });
        if (ch.hasAttribute('title')) {
          ch.dataset.fulltitle = ch.getAttribute('title') || '';
          ch.removeAttribute('title');
        }
        if (!ch.getAttribute('aria-label') && ch.dataset.fulltitle) ch.setAttribute('aria-label', ch.dataset.fulltitle);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:45', e); }
    }
    function stripFavTips() {
      try { favChips.querySelectorAll('.chip').forEach(stripEl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:48', e); }
    }
    try {
      new MutationObserver((muts) => {
        if (stripping) return;
        stripping = true;
        try {
          muts.forEach((m) => {
            if (m.type === 'attributes' && m.target && m.target.closest && m.target.closest('#favChips')) stripEl(m.target);
            else if (m.type === 'childList') {
              (m.addedNodes || []).forEach((n) => {
                try {
                  if (n.nodeType !== 1) return;
                  if (n.matches && n.matches('#favChips .chip')) stripEl(n);
                  (n.querySelectorAll ? n.querySelectorAll('#favChips .chip, .chip') : []).forEach((c) => {
                    try { if (c.closest('#favChips')) stripEl(c); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:63', e); }
                  });
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:65', e); }
              });
            }
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:69', e); }
        stripping = false;
      }).observe(favChips, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tip', 'data-tip-pos', 'data-tip-url', 'data-tip-img', 'data-tip-hint', 'title'] });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:72', e); }
    function paint(url) {
      // Pointer/focus handlers cancel reset when the reader returns. A
      // background repaint must leave an outside-reset timer intact.
      let item = null;
      try { item = (favorites || []).find((f) => f && f.url === url) || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:76', e); }
      if (!item) { reset(); return; }
      curUrl = url;
      let name = item.label || url;
      try { if (typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(url, name); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:80', e); }
      let av = '';
      try { if (typeof avatarCacheGet === 'function') av = avatarCacheGet(url) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:82', e); }
      let plat = '';
      try { plat = (typeof deckPlatOf === 'function') ? (deckPlatOf(url) || '') : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:84', e); }
      let svg = '';
      try { if (plat && !av && typeof deckPlatSvg === 'function') svg = deckPlatSvg(plat, 'fi-plat'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:86', e); }
      let live = '';
      try {
        const st = (typeof liveStatus !== 'undefined') ? liveStatus[url] : null;
        const meta = (typeof liveMeta !== 'undefined' && liveMeta[url]) || {};
        if (st === 'on') live = '<span class="fi-live">● LIVE' + (meta.viewers != null && typeof deckCompactViewers === 'function' ? ' · ' + deckCompactViewers(meta.viewers) + ' watching' : '') + (meta.game ? ' · ' + escHtml(meta.game) : '') + '</span>';
        else if (st === 'off') live = '<span class="fi-off">○ OFF</span>';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:93', e); }
      let note = '';
      let views = '';
      try {
        const p = parseUrl(url) || {}, info = deckVinfoGet(url);
        if (!DECK_CHANNEL_KINDS[p.kind] && info.live !== true) views = deckViewsHtml(url);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:99', e); }
      try { if (typeof getNote === 'function') { const n = getNote(url); if (n) note = '<span class="fi-note">' + escHtml(n) + '</span>'; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:100', e); }
      // Live: the stream's current picture (plays muted on hover) + its title.
      let lthumb = '', ltitle = '';
      try { if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') { lthumb = (typeof deckLiveThumb === 'function' && deckLiveThumb(url)) || ''; ltitle = (typeof deckLiveTitle === 'function' && deckLiveTitle(url)) || ''; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:103', e); }
      try {
        dock.innerHTML =
          (lthumb ? '<span class="fi-thumb"><img loading="lazy" decoding="async" alt="" src="' + escHtml(lthumb) + '"></span>' : '') +
          (av ? deckAvBadge('<img loading="lazy" decoding="async" class="fi-av" alt="" src="' + escHtml(av) + '">', plat, 30) : '<span class="fi-av fi-av-ph"></span>') +
          '<span class="fi-main"><b></b><span class="fi-sub">' + svg + live + views + note + '</span></span>' +
          '<span class="fi-btns"><button type="button" data-act="play" title="Play now">▶</button>' +
          '<button type="button" data-act="queue" data-q-btn="' + escHtml(url) + '" title="Add to Media library or Media queue">＋</button>' +
          '<button type="button" data-act="unstar" title="Remove from favorites">×</button></span>';
        dock.querySelector('.fi-main b').textContent = name;
        deckQueueBtnSync(dock);
        if (ltitle) { const t = document.createElement('span'); t.className = 'fi-ltitle'; t.textContent = ltitle; dock.querySelector('.fi-main b').insertAdjacentElement('afterend', t); }
      } catch (e) { return; }
      try { if (views) deckVinfoFetch(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:115', e); }
      try {
        const ti = dock.querySelector('.fi-thumb img');
        if (ti) { ti.onerror = () => { try { ti.parentNode.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:118', e); } }; if (typeof deckHoverPreviewImg === 'function') deckHoverPreviewImg(ti, deckLivePreviewUrl(url), { live: true }, 500); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:119', e); }
      try {
        dock.querySelectorAll('.fi-btns button').forEach((b) => {
          b.addEventListener('click', (ev) => {
            try { ev.stopPropagation(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:123', e2); }
            const act = b.dataset.act;
            if (act === 'play') {
              try { input.value = url; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:126', e2); }
              try { loadUrl(url, activeSlot); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:127', e2); }
            } else if (act === 'queue') {
              try {
                if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(b, url, name);
                else { deckQueueToggle(url, name); deckQueueBtnSync(dock); }
              } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:129', e2); }
            } else if (act === 'unstar') {
              try {
                favorites = favorites.filter((f) => f.url !== url);
                saveFavorites(); renderFavorites(); renderChips();
              } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:134', e2); }
              reset();
            }
          });
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:139', e); }
      // Enrich in place when the channel preview lands (subs / latest),
      // only if the pointer is still on this item.
      try {
        if (typeof deckChanPrev === 'function') {
          deckChanPrev(url).then((v) => {
            try {
              if (curUrl !== url || !v) return;
              const sub = dock.querySelector('.fi-sub');
              if (!sub || sub.querySelector('.fi-extra')) return;
              let extra = '';
              if (v.subs != null) {
                try { extra += (typeof deckCompactViewers === 'function' ? deckCompactViewers(v.subs) : v.subs) + ' ' + escHtml(v.subsLabel || 'followers'); }
                catch (e2) { extra += escHtml(String(v.subs)); }
              }
              const vids = Array.isArray(v.videos) ? v.videos : (Array.isArray(v.latest) ? v.latest : null);
              if (vids && vids[0] && (vids[0].title || vids[0].name)) extra += (extra ? ' · ' : '') + 'Latest: ' + (vids[0].title || vids[0].name);
              if (extra) {
                const s = document.createElement('span');
                s.className = 'fi-extra';
                s.textContent = extra;
                sub.appendChild(s);
              }
            } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:162', e2); }
          }).catch(() => {});
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:165', e); }
    }
    // Ad chip: updated in place every second by fiAdTick (called from the
    // ad painter's own 1s interval) so the dock shows the live countdown
    // without rebuilding buttons and listeners.
    function fiAdTick() {
      try {
        if (!curUrl) return;
        const dock = document.getElementById('favInspector');
        if (!dock || !dock.isConnected) return;
        let txt = null;
        try {
          let live = false;
          try { live = (typeof liveStatus !== 'undefined' && liveStatus[curUrl] === 'on'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:178', e); }
          if (live && typeof adBadgeText === 'function') {
            let on = false;
            try { on = (typeof adSlotIsAd === 'function' && adSlotIsAd(curUrl)) || ((() => { const st = (typeof adStGet === 'function') ? adStGet(curUrl) : null; return st && st.ad; })()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:181', e); }
            if (on) txt = adBadgeText(curUrl);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:184', e); }
        let chip = dock.querySelector('.fi-ad');
        if (!txt) { if (chip) chip.remove(); return; }
        if (!chip) {
          chip = document.createElement('span');
          chip.className = 'fi-ad';
          chip.setAttribute('role', 'img');
          const sub = dock.querySelector('.fi-sub');
          // Right after the LIVE marker so status reads "● LIVE  AD 1:28"
          // and long titles ellipsize after the badge, not before it.
          try {
            const liveEl = sub ? sub.querySelector('.fi-live') : null;
            if (sub) sub.insertBefore(chip, liveEl ? liveEl.nextSibling : null);
            else dock.appendChild(chip);
          } catch (e) { try { dock.appendChild(chip); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:198', e2); } }
        }
        if (chip.textContent !== txt) chip.textContent = txt;
        const m = /^AD (\d+:\d+)$/.exec(txt);
        chip.title = m ? 'Ad ends in about ' + m[1] : 'Playing ads right now';
        try { chip.setAttribute('aria-label', m ? 'Ad break, ends in about ' + m[1] : 'Ad break in progress'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:203', e); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:204', e); }
    }
    function schedule(url) {
      try { clearTimeout(intentT); clearTimeout(resetT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:207', e); }
      // Hover intent: sweeping across chips must not flash the dock.
      intentT = setTimeout(() => { try { paint(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:209', e); } }, 250);
    }
    // Exposed for the ad painter's 1s tick (this file is a nested IIFE, so
    // 99 cannot see fiAdTick directly — the hook bridges the scopes).
    try { (window.__deck25 = window.__deck25 || {}).fiAdTick = fiAdTick; } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:213', e); }
    try {
      favChips.addEventListener('mouseover', (e) => {
        try {
          const chip = e.target && e.target.closest ? e.target.closest('.chip') : null;
          if (!chip || !chip.dataset || !chip.dataset.url) return;
          if (chip.dataset.url !== curUrl) schedule(chip.dataset.url);
          else try { clearTimeout(resetT); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:220', e2); }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:221', err); }
      });
      favChips.addEventListener('mouseout', (e) => {
        try { clearTimeout(intentT); } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:224', err); }
      });
      favChips.addEventListener('mouseleave', () => clearTimeout(intentT));
      favChips.addEventListener('focusin', (e) => {
        try {
          const chip = e.target && e.target.closest ? e.target.closest('.chip') : null;
          if (chip && chip.dataset && chip.dataset.url) { clearTimeout(intentT); clearTimeout(resetT); paint(chip.dataset.url); }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:234', err); }
      });
      // The heading, gaps and preview buttons all belong to Favorites.
      // Keep the current channel while moving between them, including by keyboard.
      const resetOutside = () => {
        clearTimeout(resetT); clearTimeout(intentT);
        resetT = setTimeout(() => {
          const more = document.querySelector('.du-card-floating[data-fav-preview-url]');
          const ownsMore = more && (more.matches(':hover') || more.matches(':focus-visible'));
          const ownsFocus = section && section.contains(document.activeElement) && document.activeElement?.matches?.(':focus-visible');
          if (!ownsMore && !section?.matches(':hover') && !ownsFocus) reset();
        },350);
      };
      section?.addEventListener('mouseenter',() => clearTimeout(resetT));
      section?.addEventListener('mouseleave',resetOutside);
      section?.addEventListener('focusout',e => { if (!section.contains(e.relatedTarget)) resetOutside(); });
      window.addEventListener('blur', () => { clearTimeout(resetT); clearTimeout(intentT); reset(); });
      document.addEventListener('mouseleave', () => { clearTimeout(resetT); clearTimeout(intentT); reset(); });
      // More is a portaled button over the chip's reserved action space.
      // Treat that control as part of its favorite, even though it lives in body.
      const favoriteMore = e => e.target.closest?.('.du-card-floating[data-fav-preview-url]');
      document.addEventListener('mouseover',e => { const b=favoriteMore(e); if(b){clearTimeout(resetT);if(b.dataset.favPreviewUrl!==curUrl)schedule(b.dataset.favPreviewUrl);} });
      document.addEventListener('mouseout',e => { if(favoriteMore(e))resetOutside(); });
      document.addEventListener('focusin',e => { const b=favoriteMore(e); if(b){clearTimeout(resetT);clearTimeout(intentT);paint(b.dataset.favPreviewUrl);} });
      document.addEventListener('focusout',e => { if(favoriteMore(e))resetOutside(); });
      // Keep the preview dock open while a chip is dragged: resetting it on
      // dragstart collapsed the dock — and the page under the cursor — at
      // the exact moment the chip was picked up. Settle after the drop.
      document.addEventListener('dragstart', () => { try { clearTimeout(intentT); clearTimeout(resetT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:242', e); } }, true);
      document.addEventListener('dragend', () => { setTimeout(() => { try { if (!section?.matches(':hover')) reset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:244', e); } }, 0); }, true);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:243', e); }
    const __rfInsp = renderFavorites;
    renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
      const r = __rfInsp.apply(this, arguments);
      try { stripFavTips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:247', e); }
      // Keep the dock live across re-renders (avatar/live data arriving).
      try { if (curUrl) paint(curUrl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:249', e); }
      return r;
    };
    try { stripFavTips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('98-fav-inspector:252', e); }
    reset();
  })();
