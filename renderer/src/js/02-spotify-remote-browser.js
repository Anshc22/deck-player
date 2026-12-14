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
  let spModal = null, spBrowserList = null, spSearch = null;
  let spConnected = false, spPremium = false, spPoll = null, spTick1s = null;
  let spPlaying = false, spProgress = 0, spDuration = 0, spFetchedAt = 0;
  let spCurTrackId = null, spCurTrackUri = null, spTrackName = '';
  let spAccount = '', spDevice = null, spPlanCheckedAt = 0;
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
    spDevice = device || null;
    const artists = (track.artists || []).map(a => a.name).join(', ');
    spCurTrackId = track.id || null;
    spCurTrackUri = track.uri || null;
    spTrackName = track.name ? (artists ? artists + ' — ' + track.name : track.name) : '';
    if (spTitle) spTitle.textContent = track.name || (spConnected ? 'Nothing playing' : 'Spotify remote');
    if (spArtist) spArtist.textContent = artists;
    const img = track.album && track.album.images && track.album.images.length
      ? (track.album.images[track.album.images.length - 1].url || track.album.images[0].url) : '';
    if (spArt) { if (img) spArt.src = img; else spArt.removeAttribute('src'); }
    if (spPlan) spPaintPlan(device);
    // Now-playing overlay retired: no hover toolbar.
  }
  function spPaintPlan(device) {
    // The signed-in account rides along so a wrong-account sign-in is
    // obvious ("Free account (Bob)"), not a mystery.
    try {
      if (!spPlan) return;
      const dev = device || spDevice;
      if (spPremium) spPlan.textContent = 'Premium' + (dev && dev.name ? ' · ' + dev.name : (spAccount ? ' · ' + spAccount : ''));
      else spPlan.textContent = 'Free account' + (spAccount ? ' (' + spAccount + ')' : '') + ' — API playback needs Premium';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:68', e); }
  }
  // The plan is checked on connect and re-checked (at most once a minute,
  // plus on every explicit play press): a single failed /v1/me used to stick
  // as "Free" until the next reconnect.
  async function spPlanRefresh(force) {
    try {
      if (!spConnected) return spPremium;
      if (!force && Date.now() - spPlanCheckedAt < 60000) return spPremium;
      spPlanCheckedAt = Date.now();
      const me = await spApi('GET', '/v1/me');
      if (me && me.ok && me.data) {
        spAccount = me.data.display_name || me.data.id || '';
        spPremium = me.data.product === 'premium';
        spPaintPlan();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:84', e); }
    return spPremium;
  }
  async function spTick() {
    if (!spConnected) return;
    spPlanRefresh(false);
    try {
      const r = await spApi('GET', '/v1/me/player');
      if (!r.ok && r.status === 401) {
        if (++sp401s >= 2) {
          spConnected = false;
          if (spBar) spBar.style.display = 'none';
          try { if (spPoll) { clearInterval(spPoll); spPoll = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:96', e); }
          errorLine.textContent = 'Spotify session expired — reconnect in Settings.';
          return;
        }
      } else {
        sp401s = 0;
      }
      if (r.status === 204 || !r.data) {
        spPlaying = false;
        spRenderCurrent(null, null);
        spHasTrack = false;
        spApplyBarVisibility();
        return;
      }
      const d = r.data || {};
      spPlaying = !!d.is_playing;
      spProgress = d.progress_ms || 0;
      spDuration = (d.item && d.item.duration_ms) || 0;
      spFetchedAt = Date.now();
      spRenderCurrent(d.item, d.device);
      spHasTrack = !!d.item;
      spApplyBarVisibility();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:116', e); }
  }
  // Spotify menu shows only the action that makes sense right now.
  function updateSpotifyMenu() {
    try {
      const li = document.getElementById('spotifyLoginBtn');
      const lo = document.getElementById('spotifyLogoutBtn');
      if (li) li.style.display = spConnected ? 'none' : '';
      if (lo) lo.style.display = spConnected ? '' : 'none';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:125', e); }
  }
  async function refreshSpotifyPanel() {
    let st = {};
    try { if (window.deck && window.deck.getOAuthStatus) st = await window.deck.getOAuthStatus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:129', e); }
    const was = spConnected;
    spConnected = !!(st && st.spotify);
    if (spConnected && !was) spBarDismissed = false;
    spApplyBarVisibility();
    try { updateSpotifyMenu(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:134', e); }
    if (!spConnected) {
      try { if (spPoll) { clearInterval(spPoll); spPoll = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:136', e); }
      try { if (spTick1s) { clearInterval(spTick1s); spTick1s = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:137', e); }
      return;
    }
    try {
      await spPlanRefresh(true);
    } catch (e) { spPremium = false; }
    await spTick();
    if (!spPoll) {
      try { spPoll = setInterval(spTick, 5000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:145', e); }
    }
    if (!spTick1s) {
      try { spTick1s = setInterval(() => { if (spConnected) spRenderBar(); }, 1000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:148', e); }
    }
    if (!was) errorLine.textContent = spPremium
      ? 'Spotify remote ready — press play or pick a device (🔈).'
      : 'Spotify connected (free plan) — browsing works, full API playback needs Premium.';
  }
  let spBarForced = false;
  let spBarDismissed = false;
  // A connected account with nothing loaded took a full row ("Nothing
  // playing"); the bar appears once Spotify has a track, or when opened.
  let spHasTrack = false;
  function spApplyBarVisibility() {
    try {
      if (!spBar) return;
      try { document.getElementById('nowPlayingOverlay')?.remove(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:159', e2); }
      // Show when connected (live transport) or explicitly forced open;
      // a dismissed bar stays hidden until the next connect/force.
      const show = ((spConnected && spHasTrack) || spBarForced) && !spBarDismissed;
      spBar.style.display = show ? '' : 'none';
      if (show) { try { spRenderBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:164', e); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:165', e); }
  }
  async function spEnsureDevice() {
    try {
      const r = await spApi('GET', '/v1/me/player/devices');
      const devs = (r.data && r.data.devices) || [];
      const active = devs.find(d => d.is_active) || null;
      return { devs, active };
    } catch (e) { return { devs: [], active: null }; }
  }
  // No active device: wake the first available one (transfer + play) instead
  // of 404ing — pressing Play means play. Premium-only; free accounts and a
  // device-less account keep the guidance messages below.
  async function spEnsureActive() {
    try {
      const { devs, active } = await spEnsureDevice();
      if (active || !spPremium || !devs.length) return { devs, active, transferred: false };
      const first = devs[0];
      const r = await spApi('PUT', '/v1/me/player', { device_ids: [first.id], play: true });
      if (r && r.ok) { setTimeout(spTick, 1500); return { devs, active: first, transferred: true }; }
      return { devs, active: null, transferred: false };
    } catch (e) { return { devs: [], active: null, transferred: false }; }
  }
  async function spPlayUri(uris, contextUri) {
    if (!spConnected) { errorLine.textContent = 'Connect Spotify first (Settings → Connect Spotify).'; return false; }
    await spPlanRefresh(true);
    if (!spPremium) { errorLine.textContent = 'API playback needs a Premium account' + (spAccount ? ' (' + spAccount + ')' : '') + ' — the embed slot still plays previews.'; }
    const { active } = await spEnsureActive();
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
    await spPlanRefresh(true);
    if (spPlaying) {
      const r = await spApi('PUT', '/v1/me/player/pause', {});
      if (!r.ok && r.status === 404) errorLine.textContent = 'No active Spotify device — open Spotify anywhere first.';
      else if (!r.ok && r.status === 403) errorLine.textContent = 'That needs Premium on this account' + (spAccount ? ' (' + spAccount + ')' : '') + '.';
      setTimeout(spTick, 1000);
      return;
    }
    const ensured = await spEnsureActive();
    if (ensured.transferred) { errorLine.textContent = 'Playing on ' + ((ensured.active && ensured.active.name) || 'your device') + '.'; return; }
    const r = await spApi('PUT', '/v1/me/player/play', {});
    if (!r.ok && r.status === 404) errorLine.textContent = (ensured.devs && ensured.devs.length)
      ? 'Spotify could not start there — open Spotify on a device and press play once.'
      : 'No active Spotify device — open Spotify on your phone/desktop/web, then press play.';
    else if (!r.ok && r.status === 403) errorLine.textContent = 'That needs Premium on this account' + (spAccount ? ' (' + spAccount + ')' : '') + '.';
    else if (!r.ok) errorLine.textContent = 'Spotify play failed' + (r.status ? ' (' + r.status + ')' : '') + '.';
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
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:239', err); }
  });
  if (spDevicesBtn && spDevicesMenu) {
    spDevicesBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!spConnected) { errorLine.textContent = 'Connect Spotify first.'; return; }
      const { devs } = await spEnsureDevice();
      spDevicesMenu.innerHTML = '';
      if (!devs.length) {
        spDevicesMenu.innerHTML = '<div style="padding:8px 10px;font-size:calc(13px * var(--font-scale, 1) * var(--ui-scale, 1));color:var(--text-dim)">No devices — open Spotify on any device.</div>';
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
    document.addEventListener('click', (e) => {
      if (!spDevicesMenu.contains(e.target) && !spDevicesBtn.contains(e.target)) spDevicesMenu.style.display = 'none';
    });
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
  async function spImportPlaylist(pl, dest) {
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
      if (dest === 'playQueue') {
        if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
          window.DeckPlayQueue.addMany(items.map(t => ({ url: spTrackUrl(t), label: t.name + ' — ' + (t.artists || []).map(a => a.name).join(', ') })));
        }
        errorLine.textContent = 'Added ' + items.length + ' tracks to Media queue.';
        return;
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
            try { toggleFavorite({ url: 'https://open.spotify.com/playlist/' + pl.id, label: 'Spotify · ' + (pl.name || pl.id), kind: 'spotify' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:328', e); }
      errorLine.textContent = 'Imported ' + items.length + ' tracks to Media library + ★ favorites.';
    } catch (e) {
      errorLine.textContent = 'Import failed: ' + String((e && e.message) || e);
    }
  }
  async function spRenderBrowser() {
    if (!spBrowserList) return;
    spBrowserList.innerHTML = '<div style="padding:8px;color:var(--text-dim);font-size:calc(13px * var(--font-scale, 1) * var(--ui-scale, 1))">Loading…</div>';
    if (!spConnected) {
      spBrowserList.innerHTML = '<div style="padding:8px;font-size:calc(13px * var(--font-scale, 1) * var(--ui-scale, 1))">Connect Spotify first: <strong>Settings → Connect Spotify</strong> (needs a Spotify app + Premium for full playback).</div>';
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
          const impBtn = spBtn('Import', 'Add playlist to Media library or Media queue', (e) => {
            if (typeof deckAddManyMenuOpen === 'function') {
              deckAddManyMenuOpen(impBtn, [], {
                libLabel: 'Import to Media library (+ ★)',
                pqLabel: 'Add tracks to Media queue',
                libDoneLabel: 'Imported to Media library',
                pqDoneLabel: 'Added to Media queue',
                onLibrary: () => spImportPlaylist(pl, 'library'),
                onQueue: () => spImportPlaylist(pl, 'playQueue')
              });
            } else spImportPlaylist(pl, 'library');
          });
          spBrowserList.appendChild(spRow(
            pl.images && pl.images.length ? pl.images[pl.images.length - 1].url : '',
            pl.name, 'Playlist · ' + (pl.tracks ? pl.tracks.total + (pl.tracks.total === 1 ? ' track' : ' tracks') : '? tracks'),
            [spBtn('Play', 'Play via API', () => spPlayUri(null, pl.uri)), impBtn]
          ));
        });
        tracks.filter(Boolean).forEach(t => {
          const qBtn = spBtn('＋ Add', 'Add to Media library or Media queue', () => {
            if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(qBtn, spTrackUrl(t), t.name);
            else {
              ytQueue.push({ url: spTrackUrl(t), label: t.name, kind: 'spotify', spUri: spTrackUri(t) });
              saveQueue(); renderQueue();
              errorLine.textContent = 'Queued ' + t.name;
            }
          });
          spBrowserList.appendChild(spRow(
            t.album && t.album.images && t.album.images.length ? t.album.images[t.album.images.length - 1].url : '',
            t.name, (t.artists || []).map(a => a.name).join(', '),
            [spBtn('Play', 'Play via API', () => spPlayUri([spTrackUri(t)], null)), qBtn]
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
        const impBtn = spBtn('Import', 'Add playlist to Media library or Media queue', () => {
          if (typeof deckAddManyMenuOpen === 'function') {
            deckAddManyMenuOpen(impBtn, [], {
              libLabel: 'Import to Media library (+ ★)',
              pqLabel: 'Add tracks to Media queue',
              libDoneLabel: 'Imported to Media library',
              pqDoneLabel: 'Added to Media queue',
              onLibrary: () => spImportPlaylist(pl, 'library'),
              onQueue: () => spImportPlaylist(pl, 'playQueue')
            });
          } else spImportPlaylist(pl, 'library');
        });
        spBrowserList.appendChild(spRow(
          pl.images && pl.images.length ? pl.images[pl.images.length - 1].url : '',
          pl.name, 'Playlist · ' + (pl.tracks ? pl.tracks.total + (pl.tracks.total === 1 ? ' track' : ' tracks') : '? tracks'),
          [spBtn('Play', 'Play via API', () => spPlayUri(null, pl.uri)), impBtn]
        ));
      });
      const nav = document.createElement('div');
      nav.style.cssText = 'display:flex;gap:6px;margin-top:8px';
      nav.appendChild(spBtn('← Prev', 'Previous page', () => { spPlOffset = Math.max(0, spPlOffset - 20); spRenderBrowser(); }));
      nav.appendChild(spBtn('Next →', 'Next page', () => { spPlOffset += 20; spRenderBrowser(); }));
      spBrowserList.appendChild(nav);
    } catch (e) {
      spBrowserList.innerHTML = '<div style="padding:8px">Failed: ' + escHtml(String((e && e.message) || e)) + '</div>';
    }
  }
  function spBrowserInit() {
    if (spModal) return;
    spModal = deckMountTemplate('spModal');
    spBrowserList = document.getElementById('spBrowserList');
    spSearch = document.getElementById('spSearch');
  const spModalClose = document.getElementById('spModalClose');
  if (spModalClose && spModal) spModalClose.addEventListener('click', () => spModal.classList.remove('open'));
  if (spModal) spModal.addEventListener('mousedown', (e) => { if (e.target === spModal) spModal.classList.remove('open'); });
  const spTabP = document.getElementById('spTabPlaylists');
  const spTabL = document.getElementById('spTabLiked');
  if (spTabP) spTabP.addEventListener('click', () => { spBrowseTab = 'playlists'; spRenderBrowser(); });
  if (spTabL) spTabL.addEventListener('click', () => { spBrowseTab = 'liked'; spRenderBrowser(); });
  if (spSearch) spSearch.addEventListener('input', () => { clearTimeout(spSearch._t); spSearch._t = setTimeout(spRenderBrowser, 450); });
  }
  function spOpenBrowser() {
    spBrowserInit();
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
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:453', e); }
    });
  }
  // Capture what's playing on Spotify into Deck's media queue.
  const spToDeckBtn = document.getElementById('spToDeckBtn');
  if (spToDeckBtn && !spToDeckBtn.dataset.wired) {
    spToDeckBtn.dataset.wired = '1';
    spToDeckBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        if (!spCurTrackId) { errorLine.textContent = 'Nothing playing on Spotify.'; return; }
        const url = 'https://open.spotify.com/track/' + spCurTrackId;
        const lbl = 'Spotify · ' + (spTrackName || spCurTrackId).slice(0, 60);
        if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(spToDeckBtn, url, lbl);
        else {
          ytQueue.push({ url, label: lbl, kind: 'spotify' });
          saveQueue();
          renderQueue();
          errorLine.textContent = 'Added Spotify track to Deck queue.';
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:469', err); }
    });
  }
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
      const spClick = (id) => () => { try { const b = document.getElementById(id); if (b) b.click(); else errorLine.textContent = 'Spotify control unavailable.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:516', e); } };
      deckPaletteExtra.push(
        { label: 'Spotify: browse library & playlists…', run: spClick('spBrowserBtn'), hay: 'spotify browse library playlists liked' },
        { label: 'Spotify: queue address-bar link on Spotify…', run: spClick('spQueueBtn'), hay: 'spotify queue track premium device' },
        { label: 'Spotify: capture now-playing to Deck queue', run: spClick('spToDeckBtn'), hay: 'spotify now playing capture deck queue' }
      );
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:523', e); }
  try {
    window.__spApi = spApi;
    window.__spRefresh = refreshSpotifyPanel;
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('02-spotify-remote-browser:527', e); }
  refreshSpotifyPanel();

