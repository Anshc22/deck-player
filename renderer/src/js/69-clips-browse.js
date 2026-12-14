  // ═══ Clips browser ═══
  // Top Twitch clips of the week (day/month too) per followed channel —
  // key-free via tw-clips. Favorite channels as tabs, multiselect like the
  // category wall: open in a grid or queue. Clips play in slots natively
  // (twitch-clip embeds).
  const CB = { chan: null, selChans: null, period: 'week', items: [], sel: new Set(), busy: false };
  const clipChannelRange = window.DeckRangeSelection.create();
  try { CB.sort = localStorage.getItem('deck_cb_sort') || 'views'; } catch (e) { CB.sort = 'views'; }
  CB.q = ''; CB.game = ''; CB.mp4 = {};
  // Friendly display name: favorites often carry raw URLs ("twitch.tv/necros")
  // as labels — strip URL wrappers so chips show a name, never a link.
  function cbCleanName(raw, login) {
    let n = String(raw || '').trim();
    n = n.replace(/^(Twitch|YouTube|Kick)\s*[·\-:]\s*/i, '');
    n = n.replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '').replace(/^www\.twitch\.tv\//i, '').replace(/^twitch\.tv\//i, '');
    n = n.replace(/^@+/, '').split('/')[0].trim();
    if (!n || /[\/\\]/.test(n) || /\.(com|tv|net)\b/i.test(n) || /^www\./i.test(n) || n.length > 28) return login;
    return n;
  }
  // Multi-select state: null = All channels. Otherwise an array of logins.
  function cbAllLogins() { try { return cbChannels().map(c => c.login); } catch (e) { return []; } }
  function cbIsAll() { return !CB.selChans || !CB.selChans.length; }
  function cbActiveLogins() {
    if (cbIsAll()) return cbAllLogins();
    return CB.selChans.slice();
  }
  function cbToggleChan(login) {
    login = String(login || '').toLowerCase();
    if (!login) return;
    const all = cbAllLogins();
    if (!all.length) return;
    // From All → start a solo selection; otherwise toggle in place.
    let cur = cbIsAll() ? [] : CB.selChans.slice();
    // All-chip solo edge: clicking the only selected channel returns to All.
    if (cbIsAll()) cur = [login];
    else if (cur.indexOf(login) >= 0) cur = cur.filter(x => x !== login);
    else cur.push(login);
    if (!cur.length || cur.length >= all.length) { CB.selChans = null; CB.chan = null; }
    else { CB.selChans = cur; CB.chan = cur[0]; }
    CB.sel.clear();
  }
  function cbFiltered() {
    const q = CB.q.trim().toLowerCase();
    let list = CB.items.filter(v => {
      if (CB.game && (v.game || '') !== CB.game) return false;
      if (!q) return true;
      return ((v.title || '') + ' ' + (v.game || '') + ' ' + (v.channel || '')).toLowerCase().indexOf(q) >= 0;
    });
    const by = {
      views: (a, b) => (b.views || 0) - (a.views || 0),
      newest: (a, b) => (b.ts || 0) - (a.ts || 0),
      shortest: (a, b) => (a.dur || 0) - (b.dur || 0),
      longest: (a, b) => (b.dur || 0) - (a.dur || 0),
      az: (a, b) => String(a.title || '').localeCompare(String(b.title || ''))
    }[CB.sort] || ((a, b) => (b.views || 0) - (a.views || 0));
    return list.sort(by);
  }
  function cbChannels() {
    const out = [];
    try {
      (favorites || []).forEach(f => {
        let p = null;
        try { p = parseUrl(f.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:63', e); }
        if (p && p.kind === 'twitch' && p.channel && !out.some(x => x.login === p.channel.toLowerCase())) {
          const login = p.channel.toLowerCase();
          out.push({ login, name: cbCleanName(f.label || p.channel, login) });
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:69', e); }
    out.sort((a, b) => String(a.name || a.login).localeCompare(String(b.name || b.login), undefined, { sensitivity: 'base' }));
    return out;
  }
  // Channel avatars for the filter chips (profile icons, never URLs).
  // Helix → key-free public reader → cached value; chips repaint when it lands.
  function cbWireAvatars(root) {
    try {
      root.querySelectorAll('img.cb-av').forEach((img) => {
        const login = String(img.dataset.login || '').toLowerCase();
        if (!login) return;
        (async () => {
          let url = null;
          try { if (typeof avatarCacheGet === 'function') url = avatarCacheGet('https://www.twitch.tv/' + login); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:82', e); }
          if (!url) { try { if (typeof fetchTwitchAvatar === 'function') url = await fetchTwitchAvatar(login); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:83', e); } }
          if (!url) { try { if (window.deck && window.deck.twitchPublic) { const r = await window.deck.twitchPublic({ op: 'user', login }); if (r && r.ok && r.avatar) url = r.avatar; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:84', e); } }
          try {
            if (url && typeof deckAvatarImgSet === 'function') deckAvatarImgSet(img, url);
            else if (url) { img.src = url; img.style.display = 'block'; }
            else img.style.display = 'none';
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:89', e); }
        })();
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:92', e); }
  }
  function cbCompact(n) { try { return deckCompactViewers(n); } catch (e) { return String(n); } }
  async function cbLoad() {
    if (CB.busy || !window.deck || !window.deck.twClips) return;
    const chans = cbChannels();
    if (!chans.length) return;
    // Multi-select: merge clips from every ticked channel (All = everyone).
    let wanted = cbIsAll() ? chans.map(c => c.login) : CB.selChans.slice();
    wanted = wanted.filter(l => chans.some(c => c.login === l));
    if (!wanted.length) { CB.selChans = null; wanted = chans.map(c => c.login); }
    CB.busy = true;
    cbPaint();
    try {
      const merged = [];
      let firstErr = null;
      for (let i = 0; i < wanted.length; i += 4) {
        const chunk = wanted.slice(i, i + 4);
        const res = await Promise.all(chunk.map(login => window.deck.twClips({ login, period: CB.period, first: 24 }).catch(() => ({ ok: false, error: 'failed' }))));
        res.forEach(r => {
          if (r && r.ok && r.clips) merged.push(...r.clips);
          else if (!firstErr) firstErr = (r && r.error) || 'failed';
        });
        CB.items = merged.slice();
        cbPaint();
      }
      CB.items = merged;
      CB.err = merged.length ? null : firstErr;
    } catch (e) { CB.items = []; CB.err = String((e && e.message) || e).slice(0, 80); }
    CB.busy = false;
    cbPaint();
  }
  let refreshCbTabs = null;
  function cbOpen() {
    let chans = cbChannels();
    if (!chans.length) { errorLine.textContent = 'Favorite a Twitch channel first — the clips browser lists their top clips.'; return null; }
    // Default to All (multi-select). Drop stale picks that are no longer favorited.
    if (CB.selChans) {
      CB.selChans = CB.selChans.filter(l => chans.some(c => c.login === l));
      if (!CB.selChans.length) { CB.selChans = null; CB.chan = null; }
      else CB.chan = CB.selChans[0];
    }
    let bd = document.getElementById('cbModal');
    if (bd) {
      bd.classList.add('open');
      try { if (typeof refreshCbTabs === 'function') refreshCbTabs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:137', e); }
      cbLoad();
      return bd;
    }
    bd = msModal('cbModal', '<h2>Top clips</h2>' +
      '<div class="cat-top"><span class="cp-modes" id="cbTabs"></span>' +
      '<select id="cbPeriod" title="Period"><option value="day">Today</option><option value="week" selected>This week</option><option value="month">This month</option></select></div>' +
      '<div class="cat-top"><input type="search" id="cbQ" placeholder="Search title, game, channel…" autocomplete="off" style="flex:1;min-width:140px">' +
      '<select id="cbGame" title="Game"><option value="">All games</option></select>' +
      '<select id="cbSort" title="Sort"><option value="views">Top views</option><option value="newest">Newest</option><option value="shortest">Shortest</option><option value="longest">Longest</option><option value="az">A–Z</option></select></div>' +
      '<div class="cat-crumb" id="cbCrumb"></div><div class="cat-grid" id="cbGrid"></div>' +
      '<div class="actions"><span class="hint" id="cbSel" style="margin:0;flex:1"></span><button type="button" id="cbClear">Clear</button><button type="button" id="cbQueue">Queue selected</button><button type="button" id="cbOpenGrid" class="primary">Open selected in a grid</button><button type="button" id="cbClose">Close</button></div>', 'ms-modal cat-modal');
    const paintTabs = () => {
      chans = cbChannels();
      const box = bd.querySelector('#cbTabs');
      const isAll = cbIsAll();
      const selSet = new Set(isAll ? [] : CB.selChans);
      let html = '<button type="button" class="cp-chip cp-chip-all' + (isAll ? ' on' : '') + '" data-c="__all__" title="Show clips from all followed channels">All<em>' + chans.length + '</em></button>';
      html += chans.map(c => {
        const on = !isAll && selSet.has(c.login);
        return '<button type="button" class="cp-chip cb-chan' + (on ? ' on' : '') + '" data-c="' + c.login.replace(/"/g, '') + '" title="' + c.name.replace(/"/g, '') + ' · twitch · click to filter, click again with others for multi-select — double-click to solo">' +
          '<img loading="lazy" class="cb-av" data-login="' + c.login.replace(/"/g, '') + '" alt="" style="display:none">' +
          '<span>' + c.name.replace(/</g, '&lt;') + '</span>' + (on ? '<i class="cb-tick">✓</i>' : '') + '</button>';
      }).join('');
      box.innerHTML = html;
      cbWireAvatars(box);
    };
    // Re-read favorites on every open (follows change while the app runs).
    refreshCbTabs = paintTabs;
    paintTabs();
    bd.querySelector('#cbPeriod').value = CB.period;
    bd.querySelector('#cbQ').value = CB.q;
    bd.querySelector('#cbSort').value = CB.sort;
    let cbQT = null;
    bd.querySelector('#cbQ').addEventListener('input', (e) => { clearTimeout(cbQT); cbQT = setTimeout(() => { CB.q = e.target.value; cbPaint(); }, 250); });
    bd.querySelector('#cbSort').addEventListener('change', (e) => { CB.sort = e.target.value; try { localStorage.setItem('deck_cb_sort', CB.sort); } catch (err) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:172', err); } cbPaint(); });
    bd.querySelector('#cbGame').addEventListener('change', (e) => { CB.game = e.target.value; cbPaint(); });
    // A game-list rebuild deferred while the dropdown was open lands here.
    bd.querySelector('#cbGame').addEventListener('blur', () => { try { cbPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:175', e); } });
    const paintSel = () => {
      const n = CB.sel.size;
      bd.querySelector('#cbSel').textContent = n ? n + ' selected' : 'Click clips to select several, then open them together.';
      bd.querySelector('#cbOpenGrid').disabled = !n;
      bd.querySelector('#cbQueue').disabled = !n;
    };
    const grid = bd.querySelector('#cbGrid');
    grid._paintSel = paintSel;
    cbHovWire(grid);
    bd.querySelector('#cbTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      const v = b.dataset.c;
      if (v === '__all__') { CB.selChans = null; CB.chan = null; clipChannelRange.reset(); }
      else { const selected = new Set(cbIsAll() ? [] : CB.selChans); const next = clipChannelRange.apply([...bd.querySelectorAll('#cbTabs .cb-chan')].filter(window.DeckRangeSelection.visible).map(n => n.dataset.c), selected, v, !selected.has(v), e.shiftKey).selected; CB.selChans = next.size && next.size < chans.length ? [...next] : null; CB.chan = CB.selChans?.[0] || null; }
      CB.sel.clear();
      window.DeckRangeSelection.reset(grid);
      paintTabs(); paintSel(); cbLoad();
    });
    bd.querySelector('#cbTabs').addEventListener('dblclick', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b || b.dataset.c === '__all__') return;
      // Double-click solos one channel.
      CB.selChans = [b.dataset.c.toLowerCase()]; CB.chan = CB.selChans[0];
      CB.sel.clear();
      paintTabs(); paintSel(); cbLoad();
    });
    bd.querySelector('#cbPeriod').addEventListener('change', (e) => { CB.period = e.target.value; CB.sel.clear(); paintSel(); cbLoad(); });
    const urlOf = (u) => CB.items.find(v => v.url === u);
    grid.addEventListener('click', (e) => {
      const c = e.target.closest('.cat-card');
      if (!c || !c.dataset.u) return;
      window.DeckRangeSelection.toggleMap(grid, '.cat-card', CB.sel, e, c, u => urlOf(u) || { url: u, title: u });
      paintSel();
    });
    grid.addEventListener('dblclick', (e) => { const c = e.target.closest('.cat-card'); if (c && c.dataset.u) { bd.remove(); loadUrl(c.dataset.u, activeSlot); } });
    try { deckListKeys(grid, { itemSel: '.cat-card', onPick: (row) => row.click() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:212', e); }
    bd.querySelector('#cbClear').addEventListener('click', () => { CB.sel.clear(); window.DeckRangeSelection.reset(grid); grid.querySelectorAll('.cat-card.on').forEach(x => x.classList.remove('on')); paintSel(); });
    bd.querySelector('#cbQueue').addEventListener('click', (e) => {
      e.stopPropagation();
      const entries = [];
      CB.sel.forEach((it, u) => entries.push({ url: u, label: (it && it.title) || u }));
      if (typeof deckAddManyMenuOpen === 'function') {
        deckAddManyMenuOpen(e.currentTarget, entries, { emptyText: 'Select one or more clips first.' });
        return;
      }
      let n = 0;
      CB.sel.forEach((it, u) => { if (typeof deckQueueAddItem === 'function' && deckInQueue(u) < 0) { deckQueueAddItem(u, (it && it.title) || u); n++; } });
      try { saveQueue(); renderQueue(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:217', err); }
      errorLine.textContent = 'Queued ' + n + ' clip' + (n === 1 ? '' : 's') + '.';
    });
    bd.querySelector('#cbOpenGrid').addEventListener('click', () => {
      const urls = Array.from(CB.sel.keys());
      bd.remove();
      try {
        if (typeof dcOpenGrid === 'function') dcOpenGrid(urls, 'Clips:');
        else { urls.slice(0, 4).forEach((u, i) => setTimeout(() => loadUrl(u, i), 100 + i * 150)); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:226', e); }
      CB.sel.clear();
    });
    bd.querySelector('#cbClose').addEventListener('click', () => bd.remove());
    // Keep selection across reloads of the same list.
    const __paint = cbPaint;
    cbPaint = function() { __paint(); paintSel(); };
    paintSel();
    cbLoad();
    return bd;
  }
  function cbPaint() {
    const grid = document.getElementById('cbGrid');
    if (!grid) return;
    const list = cbFiltered();
    const games = {};
    CB.items.forEach(v => { if (v.game) games[v.game] = (games[v.game] || 0) + 1; });
    const gs = document.getElementById('cbGame');
    if (gs) {
      const cur = CB.game;
      const names = Object.keys(games).sort((a, b) => games[b] - games[a]);
      if (cur && names.indexOf(cur) < 0) CB.game = '';
      // Chunked All-mode loads repaint mid-interaction: rebuilding <option>s
      // while the dropdown is open kills the native popup instantly. Only
      // touch the options when the set changed and the user isn't in it.
      const sig = names.map(g => g + ':' + games[g]).join('|');
      if (gs._cbSig !== sig && document.activeElement !== gs) {
        gs._cbSig = sig;
        gs.innerHTML = '<option value="">All games</option>' + names.map(g => '<option value="' + escHtml(g) + '"' + (g === CB.game ? ' selected' : '') + '>' + escHtml(g) + ' (' + games[g] + ')</option>').join('');
      }
      if (document.activeElement !== gs && gs.value !== (CB.game || '')) { try { gs.value = CB.game || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:256', e); } }
    }
    const crumb = document.getElementById('cbCrumb');
    if (crumb) {
      let scope = 'All channels';
      try {
        if (!cbIsAll() && CB.selChans) {
          scope = CB.selChans.length === 1 ? CB.selChans[0] : CB.selChans.length + ' channels';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:265', e); }
      crumb.textContent = CB.busy ? 'Loading ' + scope + '…' : (CB.err ? CB.err : (list.length + ' of ' + CB.items.length + ' clips · ' + scope));
    }
    grid.innerHTML = CB.busy ? '<div class="ms-empty">Loading…</div>' : list.map(v =>
      '<div class="cat-card' + (CB.sel.has(v.url) ? ' on' : '') + '" data-u="' + escHtml(v.url) + '" data-t="' + escHtml(String(v.title || '')) + '">' +
      '<div class="cat-th"><img loading="lazy" alt="" src="' + escHtml(String(v.thumb || '')) + '" data-remove-on-error="1"><span class="cat-v">' + cbCompact(v.views) + ' views</span><i class="cat-ck">✓</i></div>' +
      '<div class="cat-m"><b></b><span></span></div></div>').join('') || (CB.busy ? '' : '<div class="ms-empty">Nothing matches — clear the search or pick another game.</div>');
    grid.querySelectorAll('.cat-card').forEach(el => {
      const v = list.find(x => x.url === el.dataset.u) || {};
      el.querySelector('b').textContent = v.title || el.dataset.t;
      el.querySelector('span:last-child').textContent = [(v.game || ''), (v.dur ? fmtTime(v.dur) : '')].filter(Boolean).join(' · ');
    });
    if (grid._paintSel) { try { grid._paintSel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:277', e); } }
  }
  // Hover preview: the clip's mp4 plays muted in its own thumbnail (like the
  // VOD hover frames). Twitch mp4s resolve lazily once, then cache.
  let cbHovT = null;
  function cbHovStop() {
    try { clearTimeout(cbHovT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:283', e); }
    try {
      document.querySelectorAll('#cbGrid .cb-pv, #kcGrid .cb-pv').forEach(v => {
        const th = v.closest('.cat-th');
        const img = th && th.querySelector('img[data-cbth]');
        try { v.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:288', e); }
        if (img) img.style.display = '';
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:291', e); }
  }
  function cbHovEmbed(th, img, url) {
    try {
      if (!th || th.querySelector('.cb-pv') || !cardConnected(th)) return false;
      if (img) { img.setAttribute('data-cbth', '1'); img.style.display = 'none'; }
      const f = document.createElement('iframe');
      f.className = 'cb-pv';
      f.src = url;
      f.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
      f.setAttribute('frameborder', '0');
      f.style.cssText = 'width:100%;height:100%;object-fit:cover;position:absolute;inset:0;border:0;';
      th.style.position = 'relative';
      th.appendChild(f);
      return true;
    } catch (e) { return false; }
  }
  function cardConnected(th) { try { return !!(th && th.isConnected); } catch (e) { return false; } }
  async function cbHovStart(card) {
    try {
      cbHovStop();
      if (!card || !card.isConnected) return;
      const v = (CB.items.find(x => x.url === card.dataset.u) || KC.items.find(x => x.url === card.dataset.u)) || {};
      let mp4 = v.mp4 || CB.mp4[card.dataset.u];
      if (!mp4 && v.slug && window.deck && window.deck.clipResolve) {
        const r = await window.deck.clipResolve({ url: 'https://clips.twitch.tv/' + v.slug }).catch(() => null);
        if (r && r.ok && r.mp4) { mp4 = r.mp4; CB.mp4[card.dataset.u] = mp4; }
      }
      // mp4 scrape failed (Twitch moved it out of the static page): muted
      // clip embed instead of no preview (same player slots use).
      if (!mp4) {
        let slug = v.slug || null;
        try {
          const m = String(card.dataset.u || '').match(/clips\.twitch\.tv\/([A-Za-z0-9_-]+)/i) || String(card.dataset.u || '').match(/twitch\.tv\/[A-Za-z0-9_]+\/clip\/([A-Za-z0-9_-]+)/i);
          if (m) slug = m[1];
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:326', e); }
        if (!slug || !card.isConnected) return;
        const th = card.querySelector('.cat-th');
        const img = th && th.querySelector('img');
        let parent = 'localhost';
        try { parent = location.hostname || 'localhost'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:331', e); }
        cbHovEmbed(th, img, 'https://clips.twitch.tv/embed?clip=' + encodeURIComponent(slug) + '&parent=' + encodeURIComponent(parent) + '&parent=127.0.0.1&autoplay=true&muted=true');
        return;
      }
      if (!card.isConnected) return;
      const th = card.querySelector('.cat-th');
      const img = th && th.querySelector('img');
      if (!th || th.querySelector('video.cb-pv')) return;
      if (img) { img.setAttribute('data-cbth', '1'); img.style.display = 'none'; }
      const pv = document.createElement('video');
      pv.className = 'cb-pv'; pv.muted = true; pv.loop = true; pv.preload = 'auto';
      pv.style.cssText = 'width:100%;height:100%;object-fit:cover;position:absolute;inset:0;';
      th.style.position = 'relative';
      th.appendChild(pv);
      pv.src = mp4;
      const pr = pv.play();
      if (pr && pr.catch) pr.catch(() => { cbHovStop(); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:348', e); }
  }
  function cbHovWire(grid) {
    try {
      grid.addEventListener('mouseover', (e) => {
        const c = e.target.closest('.cat-card');
        if (!c || !c.dataset.u) return;
        clearTimeout(cbHovT);
        cbHovT = setTimeout(() => cbHovStart(c), 350);
      });
      grid.addEventListener('mouseout', (e) => {
        const c = e.target.closest('.cat-card');
        const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.cat-card') : null;
        if (c && c !== to) { clearTimeout(cbHovT); cbHovStop(); }
      });
      grid.addEventListener('scroll', () => { clearTimeout(cbHovT); cbHovStop(); }, { passive: true });
      if (!cbHovWire._winWired) {
        cbHovWire._winWired = true;
        const stopAll = () => { clearTimeout(cbHovT); cbHovStop(); };
        window.addEventListener('blur', stopAll);
        document.addEventListener('mouseleave', stopAll);
        document.addEventListener('visibilitychange', () => { if (document.hidden) stopAll(); });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:363', e); }
  }
  // Right-click a clip card (Twitch + Kick grids): Play / Queue / Download /
  // Copy URL / Open in browser / Favorite the channel. Click still toggles
  // multi-select; double-click still plays.
  function deckClipMenuItem(m, icon, label, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ctx-item';
    try { b.innerHTML = (typeof deckIcon === 'function' ? deckIcon(icon) : '') + '<span></span>'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:372', e); }
    b.querySelector('span').textContent = label;
    b.addEventListener('click', (e) => {
      try { e.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:375', err); }
      try { const mm = b.closest('.deck-ctx-menu'); if (mm) mm.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:376', err); }
      try { if (typeof deckCtxClose === 'function') deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:377', err); }
      try { fn(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:378', err); }
    });
    m.appendChild(b);
    return b;
  }
  function deckClipMenu(x, y, url, title) {
    try { if (typeof deckCtxClose === 'function') deckCtxClose(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:384', e); }
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu';
    const head = document.createElement('div');
    head.className = 'ctx-head';
    try { head.innerHTML = (typeof deckPlatSvg === 'function' ? deckPlatSvg(typeof deckPlatOf === 'function' ? deckPlatOf(url) : '') : '') + '<span></span>'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:389', e); }
    head.querySelector('span').textContent = String(title || url).slice(0, 70);
    m.appendChild(head);
    deckClipMenuItem(m, 'play', 'Play in active slot', () => {
      try { document.querySelectorAll('.modal-backdrop.open').forEach(bd => bd.classList.remove('open')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:393', e); }
      try { loadUrl(url, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:394', e); }
    });
    const hasOpenClipSlot = (() => {
      for (let n = 0; n < layoutCount; n++) if (!(slots[n] && slots[n].url)) return true;
      return false;
    })();
    if (typeof deckCtxSlotPick === 'function') {
      const slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = 'ctx-item ctx-sub';
      try { slotBtn.innerHTML = (typeof deckIcon === 'function' ? deckIcon('play') : '') + '<span></span>'; } catch (_e) { deckDebugCatch('69-clips-browse', _e); }
      slotBtn.querySelector('span').textContent = 'Play in slot…';
      const openSub = () => {
        deckCtxSlotPick(m, slotBtn, url);
        const sub = m.querySelector('.ctx-submenu');
        if (sub && !sub.dataset.clipCloseWired) {
          sub.dataset.clipCloseWired = '1';
          sub.addEventListener('click', () => {
            try { document.querySelectorAll('.modal-backdrop.open').forEach(bd => bd.classList.remove('open')); } catch (_e) { deckDebugCatch('69-clips-browse', _e); }
          }, true);
        }
      };
      slotBtn.addEventListener('click', (e) => { e.stopPropagation(); openSub(); });
      slotBtn.addEventListener('mouseenter', openSub);
      m.appendChild(slotBtn);
    }
    if (!hasOpenClipSlot && layoutCount < MAX_SLOTS && typeof deckOpenInNewSlot === 'function') {
      deckClipMenuItem(m, 'grid', 'Open in new slot', () => {
        try { document.querySelectorAll('.modal-backdrop.open').forEach(bd => bd.classList.remove('open')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:395', e); }
        try { deckOpenInNewSlot(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:396', e); }
      });
    }
    if (window.DeckPlayQueue) {
      const inPq = window.DeckPlayQueue.has(url);
      deckClipMenuItem(m, 'queue', inPq ? 'Remove from Media queue' : 'Add to Media queue', () => {
        try { if (inPq) window.DeckPlayQueue.remove(url); else window.DeckPlayQueue.add(url, title || url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:403', e); }
      });
    }
    deckClipMenuItem(m, 'queue', deckInQueue(url) >= 0 ? 'Remove from Media library' : 'Add to Media library', () => {
      try { deckQueueToggle(url, title || url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:403', e); }
    });
    deckClipMenuItem(m, 'download', 'Download clip', () => {
      try {
        if (typeof kcDlPrompt === 'function') kcDlPrompt({ url });
        else if (typeof cdDownloadClip === 'function') cdDownloadClip(url, title || url);
        else errorLine.textContent = 'Clip downloads need the offline library — restart Deck.';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:410', e); }
    });
    deckClipMenuItem(m, 'copy', 'Copy URL', () => {
      try {
        if (typeof deckCopyUrl === 'function') deckCopyUrl(url, title);
        else if (navigator.clipboard) navigator.clipboard.writeText(url);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:416', e); }
    });
    deckClipMenuItem(m, 'window', 'Open in browser', () => {
      try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); else window.open(url, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:419', e); }
    });
    // The clip's channel, resolved up front so the row can say whether it is
    // already a favorite (★ filled, "Remove…") — the click still toggles.
    let chUrl = null, label = '';
    try {
      const all = (typeof CB !== 'undefined' && CB.items ? CB.items : []).concat((typeof KC !== 'undefined' && KC.items ? KC.items : []));
      const it = all.find(v => v && v.url === url) || {};
      const login = it.channel || it.login || '';
      if (login) { chUrl = (String(url).indexOf('kick.com') >= 0 ? 'https://kick.com/' : 'https://www.twitch.tv/') + login; label = login; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:429', e); }
    let chFav = false;
    try { chFav = !!chUrl && (favorites || []).some(f => f.url === chUrl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:431', e); }
    const favBtn = deckClipMenuItem(m, 'star', chFav ? 'Remove channel “' + label + '” from favorites' : 'Favorite this channel', () => {
      try {
        if (chUrl && typeof toggleFavorite === 'function') toggleFavorite({ url: chUrl, label: label || chUrl, kind: String(url).indexOf('kick.com') >= 0 ? 'kick' : 'twitch' });
        else errorLine.textContent = 'Could not tell the channel for this clip.';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:436', e); }
    });
    try { if (chFav) favBtn.querySelector('.dk-ic').classList.add('dk-ic-fill'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:438', e); }
    document.body.appendChild(m);
    try {
      const r = m.getBoundingClientRect();
      m.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
      m.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:444', e); }
    try { deckCtxEl = m; } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:445', e); }
    try {
      const outside = (ev) => {
        try {
          if (!m.isConnected) { document.removeEventListener('click', outside); return; }
          if (!m.contains(ev.target)) { try { m.remove(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:450', e2); } document.removeEventListener('click', outside); }
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:451', e2); }
      };
      document.addEventListener('click', outside);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:454', e); }
    return m;
  }
  try {
    document.addEventListener('contextmenu', (e) => {
      try {
        const card = e.target && e.target.closest ? e.target.closest('#cbModal .cat-card[data-u], #kcModal .cat-card[data-u]') : null;
        if (!card || !card.dataset.u) return;
        e.preventDefault();
        e.stopPropagation();
        deckClipMenu(e.clientX, e.clientY, card.dataset.u, card.dataset.t || '');
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:465', err); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:467', e); }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#cbBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'cbBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Top clips this week…'; b.addEventListener('click', () => cbOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'Top clips: this week’s best per followed channel…', run: () => cbOpen(), hay: 'clip twitch best top week funny moments' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:476', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      clipsOpen: () => { cbOpen(); return true; },
      clipsOf: (login, period) => window.deck.twClips({ login, period: period || 'week', first: 24 }),
      clipsState: () => ({ chan: CB.chan, chans: cbIsAll() ? cbAllLogins() : CB.selChans.slice(), all: cbIsAll(), n: CB.items.length, sel: CB.sel.size }),
      clipsChannels: () => cbChannels(),
      clipsSelect: (logins) => {
        const all = cbAllLogins();
        if (!logins || logins === 'all') { CB.selChans = null; CB.chan = null; }
        else {
          const want = (Array.isArray(logins) ? logins : [logins]).map(s => String(s).toLowerCase()).filter(l => all.indexOf(l) >= 0);
          CB.selChans = (!want.length || want.length >= all.length) ? null : want;
          CB.chan = CB.selChans ? CB.selChans[0] : null;
        }
        CB.sel.clear();
        try { if (typeof refreshCbTabs === 'function' && refreshCbTabs) refreshCbTabs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:493', e); }
        cbLoad();
        return cbIsAll() ? 'all' : CB.selChans.slice();
      },
      clipsSet: (items) => { CB.items = items || []; CB.sel.clear(); cbPaint(); return cbFiltered().length; },
      clipsFilter: (q, sort, game) => { if (q !== undefined) CB.q = q; if (sort) CB.sort = sort; if (game !== undefined) CB.game = game; cbPaint(); return cbFiltered().length; },
      clipsMp4: (url) => CB.mp4[url] || null
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('69-clips-browse:501', e); }
