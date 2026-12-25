  // ═══ Library pro ═══
  //   • Library health: duplicates + dead links (deleted / private / gone / quiet),
  //     one-click prune across favorites, history, queue, Watch Later, playlists
  //     and Continue watching — with undo
  //   • Tags v2: automatic tags (live, vod, vod>1h, short, music, watched…), tag
  //     filters in the library search (#music -#vod), tag colours, a tag bar,
  //     a tag manager
  const LP = { colors: {} };
  const lpGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const lpPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:10', e); } };
  const canon = (u) => { try { return deckCanonUrl(u); } catch (e) { return String(u || ''); } };

  // ——— Tags v2 ———
  const TAGCOL_KEY = 'deck_tag_colors_v1';
  const TAG_PALETTE = ['#ff5a36', '#ffb64a', '#53fc18', '#4fc3ff', '#9147ff', '#ff6ad5', '#2dd4bf', '#a3a3a3'];
  function tcLoad() { try { return JSON.parse(lpGet(TAGCOL_KEY, '{}')) || {}; } catch (e) { return {}; } }
  function tagColor(tag) {
    const c = tcLoad()[tag];
    if (c) return c;
    let h = 0; for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) >>> 0;
    return TAG_PALETTE[h % TAG_PALETTE.length];
  }
  function manualTags(item) {
    try {
      if (item && Array.isArray(item.tags)) return item.tags.map(t => String(t).toLowerCase());
      const fav = (favorites || []).find(f => f && f.url === (item && item.url));
      if (fav && Array.isArray(fav.tags)) return fav.tags.map(t => String(t).toLowerCase());
      const note = (typeof getNote === 'function' ? getNote(item.url) : '') || '';
      return String(note).split(/\s+/).filter(w => w.charAt(0) === '#' && w.length > 1).map(w => w.slice(1).toLowerCase());
    } catch (e) { return []; }
  }
  const MUSIC_RE = /(music|lofi|lo-fi|radio|beats|playlist|album|\bmix\b|remix|\bost\b|soundtrack|concert|dj set|jazz|ambient|synthwave|piano|\bsong)/i;
  function autoTags(item) {
    const t = [];
    try {
      const url = item.url, label = String(item.label || '');
      const p = parseUrl(url) || {}, k = p.kind || '';
      const plat = deckPlatOf(url);
      if (plat) t.push(plat === 'youtube' ? 'yt' : plat);
      if (liveStatus[url] === 'on') t.push('live');
      const meta = metaFor(url) || {};
      const isVod = /-vod$/.test(k) || k === 'youtube' || k === 'twitch-clip';
      if (isVod) {
        t.push(k === 'twitch-clip' ? 'clip' : 'vod');
        let dur = meta.durSec;
        if (typeof dur !== 'number') { try { const w = deckWatchInfo(url); dur = w && w.dur; } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:46', e); } }
        if (typeof dur === 'number') { if (dur > 3600) t.push('vod>1h'); else if (dur < 1200) t.push('short'); }
        try { const w = deckWatchInfo(url); if (w && w.done) t.push('watched'); else if (w && w.max > 0) t.push('started'); else t.push('unwatched'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:48', e); }
      } else if (k && !/^(local|spotify)/.test(k)) t.push('channel');
      if (MUSIC_RE.test(label + ' ' + (meta.game || '')) || String(meta.game || '').toLowerCase() === 'music' || /^spotify|local-audio/.test(k)) t.push('music');
      if (/^local|direct/.test(k)) t.push('file');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:52', e); }
    return t;
  }
  function allTags(item) { const m = manualTags(item); return m.concat(autoTags(item).filter(x => m.indexOf(x) < 0)); }
  function tagSplit(q) {
    const inc = [], exc = [], rest = [];
    String(q || '').split(/\s+/).filter(Boolean).forEach((tok) => {
      const m = /^(-?)#([a-z0-9_<>-]+)$/i.exec(tok) || /^(-?)tag:([a-z0-9_<>-]+)$/i.exec(tok);
      if (m) (m[1] ? exc : inc).push(m[2].toLowerCase()); else rest.push(tok);
    });
    return { inc, exc, rest: rest.join(' ') };
  }
  const __matchItemLp = deckMatchItem;
  deckMatchItem = function(item) {
    const q = typeof libraryQuery === 'string' ? libraryQuery : '';
    if (q.indexOf('#') < 0 && q.toLowerCase().indexOf('tag:') < 0) return __matchItemLp.apply(this, arguments);
    const sp = tagSplit(q);
    if (!sp.inc.length && !sp.exc.length) return __matchItemLp.apply(this, arguments);
    const saved = libraryQuery;
    let ok;
    libraryQuery = sp.rest;
    try { ok = __matchItemLp.apply(this, arguments); } finally { libraryQuery = saved; }
    if (!ok) return false;
    const tags = allTags(item);
    return sp.inc.every(t => tags.indexOf(t) >= 0) && sp.exc.every(t => tags.indexOf(t) < 0);
  };
  // Tag bar above the favorites + colour dots on the chips.
  function tagBar() {
    let bar = document.getElementById('tagBar');
    if (bar) return bar;
    if (!favChips || !favChips.parentElement) return null;
    bar = document.createElement('div');
    bar.id = 'tagBar';
    bar.className = 'tag-bar';
    favChips.parentElement.insertBefore(bar, favChips);
    bar.addEventListener('click', (e) => {
      const c = e.target.closest('[data-t]');
      if (c) { tagToggle(c.dataset.t, e.shiftKey); return; }
      if (e.target.closest('[data-mgr]')) tagsOpen();
    });
    bar.addEventListener('contextmenu', (e) => { const c = e.target.closest('[data-t]'); if (!c) return; e.preventDefault(); tagColorMenu(c.dataset.t, e.clientX, e.clientY); });
    return bar;
  }
  function tagToggle(tag, exclude) {
    const inp = document.getElementById('librarySearch');
    if (!inp) return;
    const toks = inp.value.split(/\s+/).filter(Boolean);
    const pos = '#' + tag, neg = '-#' + tag;
    const at = toks.findIndex(x => x.toLowerCase() === pos || x.toLowerCase() === neg);
    if (at >= 0) { const wasNeg = toks[at].charAt(0) === '-'; toks.splice(at, 1); if (exclude && !wasNeg) toks.push(neg); }
    else toks.push(exclude ? neg : pos);
    inp.value = toks.join(' ');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function tagPaint() {
    try {
      const bar = tagBar();
      if (!bar) return;
      const counts = {};
      (favorites || []).forEach((f) => allTags(f).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
      const q = tagSplit(typeof libraryQuery === 'string' ? libraryQuery : '');
      const names = Object.keys(counts).filter(t => counts[t] > 0).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b)).slice(0, 24);
      const html = names.map((t) => {
        const on = q.inc.indexOf(t) >= 0, off = q.exc.indexOf(t) >= 0;
        return '<button type="button" data-t="' + escHtml(t) + '" class="tg-chip' + (on ? ' on' : '') + (off ? ' off' : '') + '" style="--tc:' + tagColor(t) + '" title="' + escHtml('#' + t + ' — click to filter, Shift+click to exclude, right-click for a colour') + '"><i></i>' + (off ? '−' : '#') + escHtml(t) + '<em>' + counts[t] + '</em></button>';
      }).join('') + '<button type="button" class="tg-mgr" data-mgr="1" title="Tag manager">Tags…</button>';
      if (bar._h !== html) { bar._h = html; bar.innerHTML = html; }
      bar.style.display = names.length ? '' : 'none';
      favChips.querySelectorAll('.chip').forEach((chip) => {
        const item = (favorites || []).find(f => f.url === chip.dataset.url);
        const tags = item ? manualTags(item).slice(0, 4) : [];
        let dots = chip.querySelector('.tag-dots');
        if (!tags.length) { if (dots) dots.remove(); return; }
        if (!dots) { dots = document.createElement('span'); dots.className = 'tag-dots'; chip.appendChild(dots); }
        const h = tags.map(t => '<i style="background:' + tagColor(t) + '" title="#' + escHtml(t) + '"></i>').join('');
        if (dots._h !== h) { dots._h = h; dots.innerHTML = h; }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:129', e); }
  }
  const __rfLp = renderFavorites;
  renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return; const r = __rfLp.apply(this, arguments); tagPaint(); return r; };
  function tagColorMenu(tag, x, y) {
    document.querySelectorAll('.tg-menu').forEach(m => m.remove());
    const menu = document.createElement('div');
    menu.className = 'tg-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Color for #' + tag);
    menu.innerHTML = '<div class="tg-mh">#' + escHtml(tag) + '</div><div class="tg-sw">' + TAG_PALETTE.map((c, idx) => '<button type="button" data-c="' + c + '" aria-label="Color ' + (idx + 1) + ' (' + c + ')" style="background:' + c + '"></button>').join('') + '<button type="button" data-c="" aria-label="Automatic color" title="Automatic colour">×</button></div>';
    document.body.appendChild(menu);
    menu.style.left = Math.min(x, innerWidth - 200) + 'px'; menu.style.top = Math.min(y, innerHeight - 90) + 'px';
    const closeMenu = () => { menu.remove(); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', onEsc, true); };
    const off = (ev) => { if (!menu.contains(ev.target)) closeMenu(); };
    const onEsc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeMenu(); } };
    menu.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; const m = tcLoad(); if (b.dataset.c) m[tag] = b.dataset.c; else delete m[tag]; lpPut(TAGCOL_KEY, JSON.stringify(m)); closeMenu(); tagPaint(); });
    setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', onEsc, true); }, 0);
  }
  function tagsOpen() {
    const bd = msModal('tagModal', '<h2>Tags</h2><p class="hint">Your tags come from <code>#tags</code> in a favorite’s note (Alt+click a chip). Automatic tags — <b>live</b>, <b>vod</b>, <b>vod&gt;1h</b>, <b>short</b>, <b>music</b>, <b>watched</b>, <b>unwatched</b>, <b>yt</b> / <b>twitch</b> / <b>kick</b>… — need no setup. Filter the library with <code>#music</code>, <code>-#vod</code>, <code>#live #twitch</code>.</p><div class="ev-list" id="tgList"></div><div class="actions"><button type="button" class="primary" id="tgClose">Done</button></div>', 'ms-modal');
    const paint = () => {
      const counts = {};
      (favorites || []).forEach((f) => manualTags(f).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
      const auto = {};
      (favorites || []).forEach((f) => autoTags(f).forEach((t) => { auto[t] = (auto[t] || 0) + 1; }));
      const row = (t, n, manual) => '<div class="tg-row" data-t="' + escHtml(t) + '" data-m="' + (manual ? 1 : 0) + '"><span class="tg-sw1" style="background:' + tagColor(t) + '"></span><b>#' + escHtml(t) + '</b><em>' + n + '</em><span class="tg-sp"></span><button type="button" data-a="color">Colour</button>' + (manual ? '<button type="button" data-a="rename">Rename</button><button type="button" data-a="delete">Delete</button>' : '<span class="tg-auto">automatic</span>') + '</div>';
      bd.querySelector('#tgList').innerHTML = Object.keys(counts).sort().map(t => row(t, counts[t], true)).join('') + Object.keys(auto).sort().map(t => row(t, auto[t], false)).join('') || '<div class="ms-empty">No tags yet.</div>';
    };
    paint();
    const rewrite = (fn) => {
      (favorites || []).forEach((f) => { if (Array.isArray(f.tags)) { const nt = fn(f.tags.map(x => String(x).toLowerCase())); f.tags = nt; } });
      saveFavorites();
      // Notes keep the #tags text: change them too so a later edit does not bring the old tag back.
      try {
        Object.keys(channelNotes).forEach((u) => {
          const nn = String(channelNotes[u]).split(/(\s+)/).map((w) => { if (w.charAt(0) !== '#' || w.length < 2) return w; const r = fn([w.slice(1).toLowerCase()]); return r.length ? '#' + r[0] : ''; }).join('').replace(/\s{2,}/g, ' ').trim();
          if (nn !== channelNotes[u]) { if (nn) channelNotes[u] = nn; else delete channelNotes[u]; }
        });
        localStorage.setItem(NOTES_KEY, JSON.stringify(channelNotes));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:164', e); }
      try { renderFavorites(); deckFavTagsChanged(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:165', e); }
    };
    bd.querySelector('#tgList').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const row = b.closest('.tg-row'), t = row.dataset.t;
      if (b.dataset.a === 'color') { const r = row.getBoundingClientRect(); tagColorMenu(t, r.left + 200, r.top); }
      else if (b.dataset.a === 'delete') { if (await deckConfirm('Remove #' + t + '?', 'The tag comes off every favorite; the favorites stay.', 'Remove tag')) { rewrite(a => a.filter(x => x !== t)); paint(); } }
      else if (b.dataset.a === 'rename') { const nn = String((await askText('Rename #' + t, t, 'Letters, digits, - and _. Renaming to an existing tag merges the two.')) || '').toLowerCase().replace(/[^a-z0-9_-]/g, ''); if (nn && nn !== t) { rewrite(a => a.map(x => x === t ? nn : x).filter((v, i, arr) => arr.indexOf(v) === i)); const m = tcLoad(); if (m[t]) { m[nn] = m[nn] || m[t]; delete m[t]; lpPut(TAGCOL_KEY, JSON.stringify(m)); } paint(); } }
    });
    bd.querySelector('#tgClose').addEventListener('click', () => { document.querySelectorAll('.tg-menu').forEach(m => m.remove()); bd.remove(); tagPaint(); });
    bd.addEventListener('click', (e) => { if (e.target === bd) document.querySelectorAll('.tg-menu').forEach(m => m.remove()); });
    return bd;
  }
  try {
    const ls = document.getElementById('librarySearch');
    if (ls) {
      ls.placeholder = 'Search favorites, playlists, watch later…';
      ls.addEventListener('input', () => { setTimeout(tagPaint, 0); libQuickChipSync(); });
    }
    const qChips = document.getElementById('libQuickChips');
    function libQuickChipSync() {
      if (!qChips || !ls) return;
      const cur = String(ls.value || '').trim().toLowerCase();
      qChips.querySelectorAll('[data-lib-chip]').forEach((b) => {
        const tok = String(b.getAttribute('data-lib-chip') || '').toLowerCase();
        const on = !!tok && cur.split(/\s+/).includes(tok);
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    if (qChips && ls && !qChips._wired) {
      qChips._wired = true;
      qChips.addEventListener('click', (e) => {
        const b = e.target && e.target.closest ? e.target.closest('[data-lib-chip]') : null;
        if (!b) return;
        const tok = String(b.getAttribute('data-lib-chip') || '').trim();
        if (!tok) return;
        const parts = String(ls.value || '').trim().split(/\s+/).filter(Boolean);
        const idx = parts.findIndex(p => p.toLowerCase() === tok.toLowerCase());
        if (idx >= 0) parts.splice(idx, 1);
        else parts.push(tok);
        ls.value = parts.join(' ');
        ls.dispatchEvent(new Event('input', { bubbles: true }));
        libQuickChipSync();
      });
      libQuickChipSync();
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:177', e); }
  setTimeout(tagPaint, 500);

  // ═══ Library health ═══
  const HL = { running: false, cancel: false, results: [], undo: null };
  function lpResumeMap() { try { return loadResumeMap(); } catch (e) { return {}; } }
  function lpCollect() {
    const map = {};
    const add = (url, label, where) => {
      url = String(url || '').trim();
      if (!url) return;
      const c = canon(url);
      const e = map[c] || (map[c] = { canon: c, url, label: label || url, where: [], count: 0 });
      if (label && (!e.label || e.label === e.url)) e.label = label;
      e.where.push(where);
      e.count++;
    };
    (favorites || []).forEach(f => add(f.url, f.label, 'Favorites'));
    (recent || []).forEach(f => add(f.url, f.label, 'History'));
    (ytQueue || []).forEach(f => add(f.url, f.label, 'Queue'));
    (watchLater || []).forEach(f => add(f.url, f.label, 'Watch Later'));
    Object.keys(deckPlaylists || {}).forEach(n => (deckPlaylists[n] || []).forEach(f => add(f.url, f.label, 'Playlist ' + n)));
    const rm = lpResumeMap();
    Object.keys(rm).forEach((k) => { const r = rm[k]; const u = /^https?:|^file:/i.test(k) ? k : (r && r.u); if (u) add(u, r.label, 'Continue watching'); });
    return map;
  }
  function lpDuplicates() {
    const out = [];
    const scan = (name, list) => {
      const seen = {};
      (list || []).forEach((f, i) => { const c = canon(f.url); if (seen[c] != null) out.push({ where: name, url: f.url, label: f.label, keep: list[seen[c]].url }); else seen[c] = i; });
    };
    scan('Favorites', favorites); scan('History', recent); scan('Queue', ytQueue); scan('Watch Later', watchLater);
    Object.keys(deckPlaylists || {}).forEach(n => scan('Playlist ' + n, deckPlaylists[n]));
    return out;
  }
  function lpSnapshot() {
    return JSON.stringify({
      favorites, recent, ytQueue, ytQueueIndex, watchLater, playlists: deckPlaylists,
      resume: lpResumeMap(), ts: Date.now()
    });
  }
  function lpRestore(js) {
    const s = JSON.parse(js);
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('Invalid library snapshot.');
    const queue = DeckLibraryData.queue({ items: s.ytQueue, index: s.ytQueueIndex });
    favorites = DeckLibraryData.items(s.favorites); recent = DeckLibraryData.items(s.recent); ytQueue = queue.items; ytQueueIndex = queue.index;
    watchLater = DeckLibraryData.items(s.watchLater); deckPlaylists = DeckLibraryData.playlists(s.playlists);
    saveFavorites(); saveRecent(); saveQueue(); deckWLSave(); deckPlSave(); try { saveResumeMap(s.resume || {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:223', e); }
    lpRefreshAll();
  }
  function lpRefreshAll() {
    try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:227', e); } try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:227', e); } try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:227', e); }
    try { renderWL(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:228', e); } try { deckPlChanged(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:228', e); } try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:228', e); }
  }
  // Removes every saved copy of these canonical URLs (or, for duplicates, all but the first).
  function lpPrune(canons, dupesOnly) {
    const kill = new Set(canons);
    let n = 0;
    const filt = (list) => {
      const seen = {};
      return (list || []).filter((f) => {
        const c = canon(f.url);
        if (dupesOnly) { if (seen[c]) { n++; return false; } seen[c] = 1; return true; }
        if (kill.has(c)) { n++; return false; }
        return true;
      });
    };
    favorites = filt(favorites); recent = filt(recent);
    const curUrl = ytQueue[ytQueueIndex] && ytQueue[ytQueueIndex].url;
    ytQueue = filt(ytQueue);
    const ni = curUrl ? ytQueue.findIndex(q => q.url === curUrl) : -1;
    ytQueueIndex = ni >= 0 ? ni : Math.max(0, Math.min(ytQueueIndex, ytQueue.length - 1));
    watchLater = filt(watchLater);
    Object.keys(deckPlaylists || {}).forEach(nm => { deckPlaylists[nm] = filt(deckPlaylists[nm]); });
    if (!dupesOnly) {
      const rm = lpResumeMap();
      Object.keys(rm).forEach((k) => { const r = rm[k]; const u = /^https?:|^file:/i.test(k) ? k : (r && r.u); if (u && kill.has(canon(u))) { delete rm[k]; n++; } });
      try { saveResumeMap(rm); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:253', e); }
    }
    saveFavorites(); saveRecent(); saveQueue(); deckWLSave(); deckPlSave();
    lpRefreshAll();
    return n;
  }
  async function hlScan(bd) {
    if (HL.running) return;
    HL.running = true; HL.cancel = false; HL.results = []; HL.scanned = false;
    const map = lpCollect();
    const list = Object.values(map);
    const $ = (id) => bd.querySelector('#' + id);
    let done = 0, idx = 0;
    const worker = async () => {
      while (!HL.cancel && bd.isConnected) {
        const e = list[idx++];
        if (!e) return;
        let r = { status: 'unknown' };
        try { r = await window.deck.linkCheck(e.url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:271', err); }
        done++;
        if (r && r.status && r.status !== 'ok' && r.status !== 'unknown') HL.results.push(Object.assign({}, e, { status: r.status, reason: r.reason || '' }));
        else if (r && r.status === 'unknown') e.unknown = true;
        if (bd.isConnected) { $('hlBar').style.width = Math.round(done / Math.max(1, list.length) * 100) + '%'; $('hlProg').textContent = done + ' / ' + list.length + ' checked · ' + HL.results.length + ' problem' + (HL.results.length === 1 ? '' : 's'); hlPaint(bd); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    HL.running = false;
    HL.scanned = !HL.cancel;
    if (bd.isConnected) { $('hlProg').textContent = (HL.cancel ? 'Stopped — ' : 'Done — ') + done + ' checked, ' + HL.results.length + ' problem' + (HL.results.length === 1 ? '' : 's') + (list.filter(x => x.unknown).length ? ', ' + list.filter(x => x.unknown).length + ' could not be checked' : '') + '.'; $('hlScan').disabled = false; $('hlScan').textContent = 'Scan again'; $('hlList')._sig = null; hlPaint(bd); hlSync(bd); }
  }
  const ST_LABEL = { dead: 'Gone', private: 'Private', inactive: 'Quiet', offline: 'Offline' };
  // Keeps the footer honest: Prune shows how many rows are ticked and is
  // disabled at 0; Stop only works while a scan is running.
  function hlSync(bd) {
    const sel = bd.querySelector('#hlSel'), stop = bd.querySelector('#hlStop');
    if (sel) { const n = bd.querySelectorAll('.hl-row[data-c] input:checked').length; sel.textContent = 'Prune selected (' + n + ')'; sel.disabled = !n; sel.title = n ? 'Remove the ticked links from every list (Undo puts them back)' : 'Tick the links to remove first'; }
    if (stop) { stop.disabled = !HL.running; stop.title = HL.running ? 'Stop the scan' : 'No scan running'; }
  }
  // The name the user saved wins ("Vanished streamer"); the friendly label
  // only stands in for raw URLs / bare ids (Twitch labels ignored it).
  function hlName(e) {
    const l = String((e && e.label) || '').trim();
    try { if (l && l !== e.url && !/^https?:\/\//i.test(l) && !isBareIdLabel({ label: l })) return l.slice(0, 80); } catch (err) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:294', err); }
    let n = String(l || (e && e.url) || '').slice(0, 80);
    try { if (typeof deckFriendlyLabel === 'function' && e.url) n = deckFriendlyLabel(e.url, n); } catch (err) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:296', err); }
    return n;
  }
  function hlPaint(bd) {
    const box = bd.querySelector('#hlList');
    hlSync(bd);
    const dupes = lpDuplicates();
    const sig = HL.results.map(r => r.canon + r.status).join('|') + '#' + dupes.length + '#' + (HL.running ? 1 : 0);
    if (box._sig === sig) return;
    box._sig = sig;
    const keep = {};
    box.querySelectorAll('.hl-row input:checked').forEach(c => { keep[c.closest('.hl-row').dataset.c] = 1; });
    const order = { dead: 0, private: 1, offline: 2, inactive: 3 };
    let html = '';
    if (dupes.length) html += '<div class="hl-sec">Duplicates <button type="button" id="hlDupes" class="primary danger">Remove ' + dupes.length + ' duplicate' + (dupes.length === 1 ? '' : 's') + '</button></div>' + dupes.slice(0, 40).map(d => '<div class="hl-row dup"><span class="hl-st">Twice</span><b></b><em>' + escHtml(d.where) + '</em></div>').join('');
    const rows = HL.results.slice().sort((a, b) => (order[a.status] - order[b.status]) || String(a.label).localeCompare(String(b.label)));
    if (rows.length) html += '<div class="hl-sec">Problems</div>' + rows.map(r => '<div class="hl-row" data-c="' + escHtml(r.canon) + '"><label><input type="checkbox"' + ((keep[r.canon] != null ? keep[r.canon] : (r.status === 'dead' || r.status === 'private')) ? ' checked' : '') + '></label><span class="hl-st st-' + r.status + '">' + (ST_LABEL[r.status] || r.status) + '</span><b></b><em></em></div>').join('');
    if (!html) html = '<div class="ms-empty">' + (HL.running ? 'Checking…' : (HL.scanned ? 'All clear — no broken links or duplicates found.' : 'Nothing found yet — press Scan.')) + '</div>';
    box.innerHTML = html;
    let di = 0;
    box.querySelectorAll('.hl-row.dup').forEach((row) => { const d = dupes[di++]; row.querySelector('b').textContent = hlName(d); });
    box.querySelectorAll('.hl-row[data-c]').forEach((row, j) => { const r = rows[j]; row.querySelector('b').textContent = hlName(r); row.querySelector('em').textContent = (r.reason ? r.reason + ' · ' : '') + r.where.filter((v, i, a) => a.indexOf(v) === i).join(', '); row.title = r.url; });
    const dp = box.querySelector('#hlDupes');
    if (dp) dp.addEventListener('click', () => { HL.undo = lpSnapshot(); const n = lpPrune([], true); errorLine.textContent = 'Removed ' + n + ' duplicate' + (n === 1 ? '' : 's') + '.'; box._sig = null; hlPaint(bd); bd.querySelector('#hlUndo').disabled = false; });
    hlSync(bd);
  }
  function hlOpen() {
    const bd = msModal('hlModal', '<h2>Library health</h2><p class="hint">Checks every saved link — favorites, history, queue, Watch Later, playlists, Continue watching — for videos that were deleted or made private, channels that no longer exist (or have been silent for 8+ months), and files that moved. Duplicates are found without a scan.</p>' +
      '<div class="hl-top"><button type="button" id="hlScan" class="primary">Scan library</button><button type="button" id="hlStop" disabled>Stop</button><span id="hlProg" class="hint" style="margin:0 0 0 8px"></span></div><div class="hl-prog"><div id="hlBar"></div></div>' +
      '<div class="hl-list" id="hlList"></div>' +
      '<div class="actions"><button type="button" id="hlUndo" disabled title="Put the lists back as they were before the last prune">Undo last prune</button><button type="button" id="hlAll">Select all</button><button type="button" id="hlSel" class="danger" disabled>Prune selected (0)</button><button type="button" id="hlClose">Close</button></div>', 'ms-modal hl-modal');
    const $ = (id) => bd.querySelector('#' + id);
    const cancelScan = () => { HL.cancel = true; };
    const onEsc = (e) => { if (!bd.isConnected) { document.removeEventListener('keydown', onEsc, true); return; } if (e.key === 'Escape') cancelScan(); };
    document.addEventListener('keydown', onEsc, true);
    bd.addEventListener('click', (e) => { if (e.target === bd) cancelScan(); }, true);
    $('hlScan').addEventListener('click', () => {
      if (HL.running) { hlSync(bd); return; }
      $('hlScan').disabled = true; $('hlScan').textContent = 'Scanning…'; $('hlList')._sig = null; hlScan(bd); hlSync(bd);
    });
    $('hlStop').addEventListener('click', () => { HL.cancel = true; });
    $('hlClose').addEventListener('click', () => { HL.cancel = true; document.removeEventListener('keydown', onEsc, true); bd.remove(); });
    $('hlAll').addEventListener('click', () => { bd.querySelectorAll('.hl-row[data-c] input').forEach(c => { c.checked = true; }); hlPaint(bd); hlSync(bd); });
    $('hlList').addEventListener('change', () => hlSync(bd));
    window.DeckRangeSelection.bindCheckboxes(bd, { selector: '.hl-row[data-c] input[type=checkbox]', key: n => n.closest('.hl-row').dataset.c, get: () => new Set([...bd.querySelectorAll('.hl-row[data-c] input:checked')].map(n => n.closest('.hl-row').dataset.c)), set: selected => { for (const n of bd.querySelectorAll('.hl-row[data-c] input')) n.checked = selected.has(n.closest('.hl-row').dataset.c); }, paint: () => hlSync(bd) });
    $('hlSel').addEventListener('click', () => {
      const sel = Array.from(bd.querySelectorAll('.hl-row[data-c] input:checked')).map(c => c.closest('.hl-row').dataset.c);
      if (!sel.length) return;
      HL.undo = lpSnapshot();
      const n = lpPrune(sel, false);
      HL.results = HL.results.filter(r => sel.indexOf(r.canon) < 0);
      errorLine.textContent = 'Pruned ' + sel.length + ' dead link' + (sel.length === 1 ? '' : 's') + ' (' + n + ' saved entries removed). “Undo last prune” in Library health restores them.';
      $('hlList')._sig = null; hlPaint(bd); $('hlUndo').disabled = false;
    });
    $('hlUndo').addEventListener('click', () => { if (!HL.undo) return; lpRestore(HL.undo); HL.undo = null; $('hlUndo').disabled = true; errorLine.textContent = 'Lists restored.'; $('hlList')._sig = null; hlPaint(bd); });
    hlPaint(bd);
    return bd;
  }

  // ——— Menu, palette ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#hlBtn')) {
        [['hlBtn', 'Library health: dead links & duplicates…', () => hlOpen()], ['tgBtn', 'Tags…', () => tagsOpen()]].forEach(([id, t, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b); });
      }
      [
        { label: 'Library health: find dead links & duplicates, prune…', run: () => hlOpen(), hay: 'dead link duplicate clean prune deleted private library' },
        { label: 'Tags: manager, colours…', run: () => tagsOpen(), hay: 'tag color colour rename auto' }
      ].forEach(x => deckPaletteExtra.push(x));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:359', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      autoTags: (u, label) => autoTags({ url: u, label: label || '' }), allTags: (u) => allTags((favorites || []).find(f => f.url === u) || { url: u }),
      tagColor: (t) => tagColor(t), tagSplit: (q) => tagSplit(q), tagBar: () => { tagPaint(); const b = document.getElementById('tagBar'); return b ? Array.from(b.querySelectorAll('.tg-chip')).map(c => c.dataset.t) : []; },
      libDupes: () => lpDuplicates().length, libCollect: () => Object.values(lpCollect()).map(e => ({ url: e.url, where: e.where })),
      libPrune: (canons, dupes) => lpPrune(canons, dupes), libSnapshot: () => lpSnapshot(), libRestore: (s) => lpRestore(s),
      healthOpen: () => { hlOpen(); return true; }, tagsOpen: () => { tagsOpen(); return true; },
      favAdd: (url, label, tags) => { let fl = label || url; try { if (typeof deckFriendlyLabel === 'function') fl = deckFriendlyLabel(url, fl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:368', e); } favorites.push({ url, label: fl, kind: (parseUrl(url) || {}).kind || '', tags: tags || [] }); saveFavorites(); renderFavorites(); return favorites.length; },
      favList: () => favorites.map(f => f.url), listsSummary: () => ({ fav: favorites.length, recent: recent.length, queue: ytQueue.length, wl: watchLater.length, pl: Object.keys(deckPlaylists).map(n => deckPlaylists[n].length) }),
      wlAdd: (u, l) => deckWLAdd(u, l, ''), plAdd: (n, items) => deckPlAddItems(n, items), queuePush: (u, l) => { ytQueue.push({ url: u, label: l || u }); saveQueue(); renderQueue(); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('61-library-pro:372', e); }
