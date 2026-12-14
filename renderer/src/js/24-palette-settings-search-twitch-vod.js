  // ——— Palette: keep "Play next in queue" visible (later wrappers slice at 14) ———
  try {
    const __bpiQueue = buildPaletteItems;
    buildPaletteItems = function(q) {
      __bpiQueue(q);
      const pqHasNext = !!(window.DeckPlayQueue && window.DeckPlayQueue.hasNext && window.DeckPlayQueue.hasNext());
      if (pqHasNext) {
        paletteItems = [{ label: 'Play next in queue', run: () => window.DeckPlayQueue.playNext() }]
          .concat(paletteItems.filter(it => it.label !== 'Play next in queue' && it.label !== 'Play next in YouTube queue'));
        paletteIndex = 0;
        if (deckPaletteCollecting) return;
        paletteList.innerHTML = '';
        paletteItems.slice(0, 14).forEach((it, idx) => {
          const div = document.createElement('div');
          div.className = 'palette-item' + (idx === 0 ? ' active' : '');
          div.textContent = it.label;
          div.addEventListener('click', () => { it.run(); closePalette(); });
          paletteList.appendChild(div);
        });
      }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:20', e); }
  // --- Palette: fuzzy scoring + recent commands (outermost wrapper) ---
  // Extra items any feature can register: deckPaletteExtra.push({label, run}).
  // Shared state initializes before boot-time painters.
  const DECK_RECENT_CMDS_KEY = 'deck_recent_cmds_v1';
  let deckRecentCmds = [];
  try { deckRecentCmds = JSON.parse(localStorage.getItem(DECK_RECENT_CMDS_KEY) || '[]') || []; } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:26', e); }
  function deckRecordPalette(label) {
    try {
      label = String(label || '').slice(0, 80);
      if (!label) return;
      deckRecentCmds = [label].concat(deckRecentCmds.filter(l => l !== label)).slice(0, 8);
      localStorage.setItem(DECK_RECENT_CMDS_KEY, JSON.stringify(deckRecentCmds));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:33', e); }
  }
  function deckFuzzyScore(label, q) {
    label = String(label || '').toLowerCase();
    q = String(q || '').toLowerCase().trim();
    if (!q) return 1;
    let li = 0, score = 0, last = -1;
    for (let i = 0; i < q.length; i++) {
      const at = label.indexOf(q[i], li);
      if (at < 0) return -1;
      if (at === 0) score += 8;
      else if (label[at - 1] === ' ' || label[at - 1] === ':' || label[at - 1] === '/') score += 5;
      else if (at === last + 1) score += 3;
      else score += 1;
      score -= at * 0.05;
      last = at; li = at + 1;
    }
    score += Math.max(0, 10 - label.length * 0.1);
    return score;
  }
  // Async result sets (channel/global search) must not yank the list from
  // under the pointer or the keyboard cursor: while hovered, stash one
  // pending refresh and flush it on leave.
  let paletteHover = false, palettePendingQ = null;
  try {
    if (typeof paletteList !== 'undefined' && paletteList) {
      paletteList.addEventListener('mouseenter', () => { paletteHover = true; });
      paletteList.addEventListener('mouseleave', () => {
        paletteHover = false;
        if (palettePendingQ != null) {
          const q = palettePendingQ; palettePendingQ = null;
          try { buildPaletteItems(q); } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:64', e); }
        }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:68', e); }
  function deckPaletteRefreshSoon(q) {
    try {
      if (paletteHover) { palettePendingQ = q; return true; }
      buildPaletteItems(q);
      return true;
    } catch (e) { return false; }
  }
  try {
    const __deckPaletteFuzzy = buildPaletteItems;
    buildPaletteItems = function(q) {
      __deckPaletteFuzzy(q);
      try {
        const qq = String(q || '').trim();
        let items = paletteItems.slice();
        const labels = new Set(items.map(it => it.label));
        (deckPaletteExtra || []).forEach(x => {
          if (x && x.label && typeof x.run === 'function' && !labels.has(x.label)) { items.push(x); labels.add(x.label); }
        });
        items.forEach(it => {
          if (!it || it.__deckWrapped) return;
          const orig = it.run, label = it.label;
          it.__deckWrapped = true;
          it.run = () => { deckRecordPalette(label); try { orig(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:90', e); } };
        });
        if (!qq) {
          const rec = deckRecentCmds.map(l => items.find(it => it.label === l)).filter(Boolean);
          items = rec.concat(items.filter(it => rec.indexOf(it) < 0));
        } else {
          const scored = [];
          items.forEach(it => {
            const s = deckFuzzyScore(((it && it.label) || '') + ' ' + ((it && it.hay) || ''), qq);
            if (s >= 0) scored.push({ it, s });
          });
          // An exact substring match is a command the user named: it outranks
          // fuzzy content results so async result floods can't bury it.
          scored.forEach(x => {
            try {
              if (String((x.it && x.it.label) || '').toLowerCase().indexOf(String(qq).toLowerCase()) >= 0) x.s += 50;
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:106', e); }
          });
          scored.sort((a, b) => b.s - a.s);
          items = scored.map(x => x.it);
        }
        if (deckPaletteCollecting) { paletteItems = items; paletteIndex = 0; return; }
        try {
          const cur = paletteItems[paletteIndex];
          var __keepLabel = cur && cur.label;
          var __keepScroll = paletteList.scrollTop;
        } catch (e) { var __keepLabel = null, __keepScroll = 0; }
        paletteItems = items;
        paletteIndex = 0;
        if (__keepLabel) {
          const at = items.findIndex(it => it && it.label === __keepLabel);
          // Keep Enter/click-target on the same row even if it scrolled out
          // of the rendered window (better than highlighting a wrong row).
          if (at >= 0) paletteIndex = at;
        }
        paletteList.innerHTML = '';
        try { paletteList.scrollTop = __keepScroll || 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:125', e); }
        paletteItems.slice(0, 14).forEach((it, idx) => {
          const div = document.createElement('div');
          div.className = 'palette-item' + (idx === paletteIndex ? ' active' : '');
          div.textContent = ((!qq && deckRecentCmds.indexOf(it.label) >= 0) ? '↻ ' : '') + it.label;
          div.addEventListener('click', () => { it.run(); closePalette(); });
          paletteList.appendChild(div);
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:133', e); }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:135', e); }
  // ——— Feature palette entries (registered after the fuzzy wrapper) ———
  try {
    deckPaletteExtra.push(
      { label: 'Choose layout (slot count)', run: () => layoutToggle.click() },
      { label: 'Keyboard cheat sheet', run: () => deckOpenCheatsheet() },
      { label: 'Log viewer', run: () => deckOpenLogViewer() },
      { label: 'Changelog', run: () => deckOpenChangelog() },
      { label: 'VOD recap (chat spikes) for active slot', run: () => deckOpenRecap(activeSlot) },
      { label: 'Cycle audio focus rule', run: () => deckCycleAudioFocus() },
      { label: 'Slot extras: like video', run: () => deckSlotLike(activeSlot) },
      { label: 'Slot extras: subscribe toggle', run: () => deckSlotSubToggle(activeSlot) },
      { label: 'Slot extras: video chapters', run: () => deckSlotChapters(activeSlot) },
      { label: 'Slot extras: video details', run: () => deckSlotDetails(activeSlot) },
      { label: 'Slot extras: Twitch events', run: () => deckSlotEvents(activeSlot) },
      { label: 'Slot extras: Kick chat modes', run: () => deckSlotModes(activeSlot) },
      { label: 'Step frame back / forward (paused VOD)', run: () => deckStepFrame(activeSlot, 1) },
      { label: 'Zoom in active slot', run: () => deckZoomStep(activeSlot, 0.25) },
      { label: 'Reset zoom active slot', run: () => deckZoomReset(activeSlot) }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:155', e); }
  // ——— Settings search: sticky filter over sections + shortcut rows ———
  function deckFilterSettings() {
    const modal = document.querySelector('#settingsModal .modal');
    const inp = document.getElementById('settingsSearch');
    if (!modal || !inp) return;
    const q = inp.value.trim().toLowerCase();
    const noMatch = document.getElementById('settingsNoMatch');
    // Filter shortcut rows first (they live in their own scroller).
    let scVisible = 0;
    try {
      document.querySelectorAll('#shortcutList .shortcut-row').forEach(row => {
        const lab = row.querySelector('.sc-label');
        const keyEl = row.querySelector('.sc-keys');
        const hay = (((lab && lab.textContent) || '') + ' ' + ((keyEl && keyEl.textContent) || '')).toLowerCase();
        const on = !q || hay.includes(q);
        row.style.display = on ? '' : 'none';
        if (on) scVisible++;
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:172', e); }
    const kids = Array.from(modal.children);
    const groups = [];
    let i = 0;
    const isBoundary = (el) => !el || el.tagName === 'LABEL' || (el.classList &&
      (el.classList.contains('row') || el.classList.contains('settings-section') ||
       el.classList.contains('actions') || el.classList.contains('settings-search-wrap'))) ||
      el.tagName === 'HR' || el.tagName === 'H2' || el.id === 'settingsNoMatch';
    while (i < kids.length) {
      const el = kids[i];
      if (el.tagName === 'H2' || el.id === 'settingsNoMatch' ||
          el.classList.contains('settings-search-wrap') || el.classList.contains('actions')) { i++; continue; }
      if (el.classList.contains('row') || el.classList.contains('settings-section') || el.tagName === 'HR') {
        groups.push({ els: [el], text: el.textContent || '', header: el.classList.contains('settings-section') || el.tagName === 'HR' });
        i++; continue;
      }
      if (el.tagName === 'LABEL') {
        const g = { els: [el], text: el.textContent || '', header: false };
        i++;
        while (i < kids.length && !isBoundary(kids[i])) {
          g.els.push(kids[i]);
          g.text += ' ' + (kids[i].textContent || '');
          i++;
        }
        // #shortcutList container: match = any visible row.
        if (g.els.some(e => e.id === 'shortcutList')) g.shortcutGroup = true;
        groups.push(g); continue;
      }
      const g2 = { els: [el], text: el.textContent || '', header: false };
      if (el.id === 'shortcutList' || el.querySelector('#shortcutList')) g2.shortcutGroup = true;
      groups.push(g2); i++;
    }
    const match = groups.map(g => {
      if (!q) return true;
      if (g.shortcutGroup) return scVisible > 0;
      return (g.text || '').toLowerCase().includes(q);
    });
    // Headers show only when a following content group (until next header) matches.
    const shown = new Array(groups.length).fill(false);
    for (let k = 0; k < groups.length; k++) {
      if (groups[k].header) {
        let any = false;
        for (let m = k + 1; m < groups.length && !groups[m].header; m++) {
          if (match[m]) { any = true; break; }
        }
        shown[k] = !q || any;
      } else {
        shown[k] = match[k];
      }
    }
    let contentVisible = 0;
    groups.forEach((g, k) => {
      g.els.forEach(el => { el.style.display = shown[k] ? '' : 'none'; });
      if (shown[k] && !g.header) contentVisible++;
    });
    if (noMatch) noMatch.style.display = (!q || contentVisible > 0) ? 'none' : 'block';
  }
  try {
    const sInp = document.getElementById('settingsSearch');
    if (sInp && !sInp.dataset.wired) {
      sInp.dataset.wired = '1';
      sInp.addEventListener('input', deckFilterSettings);
    }
    if (typeof settingsBtn !== 'undefined' && settingsBtn && !settingsBtn.dataset.searchReset) {
      settingsBtn.dataset.searchReset = '1';
      // Runs after the core open-handler (registered first): reset synchronously
      // so a delayed timer can never wipe fresh input.
      settingsBtn.addEventListener('click', () => {
        try {
          const s2 = document.getElementById('settingsSearch');
          if (s2) s2.value = '';
          deckFilterSettings();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:244', e); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:247', e); }
  // ——— Twitch VOD native HLS (seek/speed/preview/chat-replay; iframe fallback) ———
  const twitchHlsCache = {};
  function isBareTwitchVodLabel(label) {
    return /^Twitch VOD · \d+$/.test(String(label || ''));
  }
  function twitchClientId() {
    try { return String(appSettings.twitchClientId || '').trim(); } catch (e) { return ''; }
  }
  // GraphQL (VOD playback, chat replay, metadata) needs no setup: without
  // the user's own Client-ID, main uses twitch.tv's public web client.
  function twitchGqlClientId() { return twitchClientId() || 'kimne78kx3ncx6brgo4mv6wki5h1ko'; }
  // Public Twitch reads (users, streams, VODs, search) always work: with the
  // user's Client-ID through Helix, without one main answers them from GQL.
  function deckTwitchReads() { return true; }
  async function twitchGql(query, variables, op) {
    if (!window.deck || !window.deck.twitchGql) return null;
    try { return await window.deck.twitchGql({ query, variables: variables || {}, operationName: op || undefined }); }
    catch (e) { return null; }
  }
  function twitchGqlData(res) {
    try { return res && res.data && res.data.data; } catch (e) { return null; }
  }
  function twitchGqlError(res) {
    try {
      const errs = res && res.data && (res.data.errors || (res.data.data && res.data.data.errors));
      if (errs && errs.length) return String(errs[0].message || 'error').slice(0, 120);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:274', e); }
    if (res && !res.ok) return 'HTTP ' + (res.status || '?');
    return null;
  }
  async function resolveTwitchHls(vodId) {
    vodId = String(vodId || '');
    if (!vodId || !/^\d+$/.test(vodId)) { twitchHlsErr[vodId] = 'bad VOD id'; return null; }
    const hit = twitchHlsCache[vodId];
    if (hit && hit.hls) return hit;
    try {
      const q = 'query PlaybackAccessToken_Template($vodID: ID!, $isVod: Boolean!, $playerType: String!) { videoPlaybackAccessToken(id: $vodID, params: {platform: "web", playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature } }';
      const res = await twitchGql(q, { isVod: true, vodID: vodId, playerType: 'embed' }, 'PlaybackAccessToken_Template');
      const tok = twitchGqlData(res) && twitchGqlData(res).videoPlaybackAccessToken;
      if (!tok || !tok.value || !tok.signature) { twitchHlsErr[vodId] = twitchGqlError(res) || 'token refused (sub-only, deleted or expired VOD?)'; return null; }
      const p = Math.floor(Math.random() * 999999);
      const hls = 'https://usher.ttvnw.net/vod/' + encodeURIComponent(vodId) + '.m3u8?client_id=' + encodeURIComponent(twitchGqlClientId()) +
        '&token=' + encodeURIComponent(tok.value) + '&sig=' + tok.signature +
        '&allow_source=true&allow_audio_only=true&allow_spectre=false&player=twitchweb&playlist_include_framerate=true&reassignments_supported=true&p=' + p;
      let title = null;
      try {
        const r2 = await twitchGql('query { video(id: "' + vodId + '") { title } }', {}, undefined);
        const t = twitchGqlData(r2) && twitchGqlData(r2).video && twitchGqlData(r2).video.title;
        if (t) title = String(t).replace(/\s+/g, ' ').trim().slice(0, 80);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:297', e); }
      const out = { hls, title };
      twitchHlsCache[vodId] = out;
      try { delete twitchHlsErr[vodId]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:300', e); }
      return out;
    } catch (e) { return null; }
  }
  // Native-HLS failure causes, surfaced in chat status instead of silence.
  const twitchHlsErr = {};
  // Twitch Embed-API fallback for VODs without native HLS: the official
  // player library drives an iframe we own, so getCurrentTime()/seek work
  // and chat replay syncs with no Client-ID required.
  let twApiLib = null, twApiLoading = null;
  function deckTwitchApiLib() {
    if (twApiLib) return Promise.resolve(twApiLib);
    if (twApiLoading) return twApiLoading;
    // Self-hosted pinned SDK (audit #1): remote code must not run in the
    // privileged UI origin; the SDK only builds the cross-origin iframe.
    twApiLoading = deckLoadScript('vendor/twitch-embed-v1.js', () => !!(window.Twitch && window.Twitch.Player))
      .then(ok => { twApiLib = ok && window.Twitch && window.Twitch.Player ? window.Twitch.Player : null; return twApiLib; })
      .catch(() => null);
    return twApiLoading;
  }
  function deckTwitchApiSlotOf(el) {
    try {
      for (let k = 0; k < MAX_SLOTS; k++) {
        if (screens[k] && screens[k].contains(el) && slots[k] && slots[k].parsed && slots[k].parsed.kind === 'twitch-vod') return k;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:338', e); }
    return -1;
  }
  async function deckTwitchApiInit(container) {
    if (!container || container._twInit) return;
    container._twInit = true;
    const vid = container.getAttribute('data-twvid') || '';
    const muted = container.getAttribute('data-twmuted') === '1';
    const Player = await deckTwitchApiLib();
    if (!Player || !document.contains(container)) {
      // Library failed: raw iframe, same as the old fallback (chat then
      // explains itself via the status line).
      try {
        const f = document.createElement('iframe');
        const parent = location.hostname || 'localhost';
        const si0 = deckTwitchApiSlotOf(container);
        const tq0 = (si0 >= 0 && slots[si0] && slots[si0].quality && slots[si0].quality !== 'auto' && typeof twQualityParam === 'function') ? twQualityParam(slots[si0].quality) : null;
        f.src = 'https://player.twitch.tv/?video=' + encodeURIComponent(vid) +
          '&parent=' + encodeURIComponent(parent) + '&parent=127.0.0.1&autoplay=' + (slots[si0]?.userPaused ? 'false' : 'true') + '&muted=' + (muted ? 'true' : 'false') +
          (tq0 ? '&quality=' + tq0 : '');
        f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write';
        f.allowFullscreen = true;
        container.appendChild(f);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:358', e); }
      container._twApiFailed = true;
      try { const si = deckTwitchApiSlotOf(container); if (si >= 0) deckVodChatRefresh(si, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:360', e); }
      return;
    }
    try {
      const parents = [];
      [location.hostname, 'localhost', '127.0.0.1'].forEach(h => { if (h && parents.indexOf(h) < 0) parents.push(h); });
      const si = deckTwitchApiSlotOf(container);
      const player = new Player(container, { video: vid, width: '100%', height: '100%', autoplay: !slots[si]?.userPaused, muted: muted, parent: parents });
      container._twPlayer = player;
      try {
        player.addEventListener(window.Twitch.Player.READY, () => {
          try {
            container._twReady = true;
            const si = deckTwitchApiSlotOf(container);
            if (si >= 0) {
              if (slots[si].userPaused) player.pause();
              try {
                const wantQ = slots[si] && slots[si].quality;
                if (wantQ && wantQ !== 'auto' && typeof player.getQualities === 'function' && typeof player.setQuality === 'function') {
                  const wantH = parseInt(wantQ, 10);
                  const qs = (player.getQualities() || []).filter(x => x && x.group && x.group !== 'auto' && x.group !== 'chunked');
                  const match = qs.find(x => parseInt(x.group, 10) <= wantH) || qs[qs.length - 1];
                  if (match) player.setQuality(match.group);
                }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:tw-qual', e); }
              try { const saved = getResume(slots[si].url); if (saved && Number.isFinite(saved.t)) player.seek(saved.t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:374', e); }
              try { wdAlive(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:375', e); } deckVodChatRefresh(si, false);
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:377', e); }
        });
        player.addEventListener(window.Twitch.Player.PLAYING, () => {
          try { const si = deckTwitchApiSlotOf(container); if (si >= 0) wdAlive(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:380', e); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:382', e); }
    } catch (e) {
      container._twApiFailed = true;
    }
  }
  function deckTwitchApiTick() {
    try {
      for (let k = 0; k < MAX_SLOTS; k++) {
        const s = slots[k];
        if (!s || !s.parsed || s.parsed.kind !== 'twitch-vod' || k >= layoutCount) continue;
        const c = screens[k] && screens[k].querySelector('.twapi-wrap');
        if (c && !c._twInit) deckTwitchApiInit(c);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:395', e); }
  }
  function deckTwApiPos(i) {
    try {
      const c = screens[i] && screens[i].querySelector('.twapi-wrap');
      if (c && c._twPlayer && c._twReady) {
        const t = c._twPlayer.getCurrentTime();
        if (isFinite(t) && t >= 0) return t;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:404', e); }
    return null;
  }
  function twitchVodLabel(title, vid) {    if (title) return 'Twitch VOD · ' + String(title).replace(/\s+/g, ' ').trim().slice(0, 42);
    return 'Twitch VOD · ' + vid;
  }
  async function deckResolveAndPlayTwitch(v, parsed) {
    try {
      if (!v || !document.contains(v)) return;
      const vid = parsed && parsed.video;
      if (!vid) return;
      const hit = await resolveTwitchHls(vid);
      if (!hit || !hit.hls) return; // iframe fallback already painted; chat notes the cause
      if (!document.contains(v)) return;
      if (!v._deckHls) deckAttachHlsVideo(v, hit.hls, 'Twitch');
      try {
        const wrapEl = v.parentElement;
        const pvEl = wrapEl && wrapEl.querySelector('.nv-hidden-pv');
        if (pvEl) deckAttachPreviewHls(pvEl, hit.hls);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:423', err); }
      const label = twitchVodLabel(hit.title, vid);
      try {
        slots.forEach(s => {
          if (s && s.parsed && s.parsed.kind === 'twitch-vod' && String(s.parsed.video) === String(vid) &&
              (isBareTwitchVodLabel(s.label) || s.label === parsed.label)) { s.label = label; }
        });
        ytQueue.forEach(q => { if (q.url && q.url.includes(vid) && isBareTwitchVodLabel(q.label)) q.label = label; });
        recent.forEach(r => { if (r.url && r.url.includes(vid) && isBareTwitchVodLabel(r.label)) r.label = label; });
        saveRecent(); saveQueue(); renderChips(); renderQueue();
        updateSlotChrome(); updateSlotPicker();
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:434', err); }
      try {
        for (let si = 0; si < MAX_SLOTS; si++) {
          if (screens[si] && screens[si].contains(v) && slots[si]) {
            try { attachResumeRestore(v, slots[si].url, label); } catch (err) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:438', err); }
            try {
              const q = slots[si].quality;
              if (q && q !== 'auto') deckApplyKickQuality(v, q);
            } catch (err) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:442', err); }
            try { const spd = slotSpeed(si); v.defaultPlaybackRate = spd; v.playbackRate = spd; } catch (err) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:443', err); }
            break;
          }
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:447', err); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:448', e); }
  }
  // Pre-resolve so first paint is native when possible; failures fall through
  // to the Twitch player iframe inside the normal load chain.

  deckHook('loadUrl', '24-palette-settings-search-twitch-vod-__loadUrlTwitchHls', function(next, args) { const __loadUrlTwitchHls = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    try {
      let parsed = null;
      try { parsed = parseUrl(raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:456', e); }
      if (parsed && parsed.kind === 'twitch-vod' && parsed.video &&
          !(twitchHlsCache[parsed.video] && twitchHlsCache[parsed.video].hls)) {
        errorLine.textContent = 'Resolving Twitch VOD…';
        await resolveTwitchHls(parsed.video);
        errorLine.textContent = '';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('24-palette-settings-search-twitch-vod:463', e); }
    return __loadUrlTwitchHls(raw, targetSlot, arguments[2]);
  }).apply(this, args); }, { order: deckWrapperOrder() });
