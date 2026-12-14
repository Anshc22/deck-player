  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("natural-commands",run);else run();})(function(){
  // ═══ Natural-language Ctrl+K ═══
  // "show me unwatched Valorant VODs under 20 minutes" → parsed intent, not
  // fuzzy substring. Verbs (show/find/play/queue) + filters (unwatched,
  // live, platform, under/over N min, topic words) route to live category
  // grids or a filtered library list. Anything not confidently parsed falls
  // through to the normal fuzzy palette untouched.
  function deckNLParse(q) {
    const raw = String(q || '').trim();
    const t = raw.toLowerCase();
    if (t.length < 8) return null;
    if (/^https?:/i.test(raw) || /^[>@?]|^v:|^slot:|^=/.test(raw)) return null;
    if (!/\b(show|find|play|open|queue|get|watch|give)\b/.test(t)) return null;
    if (!/\b(live|unwatched|watched|under|over|shorter|longer|minutes?|mins?|hours?|hrs?|vods?|videos?|streams?|clips?|valorant|youtube|twitch|kick)\b/.test(t)) return null;
    const intent = { raw, verb: 'show', live: false, unwatched: false, watched: false, plat: null, underMin: null, overMin: null, topic: '', confident: false };
    const vm = t.match(/\b(show|find|play|open|queue|get|watch)\b/);
    if (vm) intent.verb = vm[1] === 'get' ? 'show' : vm[1];
    if (/\blive\b/.test(t)) intent.live = true;
    if (/\bunwatched\b/.test(t)) intent.unwatched = true;
    if (/\bwatched\b/.test(t) && !intent.unwatched) intent.watched = true;
    const pm = t.match(/\b(youtube|twitch|kick|spotify|rumble)\b/);
    if (pm) intent.plat = pm[1];
    const um = t.match(/under\s+(\d+)\s*(minutes|minute|mins|min|hours|hour|hrs|hr|h)?/);
    if (um) intent.underMin = um[2] && um[2][0] === 'h' ? (+um[1]) * 60 : (+um[1]);
    const om = t.match(/(over|longer than|more than)\s+(\d+)\s*(minutes|minute|mins|min|hours|hour|hrs|hr|h)?/);
    if (om) intent.overMin = om[3] && om[3][0] === 'h' ? (+om[2]) * 60 : (+om[2]);
    let rest = t
      .replace(/\b(show|find|play|open|queue|get|watch)\b/g, ' ')
      .replace(/\bme\b/g, ' ')
      .replace(/\b(all|some|any|the|a|an|of|my|for|with|that|are|is|in|on)\b/g, ' ')
      .replace(/\b(live|unwatched|watched)\b/g, ' ')
      .replace(/\b(youtube|twitch|kick|spotify|rumble)\b/g, ' ')
      .replace(/\b(vods?|videos?|streams?|clips?)\b/g, ' ')
      .replace(/(under|over|longer than|more than|shorter than|less than)\s*\d+\s*(minutes|minute|mins|min|hours|hour|hrs|hr|h)?/g, ' ')
      .replace(/\s+/g, ' ').trim();
    intent.topic = rest.slice(0, 60);
    intent.confident = !!(intent.live || intent.unwatched || intent.watched || intent.underMin != null || intent.overMin != null || intent.plat || intent.topic);
    return intent.confident ? intent : null;
  }
  function deckNLDurOf(it) {
    try {
      // Durations throughout Deck are seconds — normalize to minutes.
      if (it.dur != null && isFinite(it.dur)) return Math.round(it.dur / 60);
      if (it.durSec != null && isFinite(it.durSec)) return Math.round(it.durSec / 60);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:44', e); }
    return null;
  }
  function deckNLLibrary(intent) {
    const out = [];
    try {
      const rm = (typeof loadResumeMap === 'function') ? loadResumeMap() : {};
      Object.keys(rm).forEach((k) => {
        const e = rm[k] || {};
        const u = /^https?:/.test(k) ? k : (e.u || e.url);
        if (!u) return;
        out.push({ url: u, title: e.label || u, channel: e.channel || '', dur: e.dur, ts: e.ts, from: 'resume' });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:57', e); }
    try {
      if (typeof deckHistItems === 'function') {
        deckHistItems().forEach((h) => {
          if (!h || !h.url) return;
          if (out.some(x => { try { return deckCanonUrl(x.url) === deckCanonUrl(h.url); } catch (err) { return x.url === h.url; } })) return;
          out.push({ url: h.url, title: h.title || h.url, channel: h.channel || '', dur: h.dur, from: 'history' });
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:66', e); }
    return out.filter((it) => {
      try {
        if (intent.unwatched) { try { if (deckIsWatched(it.url)) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:69', e); } }
        if (intent.watched) { try { if (!deckIsWatched(it.url)) return false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:70', e); } }
        if (intent.plat) {
          try {
            const p = parseUrl(it.url);
            if (!p || (p.kind || '').indexOf(intent.plat) !== 0) {
              if (!((intent.plat === 'youtube' && p && p.kind === 'youtube-channel'))) return false;
            }
          } catch (e) { return false; }
        }
        const mins = deckNLDurOf(it);
        if (intent.underMin != null && !(mins != null && mins < intent.underMin)) return false;
        if (intent.overMin != null && !(mins != null && mins > intent.overMin)) return false;
        if (intent.topic) {
          const hay = ((it.title || '') + ' ' + (it.channel || '')).toLowerCase();
          if (intent.topic.split(' ').some(w => w && hay.indexOf(w) < 0)) return false;
        }
        return true;
      } catch (e) { return false; }
    }).slice(0, 12);
  }
  async function deckNLRun(intent) {
    try {
      // Live topic → Twitch category grid with multi-select.
      if (intent.live || (intent.topic && !intent.unwatched && !intent.underMin && !intent.watched)) {
        const game = intent.topic || 'Just Chatting';
        errorLine.textContent = 'Finding live ' + game + '…';
        const r = window.deck && window.deck.twBrowse ? await window.deck.twBrowse({ op: 'game', name: game, first: 24 }) : null;
        const streams = r && r.ok && r.streams;
        if (streams && streams.length) {
          try { closePalette(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:99', e); }
          const bd = msModal('nlModal', '<h2>Live · ' + '</h2><div class="cat-grid" id="nlGrid"></div><div class="actions"><span class="hint" id="nlSel" style="margin:0;flex:1"></span><button type="button" id="nlQueue">Queue selected</button><button type="button" id="nlOpen" class="primary">Open in a grid</button><button type="button" id="nlClose">Close</button></div>', 'ms-modal cat-modal');
          try { bd.querySelector('h2').textContent = 'Live · ' + String(r.title || game).slice(0, 50); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:101', e); }
          const grid = bd.querySelector('#nlGrid');
          const sel = new Map();
          const paintSel = () => { try { bd.querySelector('#nlSel').textContent = sel.size ? sel.size + ' selected' : 'Click streams to select several.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:104', e); } };
          streams.forEach((s) => {
            const c = document.createElement('div');
            c.className = 'cat-card';
            c.innerHTML = '<div class="cat-th"><img loading="lazy" alt=""><span class="cat-v"></span><i class="cat-ck">✓</i></div><div class="cat-m"><b></b><span></span></div>';
            try { c.querySelector('img').src = s.thumb || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:109', e); }
            try { c.querySelector('.cat-v').textContent = (s.viewers != null ? s.viewers + ' watching' : ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:110', e); }
            try { c.querySelector('b').textContent = s.title || s.url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:111', e); }
            try { c.querySelector('span:last-child').textContent = (s.name || s.login || '') + (s.game ? ' · ' + s.game : ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:112', e); }
            c.addEventListener('click', (e) => {
              window.DeckRangeSelection.toggleMap(grid, '.cat-card', sel, e, c, u => streams.find(it => it.url === u));
              paintSel();
            });
            c.addEventListener('dblclick', () => { try { bd.remove(); loadUrl(s.url, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:117', e); } });
            grid.appendChild(c);
          });
          paintSel();
          bd.querySelector('#nlQueue').addEventListener('click', (e) => {
            e.stopPropagation();
            const entries = [];
            sel.forEach((s2, u) => entries.push({ url: u, label: s2.title || u }));
            if (typeof deckAddManyMenuOpen === 'function') {
              deckAddManyMenuOpen(e.currentTarget, entries, { emptyText: 'Select one or more streams first.' });
              return;
            }
            let n = 0;
            sel.forEach((s2, u) => { try { if (typeof deckQueueAddItem === 'function' && deckInQueue(u) < 0) { deckQueueAddItem(u, s2.title || u); n++; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:123', err); } });
            try { saveQueue(); renderQueue(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:124', err); }
            errorLine.textContent = 'Queued ' + n + ' stream' + (n === 1 ? '' : 's') + '.';
          });
          bd.querySelector('#nlOpen').addEventListener('click', () => {
            const urls = Array.from(sel.keys());
            bd.remove();
            try { if (typeof dcOpenGrid === 'function') dcOpenGrid(urls, 'Live:'); else urls.slice(0, 4).forEach((u, k) => setTimeout(() => loadUrl(u, k), 100 + k * 150)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:130', e); }
          });
          bd.querySelector('#nlClose').addEventListener('click', () => bd.remove());
          return true;
        }
        // No live category hit → fall through to library search below.
      }
      const items = deckNLLibrary(intent);
      try { closePalette(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:138', e); }
      if ((intent.verb === 'play' || intent.verb === 'open') && items.length) {
        try { input.value = items[0].url; loadUrl(items[0].url, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:140', e); }
        return true;
      }
      if (intent.verb === 'queue' && items.length) {
        if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
          window.DeckPlayQueue.addMany(items.map(it => ({ url: it.url, label: it.title || it.url })));
          return true;
        }
        let n = 0;
        items.forEach((it) => { try { if (typeof deckQueueAddItem === 'function' && deckInQueue(it.url) < 0) { deckQueueAddItem(it.url, it.title || it.url); n++; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:145', e); } });
        try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:146', e); }
        errorLine.textContent = 'Queued ' + n + ' matching video' + (n === 1 ? '' : 's') + '.';
        return true;
      }
      const bd2 = msModal('nlModal', '<h2>Matches</h2><div class="ev-list" id="nlList"></div><div class="actions"><button type="button" class="primary" id="nlClose2">Done</button></div>', 'ms-modal');
      const box = bd2.querySelector('#nlList');
      box.innerHTML = items.length ? items.map((it, k) => '<div class="tg-row" data-k="' + k + '"><b></b><em></em><span class="tg-sp"></span><button type="button">▶</button></div>').join('') : '<div class="ms-empty">Nothing in your library matches — try fewer filters.</div>';
      items.forEach((it, k) => {
        try {
          const row = box.querySelector('[data-k="' + k + '"]');
          row.querySelector('b').textContent = String(it.title || it.url).slice(0, 70);
          row.querySelector('em').textContent = String(it.channel || it.from || '').slice(0, 30);
          row.querySelector('button').addEventListener('click', () => { try { input.value = it.url; loadUrl(it.url, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:158', e); } });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:159', e); }
      });
      bd2.querySelector('#nlClose2').addEventListener('click', () => bd2.remove());
      return true;
    } catch (e) { return false; }
  }
  function deckNLDescribe(intent) {
    const bits = [];
    if (intent.live) bits.push('live');
    if (intent.unwatched) bits.push('unwatched');
    if (intent.watched) bits.push('watched');
    if (intent.plat) bits.push(intent.plat);
    if (intent.underMin != null) bits.push('under ' + intent.underMin + ' min');
    if (intent.overMin != null) bits.push('over ' + intent.overMin + ' min');
    if (intent.topic) bits.push('“' + intent.topic + '”');
    return intent.verb + ' ' + (bits.join(' · ') || 'videos');
  }
  try {
    const __bpiNL = buildPaletteItems;
    buildPaletteItems = function(q) {
      const r = __bpiNL.apply(this, arguments);
      try {
        const intent = deckNLParse(q);
        if (!intent) return r;
        const label = '✨ ' + deckNLDescribe(intent) + ' — Enter to run';
        paletteItems = [{ label, run: () => deckNLRun(intent), icon: 'sparkles', __nl: true, hay: 'natural language' }];
        paletteIndex = 0;
        if (deckPaletteCollecting) return r;
        paletteList.innerHTML = '';
        const div = document.createElement('div');
        div.className = 'palette-item active';
        div.textContent = label;
        div.addEventListener('click', () => { try { deckNLRun(intent); } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:190', e); } closePalette(); });
        paletteList.appendChild(div);
        const hint = document.createElement('div');
        hint.className = 'pal-sec';
        hint.textContent = 'Natural language — filters: live · unwatched · platform · under / over N min · topic';
        paletteList.appendChild(hint);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:196', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:199', e); }
  try {
    Object.assign(window.__deck25, {
      nlParse: (q) => deckNLParse(q),
      nlRun: (q) => { const it = deckNLParse(q); return it ? deckNLRun(it) : false; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('142-nl-palette:205', e); }

  });
