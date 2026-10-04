  // ——— Favorites inspector dock: hover previews without floating cards ———
  // The favorites reel is dense: floating hover cards (text bubble, channel
  // preview) inevitably cover neighboring chips or fire while sweeping
  // across. Instead, favorite chips show NOTHING on hover — one fixed dock
  // above the reel previews the hovered chip in place. It cannot overlap
  // anything because it never moves.
  (function() {
    if (typeof favChips === 'undefined' || !favChips || !favChips.parentElement) return;
    let dock = document.getElementById('favInspector');
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'favInspector';
      dock.className = 'fav-inspector';
      favChips.parentElement.insertBefore(dock, favChips);
    }
    let curUrl = null, intentT = 0, resetT = 0;
    function hintHtml() {
      return '<span class="fi-hint">Hover a favorite to preview · click to play · drag onto a slot</span>';
    }
    function reset() {
      curUrl = null;
      try { dock.innerHTML = hintHtml(); } catch (e) {}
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
        ['data-tip', 'data-tip-pos', 'data-tip-url', 'data-tip-img', 'data-tip-hint', 'data-nat-tip', 'data-orig-title'].forEach((a) => {
          try { ch.removeAttribute(a); } catch (e) {}
        });
        if (ch.hasAttribute('title')) {
          ch.dataset.fulltitle = ch.getAttribute('title') || '';
          ch.removeAttribute('title');
        }
        if (!ch.getAttribute('aria-label') && ch.dataset.fulltitle) ch.setAttribute('aria-label', ch.dataset.fulltitle);
      } catch (e) {}
    }
    function stripFavTips() {
      try { favChips.querySelectorAll('.chip').forEach(stripEl); } catch (e) {}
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
                    try { if (c.closest('#favChips')) stripEl(c); } catch (e) {}
                  });
                } catch (e) {}
              });
            }
          });
        } catch (e) {}
        stripping = false;
      }).observe(favChips, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tip', 'data-tip-pos', 'data-tip-url', 'data-tip-img', 'data-tip-hint', 'title'] });
    } catch (e) {}
    function paint(url) {
      try { clearTimeout(resetT); } catch (e) {}
      let item = null;
      try { item = (favorites || []).find((f) => f && f.url === url) || null; } catch (e) {}
      if (!item) { reset(); return; }
      curUrl = url;
      let name = item.label || url;
      try { if (typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(url, name); } catch (e) {}
      let av = '';
      try { if (typeof avatarCacheGet === 'function') av = avatarCacheGet(url) || ''; } catch (e) {}
      let plat = '';
      try { plat = (typeof deckPlatOf === 'function') ? (deckPlatOf(url) || '') : ''; } catch (e) {}
      let svg = '';
      try { if (plat && typeof deckPlatSvg === 'function') svg = deckPlatSvg(plat, 'fi-plat'); } catch (e) {}
      let live = '';
      try {
        const st = (typeof liveStatus !== 'undefined') ? liveStatus[url] : null;
        const meta = (typeof liveMeta !== 'undefined' && liveMeta[url]) || {};
        if (st === 'on') live = '<span class="fi-live">● LIVE' + (meta.viewers != null && typeof deckCompactViewers === 'function' ? ' · ' + deckCompactViewers(meta.viewers) + ' watching' : '') + (meta.game ? ' · ' + escHtml(meta.game) : '') + '</span>';
        else if (st === 'off') live = '<span class="fi-off">○ OFF</span>';
      } catch (e) {}
      let note = '';
      try { if (typeof getNote === 'function') { const n = getNote(url); if (n) note = '<span class="fi-note">' + escHtml(n) + '</span>'; } } catch (e) {}
      try {
        dock.innerHTML =
          (av ? '<img class="fi-av" alt="" src="' + escHtml(av) + '">' : '<span class="fi-av fi-av-ph"></span>') +
          '<span class="fi-main"><b></b><span class="fi-sub">' + svg + live + note + '</span></span>' +
          '<span class="fi-btns"><button type="button" data-act="play" title="Play now">▶</button>' +
          '<button type="button" data-act="queue" title="Add to queue">＋</button>' +
          '<button type="button" data-act="unstar" title="Remove from favorites">×</button></span>';
        dock.querySelector('.fi-main b').textContent = name;
      } catch (e) { return; }
      try {
        dock.querySelectorAll('.fi-btns button').forEach((b) => {
          b.addEventListener('click', (ev) => {
            try { ev.stopPropagation(); } catch (e2) {}
            const act = b.dataset.act;
            if (act === 'play') {
              try { input.value = url; } catch (e2) {}
              try { loadUrl(url, activeSlot); } catch (e2) {}
            } else if (act === 'queue') {
              try { if (typeof addToQueue === 'function') addToQueue(url); } catch (e2) {}
            } else if (act === 'unstar') {
              try {
                favorites = favorites.filter((f) => f.url !== url);
                saveFavorites(); renderFavorites(); renderChips();
              } catch (e2) {}
              reset();
            }
          });
        });
      } catch (e) {}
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
            } catch (e2) {}
          }).catch(() => {});
        }
      } catch (e) {}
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
          try { live = (typeof liveStatus !== 'undefined' && liveStatus[curUrl] === 'on'); } catch (e) {}
          if (live && typeof adBadgeText === 'function') {
            let on = false;
            try { on = (typeof adSlotIsAd === 'function' && adSlotIsAd(curUrl)) || ((() => { const st = (typeof adStGet === 'function') ? adStGet(curUrl) : null; return st && st.ad; })()); } catch (e) {}
            if (on) txt = adBadgeText(curUrl);
          }
        } catch (e) {}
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
          } catch (e) { try { dock.appendChild(chip); } catch (e2) {} }
        }
        if (chip.textContent !== txt) chip.textContent = txt;
        const m = /^AD (\d+:\d+)$/.exec(txt);
        chip.title = m ? 'Ad ends in about ' + m[1] : 'Playing ads right now';
        try { chip.setAttribute('aria-label', m ? 'Ad break, ends in about ' + m[1] : 'Ad break in progress'); } catch (e) {}
      } catch (e) {}
    }
    function schedule(url) {
      try { clearTimeout(intentT); clearTimeout(resetT); } catch (e) {}
      // Hover intent: sweeping across chips must not flash the dock.
      intentT = setTimeout(() => { try { paint(url); } catch (e) {} }, 250);
    }
    // Exposed for the ad painter's 1s tick (this file is a nested IIFE, so
    // 99 cannot see fiAdTick directly — the hook bridges the scopes).
    try { (window.__deck25 = window.__deck25 || {}).fiAdTick = fiAdTick; } catch (e) {}
    try {
      favChips.addEventListener('mouseover', (e) => {
        try {
          const chip = e.target && e.target.closest ? e.target.closest('.chip') : null;
          if (!chip || !chip.dataset || !chip.dataset.url) return;
          if (chip.dataset.url !== curUrl) schedule(chip.dataset.url);
          else try { clearTimeout(resetT); } catch (e2) {}
        } catch (err) {}
      });
      favChips.addEventListener('mouseout', (e) => {
        try { clearTimeout(intentT); } catch (err) {}
      });
      favChips.addEventListener('mouseleave', () => {
        try { clearTimeout(intentT); clearTimeout(resetT); } catch (e) {}
        resetT = setTimeout(reset, 350);
      });
      favChips.addEventListener('focusin', (e) => {
        try {
          const chip = e.target && e.target.closest ? e.target.closest('.chip') : null;
          if (chip && chip.dataset && chip.dataset.url) { clearTimeout(intentT); clearTimeout(resetT); paint(chip.dataset.url); }
        } catch (err) {}
      });
      // The dock sits outside the reel: reaching its buttons cancels reset.
      dock.addEventListener('mouseenter', () => { try { clearTimeout(resetT); } catch (e) {} });
      dock.addEventListener('mouseleave', () => {
        try { clearTimeout(resetT); } catch (e) {}
        resetT = setTimeout(reset, 350);
      });
      document.addEventListener('dragstart', () => { try { clearTimeout(intentT); } catch (e) {} reset(); }, true);
    } catch (e) {}
    const __rfInsp = renderFavorites;
    renderFavorites = function() {
      const r = __rfInsp.apply(this, arguments);
      try { stripFavTips(); } catch (e) {}
      // Keep the dock live across re-renders (avatar/live data arriving).
      try { if (curUrl) paint(curUrl); } catch (e) {}
      return r;
    };
    try { stripFavTips(); } catch (e) {}
    reset();
  })();
