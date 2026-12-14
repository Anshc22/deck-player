  // ═══ Queue history + save-as-playlist ═══
  // Every finished or cleared queue is snapshotted (last 10); restore or
  // append them later. The whole queue also saves to a playlist in one tap.
  const QH_KEY = 'deck_queue_hist_v1';
  function qhAll() { try { return JSON.parse(localStorage.getItem(QH_KEY) || '[]') || []; } catch (e) { return []; } }
  function qhSave(h) { try { localStorage.setItem(QH_KEY, JSON.stringify(h.slice(-10))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:6', e); } }
  function qhSig(items) {
    try {
      if (!items || !items.length) return '';
      return items.length + '|' + items[0].url + '|' + items[items.length - 1].url;
    } catch (e) { return ''; }
  }
  function qhSnap(reason) {
    try {
      if (!ytQueue || !ytQueue.length) return false;
      const items = ytQueue.map(q => ({ url: q.url, label: q.label || q.url }));
      const h = qhAll();
      if (h.length && qhSig(h[h.length - 1].items) === qhSig(items)) return false;
      h.push({ at: Date.now(), reason: reason || 'saved', items });
      qhSave(h);
      return true;
    } catch (e) { return false; }
  }
  let qhPrevLen = -1;
  try {
    const __saveQueueHist = saveQueue;
    saveQueue = function() {
      const r = __saveQueueHist.apply(this, arguments);
      try {
        const n = (typeof ytQueue !== 'undefined' && ytQueue) ? ytQueue.length : 0;
        if (qhPrevLen > 0 && n === 0) qhSnap('cleared');
        qhPrevLen = n;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:33', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:36', e); }
  function qhRestore(idx, append) {
    try {
      const h = qhAll();
      const e = h[idx];
      if (!e || !e.items || !e.items.length) return false;
      if (append) {
        const have = new Set(ytQueue.map(q => q.url));
        e.items.forEach(it => { if (!have.has(it.url)) { ytQueue.push({ url: it.url, label: it.label }); have.add(it.url); } });
      } else {
        ytQueue = e.items.map(it => ({ url: it.url, label: it.label }));
        ytQueueIndex = 0;
      }
      saveQueue(); renderQueue();
      errorLine.textContent = (append ? 'Appended ' : 'Restored ') + e.items.length + ' queued videos (' + deckDateTime(new Date(e.at)) + ').';
      return true;
    } catch (e) { return false; }
  }
  function qhOpen() {
    try {
      const all = qhAll();
      const rows = all.map((e, i) => ({ ...e, target: i })).reverse();
      const bd = msModal('qhModal', '<h2>Queue history</h2>' +
        '<p class="hint">Cleared or finished queues land here. Sort, search or export the list.</p>' +
        '<div id="qhList"></div>' +
        '<div class="actions"><button type="button" id="qhSnap">Snapshot current</button><button type="button" class="primary" id="qhClose">Done</button></div>', 'ms-modal');
      const mount = () => DeckTables.mount(bd.querySelector('#qhList'), {
        id: 'queue-history',
        label: 'Queue history',
        rows,
        rowKey: e => String(e.target),
        rowAttributes: e => 'data-target="' + e.target + '"',
        defaultSort: 'when',
        defaultDir: -1,
        empty: 'No past queues yet — cleared or finished queues land here.',
        columns: [
          { id: 'when', label: 'When', value: e => e.at, text: e => deckDateTime(new Date(e.at)) },
          { id: 'items', label: 'Items', value: e => e.items.length, text: e => String(e.items.length) },
          { id: 'preview', label: 'Preview', value: e => e.items.map(x => x.label).join(' '), text: e => e.items.slice(0, 2).map(x => x.label).join(' / ') },
          { id: 'actions', label: 'Actions', sort: false, search: false, hideable: false, export: false,
            render: e => '<button type="button" data-a="restore">Restore</button><button type="button" data-a="append">Append</button>' }
        ]
      });
      mount();
      bd.querySelector('#qhClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:66', e); } });
      bd.querySelector('#qhSnap').addEventListener('click', () => { qhSnap('manual'); errorLine.textContent = 'Queue snapshotted.'; try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:67', e); } qhOpen(); });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const target = +(b.closest('tr')?.dataset.target || -1);
        if (target < 0) return;
        qhRestore(target, b.dataset.a === 'append');
        try { bd.remove(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:74', e2); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:76', e); }
  }
  async function qSaveAsPlaylist() {
    try {
      if (!ytQueue || !ytQueue.length) { errorLine.textContent = 'Queue is empty.'; return false; }
      const name = await askText('Playlist name', 'Queue ' + deckDate(new Date()));
      if (!name) return false;
      const n = deckPlAddItems(String(name).slice(0, 60), ytQueue.map(q => ({ url: q.url, label: q.label })));
      errorLine.textContent = n ? ('Saved ' + n + ' to playlist "' + name.slice(0, 40) + '".') : 'Already in that playlist.';
      return !!n;
    } catch (e) { return false; }
  }
  // ═══ Smart queue fill (infinite radio) ═══
  // When the queue runs dry, append fresh unwatched videos from the channels
  // you watch most (same channel first). Toggle in the palette.
  // Master switch: "Manual queue only" (deck_manual_queue, default ON) means
  // NOTHING fills the Media queue except you — it overrides smart fill,
  // binge mode and upload auto-queue at every automatic call site. Manual
  // adds (buttons, menus, drag & drop, playlists, curator) are unaffected.
  function deckManualQueueOnly() { try { return localStorage.getItem('deck_manual_queue') !== '0'; } catch (e) { return true; } }
  function deckQueueAutoAllowed() { return !deckManualQueueOnly(); }
  function deckQueueAutoBlocked(what) {
    try { errorLine.textContent = 'Manual library is on — skipped auto-adding ' + what + ' (Settings → Manual library only, to allow).'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:98', e); }
    return false;
  }
  function smartFillOn() { try { return localStorage.getItem('deck_smartfill') !== '0'; } catch (e) { return true; } }
  let smartFillSigDone = '';
  function smartFillChanOf(url) {
    try {
      const p = (typeof parseUrl === 'function') ? parseUrl(url) : null;
      if (!p) return null;
      if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && p.channel) return { platform: 'twitch', id: String(p.channel).toLowerCase(), name: p.channel };
      if ((p.kind === 'kick' || p.kind === 'kick-vod') && p.channel) return { platform: 'kick', id: String(p.channel).toLowerCase(), name: p.channel };
      if (p.kind === 'youtube' && p.id && typeof deckVinfoGet === 'function') {
        const v = deckVinfoGet(url) || deckVinfoGet('https://www.youtube.com/watch?v=' + p.id);
        if (v && v.channelId) return { platform: 'youtube', id: v.channelId, name: v.channel || v.channelId };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:113', e); }
    return null;
  }
  async function smartFillOnce() {
    try {
      if (!deckQueueAutoAllowed()) return deckQueueAutoBlocked('smart-fill videos');
      if (!smartFillOn() || !ytQueue || !ytQueue.length) return false;
      const sig = qhSig(ytQueue);
      if (!sig || smartFillSigDone === sig) return false;
      const last = ytQueue[ytQueue.length - 1];
      let cands = [];
      const ch = smartFillChanOf(last.url);
      const tried = [];
      if (ch) tried.push(ch);
      if (typeof deckSuggestChannels === 'function') {
        const plat = (ch && ch.platform) || 'youtube';
        deckSuggestChannels(plat, ch && ch.id).slice(0, 4).forEach(e => tried.push({ platform: e.platform, id: e.id, name: e.name }));
      }
      const have = new Set(ytQueue.map(q => deckSmartFillItemKey(q.url)));
      // AI queue picks (193): gather a wider pool and let the model choose
      // the best 3 for this viewer; otherwise the first 3, as before.
      const aiPick = typeof deckAiFeat === 'function' && deckAiFeat('queue');
      const pool = aiPick ? 12 : 3;
      for (const t of tried) {
        try {
          if (typeof deckChannelFeed !== 'function') break;
          const items = await deckChannelFeed(t);
          (items || []).forEach(it => {
            if (cands.length >= pool || !it || !it.url || have.has(deckSmartFillItemKey(it.url)) || deckSmartFillExcluded(it.url)) return;
            try { if (typeof deckAiQueueMemoryUseOn === 'function' && deckAiQueueMemoryUseOn() && typeof deckAiQueueMemoryHas === 'function' && deckAiQueueMemoryHas(it.url)) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:ai-mem', e); }
            try { if (typeof deckIsWatched === 'function' && deckIsWatched(it.url)) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:142', e); }
            if (it.live || it.upcoming || it.is_live) return;   // never auto-fill with livestreams
            try { if (typeof deckIsLiveNow === 'function' && deckIsLiveNow(it.url)) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:144', e); }
            try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo({ url: it.url, title: it.title, channel: t && t.name, channelId: t && t.id })) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:145', e); }
            have.add(deckSmartFillItemKey(it.url));
            cands.push({ url: it.url, label: it.title || it.url, channel: (t && t.name) || '' });
          });
          if (cands.length >= pool) break;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:150', e); }
      }
      if (!cands.length) return false;
      let aiWhy = '';
      if (aiPick && cands.length > 3) {
        try { const r = await deckAiPickQueue(cands, 3); if (r && r.picks && r.picks.length) { cands = r.picks; aiWhy = r.why || ''; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:155', e); }
      }
      if (sig !== qhSig(ytQueue)) return false;   // the queue changed while the AI was thinking
      if (!smartFillOn() || !deckQueueAutoAllowed()) return false;
      const queued = new Set(ytQueue.map(q => deckSmartFillItemKey(q.url)));
      // Recheck after async feeds / AI: a user may have removed an item
      // while those requests were pending, even if the queue signature matches.
      cands = cands.filter(c => {
        if (!c || !c.url || deckSmartFillExcluded(c.url)) return false;
        try { if (typeof deckAiQueueMemoryUseOn === 'function' && deckAiQueueMemoryUseOn() && typeof deckAiQueueMemoryHas === 'function' && deckAiQueueMemoryHas(c.url)) return false; } catch (_e) { deckDebugCatch('84-queue-smart', _e); }
        const key = deckSmartFillItemKey(c.url);
        if (queued.has(key)) return false;
        queued.add(key); return true;
      }).slice(0, 3).map(c => ({ url: c.url, label: c.label }));
      if (!cands.length) return false;
      smartFillSigDone = sig;
      cands.forEach(c => ytQueue.push(c));
      try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:161', e); }
      errorLine.textContent = 'Smart fill: +' + cands.length + ' from ' + ((tried[0] && tried[0].name) || 'your channels') + (aiWhy ? ' — AI picks: ' + aiWhy : '') + ' (infinite radio is on).';
      return true;
    } catch (e) { return false; }
  }
  setInterval(() => {
    // Near the end of the last queued video? Top up, and snapshot the
    // finished queue for history before it scrolls away.
    try {
      if (!smartFillOn() || (typeof deckQueueAutoAllowed === 'function' && !deckQueueAutoAllowed()) || !ytQueue || !ytQueue.length) return;
      const ap = document.getElementById('queueAutoplay');
      if (ap && !ap.checked) return;
      if (ytQueueIndex < ytQueue.length - 1) return;
      const cur = ytQueue[ytQueueIndex];
      if (!cur) return;
      let frac = -1;
      try {
        if (typeof heatPosDur === 'function') {
          const s = slots[activeSlot];
          if (s && s.url === cur.url) {
            const pd = heatPosDur(activeSlot);
            if (pd && pd.dur > 0) frac = pd.pos / pd.dur;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:185', e); }
      if (frac >= 0.92) {
        qhSnap('finished');
        smartFillOnce();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:190', e); }
  }, 15000);
  // ═══ Mirror finder (dead video → alternate upload) ═══
  function mirrorWords(t) {
    return String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2).slice(0, 12);
  }
  function mirrorScore(title, words) {
    const tl = ' ' + String(title || '').toLowerCase() + ' ';
    let s = 0;
    words.forEach(w => { if (tl.indexOf(' ' + w + ' ') >= 0) s += 2; else if (tl.indexOf(w) >= 0) s += 1; });
    return s;
  }
  async function mirrorFind(url, label) {
    try {
      const p = (typeof parseUrl === 'function') ? parseUrl(url) : null;
      const vid = p && p.kind === 'youtube' ? p.id : (String(url).match(/[?&]v=([A-Za-z0-9_-]{11})/) || [])[1];
      const q = label || url;
      if (!window.deck || !window.deck.feedFetch) { errorLine.textContent = 'Mirror search needs the app bridge.'; return false; }
      errorLine.textContent = 'Searching for another upload…';
      const r = await window.deck.feedFetch('https://www.youtube.com/results?search_query=' + encodeURIComponent(q).slice(0, 120));
      if (!r || !r.ok || !r.text) { errorLine.textContent = 'Search blocked — try again later.'; return false; }
      if (/google\.com\/sorry|unusual traffic/i.test(r.text)) { errorLine.textContent = 'YouTube is rate-limiting search — set an API key or retry later.'; return false; }
      const words = mirrorWords(q);
      const seen = {}, out = [];
      const re = /"videoId":"([A-Za-z0-9_-]{11})"/g;
      let m;
      while ((m = re.exec(r.text)) && out.length < 40) {
        const id = m[1];
        if (seen[id] || id === vid) continue;
        seen[id] = 1;
        const slice = r.text.slice(m.index, m.index + 2500);
        const tm = slice.match(/"title":\{"runs":\[{"text":"((?:[^"\\]|\\.){1,120})/);
        const title = tm ? tm[1].replace(/\\u0026/g, '&').replace(/\\"/g, '"') : id;
        const sc = mirrorScore(title, words);
        if (sc > 0) out.push({ id, title, sc });
      }
      out.sort((a, b) => b.sc - a.sc);
      const top = out.slice(0, 6);
      if (!top.length) { errorLine.textContent = 'No alternate upload found.'; return false; }
      errorLine.textContent = '';
      const bd = msModal('mirrorModal', '<h2>Alternate uploads</h2><p class="hint">Same title, different upload — pick one to load in the active slot.</p>' +
        top.map((c, j) => '<div class="nch-row" data-j="' + j + '"><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="play">Play</button></div>').join('') +
        '<div class="actions"><button type="button" class="primary" id="mirClose">Close</button></div>', 'ms-modal');
      bd.querySelectorAll('.nch-row .lp-m').forEach(el => { el.textContent = top[+el.closest('.nch-row').dataset.j].title; });
      bd.querySelector('#mirClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:234', e); } });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a="play"]');
        if (!b) return;
        const c = top[+b.closest('.nch-row').dataset.j];
        try { bd.remove(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:239', e2); }
        loadUrl('https://www.youtube.com/watch?v=' + c.id, activeSlot);
      });
      return true;
    } catch (e) { errorLine.textContent = 'Mirror search failed.'; return false; }
  }
  function mirrorActive() {
    try {
      const s = slots[activeSlot];
      if (!s || !s.url) { errorLine.textContent = 'Active slot is empty.'; return false; }
      return mirrorFind(s.url, s.label || s.url);
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Save queue as playlist…', run: () => qSaveAsPlaylist(), hay: 'save queue playlist' },
        { label: 'Queue history…', run: () => qhOpen(), hay: 'queue history past restore' },
        { label: 'Snapshot queue to history', run: () => { errorLine.textContent = qhSnap('manual') ? 'Queue snapshotted.' : 'Queue is empty.'; }, hay: 'queue snapshot save history' },
        { label: 'Smart library fill (infinite radio): on / off', run: () => { const on = !smartFillOn(); localStorage.setItem('deck_smartfill', on ? '1' : '0'); errorLine.textContent = 'Smart library fill ' + (on ? 'on.' : 'off.'); }, hay: 'smart fill infinite radio library auto add similar' },
        { label: 'Manual library only (nothing auto-fills it): on / off', run: () => { const on = !deckManualQueueOnly(); try { localStorage.setItem('deck_manual_queue', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:259', e); } errorLine.textContent = on ? 'Manual library on — only you fill the Media library.' : 'Manual library off — smart fill, binge and upload auto-add may add again.'; }, hay: 'manual library queue only you fill auto block smart binge' },
        { label: 'Find a mirror for the active video…', run: () => mirrorActive(), hay: 'mirror alternate upload dead deleted' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:262', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      queueHist: () => qhAll().map(e => ({ at: e.at, n: e.items.length, reason: e.reason })),
      queueHistOpen: () => { qhOpen(); return true; },
      queueHistRestore: (i, append) => qhRestore(i, append),
      queueSnapshot: () => qhSnap('manual'),
      queueSavePlaylist: (name) => {
        if (!name || !ytQueue || !ytQueue.length) return 0;
        try { return deckPlAddItems(String(name).slice(0, 60), ytQueue.map(q => ({ url: q.url, label: q.label }))); } catch (e) { return 0; }
      },
      smartFill: (v) => { if (v !== undefined) localStorage.setItem('deck_smartfill', v ? '1' : '0'); return smartFillOn(); },
      smartFillOnce: () => smartFillOnce(),
      manualQueue: (v) => { if (v !== undefined) { try { localStorage.setItem('deck_manual_queue', v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:275', e); } } return deckManualQueueOnly(); },
      queueAutoAllowed: () => deckQueueAutoAllowed(),
      mirrorParse: (html, vid, q) => {
        const words = mirrorWords(q);
        const seen = {}, out = [];
        const re = /"videoId":"([A-Za-z0-9_-]{11})"/g;
        let m;
        while ((m = re.exec(String(html))) && out.length < 40) {
          const id = m[1];
          if (seen[id] || id === vid) continue;
          seen[id] = 1;
          const slice = String(html).slice(m.index, m.index + 2500);
          const tm = slice.match(/"title":\{"runs":\[{"text":"((?:[^"\\]|\\.){1,120})/);
          const title = tm ? tm[1] : id;
          const sc = mirrorScore(title, words);
          if (sc > 0) out.push({ id, title, sc });
        }
        out.sort((a, b) => b.sc - a.sc);
        return out.slice(0, 6);
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('84-queue-smart:296', e); }
