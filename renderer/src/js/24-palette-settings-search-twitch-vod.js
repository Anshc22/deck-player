  // ——— Palette: keep "Play next in queue" visible (later wrappers slice at 14) ———
  try {
    const __bpiQueue = buildPaletteItems;
    buildPaletteItems = function(q) {
      __bpiQueue(q);
      if (ytQueue.length) {
        paletteItems = [{ label: 'Play next in queue', run: () => playQueueIndex(Math.min(ytQueueIndex + 1, ytQueue.length - 1)) }]
          .concat(paletteItems.filter(it => it.label !== 'Play next in queue' && it.label !== 'Play next in YouTube queue'));
        paletteIndex = 0;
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
  } catch (e) {}
  // --- Palette: fuzzy scoring + recent commands (outermost wrapper) ---
  // Extra items any feature can register: deckPaletteExtra.push({label, run}).
  const deckPaletteExtra = [];
  const DECK_RECENT_CMDS_KEY = 'deck_recent_cmds_v1';
  let deckRecentCmds = [];
  try { deckRecentCmds = JSON.parse(localStorage.getItem(DECK_RECENT_CMDS_KEY) || '[]') || []; } catch (e) {}
  function deckRecordPalette(label) {
    try {
      label = String(label || '').slice(0, 80);
      if (!label) return;
      deckRecentCmds = [label].concat(deckRecentCmds.filter(l => l !== label)).slice(0, 8);
      localStorage.setItem(DECK_RECENT_CMDS_KEY, JSON.stringify(deckRecentCmds));
    } catch (e) {}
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
          try { buildPaletteItems(q); } catch (e) {}
        }
      });
    }
  } catch (e) {}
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
        (deckPaletteExtra || []).forEach(x => {
          if (x && x.label && typeof x.run === 'function' && !items.some(it => it.label === x.label)) items.push(x);
        });
        items.forEach(it => {
          if (!it || it.__deckWrapped) return;
          const orig = it.run, label = it.label;
          it.__deckWrapped = true;
          it.run = () => { deckRecordPalette(label); try { orig(); } catch (e) {} };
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
            } catch (e) {}
          });
          scored.sort((a, b) => b.s - a.s);
          items = scored.map(x => x.it);
        }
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
        try { paletteList.scrollTop = __keepScroll || 0; } catch (e) {}
        paletteItems.slice(0, 14).forEach((it, idx) => {
          const div = document.createElement('div');
          div.className = 'palette-item' + (idx === paletteIndex ? ' active' : '');
          div.textContent = ((!qq && deckRecentCmds.indexOf(it.label) >= 0) ? '↻ ' : '') + it.label;
          div.addEventListener('click', () => { it.run(); closePalette(); });
          paletteList.appendChild(div);
        });
      } catch (e) {}
    };
  } catch (e) {}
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
  } catch (e) {}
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
        const on = !q || ((lab && lab.textContent) || '').toLowerCase().includes(q);
        row.style.display = on ? '' : 'none';
        if (on) scVisible++;
      });
    } catch (e) {}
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
        } catch (e) {}
      });
    }
  } catch (e) {}
  // ——— Twitch VOD native HLS (seek/speed/preview/chat-replay; iframe fallback) ———
  const twitchHlsCache = {};
  function isBareTwitchVodLabel(label) {
    return /^Twitch VOD · \d+$/.test(String(label || ''));
  }
  function twitchClientId() {
    try { return String(appSettings.twitchClientId || '').trim(); } catch (e) { return ''; }
  }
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
    } catch (e) {}
    if (res && !res.ok) return 'HTTP ' + (res.status || '?');
    return null;
  }
  async function resolveTwitchHls(vodId) {
    vodId = String(vodId || '');
    if (!vodId || !/^\d+$/.test(vodId)) { twitchHlsErr[vodId] = 'bad VOD id'; return null; }
    const hit = twitchHlsCache[vodId];
    if (hit && hit.hls) return hit;
    if (!twitchClientId()) { twitchHlsErr[vodId] = 'no Twitch Client-ID in Settings'; return null; }
    try {
      const q = 'query PlaybackAccessToken_Template($vodID: ID!, $isVod: Boolean!, $playerType: String!) { videoPlaybackAccessToken(id: $vodID, params: {platform: "web", playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature } }';
      const res = await twitchGql(q, { isVod: true, vodID: vodId, playerType: 'embed' }, 'PlaybackAccessToken_Template');
      const tok = twitchGqlData(res) && twitchGqlData(res).videoPlaybackAccessToken;
      if (!tok || !tok.value || !tok.signature) { twitchHlsErr[vodId] = twitchGqlError(res) || 'token refused (sub-only, deleted or expired VOD?)'; return null; }
      const p = Math.floor(Math.random() * 999999);
      const hls = 'https://usher.ttvnw.net/vod/' + encodeURIComponent(vodId) + '.m3u8?client_id=' + encodeURIComponent(twitchClientId()) +
        '&token=' + encodeURIComponent(tok.value) + '&sig=' + tok.signature +
        '&allow_source=true&allow_audio_only=true&allow_spectre=false&player=twitchweb&playlist_include_framerate=true&reassignments_supported=true&p=' + p;
      let title = null;
      try {
        const r2 = await twitchGql('query { video(id: "' + vodId + '") { title } }', {}, undefined);
        const t = twitchGqlData(r2) && twitchGqlData(r2).video && twitchGqlData(r2).video.title;
        if (t) title = String(t).replace(/\s+/g, ' ').trim().slice(0, 80);
      } catch (e) {}
      const out = { hls, title };
      twitchHlsCache[vodId] = out;
      try { delete twitchHlsErr[vodId]; } catch (e) {}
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
    twApiLoading = new Promise((resolve) => {
      try {
        const sc = document.createElement('script');
        sc.src = 'https://player.twitch.tv/js/embed/v1.js';
        sc.async = true;
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          try { twApiLib = (window.Twitch && window.Twitch.Player) ? window.Twitch.Player : null; } catch (e) { twApiLib = null; }
          resolve(twApiLib);
        };
        sc.onload = done;
        sc.onerror = done;
        setTimeout(done, 12000);
        document.head.appendChild(sc);
      } catch (e) { resolve(null); }
    });
    return twApiLoading;
  }
  function deckTwitchApiSlotOf(el) {
    try {
      for (let k = 0; k < MAX_SLOTS; k++) {
        if (screens[k] && screens[k].contains(el) && slots[k] && slots[k].parsed && slots[k].parsed.kind === 'twitch-vod') return k;
      }
    } catch (e) {}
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
        f.src = 'https://player.twitch.tv/?video=' + encodeURIComponent(vid) +
          '&parent=' + encodeURIComponent(parent) + '&parent=127.0.0.1&autoplay=true&muted=' + (muted ? 'true' : 'false');
        f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write';
        f.allowFullscreen = true;
        container.appendChild(f);
      } catch (e) {}
      container._twApiFailed = true;
      try { const si = deckTwitchApiSlotOf(container); if (si >= 0) deckVodChatRefresh(si, false); } catch (e) {}
      return;
    }
    try {
      const parents = [];
      [location.hostname, 'localhost', '127.0.0.1'].forEach(h => { if (h && parents.indexOf(h) < 0) parents.push(h); });
      const player = new Player(container, { video: vid, width: '100%', height: '100%', autoplay: true, muted: muted, parent: parents });
      container._twPlayer = player;
      try {
        player.addEventListener(window.Twitch.Player.READY, () => {
          try {
            container._twReady = true;
            const si = deckTwitchApiSlotOf(container);
            if (si >= 0) { try { wdAlive(si); } catch (e) {} deckVodChatRefresh(si, false); }
          } catch (e) {}
        });
        player.addEventListener(window.Twitch.Player.PLAYING, () => {
          try { const si = deckTwitchApiSlotOf(container); if (si >= 0) wdAlive(si); } catch (e) {}
        });
      } catch (e) {}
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
    } catch (e) {}
  }
  function deckTwApiPos(i) {
    try {
      const c = screens[i] && screens[i].querySelector('.twapi-wrap');
      if (c && c._twPlayer && c._twReady) {
        const t = c._twPlayer.getCurrentTime();
        if (isFinite(t) && t >= 0) return t;
      }
    } catch (e) {}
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
      } catch (err) {}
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
      } catch (err) {}
      try {
        for (let si = 0; si < MAX_SLOTS; si++) {
          if (screens[si] && screens[si].contains(v) && slots[si]) {
            try { attachResumeRestore(v, slots[si].url, label); } catch (err) {}
            try {
              const q = slots[si].quality;
              if (q && q !== 'auto') deckApplyKickQuality(v, q);
            } catch (err) {}
            try { v.playbackRate = slotSpeed(si); } catch (err) {}
            break;
          }
        }
      } catch (err) {}
    } catch (e) {}
  }
  // Pre-resolve so first paint is native when possible; failures fall through
  // to the Twitch player iframe inside the normal load chain.
  const __loadUrlTwitchHls = loadUrl;
  loadUrl = async function(raw, targetSlot) {
    try {
      let parsed = null;
      try { parsed = parseUrl(raw); } catch (e) {}
      if (parsed && parsed.kind === 'twitch-vod' && parsed.video && twitchClientId() &&
          !(twitchHlsCache[parsed.video] && twitchHlsCache[parsed.video].hls)) {
        errorLine.textContent = 'Resolving Twitch VOD…';
        await resolveTwitchHls(parsed.video);
        errorLine.textContent = '';
      }
    } catch (e) {}
    return __loadUrlTwitchHls(raw, targetSlot);
  };
