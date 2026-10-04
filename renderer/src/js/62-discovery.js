  // ═══ Discovery ═══
  //   • Global search (Ctrl+K): channels · videos · VODs · library · settings · commands
  //   • Live wall: tile every live followed channel (opt-in at launch)
  //   • Browse by category: Twitch categories + YouTube topics → live list → multi-select → grid
  //   • VOD browser v3: progress rings, unwatched-under-20-min, hover preview, batch queue
  //   • Related sidebar: remembers open / folded; "never suggest this channel"
  //   • Channel preview on hover: banner, subscribers, latest uploads, live status
  const DC = { scope: 'all', remote: {}, sel: new Map() };
  const dcGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const dcPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) {} };
  const dcCompact = (n) => { try { return deckCompactViewers(n); } catch (e) { return String(n); } };
  const dcAgo = (ts) => { try { return deckAgo(ts); } catch (e) { return ''; } };

  // ——— Grid opening (shared) ———
  function dcOpenGrid(urls, note) {
    urls = urls.filter((u, i) => u && urls.indexOf(u) === i);
    if (!urls.length) return 0;
    const n = urls.length;
    layoutCount = n >= 7 ? 9 : n >= 5 ? 6 : n >= 3 ? 4 : n >= 2 ? 2 : 1;   // the smallest grid that holds them all
    try { layoutAutoFit = false; } catch (e) {}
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
      try { deckPanelRemote({ type: 'queue-add-many', items: overItems }); } catch (e) {}
      try { deckSecondarySay('Sent ' + over + ' more to the main queue.'); } catch (e) {}
    }
    else if (over) { saveQueue(); renderQueue(); document.body.classList.remove('queue-hidden'); }
    errorLine.textContent = (note || 'Opened') + ' ' + Math.min(layoutCount, n) + ' stream' + (Math.min(layoutCount, n) === 1 ? '' : 's') + (over ? ' · queued ' + over + ' more' : '') + '.';
    return n;
  }
  function dcItemOf(u) { return DC.sel.get(u) || null; }

  // ——— Live wall ———
  async function dcLiveWall(auto) {
    if (!window.__dcNoRefresh) { try { await Promise.race([refreshLiveBadges(), new Promise(r => setTimeout(r, 10000))]); } catch (e) {} }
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
        if (slots.some(Boolean) && dcGet('deck_live_wall_force', '0') !== '1') return;
        await dcLiveWall(true);
      }, 4500);
    }
  })();

  // ═══ Global search ═══
  const GS_SECS = [['channels', 'Channels'], ['videos', 'Videos'], ['vods', 'VODs'], ['library', 'Library'], ['settings', 'Settings'], ['commands', 'Commands']];
  const GS_LIM = { channels: 6, videos: 5, vods: 4, library: 5, settings: 3, commands: 6 };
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
    return { scope: DC.scope, q };
  }
  let gsTimer = 0, gsSeq = 0;
  function gsFetch(q) {
    q = q.trim();
    if (q.length < 3 || /^https?:/i.test(q) || !window.deck) return;
    const key = q.toLowerCase();
    if (DC.remote[key]) return;
    clearTimeout(gsTimer);
    gsTimer = setTimeout(async () => {
      const seq = ++gsSeq;
      DC.remote[key] = { pending: true, videos: [], channels: [], vods: [] };
      const R = DC.remote[key];
      const jobs = [];
      if (window.deck.gsYtSearch) jobs.push(window.deck.gsYtSearch({ q }).then(r => { if (r && r.ok) R.videos = (r.items || []).slice(0, 6); }).catch(() => {}));
      if (window.deck.twBrowse) jobs.push(window.deck.twBrowse({ op: 'streams', q }).then(r => { if (r && r.ok) R.streams = r.streams || []; }).catch(() => {}));
      await Promise.all(jobs);
      try { if (palette.classList.contains('open') && gsParse(paletteInput.value).q.trim().toLowerCase() === key && typeof deckPaletteRefreshSoon === 'function') deckPaletteRefreshSoon(paletteInput.value); } catch (e) {}
      // The best channel match's latest uploads / VODs.
      try {
        const cands = await deckChannelSearchAll(q);
        const top = (cands || []).find(c => c.platform !== 'youtube') || (cands || [])[0];
        if (top && window.deck.chanPreview) {
          const pr = await window.deck.chanPreview({ platform: top.platform, ref: top.channel });
          if (pr && pr.ok) R.vods = (pr.latest || []).map(v => ({ title: v.title, url: v.url, thumb: v.thumb, sub: pr.name + ' · ' + (v.dur ? fmtTime(v.dur) : '') + (v.ts ? ' · ' + dcAgo(v.ts) : '') }));
        }
      } catch (e) {}
      R.pending = false;
      try { if ((palette.classList.contains('open') && paletteInput.value.trim().toLowerCase() === key || gsParse(paletteInput.value).q.trim().toLowerCase() === key) && typeof deckPaletteRefreshSoon === 'function') deckPaletteRefreshSoon(paletteInput.value); } catch (e) {}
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
      if (qq) gsFetch(qq);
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
        } catch (e) {}
      }
      // If the fuzzy list is filtered for the un-prefixed text, prefix filters still apply.
      const R = qq ? DC.remote[qq.toLowerCase()] : null;
      if (R) {
        (R.streams || []).slice(0, 3).forEach(s => secs.channels.push({ label: 'Watch live: ' + s.name + ' — ' + String(s.title).slice(0, 50) + ' (' + dcCompact(s.viewers) + ')', run: () => loadUrl(s.url, activeSlot), icon: 'plat:twitch', thumb: s.thumb, __gs: 'channels' }));
        (R.videos || []).forEach(v => secs.videos.push({ label: v.title + ' — ' + v.channel + (v.live ? ' · LIVE' : v.dur ? ' · ' + fmtTime(v.dur) : ''), run: () => loadUrl(v.url, activeSlot), icon: 'plat:youtube', thumb: v.thumb, url: v.url, __gs: 'videos', sub: (v.viewsText || '') + (v.ago ? ' · ' + v.ago : '') }));
        (R.vods || []).forEach(v => secs.vods.push({ label: v.title + ' — ' + v.sub, run: () => loadUrl(v.url, activeSlot), thumb: v.thumb, url: v.url, __gs: 'vods' }));
      }
      // Watched / resume VODs that match.
      if (qq) {
        try {
          const rm = loadResumeMap();
          Object.keys(rm).forEach((k) => { const e = rm[k]; const u = /^https?:/.test(k) ? k : (e && e.u); if (u && e.label && e.label.toLowerCase().indexOf(qq.toLowerCase()) >= 0 && !/^https:\/\/(www\.)?twitch\.tv\/[^/]+$/.test(u)) secs.vods.push({ label: 'Continue: ' + e.label, run: () => loadUrl(u, activeSlot), url: u, __gs: 'vods' }); });
        } catch (e) {}
      }
      // Channel-search rows keep the search's relevance order (best match
      // first across platforms) instead of the fuzzy label-length order.
      ['channels', 'vods'].forEach((k) => {
        const rk = (it) => (it && typeof it.__rank === 'number') ? it.__rank : 1e6;
        if (secs[k].some(it => typeof it.__rank === 'number')) secs[k] = secs[k].map((it, i) => ({ it, i })).sort((a, b) => (rk(a.it) - rk(b.it)) || (a.i - b.i)).map(x => x.it);
      });
      const ordered = [], headers = {};
      const scope = ps.scope;
      GS_SECS.forEach(([k, name]) => {
        if (scope !== 'all' && scope !== k) return;
        const list = secs[k].filter((it, i, a) => a.findIndex(x => x.label === it.label) === i).slice(0, scope === 'all' ? GS_LIM[k] : 16);
        if (!list.length) return;
        headers[ordered.length] = name + (scope === 'all' && secs[k].length > list.length ? ' · ' + secs[k].length : '');
        list.forEach(it => ordered.push(it));
      });
      // A scoped search (> @ ? v: or a chip) never leaks a row from another section.
      if (first && scope !== 'all' && gsSec(first) !== scope && !/^Play http/.test(String(first.label))) first = null;
      if (first) { ordered.unshift(first); const h2 = {}; Object.keys(headers).forEach(i => { h2[+i + 1] = headers[i]; }); Object.keys(h2).forEach(i => { headers[i] = h2[i]; }); Object.keys(headers).forEach(i => { if (!h2[i]) delete headers[i]; }); }
      const searching = qq.length >= 3 && R && R.pending && (scope === 'all' || scope === 'videos' || scope === 'vods' || scope === 'channels');
      let gsKeep = null;
      try { const cur = paletteItems[paletteIndex]; gsKeep = cur && cur.label; } catch (e) {}
      paletteItems = ordered;
      paletteIndex = 0;
      if (gsKeep) {
        try { const at = ordered.findIndex(it => it && it.label === gsKeep); if (at >= 0) paletteIndex = at; } catch (e) {}
      }
      paletteList.innerHTML = '';
      ordered.forEach((it, idx) => {
        if (headers[idx]) { const h = document.createElement('div'); h.className = 'pal-sec'; h.textContent = headers[idx]; paletteList.appendChild(h); }
        const div = document.createElement('div');
        div.className = 'palette-item' + (idx === 0 ? ' active' : '');
        div.textContent = it.label;
        if (it.thumb) { div.classList.add('has-thumb'); div.insertAdjacentHTML('afterbegin', '<img class="pal-th' + (it.__ch ? ' pal-av' : '') + '" loading="lazy" alt="" src="' + escHtml(it.thumb) + '" onerror="this.remove()">'); }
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
      } catch (e) {}
      gsChips(secs, scope);
    } catch (e) {}
    return r;
  };
  function gsChips(secs, scope) {
    let bar = document.getElementById('palScopes');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'palScopes';
      bar.className = 'pal-scopes';
      if (paletteInput && paletteInput.parentElement) paletteInput.insertAdjacentElement('afterend', bar);
      bar.addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; DC.scope = b.dataset.s; buildPaletteItems(paletteInput.value); try { paletteInput.focus(); } catch (err) {} });
    }
    const cur = scope || DC.scope;
    const html = [['all', 'All']].concat(GS_SECS).map(([k, n]) => '<button type="button" data-s="' + k + '" class="' + (cur === k ? 'on' : '') + '">' + n + (secs && secs[k] && secs[k].length ? '<em>' + secs[k].length + '</em>' : '') + '</button>').join('') + '<span class="pal-hint">Tab: next section · &gt; commands · @ channels · ? settings</span>';
    if (bar._h !== html) { bar._h = html; bar.innerHTML = html; }
  }
  if (paletteInput) {
    paletteInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const order = ['all'].concat(GS_SECS.map(s => s[0]));
      const at = order.indexOf(DC.scope);
      DC.scope = order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length];
      buildPaletteItems(paletteInput.value);
    }, true);
  }
  const __openPalGs = openPalette;
  openPalette = function() { DC.scope = 'all'; return __openPalGs.apply(this, arguments); };

  // ═══ Browse by category ═══
  const CAT = { tab: 'twitch', game: null, list: [], busy: false };
  const YT_TOPICS = ['Gaming', 'Music', 'News', 'Sports', 'Podcast', 'Just chatting', 'Tech', 'Cooking', 'Chess', 'Study', 'Space', 'Art'];
  function catOpen() {
    const bd = msModal('catModal', '<h2>Browse live by category</h2>' +
      '<div class="cat-top"><span class="cp-modes"><button type="button" class="cp-chip on" data-t="twitch" style="--pc:#9147ff">Twitch</button><button type="button" class="cp-chip" data-t="youtube" style="--pc:#ff3d3d">YouTube</button></span>' +
      '<input type="search" id="catQ" placeholder="Search a category or topic…" autocomplete="off"></div>' +
      '<div class="cat-topics" id="catTopics"></div><div class="cat-crumb" id="catCrumb"></div>' +
      '<div class="cat-grid" id="catGrid"></div>' +
      '<div class="actions"><span class="hint" id="catSel" style="margin:0;flex:1"></span><button type="button" id="catClear">Clear</button><button type="button" id="catQueue">Queue selected</button><button type="button" id="catOpenGrid" class="primary">Open selected in a grid</button><button type="button" id="catClose">Close</button></div>', 'ms-modal cat-modal');
    const $ = (id) => bd.querySelector('#' + id);
    const paintSel = () => { const n = DC.sel.size; $('catSel').textContent = n ? n + ' selected — ' + (n > 9 ? '9 fit the grid, the rest queue' : 'grid of ' + (n >= 7 ? 9 : n >= 5 ? 6 : n >= 3 ? 4 : n)) : 'Click streams to select several, then open them together.'; $('catOpenGrid').disabled = !n; $('catQueue').disabled = !n; $('catClear').disabled = !n; };
    // Empty fetch / error: say so and offer a retry instead of a blank grid.
    const failBox = (msg, retry) => { const g = $('catGrid'); g.innerHTML = '<div class="ms-empty cat-fail"><span></span><button type="button" class="primary">Retry</button></div>'; g.querySelector('.cat-fail span').textContent = msg; g.querySelector('.cat-fail button').addEventListener('click', retry); };
    const streamCard = (s) => '<div class="cat-card' + (DC.sel.has(s.url) ? ' on' : '') + '" data-u="' + escHtml(s.url) + '"><div class="cat-th"><img loading="lazy" alt="" src="' + escHtml(s.thumb || '') + '" onerror="this.remove()"><span class="cat-v">' + (s.viewers != null ? dcCompact(s.viewers) + (s.live === false ? '' : ' watching') : '') + '</span><i class="cat-ck">✓</i></div><div class="cat-m"><b></b><span></span></div></div>';
    const fillCards = (arr) => {
      const g = $('catGrid');
      g.innerHTML = arr.map(streamCard).join('') || '<div class="ms-empty">Nothing live here right now.</div>';
      g.querySelectorAll('.cat-card').forEach((el, j) => { el.querySelector('b').textContent = arr[j].title; el.querySelector('span:last-child').textContent = (arr[j].name || arr[j].channel || '') + (arr[j].game ? ' · ' + arr[j].game : ''); el._it = arr[j]; });
      CAT.list = arr;
    };
    const showGames = async () => {
      CAT.game = null; $('catCrumb').textContent = '';
      $('catGrid').innerHTML = '<div class="ms-empty">Loading…</div>';
      const q = $('catQ').value.trim();
      let games = [], chans = [];
      if (q) { const r = await window.deck.twBrowse({ op: 'search', q }); games = (r && r.games) || []; chans = (r && r.channels) || []; }
      else { const r = await window.deck.twBrowse({ op: 'games', first: 36 }); games = ((r && r.games) || []).map(g => ({ name: g.name, title: g.title, viewers: g.viewers, art: g.art })); }
      if (!q && !games.length) { failBox('Couldn\u2019t load live categories — check your connection.', showGames); return; }
      $('catGrid').innerHTML = games.map(g => '<div class="cat-game" data-g="' + escHtml(g.name) + '"><img loading="lazy" alt="" src="' + escHtml(g.art || '') + '"><b></b><em>' + dcCompact(g.viewers || 0) + ' watching</em></div>').join('') + chans.map(c => '<div class="cat-game cat-chan" data-c="' + escHtml(c.login) + '"><img loading="lazy" alt="" src="' + escHtml(c.avatar || '') + '"><b></b><em>' + (c.live ? '● live' : 'offline') + '</em></div>').join('') || '<div class="ms-empty">Nothing found.</div>';
      $('catGrid').querySelectorAll('.cat-game').forEach((el, j) => { const src = j < games.length ? games[j].title : chans[j - games.length].name; el.querySelector('b').textContent = src; });
    };
    const showGame = async (name) => {
      CAT.game = name;
      $('catCrumb').innerHTML = '<button type="button" id="catBack">‹ Categories</button> <b></b>';
      $('catCrumb').querySelector('b').textContent = name;
      $('catBack').addEventListener('click', showGames);
      $('catGrid').innerHTML = '<div class="ms-empty">Loading…</div>';
      const r = await window.deck.twBrowse({ op: 'game', name, first: 30 });
      if (!r || !r.ok) { failBox((r && r.error) || 'Couldn\u2019t load that category — check your connection.', () => showGame(name)); return; }
      fillCards(r.streams.map(s => Object.assign({ live: true }, s)));
    };
    const showYt = async (topic) => {
      $('catTopics').innerHTML = YT_TOPICS.map(t => '<button type="button" class="cp-chip' + (topic === t ? ' on' : '') + '" data-tp="' + escHtml(t) + '">' + escHtml(t) + '</button>').join('');
      $('catCrumb').textContent = topic ? 'Live now: ' + topic : '';
      $('catGrid').innerHTML = '<div class="ms-empty">Loading…</div>';
      const r = await window.deck.gsYtSearch({ q: topic || 'live', live: true });
      if (!r || !r.ok) { failBox((r && r.error) || 'YouTube didn\u2019t answer — check your connection.', () => showYt(topic)); return; }
      fillCards(r.items.map(v => ({ url: v.url, title: v.title, viewers: v.views, thumb: v.thumb, channel: v.channel, live: true })));
    };
    const setTab = (t) => {
      CAT.tab = t;
      bd.querySelectorAll('.cat-top .cp-chip').forEach(b => b.classList.toggle('on', b.dataset.t === t));
      $('catTopics').innerHTML = ''; $('catQ').value = '';
      if (t === 'twitch') showGames(); else showYt('Gaming');
    };
    bd.querySelector('.cat-top').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) setTab(b.dataset.t); });
    $('catTopics').addEventListener('click', (e) => { const b = e.target.closest('[data-tp]'); if (b) { $('catQ').value = ''; showYt(b.dataset.tp); } });
    let qt = 0;
    $('catQ').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { const q = $('catQ').value.trim(); if (CAT.tab === 'twitch') showGames(); else showYt(q || 'Gaming'); }, 400); });
    $('catGrid').addEventListener('click', (e) => {
      const g = e.target.closest('.cat-game');
      if (g) { if (g.dataset.g) showGame(g.dataset.g); else if (g.dataset.c) { const url = 'https://www.twitch.tv/' + g.dataset.c; if (DC.sel.has(url)) DC.sel.delete(url); else DC.sel.set(url, { url, title: g.querySelector('b').textContent }); g.classList.toggle('on', DC.sel.has(url)); paintSel(); } return; }
      const c = e.target.closest('.cat-card');
      if (!c) return;
      const it = c._it;
      if (DC.sel.has(it.url)) DC.sel.delete(it.url); else DC.sel.set(it.url, it);
      c.classList.toggle('on', DC.sel.has(it.url));
      paintSel();
    });
    $('catGrid').addEventListener('dblclick', (e) => { const c = e.target.closest('.cat-card'); if (c) { bd.remove(); loadUrl(c._it.url, activeSlot); } });
    $('catClear').addEventListener('click', () => { DC.sel.clear(); bd.querySelectorAll('.cat-card.on, .cat-game.on').forEach(x => x.classList.remove('on')); paintSel(); });
    $('catQueue').addEventListener('click', () => {
      // Detached windows don't own the queue: forward, main applies.
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
        const items = [];
        DC.sel.forEach((it, u) => { items.push({ url: u, label: it.title || u }); });
        try { deckPanelRemote({ type: 'queue-add-many', items }); } catch (e) {}
        try { deckSecondarySay('Sent ' + items.length + ' streams to the main queue.'); } catch (e) {}
        return;
      }
      let n = 0; DC.sel.forEach((it, u) => { if (!ytQueue.some(q => q.url === u)) { ytQueue.push({ url: u, label: it.title || u, id: (parseUrl(u) || {}).id }); n++; } }); saveQueue(); renderQueue(); document.body.classList.remove('queue-hidden'); errorLine.textContent = 'Queued ' + n + ' stream' + (n === 1 ? '' : 's') + '.'; });
    $('catOpenGrid').addEventListener('click', () => { const urls = Array.from(DC.sel.keys()); bd.remove(); dcOpenGrid(urls, 'Category wall:'); DC.sel.clear(); });
    $('catClose').addEventListener('click', () => bd.remove());
    paintSel();
    showGames();
    return bd;
  }

  // ═══ VOD browser v3 ═══
  const VB3 = { sel: new Set(), mode: false, quick: false };
  const __vbVisible = vbVisible;
  vbVisible = function() {
    let list = __vbVisible.apply(this, arguments);
    if (VB3.quick) list = list.filter(v => v.dur && v.dur < 1200 && !deckIsWatched(v.url));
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
        tools.querySelector('.vb3-quick').addEventListener('change', (e) => { VB3.quick = e.target.checked; rerender(); });
        tools.querySelector('.vb3-mode').addEventListener('change', (e) => { VB3.mode = e.target.checked; tools.querySelector('.vb3-acts').hidden = !VB3.mode; if (!VB3.mode) VB3.sel.clear(); vbRender(); });
        tools.querySelector('.vb3-all').addEventListener('click', () => { vbVisible().slice(deckVB.page * VB_PAGE, (deckVB.page + 1) * VB_PAGE).forEach(v => VB3.sel.add(v.url)); vbRender(); });
        tools.querySelector('.vb3-clear').addEventListener('click', () => { VB3.sel.clear(); vbRender(); });
        tools.querySelector('.vb3-q').addEventListener('click', () => {
          const items = vbVisible().filter(v => VB3.sel.has(v.url)).concat(deckVB.items.filter(v => VB3.sel.has(v.url) && vbVisible().indexOf(v) < 0));
          const res = items.map(v => deckQueueAddItem(v.url, v.title));
          deckQueueReport(res, '');
          VB3.sel.clear(); vbRender();
        });
      }
    } catch (e) {}
    return el;
  };
  const RING = (pct, done) => {
    const r = 9, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(1, pct / 100)));
    return '<svg class="vb-ring' + (done ? ' done' : '') + '" viewBox="0 0 24 24"><circle cx="12" cy="12" r="' + r + '" class="bg"/><circle cx="12" cy="12" r="' + r + '" class="fg" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 12 12)"/>' + (done ? '<path d="M8 12.5l3 3 5-6" class="ck"/>' : '') + '</svg>';
  };
  const __vbCard = vbCard;
  vbCard = function(v) {
    const card = __vbCard.apply(this, arguments);
    try {
      const th = card.querySelector('.vb-thumb');
      const w = deckWatchInfo(v.url);
      if (th && w && (w.done || (w.pct != null && w.pct > 0))) { th.insertAdjacentHTML('beforeend', RING(w.done ? 100 : w.pct, w.done)); const rg = th.querySelector('.vb-ring'); rg.setAttribute('title', w.done ? 'Watched' : w.pct + '% watched'); }
      if (VB3.mode) {
        card.classList.add('vb3-sel-mode');
        card.classList.toggle('vb3-on', VB3.sel.has(v.url));
        th.insertAdjacentHTML('beforeend', '<i class="vb3-ck">✓</i>');
        card.addEventListener('click', (e) => {
          if (e.target.closest('.vb-ch')) return;
          e.stopImmediatePropagation(); e.preventDefault();
          if (VB3.sel.has(v.url)) VB3.sel.delete(v.url); else VB3.sel.add(v.url);
          card.classList.toggle('vb3-on', VB3.sel.has(v.url));
          const b = deckVB.el.querySelector('.vb3-q b'); if (b) b.textContent = String(VB3.sel.size);
        }, true);
      }
      // Hover preview: frames of the video cycle through the thumbnail.
      const frames = vbPreviewFrames(v);
      if (frames.length && th) {
        let tm = 0, at = 0, img = th.querySelector('img');
        card.addEventListener('mouseenter', () => {
          tm = setTimeout(() => {
            frames.forEach(f => { const i = new Image(); i.src = f; });
            th.classList.add('vb-prev');
            const tick = () => { at = (at + 1) % (frames.length + 1); if (img) img.src = at === 0 ? v.thumb : frames[at - 1]; tm = setTimeout(tick, 650); };
            tick();
          }, 380);
        });
        const stop = () => { clearTimeout(tm); th.classList.remove('vb-prev'); at = 0; if (img && v.thumb) img.src = v.thumb; };
        card.addEventListener('mouseleave', stop);
        img && img.addEventListener('error', () => { clearTimeout(tm); });
      }
    } catch (e) {}
    return card;
  };
  function vbPreviewFrames(v) {
    try {
      const id = (/[?&]v=([\w-]{11})/.exec(v.url) || [])[1];
      if (id) return ['mq1', 'mq2', 'mq3'].map(n => 'https://i.ytimg.com/vi/' + id + '/' + n + '.jpg');
      if (/thumb\/thumb\d+-/.test(String(v.thumb || ''))) return [3, 6, 9].map(n => String(v.thumb).replace(/thumb\/thumb\d+-/, 'thumb/thumb' + n + '-'));
    } catch (e) {}
    return [];
  }
  const __vbRenderDc = vbRender;
  vbRender = function() {
    const r = __vbRenderDc.apply(this, arguments);
    try {
      const el = deckVB.el;
      if (el) { const q = el.querySelector('.vb3-quick'); if (q) q.checked = VB3.quick; const b = el.querySelector('.vb3-q b'); if (b) b.textContent = String(VB3.sel.size); const a = el.querySelector('.vb3-acts'); if (a) a.hidden = !VB3.mode; const m = el.querySelector('.vb3-mode'); if (m) m.checked = VB3.mode; }
    } catch (e) {}
    return r;
  };

  // ═══ Related sidebar: remember open / folded, per-channel blocklist ═══
  const RB_KEY = 'deck_rel_block_v1';
  function rbList() { try { return JSON.parse(dcGet(RB_KEY, '[]')) || []; } catch (e) { return []; } }
  function rbSave(l) { dcPut(RB_KEY, JSON.stringify(l.slice(0, 300))); }
  function rbKeyOf(it) {
    const out = [];
    const ch = String(it.channel || (String(it.sub || '').split(' · ')[0]) || '').trim().toLowerCase();
    if (ch && !/^(same channel|from your library|channel you watch|youtube|twitch|kick)$/.test(ch)) out.push('name:' + ch);
    try { const c = deckChannelOf(it.url); if (c && c.channel) out.push(c.platform + ':' + String(c.channel).toLowerCase().replace(/^@/, '')); } catch (e) {}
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
    try { if (it && it.url && !it.info && rbBlocked(it)) return false; } catch (e) {}
    return true;
  };
  const __renderRelDc = renderRelated;
  renderRelated = function() {
    const r = __renderRelDc.apply(this, arguments);
    try {
      const list = document.getElementById('relatedList');
      if (list && Array.isArray(deckRelItems)) {
        const items = deckRelItems.filter(it => !it.info);
        list.querySelectorAll('.rel-item').forEach((row, j) => {
          const it = items[j];
          if (!it || row.querySelector('.rel-block')) return;
          const keys = rbKeyOf(it);
          if (!keys.length) return;
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'rel-block'; b.textContent = '⊘';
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
          row.appendChild(b);
        });
        const nb = rbList().length;
        const mg = document.getElementById('relBlockMgr');
        if (mg) mg.textContent = nb ? '⊘ ' + nb : '⊘';
      }
    } catch (e) {}
    return r;
  };
  function rbOpen() {
    const bd = msModal('rbModal', '<h2>Never suggested</h2><p class="hint">Channels hidden from Up Next / Related. Click × to allow one again.</p><div class="ev-list" id="rbList"></div><div class="actions"><button type="button" id="rbClear">Allow all</button><button type="button" class="primary" id="rbClose">Done</button></div>', 'ms-modal');
    const paint = () => { const l = rbList(); bd.querySelector('#rbList').innerHTML = l.length ? l.map((b, j) => '<div class="tg-row" data-j="' + j + '"><b></b><em>' + escHtml(b.key.split(':')[0]) + '</em><span class="tg-sp"></span><button type="button">×</button></div>').join('') : '<div class="ms-empty">Nobody is blocked.</div>'; bd.querySelectorAll('.tg-row b').forEach((x, j) => { x.textContent = l[j].label; }); };
    paint();
    bd.querySelector('#rbList').addEventListener('click', (e) => { const r = e.target.closest('.tg-row'); if (!r || e.target.tagName !== 'BUTTON') return; const l = rbList(); l.splice(+r.dataset.j, 1); rbSave(l); paint(); try { deckRelatedFetch(activeSlot); } catch (err) {} });
    bd.querySelector('#rbClear').addEventListener('click', () => { rbSave([]); paint(); try { deckRelatedFetch(activeSlot); } catch (err) {} });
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
    } catch (e) {}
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
  } catch (e) {}
