  // ═══ Discovery ═══
  //   • Global search (Ctrl+K): channels · videos · VODs · library · settings · commands
  //   • Live wall: tile every live followed channel (opt-in at launch)
  //   • Browse by category: Twitch categories + YouTube topics → live list → multi-select → grid
  //   • VOD browser v3: progress rings, unwatched-under-20-min, hover preview, batch queue
  //   • Related sidebar: remembers open / folded; "never suggest this channel"
  //   • Channel preview on hover: banner, subscribers, latest uploads, live status
  const DC = { scope: 'all', remote: {}, sel: new Map() };
  const dcGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const dcPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:10', e); } };
  const dcCompact = (n) => { try { return deckCompactViewers(n); } catch (e) { return String(n); } };
  const dcAgo = (ts) => { try { return deckAgo(ts); } catch (e) { return ''; } };

  // ——— Grid opening (shared) ———
  function dcOpenGrid(urls, note) {
    urls = urls.filter((u, i) => u && urls.indexOf(u) === i);
    if (!urls.length) return 0;
    const n = urls.length;
    layoutCount = minimalLayoutFor(Math.max(1, n));   // the smallest grid that holds them all
    try { layoutAutoFit = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:20', e); }
    applyLayout();
    urls.slice(0, layoutCount).forEach((u, i) => setTimeout(() => loadUrl(u, i), 80 + i * 120));
    let over = 0;
    const overItems = [];
    urls.slice(layoutCount).forEach((u) => {
      if (ytQueue.some(q => q.url === u)) return;
      overItems.push({ url: u, label: (dcItemOf(u) && dcItemOf(u).title) || u });
      if (typeof deckSecondaryAll !== 'function' || !deckSecondaryAll()) ytQueue.push({ url: u, label: (dcItemOf(u) && dcItemOf(u).title) || u, id: (parseUrl(u) || {}).id });
      over++;
    });
    // Detached windows don't own the queue: forward the overflow, main applies.
    if (over && typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'queue-add-many', items: overItems }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:33', e); }
      try { deckSecondarySay('Sent ' + over + ' more to the main queue.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:34', e); }
    }
    else if (over) { saveQueue(); renderQueue(); }
    errorLine.textContent = (note || 'Opened') + ' ' + Math.min(layoutCount, n) + ' stream' + (Math.min(layoutCount, n) === 1 ? '' : 's') + (over ? ' · queued ' + over + ' more' : '') + '.';
    return n;
  }
  function dcItemOf(u) { return DC.sel.get(u) || null; }

  // ——— Live wall ———
  async function dcLiveWall(auto) {
    if (!window.__dcNoRefresh) { try { await Promise.race([refreshLiveBadges(), new Promise(r => setTimeout(r, 10000))]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:44', e); } }
    const live = favorites.filter(f => liveStatus[f.url] === 'on');
    if (!live.length) { if (!auto) errorLine.textContent = 'No followed channel is live right now.'; return 0; }
    live.sort((a, b) => ((liveMeta[b.url] || {}).viewers || 0) - ((liveMeta[a.url] || {}).viewers || 0));
    return dcOpenGrid(live.map(f => f.url), auto ? 'Live wall:' : 'Live wall —');
  }
  (function() {
    const cb = document.getElementById('setLiveWall');
    if (cb) { cb.checked = dcGet('deck_live_wall', '0') === '1'; cb.addEventListener('change', () => dcPut('deck_live_wall', cb.checked ? '1' : '0')); }
    // Only at launch, only when nothing was restored into the slots.
    if (dcGet('deck_live_wall', '0') === '1' && !DECK25_SECONDARY) {
      setTimeout(async () => {
        await deckSessionStartupReady;
        if (!deckSessionState.main || deckSessionState.safe || deckSessionState.phase === 'idle') return;
        if (slots.some(Boolean) && dcGet('deck_live_wall_force', '0') !== '1') return;
        await dcLiveWall(true);
      }, 4500);
    }
  })();

  // ═══ Global search ═══
  const GS_SECS = [['channels', 'Channels'], ['videos', 'Videos'], ['vods', 'VODs'], ['library', 'Library'], ['settings', 'Settings'], ['commands', 'Commands']];
  const GS_LIM = { channels: 6, videos: 8, vods: 4, library: 5, settings: 3, commands: 6 };
  function gsSec(it) {
    if (it.__gs) return it.__gs;
    const l = String(it.label || '');
    if (it.__ch) return /^VOD browser/.test(l) ? 'vods' : 'channels';
    if (/^VOD browser:/.test(l)) return 'vods';
    if (/^Settings: /.test(l)) return 'settings';
    if (/^(★ |Recent: |S\d+ |Play playlist|Open playlist|Watch later|Continue)/i.test(l)) return 'library';
    if (/^Play channel:|^Add to favorites:/.test(l)) return 'channels';
    return 'commands';
  }
  function gsParse(q) {
    q = String(q || '');
    if (/^>\s*/.test(q)) return { scope: 'commands', q: q.replace(/^>\s*/, '') };
    if (/^@/.test(q)) return { scope: 'channels', q: q.slice(1) };
    if (/^\?\s*/.test(q)) return { scope: 'settings', q: q.replace(/^\?\s*/, '') };
    if (/^v:\s*/i.test(q)) return { scope: 'videos', q: q.replace(/^v:\s*/i, '') };
    if (/\btype:(history|library|transcript|chat|all)\b|\bplatform:[\w-]+/i.test(q)) return { scope: 'library', q };
    return { scope: DC.scope, q };
  }
  let gsTimer = 0, gsSeq = 0;
  function gsFetch(q) {
    q = q.trim();
    clearTimeout(gsTimer);
    if (q.length < 3 || /^https?:/i.test(q) || !window.deck) return;
    const key = q.toLowerCase();
    // A platform that failed (timeout, rate limit) is asked again after 15 s
    // instead of leaving that query without its results for the session.
    const prev = DC.remote[key];
    if (prev && !(prev.failed && !prev.pending && Date.now() - prev.at > 15000)) return;
    gsTimer = setTimeout(async () => {
      if (!palette.classList.contains('open') || gsParse(paletteInput.value).q.trim().toLowerCase() !== key) return;
      const seq = ++gsSeq;
      // A retry keeps what already arrived while the rest is asked again.
      const old = DC.remote[key] || {};
      DC.remote[key] = { pending: true, videos: old.videos || [], channels: old.channels || [], vods: old.vods || [], streams: old.streams || [], kick: old.kick || [], failed: false, at: Date.now() };
      const R = DC.remote[key];
      const cacheKeys = Object.keys(DC.remote).filter(k => k !== key && !DC.remote[k].pending).sort((a,b) => DC.remote[a].at - DC.remote[b].at);
      while (Object.keys(DC.remote).length > 40 && cacheKeys.length) delete DC.remote[cacheKeys.shift()];
      const miss = () => { R.failed = true; };
      const jobs = [];
      if (window.deck.gsYtSearch) jobs.push(window.deck.gsYtSearch({ q }).then(r => { if (r && r.ok) R.videos = (r.items || []).slice(0, 6); else miss(); }).catch(miss));
      if (window.deck.twBrowse) jobs.push(window.deck.twBrowse({ op: 'streams', q }).then(r => { if (r && r.ok) R.streams = r.streams || []; else miss(); }).catch(miss));
      if (window.deck.kickLiveSearch) jobs.push(window.deck.kickLiveSearch({ q }).then(r => { if (r && r.ok) R.kick = r.streams || []; else miss(); }).catch(miss));
      await Promise.all(jobs);
      try { if (palette.classList.contains('open') && gsParse(paletteInput.value).q.trim().toLowerCase() === key && typeof deckPaletteRefreshSoon === 'function') deckPaletteRefreshSoon(paletteInput.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:107', e); }
      // The best channel match's latest uploads / VODs.
      try {
        const cands = await deckChannelSearchAll(q);
        const top = (cands || []).find(c => c.platform !== 'youtube') || (cands || [])[0];
        if (top && window.deck.chanPreview) {
          const pr = await window.deck.chanPreview({ platform: top.platform, ref: top.channel });
          if (pr && pr.ok) R.vods = (pr.latest || []).map(v => ({ title: v.title, url: v.url, thumb: v.thumb, sub: pr.name + ' · ' + (v.dur ? fmtTime(v.dur) : '') + (v.ts ? ' · ' + dcAgo(v.ts) : '') }));
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:116', e); }
      R.pending = false;
      R.at = Date.now();
      try { if ((palette.classList.contains('open') && paletteInput.value.trim().toLowerCase() === key || gsParse(paletteInput.value).q.trim().toLowerCase() === key) && typeof deckPaletteRefreshSoon === 'function') deckPaletteRefreshSoon(paletteInput.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:119', e); }
    }, 380);
  }
  const __bpiGs = buildPaletteItems;
  buildPaletteItems = function(q) {
    const raw = String(q || '');
    const ps = gsParse(raw);
    // Prefixes (> @ ? v:) are ours: the fuzzy list underneath gets the plain text.
    const r = __bpiGs.call(this, ps.q);
    try {
      const qq = ps.q.trim();
      if (!raw.trim() && DC.scope === 'all') { gsChips(); return r; }
      if (/^https?:/i.test(raw.trim())) { gsChips(); return r; }
      if (qq && !['commands', 'settings'].includes(ps.scope) && !/\btype:/i.test(raw)) gsFetch(qq);
      else clearTimeout(gsTimer);
      const secs = {}; GS_SECS.forEach(([k]) => { secs[k] = []; });
      let first = null;
      paletteItems.forEach((it) => { if (!first && /^Play http/.test(String(it.label))) { first = it; return; } secs[gsSec(it)].push(it); });
      if (!first && qq) {
        try {
          const ql = qq.toLowerCase();
          const hit = paletteItems.find(it => !it.__gs && !it.__ch && String(it.label || '').toLowerCase().indexOf(ql) >= 0);
          if (hit) {
            first = hit;
            GS_SECS.forEach(([k]) => { const ix = secs[k].indexOf(hit); if (ix >= 0) secs[k].splice(ix, 1); });
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:144', e); }
      }
      // If the fuzzy list is filtered for the un-prefixed text, prefix filters still apply.
      const R = qq ? DC.remote[qq.toLowerCase()] : null;
      if (R) {
        // Videos: YouTube results plus Twitch and Kick live streams whose
        // title or channel matches, taken in turn so every platform shows.
        const yt = (R.videos || []).map(v => ({ label: v.title + ' — ' + v.channel + (v.live ? ' · LIVE' : v.dur ? ' · ' + fmtTime(v.dur) : ''), title: v.title, run: () => loadUrl(v.url, activeSlot), icon: 'plat:youtube', thumb: v.thumb, url: v.url, __gs: 'videos', sub: (v.viewsText || '') + (v.ago ? ' · ' + v.ago : '') }));
        const liveRow = (s, plat) => ({ label: (s.title ? String(s.title).slice(0, 90) + ' — ' : '') + s.name + ' · LIVE' + (s.viewers ? ' · ' + dcCompact(s.viewers) : '') + (s.game ? ' · ' + s.game : ''), title: s.title || s.name, run: () => loadUrl(s.url, activeSlot), icon: 'plat:' + plat, thumb: s.thumb || s.avatar || '', url: s.url, __gs: 'videos' });
        const tw = (R.streams || []).map(s => liveRow(s, 'twitch'));
        const kk = (R.kick || []).map(s => liveRow(s, 'kick'));
        for (let n = 0; n < Math.max(yt.length, tw.length, kk.length); n++) [yt[n], tw[n], kk[n]].forEach(x => { if (x) secs.videos.push(x); });
        (R.vods || []).forEach(v => secs.vods.push({ label: v.title + ' — ' + v.sub, title: v.title, run: () => loadUrl(v.url, activeSlot), thumb: v.thumb, url: v.url, __gs: 'vods' }));
      }
      // Watched / resume VODs that match.
      if (qq) {
        try {
          const rm = loadResumeMap();
          Object.keys(rm).forEach((k) => { const e = rm[k]; const u = /^https?:/.test(k) ? k : (e && e.u); if (u && e.label && e.label.toLowerCase().indexOf(qq.toLowerCase()) >= 0 && !/^https:\/\/(www\.)?twitch\.tv\/[^/]+$/.test(u)) secs.vods.push({ label: 'Continue: ' + e.label, run: () => loadUrl(u, activeSlot), url: u, __gs: 'vods' }); });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:163', e); }
      }
      // Channel-search rows keep the search's relevance order (best match
      // first across platforms) instead of the fuzzy label-length order.
      ['channels', 'vods'].forEach((k) => {
        const rk = (it) => (it && typeof it.__rank === 'number') ? it.__rank : 1e6;
        if (secs[k].some(it => typeof it.__rank === 'number')) secs[k] = secs[k].map((it, i) => ({ it, i })).sort((a, b) => (rk(a.it) - rk(b.it)) || (a.i - b.i)).map(x => x.it);
      });
      const ordered = [], headers = {};
      const scope = ps.scope;
      const sortAz = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      const azKey = (it) => String((it && it.label) || '').replace(/^[^A-Za-z0-9]+/, '').trim();
      GS_SECS.forEach(([k, name]) => {
        if (scope !== 'all' && scope !== k) return;
        let dedup = secs[k].filter((it, i, a) => a.findIndex(x => x.label === it.label) === i);
        if (sortAz) dedup = dedup.slice().sort((a, b) => azKey(a).localeCompare(azKey(b), undefined, { sensitivity: 'base' }));
        const list = dedup.slice(0, scope === 'all' ? GS_LIM[k] : 16);
        if (!list.length) return;
        headers[ordered.length] = name + (scope === 'all' && secs[k].length > list.length ? ' · ' + secs[k].length : '');
        list.forEach(it => ordered.push(it));
      });
      // A scoped search (> @ ? v: or a chip) never leaks a row from another section.
      if (first && scope !== 'all' && gsSec(first) !== scope && !/^Play http/.test(String(first.label))) first = null;
      if (first) { ordered.unshift(first); const h2 = {}; Object.keys(headers).forEach(i => { h2[+i + 1] = headers[i]; }); Object.keys(h2).forEach(i => { headers[i] = h2[i]; }); Object.keys(headers).forEach(i => { if (!h2[i]) delete headers[i]; }); }
      const searching = qq.length >= 3 && R && R.pending && (scope === 'all' || scope === 'videos' || scope === 'vods' || scope === 'channels');
      let gsKeep = null;
      try { const cur = paletteItems[paletteIndex]; gsKeep = cur && cur.label; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:185', e); }
      paletteItems = ordered;
      paletteIndex = 0;
      if (gsKeep) {
        try { const at = ordered.findIndex(it => it && it.label === gsKeep); if (at >= 0) paletteIndex = at; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:189', e); }
      }
      if (deckPaletteCollecting) { gsChips(secs, scope); return r; }
      paletteList.innerHTML = '';
      ordered.forEach((it, idx) => {
        if (headers[idx]) { const h = document.createElement('div'); h.className = 'pal-sec'; h.textContent = headers[idx]; paletteList.appendChild(h); }
        const div = document.createElement('div');
        div.className = 'palette-item' + (idx === 0 ? ' active' : '');
        div.textContent = it.label;
        if (it.thumb) { div.classList.add('has-thumb'); div.insertAdjacentHTML('afterbegin', '<img class="pal-th' + (it.__ch ? ' pal-av' : '') + '" loading="lazy" alt="" src="' + escHtml(it.thumb) + '" data-remove-on-error="1">'); }
        div.addEventListener('click', () => { it.run(); closePalette(); });
        paletteList.appendChild(div);
      });
      if (searching) { const h = document.createElement('div'); h.className = 'pal-sec pal-wait'; h.textContent = 'Searching YouTube, Twitch & Kick…'; paletteList.appendChild(h); }
      if (!ordered.length && !searching) { const h = document.createElement('div'); h.className = 'pal-sec'; h.textContent = 'Nothing matches “' + qq + '”.'; paletteList.appendChild(h); }
      deckPalRowIcons();
      paletteList.setAttribute('role', 'listbox');
      paletteList.querySelectorAll('.palette-item').forEach((row) => row.setAttribute('role', 'option'));
      try {
        if (typeof deckPalSetActive === 'function') deckPalSetActive(paletteIndex, true);
        else { paletteList.scrollTop = 0; }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:209', e); }
      gsChips(secs, scope);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:211', e); }
    return r;
  };
  function gsChips(secs, scope) {
    if (deckPaletteCollecting) return;
    let bar = document.getElementById('palScopes');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'palScopes';
      bar.className = 'pal-scopes';
      if (paletteInput && paletteInput.parentElement) (paletteInput.closest('.palette-search') || paletteInput).insertAdjacentElement('afterend', bar);
    }
    if (!bar._scopeWired) {
      bar._scopeWired = true;
      bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Search categories');
      bar.addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; const parsed = gsParse(paletteInput.value); DC.scope = b.dataset.s; paletteInput.value = parsed.q.replace(/\b(?:type:(?:history|library|transcript|chat|all)|platform:[\w-]+)\b/gi,'').trim(); buildPaletteItems(paletteInput.value); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); paletteInput.focus(); });
    }
    const cur = scope || DC.scope;
    if (!bar.children.length) [['all', 'All']].concat(GS_SECS).forEach(([key, name]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.s = key; b.append(document.createTextNode(name), document.createElement('em')); bar.appendChild(b); });
    Array.from(bar.children).forEach(b => { const key = b.dataset.s, rawCnt = key === 'all' ? (typeof secs?.all === 'number' ? secs.all : Object.values(secs || {}).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0)) : (secs?.[key]?.length || 0), active = cur === key; b.classList.toggle('on', active); b.setAttribute('aria-pressed', String(active)); const em = b.querySelector('em'); em.hidden = !rawCnt; if (em.textContent !== String(rawCnt)) em.textContent = String(rawCnt); });
  }
  if (paletteInput) {
    paletteInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      // Allow Tab to cycle categories while typing/searching, or Shift+Tab to cycle backwards,
      // while letting Alt/Ctrl or reaching the palette controls stay accessible via Escape/focus.
      if (e.shiftKey && !paletteInput.value.trim()) {
        // Empty input + Shift+Tab moves focus to Sort A-Z / Close controls instead of trapping focus.
        return;
      }
      e.preventDefault(); e.stopImmediatePropagation();
      const order = ['all'].concat(GS_SECS.map(s => s[0]));
      const parsed = gsParse(paletteInput.value), at = order.indexOf(parsed.scope);
      DC.scope = order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length];
      paletteInput.value = parsed.q.replace(/\b(?:type:(?:history|library|transcript|chat|all)|platform:[\w-]+)\b/gi,'').trim();
      buildPaletteItems(paletteInput.value);
      document.querySelector('#palScopes [data-s="' + DC.scope + '"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, true);
  }
  const __openPalGs = openPalette;
  openPalette = function() { DC.scope = 'all'; return __openPalGs.apply(this, arguments); };
  (function wirePalSortAz() {
    const btn = document.getElementById('paletteSortAz');
    if (!btn || btn._wired) return;
    btn._wired = true;
    const sync = () => {
      const on = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.title = on ? 'Sorted A–Z within sections (click for default order)' : 'Sort items A–Z within each section';
    };
    sync();
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof deckActionsSortAzSet === 'function') deckActionsSortAzSet(!deckActionsSortAz());
      sync();
      if (palette && palette.classList.contains('open')) {
        buildPaletteItems(paletteInput ? paletteInput.value : '');
        if (paletteInput) paletteInput.focus();
      }
    });
    window.addEventListener('deck-actions-sort-changed', () => {
      sync();
      if (palette && palette.classList.contains('open')) buildPaletteItems(paletteInput ? paletteInput.value : '');
    });
  })();

  // ═══ Browse by category ═══
  // shown / more: paging. Twitch answers one big page (its cursors need a
  // browser integrity token), YouTube and Twitch search page for real.
  const CAT = { tab: 'twitch', game: null, topic: 'Gaming', list: [], busy: false, fq: '', sort: 'viewers', shown: 0, more: null, games: [], gShown: 0, gMore:null, seq: 0, following:false };
  const CAT_PAGE = 24, CAT_GPAGE = 36;
  if (window.deck?.onOAuthUpdate) window.deck.onOAuthUpdate(() => window.dispatchEvent(new Event('deck-discovery-accounts-changed')));
  try { CAT.tab = localStorage.getItem('deck_cat_tab') || 'twitch'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:245', e); }
  try { CAT.sort = localStorage.getItem('deck_cat_sort') || 'viewers'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:246', e); }
  try { CAT.following=localStorage.getItem('deck_cat_following')==='1'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:247', e); }
  let catSavedView={};try{catSavedView=JSON.parse(localStorage.getItem('deck_discovery_view_v1')||'{}')||{};} catch (_e) { deckDebugCatch('62-discovery', _e); }
  CAT.views={category:DeckDiscoveryView.prefs(catSavedView.category||{}),streams:DeckDiscoveryView.prefs(catSavedView.streams||{sort:CAT.sort})};
  CAT.layout=catSavedView.layout==='list'?'list':'grid';CAT.filtersOpen=catSavedView.filtersOpen===true;CAT.loading=false;
  const YT_TOPICS = ['Gaming', 'Music', 'News', 'Sports', 'Podcast', 'Just chatting', 'Tech', 'Cooking', 'Chess', 'Study', 'Space', 'Art'];
  function catOpen() {
    const bd = msModal('catModal', '<h2>Browse live by category</h2>' +
      '<div class="cat-top"><span class="cp-modes"><button type="button" class="cp-chip on" data-t="twitch" style="--pc:#9147ff">Twitch</button><button type="button" class="cp-chip" data-t="youtube" style="--pc:#ff3d3d">YouTube</button><button type="button" class="cp-chip" data-t="kick" style="--pc:#53fc18">Kick</button><button type="button" class="cp-chip" data-t="all" style="--pc:#3fb950" title="Live streams on YouTube, Twitch and Kick matching a topic or search">All live</button></span>' +
      '<input type="search" id="catQ" aria-label="Search category or topic" placeholder="Search a category or topic…" autocomplete="off"></div>' +
      '<div class="cat-topics" id="catTopics"></div><div class="cat-crumb" id="catCrumb"></div>' +
      '<div class="cat-audience"><label title="Your account follows on Twitch/Kick and subscriptions on YouTube; favorites alone do not count"><input type="checkbox" id="catFollowing"> Followed / subscribed only</label><button type="button" id="catAccounts">Accounts…</button><span id="catFollowState" role="status" aria-live="polite"></span></div><div id="catProviderState" class="hint" role="status"></div>' +
      '<div class="cat-viewbar"><span id="catResultCount" class="cat-result-count" role="status" aria-live="polite"></span><label class="cat-sort-label">Sort <select id="catSort" aria-label="Sort categories"><option value="viewers">Most viewers</option><option value="viewersUp">Fewest viewers</option><option value="az">Name A–Z</option><option value="za">Name Z–A</option><option value="title">Title A–Z</option></select></label><button type="button" id="catFiltersToggle" aria-expanded="false" aria-controls="catFilters">Filters</button><span class="cat-layout" role="group" aria-label="Results layout"><button type="button" data-cat-layout="grid" aria-label="Grid view">'+deckIcon('grid')+'</button><button type="button" data-cat-layout="list" aria-label="List view">'+deckIcon('list')+'</button></span><button type="button" id="catRefresh" title="Reload this view">'+deckIcon('refresh')+'<span>Refresh</span></button></div>'+
      '<div id="catFilters" class="cat-filters" hidden><label class="cat-text-filter">Within loaded results<input type="search" id="catFQ" name="loadedSearch" placeholder="Filter by name, title or topic…" autocomplete="off"></label><label>Minimum viewers<input type="number" id="catMinViewers" name="minViewers" min="0" step="1" placeholder="Any" inputmode="numeric" aria-describedby="catFilterError"></label><label>Maximum viewers<input type="number" id="catMaxViewers" name="maxViewers" min="0" step="1" placeholder="Any" inputmode="numeric" aria-describedby="catFilterError"></label><label id="catKindLabel">Result type<select id="catKind"><option value="all">All results</option><option value="categories">Categories</option><option value="channels">Channels</option></select></label><label id="catPlatformLabel" hidden>Platform<select id="catPlatform"><option value="all">All platforms</option><option value="youtube">YouTube</option><option value="twitch">Twitch</option><option value="kick">Kick</option></select></label><button type="button" id="catResetFilters">Reset filters</button></div><p id="catFilterError" class="cat-filter-error" role="alert" hidden></p><div id="catFilterSummary" class="cat-filter-summary" hidden><span></span><button type="button" id="catClearFilters">Clear filters</button></div>' +
      '<div class="cat-grid" id="catGrid"></div><div class="cat-more" id="catMore" hidden><button type="button" id="catMoreBtn"></button></div>' +
      '<div class="actions"><span class="hint" id="catSel" style="margin:0;flex:1"></span><button type="button" id="catClear">Clear</button><button type="button" id="catQueue">Queue selected</button><button type="button" id="catOpenGrid" class="primary">Open selected in a grid</button><button type="button" id="catClose">Close</button></div>', 'ms-modal cat-modal');
    const $ = (id) => bd.querySelector('#' + id);
    const controls=document.createElement('div');controls.className='cat-controls';const firstControl=bd.querySelector('.cat-top');firstControl.before(controls);let control=firstControl;while(control&&control.id!=='catGrid'){const next=control.nextElementSibling;controls.append(control);control=next;}
    const paintSel = () => { syncToolbar();if(CAT.following)DC.sel.forEach((it,url)=>{if(!it.followed&&!members.allows({...it,url}))DC.sel.delete(url);}); const n = DC.sel.size; $('catSel').textContent = n ? n + ' selected — ' + (n > 9 ? '9 fit the grid, the rest queue' : 'grid of ' + (n >= 7 ? 9 : n >= 5 ? 6 : n >= 3 ? 4 : n)) : (bd.classList.contains('cat-games') ? 'Choose a category to see its live streams.' : 'Select streams to queue them or open a grid. Double-click to play one.'); $('catOpenGrid').disabled = !n; $('catQueue').disabled = !n; $('catClear').disabled = !n;bd.classList.toggle('cat-selection-empty',bd.classList.contains('cat-games')&&!n&&!$('catGrid').querySelector('.cat-chan')); };
    let toolbarMode='';
    const viewMode=()=>bd.classList.contains('cat-games')?'category':'streams';
    const viewPrefs=()=>CAT.views[viewMode()];
    function saveView(){try{localStorage.setItem('deck_discovery_view_v1',JSON.stringify({...CAT.views,layout:CAT.layout,filtersOpen:CAT.filtersOpen}));}catch(e){deckWarn('category-view-save',e);}}
    function syncToolbar(force=false){
      const mode=viewMode(),p=CAT.views[mode],categories=mode==='category',active=DeckDiscoveryView.active({...p,platform:CAT.tab==='all'?p.platform:'all'},categories);
      if(force||toolbarMode!==mode){toolbarMode=mode;$('catFQ').value=p.query;$('catMinViewers').value=p.min;$('catMaxViewers').value=p.max;$('catKind').value=p.kind;$('catPlatform').value=p.platform;$('catSort').value=p.sort;$('catFilterError').hidden=true;for(const id of ['catMinViewers','catMaxViewers'])$(id).setAttribute('aria-invalid','false');}
      $('catSort').setAttribute('aria-label',categories?'Sort categories':'Sort streams');$('catSort').querySelector('[value=title]').hidden=categories;
      $('catSort').querySelector('[value=az]').textContent=categories?'Name A–Z':'Channel A–Z';$('catSort').querySelector('[value=za]').textContent=categories?'Name Z–A':'Channel Z–A';
      $('catKindLabel').hidden=!categories;$('catPlatformLabel').hidden=categories||CAT.tab!=='all';
      $('catGrid').querySelectorAll('.cat-card,.cat-chan').forEach(row=>row.setAttribute('aria-pressed',String(DC.sel.has(row.dataset.u))));
      const open=CAT.filtersOpen;$('catFilters').hidden=!open;$('catFiltersToggle').setAttribute('aria-expanded',String(open));$('catFiltersToggle').textContent='Filters'+(active?' · '+active:'');
      $('catFilterSummary').hidden=!active;$('catFilterSummary').querySelector('span').textContent=active+' active filter'+(active===1?'':'s')+' · applied to loaded results';
      bd.dataset.catLayout=CAT.layout;bd.querySelectorAll('[data-cat-layout]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.catLayout===CAT.layout)));
    }
    function resultCount(shown,total,loaded,more){$('catResultCount').textContent=shown+' of '+total+(more?'+':'')+' '+(viewMode()==='category'?'results':'streams')+(total!==loaded?' · '+loaded+' loaded':'');$('catResultCount').title='Sort and filters apply to loaded results. Load more to extend the results.';}
    let followTimer=0, followOverviewUnavailable=false;
    const members=window.DeckLiveFollows.create(window.deck,()=>{
      clearTimeout(followTimer);followTimer=setTimeout(()=>{if(!bd.isConnected||!CAT.following)return;paintSel();if(bd.classList.contains('cat-games'))gamesPaint(true);else catStreamsPaint(true);},40);
    }, {
      partitionFor: platform => typeof lfActivePartition === 'function' ? lfActivePartition(platform) : null,
      resolveChannel: async video => {
        const url='https://www.youtube.com/watch?v='+encodeURIComponent(video);
        if(!deckVinfoGet(url)?.channelId)await deckVinfoFetch(url);
        return deckVinfoGet(url)?.channelId;
      }
    });
    const channelItems=()=>catChans.map(c=>({...c,url:(CAT.tab==='kick'?'https://kick.com/':'https://www.twitch.tv/')+c.login}));
    const followPaint=()=>{
      const box=$('catFollowState');box.replaceChildren();$('catAccounts').hidden=!CAT.following;
      if(!CAT.following)return;
      if(CAT.followView){box.append(document.createTextNode(CAT.list.length+' followed channel'+(CAT.list.length===1?'':'s')+' live · from your Twitch account'));return;}
      const items=bd.classList.contains('cat-games')?channelItems():CAT.list;
      members.ensure(items);
      const state=members.summary(items),bits=[];
      if(state.pending)bits.push('Checking '+state.pending+' channel'+(state.pending===1?'':'s')+'…');
      if(state.unknown)bits.push(state.unknown+' could not be checked — Refresh to retry');
      if(!items.length&&bd.classList.contains('cat-games'))bits.push(CAT.tab==='kick'?'Kick doesn\u2019t share follow lists — open a category to see only channels you follow there.':'Choose a category to see live channels you follow.');
      if(items.length&&!state.pending&&!state.unknown&&!state.login.length)bits.push(state.yes+' followed/subscribed live stream'+(state.yes===1?'':'s'));
      box.append(document.createTextNode(bits.join(' · ')));
      state.login.forEach(platform=>{const b=document.createElement('button');b.type='button';b.dataset.signin=platform;b.textContent='Sign in to '+({twitch:'Twitch',youtube:'YouTube',kick:'Kick'})[platform];box.append(b);});
    };
    const cleanup=()=>{members.dispose();clearTimeout(followTimer);clearTimeout(qt);clearTimeout(catFQT);window.removeEventListener('contextmenu',catCtx,true);window.removeEventListener('deck-follow-state-changed',followChanged);window.removeEventListener('deck-discovery-accounts-changed',followChanged);window.removeEventListener('focus',followChanged);};
    // An external follow/unfollow (channel button, queue menu) re-checks the
    // open dialog instead of silently keeping stale membership.
    const followChanged=()=>{ if(!bd.isConnected||!CAT.following) return; followOverviewUnavailable=false; try { members.reset(); } catch(e){ if (typeof deckWarn === 'function') deckWarn('62-discovery:283', e); } if(CAT.followView){showGames();return;} if(bd.classList.contains('cat-games'))gamesPaint(true); else catStreamsPaint(true); };
    window.addEventListener('deck-follow-state-changed',followChanged);
    window.addEventListener('deck-discovery-accounts-changed',followChanged);
    window.addEventListener('focus',followChanged);
    const repaintHere=()=>{ if(bd.classList.contains('cat-games'))gamesPaint(true); else catStreamsPaint(true); };
    $('catFollowing').checked=!!CAT.following;
    $('catFollowing').addEventListener('change',()=>{
      CAT.following=$('catFollowing').checked;
      try{localStorage.setItem('deck_cat_following',CAT.following?'1':'0');}catch(e){ if (typeof deckWarn === 'function') deckWarn('62-discovery:289', e); }
      try{members.reset();}catch(e){ if (typeof deckWarn === 'function') deckWarn('62-discovery:290', e); }
      if(CAT.tab==='twitch'&&!CAT.game&&!$('catQ').value.trim()&&(CAT.followView||bd.classList.contains('cat-games'))){showGames();return;}
      repaintHere();
    });
    $('catAccounts').addEventListener('click',()=>{ try{deckSettingsTo(CAT.tab==='youtube'?'btnYtConnect':CAT.tab==='kick'?'btnKickConnect':'btnTwitchConnect',false);}catch(e){ if (typeof deckWarn === 'function') deckWarn('62-discovery:293', e); } });
    // "Sign in to …" buttons Deck paints next to the status line.
    $('catFollowState').addEventListener('click',async(e)=>{
      const b=e.target&&e.target.closest?e.target.closest('[data-signin]'):null;
      if(!b||b.disabled)return;
      const p=b.dataset.signin;
      b.disabled=true;
      try{
        if(window.deck?.webLogin) await window.deck.webLogin({platform:p,partition:typeof lfActivePartition==='function'?lfActivePartition(p):null});
        else if(p==='twitch')await window.deck?.startTwitchOAuth?.();
        else if(p==='youtube')await window.deck?.startYouTubeOAuth?.();
        else if(p==='kick')await window.deck?.startKickOAuth?.();
      }catch(err){ if(typeof deckWarn==='function')deckWarn('62-discovery:signin',err);
      }finally{ try{b.disabled=false;}catch(err){ if (typeof deckWarn === 'function') deckWarn('62-discovery:304', err); } }
      try{members.reset();}catch(err){ if (typeof deckWarn === 'function') deckWarn('62-discovery:305', err); }
      if(CAT.followView){showGames();return;}
      repaintHere();
    });
    const closed=new MutationObserver(()=>{if(!bd.isConnected){cleanup();closed.disconnect();}});closed.observe(bd.parentNode,{childList:true});
    // Empty fetch / error: say so and offer a retry instead of a blank grid.
    const failBox = (msg, retry) => {CAT.loading=false;$('catGrid').setAttribute('aria-busy','false');$('catResultCount').textContent='Could not load results'; const g = $('catGrid'); g.innerHTML = '<div class="ms-empty cat-fail"><span></span><button type="button" class="primary">Retry</button></div>'; g.querySelector('.cat-fail span').textContent = msg; g.querySelector('.cat-fail button').addEventListener('click', retry); };
    const streamCard = (s) => '<button type="button" data-no-action-icon aria-pressed="'+DC.sel.has(s.url)+'" aria-label="Select '+escHtml(s.title||s.name||s.channel||'stream')+'" class="cat-card' + (DC.sel.has(s.url) ? ' on' : '') + '" data-u="' + escHtml(s.url) + '" data-drag-url="' + escHtml(s.url) + '" draggable="true"><div class="cat-th">'+(s.thumb?'<img width="320" height="180" loading="lazy" decoding="async" alt="" src="' + escHtml(s.thumb) + '" data-remove-on-error="1">':deckIcon('film'))+'<span class="cat-v">' + (s.viewers != null ? dcCompact(s.viewers) + (s.live === false ? '' : ' watching') : 'Viewers unavailable') + '</span>' + (CAT.tab === 'all' ? '<span class="cat-pf">' + deckPlatSvg(deckPlatOf(s.url)) + '</span>' : '') + '<i class="cat-ck">✓</i></div><div class="cat-m"><b></b><span></span></div></button>';
    // more: async () => { items, more } for the next page, or null at the end.
    const fillCards = (arr, more) => {
      const seen = new Set();
      CAT.list = (arr || []).filter(x => x && x.url && !seen.has(x.url) && seen.add(x.url));
      CAT.more = more || null;
      CAT.shown = CAT_PAGE;
      CAT.loading=false;$('catGrid').setAttribute('aria-busy','false');
      catStreamsPaint();
    };
    const catLoadMore = async () => {
      const view = catStreamsView();
      if (view.length > CAT.shown) { CAT.shown += CAT_PAGE; catStreamsPaint(true); return; }
      if (!CAT.more || CAT.busy) return;
      const seq = CAT.seq, fn = CAT.more;
      CAT.busy = true; catMorePaint();
      let r = null;
      try { r = await fn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:327', e); }
      if (!bd.isConnected||seq !== CAT.seq) return;   // the view changed meanwhile
      CAT.busy = false;
      if (!r) { catMorePaint('Couldn\u2019t load more — try again.'); return; }
      const seen = new Set(CAT.list.map(x => x.url));
      (r.items || []).forEach(x => { if (x && x.url && !seen.has(x.url)) { seen.add(x.url); CAT.list.push(x); } });
      CAT.more = r.more || null;
      CAT.shown += CAT_PAGE;
      catStreamsPaint(true);
    };
    // "Load more" under the grid; it also loads by itself when scrolled into view.
    const catMorePaint = (err) => {
      const box = $('catMore'), btn = $('catMoreBtn');
      if (bd.classList.contains('cat-games')) {
        const left = gamesView().length - CAT.gShown;
        box.hidden = left <= 0&&!CAT.gMore&&!err;
        btn.disabled = CAT.busy;
        btn.textContent = err||(CAT.busy?'Loading categories…':left>0?'Show ' + Math.min(CAT_GPAGE, left) + ' more categories (' + left + ' left)':'Load more categories');
        return;
      }
      const view = catStreamsView();
      const left = view.length - CAT.shown;
      box.hidden = left <= 0 && !CAT.more && !err;
      btn.disabled = CAT.busy;
      btn.textContent = err || (CAT.busy ? 'Loading more…' : left > 0 ? 'Show ' + Math.min(CAT_PAGE, left) + ' more (' + left + ' left' + (CAT.more ? ', more online' : '') + ')' : 'Load more streams');
    };
    const catSeq = () => { CAT.followView = false; CAT.seq++; CAT.busy = false; CAT.loading=true;$('catGrid').setAttribute('aria-busy','true');$('catResultCount').textContent='Loading…'; CAT.more = null; CAT.gMore=null; CAT.list = []; CAT.shown = 0; $('catProviderState').textContent=''; };
    const catStreamsView = () => {
      let arr = CAT.list;
      if(CAT.following)arr=arr.filter(s=>s.followed||members.allows(s));
      return DeckDiscoveryView.view(arr,{...CAT.views.streams,platform:CAT.tab==='all'?CAT.views.streams.platform:'all'});
    };
    const catStreamsPaint = (keepScroll) => {
      if(!bd.isConnected||CAT.loading)return;
      followPaint();
      try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:366', e); }
      const g = $('catGrid');
      const top = g.scrollTop;
      const all = catStreamsView();
      const arr = all.slice(0, Math.max(CAT_PAGE, CAT.shown));
      g.innerHTML = arr.map(streamCard).join('') || (CAT.followView&&!CAT.list.length?'<div class="ms-empty">None of the channels you follow are live right now.</div>':CAT.following&&CAT.list.length?'<div class="ms-empty">No confirmed followed/subscribed streams on this page. Check the account status above or load more streams.</div>':CAT.list.length ? '<div class="ms-empty">No streams match — clear the filter.</div>' : '<div class="ms-empty">Nobody is live for this right now.</div>');
      g.querySelectorAll('.cat-card').forEach((el, j) => { el.querySelector('b').textContent = arr[j].title; el.querySelector('.cat-m span').textContent = (arr[j].name || arr[j].channel || '') + (arr[j].game ? ' · ' + arr[j].game : ''); el._it = arr[j]; });
      if (keepScroll) g.scrollTop = top; else g.scrollTop = 0;
      catMorePaint();
      paintSel();
      resultCount(arr.length,all.length,CAT.list.length,!!CAT.more);
      const crumb = $('catCrumb');
      try {
        const base = crumb.querySelector('b');
        const n = document.createElement('span');
        n.className = 'cat-count';
        n.textContent = ' · ' + arr.length + ' of ' + all.length + (CAT.more ? '+' : '') + (all.length !== CAT.list.length ? ' (filtered from ' + CAT.list.length + ')' : '');
        const old = crumb.querySelector('.cat-count');
        if (old) old.remove();
        if (base) base.insertAdjacentElement('afterend', n);
        else if (CAT.list.length) crumb.appendChild(n);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:386', e); }
    };
    let catChans = [];
    const gamesView=()=>DeckDiscoveryView.view(CAT.games.map(g=>({...g,_discoveryKind:'categories'})).concat(channelItems().filter(c=>!CAT.following||(c.live&&members.allows(c))).map(c=>({...c,title:c.name||c.login,_discoveryKind:'channels'}))),CAT.views.category,true);
    const gamesPaint = (keepScroll) => {
      if(!bd.isConnected||CAT.loading)return;
      followPaint();
      const g = $('catGrid');
      const top = g.scrollTop;
      const all=gamesView(),items=all.slice(0,Math.max(CAT_GPAGE,CAT.gShown));
      g.innerHTML=items.map(x=>x._discoveryKind==='channels'?'<button type="button" class="cat-game cat-chan'+(DC.sel.has(x.url)?' on':'')+'" aria-pressed="'+DC.sel.has(x.url)+'" data-c="'+escHtml(x.login)+'" data-u="'+escHtml(x.url)+'" data-drag-url="'+escHtml(x.url)+'" draggable="true">'+(x.avatar?'<img width="90" height="90" loading="lazy" alt="" src="'+escHtml(x.avatar)+'">':deckIcon('user'))+'<b></b><em>'+(x.live?'Live':'Offline')+'</em></button>':'<button type="button" class="cat-game" data-g="'+escHtml(x.name)+'" title="'+escHtml(x.title||x.name)+'">'+(x.art?'<img width="144" height="192" loading="lazy" decoding="async" alt="" src="'+escHtml(x.art)+'">':'<span class="cat-art-empty">'+deckIcon('film')+'</span>')+'<b></b><em>'+(DeckDiscoveryView.count(x.viewers)==null?'Viewers unavailable':dcCompact(x.viewers)+' watching')+'</em></button>').join('')||'<div class="ms-empty">'+(CAT.games.length||catChans.length?'No matches in loaded results. Clear filters or load more.':'No categories found. Try another search.')+'</div>';
      g.querySelectorAll('.cat-game').forEach((el,j)=>{el.querySelector('b').textContent=items[j].title||items[j].name||items[j].login;el._it=items[j];});
      g.scrollTop = keepScroll ? top : 0;
      catMorePaint();
      paintSel();
      resultCount(items.length,all.length,CAT.games.length+catChans.length,!!CAT.gMore);
    };
    const showGames = async () => {
      if(!bd.isConnected)return;
      try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:404', e); }
      catSeq();
      const seq = CAT.seq;
      CAT.game = null; $('catCrumb').textContent = '';
      const q = $('catQ').value.trim();
      CAT.followView = false;
      // Followed only, Twitch, no search: the overview is your followed
      // channels that are live now (from your account), not every category.
      if (CAT.following && CAT.tab === 'twitch' && !q && !followOverviewUnavailable && window.deck.twitchFollowedLive) {
        CAT.followView = true;
        bd.classList.remove('cat-games'); paintSel();
        $('catCrumb').innerHTML = '<b>Live now from channels you follow</b>';
        $('catMore').hidden = true;
        $('catGrid').innerHTML = '<div class="ms-empty">Loading the channels you follow…</div>';
        let fr = null;
        try { fr = await window.deck.twitchFollowedLive(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:followed-live', e); }
        if (!bd.isConnected || seq !== CAT.seq) return;
        if (!fr || !fr.ok) {
          if (fr && fr.needLogin) {
            followOverviewUnavailable = true;
            CAT.followView = false;
            failBox('Connect your Twitch account to see the live channels you follow.', showGames);
            const b = document.createElement('button'); b.type = 'button'; b.dataset.signin = 'twitch'; b.textContent = 'Sign in to Twitch';
            $('catFollowState').replaceChildren(b);
            return;
          }
          failBox((fr && fr.error) || 'Could not load the channels you follow — check your connection.', showGames);
          return;
        }
        fillCards((fr.streams || []).map(s => Object.assign({}, s, { followed: true })), null);
        return;
      }
      // Category tiles: the stream filter / sort row has nothing to act on.
      bd.classList.add('cat-games'); paintSel();
      $('catMore').hidden = true;
      $('catGrid').innerHTML = '<div class="ms-empty">Loading…</div>';
      let games = [], chans = [],reply;
      try {
        reply=CAT.tab==='kick'?await window.deck.kickBrowse({op:'games',q}):await window.deck.twBrowse(q?{op:'search',q}:{op:'games',first:100});
        games=reply?.games||[];chans=reply?.channels||[];
      }catch(e){ if (typeof deckWarn === 'function') deckWarn('62-discovery:417', e); }
      if (!bd.isConnected||seq !== CAT.seq) return;
      if(!reply?.ok){failBox(reply?.error||'Could not load categories — check your connection.',showGames);return;}
      if (!q && !games.length) { failBox('Couldn\u2019t load live categories — check your connection.', showGames); return; }
      CAT.games = games; CAT.gShown = CAT_GPAGE; catChans = chans;
      CAT.loading=false;$('catGrid').setAttribute('aria-busy','false');
      CAT.gMore=CAT.tab==='kick'?kickGamesMore(reply.next):null;
      gamesPaint();
    };
    const kickGamesMore=page=>page?async()=>{const r=await window.deck.kickBrowse({op:'games',page});return r?.ok?{games:r.games||[],more:kickGamesMore(r.next)}:null;}:null;
    const gamesLoadMore=async()=>{
      if(CAT.busy)return;
      if(CAT.gShown<gamesView().length){CAT.gShown+=CAT_GPAGE;gamesPaint(true);return;}
      if(!CAT.gMore)return;
      const seq=CAT.seq;CAT.busy=true;catMorePaint();let r;
      try{r=await CAT.gMore();}catch(e){ if (typeof deckWarn === 'function') deckWarn('62-discovery:431', e); }
      if(!bd.isConnected||seq!==CAT.seq)return;
      CAT.busy=false;
      if(!r){catMorePaint('Could not load more categories — retry');return;}
      const seen=new Set(CAT.games.map(g=>g.name));
      r.games.forEach(g=>{if(!seen.has(g.name)){seen.add(g.name);CAT.games.push(g);}});
      CAT.gMore=r.more;CAT.gShown+=CAT_GPAGE;gamesPaint(true);
    };
    const kickMore=(next,id)=>next?async()=>{const r=await window.deck.kickBrowse({op:'game',id,cursor:next,first:100});return r?.ok?{items:r.streams||[],more:kickMore(r.next,id)}:null;}:null;
    const showGame = async (name) => {
      if(!bd.isConnected)return;
      try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:442', e); }
      catSeq();
      const seq = CAT.seq;
      CAT.game = name;
      bd.classList.remove('cat-games'); paintSel();
      $('catCrumb').innerHTML = '<button type="button" id="catBack">‹ Categories</button> <b></b>';
      const game=CAT.games.find(g=>g.name===name);
      $('catCrumb').querySelector('b').textContent = game?.title||name;
      $('catBack').addEventListener('click', showGames);
      $('catGrid').innerHTML = '<div class="ms-empty">Loading…</div>';
      $('catMore').hidden = true;
      let r;
      try{r=CAT.tab==='kick'?await window.deck.kickBrowse({op:'game',id:game?.id,first:100}):await window.deck.twBrowse({ op: 'game', name, first: 100 });}catch(e){ if (typeof deckWarn === 'function') deckWarn('62-discovery:454', e); }
      if (!bd.isConnected||seq !== CAT.seq) return;
      if (!r || !r.ok) { failBox((r && r.error) || 'Couldn\u2019t load that category — check your connection.', () => showGame(name)); return; }
      fillCards((r.streams||[]).map(s => Object.assign({ live: true }, s)),CAT.tab==='kick'?kickMore(r.next,game?.id):null);
    };
    // YouTube live search, page by page.
    const ytCards = (r) => (r.items || []).map(v => ({ url: v.url, title: v.title, viewers: v.views, thumb: v.thumb, channel: v.channel,channelId:v.channelId, live: true }));
    const ytMore = (next) => next ? async () => { const r = await window.deck.gsYtSearch({ live: true, continuation: next }); return r && r.ok ? { items: ytCards(r), more: ytMore(r.next) } : null; } : null;
    const showYt = async (topic) => {
      if(!bd.isConnected)return;
      catSeq();
      const seq = CAT.seq;
      CAT.topic = topic || 'Gaming';
      bd.classList.remove('cat-games'); paintSel();
      $('catTopics').innerHTML = YT_TOPICS.map(t => '<button type="button" class="cp-chip' + (topic === t ? ' on' : '') + '" data-tp="' + escHtml(t) + '">' + escHtml(t) + '</button>').join('');
      $('catCrumb').textContent = topic ? 'Live now: ' + topic : '';
      $('catMore').hidden = true;
      $('catGrid').innerHTML = '<div class="ms-empty">Loading…</div>';
      const r = await window.deck.gsYtSearch({ q: topic || 'live', live: true, all: true });
      if (!bd.isConnected||seq !== CAT.seq) return;
      if (!r || !r.ok) { failBox((r && r.error) || 'YouTube didn\u2019t answer — check your connection.', () => showYt(topic)); return; }
      fillCards(ytCards(r), ytMore(r.next));
    };
    // All live: YouTube + Twitch + Kick for a topic or search, merged by
    // viewers. YouTube and Twitch keep paging; Kick answers in one go.
    const twCards = (r) => (r.streams || []).map(s => Object.assign({ live: true }, s));
    const allMore = (ytNext, twNext, q,kickNext) => (ytNext || twNext||kickNext) ? async () => {
      const [y, t,k] = await Promise.all([
        ytNext ? window.deck.gsYtSearch({ live: true, continuation: ytNext }).catch(() => null) : null,
        twNext ? window.deck.twBrowse({ op: 'streams', q, first: 50, cursor: twNext }).catch(() => null) : null,
        kickNext?window.deck.kickBrowse({op:'streams',q,first:100,cursor:kickNext}).catch(()=>null):null
      ]);
      if (!(y && y.ok) && !(t && t.ok)&&!k?.ok) return null;
      return { items: (y && y.ok ? ytCards(y) : []).concat(t && t.ok ? twCards(t) : [],k?.ok?twCards(k):[]), more: allMore(y?.ok?y.next:ytNext,t?.ok?t.next:twNext,q,k?.ok?k.next:kickNext) };
    } : null;
    const showAll = async (topic) => {
      if(!bd.isConnected)return;
      catSeq();
      const seq = CAT.seq;
      CAT.topic = topic || 'Gaming';
      const q = $('catQ').value.trim() || CAT.topic;
      bd.classList.remove('cat-games'); paintSel();
      $('catTopics').innerHTML = YT_TOPICS.map(t => '<button type="button" class="cp-chip' + (!$('catQ').value.trim() && topic === t ? ' on' : '') + '" data-tp="' + escHtml(t) + '">' + escHtml(t) + '</button>').join('');
      $('catCrumb').textContent = 'Live now on YouTube, Twitch & Kick: ' + q;
      $('catMore').hidden = true;
      $('catGrid').innerHTML = '<div class="ms-empty">Searching YouTube, Twitch &amp; Kick…</div>';
      const [y, t, k] = await Promise.all([
        window.deck.gsYtSearch({ q, live: true, all: true }).catch(() => null),
        window.deck.twBrowse({ op: 'streams', q, first: 50 }).catch(() => null),
        window.deck.kickBrowse ? window.deck.kickBrowse({op:'streams',q,first:100}).catch(()=>null):window.deck.kickLiveSearch ? window.deck.kickLiveSearch({ q, limit: 100 }).catch(() => null) : null
      ]);
      if (!bd.isConnected||seq !== CAT.seq) return;
      if (!(y && y.ok) && !(t && t.ok) && !(k && k.ok)) { failBox('No platform answered — check your connection.', () => showAll(topic)); return; }
      const items = (y && y.ok ? ytCards(y) : []).concat(t && t.ok ? twCards(t) : [], k && k.ok ? twCards(k) : []);
      $('catProviderState').textContent=[['YouTube',y],['Twitch',t],['Kick',k]].filter(([,r])=>!r?.ok).map(([name])=>name+' unavailable — Refresh to retry').join(' · ');
      fillCards(items, allMore(y && y.ok ? y.next : null, t && t.ok ? t.next : null, q,k?.ok?k.next:null));
    };
    const setTab = (t,query='') => {
      CAT.tab = t;
      try { localStorage.setItem('deck_cat_tab', t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:513', e); }
      bd.querySelectorAll('[data-t]').forEach(b => {b.classList.toggle('on', b.dataset.t === t);b.setAttribute('aria-pressed',String(b.dataset.t===t));});
      clearTimeout(qt);clearTimeout(catFQT);$('catTopics').innerHTML = ''; $('catQ').value = query;
      if (t === 'twitch'||t==='kick') showGames(); else if (t === 'all') showAll(CAT.topic || 'Gaming'); else showYt(CAT.topic || 'Gaming');
    };
    const catRefreshHere = () => {
      members.reset(); followOverviewUnavailable=false;
      if (CAT.tab === 'twitch'||CAT.tab==='kick') { if (CAT.game) showGame(CAT.game); else showGames(); }
      else if (CAT.tab === 'all') showAll(CAT.topic || 'Gaming');
      else showYt($('catQ').value.trim() || CAT.topic || 'Gaming');
    };
    $('catMoreBtn').addEventListener('click', () => {
      if (bd.classList.contains('cat-games')) { gamesLoadMore(); return; }
      catLoadMore();
    });
    // Infinite scroll: nearing the bottom of the grid loads the next page.
    $('catGrid').addEventListener('scroll', () => {
      const g = $('catGrid');
      if ($('catMore').hidden || CAT.busy || g.scrollTop + g.clientHeight < g.scrollHeight - 240) return;
      if (bd.classList.contains('cat-games')) { gamesLoadMore(); return; }
      catLoadMore();
    }, { passive: true });
    let catFQT = 0;
    function applyFilters(){
      const p={...viewPrefs(),query:$('catFQ').value,min:$('catMinViewers').value,max:$('catMaxViewers').value,kind:$('catKind').value,platform:$('catPlatform').value,sort:$('catSort').value};
      const error=DeckDiscoveryView.validate(p)||(!$('catMinViewers').validity.valid||!$('catMaxViewers').validity.valid?'Use whole viewer counts of zero or more.':'');
      $('catFilterError').textContent=error;$('catFilterError').hidden=!error;for(const id of ['catMinViewers','catMaxViewers'])$(id).setAttribute('aria-invalid',String(!!error));
      if(error)return;CAT.views[viewMode()]=DeckDiscoveryView.prefs(p);saveView();syncToolbar();repaintHere();
    }
    $('catFQ').addEventListener('input',()=>{clearTimeout(catFQT);catFQT=setTimeout(applyFilters,180);});
    for(const id of ['catMinViewers','catMaxViewers','catKind','catPlatform','catSort'])$(id).addEventListener('change',applyFilters);
    $('catFiltersToggle').onclick=()=>{CAT.filtersOpen=!CAT.filtersOpen;saveView();syncToolbar();};
    const clearFilters=()=>{clearTimeout(catFQT);const sort=viewPrefs().sort;CAT.views[viewMode()]={...DeckDiscoveryView.defaults(),sort};saveView();syncToolbar(true);repaintHere();};
    $('catResetFilters').onclick=$('catClearFilters').onclick=clearFilters;
    bd.querySelectorAll('[data-cat-layout]').forEach(b=>b.onclick=()=>{const held=$('catGrid').scrollTop;CAT.layout=b.dataset.catLayout;saveView();syncToolbar();$('catGrid').scrollTop=held;});
    // Right-click: the shared media menu for streams and channels (with Play
    // now / Select on top); categories get their own short menu.
    // Window capture: the document-level menu would otherwise take these first.
    const catCtx = (e) => {
      if (!bd.isConnected) { window.removeEventListener('contextmenu', catCtx, true); return; }
      if (!bd.contains(e.target)) return;
      const card = e.target.closest && e.target.closest('.cat-card, .cat-chan');
      const game = !card && e.target.closest && e.target.closest('.cat-game[data-g]');
      if (!card && !game) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      try { deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:550', err); }
      const item = (m, icon, label, fn, before) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'ctx-item';
        b.innerHTML = deckIcon(icon) + '<span></span>';
        b.querySelector('span').textContent = label;
        b.addEventListener('click', (ev) => { ev.stopPropagation(); deckCtxClose(); fn(); });
        if (before) m.insertBefore(b, before); else m.appendChild(b);
        return b;
      };
      const place = (m) => { const r = m.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(e.clientX, innerWidth - r.width - 8)) + 'px'; m.style.top = Math.max(8, Math.min(e.clientY, innerHeight - r.height - 8)) + 'px'; };
      if (card) {
        const it = card._it || { url: card.dataset.dragUrl || card.dataset.u, title: (card.querySelector('b') || {}).textContent || '' };
        if (!it.url) return;
        deckCtxOpen(e.clientX, e.clientY, { url: it.url, title: it.title || it.name || '' });
        const m = deckCtxEl;
        if (!m) return;
        const head = m.querySelector(':scope > .ctx-head');
        const first = head ? head.nextSibling : m.firstChild;
        item(m, 'play', 'Play now in slot ' + (activeSlot + 1), () => { bd.remove(); try { input.value = it.url; loadUrl(it.url, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:569', err); } }, first);
        if (card.classList.contains('cat-card')) {
          const on = DC.sel.has(it.url);
          item(m, on ? 'x' : 'plus', on ? 'Unselect' : 'Select for the grid', () => {
            if (DC.sel.has(it.url)) DC.sel.delete(it.url); else DC.sel.set(it.url, it);
            card.classList.toggle('on', DC.sel.has(it.url));
            paintSel();
          }, first);
        }
        const sep = document.createElement('div'); sep.className = 'ctx-sep'; m.insertBefore(sep, first);
        place(m);
        return;
      }
      const name = game.dataset.g;
      const title = (game.querySelector('b') || {}).textContent || name;
      const isKickCat = CAT.tab === 'kick';
      const platKey = isKickCat ? 'kick' : 'twitch';
      const platLabel = isKickCat ? 'Kick' : 'Twitch';
      const m = document.createElement('div');
      m.className = 'deck-ctx-menu';
      m.setAttribute('role', 'menu');
      m.innerHTML = '<div class="ctx-head">' + deckPlatSvg(platKey) + '<span></span></div>';
      m.querySelector('.ctx-head span').textContent = title;
      item(m, 'grid', 'Show live streams', () => showGame(name));
      item(m, 'search', 'Search “' + title.slice(0, 30) + '” on all platforms', () => setTab('all',title));
      item(m, 'window', 'Open on ' + platLabel, () => {
        const slug = encodeURIComponent(String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
        const u = isKickCat ? ('https://kick.com/category/' + slug) : ('https://www.twitch.tv/directory/category/' + slug);
        try { if (window.deck && window.deck.openExternal) window.deck.openExternal(u); else window.open(u, '_blank'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:590', err); }
      });
      item(m, 'copy', 'Copy name', () => { try { deckCopyUrl(title, title); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:591', err); } });
      document.body.appendChild(m);
      place(m);
      deckCtxEl = m;
      m._openedAt = performance.now();
    };
    window.addEventListener('contextmenu', catCtx, true);
    $('catRefresh').addEventListener('click', () => catRefreshHere());
    bd.querySelector('.cat-top').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) setTab(b.dataset.t); });
    $('catTopics').addEventListener('click', (e) => { const b = e.target.closest('[data-tp]'); if (b) { $('catQ').value = ''; if (CAT.tab === 'all') showAll(b.dataset.tp); else showYt(b.dataset.tp); } });
    let qt = 0;
    $('catQ').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { const q = $('catQ').value.trim(); if (CAT.tab === 'twitch' || CAT.tab === 'kick') showGames(); else if (CAT.tab === 'all') showAll(CAT.topic); else showYt(q || 'Gaming'); }, 400); });
    $('catGrid').addEventListener('click', (e) => {
      const g = e.target.closest('.cat-game');
      if (g) { if (g.dataset.g) showGame(g.dataset.g); else if (g.dataset.c) { window.DeckRangeSelection.toggleMap($('catGrid'), '.cat-game[data-c]', DC.sel, e, g, url => ({ url, title: $('catGrid').querySelector('[data-c="' + url.split('/').pop() + '"] b')?.textContent || url }), n => (CAT.tab === 'kick' ? 'https://kick.com/' : 'https://www.twitch.tv/') + n.dataset.c); paintSel(); } return; }
      const c = e.target.closest('.cat-card');
      if (!c) return;
      const it = c._it;
      window.DeckRangeSelection.toggleMap($('catGrid'), '.cat-card', DC.sel, e, c, u => [...$('catGrid').querySelectorAll('.cat-card')].find(n => n.dataset.u === u)?._it);
      $('catGrid').querySelectorAll('.cat-card,.cat-chan').forEach(row=>row.setAttribute('aria-pressed',String(DC.sel.has(row.dataset.u))));
      paintSel();
    });
    $('catGrid').addEventListener('dblclick', (e) => { const c = e.target.closest('.cat-card'); if (c) { bd.remove(); loadUrl(c._it.url, activeSlot); } });
    try { deckListKeys($('catGrid'), { itemSel: '.cat-card, .cat-game', onPick: (row) => row.click() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:613', e); }
    // Hover-play: muted in-thumb previews for every stream card.
    try {
      if (typeof deckHoverWire === 'function') deckHoverWire($('catGrid'), {
        cardSel: '.cat-card', imgSel: '.cat-th img',
        urlOf: (el) => { try { return (el._it && el._it.url) || el.dataset.u || null; } catch (e) { return null; } },
        itemOf: (el) => { try { return el._it || null; } catch (e) { return null; } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:621', e); }
    $('catClear').addEventListener('click', () => { DC.sel.clear(); window.DeckRangeSelection.reset($('catGrid')); bd.querySelectorAll('.cat-card.on, .cat-game.on').forEach(x => x.classList.remove('on')); paintSel(); });
    $('catQueue').addEventListener('click', (e) => {
      e.stopPropagation();
      const entries = [];
      DC.sel.forEach((it, u) => { entries.push({ url: u, label: it.title || u }); });
      if (typeof deckAddManyMenuOpen === 'function') {
        deckAddManyMenuOpen(e.currentTarget, entries, {
          emptyText: 'Select one or more streams first.',
          onLibrary: (list) => {
            if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
              try { deckPanelRemote({ type: 'queue-add-many', items: list }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:628', err); }
              try { deckSecondarySay('Sent ' + list.length + ' streams to Media library.'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:629', err); }
              return;
            }
            let n = 0; list.forEach((it) => { if (!ytQueue.some(q => q.url === it.url)) { ytQueue.push({ url: it.url, label: it.label || it.url, id: (parseUrl(it.url) || {}).id }); n++; } }); saveQueue(); renderQueue(); errorLine.textContent = 'Added ' + n + ' stream' + (n === 1 ? '' : 's') + ' to Media library.';
          },
          onQueue: (list) => {
            if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
              try { deckPanelRemote({ type: 'play-queue-add-many', items: list }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:628pq', err); }
              try { deckSecondarySay('Sent ' + list.length + ' streams to Media queue.'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:629pq', err); }
              return;
            }
            if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') window.DeckPlayQueue.addMany(list);
          }
        });
        return;
      }
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
        try { deckPanelRemote({ type: 'queue-add-many', items: entries }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:628', err); }
        try { deckSecondarySay('Sent ' + entries.length + ' streams to the main queue.'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:629', err); }
        return;
      }
      let n = 0; entries.forEach((it) => { if (!ytQueue.some(q => q.url === it.url)) { ytQueue.push({ url: it.url, label: it.label || it.url, id: (parseUrl(it.url) || {}).id }); n++; } }); saveQueue(); renderQueue(); errorLine.textContent = 'Queued ' + n + ' stream' + (n === 1 ? '' : 's') + '.';
    });
    $('catOpenGrid').addEventListener('click', () => { const urls = Array.from(DC.sel.keys()); bd.remove(); dcOpenGrid(urls, 'Category wall:'); DC.sel.clear(); });
    $('catClose').addEventListener('click', () => bd.remove());
    paintSel();
    $('catGrid').setAttribute('aria-label','Live categories and streams');$('catGrid').setAttribute('data-no-action-icon','');
    setTab(CAT.tab === 'youtube' || CAT.tab === 'all' || CAT.tab === 'kick' ? CAT.tab : 'twitch');
    try { bd._cat = { load: catLoadMore, state: () => ({ tab: CAT.tab, list: CAT.list.length, shown: bd.querySelectorAll('.cat-card').length, more: !!CAT.more, busy: CAT.busy, games: CAT.games.length, gShown: bd.querySelectorAll('.cat-game[data-g]').length }), setTab, showAll }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:637', e); }
    return bd;
  }

  // ═══ VOD browser v3 ═══
  const VB3 = { sel: new Set(), mode: false, quick: !!deckVB.quick };
  const vodRange = window.DeckRangeSelection.create();
  const __vbVisible = vbVisible;
  vbVisible = function() {
    let list = __vbVisible.apply(this, arguments);
    if (VB3.quick) { const snapshot = deckWatchSnapshot(true); list = list.filter(v => v.dur && v.dur < 1200 && !deckIsWatched(v.url, snapshot)); }
    return list;
  };
  const __vbBuild = vbBuild;
  vbBuild = function() {
    const el = __vbBuild.apply(this, arguments);
    try {
      if (el && !el.querySelector('.vb3-tools')) {
        const row = el.querySelector('.vb-filters');
        const tools = document.createElement('span');
        tools.className = 'vb3-tools';
        tools.innerHTML = '<label class="vb-chk" title="Only videos you have not watched that are under 20 minutes"><input type="checkbox" class="vb3-quick"> Unwatched &lt;20 min</label>' +
          '<label class="vb-chk" title="Tick videos to queue or play several at once"><input type="checkbox" class="vb3-mode"> Select</label>' +
          '<span class="vb3-acts" hidden><button type="button" class="fx-modal-btn vb3-all">All on page</button><button type="button" class="fx-modal-btn vb3-q">Queue selected (<b>0</b>)</button><button type="button" class="fx-modal-btn vb3-clear">Clear</button></span>';
        row.appendChild(tools);
        const rerender = () => { deckVB.page = 0; vbRender(); };
        tools.querySelector('.vb3-quick').addEventListener('change', (e) => { VB3.quick = e.target.checked; deckVB.quick = VB3.quick; try { vbSavePrefs(); } catch (_e) { deckDebugCatch('62-discovery', _e); } rerender(); });
        tools.querySelector('.vb3-mode').addEventListener('change', (e) => { VB3.mode = e.target.checked; tools.querySelector('.vb3-acts').hidden = !VB3.mode; if (!VB3.mode) VB3.sel.clear(); vbRender(); });
        tools.querySelector('.vb3-all').addEventListener('click', () => { vbVisible().slice(deckVB.page * VB_PAGE, (deckVB.page + 1) * VB_PAGE).forEach(v => VB3.sel.add(v.url)); vbRender(); });
        tools.querySelector('.vb3-clear').addEventListener('click', () => { VB3.sel.clear(); vodRange.reset(); vbRender(); });
        tools.querySelector('.vb3-q').addEventListener('click', (e) => {
          e.stopPropagation();
          const items = vbVisible().filter(v => VB3.sel.has(v.url)).concat(deckVB.items.filter(v => VB3.sel.has(v.url) && vbVisible().indexOf(v) < 0));
          const entries = items.map(v => ({ url: v.url, label: v.title }));
          if (typeof deckAddManyMenuOpen === 'function') {
            deckAddManyMenuOpen(e.currentTarget, entries, { emptyText: 'Select one or more videos first.' });
          } else {
            const res = entries.map(v => deckQueueAddItem(v.url, v.label));
            deckQueueReport(res, '');
            VB3.sel.clear(); vbRender();
          }
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:674', e); }
    return el;
  };
  const RING = (pct, done) => {
    const r = 9, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(1, pct / 100)));
    return '<svg class="vb-ring' + (done ? ' done' : '') + '" viewBox="0 0 24 24"><circle cx="12" cy="12" r="' + r + '" class="bg"/><circle cx="12" cy="12" r="' + r + '" class="fg" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 12 12)"/>' + (done ? '<path d="M8 12.5l3 3 5-6" class="ck"/>' : '') + '</svg>';
  };
  const __vbCard = vbCard;
  vbCard = function(v, watchSnapshot) {
    const card = __vbCard.apply(this, arguments);
    try {
      const th = card.querySelector('.vb-thumb');
      const w = deckWatchInfo(v.url, watchSnapshot);
      if (th && w && (w.done || (w.pct != null && w.pct > 0))) { th.insertAdjacentHTML('beforeend', RING(w.done ? 100 : w.pct, w.done)); const rg = th.querySelector('.vb-ring'); rg.setAttribute('title', w.done ? 'Watched' : w.pct + '% watched'); }
      if (VB3.mode && !v.searchResult) {
        card.classList.add('vb3-sel-mode');
        card.classList.toggle('vb3-on', VB3.sel.has(v.url));
        th.insertAdjacentHTML('beforeend', '<i class="vb3-ck">✓</i>');
        card.addEventListener('click', (e) => {
          if (e.target.closest('.vb-ch')) return;
          e.stopImmediatePropagation(); e.preventDefault();
          const cards = [...deckVB.el.querySelectorAll('.vb-card')].filter(window.DeckRangeSelection.visible);
          VB3.sel = vodRange.apply(cards.map(n => n.dataset.tipUrl), VB3.sel, v.url, !VB3.sel.has(v.url), e.shiftKey).selected;
          for (const row of cards) { row.classList.toggle('vb3-on', VB3.sel.has(row.dataset.tipUrl)); row.setAttribute('aria-selected', String(VB3.sel.has(row.dataset.tipUrl))); }
          const b = deckVB.el.querySelector('.vb3-q b'); if (b) b.textContent = String(VB3.sel.size);
        }, true);
      }
      // Previews are owned by deckHoverWire (129), which also cleans up
      // replaced/hidden cards. Per-card timers retained old grids in memory.
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:703', e); }
    return card;
  };
  const __vbRenderDc = vbRender;
  vbRender = function() {
    const r = __vbRenderDc.apply(this, arguments);
    try {
      const el = deckVB.el;
      if (el) { const q = el.querySelector('.vb3-quick'); if (q) q.checked = VB3.quick; const b = el.querySelector('.vb3-q b'); if (b) b.textContent = String(VB3.sel.size); const a = el.querySelector('.vb3-acts'); if (a) a.hidden = !VB3.mode; const m = el.querySelector('.vb3-mode'); if (m) m.checked = VB3.mode; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:712', e); }
    return r;
  };

  // ═══ Related sidebar: remember open / folded, per-channel blocklist ═══
  const RB_KEY = 'deck_rel_block_v1';
  function rbList() { try { const a = deckJsonCacheGet(RB_KEY, (raw) => { try { const p = JSON.parse(raw || '[]'); return Array.isArray(p) ? p : []; } catch (e) { return []; } }); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function rbSave(l) { dcPut(RB_KEY, JSON.stringify(l.slice(0, 300))); }
  function rbKeyOf(it) {
    const out = [];
    const ch = String(it.channel || (String(it.sub || '').split(' · ')[0]) || '').trim().toLowerCase();
    if (ch && !/^(same channel|from your library|channel you watch|youtube|twitch|kick)$/.test(ch)) out.push('name:' + ch);
    try { const c = deckChannelOf(it.url); if (c && c.channel) out.push(c.platform + ':' + String(c.channel).toLowerCase().replace(/^@/, '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:724', e); }
    return out;
  }
  function rbBlocked(it) {
    const l = rbList();
    if (!l.length) return false;
    const keys = rbKeyOf(it);
    return l.some(b => keys.indexOf(b.key) >= 0);
  }
  const __relKeepDc = deckRelKeep;
  deckRelKeep = function(it, curUrl) {
    if (!__relKeepDc.apply(this, arguments)) return false;
    try { if (it && it.url && !it.info && rbBlocked(it)) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:736', e); }
    return true;
  };
  const __renderRelDc = renderRelated;
  renderRelated = function() { if(!DeckPanelRuntime.owns('upnext'))return;
    const r = __renderRelDc.apply(this, arguments);
    try {
      const list = document.getElementById('relatedList');
      if (list && Array.isArray(deckRelItems)) {
        list.querySelectorAll('.rel-item').forEach((row) => {
          const it = row._it;
          if (!it || row.querySelector('.rel-block')) return;
          const keys = rbKeyOf(it);
          if (!keys.length) return;
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'rel-block'; b.textContent = '⊘';
          b.setAttribute('aria-label', 'Block this channel from suggestions');
          const label = String(it.channel || (String(it.sub || '').split(' · ')[0]) || keys[0].split(':')[1]);
          b.title = 'Never suggest ' + label;
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            const l = rbList(); const key = keys.find(k => k.indexOf('name:') === 0) || keys[0];
            if (!l.some(x => x.key === key)) l.push({ key, label, at: Date.now() });
            rbSave(l);
            errorLine.textContent = 'Won’t suggest ' + label + ' any more (Up Next ▸ ⊘ list to undo).';
            renderRelated();
          });
          (row.querySelector('.rel-acts') || row).appendChild(b);
        });
        const nb = rbList().length;
        const mg = document.getElementById('relBlockMgr');
        if (mg) mg.textContent = nb ? '⊘ ' + nb : '⊘';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:769', e); }
    return r;
  };
  function rbOpen() {
    const bd = msModal('rbModal', '<h2>Never suggested</h2><p class="hint">Channels and videos hidden from Up Next / Related. Click × to allow one again.</p><div class="ev-list" id="rbList"></div><div class="ev-list" id="rbVids"></div><div class="actions"><button type="button" id="rbClear">Allow all</button><button type="button" class="primary" id="rbClose">Done</button></div>', 'ms-modal');
    const paint = () => {
      const l = rbList();
      bd.querySelector('#rbList').innerHTML = l.length ? l.map((b, j) => '<div class="tg-row" data-j="' + j + '"><b></b><em>' + escHtml(b.key.split(':')[0]) + '</em><span class="tg-sp"></span><button type="button">×</button></div>').join('') : '';
      bd.querySelectorAll('#rbList .tg-row b').forEach((x, j) => { x.textContent = l[j].label; });
      let vs = [];
      try { vs = (typeof deckBlocked === 'function' ? deckBlocked().videos : []) || []; } catch (e) { vs = []; }
      const box = bd.querySelector('#rbVids');
      if (box) box.innerHTML = vs.length ? vs.map((v, j) => '<div class="tg-row" data-j="' + j + '"><b></b><em>video</em><span class="tg-sp"></span><button type="button">×</button></div>').join('') : '';
      if (box) box.querySelectorAll('.tg-row b').forEach((x, j) => { x.textContent = (vs[j] && vs[j].label) || ''; });
      if (!l.length && !vs.length) bd.querySelector('#rbList').innerHTML = '<div class="ms-empty">Nobody is blocked.</div>';
    };
    paint();
    bd.querySelector('#rbList').addEventListener('click', (e) => { const r = e.target.closest('.tg-row'); if (!r || e.target.tagName !== 'BUTTON') return; const l = rbList(); l.splice(+r.dataset.j, 1); rbSave(l); paint(); try { deckRelatedFetch(activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:786', err); } });
    bd.querySelector('#rbVids').addEventListener('click', (e) => {
      const r = e.target.closest('.tg-row');
      if (!r || e.target.tagName !== 'BUTTON') return;
      try {
        if (typeof deckBlocked === 'function') {
          const bl = deckBlocked();
          bl.videos.splice(+r.dataset.j, 1);
          if (typeof deckBlockedSave === 'function') deckBlockedSave(bl);
          else { try { localStorage.setItem('deck_blocked_v1', JSON.stringify(bl)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:795', err); } }
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:797', err); }
      paint();
      try { deckRelatedFetch(activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:799', err); }
    });
    bd.querySelector('#rbClear').addEventListener('click', () => {
      rbSave([]);
      try {
        if (typeof deckBlocked === 'function') {
          const bl = deckBlocked();
          bl.videos = [];
          if (typeof deckBlockedSave === 'function') deckBlockedSave(bl);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:809', e); }
      paint(); try { deckRelatedFetch(activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('62-discovery:810', err); }
    });
    bd.querySelector('#rbClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  (function() {
    const head = document.querySelector('#relatedPanel .q-head');
    if (!head || document.getElementById('relFold')) return;
    const fold = document.createElement('button');
    fold.type = 'button'; fold.id = 'relFold'; fold.className = 'library-toggle icon-btn'; fold.title = 'Fold / unfold the list (remembered)';
    const mgr = document.createElement('button');
    mgr.type = 'button'; mgr.id = 'relBlockMgr'; mgr.className = 'library-toggle icon-btn'; mgr.innerHTML = deckIcon('ban'); mgr.title = 'Channels you never want suggested'; mgr.setAttribute('aria-label', mgr.title);
    const close = document.getElementById('relatedClose');
    head.insertBefore(mgr, close); head.insertBefore(fold, mgr);
    const apply = () => { const folded = dcGet('deck_related_fold', '0') === '1'; document.getElementById('relatedPanel').classList.toggle('rel-folded', folded); fold.innerHTML = deckIcon(folded ? 'chevRight' : 'chevDown'); };
    fold.addEventListener('click', () => { dcPut('deck_related_fold', dcGet('deck_related_fold', '0') === '1' ? '0' : '1'); apply(); });
    mgr.addEventListener('click', () => rbOpen());
    apply();
    const panel = document.getElementById('relatedPanel');
    new MutationObserver(() => dcPut('deck_related_open', panel.style.display === 'none' ? '0' : '1')).observe(panel, { attributes: true, attributeFilter: ['style'] });
    if (dcGet('deck_related_open', '0') === '1') setTimeout(() => { const b = document.getElementById('relatedBtn'); if (b && panel.style.display === 'none') b.click(); }, 1800);
  })();

  // ——— Menu, palette, Settings ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#catBtn')) {
        [['catBtn', 'Browse live by category…', () => catOpen()], ['wallBtn2', 'Live wall: tile every live follow', () => dcLiveWall(false)]].forEach(([id, t, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b); });
      }
      [
        { label: 'Browse live by category (Twitch categories, YouTube topics)…', run: () => catOpen(), hay: 'category game browse topic live grid multiselect' },
        { label: 'Live wall: tile every live followed channel', run: () => dcLiveWall(false), hay: 'wall grid live follows tile' },
        { label: 'Up Next: channels you never want suggested…', run: () => rbOpen(), hay: 'block related suggest never channel' },
        { label: 'Channel previews on hover: on / off', run: () => { dcPut('deck_chan_preview', dcGet('deck_chan_preview', '1') === '1' ? '0' : '1'); errorLine.textContent = 'Channel previews ' + (dcGet('deck_chan_preview', '1') === '1' ? 'on' : 'off') + '.'; }, hay: 'hover preview channel card' }
      ].forEach(x => deckPaletteExtra.push(x));
      if (!DECK_SC.defs.some(x => x.id === 'browse-categories')) DECK_SC.defs.push({ id: 'browse-categories', label: 'Browse live by category', def: '' }, { id: 'live-wall', label: 'Live wall (tile live follows)', def: '' });
      deckRebuildShortcutIndex();
      const __runDc = deckRunAction;
      deckRunAction = function(id) { if (id === 'browse-categories') { catOpen(); return true; } if (id === 'live-wall') { dcLiveWall(false); return true; } return __runDc.apply(this, arguments); };
      const cb = document.getElementById('setChanPreview');
      if (cb) { cb.checked = dcGet('deck_chan_preview', '1') === '1'; cb.addEventListener('change', () => dcPut('deck_chan_preview', cb.checked ? '1' : '0')); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:852', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      gsScope: (s) => { if (s) DC.scope = s; return DC.scope; }, gsParse: (q) => gsParse(q),
      catOpen: () => { catOpen(); return true; }, liveWall: (auto) => dcLiveWall(!!auto),
      openGrid: (urls) => dcOpenGrid(urls, 'Test wall:'),
      relBlock: () => rbList(), relBlockAdd: (key, label) => { const l = rbList(); l.push({ key, label, at: Date.now() }); rbSave(l); },
      relItems: () => (deckRelItems || []).filter(i => !i.info).map(i => ({ title: i.title, url: i.url, sub: i.sub })),
      relSet: (items) => { deckRelItems = items; renderRelated(); },
      vb3: () => ({ mode: VB3.mode, quick: VB3.quick, sel: VB3.sel.size }),
      vbOpen: (o) => { deckVodBrowserOpen(o); return true; }, watchLog: (u, t, d, l) => { deckWatchLog(u, t, d, l); return true; },
      liveMetaSet: (u, m) => { liveStatus[u] = 'on'; liveMeta[u] = Object.assign({}, liveMeta[u], m); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('62-discovery:866', e); }
