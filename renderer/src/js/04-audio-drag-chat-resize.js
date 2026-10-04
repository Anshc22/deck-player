  // Mute — do NOT pause: only mute flags / postMessage mute
  document.querySelectorAll('.mute-slot').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMute(+btn.getAttribute('data-slot'));
    });
  });
  function updateSlotChrome() {
    try { deckSlotStatsPaint(); } catch (e) {}
    try { autoFitLayout(); } catch (e) {}
    try {
      for (let zi = 0; zi < MAX_SLOTS; zi++) { try { deckApplyZoom(zi); } catch (e) {} }
    } catch (e) {}
    document.querySelectorAll('.mute-slot').forEach(btn => {
      const i = +btn.getAttribute('data-slot');
      const s = slots[i];
      btn.style.visibility = s ? 'visible' : 'hidden';
      if (s) {
        const em = effectiveMuted(i);
        btn.classList.toggle('muted', em);
        btn.textContent = em ? '🔇' : '🔊';
        btn.title = em ? (s.muted ? 'Unmute (M)' : 'Audible via Solo only — click to mute fully') : 'Mute (M)';
      }
    });
    document.querySelectorAll('.slot-controls').forEach(bar => {
      const fr = bar.closest('.screen-frame');
      const i = fr ? +fr.getAttribute('data-slot') : -1;
      let solo = bar.querySelector('.solo-btn');
      if (!solo && i >= 0) {
        solo = document.createElement('button');
        solo.type = 'button';
        solo.className = 'solo-btn';
        solo.setAttribute('data-slot', String(i));
        solo.textContent = 'S';
        solo.addEventListener('click', (e) => {
          e.stopPropagation();
          toggleSolo(+solo.getAttribute('data-slot'));
        });
        const closeBtn = bar.querySelector('.close-slot');
        if (closeBtn) bar.insertBefore(solo, closeBtn);
        else bar.appendChild(solo);
      }
      if (solo) {
        const s = i >= 0 ? slots[i] : null;
        solo.style.visibility = s ? 'visible' : 'hidden';
        solo.classList.toggle('active', !!(s && s.solo));
        solo.title = (s && s.solo) ? 'Solo on — click to release (S)' : 'Solo: hear only this slot (S)';
      }
      // Slot settings popup (quality / speed / captions / up-next)
      let gear = bar.querySelector('.slot-settings-btn');
      if (!gear && i >= 0) {
        gear = document.createElement('button');
        gear.type = 'button';
        gear.className = 'slot-settings-btn';
        gear.setAttribute('data-slot', String(i));
        gear.textContent = '⚙';
        gear.addEventListener('click', (e) => {
          e.stopPropagation();
          openSlotPopup(+gear.getAttribute('data-slot'), gear);
        });
        const closeBtn = bar.querySelector('.close-slot');
        if (closeBtn) bar.insertBefore(gear, closeBtn);
        else bar.appendChild(gear);
      }
      if (gear) {
        const s = i >= 0 ? slots[i] : null;
        gear.style.visibility = s ? 'visible' : 'hidden';
        const parts = [];
        if (s && s.quality && s.quality !== 'auto') parts.push(s.quality + 'p');
        if (s && typeof s.speed === 'number' && s.speed !== 1) parts.push(s.speed + '×');
        if (s && s.cc) parts.push('CC');
        gear.title = parts.length ? 'Slot ' + (i + 1) + ': ' + parts.join(' · ') + ' — click for settings' : 'Slot settings: quality, speed, captions, up-next';
      }
    });
    document.querySelectorAll('.close-slot, .focus-btn').forEach(btn => {
      const i = +btn.getAttribute('data-slot');
      btn.style.visibility = slots[i] ? 'visible' : 'hidden';
    });
    for (let k = 0; k < MAX_SLOTS; k++) { try { updateSpotifySlotButtons(k); } catch (e) {} }
    try { deckPaintSlotLabels(); } catch (e) {}
  }
  // Editable labels + color-coded slots (persisted per URL).
  function deckSlotMetaAll() {
    try { return JSON.parse(localStorage.getItem('deck_slotmeta_v1') || '{}') || {}; } catch (e) { return {}; }
  }
  function deckSlotMetaKey(s) {
    try {
      if (!s) return null;
      if (s.url && /^https?:\/\//i.test(s.url)) return s.url;
      return null;
    } catch (e) { return null; }
  }
  function deckSlotMetaApply(slot, s) {
    try {
      const all = deckSlotMetaAll();
      const key = deckSlotMetaKey(s);
      if (!key || !all[key]) return;
      if (all[key].name) s.customLabel = String(all[key].name).slice(0, 24);
      if (all[key].color) s.color = String(all[key].color).slice(0, 16);
    } catch (e) {}
  }
  function deckSlotMetaSave(s) {
    try {
      const key = deckSlotMetaKey(s);
      if (!key) return;
      const all = deckSlotMetaAll();
      const cur = {};
      if (s.customLabel) cur.name = s.customLabel;
      if (s.color) cur.color = s.color;
      if (cur.name || cur.color) all[key] = cur;
      else delete all[key];
      localStorage.setItem('deck_slotmeta_v1', JSON.stringify(all));
    } catch (e) {}
  }
  function deckSlotDisplayName(i) {
    try {
      const s = slots[i];
      if (!s) return String(i + 1);
      if (s.customLabel) return s.customLabel;
      return String(i + 1);
    } catch (e) { return String(i + 1); }
  }
  function deckPaintSlotLabels() {
    try {
      document.querySelectorAll('.screen-frame').forEach(fr => {
        const i = +(fr.getAttribute('data-slot') || -1);
        if (i < 0) return;
        const s = slots[i];
        const lab = fr.querySelector('.slot-label');
        if (lab) {
          lab.textContent = deckSlotDisplayName(i);
          lab.title = s ? ((s.customLabel ? s.customLabel + '\n' : '') + (s.label || s.url || '')) : ('Slot ' + (i + 1));
          lab.style.cursor = s ? 'pointer' : '';
          if (!lab.dataset.wired) {
            lab.dataset.wired = '1';
            lab.addEventListener('click', (e) => {
              e.stopPropagation();
              const si = +(fr.getAttribute('data-slot') || -1);
              deckRenameSlot(si);
            });
          }
        }
        try {
          if (s && s.color) {
            fr.style.borderColor = s.color;
            if (lab) lab.style.color = s.color;
          } else {
            fr.style.borderColor = '';
            if (lab) lab.style.color = '';
          }
        } catch (e) {}
      });
    } catch (e) {}
  }
  async function deckRenameSlot(i) {
    try {
      const s = slots[i];
      if (!s) return;
      const cur = s.customLabel || '';
      const raw = await askText('Name for slot ' + (i + 1), cur || s.label || '');
      if (raw === null) return;
      const v = String(raw).trim().slice(0, 24);
      if (v) s.customLabel = v;
      else delete s.customLabel;
      deckSlotMetaSave(s);
      deckPaintSlotLabels();
      try { renderMixer(); } catch (e) {}
    } catch (e) {}
  }
  // Screen-reader labels on slot chrome + meters (decorative canvases get
  // role=img with a label). Runs once at boot; slots re-render in place.
  try {
    document.querySelectorAll('.screen-frame').forEach(f => {
      const i = +(f.getAttribute('data-slot') || 0);
      if (!f.hasAttribute('aria-label')) f.setAttribute('aria-label', 'Stream slot ' + (i + 1));
      f.setAttribute('role', 'region');
    });
    document.querySelectorAll('.mute-slot').forEach(b => {
      const i = b.getAttribute('data-slot');
      b.setAttribute('aria-label', 'Mute slot ' + ((+i || 0) + 1));
    });
    document.querySelectorAll('.solo-btn').forEach(b => {
      const i = b.getAttribute('data-slot');
      b.setAttribute('aria-label', 'Solo slot ' + ((+i || 0) + 1));
    });
    document.querySelectorAll('.slot-meter').forEach(cv => {
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', 'Slot audio level meter');
    });
    const playersEl2 = document.getElementById('players');
    if (playersEl2 && !playersEl2.hasAttribute('aria-label')) playersEl2.setAttribute('aria-label', 'Stream slots');
  } catch (e) {}
  function deckSetSlotColor(i, color) {
    try {
      const s = slots[i];
      if (!s) return;
      if (color) s.color = color;
      else delete s.color;
      deckSlotMetaSave(s);
      deckPaintSlotLabels();
    } catch (e) {}
  }
  // Universal audio engine: effective mute = flag OR (a Solo exists elsewhere).
  // Applies per guest type without restarting streams where possible.
  function effectiveMuted(i) {
    const s = slots[i];
    if (!s) return false;
    if (s.muted) return true;
    for (let k = 0; k < MAX_SLOTS; k++) {
      if (slots[k] && slots[k].solo) return !s.solo;
    }
    // Audio focus rule: solo the active slot.
    try {
      if (typeof deckAudioFocus === 'function' && deckAudioFocus() === 'solo' && i !== activeSlot) return true;
    } catch (e) {}
    return false;
  }
  function applyAudioState(i) {
    const s = slots[i];
    if (!s || !screens[i]) return;
    const m = effectiveMuted(i);
    if (s._appliedMuted === m) return;
    s._appliedMuted = m;
    const wb = screens[i].querySelector('webview');
    if (wb && s.parsed && s.parsed.kind === 'spotify') {
      try { if (typeof wb.setAudioMuted === 'function') wb.setAudioMuted(m); } catch (err) {}
      return;
    }
    const media = screens[i].querySelector('video, audio');
    if (media && s.parsed && s.parsed.kind && (s.parsed.kind.startsWith('local') || s.parsed.kind === 'kick-vod' || s.parsed.kind === 'twitch-vod')) {
      // Routed through the per-slot WebAudio graph (true gain scaling).
      try { deckAttachSlotAudio(i); } catch (err) {}
      try { deckApplySlotAudio(i); } catch (err) {}
      return;
    }
    const iframe = screens[i].querySelector('iframe');
    if (!iframe) return;
    if (s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
      try {
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: m ? 'mute' : 'unMute', args: [] }), '*');
      } catch (err) {}
      return;
    }
    // Twitch Embed-API VODs mute silently through the player object.
    try {
      const twc = screens[i].querySelector('.twapi-wrap');
      if (twc && twc._twPlayer && !twc._twApiFailed) {
        try { twc._twPlayer.setMuted(m); } catch (err) {}
        return;
      }
    } catch (err) {}
    // Twitch/Kick live embeds: mute inside the player — never reload the stream.
    // (Rewriting iframe.src with muted= rebuffers, reconnects chat and repeats
    // pre-rolls; the in-frame mute touches only the <video> element.)
    if (s.parsed && (s.parsed.kind === 'twitch' || s.parsed.kind === 'kick')) {
      const fr = screens[i] && screens[i].querySelector('iframe');
      if (fr && window.deck && window.deck.setSlotMute) {
        try {
          const crit = { kind: s.parsed.kind, channel: s.parsed.channel, video: s.parsed.video, id: s.parsed.id, src: fr.src };
          s._slotMuteWant = m;
          window.deck.setSlotMute({ embed: crit, muted: m }).then((r) => {
            try { if (s._slotMuteWant === m && r && r.ok && r.frames === 0) muteReloadFallback(i); } catch (e) {}
          }).catch(() => { try { if (s._slotMuteWant === m) muteReloadFallback(i); } catch (e) {} });
          return;
        } catch (e) {}
      }
    }
    muteReloadFallback(i);
  }
  function muteReloadFallback(i) {
    const s = slots[i];
    if (!s || !screens[i]) return;
    const m = effectiveMuted(i);
    const fr = screens[i].querySelector('iframe');
    if (!fr) return;
    try {
      const u = new URL(fr.src);
      u.searchParams.set('muted', m ? 'true' : 'false');
      u.searchParams.set('autoplay', 'true');
      fr.src = u.toString();
    } catch (e) {
      screens[i].innerHTML = '';
      screens[i].appendChild(buildIframe(s.parsed, m));
    }
  }
  function applyAudioStates() {
    for (let k = 0; k < MAX_SLOTS; k++) { try { applyAudioState(k); } catch (e) {} }
  }
  function toggleMute(i) {
    const s = slots[i];
    if (!s) return;
    s.muted = !s.muted;
    // An explicit manual unmute releases a forced background ad-mute, so a
    // later ad-end does not re-mute over the user's decision.
    if (!s.muted) { try { delete s._bgMuted; } catch (e) {} }
    applyAudioStates();
    updateSlotChrome();
  }
  function toggleSolo(i) {
    const s = slots[i];
    if (!s) return;
    s.solo = !s.solo;
    applyAudioStates();
    updateSlotChrome();
    const anySolo = slots.some(x => x && x.solo);
    if (anySolo) errorLine.textContent = 'Solo on — only highlighted slots audible (S toggles, Shift+M resets)';
  }
  function toggleMuteAll() {
    const anyAudible = slots.some((s, i) => s && !effectiveMuted(i));
    slots.forEach(s => { if (s) { s.muted = anyAudible; s.solo = false; } });
    applyAudioStates();
    updateSlotChrome();
    errorLine.textContent = anyAudible ? 'All slots muted' : 'All slots unmuted';
  }
  function bumpVolume(i, delta) {
    const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
    if (!sl) return;
    sl.value = Math.max(0, Math.min(100, parseInt(sl.value, 10) + delta));
    sl.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // Theater keeps its own element sizes (chat width, stage height), saved
  // separately from the home layout so each mode remembers its own.
  function deckTheaterSizes(save) {
    try {
      if (save) {
        localStorage.setItem('deck_chat_width_theater', String(Math.round(chatWidth)));
        localStorage.setItem('deck_stage_height_theater', stageHeight ? String(Math.round(stageHeight)) : 'auto');
      } else {
        const w = parseInt(localStorage.getItem('deck_chat_width_theater'), 10);
        if (!isNaN(w)) chatWidth = Math.min(720, Math.max(180, w));
        const sh = localStorage.getItem('deck_stage_height_theater');
        stageHeight = (sh && sh !== 'auto') ? (parseInt(sh, 10) || null) : null;
        applyChatWidth(); applyStageHeight();
      }
    } catch (e) {}
  }
  function toggleTheater() {
    const on = document.body.classList.toggle('theater');
    const tb = document.getElementById('theaterBtn');
    if (tb) tb.classList.toggle('active', on);
    try {
      if (on) {
        // Leaving home: home sizes are already saved by the resizers.
        deckTheaterSizes(false);
      } else {
        // Leaving theater: persist theater sizes, restore home sizes.
        deckTheaterSizes(true);
        try {
          const w = parseInt(localStorage.getItem('deck_chat_width'), 10);
          if (!isNaN(w)) chatWidth = Math.min(720, Math.max(180, w));
          const sh = localStorage.getItem('deck_stage_height');
          stageHeight = (sh && sh !== 'auto') ? (parseInt(sh, 10) || null) : null;
          applyChatWidth(); applyStageHeight();
        } catch (e) {}
      }
    } catch (e) {}
    errorLine.textContent = on ? 'Theater mode — press T or Esc to exit' : 'Theater off';
    let ex = document.getElementById('theaterExitBtn');
    if (!ex) {
      ex = document.createElement('button');
      ex.type = 'button';
      ex.id = 'theaterExitBtn';
      ex.textContent = '✕ Exit theater (T / Esc)';
      ex.addEventListener('click', () => { if (document.body.classList.contains('theater')) toggleTheater(); });
      document.body.appendChild(ex);
    }
  }

  // Drag reorder slots — allow overwriting any slot including 0
  let dragFrom = null;
  function deckClearGhosts() {
    try { document.querySelectorAll('.drop-catcher[data-ghost]').forEach(c => c.removeAttribute('data-ghost')); } catch (e) {}
  }
  function deckSlotShortName(i) {
    try {
      const s = slots[i];
      if (!s) return 'Empty ' + (i + 1);
      return String(s.label || s.kind || ('Slot ' + (i + 1))).slice(0, 40);
    } catch (e) { return 'Slot ' + (i + 1); }
  }
  frames.forEach((f) => {
    f.addEventListener('dragstart', (e) => {
      const i = +f.getAttribute('data-slot');
      if (i >= layoutCount) { e.preventDefault(); return; }
      // Allow dragging empty slots too for swap, but prefer loaded
      dragFrom = i;
      f.classList.add('dragging-slot');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'slot:' + i);
      e.dataTransfer.setData('application/x-deck-slot', String(i));
    });
    f.addEventListener('dragend', () => {
      f.classList.remove('dragging-slot');
      frames.forEach(x => x.classList.remove('drag-over'));
      deckClearGhosts();
      dragFrom = null;
    });
    f.addEventListener('dragover', (e) => {
      e.preventDefault();
      // Cursor + drop must agree with what the source allows: slot swaps
      // drag with effectAllowed='move', everything else (queue, favorites,
      // recent, links, files) with 'copy'. A hardcoded 'move' here shows
      // the 🚫 cursor over every copy-drag and Chrome rejects the drop.
      try {
        const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
        e.dataTransfer.dropEffect = types.indexOf('application/x-deck-slot') >= 0 ? 'move' : 'copy';
      } catch (err) { try { e.dataTransfer.dropEffect = 'copy'; } catch (e2) {} }
      const i = +f.getAttribute('data-slot');
      if (i < layoutCount) f.classList.add('drag-over');
      // Live ghost: name both sides of the pending swap on the hovered target.
      try {
        deckClearGhosts();
        if (dragFrom != null && dragFrom !== i && i < layoutCount) {
          const c = f.querySelector('.drop-catcher');
          if (c) c.setAttribute('data-ghost', '⇄ ' + deckSlotShortName(dragFrom) + '  ↔  ' + deckSlotShortName(i));
        }
      } catch (err) {}
    });
    f.addEventListener('dragleave', () => { f.classList.remove('drag-over'); deckClearGhosts(); });
    f.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      f.classList.remove('drag-over');
      deckClearGhosts();
      const to = +f.getAttribute('data-slot');
      if (to >= layoutCount) return;

      // Favorite URL drop?
      const favUrl = e.dataTransfer.getData('application/x-deck-fav') || '';
      if (favUrl) {
        loadUrl(favUrl, to);
        return;
      }

      let from = dragFrom;
      const raw = e.dataTransfer.getData('application/x-deck-slot') || e.dataTransfer.getData('text/plain') || '';
      if (from == null && raw.startsWith('slot:')) from = parseInt(raw.slice(5), 10);
      if (from == null || isNaN(from) || from === to || from >= layoutCount) return;

      const tmp = slots[from];
      slots[from] = slots[to];
      slots[to] = tmp;
      renderSlot(from);
      renderSlot(to);
      if (activeSlot === from) setActiveSlot(to);
      else if (activeSlot === to) setActiveSlot(from);
      if (activeChatTab === from) activeChatTab = to;
      else if (activeChatTab === to) activeChatTab = from;
      refreshChats();
      updateStatus();
      updateSlotPicker();
      updateSlotChrome();
    });
  });

  function renderSlot(i) {
    const s = slots[i];
    if (!s) { try { destroySlotMedia(i); } catch (e) {} screens[i].innerHTML = emptyHtml(i); setHealth(i, null); return; }
    // A rebuilt player loses applied caps/pauses (fresh embed), so drop the
    // stale flags instead of showing a badge for a state that no longer holds.
    try { s._qCap = null; s.bwPaused = false; s._avApplied = false; } catch (e) {}
    try { destroySlotMedia(i); } catch (e) {}
    screens[i].innerHTML = '';
    screens[i].appendChild(buildIframe(s.parsed, !!s.muted));
    try { if (typeof wdAttach === 'function') wdAttach(i, screens[i].querySelector('iframe, webview, video, audio')); } catch (e) {}
    try { deckAttachSlotAudio(i); } catch (e) {}
    try { deckChaptersRefresh(i); } catch (e) {}
    try { deckSlotStatsRefreshAll(); } catch (e) {}
    setHealth(i, 'ok');
  }
  // Health indicator (heuristic: iframe load events)
  function setHealth(i, state) {
    const el = document.getElementById('health' + i);
    if (!el) return;
    if (!state) { el.className = 'health'; el.textContent = ''; return; }
    el.className = 'health show ' + state;
    el.textContent = state === 'ok' ? '●' : (state === 'warn' ? '◐' : '○');
    el.title = state === 'ok' ? 'Embed loaded' : (state === 'warn' ? 'Loading…' : 'Problem');
  }
  function wireHealth(i, iframe) {
    setHealth(i, 'warn');
    try { if (typeof wdAttach === 'function') wdAttach(i, iframe); } catch (e) {}
    iframe.addEventListener('load', () => setHealth(i, 'ok'));
    iframe.addEventListener('error', () => setHealth(i, 'bad'));
    setTimeout(() => {
      const el = document.getElementById('health' + i);
      if (!el || !el.classList.contains('warn')) return;
      // Never clear a bandwidth/quality badge that landed after this load.
      try {
        const s = slots[i];
        if (s && (s._qCap || s.bwPaused)) return;
        if (/^(Q↓|⏸|BW)/.test(el.textContent || '')) return;
      } catch (e) {}
      setHealth(i, 'ok');
    }, 4000);
  }

  // Chat visibility / mode
  let chatVisible = true;
  try { const v = localStorage.getItem('deck_chat_visible'); if (v !== null) chatVisible = v === '1'; } catch (e) {}
  function setChatVisible(v) {
    chatVisible = !!v;
    if (typeof stage !== 'undefined' && stage) stage.classList.toggle('chat-hidden', !chatVisible);
    const btn = document.getElementById('chatToggle');
    // One label; the state is the pressed look (aria-pressed / .active).
    if (btn) {
      const ic = btn.querySelector(':scope > .dk-ic');
      btn.textContent = 'Chat';
      if (ic) btn.insertBefore(ic, btn.firstChild);
      btn.classList.toggle('active', chatVisible);
      btn.setAttribute('aria-pressed', chatVisible ? 'true' : 'false');
      btn.title = chatVisible ? 'Chat is showing — click to hide it' : 'Chat is hidden — click to show it';
    }
    try { localStorage.setItem('deck_chat_visible', chatVisible ? '1' : '0'); } catch (e) {}
  }
  function applyChatVisibility() { setChatVisible(chatVisible); }
  applyChatVisibility();
  if (typeof chatToggle !== 'undefined' && chatToggle) {
    chatToggle.addEventListener('click', () => setChatVisible(!chatVisible));
  }
  try { const m = localStorage.getItem('deck_chat_mode'); if (m === 'overlay' || m === 'side') chatMode = m; } catch (e) {}
  function applyChatMode() {
    stage.classList.toggle('chat-overlay', chatMode === 'overlay');
    try {
      const el = document.getElementById('setChatMode');
      if (el) el.value = chatMode;
    } catch (e) {}
  }
  applyChatMode();
  chatAllToggle.addEventListener('click', () => {
    chatStackAll = chatStackAll === 'stack' ? 'grid' : (chatStackAll === 'grid' ? 'merged' : (chatStackAll === 'merged' ? 'tabs' : 'stack'));
    try { localStorage.setItem('deck_chat_view', chatStackAll); } catch (e) {}
    applyChatViewLabel();
    refreshChats();
  });
  function applyChatViewLabel() {
    const labels = { tabs: 'Chats: tabs', stack: 'Chats: stack', grid: 'Chats: grid', merged: 'Chats: merged' };
    chatAllToggle.textContent = labels[chatStackAll] || labels.tabs;
    chatAllToggle.classList.toggle('active', chatStackAll !== 'tabs');
  }
  try {
    const v = localStorage.getItem('deck_chat_view');
    chatStackAll = (v === 'stack' || v === 'merged' || v === 'grid') ? v : (chatStackAll === true || chatStackAll === 'stack' ? 'stack' : 'tabs');
  } catch (e) { if (!chatStackAll) chatStackAll = 'tabs'; }
  applyChatViewLabel();
  try {
    const o = parseInt(localStorage.getItem('deck_chat_opacity'), 10);
    if (!isNaN(o)) { chatOpacity.value = o; document.documentElement.style.setProperty('--chat-opacity', (o/100).toFixed(2)); }
  } catch (e) {}
  chatOpacity.addEventListener('input', () => {
    const v = parseInt(chatOpacity.value, 10);
    document.documentElement.style.setProperty('--chat-opacity', (v/100).toFixed(2));
    try { localStorage.setItem('deck_chat_opacity', String(v)); } catch (e) {}
  });

  // Width + height resize
  let chatWidth = 320;
  try { const w = parseInt(localStorage.getItem('deck_chat_width'), 10); if (!isNaN(w)) chatWidth = Math.min(720, Math.max(180, w)); } catch (e) {}
  function applyChatWidth() { document.documentElement.style.setProperty('--chat-width', chatWidth + 'px'); }
  applyChatWidth();
  let resizing = false, resizeStartX = 0, resizeStartWidth = 0;
  resizer.addEventListener('mousedown', (e) => {
    resizing = true; resizeStartX = e.clientX; resizeStartWidth = chatPanel.getBoundingClientRect().width;
    resizer.classList.add('dragging'); document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none'; e.preventDefault();
    try { if (resizer.setPointerCapture && e.pointerId != null) resizer.setPointerCapture(e.pointerId); } catch (err) {}
  });
  let stageHeight = null;
  try { const sh = localStorage.getItem('deck_stage_height'); if (sh && sh !== 'auto') { const n = parseInt(sh,10); if (!isNaN(n)&&n>=200) stageHeight=n; } } catch(e){}
  // A fixed stage taller than the available column overlaps the controls bar
  // and hides the video bottom (opaque inputs paint over the frame). So the
  // stored value is only a *want*: the effective height is fixed when it fits,
  // otherwise flex-auto (which always fits and self-heals on regrow).
  function maxStageHeight() {
    try {
      const wrap = document.querySelector('.stage-wrap');
      const vrz = document.getElementById('vResizer');
      if (!wrap) return 1400;
      return Math.max(0, Math.floor(wrap.clientHeight - (vrz ? vrz.offsetHeight : 0) - 8));
    } catch (e) { return 1400; }
  }
  function effectiveStageHeight() {
    if (!stageHeight || stageHeight < 200) return null;
    const avail = maxStageHeight();
    if (stageHeight <= avail) return stageHeight;
    return avail >= 200 ? Math.floor(avail) : null;
  }
  function applyStageHeight() {
    const eff = effectiveStageHeight();
    if (eff) {
      stage.style.height = eff + 'px'; stage.style.flex = '0 0 auto';
      stage.classList.add('has-fixed-height');
      document.documentElement.style.setProperty('--stage-height', eff + 'px');
    } else {
      stage.style.height = ''; stage.style.flex = ''; stage.classList.remove('has-fixed-height');
      document.documentElement.style.setProperty('--stage-height', 'auto');
    }
  }
  applyStageHeight();
  // Re-evaluate when the window shrinks or the column layout changes.
  // Synchronous: rAF can starve in a background/occluded window, and RO
  // notifications are already async-delivered.
  let __clamping = false;
  function queueClamp() {
    if (__clamping) return;
    __clamping = true;
    try { applyStageHeight(); } catch (e) {}
    __clamping = false;
  }
  window.addEventListener('resize', queueClamp);
  try {
    const __wrap = document.querySelector('.stage-wrap');
    if (__wrap && typeof ResizeObserver !== 'undefined') {
      let __lastW = 0;
      new ResizeObserver(() => {
        const w = __wrap.clientHeight || 0;
        if (Math.abs(w - __lastW) > 2) { __lastW = w; queueClamp(); }
      }).observe(__wrap);
    }
  } catch (e) {}
  let vResizing = false, vStartY = 0, vStartH = 0;
  vResizer.addEventListener('mousedown', (e) => {
    vResizing = true; vStartY = e.clientY; vStartH = stage.getBoundingClientRect().height;
    vResizer.classList.add('dragging'); document.body.style.cursor = 'ns-resize'; document.body.style.userSelect = 'none';
    try { if (vResizer.setPointerCapture && e.pointerId != null) vResizer.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault(); e.stopPropagation();
  });
  window.addEventListener('mousemove', (e) => {
    if (resizing) { chatWidth = Math.min(720, Math.max(180, resizeStartWidth + (resizeStartX - e.clientX))); applyChatWidth(); }
    if (vResizing) {
      stageHeight = Math.max(200, Math.min(1400, Math.round(vStartH + (e.clientY - vStartY))));
      applyStageHeight();
    }
  });
  window.addEventListener('mouseup', (ev) => {
    try { if (ev && ev.pointerId != null) { if (resizer.releasePointerCapture) resizer.releasePointerCapture(ev.pointerId); } } catch (e) {}
    try { if (ev && ev.pointerId != null) { if (vResizer.releasePointerCapture) vResizer.releasePointerCapture(ev.pointerId); } } catch (e) {}
    const theater = document.body.classList.contains('theater');
    if (resizing) {
      resizing = false; resizer.classList.remove('dragging'); document.body.style.cursor = ''; document.body.style.userSelect = '';
      try { localStorage.setItem(theater ? 'deck_chat_width_theater' : 'deck_chat_width', String(Math.round(chatWidth))); } catch(e){}
    }
    if (vResizing) {
      vResizing = false; vResizer.classList.remove('dragging'); document.body.style.cursor = ''; document.body.style.userSelect = '';
      try { localStorage.setItem(theater ? 'deck_stage_height_theater' : 'deck_stage_height', stageHeight ? String(Math.round(stageHeight)) : 'auto'); } catch(e){}
    }
  });
  resizer.addEventListener('dblclick', () => { chatWidth = 320; applyChatWidth(); try { localStorage.setItem(document.body.classList.contains('theater') ? 'deck_chat_width_theater' : 'deck_chat_width','320'); } catch(e){} });
  vResizer.addEventListener('dblclick', () => { stageHeight = null; applyStageHeight(); try { localStorage.setItem(document.body.classList.contains('theater') ? 'deck_stage_height_theater' : 'deck_stage_height','auto'); } catch(e){} });


  // QA / automation seams: load a slot, read its embed src, toggle its mute,
  // read its slot-chrome pills.
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      loadSlot: (u, i) => { try { loadUrl(u, i); return true; } catch (e) { return false; } },
      slotSrc: (i) => { try { const fr = screens[i] && screens[i].querySelector('iframe'); return fr ? fr.src : ''; } catch (e) { return ''; } },
      muteSlot: (i) => { try { toggleMute(i); return !!(slots[i] && slots[i]._appliedMuted); } catch (e) { return 'err'; } },
      slotPills: (i) => { try { const fr = (typeof pbFrameEl === 'function') ? pbFrameEl(i) : null; if (!fr) return []; return Array.from(fr.querySelectorAll('.pb-pills .pb-pill')).map((el) => el.className + '|' + el.textContent); } catch (e) { return []; } }
    });
  } catch (e) {}
