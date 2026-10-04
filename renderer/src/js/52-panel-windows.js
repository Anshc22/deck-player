  // ═══ Detachable panel windows: VOD browser, Up-next, History, Playlists, ═══
  // Media queue and Library as native windows for any display.
  // Same renderer (?deckwindow=panel&panel=<id>), same origin → shared
  // localStorage, so every collection works natively. Only slot loading
  // crosses to the main window (loadUrl forward); cross-window freshness
  // comes from storage events + focus re-reads + wall-state slot mirrors.
  const DECK_PANELS = {
    vod: { label: 'VOD browser' },
    related: { label: 'Up next' },
    history: { label: 'History & stats' },
    playlists: { label: 'Playlists' },
    queue: { label: 'Media queue' },
    library: { label: 'Library' },
    transcript: { label: 'Transcript' },
    airecap: { label: 'AI recap' },
    mem: { label: 'Memory usage' }
  };
  function deckPanelParams() {
    let q = {};
    try {
      const u = new URLSearchParams(location.search);
      q = { panel: (u.get('panel') || '').toLowerCase(), slot: u.get('slot'), url: u.get('url') || '', channel: u.get('channel') || '', platform: (u.get('platform') || '').toLowerCase(), search: u.get('search') || '' };
      if (q.slot !== null && q.slot !== '') q.slot = Math.max(0, parseInt(q.slot, 10) || 0);
      else q.slot = null;
    } catch (e) {}
    return q;
  }
  function deckIsPanelWindow() {
    try { return DECK25_SECONDARY && deckSecondaryMode() === 'panel'; } catch (e) { return false; }
  }
  function deckPanelRemote(cmd) {
    try { if (window.deck && window.deck.sendRemoteCmd) window.deck.sendRemoteCmd(cmd); } catch (e) {}
  }
  // Panel windows own no player: timestamp clicks (transcript / recap)
  // forward the seek to the main window, which owns the real slot.
  const __deckSeekSlotPanel = deckSeekSlot;
  deckSeekSlot = function(i, sec) {
    try { if (deckSecondaryAll()) { deckPanelRemote({ type: 'seek', slot: i, sec: sec }); return true; } } catch (e) {}
    return __deckSeekSlotPanel(i, sec);
  };
  // Any non-main window: native panels (deckwindow=panel), video wall,
  // control deck, and PiP (?pip=1, which carries no deckwindow flag).
  function deckIsPipWindow() {
    try { return new URLSearchParams(location.search).get('pip') === '1'; } catch (e) { return false; }
  }
  function deckSecondaryAll() {
    try { if (typeof DECK25_SECONDARY !== 'undefined' && DECK25_SECONDARY) return true; } catch (e) {}
    return deckIsPipWindow();
  }
  // Local feedback for forwarded actions (the main window reports the truth).
  function deckSecondarySay(msg) {
    try {
      const pb = document.getElementById('pbStatus');
      if (pb) { pb.textContent = msg; clearTimeout(pb._t); pb._t = setTimeout(() => { pb.textContent = ''; }, 4000); return; }
      const ws = document.getElementById('wallStatus');
      if (ws) { ws.textContent = msg; return; }
      if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = msg;
    } catch (e) {}
  }
  // Secondary windows never own shared collections: every queue mutation
  // forwards to the main window (fresh state, persist, render). The main
  // window's save then reaches us through the storage/focus resync above.
  // Without this, a panel/wall click would push onto a stale in-memory copy
  // and overwrite the main queue — the add silently "vanishing".
  function deckSecondaryQueueBoot() {
    if (!deckSecondaryAll() || deckSecondaryQueueBoot._done) return;
    deckSecondaryQueueBoot._done = true;
    try {
      deckQueueAddItem = function(url, label, extra) {
        if (!url) return 'bad';
        try { deckPanelRemote({ type: 'queue-add', url, title: label || '' }); } catch (e) {}
        return 'added';
      };
    } catch (e) {}
    try {
      deckQueueReport = function(res, what) {
        const r = Array.isArray(res) ? res : [];
        const n = r.filter(x => x === 'added').length, d = r.filter(x => x === 'dup').length;
        deckSecondarySay(n ? ('Sent ' + (n === 1 && what ? what : n + ' item' + (n === 1 ? '' : 's')) + ' to the main queue.') : (d ? 'Already in the main queue.' : 'Nothing playable to queue there.'));
        return r;
      };
    } catch (e) {}
    try {
      saveQueue = function() {
        // Never persist a stale copy over the main window's queue: refresh.
        try { deckPanelResync(); } catch (e) {}
        return false;
      };
    } catch (e) {}
    try {
      const __pqIdxSec = playQueueIndex;
      playQueueIndex = function(idx) {
        if (!deckSecondaryAll()) return __pqIdxSec.apply(this, arguments);
        const it = ytQueue[idx];
        if (!it) return;
        try { deckPanelRemote({ type: 'queue-play', url: it.url, index: idx }); } catch (e) {}
        deckSecondarySay('Playing on the main window.');
      };
    } catch (e) {}
  }
  // Re-read shared collections (another window may have written them).
  function deckPanelResync() {
    try {
      const g = (k, dflt) => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : dflt; } catch (e) { return dflt; } };
      try {
        const v = g('deck_yt_queue_v1', null);
        if (Array.isArray(v)) { ytQueue = v; ytQueueIndex = 0; }
        else if (v && Array.isArray(v.items)) { ytQueue = v.items; ytQueueIndex = Math.max(0, Math.min(v.index | 0, Math.max(0, v.items.length - 1))); }
      } catch (e) {}
      try { const f = g('deck_favorites_v1', null); if (Array.isArray(f)) favorites = f; } catch (e) {}
      try { const w = g('deck_watchlater_v1', null); if (Array.isArray(w)) watchLater = w; } catch (e) {}
      try { const p = g('deck_playlists_v1', null); if (p && typeof p === 'object') deckPlaylists = p; } catch (e) {}
      try { const h = g('deck_history_v2', null); if (h && h.days) deckHist = h; } catch (e) {}
    } catch (e) {}
  }
  // Mirror main-window slots so panels that read slots[] (Up-next) work.
  let deckPanelSlotsSig = '';
  function deckPanelRenderState(state) {
    try {
      if (!deckIsPanelWindow()) return false;
      DECK25.panelState = state;
      const slim = (state.slots || []).map(s => s ? (s.url || '') : '');
      const sig = slim.join('|') + '#' + (state.activeSlot || 0);
      if (sig !== deckPanelSlotsSig) {
        deckPanelSlotsSig = sig;
        try {
          slots.length = 0;
          slim.forEach(u => {
            if (!u) { slots.push(null); return; }
            let parsed = null;
            try { parsed = parseUrl(u); } catch (e) {}
            slots.push({ url: u, label: '', kind: (parsed && parsed.kind) || '', parsed: parsed, muted: false });
          });
        } catch (e) {}
        try {
          const want = Math.max(0, Math.min(MAX_SLOTS - 1, state.activeSlot || 0));
          if (want !== activeSlot && typeof setActiveSlot === 'function') setActiveSlot(want);
        } catch (e) {}
        const p = deckPanelParams().panel;
        if (p === 'related') { try { deckRelatedRefreshSoon(); } catch (e) {} }
        // Transcript / recap follow the mirrored slot: re-render (guarded
        // by vid so mid-read state is never reset).
        if (p === 'transcript' || p === 'airecap') { try { deckPanelRepaint(p); } catch (e) {} }
      }
      return true;
    } catch (e) { return false; }
  }
  function deckPanelBar(panel, title) {
    let bar = document.getElementById('panelBar');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'panelBar';
    bar.innerHTML =
      '<span class="pb-title"></span>' +
      '<button type="button" class="pb-btn" id="pbSlot" title="Target slot for Play (also follows the main window)">Slot 1</button>' +
      '<button type="button" class="pb-btn" id="pbDisplay" title="Move this window to the next display">⧉ Display</button>' +
      '<button type="button" class="pb-btn" id="pbTop" title="Keep on top">○ Top</button>' +
      '<button type="button" class="pb-btn" id="pbClose" title="Close this window">✕</button>' +
      '<span class="pb-status" id="pbStatus"></span>';
    document.body.appendChild(bar);
    bar.querySelector('.pb-title').textContent = title;
    const say = (t) => { const s = bar.querySelector('#pbStatus'); if (s) { s.textContent = t; clearTimeout(s._t); s._t = setTimeout(() => { s.textContent = ''; }, 4000); } };
    const paintSlot = () => {
      try { bar.querySelector('#pbSlot').textContent = 'Slot ' + ((typeof activeSlot === 'number' ? activeSlot : 0) + 1); } catch (e) {}
    };
    paintSlot();
    bar.querySelector('#pbSlot').addEventListener('click', () => {
      try {
        const next = ((typeof activeSlot === 'number' ? activeSlot : 0) + 1) % MAX_SLOTS;
        if (typeof setActiveSlot === 'function') setActiveSlot(next);
        deckPanelRemote({ type: 'slot', slot: next });
        paintSlot();
      } catch (e) {}
    });
    bar.querySelector('#pbDisplay').addEventListener('click', async () => {
      try {
        if (!window.deck || !window.deck.moveWindowDisplay) { say('Move needs the desktop build'); return; }
        const r = await window.deck.moveWindowDisplay('panel:' + panel);
        say(r && r.ok ? 'Moved to display ' + ((r.display || 0) + 1) + ' of ' + (r.displays || '?') : 'Move failed: ' + ((r && r.error) || 'unknown'));
      } catch (e) { say('Move failed'); }
    });
    bar.querySelector('#pbTop').addEventListener('click', async (e) => {
      try {
        if (!window.deck || !window.deck.setPanelOnTop) return;
        const r = await window.deck.setPanelOnTop(panel);
        if (r && r.ok) e.target.textContent = r.onTop ? '● Top' : '○ Top';
      } catch (err) {}
    });
    bar.querySelector('#pbClose').addEventListener('click', () => {
      try { if (window.deck && window.deck.closePanelWindow) window.deck.closePanelWindow(panel); } catch (e) { try { window.close(); } catch (_) {} }
    });
    // Cross-window freshness: re-read shared storage on focus + writes.
    try {
      window.addEventListener('focus', () => { try { deckPanelResync(); deckPanelRepaint(panel); } catch (e) {} });
      window.addEventListener('storage', () => { try { deckPanelResync(); deckPanelRepaint(panel); } catch (e) {} });
    } catch (e) {}
    return bar;
  }
  // ——— Transcript + AI recap panels ———
  // Same content and interactions as the modals (search, click-to-seek,
  // copy, paste), rendered statically into the panel window. Seeks cross
  // to the main window via the deckSeekSlot wrapper above.
  function deckPanelVid(q) {
    try {
      if (q && q.url) {
        const p = parseUrl(q.url);
        if (p && p.kind === 'youtube' && p.id) return { vid: p.id, slot: null };
      }
    } catch (e) {}
    try {
      const si = (q && q.slot != null) ? q.slot : activeSlot;
      const s = slots[si];
      if (s && s.parsed && s.parsed.kind === 'youtube' && s.parsed.id) return { vid: s.parsed.id, slot: si };
    } catch (e) {}
    return null;
  }
  function deckPanelDoc(title) {
    let wrap = document.getElementById('panelDoc');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'panelDoc';
      document.body.appendChild(wrap);
    }
    wrap.innerHTML = '<div class="modal panel-doc"><h2>' + escHtml(title) + '</h2><p class="hint">Loading…</p></div>';
    return wrap.querySelector('.modal');
  }
  async function deckTranscriptPanel(q) {
    try {
      const v = deckPanelVid(q || deckPanelParams());
      const card = deckPanelDoc('Transcript');
      if (!v) { card.innerHTML = '<h2>Transcript</h2><p class="hint">No YouTube video on that slot — play one on the main window first.</p>'; return; }
      const si = (v.slot != null) ? v.slot : activeSlot;
      if (card.dataset.vid === v.vid) return;
      card.dataset.vid = v.vid;
      const t = { i: si, vid: v.vid, label: 'Slot ' + (si + 1) + ' · ' + v.vid };
      const r = await transcriptGet(v.vid);
      if (!r.ok) {
        const why = r.error === 'live' ? 'Livestreams have no transcript track.'
          : r.error === 'no-captions' ? 'No captions on this video.'
          : r.error === 'limited' || r.limited ? 'YouTube is rate-limiting Deck.'
          : 'Transcript unavailable (' + (r.error || 'empty') + ').';
        card.innerHTML = '<h2>Transcript · ' + escHtml(t.label) + '</h2><p class="hint">' + escHtml(why) + '</p>' +
          '<div class="actions"><button type="button" id="trPanelPaste">Paste transcript</button></div>';
        const pb = card.querySelector('#trPanelPaste');
        if (pb) pb.addEventListener('click', () => { try { transcriptPaste(si, v.vid); } catch (e) {} });
        return;
      }
      card.innerHTML = transcriptDocHtml(t, r.segments, r, true);
      transcriptWire(card, t, r.segments);
    } catch (e) {}
  }
  async function deckAiRecapPanel(q) {
    try {
      const v = deckPanelVid(q || deckPanelParams());
      const card = deckPanelDoc('AI recap');
      if (!v) { card.innerHTML = '<h2>AI recap</h2><p class="hint">No YouTube video on that slot — play one on the main window first.</p>'; return; }
      const si = (v.slot != null) ? v.slot : activeSlot;
      if (card.dataset.vid === v.vid) return;
      card.dataset.vid = v.vid;
      const label = (function() { try { const s = slots[si]; if (s) { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(s.url, s.label || s.url); return s.label || s.url; } } catch (e) {} return v.vid; })();
      const t = { i: si, vid: v.vid, label };
      if (!aiKey()) {
        card.innerHTML = '<h2>Recap · ' + escHtml(String(label).slice(0, 50)) + '</h2><p class="hint">AI needs a key first — set it in the main window under Settings → AI.</p>';
        return;
      }
      const ck = 'recap:' + aiModel() + ':' + v.vid;
      const hit = aiCacheGet(ck);
      if (hit) { card.innerHTML = aiRecapHtml(t, hit.v, true, true); aiRecapWire(card, t, hit.v); return; }
      card.querySelector('p.hint').textContent = 'AI recap: thinking…';
      const txt = await aiTranscriptText(v.vid);
      const out = await aiChat([
        { role: 'system', content: 'Summarize videos tightly. Reply with a 5-8 line overview, then "Key moments" as bullets "MM:SS - one line". No preamble.' },
        { role: 'user', content: 'Summarize this video transcript:\n' + txt }
      ], 1000);
      aiCachePut(ck, out);
      card.innerHTML = aiRecapHtml(t, out, false, true);
      aiRecapWire(card, t, out);
    } catch (e) {
      try {
        const card = deckPanelDoc('AI recap');
        card.dataset.vid = '';
        card.innerHTML = '<h2>AI recap</h2><p class="hint">' + escHtml('AI recap failed: ' + String((e && e.message) || e).slice(0, 140)) + '</p>';
      } catch (e2) {}
    }
  }
  function deckPanelRepaint(panel) {
    try {
      if (panel === 'queue') { try { renderQueue(); } catch (e) {} }
      else if (panel === 'library') { try { renderFavorites(); } catch (e) {} try { renderChips(); } catch (e) {} try { renderWL(); } catch (e) {} try { renderContinue(); } catch (e) {} }
      else if (panel === 'related') { try { deckRelatedRefreshSoon(); } catch (e) {} }
      else if (panel === 'history') { try { if (document.getElementById('fxModal').classList.contains('open')) deckHistModal(); } catch (e) {} }
      else if (panel === 'playlists') { try { deckPlRenderReel(); } catch (e) {} }
      else if (panel === 'transcript') { try { deckTranscriptPanel(deckPanelParams()); } catch (e) {} }
      else if (panel === 'airecap') { try { deckAiRecapPanel(deckPanelParams()); } catch (e) {} }
    } catch (e) {}
  }
  function deckPanelBoot() {
    const q = deckPanelParams();
    const panel = DECK_PANELS[q.panel] ? q.panel : 'vod';
    const def = DECK_PANELS[panel];
    try { document.body.classList.add('deckwindow', 'panelwin', 'panel-' + panel); } catch (e) {}
    // Shell visibility is per panel: vod/history/playlists need nothing from
    // the main shell (hide .deck outright — its ~100vh min-height would shove
    // the panel below the fold); queue/related live inside #stage and library
    // is its own region, so those keep the shell minus the slot grid.
    const shellCss = (panel === 'queue' || panel === 'related')
      ? 'body.panelwin .deck { display: block !important; min-height: 0 !important; padding: 0 !important; }' +
        'body.panelwin #stage { display: block !important; }' +
        'body.panelwin .players, body.panelwin .screen-frame, body.panelwin .deck-chapters { display: none !important; }' +
        (panel === 'queue'
          ? 'body.panelwin #queuePanel { display: block !important; } body.panelwin #relatedPanel { display: none !important; }'
          : 'body.panelwin #relatedPanel { display: block !important; } body.panelwin #queuePanel { display: none !important; }') +
        'body.panelwin .library { display: none !important; }'
      : (panel === 'library')
      ? 'body.panelwin .deck { display: block !important; min-height: 0 !important; padding: 0 !important; }' +
        'body.panelwin #stage { display: none !important; }' +
        'body.panelwin .library { display: block !important; }'
      : 'body.panelwin .deck { display: none !important; min-height: 0 !important; padding: 0 !important; }' +
        'body.panelwin #stage, body.panelwin .library, body.panelwin .queue-panel { display: none !important; }';
    deckInjectStyle('deckPanelCss',
      'body.panelwin { display: block; }' +
      'body.panelwin header, body.panelwin .deck-controls,' +
      'body.panelwin .error-line, body.panelwin footer, body.panelwin .live-dash,' +
      'body.panelwin .sp-bar, body.panelwin #chatPanel, body.panelwin #resizer, body.panelwin #vResizer,' +
      'body.panelwin .slot-popup, body.panelwin #deckFloatTip, body.panelwin .mini-transport { display: none !important; }' +
      shellCss +
      'body.panelwin { display: block; padding: 10px 12px 54px; box-sizing: border-box; }' +
      'body.panelwin #fxModal.open { position: static; display: block; background: none; padding: 0; }' +
      'body.panelwin #fxModal .modal { width: 100% !important; max-width: 1100px; margin: 0 auto; max-height: none; }' +
      'body.panelwin .vb-panel { position: static !important; left: auto !important; top: auto !important; right: auto !important;' +
      ' width: 100% !important; max-width: 1200px; margin: 0 auto; max-height: none; z-index: 1; resize: none; min-width: 0; }' +
      'body.panelwin .vb-head { cursor: default; }' +
      'body.panelwin .vb-search { flex-wrap: nowrap; }' +
      'body.panelwin .vb-q { flex: 1 1 120px; min-width: 80px; }' +
      'body.panelwin .vb-go { flex-shrink: 0; }' +
      'body.panelwin .vb-row { gap: 6px; }' +
      'body.panelwin #relatedPanel { position: static !important; width: 100% !important; max-width: 900px; margin: 0 auto; }' +
      '#panelBar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 600; display: flex; gap: 6px; align-items: center;' +
      ' padding: 6px 10px; border-top: 1px solid var(--line); background: color-mix(in srgb, var(--bg-raised) 92%, transparent);' +
      ' font: 12px var(--font-ui); color: var(--text-dim); }' +
      '#panelBar .pb-title { font-weight: 700; color: var(--text); margin-right: auto; }' +
      '#panelBar .pb-btn { background: var(--bg-raised); border: 1px solid var(--line); color: var(--text);' +
      ' border-radius: 7px; padding: 4px 10px; min-height: 24px; font-size: 12px; cursor: pointer; }' +
      '#panelBar .pb-status { margin-left: 6px; }' +
      // Transcript / AI recap panels: modal card content, rendered statically.
      'body.panelwin .panel-doc { width: 100% !important; max-width: 900px; margin: 0 auto; max-height: none; }' +
      'body.panelwin .panel-doc .ev-list { max-height: 52vh; }');
    // Slot loading belongs to the main window — forward it there.
    try {
      loadUrl = function (url, slot) {
        if (!url) return false;
        deckPanelRemote({ type: 'load', url: url, slot: (typeof slot === 'number' ? slot : (typeof activeSlot === 'number' ? activeSlot : 0)) });
        return true;
      };
    } catch (e) {}
    deckPanelBar(panel, def.label + ' — Deck panel');
    try { deckPanelResync(); } catch (e) {}
    try {
      if (panel === 'vod') {
        const opts = {};
        if (q.platform && q.channel) { opts.platform = q.platform; opts.channel = q.channel; }
        if (q.search) opts.search = q.search;
        deckVodBrowserOpenV3(opts);
      } else if (panel === 'related') {
        const rp = document.getElementById('relatedPanel');
        if (rp) rp.style.display = '';
        try { deckRelatedFetch(typeof activeSlot === 'number' ? activeSlot : 0); } catch (e) {}
      } else if (panel === 'history') {
        deckHistModal();
      } else if (panel === 'playlists') {
        deckPlOpenPicker();
      } else if (panel === 'queue') {
        try { document.body.classList.remove('queue-hidden'); } catch (e) {}
        try { renderQueue(); } catch (e) {}
      } else if (panel === 'library') {
        try { document.getElementById('library').classList.remove('collapsed'); } catch (e) {}
        try { renderFavorites(); } catch (e) {}
        try { renderChips(); } catch (e) {}
        try { renderWL(); } catch (e) {}
        try { renderContinue(); } catch (e) {}
      } else if (panel === 'transcript') {
        try { deckTranscriptPanel(q); } catch (e) {}
      } else if (panel === 'airecap') {
        try { deckAiRecapPanel(q); } catch (e) {}
      }
    } catch (e) {
      try { errorLine.textContent = 'Panel failed: ' + String((e && e.message) || e).slice(0, 120); } catch (_) {}
    }
    // Ask the main window for current slot state (related follows it).
    try { deckPanelRemote({ type: 'state' }); } catch (e) {}
    try { updateSlotChrome(); } catch (e) {}
  }
  // Test hook + shared opener (modals' Pop-out buttons use this too).
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { openPanel: (p, pr) => deckOpenPanel(p, pr), remoteSeek: (slot, sec) => deckHandleRemoteCmd({ type: 'seek', slot, sec }) }); } catch (e) {}
  // ——— Primary window: openers + pop-out wiring ———
  async function deckOpenPanel(panel, params) {
    if (!DECK_PANELS[panel]) {
      errorLine.textContent = 'Pop out what? vod · related · history · playlists · queue · library · transcript · airecap · mem (/popout vod).';
      return false;
    }
    if (!window.deck || !window.deck.openPanelWindow) {
      errorLine.textContent = 'Pop-out panels need the desktop build (Electron).';
      return false;
    }
    try {
      const r = await window.deck.openPanelWindow(Object.assign({ panel: panel }, params || {}));
      if (!r || r.ok === false) {
        errorLine.textContent = 'Panel failed: ' + ((r && r.error) || 'unknown');
        return false;
      }
      errorLine.textContent = DECK_PANELS[panel].label + ' popped out — drag it to any display; it works fully from there.';
      return true;
    } catch (e) {
      errorLine.textContent = 'Panel failed: ' + String((e && e.message) || e).slice(0, 120);
      return false;
    }
  }
  // (No pop-out buttons anywhere: the VOD panel tears off by dragging its
  // header past the window edge. Palette + /popout + /display stay as the
  // keyboard fallback.)
  function deckWirePanelPopouts() {
    if (DECK25_SECONDARY) return;
    try {
      // Palette entries.
      try {
        if (typeof deckPaletteExtra !== 'undefined' && deckPaletteExtra && !deckPaletteExtra.__pop) {
          Object.keys(DECK_PANELS).forEach(p => {
            deckPaletteExtra.push({ label: 'Pop out: ' + DECK_PANELS[p].label, run: () => deckOpenPanel(p), icon: 'pop', hay: ('popout detach window ' + p + ' ' + DECK_PANELS[p].label).toLowerCase() });
          });
          deckPaletteExtra.push({ label: 'Move window to next display', run: () => deckMoveDisplayHere('main'), icon: 'pop', hay: 'move window display monitor screen' });
          deckPaletteExtra.__pop = true;
        }
      } catch (e) {}
    } catch (e) {}
  }
  async function deckMoveDisplayHere(target) {
    try {
      if (!window.deck || !window.deck.moveWindowDisplay) { errorLine.textContent = 'Move needs the desktop build (Electron).'; return false; }
      const r = await window.deck.moveWindowDisplay(target || 'main');
      errorLine.textContent = (r && r.ok) ? 'Moved to display ' + ((r.display || 0) + 1) + ' of ' + (r.displays || '?') + '.' : 'Move failed: ' + ((r && r.error) || 'unknown');
      return !!(r && r.ok);
    } catch (e) {
      errorLine.textContent = 'Move failed: ' + String((e && e.message) || e).slice(0, 120);
      return false;
    }
  }
  // /popout vod|related|history|playlists|queue|library|transcript|airecap|mem · /display next
  try {
    const __deckRunCommand = deckRunCommand;
    deckRunCommand = function (raw) {
      try {
        const m = /^\/(popout|display)\b\s*(.*)$/i.exec(String(raw || '').trim());
        if (m) {
          const verb = m[1].toLowerCase(), arg = String(m[2] || '').trim().toLowerCase();
          if (verb === 'popout') {
            const alias = { upnext: 'related', 'up-next': 'related', un: 'related', hist: 'history', pl: 'playlists', playlist: 'playlists', q: 'queue', lib: 'library', vods: 'vod', tr: 'transcript', transcript: 'transcript', recap: 'airecap', airecap: 'airecap', 'ai-recap': 'airecap' };
            const panel = DECK_PANELS[arg] ? arg : alias[arg];
            if (panel) { deckOpenPanel(panel); return true; }
            errorLine.textContent = 'Pop out what? vod · related · history · playlists · queue · library · transcript · airecap.';
            return true;
          }
          const tgt = { main: 'main', wall: 'wall', control: 'control', deck: 'main' }[arg] || (/^panel:/.test(arg) ? arg : 'main');
          deckMoveDisplayHere(tgt);
          return true;
        }
      } catch (e) {}
      return __deckRunCommand.apply(this, arguments);
    };
  } catch (e) {}
  try {
    const __deckCommandHelp = deckCommandHelp;
    deckCommandHelp = function () {
      const h = __deckCommandHelp.apply(this, arguments);
      return h + '\n/popout vod|related|history|playlists|queue|library|transcript|airecap|mem · /display next|wall|control';
    };
  } catch (e) {}
  // Self-boot: this part loads AFTER 22-boot runs deckBoot(), so a panel
  // window would otherwise never initialize (DECK_PANELS was still in TDZ
  // when deckBoot ran). Boot now if we are the panel window.
  try {
    try { deckSecondaryQueueBoot(); } catch (e) {}
    if (typeof DECK25_SECONDARY !== 'undefined' && DECK25_SECONDARY) {
      let m = '';
      try { m = deckSecondaryMode(); } catch (e) {}
      if (m === 'panel' && !document.body.classList.contains('panelwin')) {
        try { deckPanelBoot(); } catch (e) {
          try { errorLine.textContent = 'Panel failed: ' + String((e && e.message) || e).slice(0, 120); } catch (_) {}
        }
      }
    } else {
      // Primary window: deckBoot ran before this part loaded, so the
      // pop-out wiring it tried never ran (TDZ). Wire now.
      try { deckWirePanelPopouts(); } catch (e) {}
    }
  } catch (e) {}
