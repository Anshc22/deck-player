  // ——— Spotify Web API remote (native transport for your devices) ———
  // Deck does NOT stream audio itself here: it remote-controls Spotify on your
  // phone / desktop / web player and shows real state. Embeds stay for in-slot.
  const spBar = document.getElementById('spBar');
  const spArt = document.getElementById('spArt');
  const spTitle = document.getElementById('spTitle');
  const spArtist = document.getElementById('spArtist');
  const spPrev = document.getElementById('spPrev');
  const spPlay = document.getElementById('spPlay');
  const spNext = document.getElementById('spNext');
  const spSeek = document.getElementById('spSeek');
  const spSeekFill = document.getElementById('spSeekFill');
  const spTime = document.getElementById('spTime');
  const spDevicesBtn = document.getElementById('spDevices');
  const spDevicesMenu = document.getElementById('spDevicesMenu');
  const spBrowserBtn = document.getElementById('spBrowserBtn');
  const spPlan = document.getElementById('spPlan');
  const spModal = document.getElementById('spModal');
  const spBrowserList = document.getElementById('spBrowserList');
  const spSearch = document.getElementById('spSearch');
  let spConnected = false, spPremium = false, spPoll = null, spTick1s = null;
  let spPlaying = false, spProgress = 0, spDuration = 0, spFetchedAt = 0;
  let spCurTrackId = null, spCurTrackUri = null, spTrackName = '';
  let sp401s = 0, spBrowseTab = 'playlists', spPlOffset = 0, spLikedOffset = 0;

  async function spApi(method, apiPath, payload) {
    if (!window.deck || !window.deck.spotifyApi) return { ok: false, error: 'bridge missing — restart Deck' };
    try {
      return await window.deck.spotifyApi(method, apiPath, payload === undefined ? null : payload);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
    }
  }
  function spFmt(ms) {
    const s = Math.max(0, Math.floor((ms || 0) / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function spRenderBar() {
    if (spPlay) spPlay.textContent = spPlaying ? '⏸' : '▶';
    const el = Date.now() - spFetchedAt;
    const pos = spPlaying ? spProgress + el : spProgress;
    if (spSeekFill) spSeekFill.style.width = spDuration ? Math.min(100, (pos / spDuration) * 100) + '%' : '0%';
    if (spTime) spTime.textContent = spDuration ? spFmt(pos) + ' / ' + spFmt(spDuration) : '';
    // Now-playing overlay retired: no hover toolbar.
  }
  function spRenderCurrent(item, device) {
    const track = item || {};
    const artists = (track.artists || []).map(a => a.name).join(', ');
    spCurTrackId = track.id || null;
    spCurTrackUri = track.uri || null;
    spTrackName = track.name ? (artists ? artists + ' — ' + track.name : track.name) : '';
    if (spTitle) spTitle.textContent = track.name || (spConnected ? 'Nothing playing' : 'Spotify remote');
    if (spArtist) spArtist.textContent = artists;
    const img = track.album && track.album.images && track.album.images.length
      ? (track.album.images[track.album.images.length - 1].url || track.album.images[0].url) : '';
    if (spArt) { if (img) spArt.src = img; else spArt.removeAttribute('src'); }
    if (spPlan) {
      spPlan.textContent = spPremium
        ? 'Premium' + (device && device.name ? ' · ' + device.name : '')
        : 'Free account — API playback needs Premium';
    }
    // Now-playing overlay retired: no hover toolbar.
  }
  async function spTick() {
    if (!spConnected) return;
    try {
      const r = await spApi('GET', '/v1/me/player');
      if (!r.ok && r.status === 401) {
        if (++sp401s >= 2) {
          spConnected = false;
          if (spBar) spBar.style.display = 'none';
          try { if (spPoll) { clearInterval(spPoll); spPoll = null; } } catch (e) {}
          errorLine.textContent = 'Spotify session expired — reconnect in Settings.';
          return;
        }
      } else {
        sp401s = 0;
      }
      if (r.status === 204 || !r.data) {
        spPlaying = false;
        spRenderCurrent(null, null);
        spRenderBar();
        return;
      }
      const d = r.data || {};
      spPlaying = !!d.is_playing;
      spProgress = d.progress_ms || 0;
      spDuration = (d.item && d.item.duration_ms) || 0;
      spFetchedAt = Date.now();
      spRenderCurrent(d.item, d.device);
      spRenderBar();
    } catch (e) {}
  }
  // Spotify menu shows only the action that makes sense right now.
  function updateSpotifyMenu() {
    try {
      const li = document.getElementById('spotifyLoginBtn');
      const lo = document.getElementById('spotifyLogoutBtn');
      if (li) li.style.display = spConnected ? 'none' : '';
      if (lo) lo.style.display = spConnected ? '' : 'none';
    } catch (e) {}
  }
  async function refreshSpotifyPanel() {
    let st = {};
    try { if (window.deck && window.deck.getOAuthStatus) st = await window.deck.getOAuthStatus(); } catch (e) {}
    const was = spConnected;
    spConnected = !!(st && st.spotify);
    if (spConnected && !was) spBarDismissed = false;
    spApplyBarVisibility();
    try { updateSpotifyMenu(); } catch (e) {}
    if (!spConnected) {
      try { if (spPoll) { clearInterval(spPoll); spPoll = null; } } catch (e) {}
      try { if (spTick1s) { clearInterval(spTick1s); spTick1s = null; } } catch (e) {}
      return;
    }
    try {
      const me = await spApi('GET', '/v1/me');
      spPremium = !!(me.data && me.data.product === 'premium');
    } catch (e) { spPremium = false; }
    await spTick();
    if (!spPoll) {
      try { spPoll = setInterval(spTick, 5000); } catch (e) {}
    }
    if (!spTick1s) {
      try { spTick1s = setInterval(() => { if (spConnected) spRenderBar(); }, 1000); } catch (e) {}
    }
    if (!was) errorLine.textContent = spPremium
      ? 'Spotify remote ready — press play or pick a device (🔈).'
      : 'Spotify connected (free plan) — browsing works, full API playback needs Premium.';
  }
  let spBarForced = false;
  let spBarDismissed = false;
  function spApplyBarVisibility() {
    // Retired permanently: never show the hover/transport toolbar.
    try {
      if (spBar) spBar.style.display = 'none';
      try { document.getElementById('nowPlayingOverlay')?.remove(); } catch (e2) {}
    } catch (e) {}
  }
  async function spEnsureDevice() {
    try {
      const r = await spApi('GET', '/v1/me/player/devices');
      const devs = (r.data && r.data.devices) || [];
      const active = devs.find(d => d.is_active) || null;
      return { devs, active };
    } catch (e) { return { devs: [], active: null }; }
  }
  async function spPlayUri(uris, contextUri) {
    if (!spConnected) { errorLine.textContent = 'Connect Spotify first (Settings → Connect Spotify).'; return false; }
    if (!spPremium) { errorLine.textContent = 'API playback needs a Premium account — the embed slot still plays previews.'; }
    const { active } = await spEnsureDevice();
    const body = {};
    if (uris) body.uris = uris;
    if (contextUri) body.context_uri = contextUri;
    const r = await spApi('PUT', '/v1/me/player/play', body);
    if (!r.ok && (r.status === 404 || r.status === 403)) {
      errorLine.textContent = !active
        ? 'No active Spotify device — open Spotify on your phone/desktop/web, then press play.'
        : 'Spotify refused playback (' + r.status + ') — Premium + an active device is required.';
      return false;
    }
    if (!r.ok) {
      errorLine.textContent = 'Spotify play failed' + (r.status ? ' (' + r.status + ')' : '') + '.';
      return false;
    }
    setTimeout(spTick, 1200);
    return true;
  }
  if (spPlay) spPlay.addEventListener('click', async () => {
    if (!spConnected) { errorLine.textContent = 'Connect Spotify first (Settings → Connect Spotify).'; return; }
    const r = await spApi(spPlaying ? 'PUT' : 'PUT', spPlaying ? '/v1/me/player/pause' : '/v1/me/player/play', {});
    if (!r.ok && r.status === 404) errorLine.textContent = 'No active Spotify device — open Spotify anywhere first.';
    else if (!r.ok && r.status === 403) errorLine.textContent = 'That needs Premium on this account.';
    setTimeout(spTick, 1000);
  });
  if (spPrev) spPrev.addEventListener('click', async () => { await spApi('POST', '/v1/me/player/previous'); setTimeout(spTick, 1000); });
  if (spNext) spNext.addEventListener('click', async () => { await spApi('POST', '/v1/me/player/next'); setTimeout(spTick, 1000); });
  if (spSeek) spSeek.addEventListener('click', async (e) => {
    if (!spDuration) return;
    try {
      const b = spSeek.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (e.clientX - b.left) / (b.width || 1)));
      await spApi('PUT', '/v1/me/player/seek?position_ms=' + Math.floor(frac * spDuration), {});
      setTimeout(spTick, 800);
    } catch (err) {}
  });
  if (spDevicesBtn && spDevicesMenu) {
    spDevicesBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!spConnected) { errorLine.textContent = 'Connect Spotify first.'; return; }
      const { devs } = await spEnsureDevice();
      spDevicesMenu.innerHTML = '';
      if (!devs.length) {
        spDevicesMenu.innerHTML = '<div style="padding:8px 10px;font-size:13px;color:var(--text-dim)">No devices — open Spotify on any device.</div>';
      }
      devs.forEach(d => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = (d.is_active ? '▶ ' : '') + (d.name || 'Device') + ' · ' + (d.type || '');
        b.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          spDevicesMenu.style.display = 'none';
          const r = await spApi('PUT', '/v1/me/player', { device_ids: [d.id], play: true });
          if (!r.ok) errorLine.textContent = 'Device switch failed (' + (r.status || '?') + ').';
          setTimeout(spTick, 1200);
        });
        spDevicesMenu.appendChild(b);
      });
      const r = spDevicesBtn.getBoundingClientRect();
      spDevicesMenu.style.left = Math.max(8, Math.min(window.innerWidth - 330, r.left - 240)) + 'px';
      spDevicesMenu.style.top = (r.bottom + 6) + 'px';
      spDevicesMenu.style.display = spDevicesMenu.style.display === 'none' ? 'block' : 'none';
    });
    document.addEventListener('click', () => { spDevicesMenu.style.display = 'none'; });
  }
  // ——— Spotify browser (playlists / liked / search) ———
  function spRow(img, title, sub, buttons) {
    const row = document.createElement('div');
    row.className = 'sp-row';
    const im = document.createElement('img');
    im.alt = '';
    if (img) im.src = img;
    const meta = document.createElement('div');
    meta.className = 'sp-row-meta';
    meta.textContent = title;
    const s = document.createElement('div');
    s.className = 'sp-row-sub';
    s.textContent = sub || '';
    const wrap = document.createElement('div');
    wrap.appendChild(meta); wrap.appendChild(s);
    wrap.style.flex = '1'; wrap.style.minWidth = '0';
    row.appendChild(im); row.appendChild(wrap);
    (buttons || []).forEach(b => row.appendChild(b));
    return row;
  }
  function spBtn(label, title, fn) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.title = title || label;
    b.addEventListener('click', fn);
    return b;
  }
  function spTrackUrl(t) {
    return t && t.id ? 'https://open.spotify.com/track/' + t.id : '';
  }
  function spTrackUri(t) {
    return t && t.uri ? t.uri : (t && t.id ? 'spotify:track:' + t.id : '');
  }
  async function spImportPlaylist(pl) {
    if (!pl || !pl.id) return;
    errorLine.textContent = 'Importing ' + (pl.name || 'playlist') + '…';
    try {
      const items = [];
      let url = '/v1/playlists/' + encodeURIComponent(pl.id) + '/tracks?limit=100&fields=items(track(id,name,uri,artists(name))),next,total';
      let guard = 0;
      while (url && guard < 4 && items.length < 200) {
        const r = await spApi('GET', url);
        if (!r.ok || !r.data) break;
        (r.data.items || []).forEach(it => { if (it && it.track && it.track.id) items.push(it.track); });
        url = r.data.next ? r.data.next.replace('https://api.spotify.com', '') : null;
        guard++;
      }
      items.forEach(t => {
        ytQueue.push({
          url: spTrackUrl(t),
          label: t.name + ' — ' + (t.artists || []).map(a => a.name).join(', '),
          kind: 'spotify',
          spUri: spTrackUri(t)
        });
      });
      saveQueue(); renderQueue();
      document.body.classList.remove('queue-hidden');
      try { toggleFavorite({ url: 'https://open.spotify.com/playlist/' + pl.id, label: 'Spotify · ' + (pl.name || pl.id), kind: 'spotify' }); } catch (e) {}
      errorLine.textContent = 'Imported ' + items.length + ' tracks to queue + ★ favorites.';
    } catch (e) {
      errorLine.textContent = 'Import failed: ' + String((e && e.message) || e);
    }
  }
  async function spRenderBrowser() {
    if (!spBrowserList) return;
    spBrowserList.innerHTML = '<div style="padding:8px;color:var(--text-dim);font-size:13px">Loading…</div>';
    if (!spConnected) {
      spBrowserList.innerHTML = '<div style="padding:8px;font-size:13px">Connect Spotify first: <strong>Settings → Connect Spotify</strong> (needs a Spotify app + Premium for full playback).</div>';
      return;
    }
    try {
      const q = spSearch && spSearch.value.trim();
      if (q) {
        const r = await spApi('GET', '/v1/search?q=' + encodeURIComponent(q) + '&type=track,playlist&limit=20');
        spBrowserList.innerHTML = '';
        const tracks = (r.data && r.data.tracks && r.data.tracks.items) || [];
        const pls = (r.data && r.data.playlists && r.data.playlists.items) || [];
        if (!tracks.length && !pls.length) spBrowserList.innerHTML = '<div style="padding:8px;color:var(--text-dim)">No results.</div>';
        pls.filter(Boolean).forEach(pl => {
          spBrowserList.appendChild(spRow(
            pl.images && pl.images.length ? pl.images[pl.images.length - 1].url : '',
            pl.name, 'Playlist · ' + (pl.tracks ? pl.tracks.total : '?') + ' tracks',
            [spBtn('Play', 'Play via API', () => spPlayUri(null, pl.uri)),
             spBtn('Import', 'Queue + favorite', () => spImportPlaylist(pl))]
          ));
        });
        tracks.filter(Boolean).forEach(t => {
          spBrowserList.appendChild(spRow(
            t.album && t.album.images && t.album.images.length ? t.album.images[t.album.images.length - 1].url : '',
            t.name, (t.artists || []).map(a => a.name).join(', '),
            [spBtn('Play', 'Play via API', () => spPlayUri([spTrackUri(t)], null)),
             spBtn('＋Q', 'Enqueue', () => {
               ytQueue.push({ url: spTrackUrl(t), label: t.name, kind: 'spotify', spUri: spTrackUri(t) });
               saveQueue(); renderQueue();
               errorLine.textContent = 'Queued ' + t.name;
             })]
          ));
        });
        return;
      }
      if (spBrowseTab === 'liked') {
        const r = await spApi('GET', '/v1/me/tracks?limit=20&offset=' + spLikedOffset);
        spBrowserList.innerHTML = '';
        ((r.data && r.data.items) || []).forEach(it => {
          const t = it && it.track;
          if (!t) return;
          spBrowserList.appendChild(spRow(
            t.album && t.album.images && t.album.images.length ? t.album.images[t.album.images.length - 1].url : '',
            t.name, (t.artists || []).map(a => a.name).join(', '),
            [spBtn('Play', 'Play via API', () => spPlayUri([spTrackUri(t)], null))]
          ));
        });
        const nav = document.createElement('div');
        nav.style.cssText = 'display:flex;gap:6px;margin-top:8px';
        nav.appendChild(spBtn('← Prev', 'Previous page', () => { spLikedOffset = Math.max(0, spLikedOffset - 20); spRenderBrowser(); }));
        nav.appendChild(spBtn('Next →', 'Next page', () => { spLikedOffset += 20; spRenderBrowser(); }));
        spBrowserList.appendChild(nav);
        return;
      }
      const r = await spApi('GET', '/v1/me/playlists?limit=20&offset=' + spPlOffset);
      spBrowserList.innerHTML = '';
      ((r.data && r.data.items) || []).forEach(pl => {
        if (!pl) return;
        spBrowserList.appendChild(spRow(
          pl.images && pl.images.length ? pl.images[pl.images.length - 1].url : '',
          pl.name, 'Playlist · ' + (pl.tracks ? pl.tracks.total : '?') + ' tracks',
          [spBtn('Play', 'Play via API', () => spPlayUri(null, pl.uri)),
           spBtn('Import', 'Queue + favorite', () => spImportPlaylist(pl))]
        ));
      });
      const nav = document.createElement('div');
      nav.style.cssText = 'display:flex;gap:6px;margin-top:8px';
      nav.appendChild(spBtn('← Prev', 'Previous page', () => { spPlOffset = Math.max(0, spPlOffset - 20); spRenderBrowser(); }));
      nav.appendChild(spBtn('Next →', 'Next page', () => { spPlOffset += 20; spRenderBrowser(); }));
      spBrowserList.appendChild(nav);
    } catch (e) {
      spBrowserList.innerHTML = '<div style="padding:8px">Failed: ' + String((e && e.message) || e) + '</div>';
    }
  }
  function spOpenBrowser() {
    if (!spModal) return;
    spModal.classList.add('open');
    spRenderBrowser();
  }
  if (spBrowserBtn) spBrowserBtn.addEventListener('click', () => {
    if (!spConnected) errorLine.textContent = 'Connect Spotify first (Settings → Connect Spotify).';
    spBarDismissed = false;
    spApplyBarVisibility();
    spOpenBrowser();
  });
  const spBarClose = document.getElementById('spBarClose');
  if (spBarClose) spBarClose.addEventListener('click', () => {
    spBarDismissed = true;
    spApplyBarVisibility();
  });
  // Queue a Spotify track link on Spotify (needs Premium + active device).
  const spQueueBtn = document.getElementById('spQueueBtn');
  if (spQueueBtn && !spQueueBtn.dataset.wired) {
    spQueueBtn.dataset.wired = '1';
    spQueueBtn.addEventListener('click', async () => {
      try {
        const raw = (input && input.value.trim()) || '';
        const m = raw.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{10,})/);
        if (!m) { errorLine.textContent = 'Paste a Spotify track link first, then +Q Spotify.'; return; }
        errorLine.textContent = 'Queueing on Spotify…';
        const r = await spApi('POST', '/v1/me/player/queue?uri=' + encodeURIComponent('spotify:track:' + m[1]));
        errorLine.textContent = (r && (r.ok || r.status === 204)) ? 'Queued on Spotify ✓.' : ('Queue failed: ' + ((r && (r.error || r.status)) || '?') + ' (Premium + active device needed).');
      } catch (e) {}
    });
  }
  // Capture what's playing on Spotify into Deck's media queue.
  const spToDeckBtn = document.getElementById('spToDeckBtn');
  if (spToDeckBtn && !spToDeckBtn.dataset.wired) {
    spToDeckBtn.dataset.wired = '1';
    spToDeckBtn.addEventListener('click', () => {
      try {
        if (!spCurTrackId) { errorLine.textContent = 'Nothing playing on Spotify.'; return; }
        const url = 'https://open.spotify.com/track/' + spCurTrackId;
        ytQueue.push({ url, label: 'Spotify · ' + (spTrackName || spCurTrackId).slice(0, 60), kind: 'spotify' });
        saveQueue();
        renderQueue();
        document.body.classList.remove('queue-hidden');
        errorLine.textContent = 'Added Spotify track to Deck queue.';
      } catch (e) {}
    });
  }
  const spModalClose = document.getElementById('spModalClose');
  if (spModalClose && spModal) spModalClose.addEventListener('click', () => spModal.classList.remove('open'));
  if (spModal) spModal.addEventListener('mousedown', (e) => { if (e.target === spModal) spModal.classList.remove('open'); });
  const spTabP = document.getElementById('spTabPlaylists');
  const spTabL = document.getElementById('spTabLiked');
  if (spTabP) spTabP.addEventListener('click', () => { spBrowseTab = 'playlists'; spRenderBrowser(); });
  if (spTabL) spTabL.addEventListener('click', () => { spBrowseTab = 'liked'; spRenderBrowser(); });
  if (spSearch) spSearch.addEventListener('input', () => { clearTimeout(spSearch._t); spSearch._t = setTimeout(spRenderBrowser, 450); });
  // Queue: spotify items play the embed in-slot + fire API playback when able.
  const __playQueueIndexSp = playQueueIndex;
  playQueueIndex = function(idx) {
    const item = ytQueue[idx];
    if (item && (item.kind === 'spotify' || /spotify\.com/i.test(item.url || ''))) {
      ytQueueIndex = idx;
      loadUrl(item.url, activeSlot);
      renderQueue();
      if (item.spUri) spPlayUri([item.spUri], null);
      return;
    }
    __playQueueIndexSp(idx);
  };
  // addToQueue: accept spotify tracks too (containers load as embeds).
  const __addToQueue = addToQueue;
  addToQueue = function(url) {
    const parsed = parseUrl(url);
    if (parsed && parsed.kind === 'spotify') {
      const spUri = parsed.type === 'track' ? 'spotify:track:' + parsed.id : null;
      ytQueue.push({ url, label: parsed.label, kind: 'spotify', spUri });
      saveQueue();
      renderQueue();
      document.body.classList.remove('queue-hidden');
      return;
    }
    __addToQueue(url);
  };
  // More menu + palette + tips.
  const spRemoteBtn = document.getElementById('spRemoteToggle');
  if (spRemoteBtn) {
    spRemoteBtn.addEventListener('click', () => {
      spBarForced = !spBarForced;
      if (spBarForced) spBarDismissed = false;
      spApplyBarVisibility();
      spRemoteBtn.classList.toggle('active', spBarForced);
      if (spConnected) refreshSpotifyPanel();
      else errorLine.textContent = 'Spotify remote bar shown — connect in Settings for live controls.';
    });
    tip(spRemoteBtn, 'Spotify remote transport bar');
  }
  // The bar is retired (hidden), but its actions survive here for keyboard users.
  try {
    if (typeof deckPaletteExtra !== 'undefined' && deckPaletteExtra && !deckPaletteExtra.__sp) {
      deckPaletteExtra.__sp = true;
      const spClick = (id) => () => { try { const b = document.getElementById(id); if (b) b.click(); else errorLine.textContent = 'Spotify control unavailable.'; } catch (e) {} };
      deckPaletteExtra.push(
        { label: 'Spotify: browse library & playlists…', run: spClick('spBrowserBtn'), hay: 'spotify browse library playlists liked' },
        { label: 'Spotify: queue address-bar link on Spotify…', run: spClick('spQueueBtn'), hay: 'spotify queue track premium device' },
        { label: 'Spotify: capture now-playing to Deck queue', run: spClick('spToDeckBtn'), hay: 'spotify now playing capture deck queue' }
      );
    }
  } catch (e) {}
  try {
    window.__spApi = spApi;
    window.__spRefresh = refreshSpotifyPanel;
  } catch (e) {}
  refreshSpotifyPanel();

