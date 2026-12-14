'use strict';
(() => {
  let dateDisplayPrefs=DeckDateTime.defaults;
  const deckDateTime=value=>DeckDateTime.dateTime(value,dateDisplayPrefs);
  const api = window.torrent, $ = id => document.getElementById(id);
  const nativeTables = {};
  let resultTableRows=[], libraryTableRows=[];
  let cfg = {}, sources = [], catalog = [], results = [], torrents = [], activeTab = 'search', job = null, pollTimer = null, downloadTimer = null, downloadBusy = false, adding = null, selectedTorrent = null, removing = null, resultSignature = '', sourceBusy = false, searchGeneration = 0;
  let sourceStates = {}, statusSignature = '', lastQuery = '', retryResults = [], retryStates = {}, downloadsStale = false;
  const selectedDownloads = new Set();
  const selectedResults = new Set();
  let torrentFileData = null;
  let added = new Set(), currentAdded = new Set(), addHistory = {}, addedTimer = null, addedBusy = false, speedTorrent = null, completedSet = new Set(), removedMap = {}, addedDisconnected = false;
  // Pagination: per-table page + persisted per-table page size (25/50/100/250).
  const PAGE_SIZES = [25, 50, 100, 250];
  const readPageSize = (key, fallback = 50) => { try { const v = Number(localStorage.getItem('deck-torrent-page-' + key)); if (PAGE_SIZES.includes(v)) return v; } catch (_) {} return fallback; };
  const writePageSize = (key, v) => { try { localStorage.setItem('deck-torrent-page-' + key, String(v)); } catch (_) {} };
  let resultPage = 1, resultPageSize = readPageSize('results', 50), libraryPage = 1, libraryPageSize = readPageSize('library', 50), storagePage = 1, storagePageSize = readPageSize('storage', 50);
  const pageCount = (total, size) => Math.max(1, Math.ceil(total / size));
  const clampPage = (page, total, size) => Math.min(Math.max(1, page), pageCount(total, size));
  function paintPagination(bar, prev, next, label, sizeSel, page, total, size) {
    if (!bar) return;
    const pages = pageCount(total, size);
    bar.hidden = !total;
    if (label) label.textContent = 'Page ' + page + ' of ' + pages + ' · ' + total + ' total';
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= pages;
    if (sizeSel && sizeSel.value !== String(size)) sizeSel.value = String(size);
  }
  const isAdded = r => !!r.hash && added.has(String(r.hash).toLowerCase());
  const isCurrentlyAdded = r => !!r.hash && currentAdded.has(String(r.hash).toLowerCase());
  const wasAdded = r => !!r.hash && !!(addHistory[r.hash] || addHistory[String(r.hash).toLowerCase()]);
  const knownAdded = r => isAdded(r) || wasAdded(r);
  const historyDate = r => { const h = addHistory[r.hash] || addHistory[String(r.hash).toLowerCase()]; if (!h) return ''; const date = value => deckDateTime(value); return h.lastAdded ? 'Added ' + date(h.lastAdded) + (h.firstAdded && h.firstAdded < h.lastAdded - 60000 ? ' · First added ' + date(h.firstAdded) : '') : 'First seen ' + date(h.firstSeen); };
  const lowerHash = r => String(r.hash || '').toLowerCase();
  const isCompleted = r => !!r.hash && completedSet.has(lowerHash(r));
  const removedAtOf = r => { const v = r.hash && removedMap[lowerHash(r)]; return Number.isFinite(v) ? v : null; };
  const completedBadge = r => { const h = r.hash && (addHistory[r.hash] || addHistory[lowerHash(r)]); return h?.completedAt ? 'Completed ' + deckDateTime(h.completedAt) : 'Completed · date unknown'; };
  const resultRange = window.DeckRangeSelection.create(), downloadRange = window.DeckRangeSelection.create(), fileRange = window.DeckRangeSelection.create(), sourceRange = window.DeckRangeSelection.create(), resultSourceRange = window.DeckRangeSelection.create();
  function rangeChecks(range, root, attr, selected, box, event, max) { return range.apply([...root.querySelectorAll('[' + attr + ']:not(:disabled)')].filter(window.DeckRangeSelection.visible).map(n => n.getAttribute(attr)), selected, box.getAttribute(attr), box.checked, event.shiftKey, max); }
  function replaceSet(target, value) { target.clear(); for (const id of value) target.add(id); }
  const resizeControls = new ResizeObserver(() => {
    const header = document.querySelector('header').getBoundingClientRect().height, nav = document.querySelector('nav').getBoundingClientRect().height;
    document.documentElement.style.setProperty('--header-height', header + 'px');
    document.documentElement.style.setProperty('--chrome-height', header + nav + 'px');
    document.documentElement.style.setProperty('--controls-height', ($(activeTab === 'downloads' ? 'downloadControls' : 'searchControls')?.getBoundingClientRect().height || 0) + 'px');
  });
  for (const node of [document.querySelector('header'), document.querySelector('nav'), $('searchControls'), $('downloadControls')]) resizeControls.observe(node);
  let identifyBusy = 0;
  const identifyQueue = [], identified = new Map(), identifyObserver = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { identifyObserver.unobserve(entry.target); identifyQueue.push(entry.target); }
    identifyVisible();
  });
  function identifyVisible() {
    while (identifyBusy < 2 && identifyQueue.length) {
      const node = identifyQueue.shift(), id = node.dataset.id; if (!node.isConnected || identified.has(id) || identified.size >= 200 || (!added.size && !Object.keys(addHistory).length)) continue;
      identifyBusy++; const task = call(api.identify(id)); identified.set(id, task);
      task.then(data => { for (const row of results) if (row.id === id && data.hash) row.hash = data.hash; renderResults(); }).catch(() => {}).finally(() => { identifyBusy--; identifyVisible(); });
    }
  }
  async function refreshAdded() {
    const previousCurrent = JSON.stringify([addedDisconnected, ...currentAdded]);
    clearTimeout(addedTimer); if (addedBusy) return;
    addedBusy = true;
    try { const r = await call(api.added()); added = new Set((r.hashes || []).map(h => String(h).toLowerCase())); currentAdded = new Set((r.currentHashes || r.hashes || []).map(h => String(h).toLowerCase())); addedDisconnected = !!r.disconnected; addHistory = r.history || addHistory; completedSet = new Set((r.completed || []).map(h => String(h).toLowerCase())); removedMap = r.removed || {}; for (const row of results) if (isAdded(row)) selectedResults.delete(row.id); renderResults(previousCurrent !== JSON.stringify([addedDisconnected, ...currentAdded])); if ($('previewDialog').open) { paintPreviewStatus(); if (previewData) updatePreviewSelection(); } }
    catch (_) { /* An unavailable client cannot confirm which results are added. */ }
    finally { addedBusy = false; if (cfg.qbitConnected && activeTab === 'search' && !document.hidden) addedTimer = setTimeout(refreshAdded, 5000); }
  }
  let includedSources = null, sourceOptions = new Map(), imageBusy = 0;
  const previewCache = new Map(), imageQueue = [], galleries = new Map(), downloadCards = new Map(), downloadPreviewStates = new Map();
  const filePreviewCache = new Map();
  const MAX_SHOTS = 20;
  // Base screenshots per video: the first frames of every video are the most
  // useful, so each video starts with this many before the shared budget
  // goes to round-robin extras (when the budget allows; tight budgets share).
  const SHOT_BASE_MIN = 5;
  const shotSets = new Map();
  function shotTitle(shot) { return shot.name + ((shot.frames || 1) > 1 ? ' · frame ' + ((shot.frame || 0) + 1) + ' of ' + shot.frames : ''); }
  // Up to 20 row shots: one per file first, then the per-video base minimum,
  // then extra spread-out video frames dealt round-robin so several videos
  // share the budget instead of the first video taking it all. Each refresh
  // set picks a different interleave of timestamps across every video.
  function planShots(files, set = 0) {
    const list = (files || []).slice(0, MAX_SHOTS);
    const caps = new Map(list.map(f => [f.index, Math.max(1, Math.min(MAX_SHOTS, Number(f.frames) || 1))]));
    const totals = new Map(list.map(f => [f.index, 1]));
    let budget = MAX_SHOTS - list.length;
    for (let round = 1; round < SHOT_BASE_MIN && budget > 0; round++) {
      for (const f of list) {
        if (budget <= 0) break;
        if (f.kind !== 'video') continue;
        if (totals.get(f.index) < caps.get(f.index)) { totals.set(f.index, totals.get(f.index) + 1); budget--; }
      }
    }
    let round = true;
    while (budget > 0 && round) {
      round = false;
      for (const f of list) {
        if (budget <= 0) break;
        if (f.kind !== 'video') continue;
        if (totals.get(f.index) < caps.get(f.index)) { totals.set(f.index, totals.get(f.index) + 1); budget--; round = true; }
      }
    }
    const shots = [];
    for (const f of list) {
      const total = totals.get(f.index);
      for (let frame = 0; frame < total; frame++) shots.push({ index: f.index, name: f.name, kind: f.kind, frame, frames: total, set, progress: 1 });
    }
    return shots;
  }
  function filePreview(hash, shot, shots, observe = true) {
    const frame = element('button', (shot.progress ?? 1) >= 1 ? 'Loading preview…' : 'Preview after download', 'file-preview'); frame.type = 'button'; frame.dataset.hash = hash; frame.dataset.index = shot.index; frame.dataset.frame = shot.frame || 0; frame.dataset.frames = shot.frames || 1; frame.dataset.set = shot.set || 0; frame.dataset.kind = shot.kind || ''; frame.dataset.name = shot.name; frame.title = shotTitle(shot); frame.setAttribute('aria-label', 'Open preview (' + shotTitle(shot) + ')'); frame.disabled = true;
    frame.addEventListener('click', () => window.TorrentPhotos.open(shots.map(s => ({ hash, index: s.index, frame: s.frame || 0, frames: s.frames || 1, set: s.set || 0, title: shotTitle(s) })), shots.indexOf(shot)));
    if (observe && (shot.progress ?? 1) >= 1) filePreviewObserver.observe(frame); return frame;
  }
  let filePreviewBusy = 0;
  const filePreviewQueue = [], filePreviewObserver = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { filePreviewObserver.unobserve(entry.target); filePreviewQueue.push(entry.target); }
    loadFilePreviews();
  });
  function loadFilePreviews() {
    while (filePreviewBusy < 2 && filePreviewQueue.length) {
      // A filtered-out download card is detached but reused later; requeue its frames when it returns.
      const frame = filePreviewQueue.shift(); if (!frame.isConnected) { frame.dataset.deferred = '1'; continue; }
      filePreviewBusy++;
      const shotFrame = Number(frame.dataset.frame) || 0, shotFrames = Number(frame.dataset.frames) || 1, shotSet = Number(frame.dataset.set) || 0;
      const key = frame.dataset.hash + ':' + frame.dataset.index + ':' + shotFrame + '/' + shotFrames + '/s' + shotSet + ':' + frame.dataset.name;
      let task = filePreviewCache.get(key);
      if (!task) { task = call(api.fileThumbnail(frame.dataset.hash, Number(frame.dataset.index), false, shotFrame, shotFrames, shotSet)); filePreviewCache.set(key, task); if (filePreviewCache.size > 160) filePreviewCache.delete(filePreviewCache.keys().next().value); }
      task.then(r => {
        if (!frame.isConnected) { frame.dataset.deferred = '1'; return; }
        if (r.unavailable || !r.data) { filePreviewCache.delete(key); frame.textContent = 'Preview unavailable'; return; }
        const img = element('img'); img.alt = 'Content preview for ' + frame.dataset.name; img.src = r.data; frame.replaceChildren(img); frame.disabled = false;
      }).catch(() => { filePreviewCache.delete(key); if (frame.isConnected) frame.textContent = 'Preview unavailable'; else frame.dataset.deferred = '1'; }).finally(() => { filePreviewBusy--; loadFilePreviews(); });
    }
  }
  const previewObserver = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting && !entry.target.dataset.queued) { previewObserver.unobserve(entry.target); entry.target.dataset.queued = '1'; imageQueue.push(entry.target); }
    loadPreviews();
  }, { rootMargin: '150px' });
  function loadPreviews() {
    while (imageBusy < 3 && imageQueue.length) {
      const img = imageQueue.shift(); if (!img.isConnected) { if (img) delete img.dataset.queued; continue; }
      imageBusy++;
      let task = previewCache.get(img.dataset.key);
      if (!task) {
        task = call(api.image(img.dataset.id, Number(img.dataset.index), img.dataset.key)).then(r => r.data);
        previewCache.set(img.dataset.key, task); if (previewCache.size > 100) previewCache.delete(previewCache.keys().next().value);
      }
      task.then(data => { if (img.isConnected) { img.src = data; img.parentElement.classList.add('loaded'); } }).catch(() => { if (img.isConnected) img.parentElement.remove(); }).finally(() => { imageBusy--; loadPreviews(); });
    }
  }
  function previews(id, images, title, scope = 'results') {
    const key = scope + ':' + id + ':' + (images || []).join('|'), saved = galleries.get(key);
    if (saved) { for (const img of saved.querySelectorAll('img')) if (!img.parentElement.classList.contains('loaded') && !img.dataset.queued) previewObserver.observe(img); return saved; }
    const gallery = element('div', undefined, 'row-previews');
    for (const [index, url] of (images || []).entries()) {
      const frame = element('button', undefined, 'preview-frame'), img = element('img'); frame.type = 'button'; frame.setAttribute('aria-label', 'Open screenshot ' + (index + 1) + ' for ' + title);
      frame.addEventListener('click', () => window.TorrentPhotos.open(images.map((url, index) => ({ id, index, url, title })), index));
      img.alt = 'Preview ' + (index + 1) + ' for ' + title; img.dataset.id = id; img.dataset.index = index; img.dataset.key = url;
      img.addEventListener('error', () => frame.remove(), { once: true });
      frame.append(img); gallery.append(frame); previewObserver.observe(img);
    }
    galleries.set(key, gallery); if (galleries.size > 150) { const old = [...galleries].find(([, node]) => !node.isConnected); if (old) galleries.delete(old[0]); }
    return gallery;
  }
  let downloadPreviewBusy = 0;
  const downloadPreviewQueue = [], downloadPreviewObserver = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { downloadPreviewObserver.unobserve(entry.target); const state = downloadPreviewStates.get(entry.target.dataset.hash); if (state) downloadPreviewQueue.push(state.node); }
    loadDownloadPreviews();
  }, { rootMargin: '150px' });
  function downloadPreviews(t) {
    let state = downloadPreviewStates.get(t.hash);
    if (!state) {
      const node = element('div', undefined, 'download-file-previews'); node.dataset.hash = t.hash;
      const refresh = element('button', '⟳', 'shot-nav shot-refresh'); refresh.type = 'button'; refresh.title = 'Get a new set of screenshots'; refresh.setAttribute('aria-label', 'Get a new set of screenshots for this download');
      const filters = element('div', undefined, 'shot-filter-group'); filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', 'Filter previews');
      for (const [value, label] of [['all', 'All'], ['video', 'Videos'], ['image', 'Images']]) {
        const b = element('button', label, 'shot-filter'); b.type = 'button'; b.dataset.shotFilter = value;
        b.title = value === 'all' ? 'Show video and image previews' : 'Show only ' + label.toLowerCase() + ' previews';
        b.setAttribute('aria-label', b.title + ' for this download'); b.setAttribute('aria-pressed', String(value === 'all'));
        b.addEventListener('click', () => {
          const st = downloadPreviewStates.get(node.dataset.hash);
          if (!st) return;
          st.filter = value;
          applyShotFilter(st);
        });
        filters.append(b);
      }
      const prev = element('button', '‹', 'shot-nav shot-prev'); prev.type = 'button'; prev.setAttribute('aria-label', 'Scroll screenshots left');
      const strip = element('div', undefined, 'shot-strip'); strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', 'Video screenshots');
      const next = element('button', '›', 'shot-nav shot-next'); next.type = 'button'; next.setAttribute('aria-label', 'Scroll screenshots right');
      const scroll = by => strip.scrollBy({ left: by, behavior: 'smooth' });
      refresh.addEventListener('click', () => {
        const hash = node.dataset.hash;
        shotSets.set(hash, ((shotSets.get(hash) || 0) + 1) % 4);
        for (const key of [...filePreviewCache.keys()]) if (key.startsWith(hash + ':')) filePreviewCache.delete(key);
        const st = downloadPreviewStates.get(hash);
        if (st) { st.signature = ''; st.nextAt = 0; downloadPreviewQueue.push(st.node); }
        loadDownloadPreviews();
      });
      prev.addEventListener('click', () => scroll(-strip.clientWidth * 0.8));
      next.addEventListener('click', () => scroll(strip.clientWidth * 0.8));
      strip.addEventListener('scroll', () => updateShotNav(state), { passive: true });
      node.append(refresh, filters, prev, strip, next);
      state = { node, strip, prev, next, nextAt: 0, pending: false, signature: '', filter: 'all' };
      downloadPreviewStates.set(t.hash, state);
      requestAnimationFrame(() => updateShotNav(state));
    }
    return state.node;
  }
  // Per-row preview filter (All / Videos / Images): display-only, so fresh
  // shot sets and card rebuilds re-apply the row's stored choice.
  function applyShotFilter(state) {
    if (!state || !state.strip.isConnected) return;
    for (const b of state.node.querySelectorAll('.shot-filter')) b.setAttribute('aria-pressed', String(b.dataset.shotFilter === state.filter));
    for (const frame of state.strip.querySelectorAll('.file-preview')) {
      frame.style.display = (state.filter === 'all' || (frame.dataset.kind || '') === state.filter) ? '' : 'none';
    }
    updateShotNav(state);
  }
  function updateShotNav(state) {
    if (!state || !state.strip.isConnected) return;
    const max = state.strip.scrollWidth - state.strip.clientWidth;
    const scrollable = max > 2, dead = !cfg.qbitConnected;
    state.node.classList.toggle('single', !scrollable);
    const refresh = state.node.querySelector('.shot-refresh');
    if (refresh) refresh.disabled = dead;
    for (const b of state.node.querySelectorAll('.shot-filter')) b.disabled = dead;
    state.prev.disabled = dead || !scrollable || state.strip.scrollLeft <= 1;
    state.next.disabled = dead || !scrollable || state.strip.scrollLeft >= max - 1;
  }
  function loadDownloadPreviews() {
    while (downloadPreviewBusy < 2 && downloadPreviewQueue.length) {
      const node = downloadPreviewQueue.shift(), state = downloadPreviewStates.get(node.dataset.hash);
      if (!node.isConnected || !state || state.pending || Date.now() < state.nextAt || !cfg.qbitConnected) continue;
      state.pending = true; downloadPreviewBusy++;
      call(api.downloadPreviews(node.dataset.hash)).then(r => {
        const shots = planShots(r.files || [], shotSets.get(node.dataset.hash) || 0), signature = JSON.stringify(shots);
        if (signature !== state.signature) {
          for (const frame of state.strip.querySelectorAll('.file-preview')) filePreviewObserver.unobserve(frame);
          state.strip.replaceChildren(...shots.map(s => { const button = filePreview(node.dataset.hash, s, shots, false); filePreviewQueue.push(button); return button; }));
          loadFilePreviews();
          state.signature = signature; applyShotFilter(state);
        }
        state.nextAt = Date.now() + (torrents.find(t => t.hash === node.dataset.hash)?.progress >= 1 ? 60000 : 10000);
      }).catch(() => { state.nextAt = Date.now() + 30000; }).finally(() => { state.pending = false; downloadPreviewBusy--; loadDownloadPreviews(); });
    }
  }
  const fmtSize = n => n === null || n === undefined || n < 0 ? '—' : (() => { let p = 0; while (n >= 1024 && p < 5) { n /= 1024; p++; } return (p ? n.toFixed(1) : Math.round(n)) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'][p]; })();
  const fmtCount = n => n === null || n === undefined || n < 0 ? '—' : Number(n).toLocaleString();
  const eta = n => !n || n >= 8640000 ? '—' : n >= 3600 ? Math.floor(n / 3600) + 'h ' + Math.floor(n % 3600 / 60) + 'm' : n >= 60 ? Math.floor(n / 60) + 'm' : Math.round(n) + 's';
  function element(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
  function button(text, action, data = {}, cls = '') { const b = element('button', text, cls); b.type = 'button'; b.dataset.action = action; Object.assign(b.dataset, data); return b; }
  function notice(text, error = false, actions) {
    const box = $('notice'); box.replaceChildren();
    if (text) box.append(document.createTextNode(text));
    box.hidden = !text && !(actions && actions.length); box.classList.toggle('error', error);
    for (const a of actions || []) {
      if (!a || !a.label) continue;
      const b = element('button', a.label, 'notice-act'); b.type = 'button'; b.addEventListener('click', () => runNoticeAction(a));
      box.append(b);
    }
  }
  async function runNoticeAction(a) {
    try {
      if (a.act === 'fileAction') {
        await call(api.fileAction({ hash: a.hash, index: Number(a.index), action: a.action }));
        notice(a.action === 'play' ? 'Playing in the main Deck window.' : a.action === 'queue' ? 'Added to Deck’s media queue.' : 'Opened the file location.');
      }
    } catch (e) { notice(e.message, true); }
  }
  async function call(promise) { const r = await promise; if (!r || !r.ok) throw new Error(r?.error || 'The app could not complete this action.'); return r; }
  function busy(b, on) { b.disabled = on; b.setAttribute('aria-busy', String(on)); }
  async function act(b, fn) { busy(b, true); try { await fn(); } catch (e) { if ($('filesDialog').open) $('fileStatus').textContent = e.message; else if ($('removeDialog').open) $('removeError').textContent = e.message; else notice(e.message, true); } finally { busy(b, false); } }
  function showTab(tab) {
    activeTab = tab;
    for (const b of document.querySelectorAll('nav [data-tab]')) { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $(b.dataset.tab + 'Panel').hidden = !on; }
    clearTimeout(downloadTimer); clearTimeout(addedTimer); if (tab === 'downloads') refreshDownloads(); else if (tab === 'search') refreshAdded(); else if (tab === 'library') refreshLibrary(); else if (tab === 'storage') refreshStorage();
  }
  function updateConnection() {
    // One status display only: the connection button in the header (the
    // previous centre readout repeated the same text next to it).
    $('connectionShortcut').classList.toggle('connected', !!cfg.qbitConnected);
    const parts = [cfg.qbitConnected ? 'qBittorrent connected' : 'qBittorrent not connected'];
    if (cfg.jackettConnected) parts.push('helper connected');
    $('connectionLabel').textContent = parts.join(' · ');
    $('connectionShortcut').title = 'Connection settings — ' + parts.join(' · ');
    const tally = $('tallyLight'); if (tally) tally.classList.toggle('live', !!cfg.qbitConnected);
    $('qbitPassword').placeholder = cfg.hasPassword ? 'Saved password — leave blank to keep' : 'Web UI password';
    $('jackettKey').placeholder = cfg.hasJackettKey ? 'Saved key — leave blank to keep' : 'Jackett API key';
    $('qbitStatus').textContent = cfg.qbitConnected ? 'Connected. Downloads can be managed here.' : '';
    $('jackettStatus').textContent = cfg.jackettConnected ? 'Connected. Open Sources to add sites.' : '';
    for (const [, st] of downloadPreviewStates) updateShotNav(st);
  }
  async function loadConfig() {
    const data = await call(api.config()); cfg = data.config;
    // Hub theme (Settings → main → torrent-update) wins when present; shared
    // localStorage + storage events cover the rest.
    if (data.config && data.config.theme) applyHubTheme(data.config.theme);
    $('qbitUrl').value = cfg.qbitUrl; $('qbitUser').value = cfg.username; $('jackettUrl').value = cfg.jackettUrl; $('defaultFolder').value = cfg.savePath || '';
    $('qbitInstalled').textContent = data.qbitInstalled ? 'qBittorrent is installed on this PC.' : 'Install qBittorrent to manage downloads. Search works independently.';
    if ($('watchReconnect')) $('watchReconnect').checked = cfg.watchReconnect !== false;
    updateConnection(); renderAutomation(); return data;
  }
  function sourceMatches(s) { const text = $('sourceFilter').value.toLowerCase().trim(); return !text || (s.name + ' ' + s.url + ' ' + s.kind + ' ' + (s.about || '')).toLowerCase().includes(text); }
  function sourceCard(source, available = false) {
    const card = element('div', undefined, 'source-card');
    const info = element('div', undefined, 'source-info'); info.append(element('strong', source.name), element('small', available ? 'Public site · search helper' : source.kind === 'qbit' ? 'qBittorrent plugin' : source.kind === 'jackett' ? 'Search helper' : 'Direct search' + (source.about ? ' · ' + source.about : '')));
    if (!available) {
      const label = element('label'); const box = element('input'); box.type = 'checkbox'; box.checked = cfg.enabled.includes(source.id); box.dataset.source = source.id; box.setAttribute('aria-label', 'Search ' + source.name); label.append(box, info); card.append(label);
      if (source.kind === 'builtin') card.append(button('Verify', 'verify', { source: source.id }));
    } else { card.append(info, button('Add', 'add-source', { source: source.id })); }
    return card;
  }
  function renderSources() {
    $('sources').replaceChildren(...sources.filter(sourceMatches).map(s => sourceCard(s)));
    const available = catalog.filter(s => s.type === 'public' && !sources.some(x => x.id === s.id));
    $('catalogSection').hidden = !catalog.length;
    $('catalogSummary').textContent = available.length + ' public sources available to add. The full helper catalog has ' + catalog.length + ' sources; private sites require their own accounts/configuration.';
    $('catalog').replaceChildren(...available.filter(sourceMatches).map(s => sourceCard(s, true)));
    const previous = $('searchSource').value; $('searchSource').replaceChildren(new Option('All enabled sources', 'all'));
    for (const s of sources.filter(s => cfg.enabled.includes(s.id))) $('searchSource').add(new Option(s.name + (s.kind === 'builtin' ? '' : ' · ' + (s.kind === 'qbit' ? 'qBit' : 'helper')), s.id));
    if ([...$('searchSource').options].some(o => o.value === previous)) $('searchSource').value = previous;
    renderHealth();
  }
  async function refreshSources(refresh = false) {
    const data = await call(api.sources(refresh)); sources = data.sources; catalog = data.catalog; renderSources();
    $('helperOffline').hidden = !data.helperOffline;
    $('helperOffline').textContent = data.helperOffline ? 'The search helper is offline. Its sources below are from the catalog saved ' + deckDateTime(data.helperOffline) + ' and will search again once it reconnects.' : '';
  }
  async function saveEnabled() { await call(api.save({ enabled: cfg.enabled })); renderSources(); }
  function renderStatus(statuses) {
    sourceStates = statuses;
    const entries = Object.entries(statuses), counts = {};
    for (const [, s] of entries) counts[s.state] = (counts[s.state] || 0) + 1;
    $('sourceProgress').hidden = !entries.length; $('sourceProgressCount').textContent = '(' + entries.length + ')';
    $('sourceProgressSummary').replaceChildren(...[['done', 'finished'], ['searching', 'searching'], ['waiting', 'queued'], ['error', 'unavailable'], ['cancelled', 'stopped']].filter(([state]) => counts[state]).map(([state, label]) => element('span', counts[state] + ' ' + label, 'status-count ' + state)));
    $('retryFailed').disabled = $('disableFailed').disabled = !!job || !counts.error;
    const filter = $('statusFilter').value.trim().toLowerCase(), stateFilter = $('statusState').value;
    const sig = JSON.stringify(statuses) + '|' + filter + '|' + stateFilter;
    if (sig === statusSignature) return; statusSignature = sig;
    const rank = { error: 0, searching: 1, waiting: 2, done: 3, cancelled: 4 };
    const nameOf = id => sources.find(s => s.id === id)?.name || id;
    const filtered = entries.filter(([id, state]) => (stateFilter === 'all' || state.state === stateFilter) && (!filter || (nameOf(id) + ' ' + id).toLowerCase().includes(filter)));
    filtered.sort((a, b) => (rank[a[1].state] ?? 5) - (rank[b[1].state] ?? 5) || nameOf(a[0]).localeCompare(nameOf(b[0])));
    $('sourceStatus').replaceChildren(...filtered.map(([id, state]) => {
      const row = element('div', undefined, 'source-status-row ' + state.state); row.dataset.source = id;
      const name = element('div', undefined, 'status-source'); name.append(element('strong', nameOf(id)), element('small', id.startsWith('jackett:') ? 'Search helper' : id.startsWith('qbit:') ? 'qBittorrent plugin' : 'Direct search'));
      const label = state.state === 'done' ? (state.count === undefined ? 'Finished' : state.count + ' results') : ({ error: 'Unavailable', searching: 'Searching', waiting: 'Queued', cancelled: 'Stopped' }[state.state] || state.state);
      const info = element('div', undefined, 'status-info'); info.append(element('span', label, 'status-label'));
      if (state.error) {
        const error = /^HTTP 400$/i.test(state.error) ? 'Source rejected the search. Check its settings or retry.' : state.error;
        const detail = element('span', error, 'status-error'); detail.title = state.error; info.append(detail);
        if (id.startsWith('jackett:')) {
          const advice = /FlareSolverr|Challenge detected|Cloudflare/i.test(error) ? 'Check this site in Jackett. A Cloudflare challenge may require FlareSolverr.' : /ERR_NAME_NOT_RESOLVED|ENOTFOUND|No such host|Name or service not known/i.test(error) ? 'Check the site address in Jackett; the site may have moved or be unreachable on your connection.' : /Could not find releases|parse|selector|layout/i.test(error) ? 'Update Jackett and check this site’s settings; its page layout may have changed.' : /Jackett HTTP (401|403)/i.test(error) ? 'Check the Jackett address and API key in Connections.' : /timed?\s*out|timeout|cancelled/i.test(error) ? 'Retry later or disable this source. Working sources remain available.' : 'Test this site in Jackett. You can retry or disable unavailable sources here.';
          info.append(element('small', advice, 'status-advice'));
        }
      }
      row.append(name, info);
      if (state.verify) row.append(button('Verify site', 'verify', { source: id }));
      else if (state.state === 'error' && id.startsWith('jackett:')) row.append(button('Helper settings', 'helper-settings'));
      return row;
    }));
    if (!filtered.length) $('sourceStatus').append(element('p', 'No sources match this filter.', 'status-empty'));
  }
  function mergeResults(old, incoming) {
    const combined = new Map();
    for (const row of old.concat(incoming)) {
      const key = row.hash || row.download || row.id, previous = combined.get(key);
      if (!previous) combined.set(key, { ...row, sources: [...row.sources], sourceIds: [...(row.sourceIds || [row.sourceId])], images: [...(row.images || [])] });
      else { previous.sources = [...new Set(previous.sources.concat(row.sources))]; previous.sourceIds = [...new Set(previous.sourceIds.concat(row.sourceIds || [row.sourceId]))]; previous.images = [...new Set(previous.images.concat(row.images || []))].slice(0, 6); if ((row.seeds ?? -1) > (previous.seeds ?? -1)) { previous.seeds = row.seeds; previous.leeches = row.leeches; } }
    }
    return [...combined.values()];
  }
  // Search text matching shared by result filters and the download finder:
  // quoted "exact phrases" must appear verbatim, -words and -"phrases" exclude
  // matches, and plain words may appear in any order (case-insensitive).
  function parseSearchText(raw) {
    const must = [], mustNot = [];
    const re = /(-?)"([^"]+)"|(-?)(\S+)/g;
    let m;
    while ((m = re.exec(String(raw || '')))) {
      const neg = m[1] === '-' || m[3] === '-';
      const term = (m[2] !== undefined ? m[2] : m[4]).toLowerCase().replace(/\s+/g, ' ').trim();
      if (!term) continue;
      (neg ? mustNot : must).push(term);
    }
    return { must, mustNot };
  }
  function matchSearchText(haystack, parsed) {
    const text = String(haystack || '').toLowerCase().replace(/\s+/g, ' ');
    return parsed.must.every(t => text.includes(t)) && !parsed.mustNot.some(t => text.includes(t));
  }
  // Relevance for Name sorting: longer terms weigh more, titles that start
  // with a term or match it on a word boundary rank above mid-word matches.
  function relevanceScore(title, terms) {
    const text = String(title || '').toLowerCase().replace(/\s+/g, ' ');
    let score = 0;
    for (const t of terms) {
      const at = text.indexOf(t);
      if (at < 0) continue;
      score += t.length >= 4 ? 3 : 2;
      if (at === 0) score += 5;
      else if (/[\s\-_([{/"'.]/.test(text[at - 1])) score += 2;
    }
    return score;
  }
  // ——— Result filters: numbers, age and quality/resolution/type chips ———
  const RES_ORDER = ['2160p', '1080p', '720p', '480p', ''], TAG_ORDER = ['REMUX', 'BluRay', 'WEB-DL', 'WEBRip', 'HDTV', 'DVDRip', 'CAM', 'HDR', 'x265', 'x264', 'AV1', 'Atmos', 'TrueHD', 'DTS', 'AC3', 'AAC', 'FLAC', 'MP3', 'Opus'];
  const TYPE_LABEL = { movies: 'Movies', tv: 'TV', anime: 'Anime', music: 'Music', software: 'Software', books: 'Books', other: 'Other' };
  const chipSel = { res: new Set(), tag: new Set(), type: new Set() };
  const chipCount = () => chipSel.res.size + chipSel.tag.size + chipSel.type.size;
  function ago(ms) {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    return s < 3600 ? Math.max(1, Math.round(s / 60)) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : s < 86400 * 60 ? Math.round(s / 86400) + 'd ago' : s < 86400 * 730 ? Math.round(s / 86400 / 30) + 'mo ago' : Math.round(s / 86400 / 365) + 'y ago';
  }
  function numericFilters() {
    const num = id => { const v = $(id).value.trim(); const n = Number(v); return v !== '' && Number.isFinite(n) && n >= 0 ? n : null; };
    const unit = Number($('fSizeUnit').value) || 1073741824, f = { minSeeds: num('fMinSeeds'), minSize: num('fMinSize'), maxSize: num('fMaxSize'), maxAge: Number($('fMaxAge').value) || null, undated: $('fUndated').checked, hideSuspicious: $('fHideSuspicious').checked };
    if (f.minSize !== null) f.minSize *= unit; if (f.maxSize !== null) f.maxSize *= unit;
    f.active = [f.minSeeds !== null, f.minSize !== null, f.maxSize !== null, !!f.maxAge, f.hideSuspicious].filter(Boolean).length;
    return f;
  }
  // Unknown values never pass a numeric limit, except undated results when allowed.
  function passesNumeric(r, f) {
    if (f.minSeeds !== null && !((r.seeds ?? -1) >= f.minSeeds)) return false;
    if (f.minSize !== null && !((r.size ?? -1) >= f.minSize)) return false;
    if (f.maxSize !== null && !(r.size !== null && r.size !== undefined && r.size <= f.maxSize)) return false;
    if (f.maxAge && (r.dateMs ? Date.now() - r.dateMs > f.maxAge * 86400000 : !f.undated)) return false;
    if (f.hideSuspicious && r.warnings?.some(w => w.level === 'danger')) return false;
    return true;
  }
  // Within a group any chip matches; across groups all must match. Quality tags must all be present.
  function passesChips(r) {
    if (chipSel.res.size && !chipSel.res.has(r.resolution || '')) return false;
    if (chipSel.type.size && !chipSel.type.has(r.type || 'other')) return false;
    if (chipSel.tag.size && ![...chipSel.tag].every(t => (r.tags || []).includes(t))) return false;
    return true;
  }
  function renderQualityChips() {
    const counts = { res: new Map(), tag: new Map(), type: new Map() };
    for (const r of results) {
      counts.res.set(r.resolution || '', (counts.res.get(r.resolution || '') || 0) + 1);
      counts.type.set(r.type || 'other', (counts.type.get(r.type || 'other') || 0) + 1);
      for (const t of r.tags || []) counts.tag.set(t, (counts.tag.get(t) || 0) + 1);
    }
    const sig = JSON.stringify([[...counts.res], [...counts.tag], [...counts.type], [...chipSel.res], [...chipSel.tag], [...chipSel.type]]);
    const bar = $('qualityChips'); bar.hidden = !results.length;
    if (bar.dataset.signature === sig) return; bar.dataset.signature = sig;
    const focused = document.activeElement?.dataset?.chip;
    const group = (label, kind, keys, name) => {
      const present = keys.filter(k => counts[kind].has(k) || chipSel[kind].has(k)); if (!present.length) return null;
      const g = element('div', undefined, 'chip-group'); g.append(element('span', label, 'chip-label'));
      for (const k of present) {
        const b = button('', 'chip', { chip: kind + ':' + k }, 'fchip'); b.setAttribute('aria-pressed', String(chipSel[kind].has(k)));
        b.append(document.createTextNode(name(k)), element('small', String(counts[kind].get(k) || 0))); g.append(b);
      }
      return g;
    };
    const groups = [group('Resolution', 'res', RES_ORDER, k => k || 'Unknown'), group('Quality', 'tag', TAG_ORDER, k => k), group('Type', 'type', Object.keys(TYPE_LABEL), k => TYPE_LABEL[k])].filter(Boolean);
    if (chipCount()) { const clear = button('Clear chips', 'chip-clear', {}, 'fchip'); groups.push(clear); }
    bar.replaceChildren(...groups);
    if (focused) bar.querySelector('[data-chip="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
  }
  function resultPills(r) {
    const box = element('div', undefined, 'pills');
    if (r.resolution) box.append(element('span', r.resolution, 'pill res'));
    for (const t of (r.tags || []).slice(0, 6)) box.append(element('span', t, 'pill'));
    if (r.type && r.type !== 'other') box.append(element('span', TYPE_LABEL[r.type] || r.type, 'pill type'));
    const warns = r.warnings || [];
    if (warns.length) {
      const danger = warns.some(w => w.level === 'danger'), pill = element('span', danger ? '⚠ Suspicious' : '⚠ Check', 'pill ' + (danger ? 'danger' : 'warn'));
      pill.title = warns.map(w => '• ' + w.text).join('\n'); pill.tabIndex = 0; pill.setAttribute('aria-label', (danger ? 'Suspicious: ' : 'Check: ') + warns.map(w => w.text).join('; '));
      box.append(pill);
    }
    return box;
  }
  function renderResults(force = false) {
    renderResultSources();
    const normalize = value => value.trim().toLowerCase().replace(/\s+/g, ' ');
    const query = normalize($('query').value), queryFilter = query === normalize(lastQuery) ? '' : query;
    const queryParsed = parseSearchText(queryFilter), filterParsed = parseSearchText($('resultFilter').value);
    const relevanceTerms = queryParsed.must.concat(filterParsed.must.filter(t => !queryParsed.must.includes(t)));
    const numeric = numericFilters();
    let rows = results.filter(r => {
      const text = (r.title + ' ' + r.sources.join(' ')).toLowerCase();
      return (!$('hideAdded').checked || !knownAdded(r)) && (!includedSources || (r.sourceIds || [r.sourceId]).some(id => includedSources.has(id))) && matchSearchText(text, filterParsed) && matchSearchText(text, queryParsed) && passesNumeric(r, numeric) && passesChips(r);
    });
    $('queryHint').hidden = !results.length;
    renderQualityChips();
    const sort = $('sort').value;
    if (sort === 'name' && relevanceTerms.length) {
      const scores = new Map(rows.map(r => [r.id, relevanceScore(r.title, relevanceTerms)]));
      rows.sort((a, b) => scores.get(b.id) - scores.get(a.id) || (b.seeds ?? -1) - (a.seeds ?? -1) || a.title.localeCompare(b.title));
    } else rows.sort((a, b) => sort === 'name' ? a.title.localeCompare(b.title) : sort === 'newest' ? (b.dateMs ?? -1) - (a.dateMs ?? -1) || (b.seeds ?? -1) - (a.seeds ?? -1) : sort === 'source' ? a.sources.join(' · ').localeCompare(b.sources.join(' · ')) || (b.seeds ?? -1) - (a.seeds ?? -1) || a.title.localeCompare(b.title) : sort === 'sizeAsc' ? (a.size ?? Infinity) - (b.size ?? Infinity) : sort === 'sizeDesc' ? (b.size ?? -1) - (a.size ?? -1) : (b.seeds ?? -1) - (a.seeds ?? -1) || a.title.localeCompare(b.title));
    rows=nativeTables.results?.sortRows(rows)||rows;resultTableRows=rows;
    const hasFilter = filterParsed.must.length > 0 || filterParsed.mustNot.length > 0 || numeric.active || chipCount() > 0;
    $('resultFilters').dataset.active = String(numeric.active);
    $('resultFiltersLabel').textContent = numeric.active ? 'Filters · ' + numeric.active : 'Filters';
    $('resultFilterSummary').hidden = !hasFilter && !queryFilter && !includedSources && !$('hideAdded').checked;
    $('resultVisibleCount').textContent = rows.length + ' of ' + results.length + ' results match';
    $('resultSelectionCount').textContent = selectedResults.size + ' selected'; $('addSelectedResults').disabled = !selectedResults.size;
    // Clamp the page when live poll updates shrink the list; never yank to page 1.
    resultPage = clampPage(resultPage, rows.length, resultPageSize);
    const sig = sort + '|' + $('resultFilter').value + '|' + queryFilter + '|' + resultPage + '|' + resultPageSize + '|' + cfg.qbitConnected + '|' + !!added.size + '|' + [...completedSet].join(',') + '|' + JSON.stringify(removedMap) + '|' + rows.map(r => r.id + ':' + r.seeds + ':' + isAdded(r) + ':' + historyDate(r) + ':' + isCompleted(r) + ':' + removedAtOf(r) + ':' + completedBadge(r) + ':' + selectedResults.has(r.id) + ':' + r.sources.join(',') + ':' + r.images?.join(',') + ':' + (r.fileCount ?? '') + ':' + (r.warnings || []).length).join('|');
    if (!force && sig === resultSignature) { paintPagination($('resultPagination'), $('resultPrev'), $('resultNext'), $('resultPageLabel'), $('resultPageSize'), resultPage, rows.length, resultPageSize); return; } resultSignature = sig;
    const focus = $('results').contains(document.activeElement) ? { id: document.activeElement.dataset.id, action: document.activeElement.dataset.action, select: document.activeElement.dataset.resultSelect } : null;
    identifyObserver.disconnect(); for (const img of $('results').querySelectorAll('.row-previews img')) previewObserver.unobserve(img);
    const pageRows = rows.slice((resultPage - 1) * resultPageSize, resultPage * resultPageSize);
    const nodes = pageRows.map(r => {
      const row = element('tr'); row.dataset.id = r.id; row.tabIndex = -1; const title = element('td'), content = element('div', undefined, 'result-info'), text = element('div', undefined, 'result-text');
      const meta = [r.sources.join(' · ')]; if (r.dateMs) meta.push(ago(r.dateMs)); if (r.fileCount) meta.push(r.fileCount + ' file' + (r.fileCount === 1 ? '' : 's'));
      text.append(element('div', r.title, 'name'), element('div', meta.join(' · '), 'metadata'), resultPills(r)); content.append(text); if (r.images?.length) content.append(previews(r.id, r.images, r.title)); title.append(content);
      if (r.warnings?.some(w => w.level === 'danger')) row.classList.add('suspicious');
      if (!r.hash && (added.size || Object.keys(addHistory).length) && !identified.has(r.id)) identifyObserver.observe(row);
      if (knownAdded(r)) { row.classList.add('already-added'); text.append(element('span', addedDisconnected ? 'Added before · current status unavailable' : isCurrentlyAdded(r) ? 'Currently added' : isAdded(r) ? 'Being added' : 'Previously added', 'added-badge')); if (wasAdded(r)) text.append(element('div', historyDate(r), 'metadata')); }
      if (isCompleted(r)) text.append(element('span', completedBadge(r), 'added-badge'));
      { const at = removedAtOf(r); if (at && !isAdded(r)) text.append(element('span', 'Removed ' + deckDateTime(at), 'added-badge')); }
      const box = element('input'); box.type = 'checkbox'; box.dataset.resultSelect = r.id; box.checked = selectedResults.has(r.id); box.disabled = isAdded(r); box.setAttribute('aria-label', 'Select ' + r.title); content.prepend(box);
      const size = element('td', fmtSize(r.size), 'numeric'); const peers = element('td', undefined, 'numeric'); peers.append(element('span', fmtCount(r.seeds), 'seeds'), document.createTextNode(' / ' + fmtCount(r.leeches)));
      const actions = element('td'); const wrap = element('div', undefined, 'row-actions'); wrap.append(button(isAdded(r) ? 'In downloads' : 'Download', isAdded(r) ? 'view-downloads' : 'download', { id: r.id }, isAdded(r) ? '' : 'primary'), button('Magnet', 'magnet', { id: r.id }), button('Files', 'preview', { id: r.id }), button('Copy link', 'copy', { id: r.id }));
      if (r.directUrl) wrap.append(button('Play file', 'play-direct', { id: r.id }), button('Save file', 'download-file', { id: r.id }));
      if (r.detail) wrap.append(button('Details', 'details', { id: r.id, source: r.sourceId })); actions.append(wrap); row.append(title, size, peers, actions); return row;
    });
    $('results').replaceChildren(...nodes); $('resultContainer').hidden = !rows.length; if ($('moreResults')) $('moreResults').hidden = true;
    paintPagination($('resultPagination'), $('resultPrev'), $('resultNext'), $('resultPageLabel'), $('resultPageSize'), resultPage, rows.length, resultPageSize);
    initResizers($('resultContainer').querySelector('table'), 'results');
    if (focus) [...$('results').querySelectorAll('button, input')].find(e => focus.select ? e.dataset.resultSelect === focus.select : e.dataset.id === focus.id && e.dataset.action === focus.action)?.focus({ preventScroll: true });
    $('searchEmpty').hidden = !!rows.length || !!job;
    if (results.length && !rows.length) { $('searchEmpty').hidden = false; $('searchEmpty').querySelector('h1').textContent = 'No results match your filters.'; $('searchEmpty').querySelector('p').textContent = 'Clear the filters above or include more sources.'; }
    renderSearchEmpty();
  }
  function renderResultSources() {
    sourceOptions = new Map();
    for (const r of results) for (const id of r.sourceIds || [r.sourceId]) {
      const old = sourceOptions.get(id); if (old) old.count++;
      else { const s = sources.find(s => s.id === id); sourceOptions.set(id, { name: s ? s.name + (s.kind === 'builtin' ? ' · Direct' : s.kind === 'qbit' ? ' · qBit' : ' · Helper') : r.source, count: 1 }); }
    }
    const count = includedSources ? [...sourceOptions.keys()].filter(id => includedSources.has(id)).length : sourceOptions.size;
    $('resultSourcesLabel').textContent = 'Sources · ' + (includedSources ? count + '/' + sourceOptions.size : 'All');
    const filter = $('resultSourceFilter').value.trim().toLowerCase();
    const entries = [...sourceOptions.entries()].filter(([, s]) => !filter || s.name.toLowerCase().includes(filter)).sort((a, b) => a[1].name.localeCompare(b[1].name));
    const signature = JSON.stringify([entries, includedSources && [...includedSources]]);
    if ($('resultSourceList').dataset.signature === signature) return;
    const focused = document.activeElement?.dataset.resultSource;
    $('resultSourceList').dataset.signature = signature;
    $('resultSourceList').replaceChildren(...entries.map(([id, s]) => {
      const label = element('label', undefined, 'source-choice'), box = element('input'); box.type = 'checkbox'; box.dataset.resultSource = id; box.checked = !includedSources || includedSources.has(id); label.append(box, element('span', s.name), element('small', String(s.count))); return label;
    }));
    if (!entries.length) $('resultSourceList').append(element('p', results.length ? 'No sources match.' : 'Search to see sources with results.', 'hint'));
    if (focused) [...$('resultSourceList').querySelectorAll('input')].find(b => b.dataset.resultSource === focused)?.focus();
    positionSourceFilter();
  }
  function positionSourceFilter() {
    if (!$('resultSources').open || activeTab !== 'search') return;
    const panel = $('resultSources').querySelector('.result-source-panel'), anchor = $('resultSourcesLabel').getBoundingClientRect();
    panel.style.position = 'fixed'; panel.style.maxHeight = Math.max(120, innerHeight - 24) + 'px'; panel.style.overflowY = 'auto';
    panel.style.left = Math.max(12, Math.min(anchor.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 12)) + 'px';
    panel.style.top = Math.max(12, Math.min(anchor.bottom + 8, innerHeight - panel.offsetHeight - 12)) + 'px';
  }
  async function poll(generation) {
    if (!job || generation !== searchGeneration) return;
    try {
      const data = await call(api.poll(job)); if (generation !== searchGeneration) return;
      results = mergeResults(retryResults, data.results); const statuses = { ...retryStates, ...data.statuses }; renderStatus(statuses); renderResults();
      const failed = Object.values(statuses).filter(s => s.state === 'error').length;
      $('resultSummary').textContent = results.length + ' unique results' + (data.running ? ' · searching…' : data.cancelled ? ' · search stopped' : ' · search finished') + (failed ? ' · ' + failed + ' source' + (failed === 1 ? '' : 's') + ' unavailable' : '');
      if (data.running) pollTimer = setTimeout(() => poll(generation), 700);
      else {
        job = null; $('searchCancel').hidden = true; $('searchSubmit').textContent = 'Search';
        renderStatus(statuses);
        if (!results.length) { $('searchEmpty').hidden = false; $('searchEmpty').querySelector('h1').textContent = data.cancelled ? 'Search stopped.' : 'No results from the selected sources.'; $('searchEmpty').querySelector('p').textContent = failed ? 'Check the source messages above. Verify blocked sites, enable another source or try a different search.' : 'Try a different title or enable more sources.'; }
      }
    } catch (e) { if (generation === searchGeneration) { notice(e.message, true); job = null; $('searchCancel').hidden = true; $('searchSubmit').textContent = 'Search'; renderStatus(sourceStates); } }
  }
  async function startSearch(retry = false) {
    const generation = ++searchGeneration; clearTimeout(pollTimer); notice('');
    const query = retry ? lastQuery : $('query').value;
    const selection = retry ? Object.keys(sourceStates).filter(id => sourceStates[id].state === 'error') : $('searchSource').value === 'all' ? cfg.enabled : [$('searchSource').value];
    let data;
    try { data = await call(api.search({ query, sources: selection })); }
    catch (e) { if (job) poll(generation); throw e; }
    if (generation !== searchGeneration) return;
    retryResults = retry ? results : []; retryStates = retry ? { ...sourceStates } : {}; lastQuery = query;
    if (!retry) { includedSources = null; selectedResults.clear(); resultRange.reset(); resultSourceRange.reset(); identified.clear(); identifyQueue.length = 0; }
    job = data.id; results = retryResults; resultPage = 1; resultSignature = ''; statusSignature = ''; renderResults(true);
    if ($('cacheBanner')) $('cacheBanner').hidden = true;
    renderStatus({ ...retryStates, ...Object.fromEntries(selection.map(id => [id, { state: 'waiting' }])) });
    $('searchEmpty').hidden = true; $('resultSummary').textContent = 'Searching…'; $('searchCancel').hidden = false; $('searchSubmit').textContent = 'New search'; refreshAdded(); poll(generation);
  }
  let addPlanToken = 0;
  function openAdd(p) {
    adding = p; adding.historyConfirmed = false; adding.spaceConfirmed = false; $('addError').textContent = ''; $('addName').textContent = p.title || ''; $('magnetLabel').hidden = !!p.id || !!p.file || !!p.items || !!p.drop; $('magnetInput').value = p.magnet || ''; $('addFolder').value = cfg.savePath || ''; $('startNow').checked = true; updateAddCount();
    const fileSel = Array.isArray(p.fileChoices) && p.fileChoices.length ? p : null;
    $('addFiles').hidden = !fileSel; $('addFiles').textContent = fileSel ? (p.fileSummary || (p.fileChoices.length + ' of ' + (p.fileTotal || p.fileChoices.length) + ' files selected')) : '';
    $('addRenameLabel').hidden = !!p.items || $('magnetLabel').hidden === false; $('addRename').value = '';
    for (const id of ['addCategory', 'addTags']) { $(id).value = ''; delete $(id).dataset.dirty; }
    $('addCategory').placeholder = p.items ? 'Automatic for each torrent' : 'Deck'; $('addTags').placeholder = p.items ? 'Automatic for each torrent' : 'Comma separated';
    $('addWhenDone').value = ''; $('addWarnings').hidden = true; $('addSpace').textContent = ''; $('addSpace').classList.remove('short');
    if (!$('addDialog').open) $('addDialog').showModal();
    if (!$('magnetLabel').hidden) $('magnetInput').focus();
    loadAddPlan(p);
  }
  async function loadAddPlan(p) {
    const token = ++addPlanToken;
    try {
      const plan = await call(api.addPlan(p.items ? { id: p.items[0].id } : { id: p.id, drop: p.drop, magnet: p.magnet }));
      if (token !== addPlanToken || adding !== p) return;
      $('categoryOptions').replaceChildren(...plan.categories.map(c => new Option(c, c)));
      if (!p.items) {
        if ($('addCategory').dataset.dirty !== '1') $('addCategory').value = plan.category;
        if ($('addTags').dataset.dirty !== '1') $('addTags').value = plan.tags.join(', ');
        p.planName = plan.name; if (!$('addRenameLabel').hidden) $('addRename').placeholder = plan.name || 'Keep the torrent’s own name';
        const warns = plan.warnings || [];
        $('addWarnings').replaceChildren(...warns.map(w => element('li', '⚠ ' + w.text, w.level === 'danger' ? 'danger' : ''))); $('addWarnings').hidden = !warns.length;
      }
      p.size = p.items ? null : (isPartialAdd(p) && Number.isFinite(p.fileSelectedBytes) ? p.fileSelectedBytes : plan.size);
    } catch (_) { /* Suggestions are optional; adding still works. */ }
    updateFreeSpace();
  }
  // A partial pre-download file choice: free-space math and labels use the
  // selected bytes, not the whole torrent.
  function isPartialAdd(p) { return !!p && Array.isArray(p.fileChoices) && p.fileChoices.length > 0 && Number.isInteger(p.fileTotal) && p.fileChoices.length < p.fileTotal; }
  async function updateFreeSpace() {
    const p = adding; if (!p) return;
    try {
      const r = await call(api.freeSpace($('addFolder').value)); if (adding !== p) return;
      p.spaceShort = !r.unknown && Number.isFinite(p.size) && p.size > 0 && r.free < p.size * 1.02; p.spaceConfirmed = false;
      const sizeLabel = isPartialAdd(p) ? 'selected files: ' + fmtSize(p.size) : 'this torrent: ' + fmtSize(p.size);
      $('addSpace').textContent = r.unknown ? (p.size ? 'Size: ' + fmtSize(p.size) + ' · free space unknown for this folder.' : '') : 'Free space: ' + fmtSize(r.free) + (r.path ? ' on ' + r.path : '') + (p.size ? ' · ' + sizeLabel : '') + (p.spaceShort ? ' — not enough space.' : '');
      $('addSpace').classList.toggle('short', !!p.spaceShort);
      if (!p.historyConfirmed) $('confirmAdd').textContent = p.items?.length > 1 ? 'Add torrents' : 'Add torrent';
    } catch (_) { $('addSpace').textContent = ''; }
  }
  for (const id of ['addCategory', 'addTags']) $(id).addEventListener('input', () => { $(id).dataset.dirty = '1'; });
  function updateAddCount() {
    const n = adding?.items?.length || ($('magnetLabel').hidden ? 1 : $('magnetInput').value.trim().split(/\r?\n|\s+(?=magnet:\?)/i).filter(s => s.trim()).length);
    $('addTitle').textContent = n > 1 ? 'Add ' + n + ' torrents' : 'Add torrent'; $('confirmAdd').textContent = n > 1 ? 'Add torrents' : 'Add torrent';
    $('magnetCount').textContent = n ? n + ' link' + (n === 1 ? '' : 's') + ' · repeated links are added once' : 'Paste up to 100 magnet links. Repeated links are added once.';
  }
  const stopped = t => /paused|stopped/i.test(t.state);
  function compareDownloadSize(a, b, descending) {
    const size = t => Number.isFinite(t.size) && t.size >= 0 ? t.size : descending ? -Infinity : Infinity;
    return (descending ? size(b) - size(a) : size(a) - size(b)) || a.name.localeCompare(b.name);
  }
  // qBittorrent states grouped into the filters people look for.
  // Seeding == completed (the Completed pill covers it); stalled excludes
  // completed torrents so stalledUP at 100% does not match both pills.
  const DL_STATES = [
    ['all', 'All', () => true],
    ['downloading', 'Downloading', t => !stopped(t) && /^(?:downloading|forcedDL|stalledDL|metaDL|forcedMetaDL|checkingDL|allocating)$/.test(t.state)],
    ['complete', 'Completed', t => t.progress >= 1],
    ['stopped', 'Paused', t => stopped(t)],
    ['queued', 'Queued', t => /^queued(?:DL|UP)$/.test(t.state)],
    ['metadata', 'Fetching metadata', t => /metaDL$/i.test(t.state)],
    ['stalled', 'Stalled', t => Number(t.progress) < 1 && /^stalled/.test(t.state)],
    ['problem', 'Errors', t => /error|missingFiles/i.test(t.state)]
  ];
  let downloadState = 'all';
  function renderDownloadStates() {
    if (downloadState === 'seeding') downloadState = 'complete';
    const bar = $('downloadStates'), counts = DL_STATES.map(([key, label, test]) => [key, label, torrents.filter(test).length]);
    const sig = JSON.stringify([downloadState, counts]); if (bar.dataset.signature === sig) return; bar.dataset.signature = sig;
    const focused = document.activeElement?.dataset?.dlState;
    bar.replaceChildren(...counts.filter(([key, , n]) => key === 'all' || key === downloadState || n).map(([key, label, n]) => {
      const b = button('', 'dl-state', { dlState: key }, 'fchip'); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(key === downloadState));
      b.append(document.createTextNode(label), element('small', String(n))); return b;
    }));
    if (focused) bar.querySelector('[data-dl-state="' + focused + '"]')?.focus({ preventScroll: true });
  }
  function visibleDownloads() {
    if (downloadState === 'seeding') downloadState = 'complete';
    const filterParsed = parseSearchText($('downloadFilter').value), test = (DL_STATES.find(s => s[0] === downloadState) || DL_STATES[0])[2], sort = $('downloadSort').value;
    const num = (t, k, missing) => Number.isFinite(t[k]) && t[k] >= 0 ? t[k] : missing;
    return torrents.filter(t => matchSearchText(t.name, filterParsed) && test(t)).sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'progress' ? b.progress - a.progress : sort === 'speed' ? (b.dlspeed || 0) - (a.dlspeed || 0) : sort === 'upspeed' ? (b.upspeed || 0) - (a.upspeed || 0) : sort === 'eta' ? num(a, 'eta', Infinity) - num(b, 'eta', Infinity) || a.name.localeCompare(b.name) : sort === 'ratio' ? num(b, 'ratio', -1) - num(a, 'ratio', -1) : sort === 'seeds' ? num(b, 'num_seeds', -1) - num(a, 'num_seeds', -1) : sort === 'activity' ? num(b, 'last_activity', 0) - num(a, 'last_activity', 0) : sort === 'queue' ? (a.priority > 0 ? a.priority : Infinity) - (b.priority > 0 ? b.priority : Infinity) || a.name.localeCompare(b.name) : sort === 'sizeAsc' || sort === 'sizeDesc' ? compareDownloadSize(a, b, sort === 'sizeDesc') : (b.added_on || 0) - (a.added_on || 0));
  }
  function updateSelection() {
    const rows = visibleDownloads(), count = rows.filter(t => selectedDownloads.has(t.hash)).length;
    $('downloadSelection').hidden = !cfg.qbitConnected || (!rows.length && !selectedDownloads.size);
    $('selectDownloads').checked = !!rows.length && count === rows.length; $('selectDownloads').indeterminate = count > 0 && count < rows.length;
    $('selectionCount').textContent = selectedDownloads.size + ' selected';
    for (const b of document.querySelectorAll('[data-bulk]')) b.disabled = !selectedDownloads.size || !cfg.qbitConnected;
    $('clearSelection').disabled = !selectedDownloads.size;
  }
  function openRemove(items) {
    if (!items.length) return; removing = items;
    $('removeTitle').textContent = items.length > 1 ? 'Remove ' + items.length + ' torrents?' : 'Remove torrent?';
    $('removeName').textContent = items.slice(0, 5).map(t => t.name).join('\n') + (items.length > 5 ? '\n… and ' + (items.length - 5) + ' more' : '');
    $('deleteFiles').checked = false; $('removeError').textContent = ''; updateRemoveChoice(); $('removeDialog').showModal(); $('cancelRemove').focus();
  }
  function updateRemoveChoice() {
    const deleting = $('deleteFiles').checked, plural = removing?.length > 1;
    $('removeWarning').textContent = deleting ? 'Downloaded files will be permanently deleted from disk. This cannot be undone.' : 'Your downloaded files will stay on disk.';
    $('removeWarning').classList.toggle('error', deleting);
    $('confirmRemove').textContent = deleting ? 'Remove & delete files' : plural ? 'Remove torrents' : 'Remove torrent';
    $('confirmRemove').classList.toggle('delete-confirm', deleting);
  }
  const STATE_TEXT = { downloading: 'Downloading', forcedDL: 'Downloading (forced)', stalledDL: 'Stalled — waiting for peers', metaDL: 'Fetching metadata', forcedMetaDL: 'Fetching metadata (forced)', queuedDL: 'Queued', queuedUP: 'Queued for seeding', uploading: 'Seeding', forcedUP: 'Seeding (forced)', stalledUP: 'Seeding — no peers', checkingDL: 'Checking files', checkingUP: 'Checking files', checkingResumeData: 'Checking resume data', allocating: 'Allocating disk space', moving: 'Moving files', stoppedDL: 'Paused', pausedDL: 'Paused', stoppedUP: 'Completed (paused)', pausedUP: 'Completed (paused)', error: 'Error', missingFiles: 'Files missing' };
  const stateName = s => STATE_TEXT[s] || String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const stateLabel = t => t.state ? stateName(t.state) : 'Unknown';
  // Magnets show no size or progress until peers send metadata; say so, and flag long waits.
  function stateNote(t) {
    if (/metaDL$/.test(t.state)) {
      const waited = t.added_on ? Math.max(0, Date.now() / 1000 - t.added_on) : 0, peers = (t.num_seeds || 0) + (t.num_leechs || 0);
      const stalled = waited > 120 && !peers;
      const n = element('p', stalled ? 'Metadata stalled for ' + eta(waited) + ': no peers are sharing this magnet yet. Try “Find peers again”, or use a source with a .torrent file.' : 'Fetching the file list from peers' + (waited > 5 ? ' for ' + eta(waited) : '') + ' · ' + peers + ' peer' + (peers === 1 ? '' : 's') + ' found.', 'state-note' + (stalled ? '' : ' info'));
      n.setAttribute('role', 'status'); return n;
    }
    if (/error|missingFiles/i.test(t.state)) return element('p', t.state === 'missingFiles' ? 'The downloaded files were moved or deleted. Restore them, or use “Recheck files”.' : 'qBittorrent reported an error for this torrent. Check its disk and folder, then resume it.', 'state-note');
    return null;
  }
  function downloadStats(t) {
    const dl = element('dl', undefined, 'download-stats');
    const ratio = Number.isFinite(t.ratio) && t.ratio >= 0 ? t.ratio.toFixed(2) : '—';
    const avail = t.progress >= 1 ? '—' : Number.isFinite(t.availability) && t.availability >= 0 ? t.availability.toFixed(2) : '—';
    const activity = t.last_activity > 0 ? ago(t.last_activity * 1000) : '—';
    for (const [label, value, hint] of [['Down', fmtSize(t.dlspeed || 0) + '/s'], ['Up', fmtSize(t.upspeed || 0) + '/s'], ['Time left', t.progress >= 1 ? 'Done' : eta(t.eta)], ['Ratio', ratio, 'Uploaded ÷ downloaded'], ['Availability', avail, 'Copies of the full torrent among connected peers; below 1 means some pieces are missing'], ['Seeds / peers', fmtCount(t.num_seeds) + ' / ' + fmtCount(t.num_leechs)], ['Last activity', activity], ['Added', t.added_on > 0 ? ago(t.added_on * 1000) : '—']]) {
      const item = element('div'), dt = element('dt', label), dd = element('dd', value); if (hint) dt.title = hint; dd.title = value; item.append(dt, dd); dl.append(item);
    }
    if (Number.isFinite(t.availability) && t.availability >= 0 && t.availability < 1 && t.progress < 1) dl.querySelectorAll('dd')[4].classList.add('error');
    return dl;
  }
  function downloadPills(t) {
    const box = element('div', undefined, 'pills download-pills');
    if (t.category) box.append(element('span', t.category, 'pill type'));
    for (const tag of String(t.tags || '').split(',').map(s => s.trim()).filter(tag => tag && tag !== 'Deck').slice(0, 6)) box.append(element('span', tag, 'pill'));
    if (t.whenDone) box.append(element('span', t.whenDone === 'play' ? '▶ Plays in Deck when done' : '☰ Queues in Deck when done', 'pill done-action'));
    return box;
  }
  function renderDownloads(force = false) {
    renderDownloadStates();
    // Keep focused controls in place while automatic refresh updates progress.
    if (!force && cfg.qbitConnected && ($('downloads').contains(document.activeElement) && document.activeElement.matches('select, [data-speed], .shot-nav, .shot-filter, .shot-strip, [aria-busy=true]') || $('downloads').querySelector('details[open]'))) return;
    const focused = $('downloads').contains(document.activeElement) ? { hash: document.activeElement.dataset.hash, action: document.activeElement.dataset.action, selectHash: document.activeElement.dataset.selectHash } : null;
    $('downloadCount').textContent = torrents.length ? '(' + torrents.length + ')' : '';
    const rows = visibleDownloads();
    $('downloadConnection').hidden = !!cfg.qbitConnected;
    $('downloadSummary').textContent = downloadsStale ? 'Connection lost · displayed progress may be out of date' : torrents.length ? rows.length + ' of ' + torrents.length + ' torrents · ↓ ' + fmtSize(torrents.reduce((sum, t) => sum + (t.dlspeed || 0), 0)) + '/s · ↑ ' + fmtSize(torrents.reduce((sum, t) => sum + (t.upspeed || 0), 0)) + '/s' : '';
    $('downloadsEmpty').hidden = !!rows.length;
    if (!cfg.qbitConnected) { $('downloadsEmpty').querySelector('h2').textContent = 'Connect qBittorrent to manage downloads.'; $('downloadsEmpty').querySelector('p').textContent = 'Keep qBittorrent running in the background and connect its local Web UI.'; }
    else if (torrents.length && !rows.length) { $('downloadsEmpty').querySelector('h2').textContent = 'No downloads match your filters.'; $('downloadsEmpty').querySelector('p').textContent = 'Change the name or status filter to see more downloads.'; }
    else { $('downloadsEmpty').querySelector('h2').textContent = 'No ' + ($('allDownloads').checked ? '' : 'Deck ') + 'downloads yet.'; $('downloadsEmpty').querySelector('p').textContent = 'Download a search result or add a magnet link or torrent file.'; }
    const cards = rows.map(t => {
      const signature = JSON.stringify([cfg.qbitConnected, selectedDownloads.has(t.hash), t.name, t.state, t.progress, t.downloaded, t.size, t.dlspeed, t.upspeed, t.eta, t.num_seeds, t.num_leechs, t.dl_limit, t.up_limit, t.force_start, t.priority, t.previewId, t.images, t.ratio, t.availability, Math.floor((t.last_activity || 0) / 60), t.category, t.tags, t.whenDone, /metaDL$/.test(t.state) && Math.floor(Date.now() / 60000)]);
      const previous = downloadCards.get(t.hash); if (previous?.signature === signature) { downloadPreviews(t); return previous.card; }
      const card = element('article', undefined, 'download-card'); card.dataset.hash = t.hash;
      const heading = element('div', undefined, 'download-heading'), box = element('input'); box.type = 'checkbox'; box.dataset.selectHash = t.hash; box.checked = selectedDownloads.has(t.hash); box.setAttribute('aria-label', 'Select ' + t.name); heading.append(box, element('div', t.name, 'download-title')); card.append(heading);
      if (t.previewId && t.images?.length) heading.append(previews(t.previewId, t.images, t.name, 'downloads'));
      card.append(downloadPreviews(t));
      // qBittorrent queue positions are 1-based; 0 / -1 mean not queued.
      // downloaded includes retransferred/discarded pieces. Progress describes
      // the selected content, so its numerator must use that same size.
      const progressValue = Math.max(0, Math.min(1, t.progress || 0));
      const contentDone = Number.isFinite(t.size) ? Math.round(t.size * progressValue) : 0;
      const state = stateLabel(t); const prioText = Number.isFinite(t.priority) && t.priority > 0 ? ' · Queue #' + t.priority : ''; const meta = element('div', (100 * progressValue).toFixed(1) + '% · ' + fmtSize(contentDone) + ' / ' + fmtSize(t.size) + ' · ' + state + prioText, 'metadata'); card.append(meta);
      card.append(downloadPills(t));
      const progress = element('progress'); progress.max = 1; progress.value = t.progress || 0; progress.setAttribute('aria-label', 'Download progress for ' + t.name); card.append(progress);
      const note = stateNote(t); if (note) card.append(note);
      card.append(downloadStats(t));
      const bottom = element('div', undefined, 'download-bottom');
      const actions = element('div', undefined, 'row-actions');
      actions.append(button(stopped(t) ? 'Resume' : 'Pause', stopped(t) ? 'resume' : 'pause', { hash: t.hash }), button('Files / Play', 'files', { hash: t.hash }));
      const slotBtn = button('Slot…', 'play-slot', { hash: t.hash }); slotBtn.title = 'Play the first finished file in Deck slot 1–9'; actions.append(slotBtn);
      const prioGroup = element('div', undefined, 'row-actions prio-group');
      const top = button('⤒ Top', 'topPrio', { hash: t.hash }); top.title = 'Move to the top of the download queue'; top.setAttribute('aria-label', 'Move ' + t.name + ' to the top of the download queue');
      const up = button('▲ Up', 'increasePrio', { hash: t.hash }); up.title = 'Move up in the download queue'; up.setAttribute('aria-label', 'Increase queue priority for ' + t.name);
      const down = button('▼ Down', 'decreasePrio', { hash: t.hash }); down.title = 'Move down in the download queue'; down.setAttribute('aria-label', 'Decrease queue priority for ' + t.name);
      const bottomBtn = button('⤓ Bottom', 'bottomPrio', { hash: t.hash }); bottomBtn.title = 'Move to the bottom of the download queue'; bottomBtn.setAttribute('aria-label', 'Move ' + t.name + ' to the bottom of the download queue');
      prioGroup.append(top, up, down, bottomBtn); actions.append(prioGroup);
      const more = element('details', undefined, 'download-more'); more.append(element('summary', 'More'));
      const extra = element('div', undefined, 'download-extra'); extra.append(button('Open folder', 'folder', { hash: t.hash }), button('Copy magnet', 'copy-magnet', { hash: t.hash }), button('Recheck files', 'recheck', { hash: t.hash }), button('Find peers again', 'reannounce', { hash: t.hash }), button(t.force_start ? 'Use normal queue' : 'Force start', 'force', { hash: t.hash, value: String(!t.force_start) }));
      for (const [value, label] of [['play', 'When finished: play in Deck'], ['queue', 'When finished: queue in Deck'], ['', 'When finished: do nothing']]) { const b = button((t.whenDone || '') === value ? '✓ ' + label : label, 'when-done', { hash: t.hash, value }); b.setAttribute('aria-pressed', String((t.whenDone || '') === value)); extra.append(b); }
      extra.append(button('Remove…', 'remove', { hash: t.hash }, 'danger')); more.append(extra); actions.append(more);
      more.addEventListener('toggle', () => { if (more.open) more.classList.toggle('opens-up', more.getBoundingClientRect().bottom + extra.offsetHeight + 8 > innerHeight); });
      const limits = [t.dl_limit > 0 ? '↓ ' + fmtSize(t.dl_limit) + '/s' : '', t.up_limit > 0 ? '↑ ' + fmtSize(t.up_limit) + '/s' : ''].filter(Boolean);
      const speed = button(limits.length ? 'Limit: ' + limits.join(' ') : 'No speed limit', 'speed', { hash: t.hash }); speed.dataset.speed = t.hash; speed.setAttribute('aria-label', 'Speed limits for ' + t.name); actions.append(speed); bottom.append(actions); card.append(bottom);
      for (const frame of card.querySelectorAll('.file-preview')) frame.disabled = !cfg.qbitConnected || !frame.querySelector('img');
      if (!cfg.qbitConnected) for (const control of card.querySelectorAll('button, input, select')) control.disabled = true;
      downloadCards.set(t.hash, { card, signature }); return card;
    });
    const desired = new Set(cards), parent = $('downloads');
    for (const node of [...parent.children]) if (!desired.has(node)) node.remove();
    cards.forEach((node, i) => { if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] || null); const state = downloadPreviewStates.get(node.dataset.hash); updateShotNav(state); if (cfg.qbitConnected && state && !state.pending && Date.now() >= state.nextAt) downloadPreviewObserver.observe(node); for (const frame of node.querySelectorAll('.file-preview[data-deferred]')) { delete frame.dataset.deferred; filePreviewQueue.push(frame); } });
    loadFilePreviews();
    for (const hash of downloadCards.keys()) if (!torrents.some(t => t.hash === hash)) { downloadCards.delete(hash); const state = downloadPreviewStates.get(hash); if (state) { downloadPreviewObserver.unobserve(state.node); for (const frame of state.node.querySelectorAll('.file-preview')) filePreviewObserver.unobserve(frame); } downloadPreviewStates.delete(hash); }
    updateSelection();
    if (focused?.hash && focused.action) [...$('downloads').querySelectorAll('[data-action]')].find(b => b.dataset.hash === focused.hash && b.dataset.action === focused.action)?.focus({ preventScroll: true });
    else if (focused?.selectHash) [...$('downloads').querySelectorAll('[data-select-hash]')].find(b => b.dataset.selectHash === focused.selectHash)?.focus({ preventScroll: true });
  }
  async function refreshDownloads() {
    clearTimeout(downloadTimer); if (downloadBusy) return;
    downloadBusy = true;
    try {
      const data = await call(api.downloads($('allDownloads').checked)); cfg.qbitConnected = !data.disconnected; downloadsStale = !!data.disconnected && !!torrents.length;
      if (!data.disconnected) { torrents = data.torrents || []; for (const hash of selectedDownloads) if (!torrents.some(t => t.hash === hash)) selectedDownloads.delete(hash); }
      $('downloadConnectionMessage').textContent = data.error || 'Keep qBittorrent running in the background and enable its Web UI.';
      if (data.disconnected) for (const details of $('downloads').querySelectorAll('details[open]')) details.open = false;
      updateConnection(); renderDownloads(!!data.disconnected);
    }
    catch (e) { notice(e.message, true); }
    finally { downloadBusy = false; if (activeTab === 'downloads' && !document.hidden) downloadTimer = setTimeout(refreshDownloads, 3000); }
  }
  // ——— Library: everything ever added ———
  let libraryEntries = [];
  async function refreshLibrary() {
    try { libraryEntries = (await call(api.library())).library || []; }
    catch (e) { notice(e.message, true); return; }
    renderLibrary();
  }
  function renderLibrary() {
    const q = $('libraryFilter').value.toLowerCase().trim(), showRemoved = $('libraryRemoved').checked;
    let rows = libraryEntries
      .filter(e => (!e.removedAt || showRemoved) && (!q || ((e.name || '') + ' ' + (e.source || '')).toLowerCase().includes(q)))
      .sort((a, b) => (b.lastAdded || 0) - (a.lastAdded || 0));
    rows=nativeTables.library?.sortRows(rows)||rows;libraryTableRows=rows;
    libraryPage = clampPage(libraryPage, rows.length, libraryPageSize);
    $('libraryEmpty').hidden = !!libraryEntries.length;
    $('libraryContainer').hidden = !rows.length;
    const date = v => v ? deckDateTime(v) : '—';
    const pageRows = rows.slice((libraryPage - 1) * libraryPageSize, libraryPage * libraryPageSize);
    $('libraryRows').replaceChildren(...pageRows.map(e => {
      const tr = element('tr');
      tr.append(element('td', e.name || '(unknown name)'), element('td', fmtSize(e.size), 'numeric'), element('td', date(e.lastAdded || e.firstAdded)),
        element('td', e.source || '-'), element('td', e.removedAt ? 'Removed ' + ago(e.removedAt) : stateName(e.status) || 'In qBittorrent'),
        element('td', e.savePath || '-', 'path'));
      if (e.removedAt) tr.classList.add('removed');
      return tr;
    }));
    paintPagination($('libraryPagination'), $('libraryPrev'), $('libraryNext'), $('libraryPageLabel'), $('libraryPageSize'), libraryPage, rows.length, libraryPageSize);
    initResizers($('libraryContainer').querySelector('table'), 'library');
  }
  // ——— Storage: disk use, orphans, bulk delete ———
  let storageData = { usage: [], orphans: [], defaultPath: '' };
  const selectedStorage = new Set();
  async function refreshStorage() {
    try {
      storageData = await call(api.storage());
      for (const h of [...selectedStorage]) if (!storageData.usage.some(u => u.hash === h)) selectedStorage.delete(h);
    } catch (e) { notice(e.message, true); return; }
    renderStorage();
  }
  function renderStorage() {
    const rows = filteredStorageRows();
    storagePage = clampPage(storagePage, rows.length, storagePageSize);
    const total = storageData.usage.reduce((a, u) => a + (u.onDisk || 0), 0);
    $('storageSummary').textContent = storageData.usage.length + ' known torrents · ' + fmtSize(total) + ' on disk' + (storageData.defaultPath ? ' · ' + storageData.defaultPath : '') + ' · ' + storageData.orphans.length + ' orphaned folders';
    $('storageEmpty').hidden = !!storageData.usage.length || !!storageData.orphans.length;
    const pageRows = rows.slice((storagePage - 1) * storagePageSize, storagePage * storagePageSize);
    $('storageRows').replaceChildren(...pageRows.map(u => {
      const tr = element('tr'), box = element('input'); box.type = 'checkbox'; box.checked = selectedStorage.has(u.hash);
      box.setAttribute('aria-label', 'Select ' + (u.name || u.hash)); box.dataset.storageSelect = u.hash;
      box.addEventListener('change', () => { if (box.checked) selectedStorage.add(u.hash); else selectedStorage.delete(u.hash); updateStorageSelection(); });
      const pick = element('td'); pick.append(box); tr.append(pick);
      const name = element('td', u.name || u.hash); if (!u.live) name.append(element('span', 'Removed', 'added-badge')); tr.append(name);
      tr.append(element('td', fmtSize(u.expected), 'numeric'), element('td', u.onDisk === null ? '-' : fmtSize(u.onDisk), 'numeric'),
        element('td', u.live ? (stateName(u.state) || 'In qBittorrent') : 'Removed'));
      return tr;
    }));
    paintPagination($('storagePagination'), $('storagePrev'), $('storageNext'), $('storagePageLabel'), $('storagePageSize'), storagePage, rows.length, storagePageSize);
    $('orphanEmpty').hidden = !!storageData.orphans.length;
    $('orphans').replaceChildren(...storageData.orphans.map(o => {
      const row = element('div', undefined, 'orphan-row');
      row.append(element('div', o.name, 'orphan-name'), element('div', (o.dir ? 'Folder · ' : 'File · ') + (o.size === null ? 'size unknown' : fmtSize(o.size)), 'metadata'));
      const del = element('button', 'Delete'); del.type = 'button'; del.classList.add('danger');
      del.addEventListener('click', async () => {
        if (del.dataset.armed) { delete del.dataset.armed; await act(del, async () => { await call(api.storageDelete({ path: o.path })); notice('Deleted ' + o.name + '.'); await refreshStorage(); }); }
        else { del.dataset.armed = '1'; del.textContent = 'Confirm delete'; setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = 'Delete'; } }, 6000); }
      });
      row.append(del); return row;
    }));
    updateStorageSelection();
    const table = document.querySelector('.storage-table'); if (table) initResizers(table, 'storage');
  }
  function filteredStorageRows() {
    const q = ($('storageFilter').value || '').toLowerCase().trim();
    const rows=storageData.usage.filter(u => !q || (u.name || '').toLowerCase().includes(q)).sort((a, b) => (b.onDisk ?? -1) - (a.onDisk ?? -1));
    return nativeTables.storage?.sortRows(rows)||rows;
  }
  function updateStorageSelection() {
    const pageHashes = filteredStorageRows().slice((storagePage - 1) * storagePageSize, storagePage * storagePageSize).map(u => u.hash);
    $('selectStorage').checked = !!pageHashes.length && pageHashes.every(h => selectedStorage.has(h));
    $('deleteStorageSelected').disabled = !selectedStorage.size;
    for (const box of $('storageRows').querySelectorAll('[data-storage-select]')) box.checked = selectedStorage.has(box.dataset.storageSelect);
  }
  let confirmResolve = null;
  function confirmAsk(title, text, ok = 'Delete') {
    $('confirmTitle').textContent = title; $('confirmText').textContent = text; $('confirmOk').textContent = ok;
    if (!$('confirmDialog').open) $('confirmDialog').showModal();
    return new Promise(resolve => { confirmResolve = resolve; });
  }
  // ——— "Play in Deck slot…" menu ———
  let slotTarget = null;
  // Slot picker: every Deck slot with what it holds now. It mounts inside an open
  // modal dialog (Files) so it is visible and clickable above the backdrop.
  let slotMenuToken = 0, slotAnchor = null;
  async function openSlotMenu(anchor, target) {
    slotTarget = target; slotAnchor = anchor; const menu = $('slotMenu'), token = ++slotMenuToken;
    const host = anchor.closest('dialog[open]') || document.body; if (menu.parentElement !== host) host.append(menu);
    menu.replaceChildren(element('div', 'Loading Deck slots…', 'slot-title')); menu.hidden = false; placeSlotMenu();
    let info; try { info = await call(api.deckSlots()); } catch (_) { info = { max: 9, layout: 1, active: 0, slots: [], unknown: true }; }
    if (token !== slotMenuToken || menu.hidden) return;
    menu.replaceChildren(element('div', 'Play in Deck slot', 'slot-title'));
    for (let i = 0; i < info.max; i++) {
      const s = info.slots[i] || {}, b = element('button', undefined, 'slot-item'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.dataset.slot = i;
      const head = element('span', undefined, 'slot-head'); head.append(element('strong', 'Slot ' + (i + 1)));
      if (!info.unknown && i === info.active) head.append(element('span', 'Active', 'slot-badge active'));
      if (s.playing) head.append(element('span', 'Playing', 'slot-badge playing'));
      const detail = info.unknown ? '' : s.busy ? 'Replaces: ' + (s.label || 'current media') : i >= info.layout ? 'Empty · adds slot to layout' : 'Empty';
      b.append(head); if (detail) b.append(element('span', detail, 'slot-detail'));
      b.title = 'Play in slot ' + (i + 1) + (detail ? ' — ' + detail : '');
      b.setAttribute('aria-label', 'Slot ' + (i + 1) + (!info.unknown && i === info.active ? ', active' : '') + (s.playing ? ', playing' : '') + (detail ? ', ' + detail : ''));
      b.addEventListener('click', () => pickSlot(i, b));
      menu.append(b);
    }
    placeSlotMenu();
    (menu.querySelector('.slot-item[data-slot="' + (info.unknown ? 0 : info.active) + '"]') || menu.querySelector('.slot-item'))?.focus();
  }
  async function pickSlot(i, b) {
    const t = slotTarget; slotTarget = null; $('slotMenu').hidden = true; slotAnchor?.focus?.();
    if (!t) return;
    await act(b, async () => {
      const r = await call(t.hash !== undefined ? api.playSlot({ hash: t.hash, index: t.index, slot: i }) : t.direct ? api.playDirect({ url: t.url, title: t.title, slot: i }) : api.playSlot({ url: t.url, title: t.title, slot: i }));
      const msg = 'Playing in Deck slot ' + r.slot + '.' + (t.stutter ? ' May stutter until the download finishes.' : '');
      if ($('filesDialog').open) $('fileStatus').textContent = msg; else notice(msg);
    });
    if (t.cleanup) t.cleanup();
  }
  function placeSlotMenu() {
    const menu = $('slotMenu'); if (!slotAnchor || menu.hidden) return;
    const r = slotAnchor.getBoundingClientRect(), w = menu.offsetWidth || 240, h = menu.offsetHeight || 300;
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    // Opens upward when there is no room below the button.
    menu.style.top = (r.bottom + 4 + h > innerHeight - 8 && r.top - 4 - h > 8 ? r.top - 4 - h : Math.max(8, Math.min(r.bottom + 4, innerHeight - h - 8))) + 'px';
  }
  function closeSlotMenu(pick = false) {
    const t = slotTarget; slotTarget = null; slotMenuToken++; $('slotMenu').hidden = true;
    if (!pick && t && t.cleanup) t.cleanup();
    if (!pick) slotAnchor?.focus?.();
  }
  $('slotMenu').addEventListener('keydown', e => {
    const items = [...$('slotMenu').querySelectorAll('.slot-item')], at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSlotMenu(); return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && items.length) { e.preventDefault(); const n = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items[n].focus(); return; }
    if (/^[1-9]$/.test(e.key) && items[Number(e.key) - 1]) { e.preventDefault(); items[Number(e.key) - 1].click(); return; }
    if (e.key === 'Tab') closeSlotMenu();
  });
  window.addEventListener('resize', placeSlotMenu);
  // Closing the Files dialog takes its slot menu with it.
  $('filesDialog').addEventListener('close', () => { const menu = $('slotMenu'); if (menu.parentElement !== $('filesDialog')) return; if (!menu.hidden) closeSlotMenu(); document.body.append(menu); });
  async function refreshFiles() {
    if (!selectedTorrent) return;
    const hash = selectedTorrent.hash, data = await call(api.files(hash)); if (selectedTorrent?.hash !== hash || !$('filesDialog').open) return;
    torrentFileData = { hash, data }; renderTorrentFiles(false);
  }
  function savedFilePriorities(hash, priorities) {
    if (torrentFileData?.hash !== hash || selectedTorrent?.hash !== hash) return;
    torrentFileData.data.files.forEach((file, index) => {
      const key = String(file.index ?? index);
      if (priorities.has(key)) file.priority = priorities.get(key);
    });
    // Filtering must use the priorities just acknowledged by qBittorrent,
    // rather than the snapshot taken when the Files dialog first opened.
    renderTorrentFiles();
  }
  function renderTorrentFiles(keepChecks = true) {
    if (!selectedTorrent || torrentFileData?.hash !== selectedTorrent.hash) return;
    const { hash, data } = torrentFileData;
    const checks = keepChecks ? new Map([...$('fileList').querySelectorAll('[data-file-index]')].map(n => [Number(n.dataset.fileIndex), n.checked])) : new Map();
    for (const frame of $('fileList').querySelectorAll('.file-preview')) filePreviewObserver.unobserve(frame); $('fileList').replaceChildren();
    if (!data.files.length) { $('fileStatus').textContent = 'Torrent metadata is not available yet. Resume the torrent to fetch it, then refresh files.'; return; }
    const parsed = parseSearchText($('downloadFileFilter').value);
    const selected = data.files.filter(f => Number(f.priority) !== 0).length;
    $('fileStatus').textContent = selected + ' of ' + data.files.length + ' files chosen for download.';
    const prioName = p => p === 0 ? 'Skipped' : p === 6 ? 'High' : p === 7 ? 'Maximal' : 'Normal';
    const rows = data.files.map((file, position) => ({ file, index: file.index ?? position }));
    const sort = $('downloadFileSort').value;
    if (sort === 'name' || sort === 'nameDesc') rows.sort((a, b) => (sort === 'nameDesc' ? -1 : 1) * String(a.file.name).localeCompare(String(b.file.name), undefined, { numeric: true, sensitivity: 'base' }) || a.index - b.index);
    for (const { file, index } of rows) {
      if (Number(file.priority) === 0 && !$('showSkippedFiles').checked) continue;
      if (!matchSearchText(file.name, parsed)) continue;
      const row = element('div', undefined, 'file-row'); row.dataset.fileRow = index; const box = element('input'); box.type = 'checkbox'; box.checked = checks.has(index) ? checks.get(index) : file.priority > 0; box.dataset.fileIndex = index; box.setAttribute('aria-label', 'Download ' + file.name); row.append(box);
      const prio = document.createElement('select'); prio.dataset.filePrio = index; prio.setAttribute('aria-label', 'File priority for ' + file.name); prio.title = 'File priority: Normal, High (6) or Maximal (7)';
      for (const [value, label] of [[1, 'Normal'], [6, 'High'], [7, 'Maximal']]) { const opt = document.createElement('option'); opt.value = String(value); opt.textContent = label; prio.append(opt); }
      prio.value = String([1, 6, 7].includes(file.priority) ? file.priority : 1); prio.disabled = !box.checked; prio.title = 'Priority for ' + file.name + ' (currently ' + prioName(file.priority) + ')';
      row.append(prio);
      if (Number(file.priority) !== 0 && /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp|png|jpe?g|gif|webp|bmp|tiff?|avif|heic)$/i.test(file.name)) {
        const peers = data.files.map((f, i) => ({ ...f, index: f.index ?? i, frame: 0, frames: 1, progress: f.progress ?? 0 })).filter(f => Number(f.priority) !== 0 && f.progress >= 1 && !/(?:^|[/\\])\.\.(?:[/\\]|$)|^(?:[/\\]|[a-z]:)/i.test(f.name) && /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp|png|jpe?g|gif|webp|bmp|tiff?|avif|heic)$/i.test(f.name));
        row.append(filePreview(hash, { ...file, index, frame: 0, frames: 1 }, peers));
      }
      const main = element('div', undefined, 'file-main'); main.append(element('div', file.name, 'file-name'), element('div', fmtSize(file.size) + ' · ' + (100 * (file.progress || 0)).toFixed(1) + '%' + (file.priority > 1 ? ' · ' + prioName(file.priority) + ' priority' : ''), 'metadata'));
      if(file.readiness){row.dataset.readiness=file.readiness.state;main.append(element('div',file.readiness.state.toUpperCase()+' · '+file.readiness.reason,'metadata file-readiness'));}
      if (file.downloadedAt) main.append(element('div', (file.progress >= 1 ? 'Downloaded ' : 'Last downloaded ') + deckDateTime(file.downloadedAt), 'metadata file-history'));
      else if (Number(file.priority) !== 0 && file.progress >= 1) main.append(element('div', 'Downloaded · date unknown', 'metadata file-history'));
      const actions = element('div', undefined, 'row-actions'); actions.append(button('Show in folder', 'reveal', { index }));
      if (/\.(mp4|mkv|m4v|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|mp3|m4a|aac|flac|ogg|opus|wav|wma)$/i.test(file.name)) {
        const play = button('Play in Deck', 'play-file', { index }, 'primary'), queue = button('Add to queue', 'queue-file', { index }); play.disabled = queue.disabled = file.readiness ? !file.readiness.playable : file.progress < 1;play.title=queue.title=file.readiness?.reason||'';actions.append(play, queue);
        const slot = button('Slot…', 'play-slot-file', { index }); slot.title = 'Play in Deck slot 1–9'; slot.disabled = file.progress < 1; actions.append(slot);
        if (/\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp)$/i.test(file.name) && file.progress < 1) {
          const streamBtn = button('Stream', 'stream-file', { index }); streamBtn.title = Number(file.priority)===0?'Select this excluded file for downloading first.':'Play while downloading — may stutter';streamBtn.disabled=Number(file.priority)===0;actions.append(streamBtn);
        }
        const first = button('First', 'first-file', { index }); first.title = 'Fetch this file first (maximal priority)'; actions.append(first);
      }
      const rename = button('Rename', 'rename-file', { index }); actions.append(rename);
      const del = button('Delete', 'delete-file', { index }, 'danger'); del.title = 'Skip and delete downloaded bytes'; actions.append(del);
      main.append(actions); row.append(main); $('fileList').append(row);
    }
    if (!$('fileList').children.length) $('fileList').append(element('p', data.files.length && !selected && !$('showSkippedFiles').checked ? 'No files chosen. Turn on “Show skipped files” to choose files to download.' : 'No files match this filter.', 'hint'));
  }
  async function setupHelper(b) {
    busy(b, true); $('helperProgress').textContent = 'Setting up more sources…';
    try { const r = await call(api.setupHelper()); cfg = r.config; updateConnection(); await refreshSources(true); showTab('sources'); notice('Search helper connected. Add the public sources you want below.'); }
    catch (e) { notice(e.message, true); } finally { busy(b, false); }
  }
  async function addSources(list, b) {
    if (sourceBusy || !list.length) return; sourceBusy = true; busy(b, true); let completed = 0, errors = 0; const queue = [...list]; $('sourceErrors').replaceChildren();
    const worker = async () => { while (queue.length) { const source = queue.shift(); try { await call(api.configureSource(source.id)); } catch (e) { errors++; $('sourceErrors').append(element('li', source.name + ': ' + e.message)); } completed++; $('catalogProgress').textContent = completed + ' / ' + list.length + ' checked' + (errors ? ' · ' + errors + ' could not connect' : ''); } };
    try { await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker)); await loadConfig(); await refreshSources(true); notice((completed - errors) + ' sources added' + (errors ? '. ' + errors + ' sources could not connect; working sources remain available.' : '.')); }
    catch (e) { notice(e.message, true); } finally { sourceBusy = false; busy(b, false); }
  }
  document.querySelector('nav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
  document.querySelector('nav').addEventListener('keydown', e => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; const tabs = [...document.querySelectorAll('nav [data-tab]')]; const at = tabs.indexOf(document.activeElement); if (at < 0) return; e.preventDefault(); const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length; tabs[next].focus(); showTab(tabs[next].dataset.tab); });
  $('connectionShortcut').addEventListener('click', () => showTab('connections'));
  $('paletteBtn').addEventListener('click', openPalette);
  const moreMenuNode = $('moreMenu'), moreBtnNode = $('moreBtn');
  moreBtnNode.addEventListener('click', e => { e.stopPropagation(); const open = moreMenuNode.classList.toggle('open'); moreBtnNode.setAttribute('aria-expanded', String(open)); });
  moreMenuNode.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', e => { if (!e.target.closest('.more-wrap')) { moreMenuNode.classList.remove('open'); moreBtnNode.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('click', e => { const b = e.target.closest('[data-go], [data-close]'); if (!b) return; if (b.dataset.go) showTab(b.dataset.go); if (b.dataset.close) $(b.dataset.close).close(); });
  document.addEventListener('click', e => { for (const menu of document.querySelectorAll('.download-more[open]')) if (!menu.contains(e.target)) menu.open = false; });
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return; const more = $('moreMenu'); if (more && more.classList.contains('open')) { more.classList.remove('open'); $('moreBtn').setAttribute('aria-expanded', 'false'); $('moreBtn').focus(); e.preventDefault(); return; } const menu = document.querySelector('.download-more[open]'); if (menu) { menu.open = false; menu.querySelector('summary').focus(); e.preventDefault(); } });
  $('searchForm').addEventListener('submit', e => { e.preventDefault(); act($('searchSubmit'), startSearch); });
  $('query').addEventListener('input', e => { if (!e.isComposing) { resultPage = 1; renderResults(); } });
  $('query').addEventListener('compositionend', () => { resultPage = 1; renderResults(); });
  $('searchCancel').addEventListener('click', () => act($('searchCancel'), async () => { if (job) await call(api.cancel(job)); }));
  $('statusFilter').addEventListener('input', () => renderStatus(sourceStates)); $('statusState').addEventListener('change', () => renderStatus(sourceStates));
  $('retryFailed').addEventListener('click', () => act($('retryFailed'), () => startSearch(true)));
  $('disableFailed').addEventListener('click', () => act($('disableFailed'), async () => { const failed = Object.keys(sourceStates).filter(id => sourceStates[id].state === 'error'); cfg.enabled = cfg.enabled.filter(id => !failed.includes(id)); await saveEnabled(); notice(failed.length + ' unavailable sources disabled for future searches.'); }));
  $('sort').addEventListener('change', () => {nativeTables.results?.clearSort();resultPage=1;renderResults(true);}); $('resultFilter').addEventListener('input', () => { resultPage = 1; renderResults(true); }); if ($('moreResults')) $('moreResults').hidden = true;
  $('resultSourceFilter').addEventListener('input', renderResultSources);
  $('resultSources').addEventListener('toggle', positionSourceFilter);
  window.addEventListener('resize', positionSourceFilter); window.addEventListener('scroll', positionSourceFilter, true);
  $('resultSourceList').addEventListener('click', e => { const box = e.target.closest('[data-result-source]'); if (!box) return; includedSources = rangeChecks(resultSourceRange, $('resultSourceList'), 'data-result-source', includedSources || new Set(sourceOptions.keys()), box, e).selected; resultPage = 1; renderResults(true); });
  $('showAllResultSources').addEventListener('click', () => { includedSources = null; resultPage = 1; renderResults(true); });
  $('hideAllResultSources').addEventListener('click', () => { includedSources = new Set(); resultPage = 1; renderResults(true); });
  function resetNumericFilters() { for (const id of ['fMinSeeds', 'fMinSize', 'fMaxSize']) $(id).value = ''; $('fMaxAge').value = ''; $('fUndated').checked = true; $('fHideSuspicious').checked = false; }
  $('clearResultFilters').addEventListener('click', () => { includedSources = null; $('resultFilter').value = ''; $('query').value = lastQuery; $('hideAdded').checked = false; resetNumericFilters(); for (const set of Object.values(chipSel)) set.clear(); resultPage = 1; renderResults(true); });
  for (const id of ['fMinSeeds', 'fMinSize', 'fMaxSize']) $(id).addEventListener('input', () => { resultPage = 1; renderResults(true); });
  for (const id of ['fMaxAge', 'fSizeUnit', 'fUndated', 'fHideSuspicious']) $(id).addEventListener('change', () => { resultPage = 1; renderResults(true); });
  $('resetFilters').addEventListener('click', () => { resetNumericFilters(); resultPage = 1; renderResults(true); });
  // composedPath survives the source list re-rendering under the click.
  document.addEventListener('click', e => { const path = e.composedPath(); if (!path.includes($('resultSources'))) $('resultSources').open = false; if (!path.includes($('resultFilters'))) $('resultFilters').open = false; });
  for (const [menu, label] of [['resultSources', 'resultSourcesLabel'], ['resultFilters', 'resultFiltersLabel']]) $(menu).addEventListener('keydown', e => { if (e.key === 'Escape') { $(menu).open = false; $(label).focus(); e.preventDefault(); } });
  $('sourceFilter').addEventListener('input', renderSources);
  $('sources').addEventListener('click', e => { const box = e.target.closest('[data-source]'); if (!box) return; cfg.enabled = [...rangeChecks(sourceRange, $('sources'), 'data-source', new Set(cfg.enabled), box, e).selected]; saveEnabled().catch(err => notice(err.message, true)); });
  for (const [id, enabled] of [['enableSources', true], ['disableSources', false]]) $(id).addEventListener('click', () => act($(id), async () => { const ids = sources.filter(sourceMatches).map(s => s.id); cfg.enabled = enabled ? [...new Set(cfg.enabled.concat(ids))] : cfg.enabled.filter(x => !ids.includes(x)); await saveEnabled(); }));
  $('refreshSources').addEventListener('click', () => act($('refreshSources'), () => refreshSources(true)));
  $('setupHelper').addEventListener('click', () => setupHelper($('setupHelper'))); $('setupHelperConnection').addEventListener('click', () => setupHelper($('setupHelperConnection')));
  $('addPublic').addEventListener('click', () => addSources(catalog.filter(s => s.type === 'public' && sourceMatches(s) && !sources.some(x => x.id === s.id)), $('addPublic')));
  $('qbitForm').addEventListener('submit', e => { e.preventDefault(); act($('qbitForm').querySelector('[type=submit]'), async () => { const p = { qbitUrl: $('qbitUrl').value, username: $('qbitUser').value }; if ($('qbitPassword').value) p.password = $('qbitPassword').value; await call(api.save(p)); $('qbitPassword').value = ''; const connected = await call(api.connect('qbit')); await loadConfig(); await refreshSources(); const plugins = sources.filter(s => s.kind === 'qbit').map(s => s.id); cfg.enabled = [...new Set(cfg.enabled.concat(plugins))]; await saveEnabled(); notice('Connected to qBittorrent ' + connected.version + '.'); }); });
  $('jackettForm').addEventListener('submit', e => { e.preventDefault(); act($('jackettForm').querySelector('[type=submit]'), async () => { const p = { jackettUrl: $('jackettUrl').value, helperManaged: false }; if ($('jackettKey').value) p.jackettKey = $('jackettKey').value; await call(api.save(p)); $('jackettKey').value = ''; await call(api.connect('jackett')); await loadConfig(); await refreshSources(true); notice('Search helper connected. Choose sites in Sources.'); }); });
  $('openQbit').addEventListener('click', () => act($('openQbit'), () => call(api.openQbit())));
  $('startDownloadClient').addEventListener('click', () => act($('startDownloadClient'), async () => { await call(api.openQbit()); notice('qBittorrent launched. Reconnect once its Web UI is ready.'); }));
  $('reconnectDownloads').addEventListener('click', () => act($('reconnectDownloads'), async () => { await call(api.connect('qbit')); await loadConfig(); await refreshSources(true); await refreshDownloads(); notice('qBittorrent reconnected.'); }));
  $('openHelper').addEventListener('click', () => act($('openHelper'), () => call(api.helperWindow())));
  $('forgetQbit').addEventListener('click', () => act($('forgetQbit'), async () => { await call(api.save({ password: '' })); await loadConfig(); notice('Saved qBittorrent login removed.'); }));
  $('chooseDefaultFolder').addEventListener('click', () => act($('chooseDefaultFolder'), async () => { const r = await call(api.pick(true)); if (!r.cancelled) { await call(api.save({ savePath: r.path })); cfg.savePath = r.path; $('defaultFolder').value = r.path; } }));
  $('clearDefaultFolder').addEventListener('click', () => act($('clearDefaultFolder'), async () => { await call(api.save({ savePath: '' })); cfg.savePath = ''; $('defaultFolder').value = ''; }));
  $('chooseAddFolder').addEventListener('click', () => act($('chooseAddFolder'), async () => { const r = await call(api.pick(true)); if (!r.cancelled) { $('addFolder').value = r.path; updateFreeSpace(); } }));
  $('addMagnet').addEventListener('click', () => openAdd({}));
  $('addFile').addEventListener('click', () => act($('addFile'), async () => { const r = await call(api.pick(false)); if (!r.cancelled) openAdd({ file: r.path, title: r.path.split(/[\\/]/).pop() }); }));
  $('magnetInput').addEventListener('input', updateAddCount);
  $('pasteMagnets').addEventListener('click', () => openAdd({}));
  $('hideAdded').addEventListener('change', () => { resultPage = 1; renderResults(true); });
  $('results').addEventListener('click', e => { const box = e.target.closest('[data-result-select]'); if (!box || box.disabled) return; const next = rangeChecks(resultRange, $('results'), 'data-result-select', selectedResults, box, e, 100); replaceSet(selectedResults, next.selected); if (next.limited) notice('Add up to 100 torrents in one batch.'); renderResults(true); });
  $('selectResults').addEventListener('click', () => { for (const box of $('results').querySelectorAll('[data-result-select]:not(:disabled)')) { if (selectedResults.size >= 100) break; selectedResults.add(box.dataset.resultSelect); } renderResults(true); });
  $('clearResultSelection').addEventListener('click', () => { selectedResults.clear(); resultRange.reset(); renderResults(true); });
  $('addSelectedResults').addEventListener('click', () => { const items = results.filter(r => selectedResults.has(r.id) && !isAdded(r)).map(r => ({ id: r.id, title: r.title })); if (items.length) openAdd({ items, title: items.map(r => r.title).join('\n') }); });
  $('addDialog').addEventListener('cancel', e => { if ($('confirmAdd').disabled) e.preventDefault(); });
  $('addForm').addEventListener('submit', async e => {
    e.preventDefault(); if ($('confirmAdd').disabled) return;
    // Not enough free space: the first press explains, the second adds anyway.
    if (adding.spaceShort && !adding.spaceConfirmed) { adding.spaceConfirmed = true; $('confirmAdd').textContent = 'Add anyway'; $('addError').textContent = 'There may not be enough free space for this download. Choose another folder, or press Add anyway.'; return; }
    busy($('confirmAdd'), true); $('addError').textContent = '';
    for (const b of $('addDialog').querySelectorAll('[data-close]')) b.disabled = true;
    try {
      const options = { savePath: $('addFolder').value, start: $('startNow').checked, onComplete: $('addWhenDone').value };
      if (adding.historyConfirmed) options.force = true;
      // Untouched category/tag fields let each torrent use its own automatic suggestion.
      if ($('addCategory').dataset.dirty === '1' || !adding.items) options.category = $('addCategory').value.trim() || 'Deck';
      if ($('addTags').dataset.dirty === '1' || !adding.items) options.tags = $('addTags').value.split(',').map(s => s.trim()).filter(Boolean);
      if (!adding.items && !$('addRenameLabel').hidden && $('addRename').value.trim() && $('addRename').value.trim() !== (adding.planName || '')) options.rename = $('addRename').value.trim();
      const single = adding.id || adding.file || adding.drop;
      const r = await call(single ? api.add({ ...adding, ...options }) : api.addBatch({ ...(adding.items ? { items: adding.items } : { magnets: $('magnetInput').value }), ...options }));
      if (r.fromHistory && !adding.historyConfirmed) {
        adding.historyConfirmed = true;
        $('confirmAdd').textContent = 'Add anyway';
        const when = r.removedAt ? ago(r.removedAt) : r.lastAdded ? ago(r.lastAdded) : 'in the past';
        $('addError').textContent = (r.removedAt ? 'You removed “' + (r.title || adding.planName || 'this torrent') + '” ' + when + '. Press Add anyway to download it again.' : '“' + (r.title || adding.planName || 'This torrent') + '” was added ' + when + ' but is no longer in qBittorrent. Press Add anyway to download it again.');
        return;
      }
      if (r.results) {
        for (const item of r.results) if (item.ok) { if (item.hash) added.add(item.hash); if (item.item.id) selectedResults.delete(item.item.id); }
        const skipped = r.results.filter(item => item.ok && item.fromHistory).length;
        const summary = r.added + ' added' + (r.duplicates ? ' · ' + r.duplicates + ' already added' : '') + (skipped ? ' · ' + skipped + ' previously removed (skipped)' : '') + (r.failed ? ' · ' + r.failed + ' failed' : '');
        notice(summary + (options.start ? '.' : ' · added paused.'));
        if (r.failed) {
          const failed = r.results.filter(item => !item.ok);
          if (adding.items) { adding.items = failed.map(item => item.item); $('addName').textContent = adding.items.map(item => item.title || item.id).join('\n'); }
          else $('magnetInput').value = failed.map(item => item.item.magnet).join('\n');
          $('addError').textContent = 'Only failed torrents remain for retry.\n' + failed.map(item => (item.item.title || item.item.magnet || 'Torrent') + ': ' + item.error).join('\n'); updateAddCount();
        } else $('addDialog').close();
      } else {
        if (r.hash) added.add(r.hash); if (adding.id) selectedResults.delete(adding.id);
        $('addDialog').close();
        const sel = r.selection;
        notice(sel
          ? sel.applied
            ? r.stopped
              ? 'Torrent added paused · ' + sel.selected + ' of ' + sel.total + ' files selected.'
              : 'Downloading ' + sel.selected + ' of ' + sel.total + ' files.'
            : sel.pending
              ? 'Fetching the file list from peers · only your ' + sel.selected + ' of ' + sel.total + ' files will download once it arrives.'
              : 'File selection couldn’t be applied · the torrent is paused instead of downloading everything.'
          : r.duplicate ? 'This torrent is already in qBittorrent.' : r.stopped ? 'Torrent added paused. Resume it in Downloads when ready.' : 'Torrent added to qBittorrent.');
      }
      renderResults(true); refreshAdded(); if (activeTab === 'downloads') refreshDownloads();
    } catch (err) { $('addError').textContent = err.message; }
    finally { busy($('confirmAdd'), false); for (const b of $('addDialog').querySelectorAll('[data-close]')) b.disabled = false; }
  });
  $('unlimitedSpeed').addEventListener('click', () => { $('speedAmount').value = '0'; $('upAmount').value = '0'; });
  $('speedForm').addEventListener('submit', async e => {
    e.preventDefault(); if ($('applySpeed').disabled) return; busy($('applySpeed'), true); $('speedError').textContent = '';
    const parse = (amountId, unitId) => { const amount = Number($(amountId).value), limit = Math.round(amount * Number($(unitId).value)); if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(limit) || amount > 0 && !limit) throw new Error('Enter a valid speed amount (at least 1 byte/s), or zero for no limit.'); return limit; };
    try {
      const limit = parse('speedAmount', 'speedUnit'), upLimit = parse('upAmount', 'upUnit');
      await call(api.control({ hash: speedTorrent.hash, action: 'limit', limit })); await call(api.control({ hash: speedTorrent.hash, action: 'uplimit', limit: upLimit }));
      $('speedDialog').close(); notice('Speed limits updated.'); await refreshDownloads();
    }
    catch (err) { $('speedError').textContent = err.message; }
    finally { busy($('applySpeed'), false); }
  });
  $('refreshDownloads').addEventListener('click', () => act($('refreshDownloads'), refreshDownloads)); $('allDownloads').addEventListener('change', () => { selectedDownloads.clear(); torrents = []; refreshDownloads(); });
  $('downloadFilter').addEventListener('input', () => renderDownloads(true)); $('downloadSort').addEventListener('change', () => renderDownloads(true));
  $('selectDownloads').addEventListener('change', e => { for (const t of visibleDownloads()) if (e.target.checked) selectedDownloads.add(t.hash); else selectedDownloads.delete(t.hash); renderDownloads(true); });
  $('clearSelection').addEventListener('click', () => { selectedDownloads.clear(); downloadRange.reset(); renderDownloads(true); });
  for (const b of document.querySelectorAll('[data-bulk]')) b.addEventListener('click', () => {
    const items = torrents.filter(t => selectedDownloads.has(t.hash)); if (!items.length) return;
    if (b.dataset.bulk === 'remove') { openRemove(items); return; }
    act(b, async () => { await call(api.control({ hashes: items.map(t => t.hash), action: b.dataset.bulk })); notice(items.length + ' torrents ' + ({ pause: 'paused.', resume: 'resumed.', increasePrio: 'moved up in the queue.', decreasePrio: 'moved down in the queue.', topPrio: 'moved to the top of the queue.', bottomPrio: 'moved to the bottom of the queue.' }[b.dataset.bulk] || 'updated.')); await refreshDownloads(); });
  });
  $('refreshFiles').addEventListener('click', () => act($('refreshFiles'), refreshFiles));
  $('showSkippedFiles').addEventListener('change', () => { fileRange.reset(); renderTorrentFiles(); });
  $('downloadFileFilter').addEventListener('input', () => { fileRange.reset(); renderTorrentFiles(); });
  $('downloadFileSort').addEventListener('change', () => { fileRange.reset(); try { localStorage.setItem('deck-torrent-file-sort', $('downloadFileSort').value); } catch (_) {} renderTorrentFiles(); });
  try { const sort = localStorage.getItem('deck-torrent-file-sort'); if (['order', 'name', 'nameDesc'].includes(sort)) $('downloadFileSort').value = sort; } catch (_) {}
  $('refreshLibrary').addEventListener('click', () => act($('refreshLibrary'), refreshLibrary));
  $('libraryFilter').addEventListener('input', () => { libraryPage = 1; renderLibrary(); }); $('libraryRemoved').addEventListener('change', () => { libraryPage = 1; renderLibrary(); });
  $('refreshStorage').addEventListener('click', () => act($('refreshStorage'), refreshStorage));
  $('storageFilter').addEventListener('input', () => { storagePage = 1; renderStorage(); });
  // Pagination controls: Prev/Next + persisted per-table page size.
  const bindPagination = (prevId, nextId, sizeId, get, set) => {
    $(prevId)?.addEventListener('click', () => { set(Math.max(1, get().page - 1)); });
    $(nextId)?.addEventListener('click', () => { set(get().page + 1); });
    $(sizeId)?.addEventListener('change', () => { const v = Number($(sizeId).value); if (PAGE_SIZES.includes(v)) { writePageSize(get().key, v); set(1, v); } });
  };
  const syncPageSizes = () => { for (const [id, v] of [['resultPageSize', resultPageSize], ['libraryPageSize', libraryPageSize], ['storagePageSize', storagePageSize]]) if ($(id)) $(id).value = String(v); };
  bindPagination('resultPrev', 'resultNext', 'resultPageSize', () => ({ page: resultPage, key: 'results' }), (page, size) => { if (size) resultPageSize = size; resultPage = size ? 1 : page; syncPageSizes(); renderResults(true); });
  bindPagination('libraryPrev', 'libraryNext', 'libraryPageSize', () => ({ page: libraryPage, key: 'library' }), (page, size) => { if (size) libraryPageSize = size; libraryPage = size ? 1 : page; syncPageSizes(); renderLibrary(); });
  bindPagination('storagePrev', 'storageNext', 'storagePageSize', () => ({ page: storagePage, key: 'storage' }), (page, size) => { if (size) storagePageSize = size; storagePage = size ? 1 : page; syncPageSizes(); renderStorage(); });
  syncPageSizes();
  $('selectStorage').addEventListener('change', e => {
    for (const u of filteredStorageRows().slice((storagePage - 1) * storagePageSize, storagePage * storagePageSize)) { if (e.target.checked) selectedStorage.add(u.hash); else selectedStorage.delete(u.hash); }
    renderStorage();
  });
  $('deleteStorageSelected').addEventListener('click', () => act($('deleteStorageSelected'), async () => {
    const items = storageData.usage.filter(u => selectedStorage.has(u.hash));
    if (!items.length) return;
    const live = items.filter(u => u.live), gone = items.filter(u => !u.live && u.location);
    if (live.length) {
      const found = torrents.filter(t => live.some(u => u.hash === t.hash));
      openRemove(found.length ? found : live.map(u => ({ hash: u.hash, name: u.name })));
      for (const u of live) selectedStorage.delete(u.hash);
      updateStorageSelection();
    }
    if (gone.length) {
      const ok = await confirmAsk('Delete ' + gone.length + ' stored file' + (gone.length === 1 ? '' : 's') + '?', gone.slice(0, 5).map(u => u.name).join('\n') + (gone.length > 5 ? '\n… and ' + (gone.length - 5) + ' more' : '') + '\n\nFiles are deleted permanently. Torrents already removed from qBittorrent will not download again.');
      if (ok) {
        let failed = 0;
        for (const u of gone) { try { await call(api.storageDelete({ path: u.location, confirmed: true })); selectedStorage.delete(u.hash); } catch (_) { failed++; } }
        notice(failed ? 'Deleted files with ' + failed + ' errors.' : 'Deleted ' + (gone.length - failed) + ' stored files.', failed > 0);
        await refreshStorage();
      }
    }
  }));
  $('confirmOk').addEventListener('click', () => { const r = confirmResolve; confirmResolve = null; try { $('confirmDialog').close(); } catch (_) {} r?.(true); });
  $('confirmDialog').addEventListener('close', () => { const r = confirmResolve; confirmResolve = null; r?.(false); });
  document.addEventListener('click', e => { if (!$('slotMenu').hidden && !e.target.closest('#slotMenu') && !e.target.closest('[data-action="play-slot"]') && !e.target.closest('[data-action="play-slot-file"]') && !e.target.closest('[data-action="stream-file"]')) closeSlotMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('slotMenu').hidden && !document.querySelector('dialog[open]')) { closeSlotMenu(); e.stopPropagation(); } }, true);
  $('filesDialog').addEventListener('close', () => { for (const frame of $('fileList').querySelectorAll('.file-preview')) filePreviewObserver.unobserve(frame); });
  $('deleteFiles').addEventListener('change', updateRemoveChoice);
  let renameTarget = null;
  async function openRename(index) {
    if (!selectedTorrent) return;
    renameTarget = { hash: selectedTorrent.hash, index };
    $('renameError').textContent = '';
    try {
      const list = await call(api.files(selectedTorrent.hash));
      const f = list.files.find((x, i) => (x.index ?? i) === index);
      $('renameOld').textContent = f?.name || '';
      $('renameInput').value = String(f?.name || '').split('/').pop();
    } catch (e) { $('renameOld').textContent = ''; $('renameInput').value = ''; }
    if (!$('renameDialog').open) $('renameDialog').showModal();
    $('renameInput').focus(); $('renameInput').select();
  }
  $('renameForm').addEventListener('submit', e => {
    e.preventDefault(); if (!renameTarget) return;
    act($('confirmRename'), async () => {
      await call(api.control({ hash: renameTarget.hash, action: 'rename-file', index: renameTarget.index, name: $('renameInput').value }));
      $('renameDialog').close(); notice('File renamed.'); await refreshFiles();
    });
  });
  $('removeDialog').addEventListener('cancel', e => { if ($('confirmRemove').disabled) e.preventDefault(); });
  $('removeForm').addEventListener('submit', e => {
    e.preventDefault(); if ($('confirmRemove').disabled || !removing?.length) return;
    const hashes = removing.map(t => t.hash), deleteFiles = $('deleteFiles').checked; $('deleteFiles').disabled = $('cancelRemove').disabled = true;
    act($('confirmRemove'), async () => {
      try { await call(api.control({ hashes, action: 'remove', deleteFiles })); $('removeDialog').close(); for (const hash of hashes) selectedDownloads.delete(hash); removing = null; notice((hashes.length > 1 ? 'Torrents removed. ' : 'Torrent removed. ') + (deleteFiles ? 'Downloaded files deleted from disk.' : 'Downloaded files kept.')); await refreshDownloads(); renderDownloads(true); }
      finally { $('deleteFiles').disabled = $('cancelRemove').disabled = false; }
    });
  });
  $('downloads').addEventListener('click', e => {
    const box = e.target.closest('[data-select-hash]'); if (box && !box.disabled) { replaceSet(selectedDownloads, rangeChecks(downloadRange, $('downloads'), 'data-select-hash', selectedDownloads, box, e).selected); for (const input of $('downloads').querySelectorAll('[data-select-hash]')) input.checked = selectedDownloads.has(input.dataset.selectHash); updateSelection(); }
  });
  $('fileList').addEventListener('click', e => {
    if (e.target.closest('[data-file-prio]')) return;
    const box = e.target.closest('[data-file-index]'); if (!box || box.disabled) return;
    const nodes = [...$('fileList').querySelectorAll('[data-file-index]')], previous = new Map(nodes.map(n => [n, n.checked])); previous.set(box, !box.checked);
    const checked = box.checked, hash = selectedTorrent.hash, next = rangeChecks(fileRange, $('fileList'), 'data-file-index', new Set(nodes.filter(n => previous.get(n)).map(n => n.dataset.fileIndex)), box, e);
    for (const node of nodes) { node.checked = next.selected.has(node.dataset.fileIndex); node.disabled = true; }
    const prioFor = idx => { const sel = $('fileList').querySelector('[data-file-prio="' + idx + '"]'); const v = sel ? Number(sel.value) : 1; return [1, 6, 7].includes(v) ? v : 1; };
    act($('refreshFiles'), async () => {
      try {
        const changed = [...new Set([box.dataset.fileIndex, ...next.changed])];
        const wanted = new Map(changed.map(id => [id, next.selected.has(id) ? prioFor(id) : 0]));
        const groups = new Map();
        for (const [id, prio] of wanted) { if (!groups.has(prio)) groups.set(prio, []); groups.get(prio).push(id); }
        for (const [prio, ids] of groups) await call(api.control({ hash, action: 'files', ids: ids.join('|'), priority: prio }));
        savedFilePriorities(hash, wanted);
        $('fileStatus').textContent = 'File selection saved.';
      } catch (err) { for (const node of nodes) node.checked = previous.get(node); throw err; } finally { for (const node of nodes) node.disabled = false; }
    });
  });
  $('fileList').addEventListener('change', e => {
    const sel = e.target.closest('[data-file-prio]'); if (!sel || sel.disabled || !selectedTorrent) return;
    const priority = Number(sel.value); if (![1, 6, 7].includes(priority)) return;
    const idx = sel.dataset.filePrio, hash = selectedTorrent.hash, box = $('fileList').querySelector('[data-file-index="' + idx + '"]');
    act($('refreshFiles'), async () => {
      sel.disabled = true; try { await call(api.control({ hash, action: 'files', ids: String(idx), priority })); if (box && !box.checked) box.checked = true; savedFilePriorities(hash, new Map([[String(idx), priority]])); $('fileStatus').textContent = 'File priority saved.'; }
      catch (err) { $('fileStatus').textContent = ''; throw err; } finally { sel.disabled = !(box && box.checked); }
    });
  });
  $('applyFileBulkPrio').addEventListener('click', () => act($('applyFileBulkPrio'), async () => {
    if (!selectedTorrent) return;
    const priority = Number($('fileBulkPrio').value); if (![0, 1, 6, 7].includes(priority)) return;
    const checked = [...$('fileList').querySelectorAll('[data-file-index]:checked')].map(n => n.dataset.fileIndex);
    if (!checked.length) { $('fileStatus').textContent = 'Check at least one file first.'; return; }
    const hash = selectedTorrent.hash;
    await call(api.control({ hash, action: 'files', ids: [...new Set(checked)].join('|'), priority }));
    savedFilePriorities(hash, new Map(checked.map(id => [String(id), priority])));
    $('fileStatus').textContent = checked.length + ' file' + (checked.length === 1 ? '' : 's') + ' set to ' + (priority === 0 ? 'Skipped' : priority === 6 ? 'High' : priority === 7 ? 'Maximal' : 'Normal') + '.';
  }));
  $('checkAllFiles').addEventListener('click', () => { for (const n of $('fileList').querySelectorAll('[data-file-index]')) n.checked = true; for (const s of $('fileList').querySelectorAll('[data-file-prio]')) s.disabled = false; });
  $('clearFileChecks').addEventListener('click', () => { for (const n of $('fileList').querySelectorAll('[data-file-index]')) n.checked = false; for (const s of $('fileList').querySelectorAll('[data-file-prio]')) s.disabled = true; });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-action]'); if (!b || b.disabled) return;
    const action = b.dataset.action;
    if (action === 'view-downloads') { showTab('downloads'); return; }
    if (action === 'play-slot') { const t = torrents.find(x => x.hash === b.dataset.hash); if (!t) return; openSlotMenu(b, { hash: t.hash }); return; }
    if (action === 'chip') { const [kind, ...rest] = b.dataset.chip.split(':'), key = rest.join(':'); const set = chipSel[kind]; if (set) { if (set.has(key)) set.delete(key); else set.add(key); resultPage = 1; renderResults(true); } return; }
    if (action === 'chip-clear') { for (const set of Object.values(chipSel)) set.clear(); resultPage = 1; renderResults(true); $('qualityChips').querySelector('.fchip')?.focus(); return; }
    if (action === 'dl-state') { downloadState = b.dataset.dlState === 'seeding' ? 'complete' : b.dataset.dlState; renderDownloads(true); return; }
    if (action === 'preview') { openPreview({ id: b.dataset.id }); return; }
    if (action === 'speed') { speedTorrent = torrents.find(t => t.hash === b.dataset.hash); if (!speedTorrent) return; $('upUnit').value = '1024'; $('upAmount').value = Math.max(0, speedTorrent.up_limit || 0) / 1024; $('speedName').textContent = speedTorrent.name; $('speedError').textContent = ''; $('speedUnit').value = '1024'; $('speedAmount').value = Math.max(0, speedTorrent.dl_limit || 0) / 1024; $('speedDialog').showModal(); $('speedAmount').focus(); return; }
    if (action === 'download' || action === 'magnet') { const row = results.find(r => r.id === b.dataset.id); if (row) openAdd({ id: row.id, title: row.title, preferMagnet: action === 'magnet' }); return; }
    if (action === 'play-direct') { const row = results.find(r => r.id === b.dataset.id); if (!row?.directUrl) return; openSlotMenu(b, { url: row.directUrl, title: row.directName || row.title, direct: true }); return; }
    if (action === 'download-file') { const row = results.find(r => r.id === b.dataset.id); if (!row?.directUrl) return; act(b, async () => { const r = await call(api.downloadFile({ url: row.directUrl, name: row.directName || row.title })); notice(r?.cancelled ? 'Save cancelled.' : 'File saved.'); }); return; }
    if (action === 'remove') { const torrent = torrents.find(t => t.hash === b.dataset.hash); const more = b.closest('details'); if (more) more.open = false; if (torrent) openRemove([torrent]); return; }
    if (action === 'add-source') { const source = catalog.find(s => s.id === b.dataset.source); if (source) addSources([source], b); return; }
    act(b, async () => {
      if (action === 'copy') { await call(api.copy(b.dataset.id)); notice('Magnet link copied.'); }
      else if (action === 'verify' || action === 'details') await call(api.verify({ source: b.dataset.source, id: b.dataset.id }));
      else if (action === 'helper-settings') await call(api.helperWindow());
      else if (action === 'when-done') {
        const t = torrents.find(x => x.hash === b.dataset.hash); const more = b.closest('details'); if (more) more.open = false;
        await call(api.control({ hash: b.dataset.hash, action: 'when-done', value: b.dataset.value, title: t?.name || '' }));
        notice(b.dataset.value === 'play' ? 'Deck will play the first media file when this finishes.' : b.dataset.value === 'queue' ? 'Deck will queue the media files when this finishes.' : 'Nothing will happen automatically when this finishes.'); await refreshDownloads();
      }
      else if (['pause', 'resume', 'recheck', 'reannounce', 'force', 'folder', 'copy-magnet', 'increasePrio', 'decreasePrio', 'topPrio', 'bottomPrio'].includes(action)) {
        await call(api.control({ hash: b.dataset.hash, action, ...(action === 'force' ? { value: b.dataset.value === 'true' } : {}) }));
        const more = b.closest('details'); if (more) more.open = false;
        if (!['pause', 'resume'].includes(action)) notice({ recheck: 'File recheck started.', reannounce: 'Asked trackers for peers again.', force: b.dataset.value === 'true' ? 'Force start enabled.' : 'Normal queue restored.', folder: 'Opened the download folder.', 'copy-magnet': 'Magnet link copied.', increasePrio: 'Torrent moved up in the queue.', decreasePrio: 'Torrent moved down in the queue.', topPrio: 'Torrent moved to the top of the queue.', bottomPrio: 'Torrent moved to the bottom of the queue.' }[action]);
        await refreshDownloads();
      }
      else if (action === 'files') { selectedTorrent = torrents.find(t => t.hash === b.dataset.hash); if (!selectedTorrent) return; torrentFileData = null; fileRange.reset(); $('showSkippedFiles').checked = false; $('downloadFileFilter').value = ''; $('filesTitle').textContent = selectedTorrent.name; $('fileList').replaceChildren(); $('filesDialog').showModal(); await refreshFiles(); }
      else if (['play-file', 'queue-file', 'reveal'].includes(action)) { await call(api.fileAction({ hash: selectedTorrent.hash, index: Number(b.dataset.index), action: action === 'play-file' ? 'play' : action === 'queue-file' ? 'queue' : 'reveal' })); $('fileStatus').textContent = action === 'queue-file' ? 'Added to Deck’s media queue.' : action === 'play-file' ? 'Playing in the main Deck window.' : 'Opened the file location.'; }
      else if (action === 'play-slot-file') { const t = selectedTorrent; if (!t) return; openSlotMenu(b, { hash: t.hash, index: Number(b.dataset.index) }); }
      else if (action === 'stream-file') {
        const t = selectedTorrent; if (!t) return;
        const file = { name: '' };
        await act(b, async () => {
          const list = await call(api.files(t.hash)); const f = list.files.find((x, i) => (x.index ?? i) === Number(b.dataset.index));
          const r = await call(api.streamStart({ hash: t.hash, index: Number(b.dataset.index), name: f?.name || '', connection:list.connection }));
          notice('Streaming while downloading — pick a slot. May stutter until the download finishes.');
          openSlotMenu(b, { url: r.url, title: f?.name || 'Stream', stutter: true, cleanup: () => { call(api.streamStop({ hash: t.hash, index: Number(b.dataset.index), url:r.url })).catch(() => {}); } });
        });
      }
      else if (action === 'first-file') { await call(api.control({ hash: selectedTorrent.hash, action: 'files', ids: String(b.dataset.index), priority: 7 })); $('fileStatus').textContent = 'Fetching this file first (maximal priority).'; notice('Fetching this file first.'); }
      else if (action === 'rename-file') { openRename(Number(b.dataset.index)); }
      else if (action === 'delete-file') {
        const idx = Number(b.dataset.index);
        const list = await call(api.files(selectedTorrent.hash)); const f = list.files.find((x, i) => (x.index ?? i) === idx);
        const ok = await confirmAsk('Delete this file?', (f?.name || 'File') + '\n\nSkips the file and deletes its downloaded bytes from disk. It downloads again if you re-select it.');
        if (!ok) return;
        await act(b, async () => { const r = await call(api.control({ hash: selectedTorrent.hash, action: 'delete-file', index: idx })); $('fileStatus').textContent = 'File skipped and removed.'; notice('Removed the file' + (r.freed ? ' and freed ' + fmtSize(r.freed) + '.' : '.')); await refreshFiles(); });
      }
    });
  });
  // ——— File list preview before adding (with per-file download choice) ———
  // Selection is keyed by file index so it survives the filter box.
  let previewSource = null, previewData = null, previewToken = 0;
  const previewSelected = new Set();
  const previewRange = window.DeckRangeSelection.create();
  // Same risky-file detection as the preview-file flag class below: executable
  // attachments start unchecked so a stray program never downloads by accident.
  const RISKY_FILE = /\.(?:exe|scr|bat|cmd|com|msi|lnk|vbs|js|jar|pif|hta|url)$/i;
  function previewHashes() {
    const row = previewSource?.id ? results.find(r => r.id === previewSource.id) : null;
    return [...new Set([...(previewSource?.hashes || []), row?.hash].filter(Boolean).map(h => String(h).toLowerCase()))];
  }
  function previewIsAdded() { return previewHashes().some(h => added.has(h)); }
  function paintPreviewStatus() {
    let node = $('previewTorrentStatus');
    if (!node) { node = element('p', '', 'added-badge'); node.id = 'previewTorrentStatus'; node.setAttribute('role', 'status'); $('previewName').after(node); }
    const hashes = previewHashes(), current = hashes.some(h => currentAdded.has(h)), pending = hashes.some(h => added.has(h));
    const recorded = hashes.find(h => addHistory[h]);
    const status = addedDisconnected ? recorded ? 'Added before · current status unavailable' : '' : current ? 'Currently added' : pending ? 'Being added' : recorded ? 'Previously added' : '';
    const date = recorded ? historyDate({ hash: recorded }) : '';
    node.textContent = [status, date].filter(Boolean).join(' · '); node.hidden = !status;
    if (!previewData) { $('previewDownload').disabled = pending; $('previewDownload').textContent = pending ? current ? 'Currently added' : 'Being added' : 'Download…'; }
  }
  async function openPreview(source) {
    const row = source.id ? results.find(r => r.id === source.id) : null;
    if (source.id && !row) return;
    previewSource = { ...source }; previewData = null; previewSelected.clear(); previewRange.reset(); const token = ++previewToken;
    $('previewName').textContent = source.title || row?.title || ''; $('previewSummary').textContent = 'Loading the file list…'; $('previewFiles').replaceChildren(); $('previewWarnings').hidden = true; $('previewFilterLabel').hidden = true; $('previewFilter').value = '';
    $('previewSelectBar').hidden = true; $('previewSelection').textContent = '';
    const added = source.id ? isAdded(row) : false;
    $('previewDownload').disabled = added; $('previewDownload').textContent = added ? 'Already added' : 'Download…';
    paintPreviewStatus();
    if (!$('previewDialog').open) $('previewDialog').showModal();
    try {
      const r = await call(api.preview(source.drop ? { drop: source.drop } : { id: source.id })); if (token !== previewToken) return;
      previewSource.hashes = r.hashes || [];
      await refreshAdded(); if (token !== previewToken) return; paintPreviewStatus();
      const warns = r.warnings || row?.warnings || [];
      $('previewWarnings').replaceChildren(...warns.map(w => element('li', '⚠ ' + w.text, w.level === 'danger' ? 'danger' : ''))); $('previewWarnings').hidden = !warns.length;
      // Magnet-only results publish no file list: keep the read-only reason and
      // the full-torrent Download button, with no dead selection controls.
      if (r.unavailable) { $('previewSummary').textContent = r.reason; return; }
      previewData = r;
      r.files.forEach((f, i) => { if (!RISKY_FILE.test(f.path)) previewSelected.add(i); });
      $('previewSummary').textContent = r.count + ' file' + (r.count === 1 ? '' : 's') + ' · ' + fmtSize(r.total) + (r.origin === 'torrent cache' ? ' · from a public torrent cache' : '') + (r.truncated ? ' · showing the first ' + r.files.length : '');
      $('previewFilterLabel').hidden = r.files.length < 12; $('previewSelectBar').hidden = false;
      renderPreviewFiles(); updatePreviewSelection();
    } catch (e) { if (token === previewToken) $('previewSummary').textContent = e.message; }
  }
  function updatePreviewSelection() {
    if (!previewData) return;
    const bytes = previewData.files.reduce((sum, f, i) => sum + (previewSelected.has(i) ? f.size || 0 : 0), 0);
    const visible = $('previewFiles').querySelectorAll('[data-preview-file]').length;
    $('previewSelection').textContent = previewSelected.size + ' of ' + previewData.count + ' files selected · showing ' + visible + ' of ' + previewData.count + ' files · ' + fmtSize(bytes) + ' selected';
    const added = previewIsAdded();
    $('previewDownload').disabled = added || !previewSelected.size;
    $('previewDownload').textContent = added ? previewHashes().some(h => currentAdded.has(h)) ? 'Currently added' : 'Being added' : 'Download ' + previewSelected.size + ' selected…';
  }
  function filteredPreviewFiles() {
    if (!previewData) return [];
    const parsed = parseSearchText($('previewFilter').value);
    return previewData.files.map((f, index) => ({ ...f, index })).filter(f => matchSearchText(f.path, parsed)).slice(0, 2000);
  }
  function renderPreviewFiles() {
    if (!previewData) return;
    const list = filteredPreviewFiles();
    $('previewFiles').replaceChildren(...list.map(f => {
      const row = element('div', undefined, 'preview-file' + (RISKY_FILE.test(f.path) ? ' flag' : ''));
      const box = element('input'); box.type = 'checkbox'; box.checked = previewSelected.has(f.index); box.dataset.previewFile = f.index; box.setAttribute('aria-label', 'Download ' + f.path);
      const name = element('span', f.path, 'preview-name');
      if (f.downloaded) name.append(element('small', f.downloadedAt ? 'Downloaded ' + deckDateTime(f.downloadedAt) : 'Downloaded · date unknown', 'metadata file-history'));
      row.append(box, name, element('span', fmtSize(f.size), 'numeric')); return row;
    }));
  }
  $('previewFilter').addEventListener('input', () => { renderPreviewFiles(); updatePreviewSelection(); });
  $('previewFiles').addEventListener('click', e => {
    const box = e.target.closest('[data-preview-file]'); if (!box || !previewData) return;
    const next = rangeChecks(previewRange, $('previewFiles'), 'data-preview-file', new Set([...previewSelected].map(String)), box, e);
    previewSelected.clear(); for (const id of next.selected) previewSelected.add(Number(id));
    for (const node of $('previewFiles').querySelectorAll('[data-preview-file]')) node.checked = previewSelected.has(Number(node.dataset.previewFile));
    updatePreviewSelection();
  });
  $('previewSelectAll').addEventListener('click', () => { if (!previewData) return; previewSelected.clear(); previewRange.reset(); filteredPreviewFiles().forEach(f => previewSelected.add(f.index)); renderPreviewFiles(); updatePreviewSelection(); });
  $('previewClear').addEventListener('click', () => { previewSelected.clear(); previewRange.reset(); renderPreviewFiles(); updatePreviewSelection(); });
  function previewFileSummary() {
    if (!previewData) return '';
    const bytes = previewData.files.reduce((sum, f, i) => sum + (previewSelected.has(i) ? f.size || 0 : 0), 0);
    return previewSelected.size + ' of ' + previewData.count + ' files selected · ' + fmtSize(bytes);
  }
  $('previewDownload').addEventListener('click', () => {
    const src = previewSource; if (!src) return;
    $('previewDialog').close();
    const partial = previewData && (previewData.truncated || previewSelected.size < previewData.count);
    const selectedBytes = previewData ? [...previewSelected].reduce((sum, i) => sum + (previewData.files[i]?.size || 0), 0) : 0;
    openAdd(partial
      ? { ...(src.id ? { id: src.id } : { drop: src.drop }), title: src.title || results.find(r => r.id === src.id)?.title || '', fileChoices: [...previewSelected].map(index => ({ index, name: previewData.files[index]?.path || '' })), fileNames: previewData.files.map(f => f.path), fileTotal: previewData.count, fileSummary: previewFileSummary(), fileSelectedBytes: selectedBytes }
      : { ...(src.id ? { id: src.id } : { drop: src.drop }), title: src.title || results.find(r => r.id === src.id)?.title || '' });
  });
  // ——— Drag and drop .torrent files and magnet links ———
  let dragDepth = 0;
  const dragHasPayload = e => [...(e.dataTransfer?.types || [])].some(t => t === 'Files' || t === 'text/uri-list' || t === 'text/plain');
  window.addEventListener('dragenter', e => { if (!dragHasPayload(e) || document.querySelector('dialog[open]')) return; e.preventDefault(); dragDepth++; $('dropZone').hidden = false; });
  window.addEventListener('dragover', e => { if (!dragHasPayload(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = document.querySelector('dialog[open]') ? 'none' : 'copy'; });
  window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('dropZone').hidden = true; } });
  window.addEventListener('drop', async e => {
    e.preventDefault(); dragDepth = 0; $('dropZone').hidden = true;
    if (document.querySelector('dialog[open]')) return;
    const files = [...(e.dataTransfer?.files || [])].filter(f => /\.torrent$/i.test(f.name));
    const text = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '';
    const magnets = text.split(/\s+/).filter(s => /^magnet:\?/i.test(s));
    try {
      if (files.length) {
        if (files.length > 1) notice('Adding the first dropped .torrent file. Drop the others one at a time.');
        const f = files[0]; if (f.size > 10 * 1024 * 1024) throw new Error('Torrent files must be 10 MB or smaller.');
        const r = await call(api.drop(new Uint8Array(await f.arrayBuffer()), f.name));
        const title = r.name + ' · ' + r.count + ' file' + (r.count === 1 ? '' : 's') + ' · ' + fmtSize(r.total);
        // Multi-file drops offer the same per-file choice as search results
        // (their metadata is local and complete); single files add directly.
        if (r.count > 1) openPreview({ drop: r.token, title });
        else openAdd({ drop: r.token, title });
      } else if (magnets.length) openAdd({ magnet: magnets.join('\n') });
      else if (e.dataTransfer?.files?.length) notice('Only .torrent files and magnet links can be dropped here.', true);
    } catch (err) { notice(err.message, true); }
  });
  // ——— Source health dashboard ———
  let healthData = {}, healthSort = 'rate';
  const sourceName = id => sources.find(s => s.id === id)?.name || catalog.find(s => s.id === id)?.name || id.replace(/^(?:jackett|qbit):/, '');
  function healthLine(h) {
    if (!h || !h.checks) return '';
    const rate = Math.round(h.successRate * 100);
    return rate + '% OK · ' + (h.avgMs ? (h.avgMs / 1000).toFixed(1) + 's avg' : 'no successful search') + (h.lastOk ? ' · OK ' + ago(h.lastOk) : '');
  }
  async function refreshHealth() { try { healthData = (await call(api.health())).health || {}; } catch (_) {} renderHealth(); }
  function renderHealth() {
    let ids = Object.keys(healthData).filter(id => healthData[id].checks);
    const bad = ids.filter(id => healthData[id].successRate < 0.5).length;
    $('healthSummary').replaceChildren(element('span', ids.length + ' source' + (ids.length === 1 ? '' : 's') + ' measured', 'status-count'), ...(bad ? [element('span', bad + ' failing often', 'status-count error')] : []));
    const key = { name: id => sourceName(id).toLowerCase(), rate: id => healthData[id].successRate ?? -1, latency: id => healthData[id].avgMs ?? Infinity, ok: id => -(healthData[id].lastOk || 0) }[healthSort];
    ids.sort((a, b) => { const x = key(a), y = key(b); return typeof x === 'string' ? x.localeCompare(y) : x - y; });
    const query=($('healthFilter')?.value||'').toLowerCase().trim();
    ids=ids.filter(id=>!query||(sourceName(id)+' '+(healthData[id].lastError||'')).toLowerCase().includes(query));
    ids=nativeTables.health?.sortRows(ids)||ids;
    $('healthRows').replaceChildren(...ids.map(id => {
      const h = healthData[id], tr = element('tr'), rate = Math.round(h.successRate * 100);
      const name = element('td'); name.append(element('strong', sourceName(id)), element('small', ' ' + h.checks + ' checks', 'hint'));
      tr.append(name, element('td', rate + '%', rate >= 80 ? 'good' : rate >= 50 ? 'meh' : 'bad'), element('td', h.avgMs ? (h.avgMs / 1000).toFixed(1) + 's' : '—', 'numeric'), element('td', h.lastOk ? ago(h.lastOk) : 'Never', h.lastOk ? '' : 'bad'));
      const err = element('td', h.lastError ? h.lastError + (h.lastErrorAt ? ' (' + ago(h.lastErrorAt) + ')' : '') : '—', h.lastError ? 'status-error' : ''); tr.append(err); return tr;
    }));
    if (!ids.length) { const tr = element('tr'), td = element('td', 'Search to start measuring your sources.', 'hint'); td.colSpan = 5; tr.append(td); $('healthRows').append(tr); }
    for (const card of $('sources').querySelectorAll('.source-card')) {
      const id = card.querySelector('[data-source]')?.dataset.source, h = id && healthData[id], line = card.querySelector('.source-health');
      const text = healthLine(h); if (line) line.remove(); if (!text) continue;
      const small = element('small', text, 'source-health' + (h.successRate < 0.5 ? ' bad' : '')); if (h.lastError && h.successRate < 1) small.title = 'Last error: ' + h.lastError;
      card.querySelector('.source-info')?.append(small);
    }
  }
  $('refreshHealth').addEventListener('click', () => act($('refreshHealth'), refreshHealth));
  $('clearHealth').addEventListener('click', () => act($('clearHealth'), async () => { await call(api.clearHealth()); await refreshHealth(); notice('Source health history cleared.'); }));
  {
    const filter=element('input');filter.type='search';filter.id='healthFilter';filter.placeholder='Find a source…';filter.setAttribute('aria-label','Filter source health');filter.addEventListener('input',renderHealth);document.querySelector('.health-body .toolbar').prepend(filter);
  }
  $('healthSection').addEventListener('toggle', () => { if ($('healthSection').open) refreshHealth(); });
  // ——— Search helper version and one-click update ———
  async function checkHelper(force = false) {
    if (!cfg.helperManaged) { $('helperVersionRow').hidden = true; return; }
    $('helperVersionRow').hidden = false; $('helperVersion').textContent = 'Checking for helper updates…'; $('helperUpgrade').hidden = true;
    try {
      const r = await call(api.helperCheck(force));
      if (!r.installed) { $('helperVersionRow').hidden = true; return; }
      $('helperVersion').textContent = 'Helper ' + (r.installedVersion || 'version unknown') + (r.updateAvailable ? ' · ' + r.latest + ' is available' : ' · up to date');
      $('helperUpgrade').hidden = !r.updateAvailable; $('helperUpgrade').textContent = 'Update to ' + r.latest;
    } catch (e) { $('helperVersion').textContent = 'Could not check for helper updates. ' + e.message; }
  }
  $('helperCheck').addEventListener('click', () => act($('helperCheck'), () => checkHelper(true)));
  $('helperUpgrade').addEventListener('click', () => act($('helperUpgrade'), async () => {
    $('helperVersion').textContent = 'Updating the search helper…';
    const r = await call(api.helperUpgrade()); await loadConfig(); await refreshSources(true); await checkHelper();
    notice(r.upgraded ? 'Search helper updated to ' + r.version + '.' : 'The search helper is already up to date.');
  }));
  // ——— Display prefs: density is local; theme follows Settings ———
  // Settings (main window) is the single source of truth. This window shares
  // the main window's origin + session, so it reads the resolved light flag
  // (deck_theme_light, written by the main window on every theme apply) from
  // shared localStorage, plus live hub pushes via torrent-config/torrent-update.
  const displayPrefs = {
    get density() { try { return localStorage.getItem('deck-torrent-density') || 'comfortable'; } catch (_) { return 'comfortable'; } },
    set density(v) { try { localStorage.setItem('deck-torrent-density', v); } catch (_) {} },
  };
  // One-time migration from the retired per-window theme selector: an explicit
  // light/dark choice is adopted as the shared Settings theme only when the
  // main window has no stored choice yet; otherwise it is dropped.
  try {
    if (!localStorage.getItem('deck-torrent-theme-migrated')) {
      const old = localStorage.getItem('deck-torrent-theme');
      if ((old === 'light' || old === 'dark') && !localStorage.getItem('deck_theme')) {
        localStorage.setItem('deck_theme', old === 'light' ? 'day' : 'default');
        localStorage.setItem('deck_theme_auto', 'off');
      }
      localStorage.removeItem('deck-torrent-theme');
      localStorage.setItem('deck-torrent-theme-migrated', '1');
    }
  } catch (_) {}
  function sharedLight() {
    try {
      const v = localStorage.getItem('deck_theme_light');
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (_) {}
    // No shared flag yet (main window has not applied a theme): follow the OS.
    try { return matchMedia('(prefers-color-scheme: light)').matches; } catch (_) { return false; }
  }
  function applyDisplay() {
    const light = sharedLight();
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    try {
      const palette = JSON.parse(localStorage.getItem('deck_theme_palette_v1') || 'null');
      window.DeckThemePalette.apply(palette, { bgRaised: '--raised', bgInset: '--inset', textDim: '--muted', tally: '--accent' });
    } catch (_) {}
    document.body.dataset.density = displayPrefs.density === 'compact' ? 'compact' : 'comfortable';
    if ($('densitySelect')) $('densitySelect').value = displayPrefs.density;
  }
  function applyHubTheme(t) {
    if (!t || typeof t !== 'object') return;
    try { localStorage.setItem('deck_theme_light', t.light ? '1' : '0'); } catch (_) {}
    try { if (t.palette) localStorage.setItem('deck_theme_palette_v1', JSON.stringify(t.palette)); } catch (_) {}
    applyDisplay();
  }
  try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { try { if (localStorage.getItem('deck_theme_light') == null) applyDisplay(); } catch (_) {} }); } catch (_) {}
  // Same-origin + same-session windows share localStorage: Settings writes
  // land here live via storage events (hub pushes cover the rest).
  try {
    window.addEventListener('storage', e => {
      if (!e || !e.key) return;
      if (['deck_theme', 'deck_theme_auto', 'deck_theme_day', 'deck_theme_night', 'deck_accent', 'deck_theme_light', 'deck_theme_palette_v1'].includes(e.key)) applyDisplay();
    });
  } catch (_) {}
  function colWidths(key) { try { return JSON.parse(localStorage.getItem('deck-torrent-cols-' + key) || '{}'); } catch (_) { return {}; } }
  function initResizers(table, key) {
    if (!table || table.dataset.resized) return; table.dataset.resized = '1';
    const widths = colWidths(key);
    for (const th of table.querySelectorAll('th[data-col]')) {
      const id = th.dataset.col;
      if (widths[id]) th.style.width = widths[id] + 'px';
      const grip = document.createElement('span'); grip.className = 'col-grip'; grip.title = 'Drag to resize';
      grip.addEventListener('pointerdown', e => {
        e.preventDefault(); grip.setPointerCapture(e.pointerId);
        const startX = e.clientX, startW = th.getBoundingClientRect().width;
        const move = ev => { th.style.width = Math.max(48, Math.round(startW + ev.clientX - startX)) + 'px'; };
        const up = ev => {
          grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up);
          const w = colWidths(key); w[id] = Math.max(48, Math.round(startW + ev.clientX - startX));
          try { localStorage.setItem('deck-torrent-cols-' + key, JSON.stringify(w)); } catch (_) {}
        };
        grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
      });
      th.append(grip);
    }
  }
  // ——— Command palette (Ctrl+K) ———
  const PALETTE = [
    { group: 'Go to', label: 'Search torrents', hint: 'Go to Search', run: () => { showTab('search'); $('query').focus(); $('query').select(); } },
    { group: 'Go to', label: 'Open Downloads', hint: 'Go to Downloads', run: () => showTab('downloads') },
    { group: 'Go to', label: 'Open Library', hint: 'Go to Library', run: () => showTab('library') },
    { group: 'Go to', label: 'Open Storage', hint: 'Go to Storage', run: () => showTab('storage') },
    { group: 'Go to', label: 'Open Sources', hint: 'Go to Sources', run: () => showTab('sources') },
    { group: 'Go to', label: 'Open Connections', hint: 'Go to Connections', run: () => showTab('connections') },
    { group: 'Add', label: 'Add magnet links', hint: 'Paste magnets', run: () => openAdd({}) },
    { group: 'Add', label: 'Add torrent file', hint: 'Pick a .torrent', run: async () => { const r = await call(api.pick(false)); if (!r.cancelled) openAdd({ file: r.path, title: r.path.split(/[\\/]/).pop() }); } },
    { group: 'Client', label: 'Reconnect qBittorrent', hint: 'Retry the client', run: async () => { await call(api.connect('qbit')); await loadConfig(); await refreshSources(true); await refreshDownloads(); notice('qBittorrent reconnected.'); } },
    { group: 'Client', label: 'Refresh downloads', hint: 'Reload the list', run: async () => { showTab('downloads'); await refreshDownloads(); } },
    { group: 'Client', label: 'Refresh sources', hint: 'Reload source list', run: async () => { await refreshSources(true); notice('Sources refreshed.'); } },
    { group: 'View', label: 'Toggle theme', hint: 'Follows Settings · Day / Default', run: () => {
      // Retargeted through the shared channel: Settings owns the theme, so the
      // palette flips the shared setting (day ↔ default) instead of a local one.
      let auto = 'off';
      try { auto = localStorage.getItem('deck_theme_auto') || 'off'; } catch (_) {}
      if (auto !== 'off') { notice('Theme auto (' + auto + ') is on — change it in Settings → Appearance.'); return; }
      const next = sharedLight() ? 'default' : 'day';
      try { localStorage.setItem('deck_theme', next); } catch (_) {}
      applyDisplay();
      notice('Theme: ' + (next === 'day' ? 'Day (light)' : 'Default (dark)') + ' — saved to Settings.');
    } },
    { group: 'View', label: 'Toggle density', hint: 'Comfortable · Compact', run: () => { displayPrefs.density = displayPrefs.density === 'compact' ? 'comfortable' : 'compact'; applyDisplay(); notice('Density: ' + displayPrefs.density + '.'); } },
  ];
  // The More ▾ menu mirrors the Ctrl+K palette so every torrent action is
  // reachable from the header in both places.
  function buildMoreMenu() {
    const menu = $('moreMenu'); if (!menu) return;
    menu.replaceChildren();
    let lastGroup = '';
    for (const a of PALETTE) {
      if (a.group && a.group !== lastGroup) { lastGroup = a.group; menu.append(element('div', a.group, 'menu-group-label')); }
      const b = element('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.title = a.label + ' — ' + a.hint;
      b.append(document.createTextNode(a.label), element('small', a.hint));
      b.addEventListener('click', () => { menu.classList.remove('open'); $('moreBtn').setAttribute('aria-expanded', 'false'); a.run(); });
      menu.append(b);
    }
    menu.append(element('div', 'Tip: Ctrl+K lists every action.', 'menu-hint'));
  }
  buildMoreMenu();
  let paletteIndex = 0;
  function openPalette() {
    paletteIndex = 0; $('paletteInput').value = '';
    renderPalette();
    if (!$('paletteDialog').open) $('paletteDialog').showModal();
    $('paletteInput').focus();
  }
  function paletteMatches() {
    const q = $('paletteInput').value.toLowerCase().trim();
    return PALETTE.filter(a => !q || (a.label + ' ' + a.hint).toLowerCase().includes(q));
  }
  function renderPalette() {
    const items = paletteMatches();
    paletteIndex = Math.max(0, Math.min(paletteIndex, items.length - 1));
    $('paletteList').replaceChildren(...items.map((a, i) => {
      const row = element('div', undefined, 'palette-item' + (i === paletteIndex ? ' active' : ''));
      row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(i === paletteIndex));
      row.append(element('span', a.label), element('small', a.hint));
      row.addEventListener('click', () => { $('paletteDialog').close(); a.run(); });
      return row;
    }));
    if (!items.length) $('paletteList').append(element('p', 'No matching actions.', 'hint'));
  }
  // ——— Keyboard-first: / Enter j/k Space Ctrl+A Ctrl+K ———
  let resultFocusId = null;
  function visibleResultRows() { return [...$('results').querySelectorAll('tr[data-id]')]; }
  function focusResultRow(dir) {
    if (activeTab !== 'search') return;
    const rows = visibleResultRows(); if (!rows.length) return;
    let i = rows.findIndex(r => r.dataset.id === resultFocusId || r.contains(document.activeElement));
    i = i < 0 ? (dir > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + dir));
    resultFocusId = rows[i].dataset.id;
    rows[i].focus({ preventScroll: false }); rows[i].scrollIntoView({ block: 'nearest' });
  }
  function selectVisibleResults() {
    let n = 0;
    for (const box of $('results').querySelectorAll('[data-result-select]:not(:disabled)')) {
      if (selectedResults.size >= 100) { notice('Add up to 100 torrents in one batch.'); break; }
      if (!selectedResults.has(box.dataset.resultSelect)) { selectedResults.add(box.dataset.resultSelect); n++; }
    }
    renderResults(true);
  }
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
    const tag = (e.target.tagName || '').toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag) || e.target.isComposing) { if (e.key === 'Escape') e.target.blur(); return; }
    if ($('paletteDialog').open || document.querySelector('dialog[open]') || !$('slotMenu').hidden) return;
    if (e.key === '/') { e.preventDefault(); showTab('search'); $('query').focus(); $('query').select(); }
    else if (e.key === 'j') { e.preventDefault(); focusResultRow(1); }
    else if (e.key === 'k') { e.preventDefault(); focusResultRow(-1); }
    else if (e.key === ' ' && activeTab === 'search' && document.activeElement?.closest('#results')) {
      e.preventDefault();
      const box = document.activeElement.closest('tr')?.querySelector('[data-result-select]');
      if (box && !box.disabled) box.click();
    }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && activeTab === 'search' && results.length) { e.preventDefault(); selectVisibleResults(); }
  });
  $('paletteInput').addEventListener('input', () => { paletteIndex = 0; renderPalette(); });
  $('paletteInput').addEventListener('keydown', e => {
    const items = paletteMatches();
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(items.length - 1, paletteIndex + 1); renderPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(0, paletteIndex - 1); renderPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); const a = items[paletteIndex]; if (a) { $('paletteDialog').close(); a.run(); } }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); $('paletteDialog').close(); }
  });
  // ——— Offline-first cached searches ———
  let cachedList = [];
  async function checkCachedSearches() {
    try { cachedList = (await call(api.cachedSearches())).searches || []; } catch (_) { cachedList = []; }
    renderCacheBanner();
  }
  function renderCacheBanner() {
    const b = $('cacheBanner'); b.replaceChildren(); b.hidden = true;
    if (!cachedList.length || results.length || job) return;
    const c = cachedList[0];
    b.hidden = false;
    b.append(document.createTextNode('Saved results from ' + deckDateTime(c.at) + ' for “' + c.query + '”. '));
    const show = element('button', 'Show saved results'); show.type = 'button';
    show.addEventListener('click', loadCachedSearch); b.append(show);
    const hide = element('button', 'Dismiss'); hide.type = 'button';
    hide.addEventListener('click', () => { b.hidden = true; }); b.append(hide);
  }
  async function loadCachedSearch() {
    const c = cachedList[0]; if (!c) return;
    results = c.results; lastQuery = c.query; $('query').value = c.query; resultPage = 1;
    try { await call(api.remember({ results: c.results })); } catch (_) {}
    renderResults(true);
    const b = $('cacheBanner'); b.replaceChildren(document.createTextNode('Showing saved results from ' + deckDateTime(c.at) + ' - sources may have fresher results. '));
    const again = element('button', 'Search again'); again.type = 'button';
    again.addEventListener('click', () => { b.hidden = true; startSearch(); });
    const hide = element('button', 'Dismiss'); hide.type = 'button'; hide.addEventListener('click', () => { b.hidden = true; });
    b.append(again, hide); b.hidden = false;
  }
  // ——— Empty states with actions ———
  function renderSearchEmpty() {
    const box = $('searchEmptyExtra'); if (!box) return; box.replaceChildren(); box.hidden = true;
    if ($('searchEmpty').hidden || job) return;
    const add = label => { const b = element('button', label); b.type = 'button'; box.append(b); box.hidden = false; return b; };
    if (!results.length) {
      if (!cfg.enabled?.length) add('Enable sources').addEventListener('click', () => showTab('sources'));
    } else if (!$('results').children.length) {
      add('Clear filters').addEventListener('click', () => $('clearResultFilters').click());
    }
  }
  // ——— Download automation settings ———
  const CAT_TYPES = [['movies', 'Movies'], ['tv', 'TV'], ['anime', 'Anime'], ['music', 'Music'], ['software', 'Software'], ['books', 'Books'], ['other', 'Everything else']];
  function renderAutomation() {
    $('autoCategory').checked = !!cfg.autoCategory; $('autoTags').checked = cfg.autoTags !== false; $('pauseWhilePlaying').checked = !!cfg.pauseWhilePlaying; $('notifySearch').checked = cfg.notifySearch !== false;
    $('categoryMap').replaceChildren(...CAT_TYPES.map(([type, label]) => { const l = element('label', label), input = element('input'); input.dataset.catType = type; input.maxLength = 80; input.value = cfg.categoryMap?.[type] || ''; l.append(input); return l; }));
    syncCategoryMap();
  }
  function syncCategoryMap() { const off = !$('autoCategory').checked; $('categoryMap').setAttribute('aria-disabled', String(off)); for (const input of $('categoryMap').querySelectorAll('input')) input.disabled = off; }
  $('autoCategory').addEventListener('change', syncCategoryMap);
  $('densitySelect').addEventListener('change', () => { displayPrefs.density = $('densitySelect').value; applyDisplay(); });
  $('watchReconnect').addEventListener('change', () => act($('watchReconnect'), async () => { const r = await call(api.save({ watchReconnect: $('watchReconnect').checked })); cfg = { ...cfg, ...r.config }; $('automationStatus').textContent = 'Reconnect watching ' + (cfg.watchReconnect ? 'on.' : 'off.'); }));
  $('resetColumns').addEventListener('click', () => { try { for (const k of ['results', 'library', 'storage']) localStorage.removeItem('deck-torrent-cols-' + k); } catch (_) {} for (const t of document.querySelectorAll('table[data-resized]')) { delete t.dataset.resized; for (const th of t.querySelectorAll('th[data-col]')) th.style.width = ''; } notice('Column widths reset.'); });
  $('automationForm').addEventListener('submit', e => { e.preventDefault(); act($('automationForm').querySelector('[type=submit]'), async () => {
    const categoryMap = Object.fromEntries([...$('categoryMap').querySelectorAll('[data-cat-type]')].map(i => [i.dataset.catType, i.value.trim()]));
    const r = await call(api.save({ autoCategory: $('autoCategory').checked, categoryMap, autoTags: $('autoTags').checked, pauseWhilePlaying: $('pauseWhilePlaying').checked, notifySearch: $('notifySearch').checked }));
    cfg = { ...cfg, ...r.config }; renderAutomation(); $('automationStatus').textContent = 'Automation saved.';
  }); });
  // ——— Resume a search that kept running while the window was closed ———
  async function resumeLastSearch() {
    try {
      const r = await call(api.lastSearch()); if (!r.id || job || results.length) return;
      // A typed query wins over the resume: restoring here would overwrite
      // what the user just typed and search the wrong thing.
      const typed = $('query').value.trim();
      if (typed && typed !== r.query) return;
      const generation = ++searchGeneration; lastQuery = r.query; $('query').value = r.query; job = r.id; results = []; retryResults = []; retryStates = {};
      $('searchEmpty').hidden = true; $('resultSummary').textContent = r.running ? 'Searching…' : 'Loading results…'; $('searchCancel').hidden = !r.running; $('searchSubmit').textContent = r.running ? 'New search' : 'Search';
      poll(generation);
    } catch (_) {}
  }
  document.addEventListener('visibilitychange', () => { clearTimeout(downloadTimer); clearTimeout(addedTimer); if (!document.hidden && activeTab === 'downloads') refreshDownloads(); else if (!document.hidden && activeTab === 'search') refreshAdded(); });
  window.addEventListener('beforeunload', () => { clearTimeout(pollTimer); clearTimeout(downloadTimer); clearTimeout(addedTimer); });
  if (!api) { notice('Open Torrent Browser from the Deck Torrents desktop app.', true); return; }
  nativeTables.results=DeckTables.enhance(document.querySelector('#resultContainer table'),{id:'torrent-results',columns:[
    {id:'name',label:'Name & source',value:r=>r.title,text:r=>r.title+' · '+r.sources.join(', ')},
    {id:'size',label:'Size',value:r=>r.size??null,text:r=>fmtSize(r.size)},
    {id:'peers',label:'Seeds / peers',value:r=>r.seeds??null,text:r=>(r.seeds??'—')+' / '+(r.peers??'—')},
    {id:'actions',label:'Actions',sort:false,hideable:false,export:false}
  ],onSort:()=>{resultPage=1;renderResults(true);},exportRows:()=>resultTableRows});
  nativeTables.library=DeckTables.enhance(document.querySelector('.library-table'),{id:'torrent-library',defaultSort:'added',defaultDir:-1,columns:[
    {id:'name',label:'Name',value:r=>r.name}, {id:'size',label:'Size',value:r=>r.size??null,text:r=>fmtSize(r.size)},
    {id:'added',label:'Added',value:r=>r.lastAdded||r.firstAdded||null,text:r=>r.lastAdded||r.firstAdded?deckDateTime(r.lastAdded||r.firstAdded):'—'},
    {id:'source',label:'Source',value:r=>r.source}, {id:'status',label:'Status',value:r=>r.removedAt?'Removed':stateName(r.status)||'In qBittorrent'},
    {id:'location',label:'Location',value:r=>r.savePath}
  ],onSort:()=>{libraryPage=1;renderLibrary();},exportRows:()=>libraryTableRows});
  nativeTables.storage=DeckTables.enhance(document.querySelector('.storage-table'),{id:'torrent-storage',defaultSort:'ondisk',defaultDir:-1,columns:[
    {id:'select',label:'Select',sort:false,hideable:false,export:false}, {id:'name',label:'Name',value:r=>r.name||r.hash},
    {id:'expected',label:'Expected',value:r=>r.expected??null,text:r=>fmtSize(r.expected)}, {id:'ondisk',label:'On disk',value:r=>r.onDisk,text:r=>fmtSize(r.onDisk)},
    {id:'status',label:'Status',value:r=>r.live?stateName(r.state)||'In qBittorrent':'Removed'}
  ],onSort:()=>{storagePage=1;renderStorage();},exportRows:filteredStorageRows});
  nativeTables.health=DeckTables.enhance(document.querySelector('.health-table'),{id:'torrent-source-health',defaultSort:'rate',columns:[
    {id:'name',label:'Source',value:id=>sourceName(id)}, {id:'rate',label:'Success',value:id=>healthData[id].successRate??null,text:id=>Math.round(healthData[id].successRate*100)+'%'},
    {id:'latency',label:'Avg time',value:id=>healthData[id].avgMs||null,text:id=>healthData[id].avgMs?(healthData[id].avgMs/1000).toFixed(1)+'s':'—'},
    {id:'ok',label:'Last OK',value:id=>healthData[id].lastOk||null,text:id=>healthData[id].lastOk?deckDateTime(healthData[id].lastOk):'Never'},
    {id:'error',label:'Last error',value:id=>healthData[id].lastError||''}
  ],onSort:renderHealth,exportRows:()=>Object.keys(healthData).filter(id=>healthData[id].checks&&(!($('healthFilter').value.trim())||(sourceName(id)+' '+(healthData[id].lastError||'')).toLowerCase().includes($('healthFilter').value.trim().toLowerCase())))});
  const displayChanged=prefs=>{dateDisplayPrefs=DeckDateTime.options(prefs);const top=window.scrollY;renderResults(true);renderDownloads(true);if(activeTab==='library')renderLibrary();if(activeTab==='storage')renderStorage();renderCacheBanner();if($('previewDialog').open)renderPreviewFiles();window.scrollTo({top,behavior:'instant'});};
  api.onDisplaySettings?.(displayChanged);
  api.displaySettings?.().then(displayChanged).catch(()=>{});
  api.onUpdate(data => {
    if (data.helper) { $('helperProgress').textContent = data.helper.message; $('jackettStatus').textContent = data.helper.message; }
    if (data.theme) applyHubTheme(data.theme);
    if (data.message) notice(data.message, false, data.actions);
    if (data.refresh && activeTab === 'downloads') refreshDownloads();
    if (data.reviewAdd) openAdd(data.reviewAdd);
    if (data.resultResolved) { for (const r of results) if (r.id === data.resultResolved.id) Object.assign(r, data.resultResolved); renderResults(); }
    if (data.resultImages) { for (const list of [results, retryResults]) for (const r of list) if (r.id === data.resultImages.id) r.images = data.resultImages.images; renderResults(); }
  });
  (async () => { try { applyDisplay(); await loadConfig(); await refreshSources(true); refreshAdded(); $('query').focus(); refreshHealth(); checkHelper(); await resumeLastSearch(); checkCachedSearches(); } catch (e) { notice(e.message, true); } })();
  (function wireTorrentPasswordFields() {
    const EYE_SHOW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_HIDE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.94 10.94 0 0 1 12 5c6.5 0 10 7 10 7a21.8 21.8 0 0 1-3.17 4.27"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
    const wrapOne = (input) => {
      if (!input || input.tagName !== 'INPUT' || input.type !== 'password' || input.dataset.pwWired === '1') return;
      const p = input.parentElement;
      if (!p || p.classList.contains('dk-pw-wrap')) return;
      input.dataset.pwWired = '1';
      const w = document.createElement('span');
      w.className = 'dk-pw-wrap';
      p.insertBefore(w, input);
      w.appendChild(input);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dk-pw-toggle';
      b.setAttribute('data-no-action-icon', '1');
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', 'Show value');
      b.title = 'Show';
      b.innerHTML = EYE_SHOW;
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        b.setAttribute('aria-pressed', show ? 'true' : 'false');
        b.setAttribute('aria-label', show ? 'Hide value' : 'Show value');
        b.title = show ? 'Hide' : 'Show';
        b.innerHTML = show ? EYE_HIDE : EYE_SHOW;
        try { input.focus({ preventScroll: true }); } catch (_) {}
      });
      w.appendChild(b);
    };
    const scan = (root) => {
      if (!root || !root.querySelectorAll) return;
      if (root.tagName === 'INPUT' && root.type === 'password') { wrapOne(root); return; }
      root.querySelectorAll('input[type="password"]:not([data-pw-wired])').forEach(wrapOne);
    };
    scan(document);
    new MutationObserver((recs) => {
      for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1) scan(n);
    }).observe(document.body, { childList: true, subtree: true });
  })();
window.DeckTorrentContext={selected:()=>selectedTorrent,files:()=>torrentFileData,refresh:()=>refreshFiles()};
})();
