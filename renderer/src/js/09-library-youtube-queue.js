  // ——— Collapsible library ———
  const libraryEl = document.getElementById('library');
  const libraryToggle = document.getElementById('libraryToggle');
  let libraryCollapsed = !!appSettings.libraryCollapsed;
  function applyLibraryCollapse() {
    if (!libraryEl) return;
    libraryEl.classList.toggle('collapsed', libraryCollapsed);
    if (libraryToggle) libraryToggle.textContent = libraryCollapsed ? 'Expand' : 'Collapse';
  }
  applyLibraryCollapse();
  if (libraryToggle) {
    libraryToggle.addEventListener('click', () => {
      libraryCollapsed = !libraryCollapsed;
      applyLibraryCollapse();
      if (window.deck && window.deck.setSettings) window.deck.setSettings({ libraryCollapsed });
      appSettings.libraryCollapsed = libraryCollapsed;
    });
  }

  // Focus dim instead of hide
  function loadedSlotCount() {
    try { return slots.filter(s => !!s).length; } catch (e) { return 0; }
  }
  applyFocusMode = function() {
    // Focus needs more than one live slot to be meaningful; with a single
    // loaded slot there is nothing to focus away from.
    if (focusMode && loadedSlotCount() <= 1) {
      focusMode = false;
      const n = loadedSlotCount();
      try { errorLine.textContent = 'Focus needs 2+ loaded slots — ' + (n === 0 ? 'nothing is playing yet.' : 'only 1 is playing.'); } catch (e) {}
    }
    playersEl.classList.remove('focus-mode');
    playersEl.classList.toggle('focus-dim', focusMode);
    frames.forEach((f, i) => f.classList.toggle('focus-main', focusMode && i === activeSlot));
    focusToggle.classList.toggle('active', focusMode);
    document.querySelectorAll('.focus-btn').forEach(b => {
      const i = +b.getAttribute('data-slot');
      b.classList.toggle('active', focusMode && i === activeSlot);
    });
  };

  document.querySelectorAll('.restart-slot').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = +btn.getAttribute('data-slot');
      if (!slots[i]) return;
      // Restart means from the beginning: drop any saved position first
      try { clearResume(slots[i].url); if (slots[i].parsed) delete slots[i].parsed._resumeStart; } catch (err) {}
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
      if (slots[i]) slots[i].volume = v;
      try { deckVolMemSave(i, v); } catch (e) {}
      const wbv = screens[i] && screens[i].querySelector('webview');
      if (wbv && slots[i] && slots[i].parsed && slots[i].parsed.kind === 'spotify') {
        // Webviews expose mute only (no per-guest volume): 0 = mute, else unmute.
        try { if (wbv.isConnected && typeof wbv.setAudioMuted === 'function') wbv.setAudioMuted(v === 0); } catch (err) {}
        slots[i].muted = (v === 0);
        updateSlotChrome();
        return;
      }
      const mediaEl = screens[i] && screens[i].querySelector('video, audio');
      if (mediaEl && slots[i] && slots[i].parsed && slots[i].parsed.kind &&
          (slots[i].parsed.kind.startsWith('local') || slots[i].parsed.kind === 'kick-vod' || slots[i].parsed.kind === 'twitch-vod')) {
        // Native media (local files, Kick VOD HLS): real gain control.
        deckSetSlotVol(i, v);
        return;
      }
      const iframe = screens[i] && screens[i].querySelector('iframe');
      if (!iframe) return;
      try {
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [v] }), '*');
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: v === 0 ? 'mute' : 'unMute', args: [] }), '*');
      } catch (err) {}
    });
  });

  const PRESETS_KEY = 'deck_layout_presets_v1';
  let presets = [];
  try { const s = localStorage.getItem(PRESETS_KEY); if (s) presets = JSON.parse(s); } catch(e){}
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
    } catch (e) {}
    return 0;
  }
  function deckRamLimitMB() {
    try {
      const v = parseInt(localStorage.getItem('deck_ram_limit_mb'), 10);
      if (isFinite(v) && v >= 512) return v;
    } catch (e) {}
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
        try { if (deckDegradeSlot(cands[0], 'pool')) errorLine.textContent = 'Memory guard: capped a background slot at 480p (' + used + ' MB used).'; } catch (e) {}
        return;
      }
      try {
        const victim = (typeof pickBandwidthVictim === 'function') ? pickBandwidthVictim(activeSlot) : -1;
        if (victim >= 0) pauseSlotForBandwidth(victim);
      } catch (e) {}
    } catch (e) {}
  }, 30000);
  async function savePreset() {
    const name = await askText('Save layout preset', 'layout ' + (presets.length + 1));
    if (!name) return;
    const snapshot = {
      name: name.trim(),
      layoutCount,
      slots: slots.map(s => s ? { url: s.url, label: s.label, kind: s.kind, muted: !!s.muted, volume: s.volume || 100, spotifyFull: !!s.spotifyFull, quality: s.quality || 'auto', speed: s.speed, cc: !!s.cc, autoNext: (typeof s.autoNext === 'boolean' ? s.autoNext : undefined), note: s.note || '', tags: s.tags || '', duckLevel: s.duckLevel } : null)
    };
    presets = presets.filter(p => p.name !== snapshot.name).concat([snapshot]).slice(-12);
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch(e){}
    renderPresets();
  }
  function loadPreset(pr) {
    layoutCount = pr.layoutCount || 1;
    applyLayout();
    (pr.slots || []).forEach((d, i) => {
      if (d && d.url) {
        if (d.spotifyFull) pendingSpotifyFull[i] = true;
        pendingSlotFlagsMap[i] = { quality: d.quality, speed: d.speed, cc: d.cc, autoNext: d.autoNext, volume: d.volume, note: d.note || '', tags: d.tags || '', duckLevel: d.duckLevel };
        setTimeout(() => loadUrl(d.url, i), 100 + i * 120);
      }
      else { slots[i] = null; if (screens[i]) screens[i].innerHTML = emptyHtml(i); }
    });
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
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (confirm('Delete preset?')) {
          presets = presets.filter(x => x.name !== pr.name);
          try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch(e){}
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
  try { const s = localStorage.getItem(NOTES_KEY); if (s) channelNotes = JSON.parse(s); } catch(e){}
  function getNote(url) { return channelNotes[url] || ''; }
  function setNote(url, note) {
    if (!note) delete channelNotes[url]; else channelNotes[url] = note;
    try { localStorage.setItem(NOTES_KEY, JSON.stringify(channelNotes)); } catch(e){}
    // #tags inside a note become structured favorite tags (Alt+click a chip,
    // type "great #chess #fun"). Saved on the favorite for filtering.
    try {
      const tags = String(note || '').split(/\s+/).filter(w => w.charAt(0) === '#' && w.length > 1)
        .map(w => w.slice(1).toLowerCase().replace(/[^a-z0-9_-]/g, '')).filter(Boolean)
        .filter((v, i, a) => a.indexOf(v) === i).slice(0, 8);
      let touched = false;
      (favorites || []).forEach(f => { if (f.url === url) { f.tags = tags; touched = true; } });
      if (touched) { saveFavorites(); try { deckFavTagsChanged(); } catch (e) {} }
    } catch (e) {}
  }
  function itemMatches(item) {
    if (!libraryQuery) return true;
    const n = getNote(item.url);
    return (item.label || '').toLowerCase().includes(libraryQuery) ||
      (item.url || '').toLowerCase().includes(libraryQuery) ||
      n.toLowerCase().includes(libraryQuery);
  }
  const _rf = renderFavorites;
  renderFavorites = function() {
    favReel.style.display = 'block';
    let list = favorites.filter(itemMatches);
    // A–Z by name (live status shows on each chip via its LIVE/OFF badge).
    list.sort((a, b) => String(a.label || a.url || '').localeCompare(String(b.label || b.url || ''), undefined, { sensitivity: 'base' }));
    favChips.innerHTML = '';
    const favEmpty = document.getElementById('favEmpty');
    if (!list.length) {
      if (favEmpty) { favEmpty.style.display = 'block'; favEmpty.textContent = favorites.length ? 'No match' : 'No favorites yet — play and press ★'; }
      return;
    }
    if (favEmpty) favEmpty.style.display = 'none';
    list.forEach(item => {
      const chip = document.createElement('button');
      chip.type = 'button'; chip.className = 'chip'; chip.draggable = true;
      const note = getNote(item.url);
      chip.innerHTML = badgeHtml(item.url)+'<span class="dot" style="background:'+kindColor(item.kind)+'"></span><span class="label"></span><button type="button" class="remove">×</button>';
      chip.querySelector('.label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, item.label); } catch (e) {}
        return item.label;
      })() + (note ? ' · ' + note : '');
      chip.title = (note ? note + ' — ' : '') + 'Alt+click to edit note';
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

  const LAYOUT_CRASH_KEY = 'deck_crash_layout_v1';
  function persistLayoutCrash() {
    try {
      localStorage.setItem(LAYOUT_CRASH_KEY, JSON.stringify({
        layoutCount,
        slots: slots.map(s => s ? { url: s.url, label: s.label, kind: s.kind, muted: !!s.muted, volume: s.volume, spotifyFull: !!s.spotifyFull, quality: s.quality || 'auto', speed: s.speed, cc: !!s.cc, autoNext: (typeof s.autoNext === 'boolean' ? s.autoNext : undefined), note: s.note || '', tags: s.tags || '', duckLevel: s.duckLevel } : null)
      }));
    } catch(e){}
  }
  const __loadUrl = loadUrl;
  loadUrl = function(raw, targetSlot) {
    __loadUrl(raw, targetSlot);
    persistLayoutCrash();
    try {
      const slot = (typeof targetSlot === 'number') ? Math.min(targetSlot, MAX_SLOTS - 1) : activeSlot;
      let parsed = null;
      try { parsed = parseUrl(raw); } catch (e) {}
      if (parsed) deckVolMemApply(slot, parsed);
      try { deckSlotMetaApply(slot, slots[slot]); } catch (e) {}
      try { deckPaintSlotLabels(); } catch (e) {}
    } catch (e) {}
    try {
      const cache = JSON.parse(localStorage.getItem('deck_embed_cache_v1') || '{}');
      const parsed = parseUrl(raw);
      if (parsed) {
        cache[raw] = { parsed, ts: Date.now() };
        localStorage.setItem('deck_embed_cache_v1', JSON.stringify(cache));
      }
    } catch(e){}
    if (window.deck && window.deck.setProgress) {
      const n = slots.filter((s,i) => s && i < layoutCount).length;
      window.deck.setProgress(n === 0 ? -1 : n / Math.max(layoutCount, 1));
    }
  };

  async function refreshLiveBadgesBatched() {
    // Test/diagnostics seam: URLs this poll cycle re-checked (favorites + slots).
    let favPolled = [];
    if (favorites.length) {
    try { favPolled = favorites.map(f => f.url); } catch (e) { favPolled = []; }
    const twitchLogins = [];
    const others = [];
    favorites.forEach(f => {
      const parsed = parseUrl(f.url);
      if (parsed && parsed.kind === 'twitch' && parsed.channel) twitchLogins.push({ item: f, login: parsed.channel.toLowerCase() });
      else others.push(f);
    });
    if (twitchLogins.length && appSettings.twitchClientId && window.deck && window.deck.fetchJson) {
      for (let i = 0; i < twitchLogins.length; i += 20) {
        const chunk = twitchLogins.slice(i, i + 20);
        const q = chunk.map(c => 'user_login=' + encodeURIComponent(c.login)).join('&');
        try {
          const res = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?' + q);
          const liveSet = new Set();
          if (res && res.ok && res.data) {
            (Array.isArray(res.data.data) ? res.data.data : []).forEach(s => {
              if (s.user_login) liveSet.add(String(s.user_login).toLowerCase());
            });
          }
          chunk.forEach(c => { liveStatus[c.item.url] = liveSet.has(c.login) ? 'on' : 'off'; });
        } catch(e) { chunk.forEach(c => { liveStatus[c.item.url] = 'unk'; }); }
      }
    }
    await Promise.all(others.map(f => checkLive(f)));
    }
    // Loaded slots are otherwise checked once at load — a channel pasted
    // straight into a slot (not a favorite) would keep a stale OFF badge
    // after going live. Re-check them here, gated by the same OFF/error
    // cache so YouTube isn't re-scraped every poll.
    try {
      const seenSlot = {};
      try { favorites.forEach(f => { seenSlot[f.url] = 1; }); } catch (e) {}
      const slotItems = [];
      const slotCount = (typeof layoutCount === 'number') ? layoutCount : 0;
      for (let si = 0; si < slotCount; si++) {
        let u = null;
        try { u = slots[si] && slots[si].url; } catch (e) {}
        if (!u || seenSlot[u]) continue;
        seenSlot[u] = 1;
        let p = null;
        try { p = parseUrl(u); } catch (e) {}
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
            catch (e) { try { deckLiveRecorded(s.url, false); } catch (e2) {} }
          }
        })());
      }
      await Promise.all(slotWorkers);
      // Test/diagnostics seam: which URLs this poll cycle actually re-checked.
      try { window.__deckLastPoll = { at: Date.now(), urls: favPolled.concat(slotChecked) }; } catch (e) {}
      let slotFlippedLive = false;
      slotItems.forEach(s => { if (slotBefore[s.url] !== 'on' && liveStatus[s.url] === 'on') slotFlippedLive = true; });
      try { renderChips(); } catch (e) {}
      try { if (typeof updateSlotChrome === 'function') updateSlotChrome(); } catch (e) {}
      try { if (typeof updateStatus === 'function') updateStatus(); } catch (e) {}
      // A slot that flipped offline→live needs the live chat panel, not the
      // stale replay/placeholder from load time.
      if (slotFlippedLive) { try { refreshChats(); } catch (e) {} }
    } catch (e) {}
    renderFavorites();
  }
  var deckLiveBatchedTimer = null;
  function deckScheduleLiveBatched() {
    try {
      if (deckLiveBatchedTimer) clearInterval(deckLiveBatchedTimer);
      deckLiveBatchedTimer = setInterval(refreshLiveBadgesBatched, deckLivePollMs());
    } catch (e) {}
  }
  deckScheduleLiveBatched();

  const palette = document.getElementById('palette');
  const paletteInput = document.getElementById('paletteInput');
  const paletteList = document.getElementById('paletteList');
  let paletteIndex = 0, paletteItems = [];
  function openPalette() {
    if (!palette) return;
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
      { label: 'Mute active slot (M)', run: () => toggleMute(activeSlot) },
      { label: 'Slot settings: quality, speed, captions', run: () => openSlotPopup(activeSlot) },
      { label: 'Spotify remote (transport bar)', run: () => { const b = document.getElementById('spRemoteToggle'); if (b) b.click(); } },
      { label: 'Browse Spotify library', run: () => spOpenBrowser() },
      { label: 'Solo active slot (S)', run: () => toggleSolo(activeSlot) },
      { label: 'Mute all / unmute all (Shift+M)', run: () => toggleMuteAll() },
      { label: 'Theater mode (T)', run: () => toggleTheater() },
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
        run: ((idx) => () => { setActiveSlot(idx); })(i)
      });
    }
    favorites.slice().sort((a, b) => String(a.label || a.url || '').localeCompare(String(b.label || b.url || ''), undefined, { sensitivity: 'base' })).forEach(f => {
      let fl = f.label;
      try { if (typeof deckFriendlyLabel === 'function') fl = deckFriendlyLabel(f.url, f.label); } catch (e) {}
      items.push({ label: '★ ' + fl, run: () => loadUrl(f.url) });
    });
    recent.forEach(f => {
      let rl = f.label;
      try { if (typeof deckFriendlyLabel === 'function') rl = deckFriendlyLabel(f.url, f.label); } catch (e) {}
      items.push({ label: 'Recent: ' + rl, run: () => loadUrl(f.url) });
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
          } catch (e) {}
        });
      };
      enrich(favorites, '★ ');
      enrich(recent, 'Recent: ');
    } catch (e) {}
    if (qq.startsWith('http')) items.unshift({ label: 'Play ' + q.trim(), run: () => loadUrl(q.trim()) });
    paletteItems = items.filter(it => !qq || it.label.toLowerCase().includes(qq) || (it.hay && it.hay.includes(qq)) || (qq.startsWith('http') && it.label.startsWith('Play')));
    paletteIndex = 0;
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
    paletteInput.addEventListener('input', () => buildPaletteItems(paletteInput.value));
    paletteInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(paletteIndex+1, paletteItems.length-1); buildPaletteItems(paletteInput.value); }
      if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(paletteIndex-1, 0); buildPaletteItems(paletteInput.value); }
      if (e.key === 'Enter') {
        e.preventDefault();
        const it = paletteItems[paletteIndex];
        if (it) { it.run(); closePalette(); }
        else if ((paletteInput.value || '').trim().startsWith('http')) { loadUrl(paletteInput.value.trim()); closePalette(); }
      }
    });
  }
  if (palette) palette.addEventListener('click', (e) => { if (e.target === palette) closePalette(); });
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      openPalette();
    }
  });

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
    saveBtnEl.addEventListener('click', () => {
      const r = document.getElementById('setRestoreLayout');
      const a = document.getElementById('setAutoLive');
      const nl = document.getElementById('setNotifyLive');
      const partial = {};
      if (r) partial.restoreLayout = r.checked;
      if (a) partial.autoStartIfLive = a.checked;
      if (nl) partial.notifyLive = nl.checked;
      Object.assign(appSettings, partial);
      if (window.deck && window.deck.setSettings) window.deck.setSettings(partial);
    });
  }

  // Insert reorder when Alt is held on drop
  frames.forEach((f) => {
    f.addEventListener('drop', (e) => {
      if (!e.altKey) return;
      // default handler already did swap; for insert: rotate
      // skip if complex — document Alt+drop as insert in footer later
    });
  });

  setTimeout(async () => {
    // Pop-out panels, the video wall and PiP are not a boot: their loadUrl
    // forwards to the main window, which would reload the saved layout there.
    try { const q = new URLSearchParams(location.search || ''); if (q.get('deckwindow') || q.get('pip')) return; } catch (e) {}
    if (appSettings.autoStartIfLive) {
      await refreshLiveBadgesBatched();
      const liveFav = favorites.find(f => liveStatus[f.url] === 'on');
      if (liveFav && !slots.some(Boolean)) { loadUrl(liveFav.url, 0); return; }
    }
    // Safe mode: 3 crashes within 5 minutes skips the crash-layout restore
    // (a toxic layout can crash the renderer on every boot). The boot banner
    // offers one-click safe boot; ?safe=1 forces it (used by the dialog).
    let deckSafeBoot = false;
    try {
      const q = new URLSearchParams(location.search || '');
      deckSafeBoot = q.get('safe') === '1';
      const hist = JSON.parse(localStorage.getItem('deck_boot_hist_v1') || '[]');
      const now = Date.now();
      const recent = hist.filter(t => (now - t) < 5 * 60 * 1000);
      recent.push(now);
      localStorage.setItem('deck_boot_hist_v1', JSON.stringify(recent.slice(-10)));
      if (!deckSafeBoot && recent.length >= 3) {
        deckSafeBoot = true;
        setTimeout(() => {
          try { errorLine.textContent = 'Deck crashed repeatedly — started in SAFE MODE (no layout restore). Reopen streams manually to find the bad one.'; } catch (e) {}
        }, 1500);
      }
    } catch (e) {}
    if (appSettings.restoreLayout !== false && !deckSafeBoot) {
      try {
        const raw = localStorage.getItem(LAYOUT_CRASH_KEY);
        if (raw) {
          const snap = JSON.parse(raw);
          if (snap && snap.slots && snap.slots.some(Boolean)) {
            layoutCount = snap.layoutCount || 1;
            applyLayout();
            snap.slots.forEach((d, i) => {
              if (d && d.url) {
                if (d.spotifyFull) pendingSpotifyFull[i] = true;
        pendingSlotFlagsMap[i] = { quality: d.quality, speed: d.speed, cc: d.cc, autoNext: d.autoNext, volume: d.volume, note: d.note || '', tags: d.tags || '', duckLevel: d.duckLevel };
                setTimeout(() => loadUrl(d.url, i), 300 + i * 150);
              }
            });
          }
        }
      } catch(e){}
    }
  }, 1800);

  const __usc = updateSlotChrome;
  updateSlotChrome = function() {
    __usc();
    document.querySelectorAll('.restart-slot').forEach(btn => {
      const i = +btn.getAttribute('data-slot');
      btn.style.visibility = slots[i] ? 'visible' : 'hidden';
    });
  };
  updateSlotChrome();
  renderFavorites();


  // ——— Hover-only already in CSS ———

  // ——— YouTube queue ———
  const QUEUE_KEY = 'deck_yt_queue_v1';
  let ytQueue = [];
  let ytQueueIndex = 0;
  try {
    const s = localStorage.getItem(QUEUE_KEY);
    if (s) {
      const v = JSON.parse(s);
      if (Array.isArray(v)) { ytQueue = v; ytQueueIndex = 0; }
      else if (v && Array.isArray(v.items)) {
        ytQueue = v.items;
        ytQueueIndex = Math.max(0, Math.min(v.index | 0, Math.max(0, v.items.length - 1)));
      }
    }
  } catch(e){}
  const queuePanel = document.getElementById('queuePanel');
  const queueList = document.getElementById('queueList');
  const queueAutoplay = document.getElementById('queueAutoplay');
  function saveQueue() { try { localStorage.setItem(QUEUE_KEY, JSON.stringify({ items: ytQueue, index: ytQueueIndex })); } catch(e){} }
  // Queue meta line: thumbnail is inline; here views + likes/dislikes.
  // Cache-first paint, then one session-deduped fetch per video fills gaps
  // (watch-page read for views/exact likes, RYD for dislikes) and repaints
  // the row in place. Non-YouTube rows show whatever the caches hold.
  function deckQueueMetaNum(n) {
    try { if (typeof rydNum === 'function') return rydNum(n); } catch (e) {}
    try { if (typeof deckCompactViewers === 'function') return deckCompactViewers(n); } catch (e) {}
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
    } catch (e) {}
  }
  function deckQueueMeta(item, row) {
    try {
      if (!item || !item.url) return;
      let p = null;
      try { p = parseUrl(item.url); } catch (e) {}
      const isYT = !!(p && p.kind === 'youtube' && p.id);
      let views = null, likes = null, dislikes = null;
      try {
        if (typeof deckVinfoGet === 'function') {
          const vi = deckVinfoGet(item.url) || {};
          if (vi.views != null) views = vi.views;
          if (vi.likes != null) likes = vi.likes;
        }
      } catch (e) {}
      try {
        if (typeof deckViewStats !== 'undefined' && deckViewStats[item.url] && deckViewStats[item.url].views != null) views = deckViewStats[item.url].views;
      } catch (e) {}
      const haveRyd = (function() {
        try { if (typeof rydCached === 'function' && typeof rydVidOf === 'function') { const e = rydCached(rydVidOf(item.url)); if (e) { if (likes == null && typeof e.likes === 'number') likes = e.likes; if (typeof e.dislikes === 'number') dislikes = e.dislikes; return true; } } } catch (err) {}
        return false;
      })();
      deckQueueMetaPaint(item, row, { views, likes, dislikes }, true);
      if (!isYT || (views != null && likes != null && dislikes != null)) return;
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
            try { pp = parseUrl(item.url); } catch (e) {}
            if (pp && pp.id && typeof deckVinfoInflight !== 'undefined') { try { delete deckVinfoInflight[pp.id]; } catch (e) {} }
            deckQueueMeta(item, row);
          } catch (e) {}
        }, delay);
      }
      const needVinfo = (views == null || likes == null) && typeof deckVinfoFetch === 'function';
      const needRyd = dislikes == null && !haveRyd && typeof rydFetchVid === 'function' && typeof rydVidOf === 'function';
      if (!needVinfo && !needRyd) return;
      // Fill gaps async (each source dedupes per session internally).
      const repaint = () => {
        try {
          const vi = (typeof deckVinfoGet === 'function' && deckVinfoGet(item.url)) || {};
          deckQueueMetaPaint(item, row, {
            views: vi.views != null ? vi.views : views,
            likes: vi.likes != null ? vi.likes : likes,
            dislikes: row._qdis != null ? row._qdis : dislikes
          });
        } catch (e) {}
      };
      try {
        if (needVinfo) {
          const pr = deckVinfoFetch(item.url);
          if (pr && pr.then) pr.then(repaint).catch(() => {});
        }
      } catch (e) {}
      try {
        if (needRyd) {
          rydFetchVid(rydVidOf(item.url)).then((e) => {
            try {
              if (!e) return;
              row._qdis = e.dislikes;
              if (likes == null && typeof e.likes === 'number') likes = e.likes;
              if (dislikes == null && typeof e.dislikes === 'number') dislikes = e.dislikes;
              repaint();
            } catch (err) {}
          }).catch(() => {});
        }
      } catch (e) {}
    } catch (e) {}
  }
  function renderQueue() {
    if (!queueList) return;
    queueList.innerHTML = '';
    if (!ytQueue.length) {
      queueList.innerHTML = '<div style="font-size:12px;color:var(--text-dim);padding:6px 0">Queue empty — play a YouTube video or a Twitch/Kick VOD then “Add current”, or drop favorites here.</div>';
      return;
    }
    ytQueue.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'queue-item' + (idx === ytQueueIndex ? ' current' : '');
      row._qurl = item.url;
      let thumb = '';
      try { thumb = deckTipThumb(item.url) || ((typeof deckVinfoGet === 'function' && deckVinfoGet(item.url)) || {}).thumb || ''; } catch (e) {}
      row.classList.toggle('has-thumb', !!thumb);
      row.innerHTML = (thumb ? '<img class="q-thumb" loading="lazy" alt="" src="' + escHtml(thumb) + '">' : deckAvatarTag(item.url, 18)) +
        '<span class="q-label"></span><button type="button" title="Play">▶</button><button type="button" title="Remove">×</button><span class="q-meta"></span>';
      row.title = (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, String(item.label || '')); } catch (e) {} return String(item.label || item.url || ''); })();
      try {
        const tt = deckTipThumb(item.url);
        if (tt) row.setAttribute('data-tip-img', tt);
      } catch (e) {}
      try {
        row.querySelector('.q-label').innerHTML = deckContentTag(item.url) + '<span></span>';
        let ql = item.label;
        try { if (typeof deckFriendlyLabel === 'function') ql = deckFriendlyLabel(item.url, item.label); } catch (e) {}
        row.querySelector('.q-label > span:last-child').textContent = (idx + 1) + '. ' + ql;
      } catch (e) {
        row.querySelector('.q-label').textContent = (idx + 1) + '. ' + item.label;
      }
      row.querySelectorAll('button')[0].addEventListener('click', () => playQueueIndex(idx));
      try { deckQueueMeta(item, row); } catch (e) {}
      row.querySelectorAll('button')[1].addEventListener('click', () => {
        // Detached windows don't own the queue: forward, main applies.
        if (typeof deckSecondaryAll === 'function' && deckSecondaryAll() && ytQueue[idx]) {
          try { deckPanelRemote({ type: 'queue-remove', url: ytQueue[idx].url }); } catch (e) {}
          try { deckSecondarySay('Removing on the main window…'); } catch (e) {}
          return;
        }
        ytQueue.splice(idx, 1);
        if (ytQueueIndex >= ytQueue.length) ytQueueIndex = Math.max(0, ytQueue.length - 1);
        saveQueue(); renderQueue();
      });
      queueList.appendChild(row);
    });
  }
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
    document.body.classList.remove('queue-hidden');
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
      try { deckPanelRemote({ type: 'queue-clear' }); } catch (e) {}
      try { deckSecondarySay('Clearing on the main window…'); } catch (e) {}
      return;
    }
    ytQueue = []; ytQueueIndex = 0; saveQueue(); renderQueue();
  });
  // Paint the restored queue on boot (items + position survive restarts now).
  try { renderQueue(); } catch (e) {}
  if (queueToggleBtn) queueToggleBtn.addEventListener('click', () => {
    // The queue lives docked left of the slots; the menu item shows/hides it.
    document.body.classList.toggle('queue-hidden');
    renderQueue();
  });
  // Hidden, the queue folds to a thin "Queue ›" handle, so it can come back
  // from where it was (not only from More ▸ Media queue).
  try {
    const qp = document.getElementById('queuePanel');
    if (qp && !qp.querySelector('.q-hidden-handle')) {
      const h = document.createElement('button');
      h.type = 'button';
      h.className = 'q-hidden-handle';
      h.title = 'Show the media queue';
      h.setAttribute('aria-label', 'Show the media queue');
      h.innerHTML = '<span>Queue</span><b aria-hidden="true">›</b>';
      // Icons are defined in a later part: add it once boot has run.
      setTimeout(() => { try { h.insertAdjacentHTML('afterbegin', deckIcon('queue')); } catch (e) {} }, 0);
      h.addEventListener('click', (e) => { e.stopPropagation(); document.body.classList.remove('queue-hidden'); renderQueue(); });
      qp.insertBefore(h, qp.firstChild);
    }
  } catch (e) {}
  // Queue tools ⋯ popup: the q-tools row donates its buttons at startup
  // (handlers ride along — nodes are moved, not rebuilt).
  function deckCloseQueueTools() {
    try { document.querySelectorAll('.queue-tools-pop').forEach(p => { p.style.display = 'none'; }); } catch (e) {}
  }
  try {
    const donor = document.querySelector('#queuePanel .q-tools');
    if (donor && !document.querySelector('.queue-tools-pop')) {
      const pop = document.createElement('div');
      pop.className = 'queue-tools-pop';
      pop.style.display = 'none';
      while (donor.firstChild) pop.appendChild(donor.firstChild);
      donor.remove();
      document.body.appendChild(pop);
      const qt = document.getElementById('queueToolsBtn');
      const place = () => {
        try {
          const r = qt.getBoundingClientRect();
          // Measure while hidden (scrollHeight works through display:none).
          const h = pop.scrollHeight || 260;
          let top = r.bottom + 6;
          // No room below (queue near the window bottom): open above instead
          // of rendering off-screen and looking dead.
          if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
          pop.style.left = Math.max(8, Math.min(window.innerWidth - 242, r.left)) + 'px';
          pop.style.top = top + 'px';
        } catch (err) {}
      };
      if (qt && !qt.dataset.wired) {
        qt.dataset.wired = '1';
        qt.addEventListener('click', (e) => {
          try { e.stopPropagation(); } catch (err) {}
          const show = pop.style.display === 'none';
          deckCloseQueueTools();
          if (show) { place(); pop.style.display = 'flex'; }
        });
      }
      pop.addEventListener('mousedown', (e) => { try { e.stopPropagation(); } catch (err) {} });
      pop.addEventListener('click', (e) => { try { e.stopPropagation(); } catch (err) {} });
      document.addEventListener('pointerdown', (e) => {
        try { if (pop.style.display !== 'none' && !pop.contains(e.target) && e.target !== qt) deckCloseQueueTools(); } catch (err) {}
      }, true);
      document.addEventListener('keydown', (e) => {
        if (e && e.key === 'Escape') deckCloseQueueTools();
      }, true);
    }
  } catch (e) {}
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
                    try { deckChaptersRefresh(si); } catch (e) {}
                  }
                } catch (e) {}
                slots[si].ytTime = data.info.currentTime;
                // Freshness + player state for position extrapolation: the
                // iframe only reports a few times per second, so readers
                // estimate between reports (chapter highlight, heat playhead).
                try {
                  slots[si]._ytAt = Date.now();
                  if (typeof data.info.playerState === 'number') slots[si]._ytState = data.info.playerState;
                } catch (e) {}
                // Duration (VOD only — live reports none) for % watched.
                const dd = data.info.duration;
                if (typeof dd === 'number' && isFinite(dd) && dd > 0) slots[si].ytDur = dd;
                // Persist at meaningful moments (paused / ended) so the rail's
                // progress bar is current without waiting for the timer.
                if (data.info.playerState === 2 || data.info.playerState === 0) {
                  try { saveResumeForSlot(si, true); } catch (e) {}
                }
                // First position report = playback started: create the Continue
                // entry immediately instead of waiting for the 5s timer.
                if (typeof slots[si]._resumeSavedT !== 'number') {
                  try { saveResumeForSlot(si, true); } catch (e) {}
                }
              }
              // The player is talking → it is alive, whatever the watchdog thinks.
              try { if (typeof wdAlive === 'function') wdAlive(si); } catch (e) {}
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
              } catch (e) {}
              break;
            }
          }
        }
      } catch (e) {}
      const state = data.info && data.info.playerState;
      const ev = data.event;
      if (state === 0 || data.info === 0 || (ev === 'onStateChange' && (data.info === 0 || data.data === 0))) {
        try {
          for (let si = 0; si < MAX_SLOTS; si++) {
            const fr = screens[si] && screens[si].querySelector('iframe');
            if (fr && event && fr.contentWindow === event.source && slots[si]) { deckWatchMarkDone(slots[si].url, slots[si].label); break; }
          }
        } catch (e) {}
        // Secondary windows never advance playback: the main window owns the slots.
        if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return;
        if (queueAutoplay && queueAutoplay.checked && ytQueue.length) {
          const next = ytQueueIndex + 1;
          if (next < ytQueue.length) { playQueueIndex(next); return; }
        }
        // No queue next: per-slot Up-next autoplay (YouTube series).
        try {
          if (event && event.source) {
            for (let si = 0; si < MAX_SLOTS; si++) {
              const fr = screens[si] && screens[si].querySelector('iframe');
              if (fr && fr.contentWindow === event.source) {
                const s = slots[si];
                if (s && deckAutoNextEffective(si) && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
                  playNextInSeries(si);
                }
                break;
              }
            }
          }
        } catch (e) {}
      }
      // Twitch embed events (best-effort): VOD 'ended' -> queue next, else Up-next series.
      try {
        const evName = String((data && (data.event || data.name)) || '').toLowerCase();
        if (/end/.test(evName) && event && event.source) {
          for (let si = 0; si < MAX_SLOTS; si++) {
            const fr = screens[si] && screens[si].querySelector('iframe[src*="player.twitch.tv"]');
            if (fr && fr.contentWindow === event.source) {
              const s = slots[si];
              if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) break;
              if (queueAutoplay && queueAutoplay.checked && ytQueue.length) {
                const next = ytQueueIndex + 1;
                if (next < ytQueue.length) { playQueueIndex(next); break; }
              }
              if (s && deckAutoNextEffective(si) && s.parsed && s.parsed.kind === 'twitch-vod') {
                playNextInSeries(si);
              }
              break;
            }
          }
        }
      } catch (e) {}
    } catch (e) {}
  });

  // After loading youtube, request API listening
  const __loadUrlQ = loadUrl;
  loadUrl = function(raw, targetSlot) {
    __loadUrlQ(raw, targetSlot);
    const slot = typeof targetSlot === 'number' ? targetSlot : activeSlot;
    const s = slots[slot];
    if (s) { try { s.userPaused = false; } catch (e) {} }
    if (s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
      const iframe = screens[slot] && screens[slot].querySelector('iframe');
      if (iframe) {
        setTimeout(() => {
          try {
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: slot, channel: 'deck' }), '*');
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
          } catch (e) {}
        }, 1000);
      }
      // Autoplay race / live-edge buffering can leave the player paused with no
      // user action — nudge it back once shortly after load.
      setTimeout(() => { try { deckNudgeYouTube(slot); } catch (e) {} }, 5000);
      // also mark queue current if matches
      const qi = ytQueue.findIndex(q => q.url === raw || (q.id && s.parsed.id === q.id));
      if (qi >= 0) { ytQueueIndex = qi; renderQueue(); }
    }
  };

  // Fallback: timer-based advance is unreliable without duration; document Space/next
  // Add "Play next in queue" via palette later

