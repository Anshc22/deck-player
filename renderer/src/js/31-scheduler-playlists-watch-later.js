  // ——— Recording scheduler: auto-record a channel when it goes live in a window ———
  var SCHED_KEY = 'deck_recsched_v1';
  var deckSched = [];
  try { deckSched = JSON.parse(deckLS(SCHED_KEY) || '[]') || []; } catch (e) { deckSched = []; }
  function deckSchedSave() { deckLS(SCHED_KEY, JSON.stringify(deckSched)); }
  var deckSchedArm = { stream: null };
  var deckSchedRec = { active: false, entry: null, rec: null, chunks: [], crop: null, slot: -1, ext: '.mp4', mime: '' };
  async function deckCheckLiveUrl(url) {
    try {
      var p = parseUrl(url);
      if (!p) return 'unk';
      if (p.kind === 'kick' && p.channel && window.deck && window.deck.fetchJson) {
        var kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel));
        if (kr && kr.ok && kr.data) return kr.data.livestream ? 'on' : 'off';
        return 'unk';
      }
      if (p.kind === 'twitch' && p.channel && deckTwitchReads() && window.deck && window.deck.fetchJson) {
        var tr = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(String(p.channel).toLowerCase()));
        if (tr && tr.ok && tr.data) {
          var arr = Array.isArray(tr.data.data) ? tr.data.data : [];
          return arr.length ? 'on' : 'off';
        }
        return 'unk';
      }
      if ((p.kind === 'youtube-channel' || p.kind === 'youtube') && window.deck && window.deck.ytChannelLive) {
        var yr = await window.deck.ytChannelLive(p.channel || p.legacy || p.id || url);
        if (yr && yr.ok && (yr.live || yr.page === true)) return yr.live ? 'on' : 'off';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:29', e); }
    return 'unk';
  }
  function deckSchedParseTime(str) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
    if (!m) return null;
    return Math.min(1439, (+m[1]) * 60 + (+m[2]));
  }
  function deckSchedInWindow(e, d) {
    d = d || new Date();
    if (e.days && e.days.length && e.days.indexOf(d.getDay()) < 0) return false;
    var mins = d.getHours() * 60 + d.getMinutes();
    var s = e.startMin != null ? e.startMin : 0;
    var en = e.endMin != null ? e.endMin : 1439;
    if (s <= en) return mins >= s && mins <= en;
    return mins >= s || mins <= en; // window wraps midnight
  }
  async function deckSchedTick() {
    if (!deckSched.length) return;
    for (var k = 0; k < deckSched.length; k++) {
      var e = deckSched[k];
      if (!e || e.enabled === false) continue;
      try {
        if (deckSchedRec.active && deckSchedRec.entry === e) {
          if (!deckSchedInWindow(e)) { deckSchedStopRec('window ended'); continue; }
          var st = await deckCheckLiveUrl(e.url);
          if (st === 'off') deckSchedStopRec('stream went offline');
          continue;
        }
        if (deckSchedRec.active || !deckSchedInWindow(e)) continue;
        var live = await deckCheckLiveUrl(e.url);
        if (live === 'on') await deckSchedStartRec(e);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:61', err); }
    }
  }
  setInterval(function() { deckSchedTick(); }, 45000);
  setTimeout(function() { deckSchedTick(); }, 20000);

  try {
    var plShare = document.getElementById('plShareBtn');
    if (plShare) plShare.addEventListener('click', async function() {
      var sel = document.getElementById('plSelect');
      var name = sel && sel.value;
      if (!name || !deckPlaylists[name]) { errorLine.textContent = 'Pick a playlist to share.'; return; }
      var code = deckPlEncode(name, deckPlaylists[name]);
      try { await navigator.clipboard.writeText(code); errorLine.textContent = 'Share code for "' + name + '" copied + JSON downloaded.'; }
      catch (e) { askText('Share code — copy it', code); }
      try {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify({ name: name, items: deckPlaylists[name] }, null, 2)], { type: 'application/json' }));
        a.download = 'deck-playlist-' + deck26Slug(name) + '.json';
        document.body.appendChild(a); a.click();
        setTimeout(function() { URL.revokeObjectURL(a.href); a.remove(); }, 600);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:82', e); }
    });
    var plImport = document.getElementById('plImportBtn');
    if (plImport) plImport.addEventListener('click', async function() {
      var txt = await askText('Import playlist', '', 'Paste a deckpl1. share code, raw JSON {"name","items":[...]}, or an https:// URL to a JSON file.');
      if (txt === null || !txt.trim()) return;
      var data = null;
      if (/^https?:\/\//i.test(txt.trim())) {
        try {
          errorLine.textContent = 'Fetching playlist…';
          var r = await window.deck.fetchText(txt.trim());
          data = deckPlDecode((r && (r.text || r.body)) || (typeof r === 'string' ? r : ''));
        } catch (e) { data = null; }
      } else {
        data = deckPlDecode(txt);
      }
      if (!data || !Array.isArray(data.items)) { errorLine.textContent = 'Could not parse that playlist.'; return; }
      var name2 = String(data.name || 'imported').slice(0, 60);
      deckPlaylists[name2] = data.items.filter(function(it) { return it && it.url; }).map(function(it) { return { url: it.url, label: it.label || it.url, id: it.id }; });
      deckPlSave(); deckPlRefreshSelect();
      errorLine.textContent = 'Imported playlist "' + name2 + '" (' + deckPlaylists[name2].length + ' items).';
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:104', e); }

  // ——— Smart queue: fill the queue from followed live channels ("play all live") ———
  try {
    var qlb = document.getElementById('queueLiveBtn');
    if (qlb) qlb.addEventListener('click', async function(e) {
      e.stopPropagation();
      errorLine.textContent = 'Finding live favorites…';
      try { await refreshLiveBadges(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:111', err); }
      var live = favorites.filter(function(f) { return liveStatus[f.url] === 'on'; });
      if (!live.length) { errorLine.textContent = 'No favorites are live right now.'; return; }
      var entries = live.filter(function(f) { return !slots.some(function(s) { return deckQueueItemMatchesSlot(f, s); }); }).map(function(f) { return { url: f.url, label: f.label }; });
      if (!entries.length) { errorLine.textContent = 'All live favorites are already playing.'; return; }
      if (typeof deckAddManyMenuOpen === 'function') {
        deckAddManyMenuOpen(qlb, entries, { emptyText: 'All live favorites are already playing.' });
        return;
      }
      var added = 0;
      var hadQueue = ytQueue.length > 0;
      entries.forEach(function(f) {
        if (deckInQueue(f.url) < 0 && deckQueueAddItem(f.url, f.label) === 'added') added++;
      });
      if (!hadQueue) ytQueueIndex = 0;
      saveQueue(); renderQueue();
      errorLine.textContent = added ? ('Queued ' + added + ' live favorite(s).') : 'All live favorites are already playing or queued.';
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:128', e); }

  // ——— Named playlists: save queue, import/export JSON/URL, clipboard share codes ———
  var PL_KEY = 'deck_playlists_v1';
  var deckPlaylists = Object.create(null);
  try { deckPlaylists = DeckLibraryData.playlists(JSON.parse(localStorage.getItem(PL_KEY) || '{}')); } catch (e) { deckPlaylists = Object.create(null); }
  function deckPlSave() { try { const raw=JSON.stringify(deckPlaylists);localStorage.setItem(PL_KEY,raw);deckCollectionChanged('playlists',raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:134', e); } }
  try { deckPlSave = deckHookable('playlistsSave', deckPlSave); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:135', e); }   // hooks: 01a
  function deckPlRefreshSelect() {
    var sel = document.getElementById('plSelect');
    if (!sel) return;
    var cur = sel.value;
    sel.innerHTML = '<option value="">Playlists…</option>';
    Object.keys(deckPlaylists).sort().forEach(function(name) {
      var o = document.createElement('option');
      o.value = name;
      o.textContent = name + ' (' + deckPlaylists[name].length + ')';
      sel.appendChild(o);
    });
    if (deckPlaylists[cur]) sel.value = cur;
  }
  function deckPlEncode(name, items) {
    return 'deckpl1.' + btoa(unescape(encodeURIComponent(JSON.stringify({ name: name, items: items }))));
  }
  function deckPlDecode(txt) {
    txt = String(txt || '').trim();
    if (!txt) return null;
    if (txt.indexOf('deckpl1.') === 0) {
      try { return JSON.parse(decodeURIComponent(escape(atob(txt.slice(8))))); } catch (e) { return null; }
    }
    try { return JSON.parse(txt); } catch (e) { return null; }
  }
  try {
    var qSavePl = document.getElementById('qSavePlBtn');
    if (qSavePl) qSavePl.addEventListener('click', async function() {
      var idxs = deckQueueSelectedIdx();
      var items = (idxs.length ? idxs.map(function(i) { return ytQueue[i]; }).filter(Boolean) : ytQueue.slice());
      if (!items.length) { errorLine.textContent = 'Queue is empty — nothing to save.'; return; }
      var name = await askText('Save playlist as', 'playlist ' + (Object.keys(deckPlaylists).length + 1));
      if (!name) return;
      deckPlaylists[name] = items.map(function(it) { return { url: it.url, label: it.label, id: it.id }; });
      deckPlSave(); deckPlRefreshSelect();
      errorLine.textContent = 'Playlist "' + name + '" saved (' + items.length + ' items).';
    });
    var plLoad = document.getElementById('plLoadBtn');
    var plLoadTimer = null;
    if (plLoad) {
      plLoad.addEventListener('mousedown', function() {
        plLoadTimer = setTimeout(function() {
          plLoadTimer = null;
          var sel = document.getElementById('plSelect');
          var name = sel && sel.value;
          if (name && deckPlaylists[name]) {
            delete deckPlaylists[name];
            deckPlSave(); deckPlRefreshSelect();
            errorLine.textContent = 'Playlist "' + name + '" deleted.';
          }
        }, 700);
      });
      plLoad.addEventListener('mouseup', function() { if (plLoadTimer) { clearTimeout(plLoadTimer); plLoadTimer = null; } });
      plLoad.addEventListener('click', function() {
        if (plLoadTimer === null) { /* long-press already handled */ }
        var sel = document.getElementById('plSelect');
        var name = sel && sel.value;
        if (!name || !deckPlaylists[name]) { errorLine.textContent = 'Pick a playlist first (hold Load to delete it).'; return; }
        ytQueue = deckPlaylists[name].slice();
        ytQueueIndex = 0;
        saveQueue(); renderQueue();
                errorLine.textContent = 'Loaded playlist "' + name + '" (' + ytQueue.length + ' items).';
      });
    }
    deckPlRefreshSelect();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:201', e); }

  // ——— Queue mastery: multi-select, drag reorder, move top/bottom, remove selected ———
  var qSelected = {};
  const queueRange = window.DeckRangeSelection.create(), queueKeys = new WeakMap(); let queueKeyNext = 0;
  function queueSelectionKey(item) { if (!queueKeys.has(item)) queueKeys.set(item, 'queue-' + ++queueKeyNext); return queueKeys.get(item); }
  function deckQueueSelectedIdx() {
    return ytQueue.map((item, i) => qSelected[queueSelectionKey(item)] ? i : -1).filter(i => i >= 0);
  }
  function deckQueueMoveSelected(toTop) {
    var idxs = deckQueueSelectedIdx();
    if (!idxs.length) { errorLine.textContent = 'Select queue items first (checkboxes).'; return; }
    // Detached windows don't own the queue: forward, main applies.
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try {
        var urls = idxs.map(function(i) { return ytQueue[i] && ytQueue[i].url; }).filter(Boolean);
        urls.forEach(function(u, k) { deckPanelRemote({ type: 'queue-move', url: u, to: toTop ? k : 9999 }); });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:218', e); }
      try { deckSecondarySay('Moving on the main window…'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:219', e); }
      qSelected = {};
      try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:221', e); }
      return;
    }
    var picked = idxs.map(function(i) { return ytQueue[i]; }).filter(Boolean);
    ytQueue = ytQueue.filter(function(it, i) { return idxs.indexOf(i) < 0; });
    ytQueue = toTop ? picked.concat(ytQueue) : ytQueue.concat(picked);
    ytQueueIndex = 0;
    qSelected = {};
    saveQueue(); renderQueue();
    errorLine.textContent = 'Moved ' + picked.length + ' item(s) to the ' + (toTop ? 'top' : 'bottom') + '.';
  }
  function deckQueueRemoveSelected() {
    var idxs = deckQueueSelectedIdx();
    if (!idxs.length) { errorLine.textContent = 'Select queue items first (checkboxes).'; return; }
    // Detached windows don't own the queue: forward, main applies.
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try {
        idxs.map(function(i) { return ytQueue[i] && ytQueue[i].url; }).filter(Boolean)
          .forEach(function(u) { deckPanelRemote({ type: 'queue-remove', url: u }); });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:240', e); }
      try { deckSecondarySay('Removing on the main window…'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:241', e); }
      qSelected = {};
      try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:243', e); }
      return;
    }
    deckSmartFillExcludeItems(idxs.map(function(i) { return ytQueue[i]; }), { aiMemory: true });
    ytQueue = ytQueue.filter(function(it, i) { return idxs.indexOf(i) < 0; });
    ytQueueIndex = Math.min(ytQueueIndex, Math.max(0, ytQueue.length - 1));
    qSelected = {};
    saveQueue(); renderQueue();
  }
  deckHook('renderQueue', '31-scheduler-playlists-watch-later-__renderQueueV26', function(next, args) { const __renderQueueV26 = function() { return next(Array.from(arguments)); }; return (function() {
    if (!Object.values(qSelected).some(Boolean)) queueRange.reset();
    __renderQueueV26();
    try {
      deckQueueRows().forEach(function(row, idx) {
        if (row.querySelector('.q-sel')) return;
        row.draggable = true;
        var sel = document.createElement('input');
        sel.type = 'checkbox';
        sel.className = 'q-sel';
        sel.title = 'Select for move / remove / playlist';
        const selectionKey = queueSelectionKey(ytQueue[idx]); sel.dataset.queueKey = selectionKey;
        sel.checked = !!qSelected[selectionKey];
        sel.addEventListener('click', function(e) {
          e.stopPropagation();
          // Unchecked boxes are hover-only (display: none), so range over visible rows.
          const boxes = [...queueList.querySelectorAll('.q-sel')].filter(n => n === sel || window.DeckRangeSelection.visible(n.closest('.queue-item') || n));
          // CSS grouping preserves queue indexes, but Shift selection must
          // follow the rows the user sees, skipping collapsed sections.
          if (queueList.classList.contains('lg-on')) boxes.sort((a, b) => Number(getComputedStyle(a.closest('.queue-item')).order) - Number(getComputedStyle(b.closest('.queue-item')).order));
          const next = queueRange.apply(boxes.map(n => n.dataset.queueKey), new Set(Object.keys(qSelected).filter(k => qSelected[k])), selectionKey, sel.checked, e.shiftKey).selected;
          qSelected = Object.fromEntries([...next].map(k => [k, true]));
          for (const box of boxes) box.checked = next.has(box.dataset.queueKey);
        });
        sel.addEventListener('change', function() { qSelected[selectionKey] = sel.checked; });
        row.insertBefore(sel, row.firstChild);
        row.addEventListener('dragstart', function(e) {
          try { e.dataTransfer.setData('application/x-deck-qreorder', String(idx)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:279', err); }
        });
        row.addEventListener('dragover', function(e) {
          try {
            if (e.dataTransfer.types.indexOf('application/x-deck-qreorder') >= 0) {
              e.preventDefault();
              e.stopPropagation();
              row.classList.add('drag-over');
            }
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:288', err); }
        });
        row.addEventListener('dragleave', function() { row.classList.remove('drag-over'); });
        row.addEventListener('drop', function(e) {
          row.classList.remove('drag-over');
          var from = parseInt(e.dataTransfer.getData('application/x-deck-qreorder'), 10);
          if (isNaN(from) || from === idx) return;
          e.preventDefault();
          e.stopPropagation();
          // Detached windows don't own the queue: forward, main applies.
          if (typeof deckSecondaryAll === 'function' && deckSecondaryAll() && ytQueue[from]) {
            try { deckPanelRemote({ type: 'queue-move', url: ytQueue[from].url, to: idx }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:299', err); }
            try { deckSecondarySay('Moving on the main window…'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:300', err); }
            return;
          }
          const playingItem = ytQueue[ytQueueIndex];
          var item = ytQueue.splice(from, 1)[0];
          ytQueue.splice(idx, 0, item);
          // Moving another entry across the current one also changes its
          // index. Retain the playing item, not its previous row number.
          ytQueueIndex = playingItem ? ytQueue.indexOf(playingItem) : -1;
          qSelected = {};
          saveQueue(); renderQueue();
        });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:313', e); }
  }).apply(this, args); }, { order: deckWrapperOrder() });
  try {
    var qTop = document.getElementById('qTopBtn');
    if (qTop) qTop.addEventListener('click', function() { deckQueueMoveSelected(true); });
    var qBot = document.getElementById('qBottomBtn');
    if (qBot) qBot.addEventListener('click', function() { deckQueueMoveSelected(false); });
    var qRm = document.getElementById('qRemoveSelBtn');
    if (qRm) qRm.addEventListener('click', deckQueueRemoveSelected);
    renderQueue();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:323', e); }

  // ——— Watch Later: persistent list, distinct from the queue, with check-off ———
  var WL_KEY = 'deck_watchlater_v1';
  var watchLater = [];
  try { watchLater = DeckLibraryData.items(JSON.parse(localStorage.getItem(WL_KEY) || '[]')); } catch (e) { watchLater = []; }
  function deckWLSave() { try { const raw=JSON.stringify(watchLater.slice(0,300));localStorage.setItem(WL_KEY,raw);deckCollectionChanged('watchlater',raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:329', e); } }
  function deckWLAdd(url, label, kind) {
    url = String(url || '').trim();
    if (!url) { errorLine.textContent = 'Nothing to add — load a slot first.'; return false; }
    if (deckWLIndex(url) >= 0) { errorLine.textContent = 'Already in Watch Later.'; return false; }
    let wlLabel = String(label || url).slice(0, 120);
    try { if (typeof deckFriendlyLabel === 'function') wlLabel = deckFriendlyLabel(url, wlLabel); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:335', e); }
    watchLater.unshift({ url: url, label: wlLabel, kind: kind || '', addedAt: Date.now(), done: false });
    deckWLSave(); renderWL();
    let wlName = String(label || url).slice(0, 50);
    try { if (typeof deckFriendlyLabel === 'function') wlName = deckFriendlyLabel(url, wlName); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:339', e); }
    errorLine.textContent = 'Added to Watch Later: ' + wlName;
    return true;
  }
  // Watch Later membership by canonical URL (watch?v= vs youtu.be etc.).
  function deckWLIndex(url) {
    var c = '';
    try { c = deckCanonUrl(url); } catch (e) { c = String(url || ''); }
    for (var i = 0; i < watchLater.length; i++) {
      var w = watchLater[i];
      if (w.url === url) return i;
      try { if (deckCanonUrl(w.url) === c) return i; } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:wli', e); }
    }
    return -1;
  }
  function deckWLHas(url) { return deckWLIndex(url) >= 0; }
  function deckWLRemove(url) {
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'watchlater-remove', url: url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:wlr', e); }
      try { deckSecondarySay('Removing from Watch Later on the main window…'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:wlr2', e); }
      return true;
    }
    var at = deckWLIndex(url);
    if (at < 0) { errorLine.textContent = 'Not in Watch Later.'; return false; }
    var gone = watchLater.splice(at, 1)[0];
    deckWLSave(); renderWL();
    var nm = String(gone.label || gone.url).slice(0, 50);
    try { if (typeof deckFriendlyLabel === 'function') nm = deckFriendlyLabel(gone.url, nm); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:wlr3', e); }
    errorLine.textContent = 'Removed from Watch Later: ' + nm;
    return true;
  }
  function deckWLAddActive() {
    var s = slots[activeSlot];
    if (!s || !s.url) { errorLine.textContent = 'Active slot is empty.'; return; }
    deckWLAdd(s.url, s.label, s.kind || (s.parsed && s.parsed.kind) || '');
  }
  async function deckWLImportYouTube() {
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) { errorLine.textContent = 'Import Watch Later on the main window.'; return { ok: false, error: 'secondary window' }; }
    errorLine.textContent = 'Importing YouTube Watch Later…';
    try {
      const r = await window.deck.playlistImportYoutube('WL');
      if (!r || r.ok === false) throw Error((r && r.error) || 'YouTube returned no items.');
      const items = Array.isArray(r.items) ? r.items : [];
      const WL_CAP = 300;
      const seen = new Set();
      const fresh = [];
      const now = Date.now();
      for (const it of items) {
        if (!it || !it.url || deckWLIndex(it.url) >= 0) continue;
        let canon = it.url;
        try { canon = deckCanonUrl(it.url); } catch (_) {}
        if (seen.has(canon)) continue;
        seen.add(canon);
        fresh.push({ url: it.url, label: String(it.label || it.url).slice(0, 120), kind: 'youtube', addedAt: now, done: false });
      }
      const room = Math.max(0, WL_CAP - watchLater.length);
      const toAdd = fresh.slice(0, room);
      const capped = fresh.length > toAdd.length || !!r.truncated;
      if (toAdd.length) {
        watchLater = toAdd.concat(watchLater);
        deckWLSave();
        renderWL();
      }
      const added = toAdd.length;
      errorLine.textContent = added
        ? 'Imported ' + added + ' new Watch Later item(s) from YouTube' + (capped ? ' (Watch Later is capped at ' + WL_CAP + ' items)' : '') + (r.partial ? ' — stopped early: ' + r.error : '') + '.'
        : (room === 0 && fresh.length > 0
          ? 'Watch Later is already at its ' + WL_CAP + '-item cap — remove items to import more.'
          : 'No new Watch Later items to import from YouTube' + (r.partial ? ' — stopped early: ' + r.error : '') + '.');
      return { ok: true, added, total: items.length, capped };
    } catch (e) {
      const msg = String((e && e.message) || e);
      errorLine.textContent = 'YouTube Watch Later import failed: ' + msg + (/sign|account|cookie|login|connect/i.test(msg) ? '' : ' Connect YouTube in Settings › Accounts, then retry.') + ' (Twitch has no Watch Later API.)';
      return { ok: false, error: msg };
    }
  }
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { wlImportYouTube: deckWLImportYouTube }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:wlimport', e); }
  function renderWL() { if(!DeckPanelRuntime.owns('watchlater'))return;
    var reel = document.getElementById('wlReel');
    var list = document.getElementById('wlList');
    if (!reel || !list) return;
    reel.style.display = watchLater.length ? 'block' : 'none';
    list.innerHTML = '';
    var wlFrag = document.createDocumentFragment();
    watchLater.forEach(function(w) {
      var card = document.createElement('div');
      card.className = 'continue-card wl-card' + (w.done ? ' done' : '');
      card._motionKey = w.url;
      card.innerHTML = '<button type="button" class="cc-x" title="Remove">×</button>' +
        '<div class="cc-head">' + deckAvatarTag(w.url, 18) + (function() { try { return (typeof deckSiteIcon === 'function' && !deckPlatOf(w.url)) ? deckSiteIcon(w.url, w.kind, 'dk-plat-inline') : ''; } catch (e) { return ''; } })() + '<div class="cc-label"></div></div><div class="cc-sub"></div>';
      card.querySelector('.cc-label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(w.url, w.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:360', e); }
        return w.label;
      })();
      let wlPlat = '';
      try {
        const sk = (typeof deckSiteKey === 'function') ? deckSiteKey(w.url, w.kind) : '';
        wlPlat = ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', x: 'X', spotify: 'Spotify', rumble: 'Rumble', tiktok: 'TikTok', dgg: 'DGG', trovo: 'Trovo', facebook: 'Facebook', 'local-video': 'Local file', 'local-audio': 'Local file' })[sk] || '';
        if (!wlPlat) { try { wlPlat = new URL(w.url).hostname.replace(/^www\./, ''); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:367', e2); } }
      } catch (e) { try { wlPlat = ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', local: 'Local file', spotify: 'Spotify' })[typeof deckPlatOf === 'function' ? deckPlatOf(w.url) : ''] || ''; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:368', e2); } }
      let wlWhen = '';
      try { wlWhen = typeof deckAgo === 'function' ? deckAgo(w.addedAt) : deckDate(new Date(w.addedAt)); } catch (e) { wlWhen = deckDate(new Date(w.addedAt)); }
      card.querySelector('.cc-sub').textContent = (w.done ? '✓ watched · ' : '') + (wlPlat ? wlPlat + ' · ' : '') + 'added ' + wlWhen;
      var chk = document.createElement('button');
      chk.type = 'button';
      chk.className = 'wl-check';
      chk.textContent = w.done ? '✓ done' : '○ check off';
      chk.title = 'Toggle watched';
      chk.style.cssText = 'margin-top:6px;background:var(--bg-inset);border:1px solid var(--line);color:var(--text-dim);border-radius:6px;padding:4px 8px;min-height:20px;cursor:pointer;font-size:calc(11px * var(--font-scale, 1));';
      chk.addEventListener('click', function(e) {
        e.stopPropagation();
        w.done = !w.done;
        deckWLSave(); renderWL();
      });
      card.appendChild(chk);
      card.addEventListener('click', function(e) {
        if (e.target.classList.contains('cc-x') || e.target.classList.contains('wl-check')) return;
        input.value = w.url;
        loadUrl(w.url, activeSlot);
        if (!w.done) { w.done = true; deckWLSave(); setTimeout(renderWL, 800); }
      });
      card.querySelector('.cc-x').addEventListener('click', function(e) {
        e.stopPropagation();
        watchLater = watchLater.filter(function(x) { return x.url !== w.url; });
        deckWLSave(); renderWL();
      });
      wlFrag.appendChild(card);
    });
    list.appendChild(wlFrag);
  }
  try {
    var wlAddBtn = document.getElementById('wlAddBtn');
    if (wlAddBtn) wlAddBtn.addEventListener('click', deckWLAddActive);
    if (wlAddBtn && !document.getElementById('wlImportBtn')) {
      var wlImportBtn = document.createElement('button');
      wlImportBtn.type = 'button'; wlImportBtn.id = 'wlImportBtn'; wlImportBtn.className = wlAddBtn.className || 'pin-btn';
      wlImportBtn.textContent = 'Import YT Watch Later';
      wlImportBtn.title = 'Import your YouTube Watch Later list (needs YouTube connected in Settings › Accounts). Twitch has no Watch Later API.';
      wlImportBtn.style.cssText = 'margin-left:6px;';
      wlImportBtn.addEventListener('click', function() { deckWLImportYouTube(); });
      wlAddBtn.after(wlImportBtn);
    }
    var wlClearDone = document.getElementById('wlClearDone');
    if (wlClearDone) wlClearDone.addEventListener('click', function() {
      var n = watchLater.filter(function(w) { return w.done; }).length;
      watchLater = watchLater.filter(function(w) { return !w.done; });
      deckWLSave(); renderWL();
      errorLine.textContent = n ? ('Cleared ' + n + ' watched item(s).') : 'No watched items to clear.';
    });
    if (typeof deckBootDone !== 'undefined' && deckBootDone) renderWL();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:409', e); }

  // Key-free YouTube search fallback (the RSS feed 404s and watch-page
  // related is bot-walled). Parses /results HTML for video renderers.
  // Shorts on a YouTube page: linked as /shorts/<id> or opened through a
  // reelWatchEndpoint. Up Next skips them (vertical clips, not "next" videos).
  function deckYTShortIds(src) {
    const ids = {};
    try {
      String(src || '').replace(/\/shorts\/([A-Za-z0-9_-]{11})/g, (m, id) => { ids[id] = true; return m; });
      String(src || '').replace(/"reelWatchEndpoint"\s*:\s*\{\s*"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/g, (m, id) => { ids[id] = true; return m; });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:420', e); }
    return ids;
  }
  // "19,539 views" / {"runs":[{"text":"2,094"},{"text":" watching"}]} /
  // "4K views" → { n, watching }.
  function deckViewsFromText(src) {
    const num = (t) => {
      const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
      if (!m) return null;
      const k = { K: 1e3, M: 1e6, B: 1e9 }[String(m[2] || '').toUpperCase()] || 1;
      return Math.round(parseFloat(m[1]) * k);
    };
    try {
      let m = src.match(/"viewCountText"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"([\d,.]+[KMB]?)"\s*\}\s*,\s*\{\s*"text"\s*:\s*" watching/);
      if (m) return { n: num(m[1]), watching: true };
      m = src.match(/"viewCountText"\s*:\s*\{\s*"simpleText"\s*:\s*"([\d,.]+[KMB]?) views?"/);
      if (m) return { n: num(m[1]), watching: false };
      m = src.match(/"(?:content|text|simpleText)"\s*:\s*"([\d,.]+[KMB]?) (views?|watching)"/);
      if (m) return { n: num(m[1]), watching: m[2] === 'watching' };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:439', e); }
    return { n: null, watching: false };
  }
  // Keep each result's labels and live flags inside its own JSON object.
  function deckYTResultObject(src, start) {
    let depth = 0, quoted = false, escaped = false;
    const end = Math.min(src.length, start + 100000);
    for (let i = start; i < end; i++) {
      const ch = src[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) return src.slice(start, i + 1);
    }
    return '';
  }
  function deckParseYTSearch(html, excludeId) {
    const out = [], seen = {};
    try {
      const src = String(html || '');
      if (!src) return out;
      if (excludeId) seen[excludeId] = true;
      if (!deckShowShorts()) Object.assign(seen, deckYTShortIds(src));   // Settings: show Shorts
      const re = /"videoRenderer"\s*:\s*\{"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/g;
      let m;
      while ((m = re.exec(src)) && out.length < 24) {
        const vid = m[1];
        if (!vid || seen[vid]) continue;
        const win = deckYTResultObject(src, src.indexOf('{', m.index));
        if (!win) continue;
        let title = null;
        let tm = win.match(/"title"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (!tm) tm = win.match(/"title"\s*:\s*\{\s*"simpleText"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (tm) { try { title = JSON.parse('"' + tm[1] + '"'); } catch (e) { title = tm[1]; } }
        let channel = null;
        const cm = win.match(/"longBylineText"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/) ||
          win.match(/"shortBylineText"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/) ||
          win.match(/"ownerText"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (cm) { try { channel = JSON.parse('"' + cm[1] + '"'); } catch (e) { channel = cm[1]; } }
        if (!title && !channel) continue;
        // Upcoming premieres/scheduled streams: flag so rows skip the
        // thumbnail (preview pane still shows it) instead of a grey box.
        const upcoming = /upcomingEventData|"text"\s*:\s*"(Upcoming|Premiere|Scheduled|Remind me)"/i.test(win);
        // Upload age + length, read only from this result (not the next one).
        const own = win;
        const ago = (own.match(/"publishedTimeText"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]{1,40})"/) || [])[1] || '';
        const len = (own.match(/"lengthText"\s*:\s*\{[^{}]*?"simpleText"\s*:\s*"(\d{1,2}(?::\d{2}){1,2})"/) || [])[1] || '';
        const views = deckViewsFromText(own);
        const live = !upcoming && (views.watching || /"(?:text|style)"\s*:\s*"LIVE"/.test(own));
        seen[vid] = true;
        out.push({ videoId: vid, title: title || ('YouTube · ' + vid), channel: channel || '',
          thumb: 'https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg', live, upcoming, ago, len, views: views.n, watching: views.watching,
          pastLive: /^streamed/i.test(ago) });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:496', e); }
    return out;
  }
  // Key-free YouTube "related" from the watch page's secondary results
  // (mixed channels, not just the same creator). Heuristic regex over
  // ytInitialData — titles/channels/thumbs/live badges.
  function deckParseYTRelated(html, excludeId) {    const out = [], seen = {};
    try {
      const src = String(html || '');
      if (!src) return out;
      if (!deckShowShorts()) Object.assign(seen, deckYTShortIds(src));   // Settings: show Shorts
      const re = /"(?:compactVideoRenderer|compactRadioRenderer|lockupViewModel|videoLockup)"\s*:\s*\{/g;
      let m;
      while ((m = re.exec(src)) && out.length < 30) {
        const win = deckYTResultObject(src, src.indexOf('{', m.index));
        const vid = (win.match(/"(?:videoId|contentId)"\s*:\s*"([A-Za-z0-9_-]{11})"/) || [])[1];
        if (!vid || vid === excludeId || seen[vid]) continue;
        let title = null;
        let tm = win.match(/"title"\s*:\s*\{\s*"simpleText"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (!tm) tm = win.match(/"title"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (tm) { try { title = JSON.parse('"' + tm[1] + '"'); } catch (e) { title = tm[1]; } }
        let channel = null;
        const cm = win.match(/"longBylineText"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/) ||
          win.match(/"shortBylineText"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (cm) { try { channel = JSON.parse('"' + cm[1] + '"'); } catch (e) { channel = cm[1]; } }
        let thumb = null;
        const hm = win.match(/https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/(mqdefault|hqdefault|sddefault|default)\.jpg/);
        if (hm) thumb = hm[0];
        const upcoming = /upcomingEventData|"text"\s*:\s*"(Upcoming|Premiere|Scheduled|Remind me)"/i.test(win);
        if (!title && !channel) continue;
        const vw = deckViewsFromText(win);
        const live = !upcoming && (vw.watching || /"text"\s*:\s*"LIVE"|"style"\s*:\s*"LIVE"/.test(win));
        const ago = (win.match(/"publishedTimeText"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]{1,40})"/) || [])[1] || '';
        const len = (win.match(/"lengthText"\s*:\s*\{[^{}]*?"simpleText"\s*:\s*"(\d{1,2}(?::\d{2}){1,2})"/) || [])[1] || '';
        seen[vid] = true;
        out.push({ videoId: vid, title: title || ('YouTube · ' + vid), channel: channel || '', thumb: thumb || ('https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg'), live, upcoming, ago, len, pastLive: /^streamed/i.test(ago), views: vw.n, watching: vw.watching });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:533', e); }
    return out;
  }
  async function deckRelatedFetch(slot) {
    const fetchGen = ++deckRelFetchGen;
    var s = slots[slot];
    // Fallbacks when the slot array isn't populated here (stale index, etc):
    // any loaded slot, else derive YouTube state from the visible iframe.
    if ((!s || !s.parsed) && typeof slot === 'number') {
      try {
        for (let k = 0; k < MAX_SLOTS; k++) {
          if (slots[k] && slots[k].parsed && slots[k].url) { slot = k; s = slots[k]; break; }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:546', e); }
    }
    if ((!s || !s.parsed)) {
      try {
        // DOM fallback: derive YouTube state from any visible embed when the
        // slot array isn't populated here.
        const frs = document.querySelectorAll('.screen-frame iframe[src*="youtube.com/embed"]');
        for (let fi = 0; fi < frs.length; fi++) {
          const m = frs[fi] && frs[fi].src && String(frs[fi].src).match(/\/embed\/([A-Za-z0-9_-]{11})/);
          if (m) {
            s = { url: 'https://www.youtube.com/watch?v=' + m[1], label: 'YouTube', parsed: { kind: 'youtube', id: m[1] } };
            try {
              const ffr = frs[fi].closest ? frs[fi].closest('.screen-frame') : null;
              const ds = ffr && ffr.getAttribute('data-slot');
              if (ds != null && ds !== '') slot = parseInt(ds, 10) || slot;
            } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:561', e2); }
            break;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:565', e); }
    }
    var p = s && s.parsed;
    const expectedSlotUrl = slots[slot] && slots[slot].url;
    deckRelFor = (s && typeof slot === 'number') ? slot : activeSlot;
    if (!p) {
      // No slot state — still offer the user's own library (recent/favorites)
      // rather than a dead panel.
      try {
        const seen = {};
        const src = ((typeof recent !== 'undefined' ? recent : []).concat(typeof favorites !== 'undefined' ? favorites : []));
        const items = [];
        src.forEach(function(it) {
          try {
            const u = String(it.url || '');
            if (!u || seen[u]) return;
            seen[u] = true;
            let tag = '', thumb = '';
            try {
              const pm = parseUrl(u);
              if (pm && pm.kind === 'youtube' && pm.id) { tag = 'video'; thumb = 'https://i.ytimg.com/vi/' + pm.id + '/mqdefault.jpg'; }
              else if (pm && (pm.kind === 'twitch-vod' || pm.kind === 'kick-vod')) tag = 'vod';
              else if (pm && pm.kind === 'twitch-clip') tag = 'video';
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:588', e); }
            items.push({ url: u, title: it.label || u, sub: 'From your library', tag: tag || undefined, thumb, liveAt: (it.liveAt || null) });
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:590', e); }
        });
        if (fetchGen !== deckRelFetchGen) return false;
        deckRelItems = items.slice(0, 40);
        renderRelated();
      } catch (e) { deckRelItems = []; renderRelated(); }
      return;
    }
    try {
      if (!p.channel && p.video && deckVodChannel[p.video]) p = Object.assign({}, p, { channel: deckVodChannel[p.video] });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:600', e); }
    deckRelItems = null;
    renderRelated();
    const channelLives = deckRelChannelLives(p);
    var items = [];
    try {
      if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && (p.id || p.channelId || p.handle || p.legacy)) {
        // Mixed suggestions: same-channel uploads + your own library
        // (recent/favorites are topically adjacent and need no key) + key-free
        // related scrape + API search last. Interleaved so the panel is a mix,
        // not a channel dump.
        var mine = [];
        try {
          if (window.deck && window.deck.ytChannelVideos) {
            var targetV = p.id || p.channelId || ('@' + (p.handle || p.legacy));
            var cv = await window.deck.ytChannelVideos(targetV);
            if (cv && cv.ok && cv.videos && cv.videos.length) {
              cv.videos.forEach(function(v) {
                if (!v.videoId || v.videoId === p.id || (v.short && !deckShowShorts())) return;
                var when = '';
                try { when = v.published ? deckDate(new Date(v.published)) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:620', e); }
                mine.push({ url: 'https://www.youtube.com/watch?v=' + v.videoId, title: v.title || ('YouTube · ' + v.videoId),
                  sub: 'Same channel' + (when ? ' · ' + when : ''), tag: v.upcoming ? 'upcoming' : v.live ? 'live' : 'video',
                  upcoming: !!v.upcoming, live: !!v.live, pastLive: v.pastLive, pubMs: Date.parse(v.published) || null, views: v.views || null,
                  thumb: v.thumb || ('https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg') });
              });
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:628', e); }
        var rel = [];
        try {
          if (p.id && window.deck && window.deck.fetchText) {
            var rh = await window.deck.fetchText('https://www.youtube.com/watch?v=' + encodeURIComponent(p.id));
            var rtxt = rh && (rh.text || rh);
            if (typeof rtxt !== 'string' && rh) { try { rtxt = JSON.stringify(rh).slice(0, 2000000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:634', e); } }
            if (typeof rtxt === 'string' && rtxt) {
              deckParseYTRelated(rtxt, p.id).forEach(function(v) {
                rel.push({ url: 'https://www.youtube.com/watch?v=' + v.videoId, title: v.title, channel: v.channel || '', views: v.views, watching: v.watching,
                  sub: (v.channel || 'YouTube') + (v.live ? ' · LIVE' : ''), tag: v.upcoming ? 'upcoming' : v.live ? 'live' : 'video',
                  upcoming: !!v.upcoming, pastLive: !!v.pastLive, ago: v.ago, len: v.len, thumb: v.thumb });
              });
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:643', e); }
        // Search content evidence, never words lifted from a sensational title.
        var searched = [], author = '';
        try {
          if(window.deck?.fetchText){
            const queries=await deckContentQueries(s,fetchGen);
            if(fetchGen!==deckRelFetchGen||slots[slot]?.url!==expectedSlotUrl)return false;
            const seenS = {};
            for (let qi = 0; qi < queries.length; qi++) {
              if (qi > 0 && searched.length >= 24) break;
              const sh = await window.deck.fetchText('https://www.youtube.com/results?search_query=' + encodeURIComponent(queries[qi]));
              let stxt = sh && (sh.text || sh);
              if (typeof stxt !== 'string' && sh) { try { stxt = JSON.stringify(sh).slice(0, 2000000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:669', e); } }
              if (typeof stxt !== 'string' || !stxt) continue;
              deckParseYTSearch(stxt, p.id).forEach(function(v) {
                if (!v.videoId || seenS[v.videoId]) return;
                seenS[v.videoId] = true;
                const sameCh = !!(author && v.channel && String(v.channel).toLowerCase() === author.toLowerCase());
                const it = { url: 'https://www.youtube.com/watch?v=' + v.videoId, title: v.title,
                  sub: (v.upcoming ? 'Upcoming · ' : '') + (sameCh ? 'Same channel' : (v.channel || 'YouTube')), tag: v.upcoming ? 'upcoming' : v.live || v.watching ? 'live' : 'video',
                  thumb: v.thumb, upcoming: !!v.upcoming, channel: v.channel || '', ago: v.ago, len: v.len, views: v.views, watching: v.watching, pastLive: !!v.pastLive };
                if (sameCh) mine.push(it); else searched.push(it);
              });
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:682', e); }
        // Interleave: 2 related/other-channel videos, then 1 from the same
        // channel, so the list is a mix; whichever runs out, the other fills
        // the rest (up to 40). Library items are not mixed in (Up Next is
        // discovery, not history).
        var mineQ = mine.slice();
        var othersQ = [];
        (function() { const a = rel.slice(), b = searched.slice(); while (a.length || b.length) { if (a.length) othersQ.push(a.shift()); if (b.length) othersQ.push(b.shift()); } })();
        // Shorts that search lists as plain videos (no /shorts/ link on the
        // page): main checks youtube.com/shorts/<id>. Capped at 5s so Up
        // Next never hangs on it.
        try {
          if (window.deck && window.deck.ytShorts && !deckShowShorts()) {
            const idOf = (it) => { try { const pm = parseUrl(it.url); return pm && pm.id; } catch (e) { return null; } };
            const ids = mineQ.concat(othersQ).map(idOf).filter(Boolean);
            const r = await Promise.race([window.deck.ytShorts(ids), new Promise(res => setTimeout(() => res(null), 5000))]);
            if (r && r.shorts && r.shorts.length) {
              const sh = {};
              r.shorts.forEach(id => { sh[id] = true; });
              mineQ = mineQ.filter(it => !sh[idOf(it)]);
              othersQ = othersQ.filter(it => !sh[idOf(it)]);
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:705', e); }
        var seenU = {};
        try { if (p.id) seenU[p.id] = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:707', e); }
        function pushRel(it) {
          try {
            const pm = parseUrl(it.url);
            const vid = pm && pm.id;
            if (vid && seenU[vid]) return;
            if (vid) seenU[vid] = true;
            items.push(it);
          } catch (e) { items.push(it); }
        }
        while ((mineQ.length || othersQ.length) && items.length < 40) {
          for (let k = 0; k < 2 && othersQ.length; k++) pushRel(othersQ.shift());
          if (mineQ.length) pushRel(mineQ.shift());
        }
        if (!items.length) {
          var key = String(appSettings.youtubeApiKey || '').trim();
          if (!key) { items.push({ info: 'No suggestions found (same-channel: ' + mine.length + ', related: ' + rel.length + ' — a YouTube API key widens the search).' }); }
          else {
            var q=(await deckContentQueries(s,fetchGen))[0];
            if(!q)items.push({info:'Content details are not available yet. Platform-related and channel suggestions remain available; refresh after captions or metadata load.'});
            var sr2=q?await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=20&q='+encodeURIComponent(q)+'&key='+encodeURIComponent(key)):null;
            ((sr2 && sr2.data && sr2.data.items) || []).forEach(function(it) {
              if (it.id && it.id.videoId && it.id.videoId !== p.id) {
                items.push({ url: 'https://www.youtube.com/watch?v=' + it.id.videoId, title: it.snippet.title,
                  sub: it.snippet.channelTitle, tag: it.snippet.liveBroadcastContent === 'upcoming' ? 'upcoming' : it.snippet.liveBroadcastContent === 'live' ? 'live' : 'video',
                  thumb: it.snippet.thumbnails && it.snippet.thumbnails.default && it.snippet.thumbnails.default.url });
              }
            });
          }
        }
      } else if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && p.channel) {
        var sr2 = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(String(p.channel).toLowerCase()));
        var st0 = sr2 && sr2.data && sr2.data.data && sr2.data.data[0];
        if (st0 && st0.game_id) {
          var gr = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?game_id=' + encodeURIComponent(st0.game_id) + '&first=20');
          ((gr && gr.data && gr.data.data) || []).forEach(function(v) {
            if (String(v.user_login).toLowerCase() !== String(p.channel).toLowerCase()) {
              items.push({ url: 'https://www.twitch.tv/' + v.user_login, title: v.title,
                sub: 'LIVE · ' + v.user_name, views: v.viewer_count || 0, watching: true, tag: 'live',
                thumb: (v.thumbnail_url || '').replace('{width}', '320').replace('{height}', '180') });
            }
          });
        }
        var ur = await window.deck.fetchJson('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(String(p.channel).toLowerCase()));
        var u0 = ur && ur.data && ur.data.data && ur.data.data[0];
        if (u0) {
          var vr = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?user_id=' + u0.id + '&type=archive&first=30');
          ((vr && vr.data && vr.data.data) || []).forEach(function(v) {
            items.push({ url: 'https://www.twitch.tv/videos/' + v.id, title: v.title, sub: 'VOD · ' + (v.duration || '') + ' · ' + deckFmtDate(v.created_at), tag: 'vod', pastLive: true, liveAt: v.created_at || null,
              thumb: (v.thumbnail_url || '').replace('%{width}', '320').replace('%{height}', '180') });
          });
        }
        // Backfill same game so the rail fills to the brim when the channel has few VODs.
        try {
          if (items.length < 40 && twitchClientId() && u0 && u0.id) {
            var _gid = null;
            try { var _cd = await twitchHelix('channels?broadcaster_id=' + encodeURIComponent(u0.id)); _gid = _cd && _cd.data && _cd.data[0] && _cd.data[0].game_id; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:763', e2); }
            if (_gid) {
              var _gv = await twitchHelix('videos?game_id=' + encodeURIComponent(_gid) + '&type=archive&first=30&sort=time');
              (((_gv && _gv.data) || [])).forEach(function(v) {
                if (items.length >= 40) return;
                items.push({ url: 'https://www.twitch.tv/videos/' + v.id, title: v.title || ('Twitch VOD ' + v.id), sub: 'VOD · ' + (v.user_name ? v.user_name + ' · ' : '') + deckFmtDur(v.duration) + ' · ' + deckFmtDate(v.created_at), thumb: String(v.thumbnail_url || '').replace('%{width}', '320').replace('%{height}', '180').replace('{width}', '320').replace('{height}', '180'), tag: 'vod', pastLive: true, liveAt: v.created_at || null, dur: v.duration || null });
              });
            }
          }
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:772', e2); }
      } else if ((p.kind === 'kick' || p.kind === 'kick-vod') && p.channel) {
        var kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel) + '/videos');
        var karr = (kr && kr.data) || [];
        if (!Array.isArray(karr)) karr = [];
        // Backfill: same-category live + other channels so the rail is full even for small channels.
        try {
          var _need = 40 - karr.length;
          if (_need > 0 && karr[0]) {
            var _cat = karr[0].categories || karr[0].category || null;
            var _cname = (_cat && (_cat[0] ? (_cat[0].name || _cat[0].slug) : (_cat.name || _cat.slug))) || null;
            if (_cname) {
              var _sr = await window.deck.fetchJson('https://kick.com/api/v1/search?searched_word=' + encodeURIComponent(_cname));
              var _sarr = (_sr && _sr.data && (_sr.data.channels || _sr.data.users)) || [];
              for (var _si = 0; _si < _sarr.length && karr.length < 40; _si++) {
                var _ch = _sarr[_si] && (_sarr[_si].slug || _sarr[_si].username || _sarr[_si].channel);
                if (!_ch || String(_ch).toLowerCase() === String(p.channel).toLowerCase()) continue;
                try {
                  var _vr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(_ch) + '/videos');
                  var _va = (_vr && _vr.data) || [];
                  if (!Array.isArray(_va)) _va = [];
                  for (var _vi = 0; _vi < _va.length && karr.length < 40; _vi++) { var _vv = _va[_vi]; _vv._other = _ch; karr.push(_vv); }
                } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:794', e2); }
              }
            }
          }
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:798', e2); }
        karr.slice(0, 40).forEach(function(v) {
          let th = '';
          try {
            const t = v && v.thumbnail;
            if (typeof t === 'string' && /^https?:/i.test(t)) th = t;
            else if (t && typeof t === 'object') {
              th = t.url || t.src || t.thumbnail_url || t.image || '';
              if (th && !/^https?:/i.test(th) && th.charAt(0) === '/') th = 'https://kick.com' + th;
            }
            if (!th && v && v.livestream && v.livestream.thumbnail) {
              const lt = v.livestream.thumbnail;
              th = (typeof lt === 'string') ? lt : (lt.url || '');
            }
            if (th && !/^https?:/i.test(th)) th = '';
          } catch (e) { th = ''; }
          var _vch = (v._other ? v._other : p.channel);
          items.push({ url: 'https://kick.com/' + _vch + '/videos/' + (v.uuid || v.slug || v.id || ''), title: v.title || v.session_title || 'Kick VOD', liveAt: (v.created_at || v.streamed_at || v.live_at || null),
            sub: 'Kick VOD · ' + (v.views != null ? v.views + ' views' : '') + (v.created_at ? ' · ' + deckFmtDate(v.created_at) : '') + (v._other ? ' · ' + v._other : ''), tag: 'vod', pastLive: true, thumb: th || '' });
        });
      } else if (p.kind === 'local' || (typeof deckLocalReal === 'function' && deckLocalReal(s.url))) {
        // Context-relevant Up Next for local videos: same-folder episodes,
        // same-series local files from the library, and AI-assisted / title-matched
        // platform videos — never random unrelated channels.
        const parseLocalMeta = (rawName) => {
          let name = String(rawName || '').replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,5}$/i, '');
          name = name.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
          let season = null, episode = null, epTag = '', year = null;
          const mEp = name.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i) || name.match(/\b(\d{1,2})x(\d{1,3})\b/i);
          if (mEp) {
            season = parseInt(mEp[1], 10); episode = parseInt(mEp[2], 10);
            epTag = 'S' + String(season).padStart(2, '0') + 'E' + String(episode).padStart(2, '0');
            name = name.slice(0, mEp.index).trim();
          }
          const mYr = name.match(/\b(19\d\d|20\d\d)\b/);
          if (mYr) { year = parseInt(mYr[1], 10); name = name.slice(0, mYr.index).trim(); }
          name = name
            .replace(/\b(2160p|1080p|720p|480p|4k|uhd|hdr10?|10bit|8bit|bluray|blu-ray|webrip|web-dl|webdl|hdrip|dvdrip|brrip|remastered|extended|unrated|proper|repack|x264|x265|h264|h265|hevc|avc|av1|aac|ac3|eac3|ddp\d*(?:\.\d)?|dd\d*(?:\.\d)?|dts|flac|6ch|5\.1|2\.0|dual[\s-]?audio|multi|jap[\s-]?eng|eng|sub|dub|rarbg|psa|yify|yts|playweb|amzn|nf|dsnp|hmax|complete)\b.*$/i, '')
            .replace(/[\[\]()-]+$/g, '').replace(/\s+/g, ' ').trim();
          const stop = new Set(['the','and','for','with','from','that','this','into','over','under','episode','season','part','movie','film','video','series','complete']);
          const tokens = name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !stop.has(w));
          return { show: name, season, episode, epTag, year, tokens };
        };
        const filePathFromUrl = (u) => {
          try {
            if (!/^file:/i.test(String(u || ''))) return String(u || '');
            let fp = decodeURIComponent(String(u).replace(/^file:\/\/\/?/i, ''));
            if (/^[a-zA-Z]:/.test(fp)) fp = fp.replace(/\//g, '\\');
            return fp;
          } catch (_) { return String(u || ''); }
        };
        const curUrl = String(s.url || '');
        const curFp = filePathFromUrl(curUrl);
        const curBase = curFp.replace(/^.*[\\/]/, '');
        const meta = parseLocalMeta(curBase || s.label || '');
        const seenLocal = new Set([curUrl.toLowerCase(), curFp.toLowerCase()]);
        const pushLocal = (fpOrUrl, subLabel) => {
          const u = /^file:/i.test(fpOrUrl) ? fpOrUrl : (typeof pathToFileUrl === 'function' ? pathToFileUrl(fpOrUrl) : fpOrUrl);
          const fp = filePathFromUrl(u);
          if (!u || seenLocal.has(u.toLowerCase()) || seenLocal.has(fp.toLowerCase())) return;
          seenLocal.add(u.toLowerCase()); seenLocal.add(fp.toLowerCase());
          const base = fp.replace(/^.*[\\/]/, '');
          const th = (typeof deckLocalThumb === 'function' && deckLocalThumb(u)) || '';
          items.push({ url: u, title: base, sub: subLabel, tag: 'local', thumb: th || '' });
        };
        // 1. Same-folder episodes (next episodes first, then earlier episodes).
        try {
          if (window.deck && typeof window.deck.mediaSiblings === 'function' && curFp) {
            const sib = await window.deck.mediaSiblings(curFp);
            if (sib && sib.ok && Array.isArray(sib.files) && sib.index >= 0) {
              for (let si = sib.index + 1; si < sib.files.length && items.length < 18; si++) {
                pushLocal(sib.files[si], si === sib.index + 1 ? 'Next in folder' : 'Same folder');
              }
              for (let si = 0; si < sib.index && items.length < 22; si++) {
                pushLocal(sib.files[si], 'Earlier in folder');
              }
            }
          }
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:local-sibs', e2); }
        // 2. Same-series local files from Media Library / Media Queue.
        if (meta.tokens.length) {
          try {
            const libPool = (Array.isArray(ytQueue) ? ytQueue : [])
              .concat(window.DeckPlayQueue && typeof window.DeckPlayQueue.getState === 'function' ? (window.DeckPlayQueue.getState().items || []) : []);
            for (const it of libPool) {
              if (!it || !it.url || !/^file:/i.test(it.url)) continue;
              const om = parseLocalMeta(filePathFromUrl(it.url));
              if (!om.show) continue;
              const sameShow = om.show.toLowerCase() === meta.show.toLowerCase()
                || (meta.tokens.length >= 2 && meta.tokens.every(t => om.show.toLowerCase().includes(t)));
              if (sameShow) pushLocal(it.url, 'Same series · Library');
              if (items.length >= 26) break;
            }
          } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:local-lib', e2); }
        }
        // 3. AI-assisted / context-relevant platform videos (YouTube) strictly matching the show/movie.
        if (meta.show && meta.tokens.length && window.deck && window.deck.fetchText && typeof deckParseYTSearch === 'function') {
          try {
            let qRes = { queries: [meta.show + (meta.season ? ' season ' + meta.season : '') + ' review breakdown', meta.show + ' explained'], ai: false };
            if (typeof deckLocalPlatformQueries === 'function') {
              qRes = await deckLocalPlatformQueries(s, meta);
            }
            if (fetchGen !== deckRelFetchGen || (expectedSlotUrl && (!slots[slot] || slots[slot].url !== expectedSlotUrl))) return false;
            const queries = Array.isArray(qRes && qRes.queries) ? qRes.queries : [];
            const aiUsed = !!(qRes && qRes.ai);
            const seenYt = {};
            const ytMatched = [];
            const showLow = meta.show.toLowerCase();
            const minHits = meta.tokens.length <= 2 ? meta.tokens.length : Math.min(2, meta.tokens.length);
            for (let qi = 0; qi < queries.length && ytMatched.length < 14; qi++) {
              const sh = await window.deck.fetchText('https://www.youtube.com/results?search_query=' + encodeURIComponent(queries[qi]));
              let stxt = sh && (sh.text || sh);
              if (typeof stxt !== 'string' || !stxt) continue;
              deckParseYTSearch(stxt, '').forEach((v) => {
                if (!v || !v.videoId || seenYt[v.videoId] || ytMatched.length >= 14) return;
                seenYt[v.videoId] = true;
                const hay = (String(v.title || '') + ' ' + String(v.channel || '')).toLowerCase();
                let hits = 0;
                for (const tk of meta.tokens) if (hay.includes(tk)) hits++;
                if (!hay.includes(showLow) && hits < minHits) return;
                ytMatched.push({
                  url: 'https://www.youtube.com/watch?v=' + v.videoId,
                  title: v.title,
                  sub: (aiUsed ? 'AI match · ' : 'Related · ') + (v.channel || 'YouTube'),
                  tag: v.upcoming ? 'upcoming' : v.live || v.watching ? 'live' : 'video',
                  thumb: v.thumb, upcoming: !!v.upcoming, channel: v.channel || '',
                  ago: v.ago, len: v.len, views: v.views, watching: v.watching, pastLive: !!v.pastLive
                });
              });
            }
            ytMatched.forEach(it => items.push(it));
          } catch (e2) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:local-yt', e2); }
        }
        if (!items.length) {
          items.push({ info: 'No related local files or matching platform videos found for this video.' });
        }
      } else {
        items.push({ info: 'Related suggestions work for YouTube, Twitch and Kick slots.' });
      }
    } catch (e) {
      items.push({ info: 'Related fetch failed: ' + String((e && e.message) || e).slice(0, 80) });
    }
    const live = await channelLives;
    if (fetchGen !== deckRelFetchGen || (expectedSlotUrl && (!slots[slot] || slots[slot].url !== expectedSlotUrl))) return false;
    deckRelItems = deckRelPrioritize((live ? live.items : []).concat(items), 40);
    renderRelated();
  }
  var deckRelTimer = null;
  function deckRelatedRefreshSoon() {
    var panel = document.getElementById('relatedPanel');
    if (!panel || panel.style.display === 'none') return;
    clearTimeout(deckRelTimer);
    deckRelTimer = setTimeout(function() { deckRelatedFetch(activeSlot); }, 900);
  }
    try {
      var relBtn = document.getElementById('relatedBtn');
      if (relBtn) relBtn.addEventListener('click', function() {
        var panel = document.getElementById('relatedPanel');
        if (!panel) return;
        var show = panel.style.display === 'none';
        panel.style.display = show ? '' : 'none';
        try { relBtn.classList.toggle('active', show); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:843', e); }
        if (show) { deckRelatedFetch(activeSlot); }
      });
      var relClose = document.getElementById('relatedClose');
      if (relClose) relClose.addEventListener('click', function() {
        document.getElementById('relatedPanel').style.display = 'none';
        try { document.getElementById('relatedBtn').classList.remove('active'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:849', e); }
      });
    var relRef = document.getElementById('relatedRefresh');
    if (relRef) relRef.addEventListener('click', function() { deckRelInvalidateLives(); deckRelatedFetch(activeSlot); });
    deckHookAfter('setActiveSlot', '31-related-refresh', () => { deckRelatedRefreshSoon(); }, { order: 40 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('31-scheduler-playlists-watch-later:859', e); }

