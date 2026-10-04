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
      if (p.kind === 'twitch' && p.channel && appSettings.twitchClientId && window.deck && window.deck.fetchJson) {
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
    } catch (e) {}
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
      } catch (err) {}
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
      } catch (e) {}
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
  } catch (e) {}

  // ——— Smart queue: fill the queue from followed live channels ("play all live") ———
  try {
    var qlb = document.getElementById('queueLiveBtn');
    if (qlb) qlb.addEventListener('click', async function() {
      errorLine.textContent = 'Finding live favorites…';
      try { await refreshLiveBadges(); } catch (e) {}
      var live = favorites.filter(function(f) { return liveStatus[f.url] === 'on'; });
      if (!live.length) { errorLine.textContent = 'No favorites are live right now.'; return; }
      var added = 0;
      live.forEach(function(f) {
        var playing = slots.some(function(s) { return s && s.url === f.url; });
        var queued = ytQueue.some(function(q) { return q.url === f.url; });
        if (!playing && !queued) {
          var p = parseUrl(f.url);
          ytQueue.push({ url: f.url, label: f.label, id: p && p.id });
          added++;
        }
      });
      ytQueueIndex = 0;
      saveQueue(); renderQueue();
      document.body.classList.remove('queue-hidden');
      errorLine.textContent = added ? ('Queued ' + added + ' live favorite(s) — autoplay chains them.') : 'All live favorites are already playing or queued.';
    });
  } catch (e) {}

  // ——— Named playlists: save queue, import/export JSON/URL, clipboard share codes ———
  var PL_KEY = 'deck_playlists_v1';
  var deckPlaylists = {};
  try { deckPlaylists = JSON.parse(localStorage.getItem(PL_KEY) || '{}') || {}; } catch (e) { deckPlaylists = {}; }
  function deckPlSave() { try { localStorage.setItem(PL_KEY, JSON.stringify(deckPlaylists)); } catch (e) {} }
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
        document.body.classList.remove('queue-hidden');
        errorLine.textContent = 'Loaded playlist "' + name + '" (' + ytQueue.length + ' items).';
      });
    }
    deckPlRefreshSelect();
  } catch (e) {}

  // ——— Queue mastery: multi-select, drag reorder, move top/bottom, remove selected ———
  var qSelected = {};
  function deckQueueSelectedIdx() {
    return Object.keys(qSelected).filter(function(k) { return qSelected[k]; }).map(Number).sort(function(a, b) { return a - b; });
  }
  function deckQueueMoveSelected(toTop) {
    var idxs = deckQueueSelectedIdx();
    if (!idxs.length) { errorLine.textContent = 'Select queue items first (checkboxes).'; return; }
    // Detached windows don't own the queue: forward, main applies.
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try {
        var urls = idxs.map(function(i) { return ytQueue[i] && ytQueue[i].url; }).filter(Boolean);
        urls.forEach(function(u, k) { deckPanelRemote({ type: 'queue-move', url: u, to: toTop ? k : 9999 }); });
      } catch (e) {}
      try { deckSecondarySay('Moving on the main window…'); } catch (e) {}
      qSelected = {};
      try { renderQueue(); } catch (e) {}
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
      } catch (e) {}
      try { deckSecondarySay('Removing on the main window…'); } catch (e) {}
      qSelected = {};
      try { renderQueue(); } catch (e) {}
      return;
    }
    ytQueue = ytQueue.filter(function(it, i) { return idxs.indexOf(i) < 0; });
    ytQueueIndex = Math.min(ytQueueIndex, Math.max(0, ytQueue.length - 1));
    qSelected = {};
    saveQueue(); renderQueue();
  }
  var __renderQueueV26 = renderQueue;
  renderQueue = function() {
    __renderQueueV26();
    try {
      queueList.querySelectorAll('.queue-item').forEach(function(row, idx) {
        if (row.querySelector('.q-sel')) return;
        row.draggable = true;
        var sel = document.createElement('input');
        sel.type = 'checkbox';
        sel.className = 'q-sel';
        sel.title = 'Select for move / remove / playlist';
        sel.checked = !!qSelected[idx];
        sel.addEventListener('click', function(e) { e.stopPropagation(); });
        sel.addEventListener('change', function() { qSelected[idx] = sel.checked; });
        row.insertBefore(sel, row.firstChild);
        row.addEventListener('dragstart', function(e) {
          try { e.dataTransfer.setData('application/x-deck-qreorder', String(idx)); } catch (err) {}
        });
        row.addEventListener('dragover', function(e) {
          try {
            if (e.dataTransfer.types.indexOf('application/x-deck-qreorder') >= 0) {
              e.preventDefault();
              e.stopPropagation();
              row.classList.add('drag-over');
            }
          } catch (err) {}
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
            try { deckPanelRemote({ type: 'queue-move', url: ytQueue[from].url, to: idx }); } catch (err) {}
            try { deckSecondarySay('Moving on the main window…'); } catch (err) {}
            return;
          }
          var item = ytQueue.splice(from, 1)[0];
          ytQueue.splice(idx, 0, item);
          if (ytQueueIndex === from) ytQueueIndex = idx;
          qSelected = {};
          saveQueue(); renderQueue();
        });
      });
    } catch (e) {}
  };
  try {
    var qTop = document.getElementById('qTopBtn');
    if (qTop) qTop.addEventListener('click', function() { deckQueueMoveSelected(true); });
    var qBot = document.getElementById('qBottomBtn');
    if (qBot) qBot.addEventListener('click', function() { deckQueueMoveSelected(false); });
    var qRm = document.getElementById('qRemoveSelBtn');
    if (qRm) qRm.addEventListener('click', deckQueueRemoveSelected);
    renderQueue();
  } catch (e) {}

  // ——— Watch Later: persistent list, distinct from the queue, with check-off ———
  var WL_KEY = 'deck_watchlater_v1';
  var watchLater = [];
  try { watchLater = JSON.parse(localStorage.getItem(WL_KEY) || '[]') || []; } catch (e) { watchLater = []; }
  function deckWLSave() { try { localStorage.setItem(WL_KEY, JSON.stringify(watchLater.slice(0, 300))); } catch (e) {} }
  function deckWLAdd(url, label, kind) {
    url = String(url || '').trim();
    if (!url) { errorLine.textContent = 'Nothing to add — load a slot first.'; return false; }
    if (watchLater.some(function(w) { return w.url === url; })) { errorLine.textContent = 'Already in Watch Later.'; return false; }
    let wlLabel = String(label || url).slice(0, 120);
    try { if (typeof deckFriendlyLabel === 'function') wlLabel = deckFriendlyLabel(url, wlLabel); } catch (e) {}
    watchLater.unshift({ url: url, label: wlLabel, kind: kind || '', addedAt: Date.now(), done: false });
    deckWLSave(); renderWL();
    let wlName = String(label || url).slice(0, 50);
    try { if (typeof deckFriendlyLabel === 'function') wlName = deckFriendlyLabel(url, wlName); } catch (e) {}
    errorLine.textContent = 'Added to Watch Later: ' + wlName;
    return true;
  }
  function deckWLAddActive() {
    var s = slots[activeSlot];
    if (!s || !s.url) { errorLine.textContent = 'Active slot is empty.'; return; }
    deckWLAdd(s.url, s.label, s.kind || (s.parsed && s.parsed.kind) || '');
  }
  function renderWL() {
    var reel = document.getElementById('wlReel');
    var list = document.getElementById('wlList');
    if (!reel || !list) return;
    reel.style.display = watchLater.length ? 'block' : 'none';
    list.innerHTML = '';
    watchLater.forEach(function(w) {
      var card = document.createElement('div');
      card.className = 'continue-card wl-card' + (w.done ? ' done' : '');
      card.innerHTML = '<button type="button" class="cc-x" title="Remove">×</button>' +
        '<div class="cc-head">' + deckAvatarTag(w.url, 18) + '<div class="cc-label"></div></div><div class="cc-sub"></div>';
      card.querySelector('.cc-label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(w.url, w.label); } catch (e) {}
        return w.label;
      })();
      let wlPlat = '';
      try { wlPlat = ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', local: 'Local file', spotify: 'Spotify' })[typeof deckPlatOf === 'function' ? deckPlatOf(w.url) : ''] || ''; } catch (e) {}
      let wlWhen = '';
      try { wlWhen = typeof deckAgo === 'function' ? deckAgo(w.addedAt) : new Date(w.addedAt).toLocaleDateString(); } catch (e) { wlWhen = new Date(w.addedAt).toLocaleDateString(); }
      card.querySelector('.cc-sub').textContent = (w.done ? '✓ watched · ' : '') + (wlPlat ? wlPlat + ' · ' : '') + 'added ' + wlWhen;
      var chk = document.createElement('button');
      chk.type = 'button';
      chk.className = 'wl-check';
      chk.textContent = w.done ? '✓ done' : '○ check off';
      chk.title = 'Toggle watched';
      chk.style.cssText = 'margin-top:6px;background:var(--bg-inset);border:1px solid var(--line);color:var(--text-dim);border-radius:6px;padding:4px 8px;min-height:20px;cursor:pointer;font-size:11px;';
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
      list.appendChild(card);
    });
  }
  try {
    var wlAddBtn = document.getElementById('wlAddBtn');
    if (wlAddBtn) wlAddBtn.addEventListener('click', deckWLAddActive);
    var wlClearDone = document.getElementById('wlClearDone');
    if (wlClearDone) wlClearDone.addEventListener('click', function() {
      var n = watchLater.filter(function(w) { return w.done; }).length;
      watchLater = watchLater.filter(function(w) { return !w.done; });
      deckWLSave(); renderWL();
      errorLine.textContent = n ? ('Cleared ' + n + ' watched item(s).') : 'No watched items to clear.';
    });
    renderWL();
  } catch (e) {}

  // Key-free YouTube search fallback (the RSS feed 404s and watch-page
  // related is bot-walled). Parses /results HTML for video renderers.
  // Shorts on a YouTube page: linked as /shorts/<id> or opened through a
  // reelWatchEndpoint. Up Next skips them (vertical clips, not "next" videos).
  function deckYTShortIds(src) {
    const ids = {};
    try {
      String(src || '').replace(/\/shorts\/([A-Za-z0-9_-]{11})/g, (m, id) => { ids[id] = true; return m; });
      String(src || '').replace(/"reelWatchEndpoint"\s*:\s*\{\s*"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/g, (m, id) => { ids[id] = true; return m; });
    } catch (e) {}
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
    } catch (e) {}
    return { n: null, watching: false };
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
        const win = src.slice(m.index, m.index + 4000);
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
        const nx = win.indexOf('"videoRenderer"', 20);
        const own = nx > 0 ? win.slice(0, nx) : win;
        const ago = (own.match(/"publishedTimeText"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]{1,40})"/) || [])[1] || '';
        const len = (own.match(/"lengthText"\s*:\s*\{[^{}]*?"simpleText"\s*:\s*"(\d{1,2}(?::\d{2}){1,2})"/) || [])[1] || '';
        const views = deckViewsFromText(own);
        seen[vid] = true;
        out.push({ videoId: vid, title: title || ('YouTube · ' + vid), channel: channel || '',
          thumb: 'https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg', upcoming, ago, len, views: views.n, watching: views.watching,
          pastLive: /^streamed/i.test(ago) });
      }
    } catch (e) {}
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
      const re = /"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/g;
      let m;
      while ((m = re.exec(src)) && out.length < 30) {
        const vid = m[1];
        if (!vid || vid === excludeId || seen[vid]) continue;
        const win = src.slice(Math.max(0, m.index - 3000), m.index + 3000);
        // Must look like a result renderer, not an ad or player config.
        if (!/compactVideoRenderer|compactRadioRenderer|lockupViewModel|videoLockup/i.test(win)) continue;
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
        const live = /"text"\s*:\s*"LIVE"|"style"\s*:\s*"LIVE"/.test(win);
        if (!title && !channel) continue;
        const vw = deckViewsFromText(src.slice(m.index, m.index + 3000));
        seen[vid] = true;
        out.push({ videoId: vid, title: title || ('YouTube · ' + vid), channel: channel || '', thumb: thumb || ('https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg'), live, views: vw.n, watching: vw.watching });
      }
    } catch (e) {}
    return out;
  }
  async function deckRelatedFetch(slot) {
    var s = slots[slot];
    // Fallbacks when the slot array isn't populated here (stale index, etc):
    // any loaded slot, else derive YouTube state from the visible iframe.
    if ((!s || !s.parsed) && typeof slot === 'number') {
      try {
        for (let k = 0; k < MAX_SLOTS; k++) {
          if (slots[k] && slots[k].parsed && slots[k].url) { slot = k; s = slots[k]; break; }
        }
      } catch (e) {}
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
            } catch (e2) {}
            break;
          }
        }
      } catch (e) {}
    }
    var p = s && s.parsed;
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
            } catch (e) {}
            items.push({ url: u, title: it.label || u, sub: 'From your library', tag: tag || undefined, thumb, liveAt: (it.liveAt || null) });
          } catch (e) {}
        });
        deckRelItems = items.slice(0, 40);
        renderRelated();
      } catch (e) { deckRelItems = []; renderRelated(); }
      return;
    }
    try {
      if (!p.channel && p.video && deckVodChannel[p.video]) p = Object.assign({}, p, { channel: deckVodChannel[p.video] });
    } catch (e) {}
    deckRelItems = null;
    renderRelated();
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
                try { when = v.published ? new Date(v.published).toLocaleDateString() : ''; } catch (e) {}
                mine.push({ url: 'https://www.youtube.com/watch?v=' + v.videoId, title: v.title || ('YouTube · ' + v.videoId),
                  sub: 'Same channel' + (when ? ' · ' + when : ''), tag: 'video', pubMs: Date.parse(v.published) || null, views: v.views || null,
                  thumb: v.thumb || ('https://i.ytimg.com/vi/' + v.videoId + '/mqdefault.jpg') });
              });
            }
          }
        } catch (e) {}
        var rel = [];
        try {
          if (p.id && window.deck && window.deck.fetchText) {
            var rh = await window.deck.fetchText('https://www.youtube.com/watch?v=' + encodeURIComponent(p.id));
            var rtxt = rh && (rh.text || rh);
            if (typeof rtxt !== 'string' && rh) { try { rtxt = JSON.stringify(rh).slice(0, 2000000); } catch (e) {} }
            if (typeof rtxt === 'string' && rtxt) {
              deckParseYTRelated(rtxt, p.id).forEach(function(v) {
                rel.push({ url: 'https://www.youtube.com/watch?v=' + v.videoId, title: v.title, channel: v.channel || '', views: v.views, watching: v.watching,
                  sub: (v.channel || 'YouTube') + (v.live ? ' · LIVE' : ''), tag: v.live ? 'live' : 'video', thumb: v.thumb });
              });
            }
          }
        } catch (e) {}
        // Other channels: always search by the video's title keywords (not only
        // when the channel feed is thin — that left Up Next as one channel's
        // uploads). A shorter second query widens it when results are few.
        var searched = [];
        var author = '';
        try {
          if (window.deck && window.deck.fetchText) {
            let title = String(s.label || '').replace(/^(YouTube|LIVE)\s*·\s*/i, '');
            try {
              if (p.id && window.deck.fetchJson) {
                const oe = await window.deck.fetchJson('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + p.id));
                if (oe && oe.data) {
                  if (oe.data.title && (!title || /^[A-Za-z0-9_-]{11}$/.test(title))) title = String(oe.data.title);
                  author = String(oe.data.author_name || '');
                }
              }
            } catch (e) {}
            const words = String(title).replace(/[|:()\[\]"'“”‘’!?.,–—-]+/g, ' ').split(/\s+/)
              .filter(w => w.length > 2 && !/^(the|and|for|with|from|this|that|you|your|official|video|full|new)$/i.test(w));
            const queries = [words.slice(0, 5).join(' '), words.slice(0, 2).join(' ')].filter((q, i, a) => q && a.indexOf(q) === i && !/^[A-Za-z0-9_-]{11}$/.test(q));
            const seenS = {};
            for (let qi = 0; qi < queries.length; qi++) {
              if (qi > 0 && searched.length >= 24) break;
              const sh = await window.deck.fetchText('https://www.youtube.com/results?search_query=' + encodeURIComponent(queries[qi]));
              let stxt = sh && (sh.text || sh);
              if (typeof stxt !== 'string' && sh) { try { stxt = JSON.stringify(sh).slice(0, 2000000); } catch (e) {} }
              if (typeof stxt !== 'string' || !stxt) continue;
              deckParseYTSearch(stxt, p.id).forEach(function(v) {
                if (!v.videoId || seenS[v.videoId]) return;
                seenS[v.videoId] = true;
                const sameCh = !!(author && v.channel && String(v.channel).toLowerCase() === author.toLowerCase());
                const it = { url: 'https://www.youtube.com/watch?v=' + v.videoId, title: v.title,
                  sub: (v.upcoming ? 'Upcoming · ' : '') + (sameCh ? 'Same channel' : (v.channel || 'YouTube')), tag: v.upcoming ? 'upcoming' : 'video',
                  thumb: v.thumb, upcoming: !!v.upcoming, channel: v.channel || '', ago: v.ago, len: v.len, views: v.views, watching: v.watching, pastLive: !!v.pastLive };
                if (sameCh) mine.push(it); else searched.push(it);
              });
            }
          }
        } catch (e) {}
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
        } catch (e) {}
        var seenU = {};
        try { if (p.id) seenU[p.id] = true; } catch (e) {}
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
            var title = String(s.label || '').replace(/^YouTube · /, '');
            var q = title.split(/\s+/).slice(0, 5).join(' ') || p.id;
            var sr2 = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=20&q=' + encodeURIComponent(q) + '&key=' + encodeURIComponent(key));
            ((sr2 && sr2.data && sr2.data.items) || []).forEach(function(it) {
              if (it.id && it.id.videoId && it.id.videoId !== p.id) {
                items.push({ url: 'https://www.youtube.com/watch?v=' + it.id.videoId, title: it.snippet.title,
                  sub: it.snippet.channelTitle, tag: 'video',
                  thumb: it.snippet.thumbnails && it.snippet.thumbnails.default && it.snippet.thumbnails.default.url });
              }
            });
          }
        }
      } else if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && p.channel) {
        if (!appSettings.twitchClientId) { items.push({ info: 'Twitch related needs a Client-ID in Settings.' }); }
        else {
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
              items.push({ url: 'https://www.twitch.tv/videos/' + v.id, title: v.title, sub: 'VOD · ' + (v.duration || '') + ' · ' + deckFmtDate(v.created_at), tag: 'vod', liveAt: v.created_at || null,
                thumb: (v.thumbnail_url || '').replace('%{width}', '320').replace('%{height}', '180') });
            });
          }
          // Backfill same game so the rail fills to the brim when the channel has few VODs.
          try {
            if (items.length < 40 && twitchClientId() && u0 && u0.id) {
              var _gid = null;
              try { var _cd = await twitchHelix('channels?broadcaster_id=' + encodeURIComponent(u0.id)); _gid = _cd && _cd.data && _cd.data[0] && _cd.data[0].game_id; } catch (e2) {}
              if (_gid) {
                var _gv = await twitchHelix('videos?game_id=' + encodeURIComponent(_gid) + '&type=archive&first=30&sort=time');
                (((_gv && _gv.data) || [])).forEach(function(v) {
                  if (items.length >= 40) return;
                  items.push({ url: 'https://www.twitch.tv/videos/' + v.id, title: v.title || ('Twitch VOD ' + v.id), sub: 'VOD · ' + (v.user_name ? v.user_name + ' · ' : '') + deckFmtDur(v.duration) + ' · ' + deckFmtDate(v.created_at), thumb: String(v.thumbnail_url || '').replace('%{width}', '320').replace('%{height}', '180').replace('{width}', '320').replace('{height}', '180'), tag: 'vod', liveAt: v.created_at || null, dur: v.duration || null });
                });
              }
            }
          } catch (e2) {}
        }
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
                } catch (e2) {}
              }
            }
          }
        } catch (e2) {}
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
            sub: 'Kick VOD · ' + (v.views != null ? v.views + ' views' : '') + (v.created_at ? ' · ' + deckFmtDate(v.created_at) : '') + (v._other ? ' · ' + v._other : ''), tag: 'vod', thumb: th || '' });
        });
      } else {
        items.push({ info: 'Related suggestions work for YouTube, Twitch and Kick slots.' });
      }
    } catch (e) {
      items.push({ info: 'Related fetch failed: ' + String((e && e.message) || e).slice(0, 80) });
    }
    deckRelItems = items.slice(0, 40);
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
        try { relBtn.classList.toggle('active', show); } catch (e) {}
        if (show) { deckRelatedFetch(activeSlot); }
      });
      var relClose = document.getElementById('relatedClose');
      if (relClose) relClose.addEventListener('click', function() {
        document.getElementById('relatedPanel').style.display = 'none';
        try { document.getElementById('relatedBtn').classList.remove('active'); } catch (e) {}
      });
    var relRef = document.getElementById('relatedRefresh');
    if (relRef) relRef.addEventListener('click', function() { deckRelatedFetch(activeSlot); });
    var __setActiveV26 = setActiveSlot;
    setActiveSlot = function(i) {
      var r = __setActiveV26.apply(this, arguments);
      deckRelatedRefreshSoon();
      return r;
    };
  } catch (e) {}

