  // ═══ Recommended + Trending shelves ═══
  // Recommended ranks your unwatched history and unwatched favorites by
  // channel affinity (channels you watch most rank first). Trending merges
  // Twitch top streams (key-free GQL) with YouTube's live hub (key-free scrape).
  function deckRecKey(it) {
    try {
      const url = String(it.url || '');
      const plat = /twitch\.tv/i.test(url) ? 'twitch' : /kick\.com/i.test(url) ? 'kick' : String(it.plat || '').toLowerCase();
      let ch = String(it.channel || '').toLowerCase();
      if (!ch) {
        const p = parseUrl(url);
        if (p) {
          if (p.kind === 'twitch' && p.channel) ch = p.channel.toLowerCase();
          else if (p.kind === 'kick' && p.channel) ch = p.channel.toLowerCase();
          else if (p.kind === 'youtube-channel') ch = String(p.channelId || p.handle || '').toLowerCase();
        }
      }
      if (!ch) {
        // VOD / clip URLs that carry the channel in the path (twitch.tv/xqc/videos/1).
        const m = url.match(/^https?:\/\/(?:www\.|m\.)?(twitch\.tv|kick\.com)\/([A-Za-z0-9_]+)(?:[/?#]|$)/i);
        if (m && !/^(videos|clip|clips|directory|search)$/i.test(m[2])) ch = m[2].toLowerCase();
      }
      return (plat || 'other') + ':' + (ch || url.toLowerCase());
    } catch (e) { return 'other:' + String(it.url || ''); }
  }
  function deckRecs(limit) {
    try {
      const hist = (typeof deckHistItems === 'function' ? deckHistItems() : []) || [];
      const aff = {};
      hist.forEach(h => {
        if (!h || !h.url) return;
        const k = deckRecKey(h);
        aff[k] = (aff[k] || 0) + 1;
      });
      const seen = {};
      hist.forEach(h => { if (h && h.url) seen[h.url] = 1; });
      const cands = [];
      hist.forEach(h => {
        if (!h || !h.url || h.done) return;
        let done = false;
        try { const w = deckWatchInfo(h.url); if (w && w.done) done = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:41', e); }
        if (done) return;
        cands.push({ url: h.url, title: h.title || h.url, channel: h.channel || '', plat: h.plat || '', last: h.last || 0, why: aff[deckRecKey(h)] || 0, fav: false });
      });
      try {
        (favorites || []).forEach(f => {
          if (!f || !f.url || seen[f.url]) return;
          cands.push({ url: f.url, title: f.label || f.url, channel: '', plat: '', last: 0, why: 0, fav: true });
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:50', e); }
      cands.sort((a, b) => ((b.why - a.why) || ((b.last || 0) - (a.last || 0))));
      return cands.slice(0, Math.max(1, Math.min(60, +limit || 24)));
    } catch (e) { return []; }
  }
  function deckShelfRows(box, items, emptyText) {
    box.innerHTML = '';
    if (!items.length) {
      const d = document.createElement('div');
      d.className = 'ms-empty';
      d.textContent = emptyText;
      box.appendChild(d);
      return;
    }
    items.forEach(it => {
      const row = document.createElement('div');
      row.className = 'nch-row lk-row shelf-row';
      row.tabIndex = -1;
      let avHtml = '';
      try { avHtml = (typeof deckAvatarTag === 'function') ? deckAvatarTag(it.url, 26) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:69', e); }
      let siteHtml = '';
      try { siteHtml = (typeof deckSiteIcon === 'function' && !deckAvHasPlat(avHtml)) ? deckSiteIcon(it.url, null, 'dk-plat') : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:71', e); }
      row.innerHTML = '<span class="shelf-av">' + avHtml + '</span>' +
        '<span class="shelf-main"><b></b><span class="lp-s"></span></span>' +
        '<span class="shelf-plat">' + siteHtml + '</span>';
      row.querySelector('b').textContent = String(it.title || it.url || '').slice(0, 80);
      const sub = row.querySelector('.lp-s');
      const bits = [];
      if (it.chan) bits.push(it.chan);
      if (it.game) bits.push(it.game);
      if (it.views != null) bits.push(typeof deckCompactViewers === 'function' ? deckCompactViewers(it.views) + ' watching' : (it.views + ' watching'));
      if (it.why) bits.push('because you watch ' + it.why);
      sub.textContent = bits.join(' · ');
      row.addEventListener('click', () => {
        try { document.getElementById('urlInput').value = it.url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:84', e); }
        try { loadUrl(it.url, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:85', e); }
      });
      box.appendChild(row);
      try {
        if (typeof deckAvatarResolve === 'function') deckAvatarResolve(it.url).then((img) => {
          try {
            if (!img || !row.isConnected) return;
            const ph = row.querySelector('.shelf-av .deck-av-ph');
            if (ph) ph.outerHTML = '<img class="deck-av" style="width:26px;height:26px" src="' + escHtml(img) + '" alt="" loading="lazy">';
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:94', e); }
        }).catch(() => {});
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:96', e); }
    });
    try { deckListKeys(box, { itemSel: '.lk-row', onPick: (row) => row.click() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:98', e); }
  }
  function deckRecsOpen() {
    const items = deckRecs(24).map(c => {
      let chan = c.channel || '';
      try {
        if (!chan) {
          const p = parseUrl(c.url);
          if (p && (p.kind === 'twitch' || p.kind === 'kick') && p.channel) chan = p.channel;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:108', e); }
      return { url: c.url, title: c.title, why: chan || (c.fav ? 'saved favorite' : '') };
    });
    const bd = msModal('recModal', '<h2>Recommended</h2><div class="ev-list" id="recList"></div>' +
      '<div class="actions"><button type="button" class="primary" id="recClose">Done</button></div>', 'ms-modal');
    deckShelfRows(bd.querySelector('#recList'), items, 'Nothing to recommend yet — watch something first.');
    bd.querySelector('#recClose').addEventListener('click', () => bd.remove());
    return true;
  }
  async function deckTrendOpen() {
    const bd = msModal('trendModal', '<h2>Trending</h2>' +
      '<div class="menu-group-label">Twitch · live now</div><div class="ev-list" id="trendTw"><div class="ms-empty">Loading…</div></div>' +
      '<div class="menu-group-label">YouTube · live now</div><div class="ev-list" id="trendYt"><div class="ms-empty">Loading…</div></div>' +
      '<div class="actions"><button type="button" class="primary" id="trendClose">Done</button></div>', 'ms-modal');
    bd.querySelector('#trendClose').addEventListener('click', () => bd.remove());
    const paint = (boxSel, items, emptyText, mapFn) => {
      const box = bd.querySelector(boxSel);
      if (!box || !box.isConnected) return false;
      deckShelfRows(box, (items || []).map(mapFn), emptyText);
      return true;
    };
    try {
      const tw = window.deck && window.deck.twBrowse ? await window.deck.twBrowse({ op: 'top', first: 20 }) : null;
      paint('#trendTw', (tw && tw.ok && tw.streams) || [], 'Twitch trending unreadable right now.',
        s => ({ url: s.url, title: s.title, chan: s.name, game: s.game, views: s.viewers }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:133', e); }
    try {
      const yt = window.deck && window.deck.ytTrending ? await window.deck.ytTrending() : null;
      paint('#trendYt', (yt && yt.ok && yt.items) || [], 'YouTube live unreadable right now.',
        v => ({ url: v.url, title: v.title, chan: v.channel, views: v.views }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:138', e); }
    return true;
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Recommended for you…', run: () => deckRecsOpen(), hay: 'recommended for you because watch suggestions discover' },
        { label: 'Trending across Twitch + YouTube…', run: () => deckTrendOpen(), hay: 'trending top live popular now' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:147', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      recs: (n) => deckRecs(n).map(c => ({ url: c.url, title: c.title, why: c.why })),
      recsOpen: () => deckRecsOpen(),
      trendOpen: () => deckTrendOpen()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('118-shelves:155', e); }
