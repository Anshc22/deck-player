  // ——— Ctrl+K palette: every feasible action ———
  // Registered dynamically each time the palette opens, so it always
  // reflects the current menus, settings, playlists and channels:
  //   • every More-menu action, header button and queue tool
  //   • every Settings field ("Settings: …" opens Settings at that field)
  //   • themes, VOD browser (active channel / search / each known channel)
  //   • playlists (play / open / add slot video), follow / subscribe, prefs
  function deckPalLabel(el) {
    const t = String((el.textContent || '').replace(/\s+/g, ' ').trim());
    return t || String(el.getAttribute('title') || el.id || '').trim();
  }
  function deckPalSettingsJump(field) {
    try { settingsBtn.click(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:13', e); }
    setTimeout(() => {
      try {
        field.scrollIntoView({ block: 'center' });
        const row = field.closest('.row') || field;
        row.classList.add('pal-flash');
        setTimeout(() => row.classList.remove('pal-flash'), 1800);
        if (field.focus) field.focus();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:21', e); }
    }, 250);
  }
  let deckPalDynamicEpoch = -1, deckPalDynamicItems = [];
  function deckPalDynamic() {
    if (deckPalDynamicEpoch === deckPaletteCatalogEpoch) return deckPalDynamicItems;
    const out = [];
    const seen = {};
    const push = (label, run, icon, hay, extra) => {
      const k = String(label).toLowerCase();
      if (!label || seen[k]) return;
      seen[k] = true;
      out.push(Object.assign({ label, run, icon, hay: hay || '', __dk: true }, extra || null));
    };
    // More menu (grouped) + header + queue tools
    try {
      document.querySelectorAll('#moreMenu .menu-section').forEach((sec) => {
        const g = sec.querySelector('.menu-group-label');
        const grp = g ? g.textContent.trim() : '';
        sec.querySelectorAll('button[id]').forEach((b) => {
          if (b.style.display === 'none') return;
          push(deckPalLabel(b), () => b.click(), DECK_MENU_ICONS[b.id] || 'more', (sec.id === 'moreExtra' ? '' : grp + ' ') + (b.title || '') + ' ' + (b.dataset.hay || ''));
        });
      });
      document.querySelectorAll('#moreMenu > button[id], .menu-col button[id]').forEach((b) => { if (b.style.display !== 'none') push(deckPalLabel(b), () => b.click(), DECK_MENU_ICONS[b.id] || 'more', b.title || ''); });
      ['layoutToggle', 'mixerToggle', 'focusToggle', 'chatToggle', 'settingsBtn', 'pinToggle'].forEach((id) => {
        const b = document.getElementById(id);
        // Moved into the menu (mixer, pin-on-top…): the menu mirror covers
        // them, so skip the Header duplicate.
        if (!b || !b.closest('.header-actions')) return;
        if (b) push('Header: ' + deckPalLabel(b), () => b.click(), DECK_MENU_ICONS[id], b.title || '');
      });
      document.querySelectorAll('.queue-tools-pop button').forEach((b) => push('Queue: ' + deckPalLabel(b), () => b.click(), 'queue', b.title || ''));
      push('Queue: add what the focused slot is playing', () => deckQueueAddCurrent(), 'plus');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:53', e); }
    // Settings fields
    try {
      document.querySelectorAll('#settingsModal label[for]').forEach((lab) => {
        const f = document.getElementById(lab.getAttribute('for'));
        if (!f) return;
        // Extract primary label text without concatenating nested <small>/hint descriptions onto the title
        const clone = lab.cloneNode(true);
        clone.querySelectorAll('small, .hint, .set-hint').forEach(n => n.remove());
        const txt = (clone.textContent || lab.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        const hintEl = lab.querySelector('small, .hint, .set-hint');
        const subTxt = hintEl ? hintEl.textContent.replace(/\s+/g, ' ').trim().slice(0, 90) : '';
        // A sub-field ("From", "to", "for at least") belongs to the row's
        // first label: one entry for the whole row, named after that.
        const row = lab.closest('.row');
        const lead = row && row.querySelector('label[for]');
        if (lead && lead !== lab) return;
        if (txt) {
          const idxBefore = paletteItems.length;
          push('Settings: ' + txt, () => deckPalSettingsJump(f), 'gear', 'setting option preference ' + subTxt);
          if (subTxt && paletteItems.length > idxBefore) paletteItems[paletteItems.length - 1].sub = subTxt;
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:67', e); }
    // Themes
    try {
      const sel = document.getElementById('setTheme');
      if (sel) Array.from(sel.options).forEach((o) => { if (o.value) push('Theme: ' + o.textContent.trim(), () => deckRunCommand('/theme ' + o.value), 'brush', 'appearance colour color'); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:72', e); }
    // Library prefs
    push((deckShowShorts() ? 'Hide' : 'Show') + ' YouTube Shorts', () => { localStorage.setItem(DECK_PREFS.showShorts, deckShowShorts() ? '0' : '1'); deckPrefsChanged('showShorts'); errorLine.textContent = 'Shorts ' + (deckShowShorts() ? 'shown' : 'hidden') + '.'; }, 'eye');
    push((deckHideWatched() ? 'Show' : 'Hide') + ' fully watched videos in Up Next', () => { localStorage.setItem(DECK_PREFS.hideWatched, deckHideWatched() ? '0' : '1'); deckPrefsChanged('hideWatched'); errorLine.textContent = 'Watched videos ' + (deckHideWatched() ? 'hidden' : 'shown') + ' in Up Next.'; }, 'eye');
    // VOD browser
    push('VOD browser: channel in the active slot', () => deckVodBrowserOpen({ fromActiveSlot: true }), 'film', 'vods videos past broadcasts uploads');
    push('VOD browser: search a channel…', () => deckVodBrowserOpen({ search: '' }), 'search', 'vods videos find channel');
    push('VOD browser: all your channels (mixed list)', () => deckVodBrowserOpen({ platform: 'all', channel: 'favorites' }), 'grid', 'vods videos favorites every channel feed');
    try {
      const chans = [];
      const chanUrlOf = (c) => {
        if (!c || !c.platform || !c.channel) return '';
        const ch = String(c.channel);
        if (c.platform === 'twitch') return 'https://www.twitch.tv/' + encodeURIComponent(ch);
        if (c.platform === 'kick') return 'https://kick.com/' + encodeURIComponent(ch);
        if (c.platform === 'youtube') return ch.startsWith('@') ? 'https://www.youtube.com/' + ch : (/^UC[A-Za-z0-9_-]{20,}$/.test(ch) ? 'https://www.youtube.com/channel/' + ch : 'https://www.youtube.com/@' + encodeURIComponent(ch));
        return '';
      };
      (favorites || []).forEach(f => { const c = vbFromUrl(f.url); if (c) chans.push({ c, name: String(f.label || c.channel).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, ''), url: f.url }); });
      const m = deckViewedChannels();
      Object.keys(m).forEach(k => { const e = m[k]; const c = { platform: e.platform, channel: e.id }; chans.push({ c, name: e.name || e.id, url: e.url || chanUrlOf(c) }); });
      chans.forEach(({ c, name, url }) => push('VOD browser: ' + name + ' (' + c.platform + ')', () => deckVodBrowserOpen({ platform: c.platform, channel: c.channel }), 'plat:' + c.platform, 'vods videos', { url: url || chanUrlOf(c) }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:86', e); }
    // Playlists
    push('Playlists…', () => deckPlOpenPicker(), 'playlist');
    push('New playlist…', () => deckPlNew(), 'plus', 'playlist create');
    try {
      Object.keys(deckPlaylists).forEach((n) => {
        push('Play playlist: ' + n, () => deckPlPlay(n, 0), 'play', 'playlist');
        push('Open playlist: ' + n, () => deckPlOpen(n), 'playlist', 'edit');
        push('Add slot video to playlist: ' + n, () => { const s = slots[activeSlot]; if (s && s.url) deckPlAddItems(n, [{ url: s.url, label: s.label }]); else errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; }, 'plus', 'playlist');
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:96', e); }
    // Follow / subscribe, favorites
    push('Follow / subscribe: channel in the active slot', () => { const s = slots[activeSlot]; if (s && s.url) deckFollowFlow(s.url); else errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; }, 'follow', 'unfollow unsubscribe twitch kick youtube');
    push('Watch later: add the active slot', () => { try { deckWLAddActive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:99', e); } }, 'clock');
    push('Fullscreen the active slot', () => { const b = document.getElementById('fullscreenSlotBtn'); if (b) b.click(); }, 'maximize');
    deckPalDynamicEpoch = deckPaletteCatalogEpoch;
    deckPalDynamicItems = out;
    return out;
  }
  try {
    const __bpiDyn = buildPaletteItems;
    buildPaletteItems = function(q) {
      try {
        for (let i = deckPaletteExtra.length - 1; i >= 0; i--) if (deckPaletteExtra[i] && deckPaletteExtra[i].__dk) deckPaletteExtra.splice(i, 1);
        deckPalDynamic().forEach((x) => deckPaletteExtra.push(x));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:109', e); }
      const r = __bpiDyn.apply(this, arguments);
      deckPalRowIcons();
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:114', e); }
  // Icons in the list. Favorites / recent / slot rows and channel entries
  // get their platform's mark (YouTube / Twitch / Kick).
  function deckPalUrlFor(it) {
    try {
      if (!it) return '';
      if (it.url) return String(it.url);
      const lab = String(it.label || '');
      if (lab.indexOf('★ ') === 0) { const f = (favorites || []).find(x => lab.indexOf('★ ' + x.label) === 0); if (f && f.url) return f.url; }
      if (lab.indexOf('Recent: ') === 0) { const f = (recent || []).find(x => lab.indexOf('Recent: ' + x.label) === 0); if (f && f.url) return f.url; }
      const sm = lab.match(/^S(\d+) /);
      if (sm && slots[+sm[1] - 1] && slots[+sm[1] - 1].url) return slots[+sm[1] - 1].url;
      return '';
    } catch (e) { return ''; }
  }
  function deckPalPlatFor(it) {
    try {
      if (it.icon && String(it.icon).indexOf('plat:') === 0) return String(it.icon).slice(5);
      const url = deckPalUrlFor(it);
      // Platform marks only for live or favorited channels.
      try { if (url && typeof deckSiteLiveFav === 'function' && !deckSiteLiveFav(url)) return ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:127', e); }
      return url ? deckPlatOf(url) : '';
    } catch (e) { return ''; }
  }
  function deckPalRowIcons(root) {
    if (deckPaletteCollecting && !root) return;
    try {
      const rows = (root || paletteList).querySelectorAll('.palette-item');
      rows.forEach((row, idx) => {
        const it = paletteItems[idx];
        if (!it || row.querySelector('.dk-avp, .dk-ic, .dk-plat')) return;
        const url = deckPalUrlFor(it);
        const plat = deckPalPlatFor(it);
        if (plat) {
          if (url && typeof deckAvatarTag === 'function' && !row.classList.contains('has-thumb')) {
            const av = deckAvatarTag(url, 22);
            if (av) { row.insertAdjacentHTML('afterbegin', av); return; }
          }
          row.insertAdjacentHTML('afterbegin', deckPlatSvg(plat, 'dk-pal-plat'));
          return;
        }
        const icon = (it.icon && String(it.icon).indexOf('plat:') !== 0 && it.icon) || (/^play|^▶/i.test(it.label) ? 'play' : /queue/i.test(it.label) ? 'queue' : /settings/i.test(it.label) ? 'gear' : /theme/i.test(it.label) ? 'brush' : /mute|volume/i.test(it.label) ? 'volume' : /chat/i.test(it.label) ? 'chat' : /spotify/i.test(it.label) ? 'music' : /^★|favorite/i.test(it.label) ? 'star' : /record/i.test(it.label) ? 'record' : 'zap');
        row.insertAdjacentHTML('afterbegin', deckIcon(icon));
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:142', e); }
  }

  // ——— Search & A–Z sort in the More menu ———
  (function() {
    const menu = document.getElementById('moreMenu');
    if (!menu || document.getElementById('moreSearch')) return;
    const row = document.createElement('div');
    row.className = 'more-search-row';
    const box = document.createElement('input');
    box.type = 'search';
    box.id = 'moreSearch';
    box.setAttribute('aria-label', 'Search actions');
    box.className = 'more-search';
    box.placeholder = 'Search actions…';
    box.autocomplete = 'off';
    box.spellcheck = false;
    const sortBtn = document.createElement('button');
    sortBtn.type = 'button';
    sortBtn.className = 'more-sort-btn';
    sortBtn.dataset.moreSort = 'az';
    sortBtn.textContent = 'A–Z';
    const paintSortBtn = () => {
      const on = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      sortBtn.classList.toggle('on', on);
      sortBtn.setAttribute('aria-pressed', String(on));
      sortBtn.title = on ? 'Sorted A–Z within sections (click for default order)' : 'Sort actions A–Z within each section';
    };
    paintSortBtn();
    sortBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof deckActionsSortAzSet === 'function') deckActionsSortAzSet(!deckActionsSortAz());
      paintSortBtn();
      try { if (typeof menuAudit === 'function') menuAudit(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:sort', err); }
    });
    window.addEventListener('deck-actions-sort-changed', paintSortBtn);
    row.appendChild(box);
    row.appendChild(sortBtn);
    menu.insertBefore(row, menu.firstChild);
    const filter = () => {
      const q = box.value.trim().toLowerCase();
      // "More commands" (search-only section) shows while a query is typed.
      menu.classList.toggle('more-searching', !!q);
      menu.querySelectorAll('.menu-section').forEach((sec) => {
        let any = false;
        const grp = sec.id === 'moreExtra' ? '' : ((sec.querySelector('.menu-group-label') || {}).textContent || '');
        sec.querySelectorAll('button').forEach((b) => {
          if (b.getAttribute('aria-hidden') === 'true') return;
          const hay = (b.textContent + ' ' + (b.title || '') + ' ' + (b.dataset.hay || '') + ' ' + grp).toLowerCase();
          const on = !q || q.split(/\s+/).every(w => hay.indexOf(w) >= 0);
          b.classList.toggle('search-hidden', !on);
          if (on) any = true;
        });
        sec.classList.toggle('search-hidden', !any);
      });
      let empty = menu.querySelector('.more-empty');
      const vis = menu.querySelectorAll('.menu-section button:not(.search-hidden)').length;
      if (!vis && q) {
        if (!empty) { empty = document.createElement('div'); empty.className = 'more-empty'; menu.appendChild(empty); }
        empty.textContent = 'No action matches “' + box.value.trim() + '” — Ctrl+K searches everything.';
      } else if (empty) empty.remove();
    };
    box.addEventListener('input', filter);
    box.addEventListener('keydown', (e) => {
      const vis = Array.from(menu.querySelectorAll('.menu-section:not(.search-hidden) button:not(.search-hidden)'));
      if (e.key === 'Enter' && vis[0]) { e.preventDefault(); vis[0].click(); }
      else if (e.key === 'ArrowDown' && vis[0]) { e.preventDefault(); vis[0].focus(); }
      else if (e.key === 'Escape') { if (box.value) { box.value = ''; filter(); e.stopPropagation(); } }
    });
    box.addEventListener('click', (e) => e.stopPropagation());
    box.addEventListener('mousedown', (e) => e.stopPropagation());
    // Closing the menu clears any leftover search query (do not steal focus on open).
    new MutationObserver(() => {
      if (!menu.classList.contains('open') && box.value) { box.value = ''; filter(); }
    }).observe(menu, { attributes: true, attributeFilter: ['class'] });
  })();

  // ——— Live streams in Continue watching ———
  // Twitch / Kick live channels you watched for a minute show in Continue
  // watching (with a LIVE badge) until the channel goes offline.
  const LIVECW_KEY = 'deck_live_cw_v1';
  function deckLiveCw() { try { return JSON.parse(localStorage.getItem(LIVECW_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function deckLiveCwSave(m) { try { localStorage.setItem(LIVECW_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:201', e); } }
  const deckLiveCwSecs = {};
  setInterval(() => {
    try {
      const m = deckLiveCw();
      let changed = false;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        const k = s && s.parsed && s.parsed.kind;
        if (!(k === 'twitch' || k === 'kick') || !s.parsed.channel || s.userPaused) continue;
        const u = s.url;
        deckLiveCwSecs[u] = (deckLiveCwSecs[u] || 0) + 15;
        if (deckLiveCwSecs[u] < 60 && !m[u]) continue;
        let st = null;
        try { st = liveStatus[u]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:215', e); }
        if (st === 'off') continue;
        const e = m[u] || { url: u, platform: k, channel: s.parsed.channel, since: Date.now() };
        e.label = s.customLabel || s.label || s.parsed.channel;
        e.last = Date.now();
        m[u] = e; changed = true;
      }
      if (changed) { deckLiveCwSave(m); try { scheduleContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:222', e); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:223', e); }
  }, 15000);
  // Offline → leave the rail. Checked every 3 minutes (and at startup).
  async function deckLiveCwPrune() {
    const m = deckLiveCw();
    const urls = Object.keys(m);
    if (!urls.length) return;
    let changed = false;
    for (const u of urls) {
      try {
        await checkLive({ url: u, label: m[u].label });
        if (liveStatus[u] === 'off') { delete m[u]; changed = true; }
        else if (Date.now() - (m[u].last || 0) > 7 * 86400000) { delete m[u]; changed = true; }   // stale safety net
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:236', e); }
    }
    if (changed) { deckLiveCwSave(m); try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:238', e); } }
  }
  setTimeout(deckLiveCwPrune, 25000);
  setInterval(deckLiveCwPrune, 180000);
  (function() {
    const __rcLive = renderContinue;
    renderContinue = function() { if(!DeckPanelRuntime.owns('continue'))return;
      const r = __rcLive.apply(this, arguments);
      try {
        const reel = document.getElementById('continueReel');
        const list = document.getElementById('continueList');
        if (!reel || !list) return r;
        const m = deckLiveCw();
        const items = Object.keys(m).map(k => m[k]).filter(e => { try { return liveStatus[e.url] !== 'off'; } catch (x) { return true; } })
          .sort((a, b) => (b.last || 0) - (a.last || 0));
        list.querySelectorAll('.cc-live').forEach(c => c.remove());
        items.reverse().forEach((e) => {
          const card = document.createElement('div');
          card.className = 'continue-card cc-live';
          card.dataset.tipUrl = e.url;
          card.dataset.dragUrl = e.url;
          let lm = null;
          try { lm = liveMeta[e.url]; } catch (x) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:260', x); }
          card.dataset.tipHint = 'Live now — click to rejoin · leaves this rail when the stream ends';
          card.innerHTML = '<button type="button" class="cc-x" title="Remove">×</button>' +
            '<div class="cc-live-art">' + deckAvatarTag(e.url, 44) + '<span class="live-badge on">LIVE</span></div>' +
            '<div class="cc-head"><div class="cc-label"></div></div><div class="cc-sub"></div>';
          card.querySelector('.cc-label').textContent = String(e.label || e.channel).replace(/^(Twitch|Kick)\s*·\s*/, '');
          card.querySelector('.cc-sub').innerHTML = (e.platform === 'kick' ? 'Kick' : 'Twitch') + ' live' + (lm && lm.viewers != null ? ' · <span data-vv-url="' + escHtml(e.url) + '" data-vv-fmt="watching">' + deckCompactViewers(lm.viewers) + ' watching</span>' : '') + ' · you joined ' + escHtml(deckAgo(e.since));
          card.addEventListener('click', (ev) => { if (ev.target.closest('.cc-x')) return; input.value = e.url; loadUrl(e.url, activeSlot); });
          card.querySelector('.cc-x').addEventListener('click', (ev) => { ev.stopPropagation(); const mm = deckLiveCw(); delete mm[e.url]; deckLiveCwSave(mm); renderContinue(); });
          list.insertBefore(card, list.firstChild);
        });
        if (items.length) reel.style.display = 'block';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:272', e); }
      return r;
    };
    try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:275', e); }
  })();

  // Test hooks (QA scripts drive these; harmless in normal use).
  try {
    if (window.__deck25) Object.assign(window.__deck25, {
      bgPaused: () => slots.map(s => (s ? !!s._bgPaused : null)),
      relItems: () => (Array.isArray(deckRelItems) ? deckRelItems.map(it => ({ url: it.url, sub: it.sub, info: it.info, fromWatched: !!it.fromWatched })) : null),
      liveStatus: (u, v) => { if (v) liveStatus[u] = v; return liveStatus[u]; },
      livePrune: () => deckLiveCwPrune(),
      renderContinue: () => renderContinue(),
      rerenderRelated: () => { renderRelated(); return Array.isArray(deckRelItems) ? deckRelItems.length : null; },
      isWatched: (u) => ({ watched: deckIsWatched(u), info: deckWatchInfo(u), resume: getResume(u), key: resumeKeyFor(u) }),
      libPrefs: () => ({ watchedPct: deckWatchedPct(), hideWatched: deckHideWatched(), showShorts: deckShowShorts(), remember: deckRememberChannels(), bgMode: deckBgMode() })
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('42-palette-menu-live-continue:290', e); }
