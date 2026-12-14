  // ═══ Queue + library batch 2: playlist rules, stale favorites, auto-titles ═══
  // ——— Autoplay rules per playlist: shuffle / repeat-one / loop ———
  // Autoplay rules (shuffle / repeat). Not deckPlRules: smart-playlist rules (41) own that name.
  function deckPlAutoRules() { try { return JSON.parse(localStorage.getItem('deck_pl_rules_v1') || '{}') || {}; } catch (e) { return {}; } }
  let deckPlNow = '';
  function deckPlAutoRule(name) { try { return deckPlAutoRules()[name] || null; } catch (e) { return null; } }
  function deckPlQueueSig() {
    try {
      const nm = deckPlNow;
      if (!nm) return '';
      const pl = (typeof deckPlaylists !== 'undefined' && deckPlaylists[nm]) || null;
      if (!pl) return '';
      const a = pl.map(it => it.url).sort().join('|');
      const pq = window.DeckPlayQueue;
      const pqItems = pq && typeof pq.state === 'function' ? pq.state().items : null;
      const list = (Array.isArray(pqItems) && pqItems.length) ? pqItems : ytQueue;
      const b = (list || []).map(it => it.url).sort().join('|');
      return (a && a === b) ? nm : '';
    } catch (e) { return ''; }
  }
  window.addEventListener('deck-play-queue-changed', () => {
    try {
      const pq = window.DeckPlayQueue;
      const items = pq && typeof pq.state === 'function' ? pq.state().items : null;
      if (!items || !items.length) deckPlNow = '';
    } catch (_e) { deckDebugCatch('154-queue-library-new', _e); }
  });
  try {
    const __plPlay = deckPlPlay;
    deckPlPlay = function(name, startIdx, shuffle) {
      try {
        const rules = deckPlAutoRules();
        const r = rules[name];
        if (r && r.shuffle) shuffle = true;
        deckPlNow = name;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:26', e); }
      return __plPlay.apply(this, [name, startIdx, shuffle]);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:29', e); }
  try {
    const __danRules = deckAutoplayNext;
    deckAutoplayNext = async function(i) {
      try {
        const pq = window.DeckPlayQueue;
        const st = pq && typeof pq.state === 'function' ? pq.state() : null;
        const items = (st && Array.isArray(st.items)) ? st.items : [];
        const nm = deckPlQueueSig();
        const r = nm ? deckPlAutoRule(nm) : null;
        if (r && items.length) {
          const qi = typeof st.index === 'number' ? st.index : -1;
          if (r.repeatOne && qi >= 0 && items[qi]) { pq.play(qi, i); return true; }
          if (r.shuffle && items.length > 1) {
            const cands = [];
            const unwatched = [];
            for (let idx = 0; idx < items.length; idx++) {
              if (idx === qi) continue;
              cands.push(idx);
              if (typeof deckIsWatched !== 'function' || !deckIsWatched(items[idx].url)) unwatched.push(idx);
            }
            const pool = unwatched.length ? unwatched : cands;
            const k = pool[Math.floor(Math.random() * pool.length)];
            pq.play(k, i);
            return true;
          }
          if (r.loop && qi >= items.length - 1) { pq.play(0, i); return true; }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:46', e); }
      return __danRules.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:49', e); }
  function deckPlRulesOpen() {
    try {
      const names = (typeof deckPlaylists !== 'undefined' ? Object.keys(deckPlaylists) : []).sort((a, b) => a.localeCompare(b));
      const rules = deckPlAutoRules();
      const bd = msModal('plRulesModal', '<h2>Autoplay rules per playlist</h2><p class="hint">Apply while a playlist is playing through the queue.</p>' +
        (names.length ? '<div class="ev-list">' + names.map((n) => {
          const r = rules[n] || {};
          return '<div class="tg-row" data-n="' + escHtml(n).replace(/"/g, '&quot;') + '"><b>' + escHtml(n) + '</b><span class="tg-sp"></span>' +
            '<button type="button" data-r="shuffle" title="Pick random next">Shuffle: ' + (r.shuffle ? 'on' : 'off') + '</button>' +
            '<button type="button" data-r="repeatOne" title="Replay the same item">Repeat 1: ' + (r.repeatOne ? 'on' : 'off') + '</button>' +
            '<button type="button" data-r="loop" title="Wrap to the start at the end">Loop: ' + (r.loop ? 'on' : 'off') + '</button></div>';
        }).join('') + '</div>' : '<div class="ms-empty">No playlists yet.</div>') +
        '<div class="actions"><button type="button" class="primary" id="plrClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#plrClose').addEventListener('click', () => bd.remove());
      bd.querySelectorAll('.tg-row[data-n]').forEach((row) => {
        row.querySelectorAll('button[data-r]').forEach((b) => b.addEventListener('click', () => {
          try {
            const n = row.dataset.n, k = b.dataset.r;
            const all = deckPlAutoRules();
            const cur = all[n] || {};
            cur[k] = !cur[k];
            if (!cur.shuffle && !cur.repeatOne && !cur.loop) delete all[n];
            else all[n] = cur;
            localStorage.setItem('deck_pl_rules_v1', JSON.stringify(all));
            b.textContent = b.textContent.replace(/: (on|off)$/, ': ' + (cur[k] ? 'on' : 'off'));
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:75', e); }
        }));
      });
      return true;
    } catch (e) { return false; }
  }
  // ——— Stale favorites: unopened 60+ days → keep / mute / drop ———
  function deckFavLastOpen(url) {
    try {
      let best = 0;
      if (typeof deckWatchInfo === 'function') { const w = deckWatchInfo(url); if (w && w.last) best = Math.max(best, w.last); }
      if (typeof deckHistItems === 'function') {
        deckHistItems().forEach((h) => { try { if (h && h.url === url && h.last) best = Math.max(best, h.last); } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:87', e); } });
      }
      return best;
    } catch (e) { return 0; }
  }
  function deckStaleNudge() {
    try {
      const days = 60, cut = Date.now() - days * 86400000;
      const stale = (favorites || []).filter(f => f && f.url && deckFavLastOpen(f.url) > 0 && deckFavLastOpen(f.url) < cut).slice(0, 30);
      const bd = msModal('staleModal', '<h2>Stale favorites</h2><p class="hint">Unopened 60+ days — keep, mute notifications, or drop.</p>' +
        (stale.length ? '<div class="ev-list">' + stale.map((f, k) => '<div class="tg-row" data-k="' + k + '"><b></b><em></em><span class="tg-sp"></span>' +
          '<button type="button" data-a="keep">Keep</button><button type="button" data-a="mute">Mute</button><button type="button" data-a="drop">Drop</button></div>').join('') + '</div>'
          : '<div class="ms-empty">Nothing stale — everything gets watched.</div>') +
        '<div class="actions"><button type="button" class="primary" id="staleClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#staleClose').addEventListener('click', () => bd.remove());
      stale.forEach((f, k) => {
        try {
          const row = bd.querySelector('[data-k="' + k + '"]');
          row.querySelector('b').textContent = String(f.label || f.url).slice(0, 60);
          row.querySelector('em').textContent = 'last opened ' + (function() { try { return deckAgo(deckFavLastOpen(f.url)); } catch (e) { return 'long ago'; } })();
          row.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
            try {
              const a = b.dataset.a;
              if (a === 'drop') {
                favorites = favorites.filter(x => x.url !== f.url);
                try { saveFavorites(); renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:112', e); }
                errorLine.textContent = 'Dropped favorite.';
              } else if (a === 'mute') {
                let key = null;
                try { key = (typeof lfChanKey === 'function') ? lfChanKey(f.url) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:116', e); }
                if (key && window.__deck25 && typeof window.__deck25.nchSet === 'function') window.__deck25.nchSet(key, 'off');
                else { errorLine.textContent = 'Mute needs the notification center — kept instead.'; return; }
                errorLine.textContent = 'Muted notifications for this channel.';
              } else {
                errorLine.textContent = 'Kept.';
              }
              row.remove();
              if (!bd.querySelector('.tg-row')) bd.remove();
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:125', e); }
          }));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:127', e); }
      });
      return true;
    } catch (e) { return false; }
  }
  // ——— Auto-titles: name raw queue rows, number same-channel runs ———
  async function deckQueueAutoTitle() {
    try {
      if (!ytQueue.length) { errorLine.textContent = 'Queue is empty.'; return false; }
      let named = 0;
      for (const it of ytQueue) {
        try {
          if (!it || !it.url) continue;
          const raw = !it.label || it.label === it.url || /^(YouTube video|YouTube · [A-Za-z0-9_-]{6,})$/.test(String(it.label));
          if (!raw) continue;
          let title = '';
          try {
            const v = (typeof deckVinfoGet === 'function') ? deckVinfoGet(it.url) : {};
            title = (v && v.title) || '';
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:146', e); }
          if (!title) {
            try {
              const f = (typeof deckVinfoFetch === 'function') ? deckVinfoFetch(it.url) : null;
              if (f && f.then) await f;
              const v2 = deckVinfoGet(it.url) || {};
              title = v2.title || '';
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:153', e); }
          }
          if (title && title !== it.label) { it.label = title; named++; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:156', e); }
      }
      // Number consecutive same-channel runs: "Ep. N — title".
      try {
        let run = [];
        const flush = () => {
          if (run.length >= 2) run.forEach((it, k) => {
            try {
              if (!/^Ep\. \d+ — /.test(it.label)) { it.label = 'Ep. ' + (k + 1) + ' — ' + it.label; named++; }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:165', e); }
          });
          run = [];
        };
        const chanOf = (u) => {
          try {
            if (typeof deckCpKey === 'function') return deckCpKey(u);
            const p = parseUrl(u);
            return p ? (p.kind + ':' + (p.channel || p.id || '')) : u;
          } catch (e) { return u; }
        };
        let last = null;
        ytQueue.forEach((it) => {
          const c = chanOf(it.url);
          if (c && c === last) run.push(it);
          else { flush(); run = [it]; last = c; }
        });
        flush();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:183', e); }
      try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:184', e); }
      errorLine.textContent = named ? 'Titled ' + named + ' queue row' + (named === 1 ? '' : 's') + '.' : 'Nothing untitled found.';
      return named > 0;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Autoplay rules per playlist…', run: () => deckPlRulesOpen(), icon: 'playlist', hay: 'playlist autoplay shuffle repeat loop rules' },
      { label: 'Stale favorites: review unopened…', run: () => deckStaleNudge(), icon: 'clock', hay: 'stale favorites unopened keep mute drop prune' },
      { label: 'Auto-title untitled queue rows', run: () => deckQueueAutoTitle(), icon: 'edit', hay: 'queue auto title rename episode' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:195', e); }
  try {
    Object.assign(window.__deck25, {
      plRules: () => deckPlRulesOpen(), staleFav: () => deckStaleNudge(), queueTitles: () => deckQueueAutoTitle()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('154-queue-library-new:200', e); }
