  // ═══ Undo for destructive actions ═══
  // Removing favorites, clearing the queue (or dropping several items at
  // once) and deleting playlists each show a toast with Undo, which puts the
  // items back where they were. Works from every path that removes them
  // (menus, batch select, dupes, inspector…) because it watches the saves:
  // saveFavorites / saveQueue / deckPlSave hooks (01a) compare against the
  // last saved state. Finished videos leaving the queue one at a time (queue
  // auto-remove) don't ask; a playlist rename isn't a delete.
  const UNDO = { fav: null, queue: null, pl: null, restoring: false, log: [] };
  const undoCopy = (x) => { try { return JSON.parse(JSON.stringify(x)); } catch (e) { return x; } };
  function undoName(it) {
    let n = '';
    try { n = deckFriendlyLabel(it.url, it.label || it.url); } catch (e) { n = it.label || it.url || ''; }
    return String(n || '').replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').slice(0, 50);
  }
  // Items of `prev` missing from `cur` (by URL), with their old positions.
  function undoRemoved(prev, cur) {
    const have = new Set((cur || []).map(x => x && x.url));
    const out = [];
    (prev || []).forEach((x, i) => { if (x && x.url && !have.has(x.url)) out.push({ item: x, at: i }); });
    return out;
  }
  // Put removed items back at their old positions (clamped), skipping any
  // that came back some other way meanwhile.
  function undoReinsert(list, removed) {
    const have = new Set(list.map(x => x && x.url));
    removed.slice().sort((a, b) => a.at - b.at).forEach((r) => {
      if (have.has(r.item.url)) return;
      list.splice(Math.min(r.at, list.length), 0, undoCopy(r.item));
      have.add(r.item.url);
    });
    return list;
  }
  function undoToast(text, run, statusMatch, identity) {
    UNDO.log.push(text);
    if (UNDO.log.length > 20) UNDO.log.shift();
    try { if (typeof deckToast === 'function') deckToast(text, 'info', Object.assign({}, identity || {}, { statusMatch, action: { label: 'Undo', run } })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:37', e); }
  }
  // ——— Favorites ———
  try {
    UNDO.fav = undoCopy(favorites || []);
    deckHook('saveFavorites', 'undo', function(next, args) {
      const r = next(args);
      try {
        const prev = UNDO.fav || [];
        UNDO.fav = undoCopy(favorites || []);
        if (UNDO.restoring) return r;
        const gone = undoRemoved(prev, favorites);
        if (!gone.length) return r;
        undoToast(gone.length === 1 ? 'Removed favorite “' + undoName(gone[0].item) + '”' : 'Removed ' + gone.length + ' favorites', () => {
          UNDO.restoring = true;
          try { favorites = undoReinsert(favorites.slice(), gone); saveFavorites(); renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:52', e); }
          UNDO.restoring = false;
          try { errorLine.textContent = gone.length === 1 ? 'Favorite restored.' : gone.length + ' favorites restored.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:54', e); }
        }, t => /^(?:Deleted|Removed) \d+ favorites?\.?$|^(?:Dropped favorite|Removed from favorites)\.$/i.test(t));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:56', e); }
      return r;
    }, { order: 200 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:59', e); }
  // ——— Queue: cleared, or 2+ items dropped in one go ———
  try {
    UNDO.queue = { items: undoCopy(ytQueue || []), index: typeof ytQueueIndex === 'number' ? ytQueueIndex : -1 };
    deckHook('saveQueue', 'undo', function(next, args) {
      const r = next(args);
      try {
        const prev = UNDO.queue || { items: [], index: -1 };
        UNDO.queue = { items: undoCopy(ytQueue || []), index: typeof ytQueueIndex === 'number' ? ytQueueIndex : -1 };
        if (UNDO.restoring) return r;
        const gone = undoRemoved(prev.items, ytQueue);
        if (gone.length < 2) return r;
        const cleared = !(ytQueue || []).length;
        undoToast(cleared ? 'Queue cleared (' + gone.length + ' items)' : 'Removed ' + gone.length + ' items from the queue', () => {
          UNDO.restoring = true;
          try {
            const curUrl = ytQueue[ytQueueIndex] && ytQueue[ytQueueIndex].url;
            ytQueue = undoReinsert(ytQueue.slice(), gone);
            const back = curUrl ? ytQueue.findIndex(x => x.url === curUrl) : (cleared ? prev.index : -1);
            ytQueueIndex = back >= 0 && back < ytQueue.length ? back : (ytQueue.length ? Math.min(Math.max(prev.index, 0), ytQueue.length - 1) : -1);
            saveQueue(); renderQueue();

          } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:81', e); }
          UNDO.restoring = false;
          try { errorLine.textContent = gone.length + ' queue item' + (gone.length === 1 ? '' : 's') + ' restored.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:83', e); }
        }, t => /^(?:Queue cleared|Cleared (?:the )?(?:Media )?queue)\.?$|^Removed \d+ (?:watched videos?|items?) from (?:the )?(?:Media )?queue\.$/i.test(t));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:85', e); }
      return r;
    }, { order: 200 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:88', e); }
  // ——— Playlists ———
  try {
    UNDO.pl = undoCopy(deckPlaylists || {});
    deckHook('playlistsSave', 'undo', function(next, args) {
      const r = next(args);
      try {
        const prev = UNDO.pl || {};
        UNDO.pl = undoCopy(deckPlaylists || {});
        if (UNDO.restoring) return r;
        const added = Object.keys(deckPlaylists || {}).filter(k => !Object.prototype.hasOwnProperty.call(prev, k));
        const sameItems = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        Object.keys(prev).forEach((name) => {
          if (Object.prototype.hasOwnProperty.call(deckPlaylists || {}, name)) return;
          // Renamed: a new name now holds exactly these items.
          if (added.some(k => sameItems(deckPlaylists[k], prev[name]))) return;
          const items = undoCopy(prev[name]);
          undoToast('Deleted playlist “' + String(name).slice(0, 40) + '”', () => {
            UNDO.restoring = true;
            try {
              if (!Object.prototype.hasOwnProperty.call(deckPlaylists, name)) deckPlaylists[name] = items;
              if (typeof deckPlChanged === 'function') deckPlChanged(); else { deckPlSave(); try { deckPlRefreshSelect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:109', e); } }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:110', e); }
            UNDO.restoring = false;
            try { errorLine.textContent = 'Playlist “' + name + '” restored.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:112', e); }
          }, t => t === 'Playlist “' + name + '” deleted.' || t === 'Playlist "' + name + '" deleted.');
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:115', e); }
      return r;
    }, { order: 200 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:118', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      undoLog: () => UNDO.log.slice(),
      undoClick: () => { const b = Array.from(document.querySelectorAll('#deckToasts .deck-toast .toast-act')).filter(x => x.textContent === 'Undo').pop(); if (!b) return false; b.click(); return true; },
      favUrls: () => (favorites || []).map(f => f.url),
      favRemove: (u) => { favorites = favorites.filter(f => f.url !== u); saveFavorites(); renderFavorites(); return favorites.length; },
      queueClearAll: () => { ytQueue = []; ytQueueIndex = -1; saveQueue(); renderQueue(); return true; },
      plList: () => Object.keys(deckPlaylists || {}),
      plPut: (name, items) => { deckPlaylists[name] = items; deckPlSave(); return true; },
      plDelete: (name) => { delete deckPlaylists[name]; deckPlSave(); return true; },
      plRename: (a, b) => { deckPlaylists[b] = deckPlaylists[a]; delete deckPlaylists[a]; deckPlSave(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('196-undo:131', e); }
