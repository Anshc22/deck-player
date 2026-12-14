  // ——— Custom playlists ———
  // Your own named lists of anything Deck plays (videos, VODs, streams,
  // Spotify, clips). Same store as "Save queue as playlist", so those appear
  // here too. Add from anywhere: right-click → Add to playlist, drop items on
  // a playlist card, or "Add current" in the playlist window. Library row
  // "PLAYLISTS" shows them; the window edits / reorders / plays them.
  function deckPlNormalize(it) {
    const url = String((it && it.url) || '').trim();
    if (!url) return null;
    let p = null;
    try { p = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:11', e); }
    let label = String((it && it.label) || '').trim();
    try { if (!label || label === url) label = deckBestLabel(url, (p && p.label) || url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:13', e); }
    try { if (typeof deckFriendlyLabel === 'function') label = deckFriendlyLabel(url, label || url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:14', e); }
    return { url, label, id: (p && p.id) || (it && it.id) || null, kind: (p && p.kind) || (it && it.kind) || '', addedAt: (it && it.addedAt) || Date.now() };
  }
  async function deckPlAskName(initial) {
    let name = await askText('Playlist name', initial || ('Playlist ' + (Object.keys(deckPlaylists).length + 1)));
    name = String(name || '').trim().slice(0, 60);
    return name || null;
  }
  function deckPlChanged() {
    try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:23', e); }
    deckPlSave();
    try { deckPlRefreshSelect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:25', e); }
    deckPlRenderReel();
    if (deckPlWin.name) deckPlRenderWin();
  }
  // ——— Smart playlists: rule-based lists, materialized on open/play ———
  // Manual edits to a smart list are blocked (a refresh would overwrite them);
  // remove the rule to edit by hand. Rules read history / favorites / queue.
  const PLRULE_KEY = 'deck_playlists_rules_v1';
  function deckPlRules() {
    const rules = Object.create(null);
    try {
      const saved = JSON.parse(localStorage.getItem(PLRULE_KEY) || '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        for (const [name, rule] of Object.entries(saved)) {
          if (rule && typeof rule === 'object' && !Array.isArray(rule)) rules[name] = rule;
        }
      }
    } catch (e) {}
    return rules;
  }
  function deckPlRulesSave(r) { try { localStorage.setItem(PLRULE_KEY, JSON.stringify(r || {})); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:34', e); } }
  function deckPlRuleOf(name) { try { return deckPlRules()[name] || null; } catch (e) { return null; } }
  function deckPlSmartItems(rule) {
    rule = rule || {};
    const src = rule.source || 'history';
    let pool = [];
    try {
      if (src === 'favorites') {
        pool = (typeof favorites !== 'undefined' ? favorites : []).map(f => ({ url: f.url, label: f.label, kind: f.kind }));
      } else if (src === 'queue') {
        pool = (typeof ytQueue !== 'undefined' ? ytQueue : []).map(q => ({ url: q.url, label: q.label, kind: q.kind }));
      } else {
        pool = (typeof deckHistItems === 'function' ? deckHistItems() : []).map(h => ({ url: h.url, title: h.title, label: h.title, plat: h.plat, dur: h.dur, last: h.last, done: h.done, live: h.live }));
      }
    } catch (e) { pool = []; }
    const plats = (rule.plats || []).map(s => String(s).toLowerCase());
    const out = [];
    pool.forEach(it => {
      try {
        const url = it.url;
        if (!url) return;
        if (plats.length) {
          let pk = String(it.plat || '').toLowerCase();
          if (!pk) { try { pk = String(((parseUrl(url) || {}).kind) || '').split('-')[0]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:57', e); } }
          if (plats.indexOf(pk) < 0) return;
        }
        if (rule.liveOnly && !it.live) return;
        let done = !!it.done, durMin = (it.dur || 0) / 60;
        if (src !== 'favorites' || done === false) {
          try {
            if (typeof deckWatchInfo === 'function') {
              const w = deckWatchInfo(url);
              if (w) {
                if (w.done) done = true;
                if (w.pct != null && w.pct >= 95) done = true;
              }
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:71', e); }
        }
        if (rule.unwatched && done) return;
        if (rule.maxMin != null && durMin > +rule.maxMin) return;
        if (rule.minMin != null && durMin < +rule.minMin) return;
        out.push({ url, label: it.label || it.title || url, dur: it.dur || 0, last: it.last || 0 });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:77', e); }
    });
    const sort = rule.sort || 'recent';
    out.sort((a, b) => sort === 'longest' ? ((b.dur || 0) - (a.dur || 0)) : sort === 'title' ? String(a.label).localeCompare(String(b.label)) : ((b.last || 0) - (a.last || 0)));
    return out.slice(0, Math.max(1, Math.min(200, +rule.limit || 50)));
  }
  function deckPlSmartRefresh(name, quiet) {
    const rule = deckPlRuleOf(name);
    if (!rule) return false;
    try {
      deckPlaylists[name] = deckPlSmartItems(rule);
      deckPlChanged();
      if (!quiet) errorLine.textContent = 'Smart playlist “' + name + '” refreshed (' + deckPlaylists[name].length + ' items).';
      return true;
    } catch (e) { return false; }
  }
  window.addEventListener('deck-collections-changed',event=>{
    if(!DeckPanelRuntime.owns('playlists'))return;
    const scopes=new Set(event.detail?.scopes||[]),changed=new Set();
    for(const [name,rule]of Object.entries(deckPlRules())){
      const source=rule.source||'history';
      if(!scopes.has(source)&&!scopes.has('all')&&!scopes.has('external')&&!(source==='history'&&scopes.has('continue')))continue;
      const items=deckPlSmartItems(rule);
      if(JSON.stringify(items)!==JSON.stringify(deckPlaylists[name])){deckPlaylists[name]=items;changed.add(name);}
    }
    if(changed.size){deckPlSave();deckPlRefreshSelect();deckPlRenderReel();if(changed.has(deckPlWin.name))deckPlRenderWin();}
  });
  function deckPlSmartEdit(name) {
    const cur = deckPlRuleOf(name) || { source: 'history', sort: 'recent', limit: 50 };
    const bd = msModal('plSmartModal',
      '<h2>Smart rule — “' + '</h2>' +
      '<div class="row"><label>Source</label><select id="plrSrc"><option value="history">Watch history</option><option value="favorites">Favorites</option><option value="queue">Media library</option></select></div>' +
      '<div class="row"><label>Only unwatched</label><input type="checkbox" id="plrUnw"></div>' +
      '<div class="row"><label>Only live</label><input type="checkbox" id="plrLive"></div>' +
      '<div class="row"><label>Platforms</label><input type="text" id="plrPlats" placeholder="e.g. youtube, twitch (empty = all)" autocomplete="off"></div>' +
      '<div class="row"><label>Length minutes</label><input type="number" id="plrMin" placeholder="min" style="width:80px"><span>–</span><input type="number" id="plrMax" placeholder="max" style="width:80px"></div>' +
      '<div class="row"><label>Sort</label><select id="plrSort"><option value="recent">Most recent</option><option value="longest">Longest</option><option value="title">Title A–Z</option></select></div>' +
      '<div class="row"><label>Max items</label><input type="number" id="plrLimit" min="1" max="200" value="50" style="width:80px"></div>' +
      '<div class="actions"><button type="button" id="plrClear">Make manual</button><button type="button" class="primary" id="plrSave">Save rule</button><button type="button" id="plrClose">Close</button></div>', 'ms-modal');
    try { bd.querySelector('h2').textContent = 'Smart rule — “' + name + '”'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:105', e); }
    const q = (id) => bd.querySelector(id);
    q('#plrSrc').value = cur.source || 'history';
    q('#plrUnw').checked = !!cur.unwatched;
    q('#plrLive').checked = !!cur.liveOnly;
    q('#plrPlats').value = (cur.plats || []).join(', ');
    q('#plrMin').value = cur.minMin != null ? cur.minMin : '';
    q('#plrMax').value = cur.maxMin != null ? cur.maxMin : '';
    q('#plrSort').value = cur.sort || 'recent';
    q('#plrLimit').value = cur.limit || 50;
    q('#plrClose').addEventListener('click', () => bd.remove());
    q('#plrClear').addEventListener('click', () => {
      const r = deckPlRules(); delete r[name]; deckPlRulesSave(r);
      errorLine.textContent = 'Playlist “' + name + '” is manual now — edit freely.';
      bd.remove();
      try { deckPlRenderWin(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:120', e); }
    });
    q('#plrSave').addEventListener('click', () => {
      const mins = (v) => { const n = parseFloat(v); return isFinite(n) && n >= 0 ? n : null; };
      const r = deckPlRules();
      r[name] = {
        source: q('#plrSrc').value,
        unwatched: q('#plrUnw').checked,
        liveOnly: q('#plrLive').checked,
        plats: String(q('#plrPlats').value || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
        minMin: mins(q('#plrMin').value), maxMin: mins(q('#plrMax').value),
        sort: q('#plrSort').value,
        limit: Math.max(1, Math.min(200, parseInt(q('#plrLimit').value, 10) || 50))
      };
      deckPlRulesSave(r);
      deckPlSmartRefresh(name);
      bd.remove();
      try { deckPlRenderWin(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:137', e); }
    });
  }
  function deckPlAddItems(name, items) {
    if (name && deckPlRuleOf(name)) { errorLine.textContent = 'Playlist “' + name + '” is smart — remove its rule to edit by hand.'; return 0; }
    if (!name) return 0;
    const list = deckPlaylists[name] || (deckPlaylists[name] = []);
    let added = 0, dup = 0;
    (items || []).forEach((it) => {
      const n = deckPlNormalize(it);
      if (!n) return;
      if (list.some(x => deckCanonUrl(x.url) === deckCanonUrl(n.url))) { dup++; return; }
      list.push(n); added++;
      try { deckVinfoFetch(n.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:150', e); }
    });
    deckPlChanged();
    errorLine.textContent = added ? 'Added ' + (added === 1 ? '“' + String(list[list.length - 1].label).slice(0, 50) + '”' : added + ' items') + ' to playlist “' + name + '”' + (dup ? ' (' + dup + ' already in it)' : '') + '.'
      : 'Already in playlist “' + name + '”.';
    return added;
  }
  function deckPlRemoveAt(name, idx) {
    if (name && deckPlRuleOf(name)) { errorLine.textContent = 'Playlist “' + name + '” is smart — remove its rule to edit by hand.'; return; }
    const list = deckPlaylists[name];
    if (!list || !list[idx]) return;
    const gone = list.splice(idx, 1)[0];
    deckPlChanged();
    errorLine.textContent = (function() {
      let n = String(gone.label || gone.url).slice(0, 50);
      try { if (typeof deckFriendlyLabel === 'function') n = deckFriendlyLabel(gone.url, n); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:165', e); }
      return 'Removed “' + n + '” from “' + name + '”.';
    })();
  }
  function deckPlPlay(name, startIdx, shuffle) {
    try { if (deckPlRuleOf(name)) deckPlSmartRefresh(name, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:170', e); }
    const list = (deckPlaylists[name] || []).slice();
    if (!list.length) { errorLine.textContent = 'Playlist “' + name + '” is empty.'; return; }
    if (shuffle) for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    // Detached windows don't own the queue: forward, main applies.
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'queue-play-list', items: list.map(it => ({ url: it.url, label: it.label || it.url, playbackPlaylist: name })), index: startIdx || 0 }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:176', e); }
      try { deckSecondarySay('Playing on the main window.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:177', e); }
      return;
    }
    ytQueue = list.map(it => Object.assign({}, it, { playbackPlaylist: name }));
    ytQueueIndex = Math.max(0, Math.min(startIdx || 0, ytQueue.length - 1));
    saveQueue(); renderQueue();
        try { if (queueAutoplay) queueAutoplay.checked = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:184', e); }
    playQueueIndex(ytQueueIndex);
    errorLine.textContent = 'Playing playlist “' + name + '”' + (shuffle ? ' (shuffled)' : '') + ' — ' + list.length + ' items via the Media queue.';
  }
  function deckPlQueueAll(name) {
    const res = (deckPlaylists[name] || []).map(it => deckQueueAddItem(it.url, it.label));
    deckQueueReport(res, '');
  }
  function deckPlQueueItem(item) {
    if (!item || !item.url) return;
    let label = item.label || item.url;
    try { label = deckQueueLabel(item); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:195', e); }
    deckQueueReport([deckQueueAddItem(item.url, item.label)], '"' + String(label).slice(0, 60) + '"');
  }
  function deckPlThumb(it) {
    try { return deckTipThumb(it.url) || deckVinfoGet(it.url).thumb || ''; } catch (e) { return ''; }
  }

  // ——— Library row ———
  function deckPlRenderReel() { if(!DeckPanelRuntime.owns('playlists'))return;
    const list = document.getElementById('plList');
    if (!list) return;
    const names = Object.keys(deckPlaylists).sort((a, b) => a.localeCompare(b));
    // The 30 s refresh only matters when durations/watched counts changed;
    // rebuilding identical cards made every mosaic thumbnail blink.
    const sig = JSON.stringify(names.map((name) => { const items = deckPlaylists[name] || []; return [name, items.map(it => it.url), items.reduce((s, it) => s + ((deckVinfoGet(it.url).durSec) || 0), 0), items.filter(it => { try { return deckIsWatched(it.url); } catch (e) { return false; } }).length]; }));
    if (list._sig === sig && list.firstChild) return;
    list._sig = sig;
    list.innerHTML = '';
    if (!names.length) {
      list.replaceChildren(duEmpty('☷', 'No playlists yet — use + New playlist above to keep a set of videos together.'));
      if (typeof deckStarterStripEl === 'function') {
        list.appendChild(deckStarterStripEl('Or start watching a popular channel:', (ch) => {
          const modal = list.closest('.modal-backdrop');
          if (modal) modal.classList.remove('open');
          const mainInp = document.getElementById('urlInput');
          const mainForm = document.getElementById('loadForm');
          if (mainInp && mainForm) {
            mainInp.value = ch.url;
            mainForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
          }
        }));
      }
      return;
    }
    names.forEach((name) => {
      const items = deckPlaylists[name] || [];
      const card = document.createElement('div');
      card.className = 'continue-card pl-card';
      card.dataset.plCard = name;
      const thumbs = items.slice(0, 4).map(deckPlThumb).filter(Boolean);
      const dur = items.reduce((s, it) => s + ((deckVinfoGet(it.url).durSec) || 0), 0);
      const watched = items.filter(it => { try { return deckIsWatched(it.url); } catch (e) { return false; } }).length;
      card.innerHTML = '<div class="pl-mosaic n' + Math.min(4, thumbs.length) + '">' + thumbs.map(() => '<img alt="" loading="lazy">').join('') + (thumbs.length ? '' : deckIcon('playlist')) + '</div>' +
        '<div class="pl-meta"><div class="cc-label"></div><div class="cc-sub"></div></div>' +
        '<div class="pl-acts"><button type="button" class="pl-play" title="Play all (via the Media queue)">' + deckIcon('play') + '</button>' +
        '<button type="button" class="pl-open" title="Open / edit">' + deckIcon('edit') + '</button></div>';
      card.querySelectorAll('.pl-mosaic img').forEach((im, k) => { im.src = thumbs[k]; im.onerror = () => im.remove(); });
      card.querySelector('.cc-label').textContent = name;
      card.querySelector('.cc-sub').textContent = items.length + ' item' + (items.length === 1 ? '' : 's') + (dur ? ' · ' + fmtTime(dur) : '') + (watched ? ' · ' + watched + ' watched' : '');
      card.title = name + ' — click to open · ▶ plays all · drop videos here to add';
      card.addEventListener('click', (e) => { if (e.target.closest('.pl-play')) return; deckPlOpen(name); });
      card.querySelector('.pl-play').addEventListener('click', (e) => { e.stopPropagation(); deckPlPlay(name, 0); });
      // Drop anything onto a playlist card.
      card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('drag-over'); try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('41-playlists:236', err); } });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
      card.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation();
        card.classList.remove('drag-over');
        const urls = deckPlUrlsFromDrop(e.dataTransfer);
        if (urls.length) deckPlAddItems(name, urls.map(u => ({ url: u })));
        else errorLine.textContent = 'Nothing playable in that drop.';
      });
      list.appendChild(card);
    });
  }
  function deckPlUrlsFromDrop(dt) {
    if (!dt) return [];
    const slotIdx = dt.getData('application/x-deck-slot');
    if (slotIdx !== '' && slotIdx != null && isFinite(+slotIdx)) { const u = slots[+slotIdx] && slots[+slotIdx].url; return u ? [u] : []; }
    const direct = dt.getData('application/x-deck-url') || dt.getData('application/x-deck-fav') || dt.getData('application/x-deck-recent') || dt.getData('application/x-deck-queue');
    if (direct) return [direct];
    let urls = deckUrlsFromText(dt.getData('text/uri-list') + '\n' + dt.getData('text/plain'));
    if (!urls.length) {
      const hrefs = []; String(dt.getData('text/html') || '').replace(/(?:href|src)="([^"]+)"/g, (m, h) => { hrefs.push(h.replace(/&amp;/g, '&')); return m; });
      urls = deckUrlsFromText(hrefs.join(' '));
    }
    return urls;
  }

  // ——— Playlist window ———
  const deckPlWin = { name: null };
  function deckPlOpen(name) {
    if (!deckPlaylists[name]) return;
    try { if (deckPlRuleOf(name)) deckPlSmartRefresh(name, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:266', e); }
    deckPlWin.name = name;
    deckPlRenderWin();
  }
  function deckPlRenderWin() {
    const name = deckPlWin.name;
    if (!name || !deckPlaylists[name]) { deckPlWin.name = null; try { document.getElementById('fxModal').classList.remove('open'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:272', e); } return; }
    const items = deckPlaylists[name];
    const body = deck26Modal('Playlist', 720);
    const back = document.getElementById('fxModal');
    back.classList.add('pl-modal');
    // Closing the window ends editing mode.
    if (!back.dataset.plWired) {
      back.dataset.plWired = '1';
      // Only touch the class when it is there: classList.remove() rewrites the
      // attribute even when nothing changes, which re-fires this observer forever.
      const done = () => { if (!back.classList.contains('open')) { deckPlWin.name = null; if (back.classList.contains('pl-modal')) back.classList.remove('pl-modal'); } };
      new MutationObserver(done).observe(back, { attributes: true, attributeFilter: ['class'] });
    }
    const head = document.createElement('div');
    head.className = 'pl-win-head';
    head.innerHTML = '<input type="text" class="pl-name" maxlength="60" spellcheck="false" title="Rename">' +
      '<button type="button" class="fx-modal-btn pl-w-play">' + deckIcon('play') + ' Play all</button>' +
      '<button type="button" class="fx-modal-btn pl-w-shuffle">' + deckIcon('shuffle') + ' Shuffle</button>' +
      '<button type="button" class="fx-modal-btn pl-w-queue" title="Add all to Media library or Media queue">' + deckIcon('queue') + ' Add all…</button>';
    head.querySelector('.pl-name').value = name;
    head.querySelector('.pl-name').addEventListener('change', (e) => {
      const nn = String(e.target.value || '').trim().slice(0, 60);
      if (!nn || nn === name) { e.target.value = name; return; }
      if (deckPlaylists[nn]) { errorLine.textContent = 'A playlist called “' + nn + '” already exists.'; e.target.value = name; return; }
      deckPlaylists[nn] = deckPlaylists[name]; delete deckPlaylists[name];
      deckPlWin.name = nn; deckPlChanged();
      errorLine.textContent = 'Renamed to “' + nn + '”.';
    });
    head.querySelector('.pl-w-play').addEventListener('click', () => deckPlPlay(name, 0));
    head.querySelector('.pl-w-shuffle').addEventListener('click', () => deckPlPlay(name, 0, true));
    head.querySelector('.pl-w-queue').addEventListener('click', (e) => {
      e.stopPropagation();
      const entries = (deckPlaylists[name] || []).map(it => ({ url: it.url, label: it.label || it.url }));
      if (typeof deckAddManyMenuOpen === 'function') deckAddManyMenuOpen(e.currentTarget, entries, { emptyText: 'This playlist is empty.' });
      else deckPlQueueAll(name);
    });
    body.appendChild(head);
    const tools = document.createElement('div');
    tools.className = 'pl-win-tools';
    tools.innerHTML = '<button type="button" class="fx-modal-btn pl-w-cur">' + deckIcon('plus') + ' Add slot ' + (activeSlot + 1) + '’s video</button>' +
      '<button type="button" class="fx-modal-btn pl-w-url">' + deckIcon('link') + ' Add link…</button>' +
      '<button type="button" class="fx-modal-btn pl-w-qadd">' + deckIcon('queue') + ' Add whole queue</button>' +
      '<button type="button" class="fx-modal-btn pl-w-local" title="Pick one or more audio/video files (multi-select for bulk)">' + deckIcon('download') + ' Add local files…</button>' +
      '<button type="button" class="fx-modal-btn pl-w-smart" title="Rule-based list that refreshes itself">Smart rule…</button>' +
      '<span style="flex:1"></span>' +
      '<button type="button" class="fx-modal-btn pl-w-share" title="Copy a share code (Import in queue tools)">' + deckIcon('share') + ' Share</button>' +
      '<button type="button" class="fx-modal-btn pl-w-del danger">' + deckIcon('trash') + ' Delete</button>';
    tools.querySelector('.pl-w-cur').addEventListener('click', () => { const s = slots[activeSlot]; if (s && s.url) deckPlAddItems(name, [{ url: s.url, label: s.label }]); else errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; });
    tools.querySelector('.pl-w-url').addEventListener('click', async () => {
      const txt = await askText('Add links to “' + name + '”', '', 'Paste one or more video / stream links');
      const urls = deckUrlsFromText(txt || '');
      if (urls.length) deckPlAddItems(name, urls.map(u => ({ url: u }))); else if (txt) errorLine.textContent = 'No playable links in that text.';
    });
    tools.querySelector('.pl-w-qadd').addEventListener('click', () => { if (ytQueue.length) deckPlAddItems(name, ytQueue.filter(it => !it.blobUrl)); else errorLine.textContent = 'The Media library is empty.'; });
    // Local files, single or bulk: native multi-select dialog first (real
    // paths persist across restarts); hidden input fallback when unavailable.
    let plLocalInput = null;
    const plLocalItems = (paths) => {
      const isVideo = (p) => /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mts|mpg|mpeg|ogv|3gp)$/i.test(p);
      const isAudio = (p) => /\.(mp3|m4a|aac|flac|ogg|opus|wav|wma)$/i.test(p);
      const seen = new Set();
      const items = [];
      let skipped = 0;
      (paths || []).forEach((p) => {
        p = String(p || ''); if (!p) return;
        const k = p.toLowerCase(); if (seen.has(k)) return; seen.add(k);
        if (!isVideo(p) && !isAudio(p)) { skipped++; return; }
        try { items.push({ url: pathToFileUrl(p), label: baseName(p), kind: isVideo(p) ? 'local-video' : 'local-audio' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:334', e); }
      });
      if (items.length) deckPlAddItems(name, items);
      else if (skipped) errorLine.textContent = 'No playable audio/video files in that selection.';
    };
    tools.querySelector('.pl-w-local').addEventListener('click', async () => {
      try {
        if (window.deck && window.deck.mediaPick) {
          const r = await window.deck.mediaPick();
          if (r && r.ok && r.files && r.files.length) { plLocalItems(r.files); return; }
          if (r && (r.canceled || r.cancelled)) return;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:346', e); }
      try {
        if (!plLocalInput) {
          plLocalInput = document.createElement('input');
          plLocalInput.type = 'file'; plLocalInput.multiple = true;
          plLocalInput.accept = 'audio/*,video/*,.mp3,.mp4,.webm,.ogg,.wav,.m4a,.mkv,.avi,.wmv,.flv,.opus,.flac';
          plLocalInput.style.display = 'none';
          plLocalInput.addEventListener('change', () => {
            const files = Array.from(plLocalInput.files || []).filter(Boolean);
            plLocalInput.value = '';
            if (!files.length) return;
            const paths = files.map(f => { try { return (window.deck && window.deck.pathForFile && window.deck.pathForFile(f)) || ''; } catch (e) { return ''; } });
            if (paths.every(Boolean)) { plLocalItems(paths); return; }
            // No real paths (browser-picked files): session-only blob items.
            const items = files.map(f => {
              const nm = f.name || 'file';
              const isV = (f.type || '').startsWith('video') || /\.(mp4|m4v|mkv|webm|mov|avi|wmv)$/i.test(nm);
              return { url: URL.createObjectURL(f), label: nm, kind: isV ? 'local-video' : 'local-audio' };
            });
            if (items.length) { deckPlAddItems(name, items); errorLine.textContent += ' (plays this session — re-add after a restart.)'; }
          });
          document.body.appendChild(plLocalInput);
        }
        plLocalInput.click();
      } catch (e) { errorLine.textContent = 'Could not open the file picker.'; }
    });
    tools.querySelector('.pl-w-smart').addEventListener('click', () => deckPlSmartEdit(name));
    const ruleBadge = document.createElement('span');
    ruleBadge.className = 'hint';
    ruleBadge.style.margin = '0';
    try {
      const r = deckPlRuleOf(name);
      if (r) ruleBadge.textContent = 'Smart: ' + r.source + (r.unwatched ? ', unwatched' : '') + (r.liveOnly ? ', live' : '') + ' · updates automatically';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:379', e); }
    tools.appendChild(ruleBadge);
    tools.querySelector('.pl-w-share').addEventListener('click', () => { try { deckCopyUrl(deckPlEncode(name, items)); errorLine.textContent = 'Share code for “' + name + '” copied.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:381', e); } });
    tools.querySelector('.pl-w-del').addEventListener('click', async () => {
      const ok = await deckConfirm('Delete playlist “' + name + '”?', items.length + ' item' + (items.length === 1 ? '' : 's') + ' — the videos themselves are not affected.', 'Delete');
      if (!ok) return;
      delete deckPlaylists[name];
      deckPlWin.name = null;
      deckPlChanged();
      try { document.getElementById('fxModal').classList.remove('open'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:388', e); }
      errorLine.textContent = 'Playlist “' + name + '” deleted.';
    });
    body.appendChild(tools);
    const listEl = document.createElement('div');
    listEl.className = 'pl-items';
    // Hover-play: muted in-thumb previews for playlist rows.
    try {
      if (typeof deckHoverWire === 'function') deckHoverWire(listEl, {
        cardSel: '.pl-row', imgSel: 'img',
        urlOf: (row) => { try { return row.dataset.tipUrl || null; } catch (e) { return null; } },
        itemOf: (row) => { try { return row._it || null; } catch (e) { return null; } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:401', e); }
    if (!items.length) listEl.innerHTML = '<p class="hint">Empty — right-click any video, stream, card or chip → Add to playlist → “' + escHtml(name) + '”, or use the buttons above.</p>';
    const editable = !deckPlRuleOf(name);
    const moveBefore = (from, before) => {
      if (!editable) return;
      const at = +from, to = before == null ? items.length : +before;
      if (at === to || at + 1 === to || !items[at]) return;
      const [item] = items.splice(at, 1);
      items.splice(to > at ? to - 1 : to, 0, item);
      deckPlChanged();
    };
    deckListReorder(listEl, {row:'.pl-row',key:row=>row.dataset.plItem,move:moveBefore,
      data:(dt,row)=>dt.setData('text/plain',row._it.url)});
    listEl.addEventListener('drop', e => {
      const urls = deckPlUrlsFromDrop(e.dataTransfer);
      if (!urls.length) return;
      e.preventDefault(); e.stopPropagation();
      deckPlAddItems(name, urls.map(url => ({url})));
    });
    listEl.addEventListener('dragover', e => {
      if (Array.from(e.dataTransfer.types).some(t=>['text/plain','text/uri-list','Files'].includes(t))) e.preventDefault();
    });
    listEl.addEventListener('keydown', e => {
      if (!editable || !e.altKey || !['ArrowUp','ArrowDown'].includes(e.key)) return;
      const row = e.target.closest('.pl-row');
      if (!row) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const at = +row.dataset.plItem, next = at + (e.key === 'ArrowUp' ? -1 : 1);
      if (next < 0 || next >= items.length) return;
      moveBefore(at, e.key === 'ArrowUp' ? next : next + 1);
      document.querySelector('.pl-items [data-pl-item="' + next + '"]')?.focus({preventScroll:true});
    });
    const watchSnapshot = deckWatchSnapshot();
    items.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = 'pl-row';
      row.draggable = editable;
      row.dataset.tipUrl = it.url;
      row.dataset.plItem = String(idx);
      row.dataset.plName = name;
      row._it = it;
      row.dataset.tipHint = 'Click to play here · ' + (editable ? 'drag to reorder · Alt+Up/Down to move · ' : 'smart playlist order · ') + 'right-click for more';
      const th = deckPlThumb(it);
      const v = deckVinfoGet(it.url);
      row.innerHTML = '<span class="pl-idx">' + (idx + 1) + '</span>' + (th ? '<img alt="" loading="lazy">' : '<span class="pl-noimg">' + deckIcon('film') + '</span>') +
        '<span class="pl-r-main"><b></b><em></em></span>' + deckWatchedBadge(it.url, watchSnapshot) +
        '<span class="pl-r-actions"><button type="button" class="pl-r-play" title="Play from here">' + deckIcon('play') + '</button>' +
        '<button type="button" class="pl-r-queue" title="Add to Media library or Media queue" aria-label="Add to Media library or Media queue">' + deckIcon('queue') + '</button>' +
        '<button type="button" class="pl-r-up" title="Move up">↑</button><button type="button" class="pl-r-down" title="Move down">↓</button>' +
        '<button type="button" class="pl-r-x" title="Remove">✕</button></span>';
      if (th) { const im = row.querySelector('img'); im.src = th; im.onerror = () => im.remove(); }
      try {
        row.querySelector('b').textContent = (typeof deckFriendlyLabel === 'function') ? deckFriendlyLabel(it.url, it.label || it.url) : (it.label || it.url);
      } catch (e) { row.querySelector('b').textContent = it.label || it.url; }
      row.querySelector('em').textContent = [v.channel, v.durSec ? fmtTime(v.durSec) : '', (parseUrl(it.url) || {}).kind || ''].filter(Boolean).join(' · ');
      row.querySelector('.pl-r-play').addEventListener('click', (e) => { e.stopPropagation(); deckPlPlay(name, idx); });
      row.querySelector('.pl-r-queue').addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(e.currentTarget, it.url, it.label || it.url);
        else deckPlQueueItem(it);
      });
      row.querySelector('.pl-r-actions').addEventListener('click', (e) => e.stopPropagation());
      row.querySelector('.pl-r-x').addEventListener('click', (e) => { e.stopPropagation(); deckPlRemoveAt(name, idx); });
      row.querySelector('.pl-r-up').disabled = !editable || idx === 0;
      row.querySelector('.pl-r-down').disabled = !editable || idx === items.length - 1;
      const move = (d) => { const j = idx + d; if (!editable || j < 0 || j >= items.length) return; moveBefore(idx, d < 0 ? j : j + 1); };
      row.querySelector('.pl-r-up').addEventListener('click', (e) => { e.stopPropagation(); move(-1); });
      row.querySelector('.pl-r-down').addEventListener('click', (e) => { e.stopPropagation(); move(1); });
      row.addEventListener('click', () => { input.value = it.url; loadUrl(it.url, activeSlot, { playbackPlaylist: name }); });
      listEl.appendChild(row);
    });
    try {
      deckListKeys(listEl, {
        itemSel: '.pl-row',
        onPick: (row) => { const b = row.querySelector('.pl-r-play'); if (b) b.click(); else row.click(); },
        onDelete: (row) => { const b = row.querySelector('.pl-r-x'); if (b) b.click(); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:452', e); }
    body.appendChild(listEl);
  }

  // Wiring: + New, More menu entry, playlists list refresh.
  async function deckPlNew() {
    const name = await deckPlAskName('');
    if (!name) return null;
    if (deckPlaylists[name]) { errorLine.textContent = 'Playlist “' + name + '” already exists.'; deckPlOpen(name); return name; }
    deckPlaylists[name] = [];
    deckPlChanged();
    deckPlOpen(name);
    return name;
  }
  function deckPlOpenPicker() {
    const names = Object.keys(deckPlaylists).sort((a, b) => a.localeCompare(b));
    const body = deck26Modal('Playlists', 560);
    const list = document.createElement('div');
    list.className = 'pl-picker';
    if (!names.length) {
      const hint = document.createElement('p');
      hint.className = 'pl-empty-hint';
      hint.style.cssText = 'margin:0 0 12px;color:var(--text-dim);font-size:12.5px;line-height:1.45;';
      hint.textContent = 'No playlists yet. Create one to group videos, streams, or local files — or right-click any video and choose "Add to playlist".';
      body.appendChild(hint);
    }
    names.forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pl-pick';
      b.innerHTML = deckIcon('playlist') + '<span></span><em>' + deckPlaylists[n].length + '</em>';
      b.querySelector('span').textContent = n;
      b.addEventListener('click', () => deckPlOpen(n));
      list.appendChild(b);
    });
    const nb = document.createElement('button');
    nb.type = 'button'; nb.className = 'pl-pick pl-pick-new';
    nb.innerHTML = deckIcon('plus') + '<span>New playlist…</span>';
    nb.addEventListener('click', () => deckPlNew());
    list.appendChild(nb);
    body.appendChild(list);
  }
  try {
    const nb = document.getElementById('plNewBtn');
    if (nb) nb.addEventListener('click', (e) => { e.stopPropagation(); deckPlNew(); });
    const mb = document.getElementById('playlistsBtn');
    if (mb) mb.addEventListener('click', () => { try { document.getElementById('moreMenu').classList.remove('open'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:490', e); } deckPlOpenPicker(); });
    deckPlRenderReel();
    // Thumbnails / durations arrive later: refresh the row now and then.
    deckEvery(30000, () => { try { if (document.getElementById('plList')) deckPlRenderReel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:493', e); } });
    // "Save queue as playlist" etc. in queue tools: keep the row in sync.
    const __plRefresh = deckPlRefreshSelect;
    deckPlRefreshSelect = function() { const r = __plRefresh.apply(this, arguments); try { deckPlRenderReel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:496', e); } return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:497', e); }
  try {
    Object.assign(window.__deck25, {
      plOpen: (n) => { deckPlOpen(n); return true; },
      plAdd: (n, items) => deckPlAddItems(n, items),
      plSmartSet: (n, rule) => {
        if (!deckPlaylists[n]) deckPlaylists[n] = [];
        const r = deckPlRules();
        if (!rule) delete r[n]; else r[n] = rule;
        deckPlRulesSave(r);
        deckPlSmartRefresh(n, true);
        return deckPlRuleOf(n);
      },
      plSmartGet: (n) => deckPlRuleOf(n),
      plSmartResolve: (rule) => deckPlSmartItems(rule)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('41-playlists:513', e); }
