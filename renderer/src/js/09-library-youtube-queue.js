  // ——— Collapsible library ———
  const libraryEl = document.getElementById('library');
  const libraryToggle = document.getElementById('libraryToggle');
  let libraryCollapsed = !!appSettings.libraryCollapsed;
  function applyLibraryCollapse() {
    if (!libraryEl) return;
    libraryEl.classList.toggle('collapsed', libraryCollapsed);
    if (libraryToggle) {
      libraryToggle.textContent = libraryCollapsed ? 'Show drawer' : 'Hide drawer';
      libraryToggle.title = libraryCollapsed ? 'Show the saved collections drawer' : 'Hide the saved collections drawer';
      libraryToggle.setAttribute('aria-expanded', String(!libraryCollapsed));
    }
  }
  applyLibraryCollapse();
  if (libraryToggle) {
    libraryToggle.addEventListener('click', () => {
      libraryCollapsed = !libraryCollapsed;
      applyLibraryCollapse();
      if (window.deck && window.deck.setSettings) window.deck.setSettings({ libraryCollapsed });
      appSettings.libraryCollapsed = libraryCollapsed;
      if (!libraryCollapsed && libraryEl && typeof libraryEl.scrollIntoView === 'function') {
        requestAnimationFrame(() => {
          try { libraryEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
        });
      }
    });
  }

  // Focus dim instead of hide
  function loadedSlotCount() {
    try { return slots.filter(s => !!s).length; } catch (e) { return 0; }
  }
  applyFocusMode = function() {
    // Focus dims the other slots in a multi-slot layout as long as at least
    // one slot is occupied (other slots may be empty).
    const n = loadedSlotCount();
    const gridN = typeof layoutCount === 'number' ? layoutCount : frames.length;
    if (focusMode && (n < 1 || gridN < 2)) {
      focusMode = false;
      try {
        errorLine.textContent = n < 1
          ? 'Focus needs at least 1 loaded slot — nothing is playing yet.'
          : 'Focus needs 2+ slots in the grid.';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:30', e); }
    }
    playersEl.classList.remove('focus-mode');
    playersEl.classList.toggle('focus-dim', focusMode);
    frames.forEach((f, i) => f.classList.toggle('focus-main', focusMode && i === activeSlot));
    focusToggle.classList.toggle('active', focusMode);
    document.querySelectorAll('.focus-btn').forEach(b => {
      const i = +b.getAttribute('data-slot');
      b.classList.toggle('active', focusMode && i === activeSlot);
    });
    try { if (typeof focusNa === 'function') focusNa(); } catch (_) {}
  };

  document.querySelectorAll('.restart-slot').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = +btn.getAttribute('data-slot');
      if (!slots[i]) return;
      // Live restart refreshes the player at the current DVR position.
      // Kick VODs also reload at the last watched position.
      if (!deckRestartPreservesPosition(i)) {
        try { clearResume(slots[i].url); if (slots[i].parsed) delete slots[i].parsed._resumeStart; } catch (err) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:50', err); }
      }
      renderSlot(i);
      setHealth(i, 'warn');
    });
  });

  document.querySelectorAll('.vol-slider').forEach(sl => {
    sl.addEventListener('input', () => {
      const i = +sl.getAttribute('data-slot');
      const v = parseInt(sl.value, 10);
      const label = sl.parentElement && sl.parentElement.querySelector('.vol-val');
      if (label) label.textContent = String(v);
      if (slots[i]) {
        slots[i].volume = v;
        // Keep every volume layer in step with this slider. Otherwise a later
        // playback-defaults refresh re-applies the old slot-mixer or restore
        // value (YouTube embeds were locked at the previous level).
        try { if (typeof deckSaveSlotAudio === 'function') deckSaveSlotAudio(i, { vol: v }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:64', e); }
        try { if (slots[i]._playbackSession) slots[i]._playbackSession.volume = v; } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:64b', e); }
      }
      try { deckVolMemSave(i, v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:64', e); }
      const wbv = screens[i] && screens[i].querySelector('webview');
      if (wbv && slots[i]) {
        try { if (wbv.isConnected && typeof wbv.setAudioMuted === 'function') wbv.setAudioMuted(v === 0); } catch (err) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:68', err); }
        try { if (wbv.isConnected && typeof wbv.send === 'function') wbv.send('deck-website-volume', { volume: v / 100 }); } catch (_) {}
        slots[i].muted = (v === 0);
        updateSlotChrome();
        return;
      }
      const mediaEl = screens[i] && screens[i].querySelector('video, audio');
      if (mediaEl && slots[i]) {
        // Native media (local files, LAN streams, direct URLs, podcasts, Kick/Twitch HLS): real gain control.
        deckSetSlotVol(i, v);
        return;
      }
      const iframe = screens[i] && screens[i].querySelector('iframe');
      if (!iframe) return;
      try {
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [v] }), '*');
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: v === 0 ? 'mute' : 'unMute', args: [] }), '*');
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:85', err); }
    });
  });

  const PRESETS_KEY = 'deck_layout_presets_v1';
  let presets = [];
  try { const s = localStorage.getItem(PRESETS_KEY); if (s) presets = JSON.parse(s); } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:91', e); }
  const presetRow = document.getElementById('presetRow');
  const presetsBtn = document.getElementById('presetsBtn');
  const pendingSpotifyFull = {};
  // Preset/crash restores stash per-slot flags here; loadUrl consumes them.
  const pendingSlotFlagsMap = {};
  // Memory guard: past a RAM threshold, degrade background slots (480p cap
  // first, pause as last resort) so the app survives instead of crashing.
  function deckRamMB() {
    try {
      if (performance && performance.memory && performance.memory.usedJSHeapSize) {
        return Math.round(performance.memory.usedJSHeapSize / 1048576);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:104', e); }
    return 0;
  }
  function deckRamLimitMB() {
    try {
      const v = parseInt(localStorage.getItem('deck_ram_limit_mb'), 10);
      if (isFinite(v) && v >= 512) return v;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:111', e); }
    return 2048;
  }
  setInterval(() => {
    try {
      const used = deckRamMB();
      if (!used) return;
      const limit = deckRamLimitMB();
      if (used < limit) return;
      const cands = (typeof deckPoolCandidates === 'function') ? deckPoolCandidates(activeSlot) : [];
      if (cands.length) {
        try { if (deckDegradeSlot(cands[0], 'pool')) errorLine.textContent = 'Memory guard: capped a background slot at 480p (' + used + ' MB used).'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:122', e); }
        return;
      }
      try {
        const victim = (typeof pickBandwidthVictim === 'function') ? pickBandwidthVictim(activeSlot) : -1;
        if (victim >= 0) pauseSlotForBandwidth(victim);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:128', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:129', e); }
  }, 30000);
  async function savePreset() {
    const name = await askText('Save layout preset', 'layout ' + (presets.length + 1));
    if (!name) return;
    const snapshot = {
      name: name.trim(),
      layoutCount,
      ws: deckWorkspaceState(),
      slots: slots.map(deckSessionSlot)
    };
    presets = presets.filter(p => p.name !== snapshot.name).concat([snapshot]).slice(-12);
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:141', e); }
    renderPresets();
  }
  function loadPreset(pr) {
    deckSessionUserEdit();
    return deckSessionRestore(pr);
  }
  function renderPresets() {
    if (!presetRow) return;
    presetRow.innerHTML = '';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button'; saveBtn.className = 'library-toggle'; saveBtn.textContent = 'Save current';
    saveBtn.addEventListener('click', savePreset);
    presetRow.appendChild(saveBtn);
    presets.forEach(pr => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'library-toggle'; b.textContent = pr.name;
      b.addEventListener('click', () => loadPreset(pr));
      b.addEventListener('contextmenu', async (e) => {
        e.preventDefault();
        if (await deckConfirm('Delete preset “' + pr.name + '”?', 'The saved layout preset is removed.', 'Delete')) {
          presets = presets.filter(x => x.name !== pr.name);
          try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:163', e); }
          renderPresets();
        }
      });
      presetRow.appendChild(b);
    });
  }
  if (presetsBtn) presetsBtn.addEventListener('click', () => {
    if (!presetRow) return;
    const open = presetRow.style.display !== 'none';
    presetRow.style.display = open ? 'none' : 'flex';
    if (!open) renderPresets();
  });

  const NOTES_KEY = 'deck_channel_notes_v1';
  let channelNotes = {};
  try { const s = localStorage.getItem(NOTES_KEY); if (s) channelNotes = JSON.parse(s); } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:179', e); }
  function getNote(url) { return channelNotes[url] || ''; }
  function setNote(url, note) {
    if (!note) delete channelNotes[url]; else channelNotes[url] = note;
    try { localStorage.setItem(NOTES_KEY, JSON.stringify(channelNotes)); } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:183', e); }
    // #tags inside a note become structured favorite tags (Alt+click a chip,
    // type "great #chess #fun"). Saved on the favorite for filtering.
    try {
      const tags = String(note || '').split(/\s+/).filter(w => w.charAt(0) === '#' && w.length > 1)
        .map(w => w.slice(1).toLowerCase().replace(/[^a-z0-9_-]/g, '')).filter(Boolean)
        .filter((v, i, a) => a.indexOf(v) === i).slice(0, 8);
      let touched = false;
      (favorites || []).forEach(f => { if (f.url === url) { f.tags = tags; touched = true; } });
      if (touched) { saveFavorites(); try { deckFavTagsChanged(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:192', e); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:193', e); }
  }
  function itemMatches(item) {
    if (!libraryQuery) return true;
    const n = getNote(item.url);
    return (item.label || '').toLowerCase().includes(libraryQuery) ||
      (item.url || '').toLowerCase().includes(libraryQuery) ||
      n.toLowerCase().includes(libraryQuery);
  }
  const _rf = renderFavorites;
  renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
    favReel.style.display = 'block';
    let list = favorites.filter(itemMatches);
    // A–Z by name (live status shows on each chip via its LIVE/OFF badge).
    list.sort((a, b) => String(a.label || a.url || '').localeCompare(String(b.label || b.url || ''), undefined, { sensitivity: 'base' }));
    favChips.innerHTML = '';
    const favEmpty = document.getElementById('favEmpty');
    if (!list.length) {
      if (favEmpty) { favEmpty.style.display = 'block'; favEmpty.replaceChildren(duEmpty('☆', favorites.length ? 'No favorites match your search.' : 'No favorites yet — star a stream to keep it here.', favorites.length ? 'Clear search' : 'Star current', () => { if (favorites.length) { const search = document.getElementById('librarySearch'); search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true })); } else document.getElementById('favAddBtn')?.click(); })); }
      return;
    }
    if (favEmpty) favEmpty.style.display = 'none';
    list.forEach(item => {
      const chip = document.createElement('div');
      chip.setAttribute('role', 'button'); chip.tabIndex = 0; chip.className = 'chip'; chip.draggable = true;
      const note = getNote(item.url);
      chip.innerHTML = badgeHtml(item.url)+'<span class="dot" style="background:'+kindColor(item.kind)+'"></span><span class="label"></span><button type="button" class="remove" aria-label="Remove favorite">×</button>';
      chip.querySelector('.label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, item.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:221', e); }
        return item.label;
      })() + (note ? ' · ' + note : '');
      chip.title = (note ? note + ' — ' : '') + 'Alt+click to edit note';
      chip.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === chip) { e.preventDefault(); chip.click(); }
      });
      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-deck-fav', item.url);
        e.dataTransfer.effectAllowed = 'copy';
      });
      chip.addEventListener('click', async (e) => {
        if (e.target.classList.contains('remove')) return;
        if (e.altKey) {
          const n = await askText('Note for ' + item.label, getNote(item.url));
          if (n !== null) { setNote(item.url, n.trim()); renderFavorites(); }
          return;
        }
        input.value = item.url;
        loadUrl(item.url, e.shiftKey ? Math.min(activeSlot+1, layoutCount-1) : activeSlot);
      });
      chip.querySelector('.remove').addEventListener('click', (e) => {
        e.stopPropagation();
        favorites = favorites.filter(f => f.url !== item.url);
        saveFavorites(); renderFavorites(); renderChips();
      });
      favChips.appendChild(chip);
    });
  };

  deckHook('loadUrl', '09-library-youtube-queue-__loadUrl', function(next, args) { const __loadUrl = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
    if (!deckSessionRequestCurrent(arguments[2])) return;
    __loadUrl(raw, targetSlot, arguments[2]);
    persistLayoutCrash();
    try {
      const slot = (typeof targetSlot === 'number') ? Math.min(targetSlot, MAX_SLOTS - 1) : activeSlot;
      let parsed = null;
      try { parsed = parseUrl(raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:256', e); }
      if (parsed) deckVolMemApply(slot, parsed);
      try { deckSlotMetaApply(slot, slots[slot]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:258', e); }
      try { deckPaintSlotLabels(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:259', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:260', e); }
    try {
      const cache = JSON.parse(localStorage.getItem('deck_embed_cache_v1') || '{}');
      const parsed = parseUrl(raw);
      if (parsed) {
        cache[raw] = { parsed, ts: Date.now() };
        localStorage.setItem('deck_embed_cache_v1', JSON.stringify(cache));
      }
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:268', e); }
    if (window.deck && window.deck.setProgress) {
      const n = slots.filter((s,i) => s && i < layoutCount).length;
      window.deck.setProgress(n === 0 ? -1 : n / Math.max(layoutCount, 1));
    }
  }).apply(this, args); }, { order: deckWrapperOrder() });

  async function refreshLiveBadgesBatchedCore() {
    const favoritesBefore=deckLivePaintKey(favorites),recentBefore=deckLivePaintKey(recent);
    // Test/diagnostics seam: URLs this poll cycle re-checked (favorites + slots).
    let favPolled = [];
    if (favorites.length) {
    const twitchLogins = [];
    const others = [];
    favorites.forEach(f => {
      if(!deckLiveShouldCheck(f.url))return;
      const parsed = parseUrl(f.url);
      if (parsed && parsed.kind === 'twitch' && parsed.channel) twitchLogins.push({ item: f, login: parsed.channel.toLowerCase() });
      else others.push(f);
    });
    if (twitchLogins.length && deckTwitchReads() && window.deck && window.deck.fetchJson) {
      for (let i = 0; i < twitchLogins.length; i += 20) {
        const chunk = twitchLogins.slice(i, i + 20);
        const q = chunk.map(c => 'user_login=' + encodeURIComponent(c.login)).join('&');
        try {
          const res = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?' + q);
          // A failed request (offline, timeout) says nothing: keep the last
          // answer. Marking everyone OFF made every live favorite "go live"
          // again on reconnect — a burst of repeat notifications.
          if (!(res && res.ok && res.data && Array.isArray(res.data.data))) {chunk.forEach(c=>deckLiveRecorded(c.item.url,false));continue;}
          const liveSet = new Set();
          res.data.data.forEach(s => {
            if (s.user_login) liveSet.add(String(s.user_login).toLowerCase());
          });
          chunk.forEach(c => {
            const stream=res.data.data.find(s=>String(s.user_login||'').toLowerCase()===c.login);
            liveStatus[c.item.url]=liveSet.has(c.login)?'on':'off';
            if(stream){deckLiveMetaStore(c.item.url,{viewers:stream.viewer_count||0,game:stream.game_name||''});if(stream.started_at)deckLiveStartNote(c.item.url,stream.started_at);}
            deckTrackLive(c.item.url,liveStatus[c.item.url],c.item.label||c.login);deckLiveRecorded(c.item.url,true);
          });
        } catch(e) {
          // Same rule as the `continue` above: a failed request says nothing.
          // Flipping the whole chunk to "unknown" dropped every live Twitch
          // favorite out of Live only and collapsed the Favorites reel.
          chunk.forEach(c => {
            const st = liveStatus[c.item.url];
            if (st !== 'on' && st !== 'off') liveStatus[c.item.url] = 'unk';
            deckLiveRecorded(c.item.url,false);
          });
        }
      }
      twitchLogins.forEach(c => favPolled.push(c.item.url));
    }
    // Bounded concurrency + the OFF/error backoff cache, exactly as the
    // unbatched poll does: firing every YouTube channel page (1-2 MB) at once
    // gets throttled into 429s, which reads as "unknown" and drops live
    // channels out of Live only. Twitch stays a single batched call above.
    const queue = others.slice();
    const favWorkers = [];
    for (let w = 0; w < 4; w++) {
      favWorkers.push((async () => {
        while (queue.length) {
          const f = queue.shift();
          try {
            if (!deckLiveShouldCheck(f.url)) continue;
            await checkLive(f);
            deckLiveRecorded(f.url, true);
          } catch (e) { deckLiveRecorded(f.url, false); }
          favPolled.push(f.url);
        }
      })());
    }
    await Promise.all(favWorkers);
    }
    // Loaded slots are otherwise checked once at load — a channel pasted
    // straight into a slot (not a favorite) would keep a stale OFF badge
    // after going live. Re-check them here, gated by the same OFF/error
    // cache so YouTube isn't re-scraped every poll.
    try {
      const seenSlot = {};
      try { favorites.forEach(f => { seenSlot[f.url] = 1; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:313', e); }
      const slotItems = [];
      const slotCount = (typeof layoutCount === 'number') ? layoutCount : 0;
      for (let si = 0; si < slotCount; si++) {
        let u = null;
        try { u = slots[si] && slots[si].url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:318', e); }
        if (!u || seenSlot[u]) continue;
        seenSlot[u] = 1;
        let p = null;
        try { p = parseUrl(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:322', e); }
        if (p && (p.kind === 'youtube-channel' || p.kind === 'youtube' || p.kind === 'twitch' || p.kind === 'kick')) slotItems.push({ url: u });
      }
      const slotBefore = {};
      slotItems.forEach(s => { slotBefore[s.url] = liveStatus[s.url]; });
      const slotQueue = slotItems.filter(s => { try { return deckLiveShouldCheck(s.url); } catch (e) { return true; } });
      const slotChecked = slotQueue.map(s => s.url);
      const slotWorkers = [];
      for (let w = 0; w < 4; w++) {
        slotWorkers.push((async () => {
          while (slotQueue.length) {
            const s = slotQueue.shift();
            try { await checkLive(s); deckLiveRecorded(s.url, true); }
            catch (e) { try { deckLiveRecorded(s.url, false); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:335', e2); } }
          }
        })());
      }
      await Promise.all(slotWorkers);
      // Test/diagnostics seam: which URLs this poll cycle actually re-checked.
      try { window.__deckLastPoll = { at: Date.now(), urls: favPolled.concat(slotChecked) }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:341', e); }
      let slotFlippedLive = false;
      slotItems.forEach(s => { if (slotBefore[s.url] !== 'on' && liveStatus[s.url] === 'on') slotFlippedLive = true; });
      try { if(recentBefore!==deckLivePaintKey(recent))deckLivePaint(2); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:344', e); }
      try { if (typeof updateSlotChrome === 'function') updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:345', e); }
      try { if (typeof updateStatus === 'function') updateStatus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:346', e); }
      // A slot that flipped offline→live needs the live chat panel, not the
      // stale replay/placeholder from load time.
      if (slotFlippedLive) { try { refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:349', e); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:350', e); }
    if(favoritesBefore!==deckLivePaintKey(favorites))deckLivePaint(1);
  }
  // Same shared gate as the unbatched poller (07): the two intervals overlap,
  // and checking every channel twice per cycle is what throttled YouTube.
  function refreshLiveBadgesBatched() { return deckLivePollRun(refreshLiveBadgesBatchedCore); }
  var deckLiveBatchedTimer = null;
  function deckScheduleLiveBatched() {
    try {
      if (deckLiveBatchedTimer) clearInterval(deckLiveBatchedTimer);
      deckLiveBatchedTimer = setInterval(refreshLiveBadgesBatched, deckLivePollMs());
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:358', e); }
  }
  deckScheduleLiveBatched();

  const palette = document.getElementById('palette');
  const paletteInput = document.getElementById('paletteInput');
  const paletteList = document.getElementById('paletteList');
  let paletteIndex = 0, paletteItems = [];
  let deckPaletteCollecting = false, deckPaletteCatalogEpoch = 0;
  function openPalette() {
    if (!palette) return;
    deckPaletteCatalogEpoch++;
    palette.classList.add('open');
    paletteInput.value = '';
    buildPaletteItems('');
    paletteInput.focus();
  }
  function closePalette() { if (palette) palette.classList.remove('open'); }
  function buildPaletteItems(q) {
    const qq = (q || '').trim().toLowerCase();
    const items = [
      { label: 'Play URL from input field', run: () => { const u = input.value.trim(); if (u) loadUrl(u); } },
      { label: 'Toggle focus mode', run: () => { focusMode = !focusMode; applyFocusMode(); } },
      { label: 'Open Settings', run: () => settingsBtn.click() },
      { label: 'Stop all streams', run: () => stopBtn.click() },
      { label: 'Toggle chat visibility', run: () => chatToggle.click() },
      { label: typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Mute active slot', 'mute-slot') : 'Mute active slot (M)', run: () => toggleMute(activeSlot) },
      { label: 'Slot settings: quality, speed, captions', run: () => openSlotPopup(activeSlot) },
      { label: 'Spotify remote (transport bar)', run: () => { const b = document.getElementById('spRemoteToggle'); if (b) b.click(); } },
      { label: 'Browse Spotify library', run: () => spOpenBrowser() },
      { label: typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Solo active slot', 'solo-slot') : 'Solo active slot (S)', run: () => toggleSolo(activeSlot) },
      { label: typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Mute all / unmute all', 'mute-all') : 'Mute all / unmute all (Shift+M)', run: () => toggleMuteAll() },
      { label: typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Theater mode', 'theater') : 'Theater mode (T)', run: () => toggleTheater() },
      { label: 'Clear saved resume positions', run: () => { clearAllResume(); errorLine.textContent = 'Saved resume positions cleared.'; } },
      { label: 'Collapse / expand library', run: () => libraryToggle && libraryToggle.click() }
    ];
    for (let i = 0; i < layoutCount; i++) {
      items.push({ label: 'Focus slot ' + (i+1), run: () => { setActiveSlot(i); focusMode = true; applyFocusMode(); } });
    }
    // Loaded slots are searchable by label, note and tags.
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = slots[i];
      if (!s) continue;
      const hay = ('slot ' + (i + 1) + ' ' + (s.label || '') + ' ' + (s.note || '') + ' ' + (s.tags || '')).toLowerCase();
      const bits = [];
      if (s.note) bits.push('“' + s.note.slice(0, 40) + '”');
      if (s.tags) bits.push('#' + String(s.tags).split(',').map(t => t.trim()).filter(Boolean).slice(0, 3).join(' #'));
      const suffix = bits.length ? ' — ' + bits.join(' ') : '';
      items.push({
        label: 'S' + (i + 1) + ' ' + (s.label || s.kind || 'slot') + suffix,
        hay,
        run: ((idx) => () => { setActiveSlot(idx); })(i),
        slot: i, url: s.url
      });
    }
    favorites.slice().sort((a, b) => String(a.label || a.url || '').localeCompare(String(b.label || b.url || ''), undefined, { sensitivity: 'base' })).forEach(f => {
      let fl = f.label;
      try { if (typeof deckFriendlyLabel === 'function') fl = deckFriendlyLabel(f.url, f.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:413', e); }
      items.push({ label: '★ ' + fl, run: () => loadUrl(f.url), url: f.url, title: fl });
    });
    recent.forEach(f => {
      let rl = f.label;
      try { if (typeof deckFriendlyLabel === 'function') rl = deckFriendlyLabel(f.url, f.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:418', e); }
      items.push({ label: 'Recent: ' + rl, run: () => loadUrl(f.url), url: f.url, title: rl });
    });
    // Notes/tags are URL-keyed so they are searchable even for unloaded items.
    try {
      const enrich = (arr, prefix) => {
        (arr || []).forEach(f => {
          try {
            const nt = deckSlotNoteGet(f.url);
            if (!nt || (!nt.note && !nt.tags)) return;
            const bits = [];
            if (nt.note) bits.push('“' + String(nt.note).slice(0, 40) + '”');
            if (nt.tags) bits.push('#' + String(nt.tags).split(',').map(t => t.trim()).filter(Boolean).slice(0, 3).join(' #'));
            if (!bits.length) return;
            const suffix = ' — ' + bits.join(' ');
            const target = items.find(x => x && typeof x.run === 'function' && x.label === prefix + f.label);
            if (target) {
              target.label += suffix;
              target.hay = ((target.hay || target.label) + ' ' + nt.note + ' ' + nt.tags).toLowerCase();
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:438', e); }
        });
      };
      enrich(favorites, '★ ');
      enrich(recent, 'Recent: ');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:443', e); }
    if (qq.startsWith('http')) items.unshift({ label: 'Play ' + q.trim(), run: () => loadUrl(q.trim()) });
    paletteItems = items.filter(it => !qq || it.label.toLowerCase().includes(qq) || (it.hay && it.hay.includes(qq)) || (qq.startsWith('http') && it.label.startsWith('Play')));
    paletteIndex = 0;
    if (deckPaletteCollecting) return;
    paletteList.innerHTML = '';
    paletteItems.slice(0, 14).forEach((it, idx) => {
      const div = document.createElement('div');
      div.className = 'palette-item' + (idx === paletteIndex ? ' active' : '');
      div.textContent = it.label;
      div.addEventListener('click', () => { it.run(); closePalette(); });
      paletteList.appendChild(div);
    });
  }
  if (paletteInput) {
    paletteInput.addEventListener('input', () => {
      if (typeof deckPaletteSchedule === 'function') deckPaletteSchedule();
      else buildPaletteItems(paletteInput.value);
    });
    paletteInput.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(paletteIndex+1, paletteItems.length-1); buildPaletteItems(paletteInput.value); }
      if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(paletteIndex-1, 0); buildPaletteItems(paletteInput.value); }
      if (e.key === 'Enter') {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        if (typeof deckPaletteFlush === 'function') deckPaletteFlush();
        const it = paletteItems[paletteIndex];
        if (e.shiftKey && it && it.url && window.DeckPlayQueue && typeof window.DeckPlayQueue.add === 'function') {
          const added = window.DeckPlayQueue.add(it.url, it.title || it.label || it.url);
          if (typeof deckToast === 'function') deckToast(added ? ('Queued: ' + String(it.title || it.label || it.url).slice(0, 60)) : 'Already in Media queue.', added ? 'ok' : 'info');
          closePalette();
        } else if (it) { it.run(); closePalette(); }
        else if ((paletteInput.value || '').trim().startsWith('http')) { loadUrl(paletteInput.value.trim()); closePalette(); }
      }
    });
  }
  if (palette) palette.addEventListener('click', (e) => { if (e.target === palette) closePalette(); });
  // Ctrl+K opens the palette via the rebindable DECK_SC 'palette' def
  // (17 capture dispatch); no hardcoded copy here so rebinding works.

  settingsBtn.addEventListener('click', () => {
    setTimeout(() => {
      const r = document.getElementById('setRestoreLayout');
      const a = document.getElementById('setAutoLive');
      const nl = document.getElementById('setNotifyLive');
      if (r) r.checked = appSettings.restoreLayout !== false;
      if (a) a.checked = !!appSettings.autoStartIfLive;
      if (nl) nl.checked = appSettings.notifyLive !== false;
    }, 50);
  });
  const saveBtnEl = document.getElementById('settingsSave');
  if (saveBtnEl) {
    deckSettingsReadNative(() => {
      const r = document.getElementById('setRestoreLayout');
      const a = document.getElementById('setAutoLive');
      const nl = document.getElementById('setNotifyLive');
      const partial = {};
      if (r) partial.restoreLayout = r.checked;
      if (a) partial.autoStartIfLive = a.checked;
      if (nl) partial.notifyLive = nl.checked;
      return partial;
    });
  }

  const __usc = updateSlotChrome;
  updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return;
    __usc();
    document.querySelectorAll('.restart-slot').forEach(btn => {
      const i = +btn.getAttribute('data-slot');
      btn.style.visibility = slots[i] ? 'visible' : 'hidden';
    });
  };
  updateSlotChrome();
  // Initial favorites render runs once in 211-audit-fixes after all decorators install.


  // ——— Hover-only already in CSS ———

  // ——— YouTube queue ———
  const QUEUE_KEY = 'deck_yt_queue_v1';
  const SMARTFILL_REMOVED_KEY = 'deck_smartfill_removed_v1';
  let smartFillRemovedRaw = null, smartFillRemovedItems = new Set();
  // Keep the block list bounded: old removals fall off, recent intent wins.
  const SMARTFILL_REMOVED_MAX = 500;
  function deckSmartFillItemKey(url) {
    if (!url) return '';
    try { return deckCanonUrl(url); } catch (e) { return String(url).trim(); }
  }
  function deckSmartFillRemovedItems() {
    try {
      const raw = localStorage.getItem(SMARTFILL_REMOVED_KEY) || '[]';
      if (raw !== smartFillRemovedRaw) {
        const saved = JSON.parse(raw);
        if (Array.isArray(saved)) smartFillRemovedItems = new Set(saved.filter(k => typeof k === 'string' && k));
        smartFillRemovedRaw = raw;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-smartfill-read-removals', e); }
    return smartFillRemovedItems;
  }
  // Only explicit removals call this: playback completion, reorder and
  // duplicate cleanup must not become a rejection of the video itself.
  function deckSmartFillExcludeItems(items, opts) {
    const removed = deckSmartFillRemovedItems();
    let changed = false;
    (items || []).forEach(item => {
      const key = deckSmartFillItemKey(typeof item === 'string' ? item : item && item.url);
      if (key && !removed.has(key)) { removed.add(key); changed = true; }
    });
    // AI queue memory learns only from deliberate per-video removals. Clearing
    // the queue, undoing an add and automated sweeps call this too and must
    // not teach the model to reject every item involved.
    if (opts && opts.aiMemory) {
      try { deckAiQueueRemember((items || []).map(item => (typeof item === 'string' ? { url: item } : item))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-exclude', e); }
    }
    if (removed.size > SMARTFILL_REMOVED_MAX) {
      for (const key of removed) { if (removed.size <= SMARTFILL_REMOVED_MAX) break; removed.delete(key); changed = true; }
    }
    if (!changed) return;
    try {
      const raw = JSON.stringify(Array.from(removed));
      localStorage.setItem(SMARTFILL_REMOVED_KEY, raw);
      smartFillRemovedRaw = raw;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-smartfill-save-removals', e); }
  }
  // A removal blocks that one video; it does not pause every other automatic
  // adder, so a fresh upload from another channel still lands normally.
  function deckSmartFillExcluded(url) { return deckSmartFillRemovedItems().has(deckSmartFillItemKey(url)); }
  // Adding a video again by hand lifts its earlier removal, so smart fill can
  // offer it once more later in the session.
  function deckSmartFillAllowItems(items) {
    const removed = deckSmartFillRemovedItems();
    let changed = false;
    (items || []).forEach(item => {
      const key = deckSmartFillItemKey(typeof item === 'string' ? item : item && item.url);
      if (key && removed.delete(key)) changed = true;
    });
    try { deckAiQueueForget((items || []).map(item => (typeof item === 'string' ? { url: item } : item))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-allow', e); }
    if (!changed) return;
    try {
      const raw = JSON.stringify(Array.from(removed));
      localStorage.setItem(SMARTFILL_REMOVED_KEY, raw);
      smartFillRemovedRaw = raw;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-smartfill-allow', e); }
  }
  // The block list is stored in canonical form (yt:ID, tw:name…). Allow a
  // key exactly as listed: canonicalising it a second time would turn
  // "yt:ID" into "raw:yt:id" and fail to match.
  function deckSmartFillAllowKeys(keys) {
    const removed = deckSmartFillRemovedItems();
    let changed = false;
    (keys || []).forEach(k => { if (typeof k === 'string' && removed.delete(k)) changed = true; });
    try { deckAiQueueForgetKeys(keys); } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-allow-keys', e); }
    if (!changed) return;
    try {
      const raw = JSON.stringify(Array.from(removed));
      localStorage.setItem(SMARTFILL_REMOVED_KEY, raw);
      smartFillRemovedRaw = raw;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-smartfill-allow-keys', e); }
  }
  // ——— AI queue memory (Settings ▸ AI ▸ AI remembers queue removals) ———
  // Taking a video out of the queue before finishing it is a deliberate "not
  // this" signal. Two switches: `queuemem` records those removals,
  // `queuememuse` decides whether queueing acts on them (smart fill, automatic
  // queueing and the new-upload filter). Keeping the list while recording is off
  // still applies it, and recording while use is off only collects entries.
  // Only deliberate per-video removals are recorded; clearing the queue,
  // reordering and bulk housekeeping are not.
  const AIQ_REMOVED_KEY = 'deck_ai_queue_removed_v1';
  const AIQ_REMOVED_MAX = 120, AIQ_REMEMBER_MAX_ITEMS = 5;
  let aiQueueRemovedRaw = null, aiQueueRemovedList = [];
  function deckAiQueueMemoryOn() {
    try { return typeof deckAiFeat === 'function' && deckAiFeat('queuemem'); } catch (e) { return false; }
  }
  // May the remembered list influence queue decisions right now?
  function deckAiQueueMemoryUseOn() {
    try { return typeof deckAiFeat === 'function' && deckAiFeat('queuememuse'); } catch (e) { return false; }
  }
  function deckAiQueueRemoved() {
    try {
      const raw = localStorage.getItem(AIQ_REMOVED_KEY) || '[]';
      if (raw !== aiQueueRemovedRaw) {
        const saved = JSON.parse(raw);
        aiQueueRemovedList = Array.isArray(saved) ? saved.filter(v => v && typeof v.u === 'string' && v.u) : [];
        aiQueueRemovedRaw = raw;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-read', e); }
    return aiQueueRemovedList;
  }
  function deckAiQueueMemorySave(list) {
    try {
      const raw = JSON.stringify(list);
      localStorage.setItem(AIQ_REMOVED_KEY, raw);
      aiQueueRemovedRaw = raw;
      aiQueueRemovedList = list;
      // The settings hint and its manager list repaint from this event.
      try { window.dispatchEvent(new CustomEvent('deck-queue-memory')); } catch (_e) { deckDebugCatch('09-library-youtube-queue', _e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-save', e); }
  }
  // How much of a video was watched, 0–100 (watch log, else resume point).
  // A removal after finishing is not a rejection, so it is never remembered.
  function deckAiQueueWatchedPct(url) {
    try {
      const w = deckWatchInfo(url);
      if (w && w.done) return 100;
      let at = (w && w.max) || 0, dur = (w && w.dur) || 0;
      try { const r = getResume(url); if (r && r.t > at) at = r.t; if (r && r.dur && !dur) dur = r.dur; } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-resume', e); }
      if (!at) return 0;
      if (!dur) { try { dur = deckVinfoGet(url).durSec || 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-dur', e); } }
      if (!dur) return at >= 60 ? 100 : 0;
      return Math.min(100, Math.round(at / dur * 100));
    } catch (e) { return 0; }
  }
  function deckAiQueueRemember(items) {
    try {
      if (!deckAiQueueMemoryOn()) return 0;
      const list = (items || []).filter(v => v && v.url);
      // A handful at most: per-video removals teach the model, bulk clears do not.
      if (!list.length || list.length > AIQ_REMEMBER_MAX_ITEMS) return 0;
      const now = Date.now(), removed = deckAiQueueRemoved().slice();
      let changed = 0;
      list.forEach(item => {
        const key = deckSmartFillItemKey(item.url);
        if (!key) return;
        const pct = deckAiQueueWatchedPct(item.url);
        if (pct >= 95) return;                    // finished it: not a rejection
        let title = '';
        try { title = typeof deckQueueLabel === 'function' ? deckQueueLabel(item) : (item.label || ''); } catch (e) { title = item.label || ''; }
        let channel = '';
        try { channel = deckVinfoGet(item.url).channel || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-chan', e); }
        if (!channel) { try { const c = deckSmartChanOf(item.url); channel = (c && (c.name || c.id)) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('queue-ai-memory-chan2', e); } }
        const at = removed.findIndex(v => v.u === key);
        if (at >= 0) removed.splice(at, 1);
        removed.unshift({ u: key, t: String(title || key).slice(0, 160), c: String(channel || '').slice(0, 120), w: Math.round(pct), at: now });
        changed++;
      });
      if (!changed) return 0;
      deckAiQueueMemorySave(removed.slice(0, AIQ_REMOVED_MAX));
      return changed;
    } catch (e) { return 0; }
  }
  // Adding the video again by hand (or Undo) lifts its remembered rejection.
  function deckAiQueueForget(items) {
    try {
      const keys = (items || []).map(item => deckSmartFillItemKey(typeof item === 'string' ? item : item && item.url)).filter(Boolean);
      if (!keys.length) return 0;
      const list = deckAiQueueRemoved(), next = list.filter(v => keys.indexOf(v.u) < 0);
      if (next.length === list.length) return 0;
      deckAiQueueMemorySave(next);
      return list.length - next.length;
    } catch (e) { return 0; }
  }
  // Settled keys, exactly as stored. The settings manager forgets entries by
  // their recorded key so a second canonicalisation cannot miss ("yt:ID" would
  // otherwise become "raw:yt:id").
  function deckAiQueueForgetKeys(keys) {
    try {
      const drop = new Set((keys || []).filter(Boolean));
      if (!drop.size) return 0;
      const list = deckAiQueueRemoved(), next = list.filter(v => !drop.has(v.u));
      if (next.length === list.length) return 0;
      deckAiQueueMemorySave(next);
      return list.length - next.length;
    } catch (e) { return 0; }
  }
  function deckAiQueueMemoryHas(url) {
    try { const key = deckSmartFillItemKey(url); return !!key && deckAiQueueRemoved().some(v => v.u === key); } catch (e) { return false; }
  }
  // Compact negative examples for the AI prompts (titles + channels only).
  function deckAiQueueMemoryText(limit) {
    try {
      return deckAiQueueRemoved().slice(0, limit || 20).map(v => '• “' + String(v.t || v.u).slice(0, 90) + '”' + (v.c ? ' — ' + v.c : '') + (v.w > 0 ? ' (' + v.w + '% watched)' : '')).join('\n');
    } catch (e) { return ''; }
  }
  function deckAiQueueForgetAll() { deckAiQueueMemorySave([]); return true; }
  let ytQueue = [];
  let ytQueueIndex = 0;
  let ytQueueUpdatedAt = 0;
  let ytQueueOnlineSig = '';
  function deckQueueIsLocalItem(it) {
    if (!it) return false;
    if (it.blobUrl || it.localPath || it.filePath) return true;
    if (typeof it.kind === 'string' && /^local/i.test(it.kind)) return true;
    const u = String(it.url || '').trim();
    return /^(file|blob|local):/i.test(u) || /^[A-Za-z]:[\\/]/.test(u) || /^\\\\/.test(u) || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/__media\//i.test(u);
  }
  function deckQueueOnlineSig(list) {
    if (!Array.isArray(list)) return '';
    const parts = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || deckQueueIsLocalItem(it)) continue;
      let k = String(it.url || '').trim();
      try { if (k && typeof deckCanonUrl === 'function') k = deckCanonUrl(k) || k; } catch (_) {}
      if (k) parts.push(k);
    }
    return parts.join('\n');
  }
  function deckQueueSyncStamp(parsedObj) {
    try {
      const obj = parsedObj || (() => { const s = localStorage.getItem(QUEUE_KEY); return s ? JSON.parse(s) : null; })();
      if (obj && typeof obj === 'object' && Number(obj.updatedAt) > 0) ytQueueUpdatedAt = Number(obj.updatedAt);
      ytQueueOnlineSig = deckQueueOnlineSig(ytQueue);
    } catch (_) {}
  }
  try {
    const s = localStorage.getItem(QUEUE_KEY);
    if (s) {
      const parsed = JSON.parse(s);
      const v = DeckLibraryData.queue(parsed);
      ytQueue = v.items; ytQueueIndex = v.index;
      if (parsed && typeof parsed === 'object' && Number(parsed.updatedAt) > 0) ytQueueUpdatedAt = Number(parsed.updatedAt);
      ytQueueOnlineSig = deckQueueOnlineSig(ytQueue);
    }
  } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:531', e); }
  const queuePanel = document.getElementById('queuePanel');
  const queueList = document.getElementById('queueList');
  function deckQueueRows(){return DeckWindowedList.children(queueList).filter(row=>row.matches('.queue-item'));}
  const queueMotionKeys = DeckListMotion.identities();
  const queueAutoplay = document.getElementById('queueAutoplay');
  function saveQueue() {
    try {
      const now = Date.now();
      for (let i = 0; i < ytQueue.length; i++) {
        if (ytQueue[i] && typeof ytQueue[i] === 'object' && !ytQueue[i].addedAt) ytQueue[i].addedAt = now;
      }
      const nextSig = deckQueueOnlineSig(ytQueue);
      // Only bump updatedAt when online Library items actually changed (add/remove/reorder).
      // Local-file edits, playback pointer (ytQueueIndex) changes, or background title/meta
      // refreshes must NEVER stamp a newer updatedAt onto an unchanged online list, or an idle
      // second device would push stale items with a newer timestamp and revert other devices.
      if (nextSig !== ytQueueOnlineSig || !ytQueueUpdatedAt) {
        ytQueueOnlineSig = nextSig;
        ytQueueUpdatedAt = now;
      }
      const raw = JSON.stringify({ items: ytQueue, index: ytQueueIndex, updatedAt: ytQueueUpdatedAt });
      localStorage.setItem(QUEUE_KEY, raw);
      deckCollectionChanged('queue', raw);
    } catch(e){ if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:535', e); }
  }
  try { saveQueue = deckHookable('saveQueue', saveQueue); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:536', e); }   // hooks: 01a
  // Queue meta line: thumbnail is inline; here views + likes/dislikes.
  // Cache-first paint, then one session-deduped fetch per video fills gaps
  // (watch-page read for views/exact likes, RYD for dislikes) and repaints
  // the row in place. Non-YouTube rows show whatever the caches hold.
  function deckQueueMetaNum(n) {
    try { if (typeof rydNum === 'function') return rydNum(n); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:542', e); }
    try { if (typeof deckCompactViewers === 'function') return deckCompactViewers(n); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:543', e); }
    try { return Number(n).toLocaleString(); } catch (e) { return String(n); }
  }
  function deckQueueMetaPaint(item, row, info, fresh) {
    try {
      // Fresh rows are painted before appendChild (see renderQueue) — that
      // first paint is always safe. Async repaints must target a live row.
      if (!row || (!fresh && !row.isConnected) || row._qurl !== item.url) return;
      const el = row.querySelector('.q-meta');
      if (!el) return;
      const segs = [];
      if (info.views != null && isFinite(+info.views)) segs.push(deckQueueMetaNum(+info.views) + ' views');
      if (info.likes != null && isFinite(+info.likes)) segs.push('▲ ' + deckQueueMetaNum(+info.likes));
      if (info.dislikes != null && isFinite(+info.dislikes)) segs.push('▼ ' + deckQueueMetaNum(+info.dislikes));
      el.textContent = segs.join(' · ');
      el.style.display = segs.length ? '' : 'none';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:559', e); }
  }
  function deckQueueMeta(item, row) {
    try {
      if (!item || !item.url) return;
      let p = null;
      try { p = parseUrl(item.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:565', e); }
      const isYT = !!(p && p.kind === 'youtube' && p.id);
      let views = null, likes = null, dislikes = null;
      try {
        if (typeof deckVinfoGet === 'function') {
          const vi = deckVinfoGet(item.url) || {};
          if (vi.views != null && vi.live !== true) views = vi.views;
          if (vi.likes != null) likes = vi.likes;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:574', e); }
      const haveRyd = (function() {
        try { if (typeof rydCached === 'function' && typeof rydVidOf === 'function') { const e = rydCached(rydVidOf(item.url)); if (e) { if (likes == null && typeof e.likes === 'number') likes = e.likes; if (typeof e.dislikes === 'number') dislikes = e.dislikes; return true; } } } catch (err) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:576', err); }
        return false;
      })();
      deckQueueMetaPaint(item, row, { views, likes, dislikes }, true);
      if (!isYT || (views != null && likes != null && dislikes != null)) return;
      const needVinfo = (views == null || likes == null) && typeof deckVinfoFetch === 'function';
      const needRyd = dislikes == null && !haveRyd && typeof rydFetchVid === 'function' && typeof rydVidOf === 'function';
      if (!needVinfo && !needRyd) return;
      const runAsyncMeta = () => {
        if (!row.isConnected || row._qurl !== item.url) return;
        // YouTube throttles watch-page reads under burst load: a couple of
        // late retries so a throttled first pass still fills the row instead
        // of staying blank all session (caches persist, so next launch paints
        // instantly regardless).
        if (views == null && likes == null && (row._qretries | 0) < 2) {
          const delay = (row._qretries | 0) === 0 ? 25000 : 100000;
          row._qretries = (row._qretries | 0) + 1;
          setTimeout(() => {
            try {
              if (!row.isConnected || row._qurl !== item.url) return;
              let pp = null;
              try { pp = parseUrl(item.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:592', e); }
              if (pp && pp.id && typeof deckVinfoInflight !== 'undefined') { try { delete deckVinfoInflight[pp.id]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:593', e); } }
              deckQueueMeta(item, row);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:595', e); }
          }, delay);
        }
        // Fill gaps async (each source dedupes per session internally).
        const repaint = () => {
          try {
            const vi = (typeof deckVinfoGet === 'function' && deckVinfoGet(item.url)) || {};
            deckQueueMetaPaint(item, row, {
              views: vi.live === true ? null : vi.views != null ? vi.views : views,
              likes: vi.likes != null ? vi.likes : likes,
              dislikes: row._qdis != null ? row._qdis : dislikes
            });
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:610', e); }
        };
        try {
          if (needVinfo) {
            const pr = deckVinfoFetch(item.url);
            if (pr && pr.then) pr.then(repaint).catch(() => {});
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:617', e); }
        try {
          if (needRyd) {
            rydFetchVid(rydVidOf(item.url)).then((e) => {
              try {
                if (!e) return;
                row._qdis = e.dislikes;
                if (likes == null && typeof e.likes === 'number') likes = e.likes;
                if (dislikes == null && typeof e.dislikes === 'number') dislikes = e.dislikes;
                repaint();
              } catch (err) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:627', err); }
            }).catch(() => {});
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:630', e); }
      };
      // Only fetch metadata for rows near the viewport (avoids 200+ concurrent IPC/network calls on large libraries).
      if (typeof deckNear === 'function' && !row._qNearDone) {
        if (!row._qNearWired) {
          row._qNearWired = true;
          deckNear(row).then((ok) => { if (ok) { row._qNearDone = true; runAsyncMeta(); } }).catch(() => {});
        }
      } else {
        runAsyncMeta();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:631', e); }
  }
  function renderQueue() { if(!DeckPanelRuntime.owns('queue'))return;
    if (!queueList) return;
    const __qScroll = typeof deckKeepScroll === 'function' ? deckKeepScroll : (_el, fn) => fn();
    return __qScroll(queueList, () => {
    const motionKeys=queueMotionKeys.update(ytQueue);
    queueList.innerHTML = '';
    if (!ytQueue.length) {
      queueList.replaceChildren(duEmpty('☷', 'Queue empty — add a video, audio file, or channel.', 'Add current', () => document.getElementById('queueAddBtn').click()));
      return;
    }
    const frag = document.createDocumentFragment();
    ytQueue.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'queue-item' + (idx === ytQueueIndex ? ' current' : '');
      row._qurl = item.url;
      row._motionKey = motionKeys[idx];
      let tt = '', thumb = '';
      try { tt = deckTipThumb(item.url) || ''; thumb = tt || ((typeof deckVinfoGet === 'function' && deckVinfoGet(item.url)) || {}).thumb || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:645', e); }
      if (thumb) row.classList.add('has-thumb');
      const qAv = thumb ? '' : deckAvatarTag(item.url, 18);
      row.innerHTML = (thumb ? '<img class="q-thumb" loading="lazy" decoding="async" alt="" src="' + escHtml(thumb) + '">' : qAv) +
        '<span class="q-label"></span><button type="button" title="Play">▶</button><button type="button" title="Remove">×</button><span class="q-meta"></span>';
      let ql = item.label;
      try { ql = deckQueueLabel(item); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:658', e); }
      row.title = ql;
      if (tt) row.setAttribute('data-tip-img', tt);
      const qbtns = row.querySelectorAll('button');
      try {
        const qname = String(ql || item.label || item.url || '').slice(0, 140);
        if (qbtns[0]) qbtns[0].setAttribute('aria-label', 'Play ' + qname);
        if (qbtns[1]) qbtns[1].setAttribute('aria-label', 'Remove ' + qname + ' from the queue');
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:qaria', e); }
      const qLabEl = row.querySelector('.q-label');
      try {
        qLabEl.innerHTML = (function() { try { return (typeof deckSiteIcon === 'function' && !deckAvHasPlat(qAv)) ? deckSiteIcon(item.url, item.kind, 'dk-plat-inline') : ''; } catch (e) { return ''; } })() + deckContentTag(item.url) + '<span></span>';
        qLabEl.querySelector('span:last-child').textContent = (idx + 1) + '. ' + ql;
      } catch (e) {
        if (qLabEl) qLabEl.textContent = (idx + 1) + '. ' + item.label;
      }
      if (qbtns[0]) qbtns[0].addEventListener('click', () => playQueueIndex(idx));
      try { deckQueueMeta(item, row); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:664', e); }
      if (qbtns[1]) qbtns[1].addEventListener('click', () => {
        const item = ytQueue[idx];
        if (!item) return;
        // The shared remover keeps the playing pointer, records the exclusion
        // and offers Undo; it forwards to the main window on detached panels.
        if (typeof deckQueueRemoveUrl === 'function') {
          let name = item.label || '';
          try { if (typeof deckQueueLabel === 'function') name = deckQueueLabel(item); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:qrm-label', e); }
          const what = name && name !== item.url ? '“' + String(name).slice(0, 50) + '”' : '';
          deckQueueRemoveUrl(item.url, what);
          return;
        }
        // Detached windows don't own the queue: forward, main applies.
        if (typeof deckSecondaryAll === 'function' && deckSecondaryAll() && ytQueue[idx]) {
          try { deckPanelRemote({ type: 'queue-remove', url: ytQueue[idx].url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:668', e); }
          try { deckSecondarySay('Removing on the main window…'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:669', e); }
          return;
        }
        deckSmartFillExcludeItems([ytQueue[idx]], { aiMemory: true });
        ytQueue.splice(idx, 1);
        if (idx < ytQueueIndex) ytQueueIndex--;
        if (ytQueueIndex >= ytQueue.length) ytQueueIndex = Math.max(0, ytQueue.length - 1);
        saveQueue(); renderQueue();
      });
      frag.appendChild(row);
    });
    queueList.appendChild(frag);
    });
  }
  renderQueue = deckHookable('renderQueue', renderQueue);
  function playQueueIndex(idx) {
    if (!ytQueue[idx]) return;
    ytQueueIndex = idx;
    saveQueue();
    loadUrl(ytQueue[idx].url, activeSlot);
    renderQueue();
    wireYouTubeEnd(activeSlot);
  }
  function addToQueue(url) {
    const parsed = parseUrl(url);
    if (!parsed || parsed.kind !== 'youtube') {
      errorLine.textContent = 'Add the current URL / file to the queue.';
      return;
    }
    ytQueue.push({ url, label: parsed.label, id: parsed.id });
    saveQueue();
    renderQueue();
  }
  const queueAddBtn = document.getElementById('queueAddBtn');
  const queueClearBtn = document.getElementById('queueClearBtn');
  const queueToggleBtn = document.getElementById('queueToggleBtn');
  if (queueAddBtn) queueAddBtn.addEventListener('click', () => {
    const u = input.value.trim() || (slots[activeSlot] && slots[activeSlot].url);
    if (u) addToQueue(u);
  });
  if (queueClearBtn) queueClearBtn.addEventListener('click', () => {
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'queue-clear' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:708', e); }
      try { deckSecondarySay('Clearing on the main window…'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:709', e); }
      return;
    }
    deckSmartFillExcludeItems(ytQueue);
    ytQueue = []; ytQueueIndex = 0; saveQueue(); renderQueue();
  });
  // Paint the restored queue on boot (items + position survive restarts now).
  try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:715', e); }
  // The queue change history was removed; drop its stored journal (up to 1 MB)
  // instead of carrying it in every backup.
  try { localStorage.removeItem('deck_queue_journal_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:journal', e); }
  if (queueToggleBtn) queueToggleBtn.addEventListener('click', () => {
    // On narrow windows the rail is a drawer; flipping queue-hidden alone
    // could not reveal the panel, so the menu item looked dead.
    if (document.body.classList.contains('du-window-narrow') && typeof window.__deck25?.adaptiveDrawer === 'function') {
      window.__deck25.adaptiveDrawer('queue');
      return;
    }
    // The queue lives docked left of the slots; the menu item shows/hides it.
    // An empty queue normally folds to a rail, which made "Media queue" look
    // like it did nothing: opening from the menu must show the real panel.
    if (document.body.classList.contains('queue-hidden') || document.body.classList.contains('queue-rail')) {
      document.body.classList.remove('queue-hidden', 'queue-rail');
      document.body.classList.add('queue-rail-open', 'queue-menu-open');
    } else {
      document.body.classList.add('queue-hidden');
      document.body.classList.remove('queue-rail-open', 'queue-menu-open');
    }
    renderQueue();
  });
  // Hidden, the Media library folds to a thin "Library ›" handle, so it can come back
  // from where it was (not only from More ▸ Media library).
  try {
    const qp = document.getElementById('queuePanel');
    if (qp && !qp.querySelector('.q-hidden-handle')) {
      const h = document.createElement('button');
      h.type = 'button';
      h.className = 'q-hidden-handle';
      h.title = 'Show the Media library';
      h.setAttribute('aria-label', 'Show the Media library');
      h.innerHTML = '<span>Library</span><em class="q-rail-count"></em><b aria-hidden="true">›</b>';
      // Icons are defined in a later part: add it once boot has run.
      setTimeout(() => { try { h.insertAdjacentHTML('afterbegin', deckIcon('folder')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:733', e); } }, 0);
      h.addEventListener('click', (e) => { e.stopPropagation(); document.body.classList.remove('queue-hidden'); renderQueue(); });
      qp.insertBefore(h, qp.firstChild);
    }
    const syncRailCount = () => {
      const qrc = qp && qp.querySelector('.q-rail-count');
      if (qrc) { const n = (ytQueue || []).length; qrc.textContent = n ? String(n) : ''; qrc.hidden = !n; }
    };
    setTimeout(() => {
      syncRailCount();
      try { if (typeof deckHookAfter === 'function') deckHookAfter('renderQueue', 'q-rail-count', syncRailCount); } catch (e) {}
    }, 0);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:737', e); }
  // Queue tools ⋯ popup: the q-tools row donates its buttons at startup
  // (handlers ride along — nodes are moved, not rebuilt).
  function deckCloseQueueTools(restoreFocus=false) {
    const button=document.getElementById('queueToolsBtn');
    document.querySelectorAll('.queue-tools-pop').forEach(pop=>{pop.style.display='none';});
    button?.setAttribute('aria-expanded','false');
    if(restoreFocus)button?.focus({preventScroll:true});
  }
  try {
    const donor=document.querySelector('#queuePanel .q-tools');
    if(donor&&!document.querySelector('.queue-tools-pop')){
      const pop=document.createElement('div'),qt=document.getElementById('queueToolsBtn');
      pop.className='queue-tools-pop';pop.id='queueOptions';pop.style.display='none';
      pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Queue options');
      const heading=document.createElement('strong');heading.className='q-options-heading';heading.textContent='Queue options';pop.append(heading);
      const playlists=document.createElement('section');playlists.className='q-options-section';playlists.dataset.queueSection='playlists';
      const label=document.createElement('h3');label.textContent='Order & playlists';playlists.append(label);
      while(donor.firstChild)playlists.append(donor.firstChild);pop.append(playlists);donor.remove();document.body.append(pop);
      qt?.setAttribute('aria-haspopup','dialog');qt?.setAttribute('aria-controls',pop.id);qt?.setAttribute('aria-expanded','false');
      qt?.setAttribute('aria-label','Queue options');if(qt)qt.title='Queue options: filters, selection, playback and playlists';
      const place=()=>{
        if(pop.style.display==='none'||!qt)return;
        const r=qt.getBoundingClientRect(),p=pop.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=window.innerHeight;
        const clampX=x=>Math.max(8,Math.min(vw-p.width-8,x));
        let left=clampX(r.right-p.width);
        const top=Math.max(8,Math.min(vh-p.height-8,r.bottom+6));
        // This popup is anchored to the queue's own ⋯ button, so its natural
        // spot sits on top of the list whose filters and grouping it changes:
        // a picked mode regroups rows the user cannot see, which reads as
        // "the option did nothing". When it would cover the queue panel, open
        // beside the panel (toward the window centre) instead.
        const panel=document.getElementById('queuePanel'),q=panel&&panel.getClientRects().length?panel.getBoundingClientRect():null;
        if(q&&q.width>0&&q.height>0){
          const overlapX=x=>Math.max(0,Math.min(x+p.width,q.right)-Math.max(x,q.left));
          const overlapY=Math.max(0,Math.min(top+p.height,q.bottom)-Math.max(top,q.top));
          if(overlapX(left)*overlapY>q.width*q.height*0.25){
            const sides=(q.left+q.width/2<vw/2)?[q.right+8,q.left-p.width-8]:[q.left-p.width-8,q.right+8];
            for(const side of sides){const x=clampX(side);if(overlapX(x)===0){left=x;break;}}
          }
        }
        pop.style.left=left+'px';
        pop.style.top=top+'px';
      };
      if(qt&&!qt.dataset.wired){qt.dataset.wired='1';qt.addEventListener('click',e=>{
        e.stopPropagation();const show=pop.style.display==='none';deckCloseQueueTools();
        if(show){if(typeof deckUxArrangeQueueTools==='function')deckUxArrangeQueueTools();(document.fullscreenElement||document.body).append(pop);pop.style.display='flex';qt.setAttribute('aria-expanded','true');place();pop.querySelector('button:not(:disabled),select,input')?.focus({preventScroll:true});}
      });}
      pop.addEventListener('click',e=>e.stopPropagation());pop.addEventListener('mousedown',e=>e.stopPropagation());
      document.addEventListener('pointerdown',e=>{if(pop.style.display!=='none'&&!pop.contains(e.target)&&!qt?.contains(e.target))deckCloseQueueTools();},true);
      document.addEventListener('keydown',e=>{if(pop.style.display==='none')return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();deckCloseQueueTools(true);}else if(e.key==='Tab'){
        const items=[...pop.querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled)')].filter(el=>el.getClientRects().length&&!el.closest('[hidden]'));
        if(items.length&&((e.shiftKey&&document.activeElement===items[0])||(!e.shiftKey&&document.activeElement===items.at(-1)))){e.preventDefault();(e.shiftKey?items.at(-1):items[0]).focus();}
      }},true);
      window.addEventListener('resize',()=>deckCloseQueueTools());
      document.addEventListener('fullscreenchange',()=>deckCloseQueueTools());
      const resize=new ResizeObserver(()=>{if(pop.style.display!=='none'){if(!qt?.getClientRects().length)deckCloseQueueTools();else place();}});resize.observe(pop);resize.observe(document.getElementById('queuePanel'));
    }
  } catch(e){if(typeof deckWarn==='function')deckWarn('queue-options',e);}
  renderQueue();

  // Listen for YouTube ended via postMessage
  function wireYouTubeEnd(slotIndex) {
    // polling-style: on message
  }
  window.addEventListener('message', (event) => {
    try {
      let data = event.data;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch (e) { return; }
      }
      // YT API: infoDelivery / onStateChange state 0 = ended
      if (!data) return;
      // State-only events (notably pause/end) need not contain currentTime.
      // Keep the state current without making an old position look fresh.
      const ev = data.event;
      const state = Number.isFinite(data.info?.playerState) ? data.info.playerState
        : ev === 'onStateChange' ? (Number.isFinite(data.info) ? data.info : data.data) : undefined;
      if (Number.isFinite(state) && event.source) {
        for (let si = 0; si < MAX_SLOTS; si++) {
          const s = slots[si], fr = screens[si] && screens[si].querySelector('iframe');
          if (fr && fr.contentWindow === event.source && s && (s.parsed?.kind === 'youtube' || s.parsed?.kind === 'youtube-channel')) {
            s._ytState = state;
            break;
          }
        }
      }
      // Track playback position for VOD resume (match event source to slot)
      try {
        if (data.info && typeof data.info.currentTime === 'number' && event && event.source) {
          for (let si = 0; si < MAX_SLOTS; si++) {
            const fr = screens[si] && screens[si].querySelector('iframe');
            if (fr && fr.contentWindow === event.source) {
              if (slots[si]) {
                // In-iframe navigation (YouTube "next"/autoplay) changes the
                // video without touching slot state — drop the stale chapters.
                try {
                  const vd = data.info.videoData && data.info.videoData.video_id;
                  const cur = slots[si].parsed && slots[si].parsed.id;
                  if (vd && cur && vd !== cur) {
                    slots[si].parsed.id = vd;
                    slots[si].url = 'https://www.youtube.com/watch?v=' + vd;
                    try { deckChaptersRefresh(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:814', e); }
                  }
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:816', e); }
                slots[si].ytTime = data.info.currentTime;
                // Freshness + player state for position extrapolation: the
                // iframe only reports a few times per second, so readers
                // estimate between reports (chapter highlight, heat playhead).
                try {
                  slots[si]._ytAt = Date.now();
                  if (typeof data.info.playerState === 'number') slots[si]._ytState = data.info.playerState;
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:824', e); }
                // Duration (VOD only — live reports none) for % watched.
                const dd = data.info.duration;
                if (typeof dd === 'number' && isFinite(dd) && dd > 0) slots[si].ytDur = dd;
                // Position reports keep Continue Watching current while
                // playing as well as when paused/ended. The writer coalesces
                // repeated reports for the same second.
                try { saveResumeForSlot(si, data.info.playerState === 2 || data.info.playerState === 0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:831', e); }
              }
              // The player is talking → it is alive, whatever the watchdog thinks.
              try { if (typeof wdAlive === 'function') wdAlive(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:834', e); }
              // First contact from a fresh player: re-apply remembered speed
              // and volume (the load-time postMessage can arrive before the
              // player is ready and gets swallowed).
              try {
                const sl = slots[si];
                if (sl && !sl._avApplied) {
                  sl._avApplied = true;
                  if (typeof applySlotSpeed === 'function') applySlotSpeed(si);
                  if (typeof applySlotVolume === 'function') applySlotVolume(si);
                }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:845', e); }
              break;
            }
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:850', e); }
      const isYtEnd = (state === 0 || data.info === 0 || (ev === 'onStateChange' && (data.info === 0 || data.data === 0)));
      if (!isYtEnd && (state === 1 || state === 2 || state === 3 || data.info === 1)) {
        try {
          for (let si = 0; si < MAX_SLOTS; si++) {
            const fr = screens[si] && screens[si].querySelector('iframe');
            if (fr && event && fr.contentWindow === event.source && slots[si]) { slots[si]._ytEndedFired = false; break; }
          }
        } catch (_e) { deckDebugCatch('09-library-youtube-queue', _e); }
      }
      if (isYtEnd) {
        let endedSlot = -1;
        try {
          for (let si = 0; si < MAX_SLOTS; si++) {
            const fr = screens[si] && screens[si].querySelector('iframe');
            if (fr && event && fr.contentWindow === event.source && slots[si]) {
              if (slots[si]._ytEndedFired) return;
              slots[si]._ytEndedFired = true;
              endedSlot = si;
              try { if (window.__deckQAutoEnded) window.__deckQAutoEnded(si); } catch (err) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:qar-end', err); }
              deckWatchMarkDone(slots[si].url, slots[si].label);
              break;
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:859', e); }
        // Secondary windows never advance playback: the main window owns the slots.
        if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return;
        // Queue → Up Next related → series (one chain for every player).
        try {
          if (endedSlot >= 0 && slots[endedSlot]) deckAutoplayNext(endedSlot);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:874', e); }
      }
      // Twitch embed events (best-effort): VOD 'ended' -> queue next, else Up-next series.
      try {
        const evName = String((data && (data.event || data.name)) || '').toLowerCase();
        if (/(^|\.)ended$|video_ended|^ended$/.test(evName) && event && event.source) {
          for (let si = 0; si < MAX_SLOTS; si++) {
            const fr = screens[si] && screens[si].querySelector('iframe[src*="player.twitch.tv"]');
            if (fr && fr.contentWindow === event.source) {
              const s = slots[si];
              if (s && s.parsed && s.parsed.kind === 'twitch-vod') { try { deckWatchMarkDone(s.url, s.label); } catch (_e) { deckDebugCatch('09-library-youtube-queue', _e); } }
              if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) break;
              if (s) deckAutoplayNext(si);
              break;
            }
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:890', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:891', e); }
  });

  // After loading youtube, request API listening
  deckHook('loadUrl', '09-library-youtube-queue-__loadUrlQ', function(next, args) { const __loadUrlQ = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
    __loadUrlQ(raw, targetSlot, arguments[2]);
    const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
    const s = slots[slot];
    if (s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
      const iframe = screens[slot] && screens[slot].querySelector('iframe');
      if (iframe) {
        setTimeout(() => {
          try {
            if (slots[slot] !== s || !iframe.isConnected || !iframe.contentWindow) return;
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: slot, channel: 'deck' }), '*');
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:908', e); }
        }, 1000);
      }
      // Autoplay race / live-edge buffering can leave the player paused with no
      // user action — nudge it back once shortly after load.
      setTimeout(() => { try { deckNudgeYouTube(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('09-library-youtube-queue:913', e); } }, 5000);
      // also mark queue current if matches
      const qi = ytQueue.findIndex(q => q.url === raw || (q.id && s.parsed.id === q.id));
      if (qi >= 0) { ytQueueIndex = qi; renderQueue(); }
    }
  }).apply(this, args); }, { order: deckWrapperOrder() });

  // Fallback: timer-based advance is unreliable without duration; document Space/next
  // Add "Play next in queue" via palette later

