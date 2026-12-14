  // ═══ "Live now" grid of favorites ═══
  // A thumbnail wall of every live favorite — avatar, name, viewers, game —
  // with one-click open into the first empty slot (or the active slot when
  // full). Separate from the chips: palette ▸ "Live now grid…".
  function liveGridTiles() {
    const out = [];
    try {
      const favs = (typeof favorites !== 'undefined' && favorites) || [];
      favs.forEach((f) => {
        if (!f || !f.url || liveStatus[f.url] !== 'on') return;
        let viewers = null, game = '';
        try {
          const m = (typeof liveMeta !== 'undefined' && liveMeta[f.url]) || {};
          if (m.viewers != null && isFinite(+m.viewers)) viewers = +m.viewers;
          game = String(m.game || '');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:16', e); }
        let label = f.label || f.url;
        try {
          const pk = (typeof parseUrl === 'function' && parseUrl(f.url)) || {};
          const isChan = !!pk && /^(twitch|kick|youtube-channel)$/.test(pk.kind);
          if (!isChan && typeof deckFriendlyLabel === 'function') label = deckFriendlyLabel(f.url, f.label);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:22', e); }
        out.push({ url: f.url, label: String(label || '').replace(/^(twitch|kick|youtube)\s*[·:|-]\s*/i, ''), viewers, game });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:25', e); }
    return out;
  }
  function liveGridTargetSlot() {
    try {
      for (let i = 0; i < layoutCount; i++) if (!slots[i]) return i;
      return Math.max(0, activeSlot | 0);
    } catch (e) { return 0; }
  }
  // Test seam: capture loads instead of performing them.
  let lgCap = null;
  function liveGridDoLoad(url, si) {
    if (lgCap) { try { lgCap.push([url, si]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:37', e); } return; }
    try { loadUrl(url, si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:38', e); }
  }
  function liveGridOpen() {
    try {
      const tiles = liveGridTiles();
      const body = tiles.length ? tiles.map((t) =>
        '<button type="button" class="chip live-grid-tile" data-url="' + escHtml(t.url) + '">' +
        '<img loading="lazy" class="avatar" alt="" style="display:none;width:40px;height:40px;border-radius:50%">' +
        '<span class="dot" style="background:#e5484d"></span>' +
        '<span class="label"></span>' +
        (t.viewers != null ? '<span class="fav-viewers">' + escHtml(typeof deckCompactViewers === 'function' ? deckCompactViewers(t.viewers) : String(t.viewers)) + ' 👁</span>' : '') +
        (t.game ? '<span class="lg-game"></span>' : '') +
        '</button>').join('')
        : '<div class="ms-empty">No live favorites right now — star a channel and it shows up here when it goes live.</div>';
      const bd = msModal('liveGridModal', '<h2>Live now <span class="ew-sub">' + tiles.length + ' live</span></h2>' +
        '<div class="live-grid" id="liveGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;max-height:60vh;overflow:auto">' + body + '</div>' +
        '<div class="actions"><button type="button" class="primary" id="liveGridClose">Close</button></div>', 'ms-modal live-grid-modal');
      bd.querySelectorAll('.live-grid-tile').forEach((b) => {
        const t = tiles.find(x => x.url === b.dataset.url);
        if (!t) return;
        b.querySelector('.label').textContent = t.label;
        if (t.game) b.querySelector('.lg-game').textContent = t.game;
        b.addEventListener('click', () => {
          const si = liveGridTargetSlot();
          try { errorLine.textContent = 'Opening ' + t.label + ' in slot ' + (si + 1) + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:62', e); }
          liveGridDoLoad(t.url, si);
          try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:64', e); }
        });
        // Async avatars (same fetchers as the chips).
        (async () => {
          try {
            const parsed = parseUrl(t.url);
            let img = null;
            if (parsed && parsed.kind === 'twitch' && parsed.channel && typeof fetchTwitchAvatar === 'function') img = await fetchTwitchAvatar(parsed.channel);
            else if (parsed && parsed.kind === 'kick' && parsed.channel && typeof fetchKickAvatar === 'function') img = await fetchKickAvatar(parsed.channel);
            else if (parsed && (parsed.kind === 'youtube-channel' || parsed.kind === 'youtube') && parsed.channelId && typeof fetchYoutubeAvatar === 'function') img = await fetchYoutubeAvatar(parsed.channelId);
            const av = b.querySelector('.avatar');
            if (typeof deckAvatarImgSet === 'function') deckAvatarImgSet(av, img);
            else if (img && av) { av.src = img; av.style.display = ''; }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:77', e); }
        })();
      });
      bd.querySelector('#liveGridClose').addEventListener('click', () => bd.remove());
      return true;
    } catch (e) { try { errorLine.textContent = 'Live grid unavailable: ' + String((e && e.message) || e).slice(0, 80); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:82', e2); } return false; }
  }
  try {
    deckPaletteExtra.push({ label: 'Live now grid… (every live favorite)', run: () => liveGridOpen(), hay: 'live now grid wall favorites live thumbnails open' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:86', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      liveGridTiles: () => liveGridTiles(),
      liveGridCount: () => liveGridTiles().length,
      liveGridTargetSlot: () => liveGridTargetSlot(),
      liveGridOpen: () => liveGridOpen(),
      liveGridCapture: (on) => { if (on) lgCap = []; const out = lgCap || []; if (!on) lgCap = null; return out; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('199-live-grid:95', e); }
