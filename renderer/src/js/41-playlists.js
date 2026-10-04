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
    try { p = parseUrl(url); } catch (e) {}
    let label = String((it && it.label) || '').trim();
    try { if (!label || label === url) label = deckBestLabel(url, (p && p.label) || url); } catch (e) {}
    try { if (typeof deckFriendlyLabel === 'function') label = deckFriendlyLabel(url, label || url); } catch (e) {}
    return { url, label, id: (p && p.id) || (it && it.id) || null, kind: (p && p.kind) || (it && it.kind) || '', addedAt: (it && it.addedAt) || Date.now() };
  }
  async function deckPlAskName(initial) {
    let name = await askText('Playlist name', initial || ('Playlist ' + (Object.keys(deckPlaylists).length + 1)));
    name = String(name || '').trim().slice(0, 60);
    return name || null;
  }
  function deckPlChanged() {
    deckPlSave();
    try { deckPlRefreshSelect(); } catch (e) {}
    deckPlRenderReel();
    if (deckPlWin.name) deckPlRenderWin();
  }
  function deckPlAddItems(name, items) {
    if (!name) return 0;
    const list = deckPlaylists[name] || (deckPlaylists[name] = []);
    let added = 0, dup = 0;
    (items || []).forEach((it) => {
      const n = deckPlNormalize(it);
      if (!n) return;
      if (list.some(x => x.url === n.url)) { dup++; return; }
      list.push(n); added++;
      try { deckVinfoFetch(n.url); } catch (e) {}
    });
    deckPlChanged();
    errorLine.textContent = added ? 'Added ' + (added === 1 ? '“' + String(list[list.length - 1].label).slice(0, 50) + '”' : added + ' items') + ' to playlist “' + name + '”' + (dup ? ' (' + dup + ' already in it)' : '') + '.'
      : 'Already in playlist “' + name + '”.';
    return added;
  }
  function deckPlRemoveAt(name, idx) {
    const list = deckPlaylists[name];
    if (!list || !list[idx]) return;
    const gone = list.splice(idx, 1)[0];
    deckPlChanged();
    errorLine.textContent = (function() {
      let n = String(gone.label || gone.url).slice(0, 50);
      try { if (typeof deckFriendlyLabel === 'function') n = deckFriendlyLabel(gone.url, n); } catch (e) {}
      return 'Removed “' + n + '” from “' + name + '”.';
    })();
  }
  function deckPlPlay(name, startIdx, shuffle) {
    const list = (deckPlaylists[name] || []).slice();
    if (!list.length) { errorLine.textContent = 'Playlist “' + name + '” is empty.'; return; }
    if (shuffle) for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    // Detached windows don't own the queue: forward, main applies.
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'queue-play-list', items: list.map(it => ({ url: it.url, label: it.label || it.url })), index: startIdx || 0 }); } catch (e) {}
      try { deckSecondarySay('Playing on the main window.'); } catch (e) {}
      return;
    }
    ytQueue = list.map(it => Object.assign({}, it));
    ytQueueIndex = Math.max(0, Math.min(startIdx || 0, ytQueue.length - 1));
    saveQueue(); renderQueue();
    document.body.classList.remove('queue-hidden');
    try { if (queueAutoplay) queueAutoplay.checked = true; } catch (e) {}
    playQueueIndex(ytQueueIndex);
    errorLine.textContent = 'Playing playlist “' + name + '”' + (shuffle ? ' (shuffled)' : '') + ' — ' + list.length + ' items via the Media queue.';
  }
  function deckPlQueueAll(name) {
    const res = (deckPlaylists[name] || []).map(it => deckQueueAddItem(it.url, it.label));
    deckQueueReport(res, '');
  }
  function deckPlThumb(it) {
    try { return deckTipThumb(it.url) || deckVinfoGet(it.url).thumb || ''; } catch (e) { return ''; }
  }

  // ——— Library row ———
  function deckPlRenderReel() {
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
      list.innerHTML = '<div class="pl-empty">No playlists yet — “+ New playlist”, or right-click any video / stream → Add to playlist.</div>';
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
      card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('drag-over'); try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {} });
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
    deckPlWin.name = name;
    deckPlRenderWin();
  }
  function deckPlRenderWin() {
    const name = deckPlWin.name;
    if (!name || !deckPlaylists[name]) { deckPlWin.name = null; try { document.getElementById('fxModal').classList.remove('open'); } catch (e) {} return; }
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
      '<button type="button" class="fx-modal-btn pl-w-queue">' + deckIcon('queue') + ' Add all to queue</button>';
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
    head.querySelector('.pl-w-queue').addEventListener('click', () => deckPlQueueAll(name));
    body.appendChild(head);
    const tools = document.createElement('div');
    tools.className = 'pl-win-tools';
    tools.innerHTML = '<button type="button" class="fx-modal-btn pl-w-cur">' + deckIcon('plus') + ' Add slot ' + (activeSlot + 1) + '’s video</button>' +
      '<button type="button" class="fx-modal-btn pl-w-url">' + deckIcon('link') + ' Add link…</button>' +
      '<button type="button" class="fx-modal-btn pl-w-qadd">' + deckIcon('queue') + ' Add whole queue</button>' +
      '<span style="flex:1"></span>' +
      '<button type="button" class="fx-modal-btn pl-w-share" title="Copy a share code (Import in queue tools)">' + deckIcon('share') + ' Share</button>' +
      '<button type="button" class="fx-modal-btn pl-w-del danger">' + deckIcon('trash') + ' Delete</button>';
    tools.querySelector('.pl-w-cur').addEventListener('click', () => { const s = slots[activeSlot]; if (s && s.url) deckPlAddItems(name, [{ url: s.url, label: s.label }]); else errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; });
    tools.querySelector('.pl-w-url').addEventListener('click', async () => {
      const txt = await askText('Add links to “' + name + '”', '', 'Paste one or more video / stream links');
      const urls = deckUrlsFromText(txt || '');
      if (urls.length) deckPlAddItems(name, urls.map(u => ({ url: u }))); else if (txt) errorLine.textContent = 'No playable links in that text.';
    });
    tools.querySelector('.pl-w-qadd').addEventListener('click', () => { if (ytQueue.length) deckPlAddItems(name, ytQueue.filter(it => !it.blobUrl)); else errorLine.textContent = 'The Media queue is empty.'; });
    tools.querySelector('.pl-w-share').addEventListener('click', () => { try { deckCopyUrl(deckPlEncode(name, items)); errorLine.textContent = 'Share code for “' + name + '” copied.'; } catch (e) {} });
    tools.querySelector('.pl-w-del').addEventListener('click', async () => {
      const ok = await deckConfirm('Delete playlist “' + name + '”?', items.length + ' item' + (items.length === 1 ? '' : 's') + ' — the videos themselves are not affected.', 'Delete');
      if (!ok) return;
      delete deckPlaylists[name];
      deckPlWin.name = null;
      deckPlChanged();
      try { document.getElementById('fxModal').classList.remove('open'); } catch (e) {}
      errorLine.textContent = 'Playlist “' + name + '” deleted.';
    });
    body.appendChild(tools);
    const listEl = document.createElement('div');
    listEl.className = 'pl-items';
    if (!items.length) listEl.innerHTML = '<p class="hint">Empty — right-click any video, stream, card or chip → Add to playlist → “' + escHtml(name) + '”, or use the buttons above.</p>';
    let dragFrom = -1;
    items.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = 'pl-row';
      row.draggable = true;
      row.dataset.tipUrl = it.url;
      row.dataset.plItem = String(idx);
      row.dataset.plName = name;
      row.dataset.tipHint = 'Click to play here · drag to reorder · right-click for more';
      const th = deckPlThumb(it);
      const v = deckVinfoGet(it.url);
      row.innerHTML = '<span class="pl-idx">' + (idx + 1) + '</span>' + (th ? '<img alt="" loading="lazy">' : '<span class="pl-noimg">' + deckIcon('film') + '</span>') +
        '<span class="pl-r-main"><b></b><em></em></span>' + deckWatchedBadge(it.url) +
        '<button type="button" class="pl-r-play" title="Play from here">' + deckIcon('play') + '</button>' +
        '<button type="button" class="pl-r-up" title="Move up">↑</button><button type="button" class="pl-r-down" title="Move down">↓</button>' +
        '<button type="button" class="pl-r-x" title="Remove">✕</button>';
      if (th) { const im = row.querySelector('img'); im.src = th; im.onerror = () => im.remove(); }
      try {
        row.querySelector('b').textContent = (typeof deckFriendlyLabel === 'function') ? deckFriendlyLabel(it.url, it.label || it.url) : (it.label || it.url);
      } catch (e) { row.querySelector('b').textContent = it.label || it.url; }
      row.querySelector('em').textContent = [v.channel, v.durSec ? fmtTime(v.durSec) : '', (parseUrl(it.url) || {}).kind || ''].filter(Boolean).join(' · ');
      row.querySelector('.pl-r-play').addEventListener('click', (e) => { e.stopPropagation(); deckPlPlay(name, idx); });
      row.querySelector('.pl-r-x').addEventListener('click', (e) => { e.stopPropagation(); deckPlRemoveAt(name, idx); });
      const move = (d) => { const j = idx + d; if (j < 0 || j >= items.length) return; const [x] = items.splice(idx, 1); items.splice(j, 0, x); deckPlChanged(); };
      row.querySelector('.pl-r-up').addEventListener('click', (e) => { e.stopPropagation(); move(-1); });
      row.querySelector('.pl-r-down').addEventListener('click', (e) => { e.stopPropagation(); move(1); });
      row.addEventListener('click', () => { input.value = it.url; loadUrl(it.url, activeSlot); });
      row.addEventListener('dragstart', (e) => { dragFrom = idx; try { e.dataTransfer.setData('application/x-deck-plmove', String(idx)); e.dataTransfer.setData('text/plain', it.url); } catch (err) {} });
      row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag-over'); });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation(); row.classList.remove('drag-over');
        if (dragFrom >= 0 && dragFrom !== idx) { const [x] = items.splice(dragFrom, 1); items.splice(idx, 0, x); dragFrom = -1; deckPlChanged(); return; }
        const urls = deckPlUrlsFromDrop(e.dataTransfer);
        if (urls.length && dragFrom < 0) deckPlAddItems(name, urls.map(u => ({ url: u })));
      });
      listEl.appendChild(row);
    });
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
    if (mb) mb.addEventListener('click', () => { try { document.getElementById('moreMenu').classList.remove('open'); } catch (e) {} deckPlOpenPicker(); });
    deckPlRenderReel();
    // Thumbnails / durations arrive later: refresh the row now and then.
    setInterval(() => { try { if (document.getElementById('plList')) deckPlRenderReel(); } catch (e) {} }, 30000);
    // "Save queue as playlist" etc. in queue tools: keep the row in sync.
    const __plRefresh = deckPlRefreshSelect;
    deckPlRefreshSelect = function() { const r = __plRefresh.apply(this, arguments); try { deckPlRenderReel(); } catch (e) {} return r; };
  } catch (e) {}
