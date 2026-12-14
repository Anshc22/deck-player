  // ═══ AI queue curator: "2 hours of chill content for cooking" ═══
  // Reads a time budget out of the sentence (default 1 h), takes your
  // unwatched library (favorites + Watch Later, remaining time for half-
  // watched ones), fills missing durations, then asks the AI to pick and
  // order videos for the vibe. Picks are packed to the budget (±5 %, gaps
  // topped up with the best-fitting leftovers). Without an AI key it still
  // works on keywords + the channels you watch most, and says so.
  const CUR_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, a: 1, an: 1 };
  function curParseDur(text) {
    const s = ' ' + String(text || '').toLowerCase().replace(/-/g, ' ') + ' ';
    if (/half an? hour/.test(s)) return 1800;
    const num = (w) => (CUR_WORDS[w] != null ? CUR_WORDS[w] : parseFloat(w));
    let m = /(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an?)\s*(?:h|hr|hrs|hour|hours)\b(?:\s*(?:and\s*)?(?:(a half)|(\d+)\s*(?:m|min|mins|minute|minutes)?\b))?/.exec(s);
    if (m) {
      let sec = num(m[1]) * 3600;
      if (m[2]) sec += 1800;
      else if (m[3]) sec += (+m[3]) * 60;
      if (sec > 0) return Math.min(24 * 3600, Math.round(sec));
    }
    m = /(\d+)\s*h\s*(\d+)\b/.exec(s);
    if (m) return (+m[1]) * 3600 + (+m[2]) * 60;
    m = /(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|ninety)\s*(?:m|min|mins|minute|minutes)\b/.exec(s);
    if (m) {
      const tens = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90 };
      const v = tens[m[1]] != null ? tens[m[1]] : num(m[1]);
      if (v > 0) return Math.min(24 * 3600, Math.round(v * 60));
    }
    return 0;
  }
  const CUR_STOP = /^(of|for|the|and|with|some|while|i|im|me|my|to|a|an|in|on|at|hours?|hrs?|mins?|minutes?|content|videos?|stuff|something|watch|queue|give|want|need|about|half|like|that|this|from|just|please|play)$/;
  function curTokens(q) {
    return String(q || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !CUR_STOP.test(w) && !/^\d+$/.test(w));
  }
  function curPool() {
    let pool = [];
    try { pool = (typeof libPool === 'function') ? libPool() : []; } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:36', e); }
    return pool.filter((r) => {
      if (!r || !r.url || r.watched) return false;
      let k = '';
      try { k = (parseUrl(r.url) || {}).kind || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:40', e); }
      r._kind = k;
      return /^(youtube|twitch-vod|kick-vod|local|direct)/.test(k) && k !== 'youtube-channel';
    }).map((r) => {
      const left = r.dur > 0 ? Math.max(0, r.dur - (r.t > 30 ? r.t : 0)) : 0;
      return Object.assign({}, r, { left });
    });
  }
  async function curFillDurations(rows, onProg) {
    const need = rows.filter(r => !r.left && /^youtube/.test(r._kind)).slice(0, 40);
    let n = 0;
    for (const r of need) {
      try { if (typeof deckVinfoFetch === 'function') await deckVinfoFetch(r.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:52', e); }
      try { const vi = deckVinfoGet(r.url) || {}; if (vi.durSec > 0) { r.dur = vi.durSec; r.left = Math.max(0, vi.durSec - (r.t > 30 ? r.t : 0)); } if (vi.title && (!r.label || r.label === r.url)) r.label = vi.title; } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:53', e); }
      n++;
      if (onProg) onProg(n, need.length);
    }
  }
  function curKeywordScore(r, toks) {
    const hay = (String(r.label || '') + ' ' + String(r.channel || '') + ' ' + (r.tags || []).join(' ')).toLowerCase();
    let s = toks.filter(t => hay.indexOf(t) >= 0).length * 10;
    s += Math.min(5, Math.log10(1 + (r.affinity || 0)));
    if (r.t > 30) s += 2; // half-watched: finish what you started
    return s;
  }
  // Pack ordered candidates into the budget: greedy in order, then the
  // leftover that best fills the remaining gap.
  function curPack(order, target) {
    const out = [];
    let total = 0;
    const hi = target * 1.05 + 60;
    order.forEach((r) => { if (r.left > 0 && total + r.left <= hi) { out.push(r); total += r.left; } });
    for (let guard = 0; guard < 6 && total < target * 0.95; guard++) {
      const gap = hi - total;
      const rest = order.concat(curPack._extra || []).filter(r => out.indexOf(r) < 0 && r.left > 0 && r.left <= gap);
      if (!rest.length) break;
      rest.sort((a, b) => b.left - a.left);
      out.push(rest[0]);
      total += rest[0].left;
    }
    return { items: out, total };
  }
  const CUR = { last: null };
  async function curRun(q) {
    if (q == null) q = await askText('Build a queue from a sentence', '2 hours of chill content for cooking', 'Say how long and what vibe. AI picks from your unwatched library; without a key it matches keywords.');
    if (q == null || !String(q).trim()) return false;
    q = String(q).trim();
    const target = curParseDur(q) || 3600;
    const pool = curPool();
    if (!pool.length) { errorLine.textContent = 'Nothing unwatched in your library to build a queue from — favorite or Watch-Later some videos first.'; return false; }
    errorLine.textContent = 'Curator: reading durations…';
    await curFillDurations(pool, (n, of) => { errorLine.textContent = 'Curator: reading durations ' + n + '/' + of + '…'; });
    const timed = pool.filter(r => r.left > 0);
    if (!timed.length) { errorLine.textContent = 'None of your unwatched videos has a known length yet — open the Library table and press Refresh stale.'; return false; }
    const toks = curTokens(q);
    timed.forEach((r) => { r._score = curKeywordScore(r, toks); });
    const ranked = timed.slice().sort((a, b) => b._score - a._score);
    let order = ranked, why = {}, name = '', mode = 'keywords';
    if (aiKey()) {
      const cands = ranked.slice(0, 80);
      errorLine.textContent = 'Curator: AI is picking for “' + q.slice(0, 40) + '”…';
      try {
        const out = await aiChat([
          { role: 'system', content: 'You build a watch queue from a library. Pick videos that fit the request and order them for a good flow (lighter first, related ones together). Aim for the time budget in total. Reply JSON only: {"name":"short queue name","picks":[{"i":index,"why":"under 8 words"}]}.' },
          { role: 'user', content: 'Request: ' + q + '\nBudget: ' + Math.round(target / 60) + ' minutes\nVideos (index: title — channel, minutes left):\n' +
            cands.map((r, j) => j + ': ' + String(r.label || '').slice(0, 80) + ' — ' + (r.channel || '?') + ', ' + Math.max(1, Math.round(r.left / 60)) + ' min').join('\n').slice(0, 7000) }
        ], 900, { images: typeof deckAiArtList === 'function' ? deckAiArtList(cands, 6) : [] });
        let j = null;
        try { const t = String(out).replace(/```json|```/g, '').trim(); j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch (e) { j = null; }
        const picks = j && Array.isArray(j.picks) ? j.picks.filter(x => x && cands[x.i]) : [];
        if (picks.length) {
          order = picks.map((x) => { why[cands[x.i].url] = String(x.why || '').slice(0, 60); return cands[x.i]; });
          // Leftovers only top up the gap after the AI's picks.
          curPack._extra = ranked.filter(r => order.indexOf(r) < 0);
          name = String(j.name || '').slice(0, 50);
          mode = 'ai';
        } else mode = 'keywords (AI reply unreadable)';
      } catch (e) {
        mode = 'keywords (AI failed: ' + String((e && e.message) || e).slice(0, 60) + ')';
      }
    }
    const packed = curPack(order, target);
    curPack._extra = null;
    if (!packed.items.length) { errorLine.textContent = 'Nothing fits ' + fmtTime(target) + ' — every candidate is longer. Try a longer budget.'; return false; }
    CUR.last = { q, target, items: packed.items.map(r => ({ url: r.url, label: r.label, channel: r.channel, left: r.left, why: why[r.url] || (mode === 'ai' ? 'filler that fits the time' : (r._score >= 10 ? 'matches your words' : 'from channels you watch')) })), mode, name: name || q.slice(0, 40) };
    errorLine.textContent = '';
    curShow();
    return true;
  }
  function curShow() {
    const L = CUR.last;
    if (!L) return null;
    const total = L.items.reduce((a, r) => a + r.left, 0);
    const pct = Math.round(total / L.target * 100);
    const bd = msModal('curModal', '<div class="sub-head"><div><h2></h2><div class="sub-file"></div></div><button type="button" class="sub-x" id="curX" title="Close">×</button></div>' +
      '<div class="cur-fill"><i style="width:' + Math.min(100, pct) + '%"></i><span>' + fmtTime(total) + ' of ' + fmtTime(L.target) + ' (' + pct + '%) · ' + L.items.length + ' video' + (L.items.length === 1 ? '' : 's') + '</span></div>' +
      '<div class="cur-list">' + L.items.map((r, k) => '<div class="cur-row" data-k="' + k + '"><span class="cur-n">' + (k + 1) + '</span><span class="cur-m"><b></b><em></em></span><span class="cur-d">' + fmtTime(r.left) + '</span><button type="button" data-rm="' + k + '" title="Drop from this queue">×</button></div>').join('') + '</div>' +
      '<div class="actions"><button type="button" id="curAgain" title="Ask again with the same sentence">Regenerate</button><button type="button" id="curPl" title="Save as a named playlist">Save playlist</button>' +
      '<button type="button" id="curAdd" title="Append to the Media library">Add to library</button><button type="button" class="primary" id="curPlay" title="Replace the Media library and start the first video">Replace library &amp; play</button></div>', 'ms-modal sub-modal cur-modal');
    bd.querySelector('h2').textContent = '“' + L.q.slice(0, 60) + '”';
    bd.querySelector('.sub-file').textContent = (L.mode === 'ai' ? 'Picked by AI from your unwatched library' : 'Matched by ' + L.mode + ' — add an AI key in Settings ▸ AI for vibe-aware picks') + ' · times are what is left to watch';
    bd.querySelectorAll('.cur-row').forEach((row) => {
      const r = L.items[+row.dataset.k];
      row.querySelector('b').textContent = String(r.label || r.url).slice(0, 90);
      row.querySelector('em').textContent = (r.channel ? r.channel + ' · ' : '') + (r.why || '');
    });
    const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:146', e); } };
    bd.querySelector('#curX').addEventListener('click', close);
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !bd.contains(b)) return;
      if (b.dataset.rm != null) { L.items.splice(+b.dataset.rm, 1); curShow(); return; }
      if (b.id === 'curAgain') { close(); curRun(L.q); return; }
      if (b.id === 'curPl') {
        askText('Playlist name', L.name, 'Saved under Playlists.').then((n) => { if (n && String(n).trim()) { try { deckPlAddItems(String(n).trim(), L.items.map(r => ({ url: r.url, label: r.label }))); } catch (err) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:154', err); } } });
        return;
      }
      if (b.id === 'curAdd') {
        e.stopPropagation();
        const entries = (L.items || []).map(r => ({ url: r.url, label: r.label }));
        if (typeof deckAddManyMenuOpen === 'function') deckAddManyMenuOpen(b, entries, { emptyText: 'No videos in this curated list.' });
        else { curQueue(false); close(); }
        return;
      }
      if (b.id === 'curPlay') { curQueue(true); close(); }
    });
    return bd;
  }
  function curQueue(replace) {
    const L = CUR.last;
    if (!L || !L.items.length) return 0;
    if (replace) {
      try { qhSnap('replaced'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:166', e); }   // restorable from Queue history
      ytQueue.length = 0;
      ytQueueIndex = 0;
    }
    const res = L.items.map((r) => { try { return deckQueueAddItem(r.url, r.label); } catch (e) { return 'bad'; } });
    try { deckQueueReport(res, ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:171', e); }
    if (replace) {
      saveQueue(); renderQueue();
      if (ytQueue.length) { try { loadUrl(ytQueue[0].url, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:174', e); } }
      errorLine.textContent = 'Queue replaced: ' + ytQueue.length + ' videos, ' + fmtTime(L.items.reduce((a, r) => a + r.left, 0)) + '.';
    }
    return res.filter(x => x === 'added').length;
  }

  // ═══ Channel health ═══
  // Per channel you follow (favorites, plus the channels you watch most):
  // how often it uploads (median gap, last 30 / 90 days, trend), how long
  // its videos run, and how much of it you actually finish (of its recent
  // uploads: opened, finished, average % watched; total watch time).
  // Feeds come from the VOD browser's readers; results cache for 6 h.
  const CH_KEY = 'deck_chan_health_v1';
  const CH_TTL = 6 * 3600000;
  const CH = { sort: 'status', dir: 1, busy: false };
  function chCache() { try { return JSON.parse(localStorage.getItem(CH_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function chCachePut(k, v) {
    try {
      const m = chCache();
      m[k] = { at: Date.now(), v };
      const ks = Object.keys(m);
      if (ks.length > 120) ks.sort((a, b) => m[a].at - m[b].at).slice(0, ks.length - 120).forEach(x => delete m[x]);
      localStorage.setItem(CH_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:197', e); }
  }
  function chKey(c) { return c.platform + ':' + String(c.channel).toLowerCase(); }
  function chChannels() {
    const out = [], seen = {};
    const push = (c) => { if (!c || !c.channel || !/^(youtube|twitch|kick)$/.test(c.platform)) return; const k = chKey(c); if (seen[k]) return; seen[k] = 1; out.push(c); };
    try { vbFavChannels().forEach(c => push({ platform: c.platform, channel: c.channel, name: c.name || c.channel })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:203', e); }
    try {
      const m = deckViewedChannels();
      Object.keys(m).map(k => m[k]).filter(e => e && e.id && (e.secs || 0) > 600).sort((a, b) => (b.secs || 0) - (a.secs || 0)).slice(0, 15)
        .forEach(e => push({ platform: e.platform, channel: e.id, name: e.name || e.id }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:208', e); }
    return out;
  }
  function chWatchSecs(c) {
    try {
      const m = deckViewedChannels();
      const want = String(c.channel).toLowerCase();
      let s = 0;
      Object.keys(m).forEach((k) => { const e = m[k] || {}; if (e.platform === c.platform && String(e.id || '').toLowerCase() === want) s += e.secs || 0; });
      return s;
    } catch (e) { return 0; }
  }
  async function chFetch(c) {
    const kind = c.platform === 'youtube' ? 'yt' : (c.platform === 'twitch' ? 'tw' : 'kick');
    const cc = Object.assign({}, c);
    const fd = { c: cc, kind, tab: 'videos', cont: null, done: false };
    let items = [];
    try { items = await vbAllFeedPage(fd); } catch (e) { fd.err = String((e && e.message) || e); }
    let err = fd.err || '';
    if (kind === 'yt') {
      const fd2 = { c: cc, kind, tab: 'streams', cont: null, done: false };
      try { const more = await vbAllFeedPage(fd2); items = items.concat(more || []); if (more && more.length) err = ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:229', e); }
    }
    return { items: items || [], err: items && items.length ? '' : err, name: cc.name || c.name };
  }
  function chMedian(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function chStats(c, items) {
    const now = Date.now(), day = 86400000;
    const vids = items.filter(v => v && v.ts && !v.live && !v.upcoming).sort((a, b) => b.ts - a.ts);
    const gaps = [];
    for (let k = 0; k < Math.min(vids.length - 1, 24); k++) gaps.push((vids[k].ts - vids[k + 1].ts) / day);
    const gap = chMedian(gaps.filter(g => g >= 0));
    const n30 = vids.filter(v => v.ts > now - 30 * day).length;
    const p30 = vids.filter(v => v.ts <= now - 30 * day && v.ts > now - 60 * day).length;
    const n90 = vids.filter(v => v.ts > now - 90 * day).length;
    const durs = items.filter(v => v && v.dur > 0).map(v => v.dur);
    const avgDur = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null;
    let opened = 0, done = 0, pctSum = 0, pctN = 0;
    items.forEach((v) => {
      let w = null;
      try { w = deckWatchInfo(v.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:248', e); }
      if (!w) return;
      opened++;
      if (w.done) done++;
      if (w.pct != null) { pctSum += w.pct; pctN++; }
    });
    const last = vids.length ? vids[0].ts : null;
    const since = last ? (now - last) / day : null;
    let status = 'unknown';
    if (last != null) {
      if (since > Math.max(60, (gap || 7) * 4)) status = 'dormant';
      else if (gap != null && since > Math.max(14, gap * 2.5)) status = 'slowing';
      else if (n30 >= 3 && n30 > p30 * 1.5) status = 'busier';
      else status = 'steady';
    }
    return {
      n: items.length, n30, p30, n90, gap, last, since, avgDur, medDur: chMedian(durs),
      opened, done, finish: opened ? Math.round(done / opened * 100) : null, avgPct: pctN ? Math.round(pctSum / pctN) : null,
      watched: chWatchSecs(c), status
    };
  }
  const CH_STATUS = { dormant: ['Dormant', 'No upload in a long while'], slowing: ['Slowing', 'Overdue compared to its usual rhythm'], busier: ['Busier', 'More uploads this month than last'], steady: ['Steady', 'Uploading at its usual pace'], unknown: ['No data', 'Feed did not answer or has no dated uploads'] };
  const CH_ORDER = { dormant: 0, slowing: 1, busier: 2, steady: 3, unknown: 4 };
  function chGap(g) { if (g == null) return '—'; if (g < 1) return Math.max(1, Math.round(g * 24)) + ' h'; if (g < 14) return (Math.round(g * 10) / 10) + ' d'; return Math.round(g / 7) + ' wk'; }
  function chHrs(s) { if (!s) return '—'; if (s < 3600) return Math.round(s / 60) + ' min'; return (Math.round(s / 360) / 10) + ' h'; }
  function chAgoD(d) { if (d == null) return '—'; if (d < 1) return 'today'; if (d < 2) return 'yesterday'; if (d < 60) return Math.round(d) + ' d ago'; return Math.round(d / 30) + ' mo ago'; }
  function chRows() {
    const m = chCache();
    return chChannels().map((c) => {
      const e = m[chKey(c)];
      return { c, s: e && e.v && e.v.s, name: (e && e.v && e.v.name) || c.name || c.channel, err: e && e.v && e.v.err, at: e ? e.at : 0 };
    });
  }
  function chSortVal(r, k) {
    const s = r.s || {};
    switch (k) {
      case 'name': return String(r.name).toLowerCase();
      case 'n30': return s.n30 != null ? -s.n30 : 1;
      case 'gap': return s.gap != null ? s.gap : 1e9;
      case 'last': return s.since != null ? s.since : 1e9;
      case 'dur': return s.avgDur != null ? -s.avgDur : 1;
      case 'finish': return s.finish != null ? -s.finish : 1;
      case 'watched': return -(s.watched || 0);
      default: return CH_ORDER[s.status || 'unknown'] * 1e6 + (s.since || 0);
    }
  }
  function chPaint(bd) {
    const rows = chRows();
    bd._rows=rows;
    const status=r=>CH_STATUS[r.s?.status||'unknown'][0];
    DeckTables.mount(bd.querySelector('.ch-wrap'),{id:'channel-health',label:'Channel health',rows,rowKey:r=>chKey(r.c),defaultSort:'name',empty:'No channels yet. Favorite a channel to see its upload rhythm.',columns:[
      {id:'name',label:'Channel',value:r=>r.name,render:r=>deckPlatSvg(r.c.platform)+' '+escHtml(r.name),hideable:false},
      {id:'status',label:'Status',value:r=>r.s?.status||'unknown',text:status},
      {id:'uploads',label:'30 d / 90 d',value:r=>r.s?.n30,text:r=>r.s?r.s.n30+' / '+r.s.n90:'—'},
      {id:'gap',label:'Upload interval',value:r=>r.s?.gap,text:r=>r.s?chGap(r.s.gap):'—'},
      {id:'last',label:'Last upload',value:r=>r.s?.since,text:r=>r.s?chAgoD(r.s.since):'—'},
      {id:'duration',label:'Avg length',value:r=>r.s?.avgDur,text:r=>r.s?.avgDur?fmtTime(Math.round(r.s.avgDur)):'—'},
      {id:'finish',label:'You finish',value:r=>r.s?.finish,text:r=>r.s?.finish!=null?r.s.finish+'%':'—'},
      {id:'watched',label:'Watched',value:r=>r.s?.watched,text:r=>r.s?chHrs(r.s.watched):'—'},
      {id:'actions',label:'Actions',sort:false,search:false,hideable:false,export:false,render:(r,k)=>'<button type="button" data-vods="'+k+'" aria-label="Browse videos from '+escHtml(r.name)+'">Videos</button><button type="button" data-re="'+k+'" aria-label="Refresh '+escHtml(r.name)+'">Refresh</button>'}
    ],filters:[{id:'status',label:'Status',options:items=>[...new Set(items.map(r=>r.s?.status||'unknown'))].map(id=>[id,CH_STATUS[id][0]]),test:(r,v)=>(r.s?.status||'unknown')===v},{id:'platform',label:'Platform',options:items=>[...new Set(items.map(r=>r.c.platform))],test:(r,v)=>r.c.platform===v}]});
    const sum = bd.querySelector('.ch-sum');
    if (sum) {
      const have = rows.filter(r => r.s);
      const cnt = (st) => have.filter(r => r.s.status === st).length;
      const fin = have.filter(r => r.s.finish != null);
      sum.textContent = have.length ? (have.length + ' of ' + rows.length + ' channels read · ' + cnt('dormant') + ' dormant · ' + cnt('slowing') + ' slowing · ' + cnt('busier') + ' busier' +
        (fin.length ? ' · you finish ' + Math.round(fin.reduce((a, r) => a + r.s.finish, 0) / fin.length) + '% on average' : '')) : (rows.length ? 'Reading channels…' : 'Upload rhythm and how much you finish, per channel.');
    }
  }
  async function chRefresh(bd, list, force) {
    if (CH.busy) return;
    CH.busy = true;
    const m = chCache();
    const todo = list.filter(c => force || !m[chKey(c)] || Date.now() - m[chKey(c)].at > CH_TTL);
    let done = 0;
    const prog = bd && bd.querySelector('.ch-prog');
    const tick = () => { if (prog) prog.textContent = todo.length ? 'Reading ' + done + '/' + todo.length + '…' : ''; };
    tick();
    const queue = todo.slice();
    const worker = async () => {
      while (queue.length) {
        const c = queue.shift();
        try {
          const r = await chFetch(c);
          chCachePut(chKey(c), { s: r.items.length ? chStats(c, r.items) : null, name: r.name, err: r.err || (r.items.length ? '' : 'no videos') });
        } catch (e) { chCachePut(chKey(c), { s: null, name: c.name, err: String((e && e.message) || e).slice(0, 80) }); }
        done++;
        tick();
        if (bd && bd.isConnected) chPaint(bd);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    CH.busy = false;
    if (prog) prog.textContent = '';
    if (bd && bd.isConnected) chPaint(bd);
  }
  function chOpen() {
    const bd = msModal('chModal', '<div class="sub-head"><div><h2>Channel health</h2><div class="sub-file ch-sum"></div></div><span class="ch-prog"></span>' +
      '<button type="button" class="mem-pop" id="chAll" title="Re-read every channel now">Refresh all</button><button type="button" class="sub-x" id="chX" title="Close">×</button></div>' +
      '<div class="ch-wrap"></div>' +
      '<div class="actions"><span class="mem-foot">Upload rhythm from each channel\'s recent uploads (+ past streams on YouTube). "You finish" counts those uploads you opened in Deck. Cached 6 h.</span><button type="button" class="primary" id="chDone">Done</button></div>', 'ms-modal sub-modal ch-modal');
    const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:358', e); } };
    bd.querySelector('#chX').addEventListener('click', close);
    bd.querySelector('#chDone').addEventListener('click', close);
    bd.addEventListener('click', (e) => {
      const th = e.target.closest('th[data-sort]');
      if (th) { const k = th.dataset.sort; if (CH.sort === k) CH.dir = -CH.dir; else { CH.sort = k; CH.dir = 1; } chPaint(bd); return; }
      const b = e.target.closest('button');
      if (!b || !bd.contains(b)) return;
      const rows = bd._rows || [];
      if (b.id === 'chAll') chRefresh(bd, chChannels(), true);
      else if (b.dataset.re != null) { const r = rows[+b.dataset.re]; if (r) chRefresh(bd, [r.c], true); }
      else if (b.dataset.vods != null) { const r = rows[+b.dataset.vods]; if (r) { close(); try { deckVodBrowserOpen({ platform: r.c.platform, channel: r.c.channel }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:369', err); } } }
    });
    chPaint(bd);
    chRefresh(bd, chChannels(), false);
    return bd;
  }

  // ═══ OS media controls (Windows SMTC via navigator.mediaSession) ═══
  // The media flyout, lock screen and headset / keyboard media buttons show
  // the active slot (title, channel, artwork, position) and control it:
  // play / pause, ±10 s, seek, next (Media queue, else next slot), previous.
  // Chromium routes media controls to the top-most frame that has a player,
  // so when the active slot is an embed (own frame) a silent looping audio
  // element keeps the Deck page as that frame. Live embeds without a pause
  // API mute instead of pausing.
  const MSX = { on: true, sig: '', slot: -1, keep: null, lastGlobal: 0 };
  try { MSX.on = localStorage.getItem('deck_media_session') !== '0'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:385', e); }
  function msxTarget() {
    try {
      const ok = (i) => slots[i] && slots[i].url && !(SLP.asleep && SLP.asleep[i]);
      if (ok(activeSlot)) return activeSlot;
      for (let i = 0; i < layoutCount; i++) if (ok(i) && !effectiveMuted(i)) return i;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:391', e); }
    return -1;
  }
  function msxArt(i) {
    const s = slots[i];
    const out = [];
    try {
      const vi = deckVinfoGet(s.url) || {};
      const p = s.parsed || {};
      if (p.kind === 'youtube' && p.id) {
        out.push({ src: 'https://i.ytimg.com/vi/' + encodeURIComponent(p.id) + '/hqdefault.jpg', sizes: '480x360', type: 'image/jpeg' });
        out.push({ src: 'https://i.ytimg.com/vi/' + encodeURIComponent(p.id) + '/mqdefault.jpg', sizes: '320x180', type: 'image/jpeg' });
      } else if (p.kind === 'twitch' && p.channel) {
        out.push({ src: 'https://static-cdn.jtvnw.net/previews-ttv/live_user_' + encodeURIComponent(String(p.channel).toLowerCase()) + '-640x360.jpg', sizes: '640x360', type: 'image/jpeg' });
      }
      [vi.thumb, s.thumb].forEach((u) => { if (u && /^https?:/.test(u) && !out.some(x => x.src === u)) out.push({ src: String(u), sizes: '320x180' }); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:407', e); }
    return out;
  }
  function msxMeta(i) {
    const s = slots[i];
    let title = '', artist = '';
    try { title = (typeof deckFriendlyLabel === 'function' && deckFriendlyLabel(s.url, s.label)) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:413', e); }
    try { const vi = deckVinfoGet(s.url) || {}; if (!title || title === s.url) title = vi.title || title; artist = vi.channel || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:414', e); }
    try { if (!artist) { const ch = deckChannelOf(s.url); artist = (ch && (ch.name || ch.channel)) || ''; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:415', e); }
    const plat = { youtube: 'YouTube', 'youtube-channel': 'YouTube', twitch: 'Twitch', 'twitch-vod': 'Twitch', 'twitch-clip': 'Twitch', kick: 'Kick', 'kick-vod': 'Kick' }[(s.parsed && s.parsed.kind) || ''] || '';
    const live = (() => { try { return !!pbLive(i); } catch (e) { return false; } })();
    return { title: String(title || s.label || s.url).slice(0, 120), artist: [artist, plat].filter(Boolean).join(' · '), album: 'Deck · slot ' + (i + 1) + (live ? ' · LIVE' : ''), live };
  }
  function msxKeep(want) {
    try {
      if (!want) { if (MSX.keep && !MSX.keep.paused) MSX.keep.pause(); return; }
      if (!MSX.keep) {
        // 1 s of digital silence, 8 kHz mono 8-bit WAV.
        const n = 8000, buf = new Uint8Array(44 + n), dv = new DataView(buf.buffer);
        const w = (o, s) => { for (let k = 0; k < s.length; k++) buf[o + k] = s.charCodeAt(k); };
        w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
        dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, 'data'); dv.setUint32(40, n, true);
        buf.fill(128, 44);
        const a = document.createElement('audio');
        a.id = 'msxKeep';
        a.loop = true;
        a.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
        a.setAttribute('aria-hidden', 'true');
        a.style.display = 'none';
        document.body.appendChild(a);
        MSX.keep = a;
      }
      if (MSX.keep.paused) { const p = MSX.keep.play(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:440', e); }
  }
  function msxPlay(i, want) {
    try {
      const p = pbPos(i);
      if (!p) {
        // Twitch live embeds take real play / pause commands; others mute.
        if (typeof dkTwFrame === 'function' && dkTwFrame(i)) {
          const paused = dkSlotPaused(i);
          const playTw = want === 'play' || (want === 'toggle' && paused !== false);
          dkSlotPlay(i, playTw);
          return playTw ? 'play' : 'pause';
        }
        if (want === 'pause' ? !effectiveMuted(i) : effectiveMuted(i)) toggleMute(i);
        return 'mute';
      }
      const play = want === 'play' || (want === 'toggle' && p.paused);
      if (slots[i]) slots[i].userPaused = !play;
      if (p.type === 'emb') { if (play) p.el.play(); else p.el.pause(); }
      else if (p.type === 'media') { if (play) { const r = p.el.play(); if (r && r.catch) r.catch(() => {}); } else p.el.pause(); }
      else if (p.type === 'yt') pbYtCmd(p.el, play ? 'playVideo' : 'pauseVideo');
      else if (p.type === 'tw') { if (play) p.el.play(); else p.el.pause(); }
      else if (p.type === 'page') Promise.resolve(p.el.executeJavaScript('(() => { const v = document.querySelector("#movie_player video"); if (v) { ' + (play ? 'v.play()' : 'v.pause()') + '; } })()')).catch(() => {});
      return play ? 'play' : 'pause';
    } catch (e) { return ''; }
  }
  // Hardware keys with Global media keys on arrive twice (global shortcut
  // + system controls): the second within 400 ms is dropped.
  function msxDup() { return Date.now() - MSX.lastGlobal < 400; }
  function msxAct(name, d) {
    const i = msxTarget();
    if (i < 0) return;
    if (/^(play|pause|nexttrack|previoustrack)$/.test(name) && msxDup()) return;
    MSX.lastGlobal = Date.now();
    try {
      if (name === 'play') msxPlay(i, 'play');
      else if (name === 'pause' || name === 'stop') msxPlay(i, 'pause');
      else if (name === 'seekbackward' || name === 'seekforward') {
        const p = pbPos(i);
        if (p) pbSeek(i, p.t + (name === 'seekbackward' ? -1 : 1) * ((d && d.seekOffset) || 10));
      } else if (name === 'seekto') { if (d && isFinite(d.seekTime)) pbSeek(i, d.seekTime); }
      else if (name === 'nexttrack') { if (window.DeckPlayQueue && window.DeckPlayQueue.hasNext()) { if (!deckQueueNextInto(i)) deckStepActive(1); } else deckStepActive(1); }
      else if (name === 'previoustrack') {
        const p = pbPos(i);
        if (p && p.t > 5 && !pbLive(i)) pbSeek(i, 0);
        else if (window.DeckPlayQueue && window.DeckPlayQueue.playPrev(i)) { /* handled by Media queue */ }
        else deckStepActive(-1);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:488', e); }
    setTimeout(msxTick, 250);
  }
  function msxClear() {
    try {
      const ms = navigator.mediaSession;
      ms.metadata = null;
      ms.playbackState = 'none';
      ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack'].forEach((a) => { try { ms.setActionHandler(a, null); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:496', e); } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:497', e); }
    MSX.sig = ''; MSX.slot = -1; MSX.wired = false;
    msxKeep(false);
  }
  function msxTick() {
    try {
      if (!('mediaSession' in navigator)) return;
      if (!MSX.on) { if (MSX.sig || MSX.wired) msxClear(); return; }
      const ms = navigator.mediaSession;
      const i = msxTarget();
      if (i < 0) { if (MSX.sig) msxClear(); return; }
      if (!MSX.wired) {
        ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack'].forEach((a) => {
          try { ms.setActionHandler(a, (d) => msxAct(a, d)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:510', e); }
        });
        MSX.wired = true;
      }
      const m = msxMeta(i);
      const art = msxArt(i);
      const sig = i + '|' + m.title + '|' + m.artist + '|' + m.album + '|' + (art[0] ? art[0].src : '');
      if (sig !== MSX.sig) {
        try { ms.metadata = new MediaMetadata({ title: m.title, artist: m.artist, album: m.album, artwork: art }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:518', e); }
        MSX.sig = sig;
        MSX.slot = i;
      }
      let p = null;
      try { p = pbPos(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:523', e); }
      let twPaused = null;
      try { if (!p && typeof dkSlotPaused === 'function') twPaused = dkSlotPaused(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:525', e); }
      const playing = p ? !p.paused : (twPaused != null ? !twPaused : !effectiveMuted(i));
      ms.playbackState = playing ? 'playing' : 'paused';
      try {
        if (p && p.dur && isFinite(p.dur) && !m.live) ms.setPositionState({ duration: p.dur, position: Math.max(0, Math.min(p.t, p.dur)), playbackRate: p.rate > 0 ? p.rate : 1 });
        else ms.setPositionState();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:531', e); }
      // Native players are already in the Deck frame; embeds need the keeper.
      const native = !!(p && p.type === 'media');
      msxKeep(!native && playing);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:535', e); }
  }
  function msxSet(on) {
    MSX.on = !!on;
    try { localStorage.setItem('deck_media_session', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:539', e); }
    msxTick();
    return MSX.on;
  }
  try {
    const __runMsx = deckRunAction;
    deckRunAction = function(id) {
      if (/^(play-pause|video-toggle|next-slot|prev-slot)$/.test(String(id || ''))) MSX.lastGlobal = Date.now();
      return __runMsx.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:549', e); }
  try { setInterval(msxTick, 1000); setTimeout(msxTick, 3000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:550', e); }
  try {
    const sync = () => { const el = document.getElementById('setMediaSession'); if (el) el.checked = MSX.on; };
    if (typeof settingsBtn !== 'undefined' && settingsBtn) settingsBtn.addEventListener('click', () => setTimeout(sync, 0));
    const s = document.getElementById('settingsSave');
    if (s) deckSettingsOnCommit(s, () => { const el = document.getElementById('setMediaSession'); if (el && el.checked !== MSX.on) msxSet(el.checked); });
    sync();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:557', e); }

  // ——— Menu, palette, URL commands ———
  try {
    const menu = document.getElementById('moreMenu');
    const add = (id, text, title, fn, sec) => {
      if (!menu || document.getElementById(id)) return;
      const b = document.createElement('button');
      b.type = 'button'; b.id = id; b.textContent = text; b.title = title;
      b.addEventListener('click', fn);
      const s = (typeof deckMenuSection === 'function') ? deckMenuSection(sec) : null;
      (s || menu).appendChild(b);
    };
    add('curatorBtn', 'Curate Media library from a sentence…', 'e.g. "2 hours of chill content for cooking" — fills the Media library to that length', () => curRun(), 'AI');
    add('chanHealthBtn', 'Channel health…', 'Upload rhythm, video length and how much you finish, per channel', () => chOpen(), 'Library');
    Object.assign(DECK_MENU_ICONS, { curatorBtn: 'sparkles', chanHealthBtn: 'chart' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:573', e); }
  try {
    deckPaletteExtra.push(
      { label: 'AI curator: queue from a sentence…', run: () => curRun(), hay: 'ai curator queue sentence hours minutes mood vibe fill time playlist build' },
      { label: 'Channel health (upload cadence, length, completion)…', run: () => chOpen(), hay: 'channel health cadence uploads frequency dormant completion finish rate length stats' },
      { label: 'Windows media controls on / off', run: () => { const on = msxSet(!MSX.on); errorLine.textContent = 'Windows media controls ' + (on ? 'on' : 'off') + '.'; }, hay: 'smtc media session flyout lock screen headset bluetooth buttons os' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:580', e); }
  try {
    const __runCmdCur = deckRunCommand;
    deckRunCommand = function(raw) {
      const m = /^\/(curate|curator)\b\s*(.*)$/i.exec(String(raw || '').trim());
      if (m) { curRun(m[2] ? m[2] : null); return true; }
      if (/^\/(health|channel-health)\b/i.test(String(raw || '').trim())) { chOpen(); return true; }
      return __runCmdCur.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:589', e); }
  try {
    Object.assign(window.__deck25, {
      curParseDur: (s) => curParseDur(s),
      curPack: (order, target) => curPack(order, target),
      curRun: (q) => curRun(q),
      curLast: () => CUR.last,
      curQueue: (r) => curQueue(r),
      chOpen: () => !!chOpen(),
      chStats: (c, items) => chStats(c, items),
      chChannels: () => chChannels(),
      msxTick: () => { msxTick(); try { const md = navigator.mediaSession.metadata; return { on: MSX.on, slot: MSX.slot, state: navigator.mediaSession.playbackState, title: md && md.title, artist: md && md.artist, album: md && md.album, art: md && md.artwork && md.artwork.length, keep: !!(MSX.keep && !MSX.keep.paused) }; } catch (e) { return { on: MSX.on, slot: MSX.slot }; } },
      msxSet: (on) => msxSet(on),
      msxAct: (a, d) => { MSX.lastGlobal = 0; msxAct(a, d); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('160-curator-health-media:604', e); }
