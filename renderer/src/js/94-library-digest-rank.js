  // ═══ Shared library rows (favorites + watch-later, enriched) ═══
  // One enrichment used by the table, the resurrection digest and the ranker:
  // metadata (vinfo/meta), progress (resume/watch log), channel + affinity.
  // addedAt going forward: anything already saved when this first loads keeps
  // addedAt null (age unknown); anything new gets stamped at save time.
  const libKnownUrls = new Set();
  try { (favorites || []).forEach(f => { if (f && f.url) libKnownUrls.add(f.url); }); } catch (e) {}
  try {
    const __saveFavAdded = saveFavorites;
    saveFavorites = function() {
      try {
        (favorites || []).forEach(f => {
          if (f && f.url && f.addedAt == null && !libKnownUrls.has(f.url)) {
            f.addedAt = Date.now();
            libKnownUrls.add(f.url);
          }
        });
      } catch (e) {}
      return __saveFavAdded.apply(this, arguments);
    };
  } catch (e) {}
  function libWatchEntry(url) {
    try { return (deckWatchLoad() || {})[resumeKeyFor(url)] || null; } catch (e) { return null; }
  }
  function libEnrich(f, isWl) {
    const url = (f && f.url) || '';
    let vi = {}, meta = null, r = null, w = null;
    try { vi = deckVinfoGet(url) || {}; } catch (e) {}
    try { meta = metaFor(url); } catch (e) {}
    try { r = getResume(url); } catch (e) {}
    try { w = libWatchEntry(url); } catch (e) {}
    const dur = (vi.durSec > 0 ? vi.durSec : null) || ((meta && meta.durSec > 0) ? meta.durSec : null) || ((r && r.dur > 0) ? r.dur : null) || ((w && w.dur > 0) ? w.dur : null);
    const pub = (vi.pubMs > 0 ? vi.pubMs : null) || ((meta && meta.dateMs > 0) ? meta.dateMs : null);
    let watched = false;
    try { watched = deckIsWatched(url); } catch (e) {}
    const t = (r && r.t > 0) ? r.t : 0;
    const pct = watched ? 100 : (dur && t > 0 ? Math.max(1, Math.min(99, Math.round(t / dur * 100))) : (t > 0 ? 1 : 0));
    let last = 0;
    try {
      if (w && w.last) last = Math.max(last, w.last);
      if (r && r.ts) last = Math.max(last, r.ts);
    } catch (e) {}
    let platform = '', channel = '', chanId = '';
    try {
      const c = (typeof vbFromUrl === 'function') ? vbFromUrl(url) : null;
      if (c) { platform = c.platform || ''; channel = c.channel || ''; }
      if (vi.channelId) chanId = vi.channelId;
    } catch (e) {}
    let affinity = 0, chanName = vi.channel || '';
    try {
      const m = (typeof deckViewedChannels === 'function') ? deckViewedChannels() : {};
      Object.keys(m).forEach(k => {
        const e = m[k] || {};
        if (e.platform === platform && (e.id === channel || e.id === chanId) && (e.secs || 0) > affinity) {
          affinity = e.secs || 0;
          if (e.name) chanName = e.name;
        }
      });
    } catch (e) {}
    return {
      url, label: (f && f.label) || vi.title || url, kind: (f && f.kind) || '',
      tags: (f && f.tags) || [], addedAt: (f && typeof f.addedAt === 'number') ? f.addedAt : null,
      wl: !!isWl, wlDone: !!(f && f.done),
      title: vi.title || '', channel: chanName || channel, platform, chanId,
      dur: dur || 0, views: (vi.views != null ? vi.views : null), pub: pub || 0,
      t, pct, watched, last,
      thumb: (function() {
        try {
          if (vi.thumb) return vi.thumb;
          const p = parseUrl(url);
          if (p && p.kind === 'youtube' && p.id) return 'https://i.ytimg.com/vi/' + p.id + '/mqdefault.jpg';
        } catch (e) {}
        return '';
      })()
    };
  }
  function libPool() {
    const rows = [];
    try { (favorites || []).forEach(f => { if (f && f.url) rows.push(libEnrich(f, false)); }); } catch (e) {}
    try {
      (typeof watchLater !== 'undefined' && watchLater ? watchLater : []).forEach(w => {
        if (!w || !w.url || w.done) return;
        if (rows.some(r => r.url === w.url)) return;
        rows.push(libEnrich(w, true));
      });
    } catch (e) {}
    return rows;
  }
  function libFmtViews(n) {
    if (n == null || !isFinite(+n)) return '—';
    n = +n;
    if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return String(Math.round(n));
  }
  function libAgo(ts) {
    try { if (typeof dcAgo === 'function' && ts) return dcAgo(ts); } catch (e) {}
    try {
      if (!ts) return '—';
      const d = Date.now() - ts, day = 86400000;
      if (d < day) return Math.max(1, Math.round(d / 3600000)) + 'h ago';
      if (d < 30 * day) return Math.round(d / day) + 'd ago';
      if (d < 365 * day) return Math.round(d / (30 * day)) + 'mo ago';
      return Math.round(d / (365 * day)) + 'y ago';
    } catch (e) { return '—'; }
  }
  function libDate(ts) {
    try { return ts ? new Date(ts).toLocaleDateString() : '—'; } catch (e) { return '—'; }
  }
  // ═══ Table view: sortable columns + metadata refresh ═══
  const libTableState = { sort: 'added', dir: -1, q: '' };
  function libAutoLabel(url, label) {
    try {
      if (!label || label === url) return true;
      const p = parseUrl(url);
      if (p && p.kind === 'youtube' && p.id && /^YouTube · [A-Za-z0-9_-]{11}$/.test(label)) return true;
      if (/^youtu\.be\//.test(label)) return true;
    } catch (e) {}
    return false;
  }
  async function libRefreshMeta(urls, onOne) {
    let done = 0;
    for (const u of (urls || [])) {
      try {
        if (typeof deckVinfoFetch === 'function') await deckVinfoFetch(u);
        // Adopt a fresh title only when the label was clearly automatic.
        try {
          const vi = deckVinfoGet(u) || {};
          if (vi.title) {
            const f = (favorites || []).find(x => x && x.url === u);
            if (f && libAutoLabel(u, f.label)) { f.label = String(vi.title).slice(0, 80); done++; }
            else if (f) done++;
          }
        } catch (e) {}
      } catch (e) {}
      try { if (onOne) onOne(u); } catch (e2) {}
    }
    try { saveFavorites(); renderFavorites(); } catch (e) {}
    return done;
  }
  function libTableOpen() {
    try {
      const rows = libPool();
      const bd = msModal('libTableModal', '<h2>Library table</h2>' +
        '<p class="hint">Every favorite + Watch Later row. Click a header to sort; Refresh re-reads titles, durations, views and dates.</p>' +
        '<div class="row"><input type="text" id="libTQ" placeholder="Filter…" style="flex:1;min-width:140px"><button type="button" id="libTRefresh">Refresh stale</button><button type="button" class="primary" id="libTClose">Done</button></div>' +
        '<div style="overflow:auto;max-height:56vh;"><table class="lib-table"><thead><tr>' +
        ['title|Title', 'channel|Channel', 'dur|Duration', 'views|Views', 'pub|Published', 'prog|Progress', 'added|Added'].map(h => {
          const parts = h.split('|');
          return '<th data-k="' + parts[0] + '" style="cursor:pointer;white-space:nowrap;">' + parts[1] + '</th>';
        }).join('') + '<th></th></tr></thead><tbody id="libTBody"></tbody></table></div>' +
        '<p class="hint" id="libTCount"></p>', 'ms-modal');
      const val = (r, k) => {
        if (k === 'title') return (r.label || '').toLowerCase();
        if (k === 'channel') return (r.channel || '').toLowerCase();
        if (k === 'dur') return r.dur || -1;
        if (k === 'views') return r.views != null ? r.views : -1;
        if (k === 'pub') return r.pub || 0;
        if (k === 'prog') return r.pct || 0;
        if (k === 'added') return r.addedAt || 0;
        return 0;
      };
      const paint = () => {
        const q = libTableState.q.trim().toLowerCase();
        let list = rows.filter(r => !q || (r.label + ' ' + r.channel + ' ' + r.url).toLowerCase().indexOf(q) >= 0);
        const k = libTableState.sort, d = libTableState.dir;
        list = list.slice().sort((a, b) => {
          const va = val(a, k), vb = val(b, k);
          return (va < vb ? -1 : va > vb ? 1 : 0) * d;
        });
        const tb = bd.querySelector('#libTBody');
        tb.innerHTML = list.slice(0, 200).map((r, j) => {
          const idx = rows.indexOf(r);
          return '<tr data-i="' + idx + '">' +
            '<td><div style="display:flex;gap:6px;align-items:center;max-width:300px;">' +
            (r.thumb ? '<img loading="lazy" alt="" src="' + String(r.thumb).replace(/"/g, '&quot;') + '" style="width:64px;height:36px;object-fit:cover;border-radius:4px;flex-shrink:0" onerror="this.remove()">' : '') +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(String(r.label).slice(0, 70)) + '</span></div></td>' +
            '<td style="white-space:nowrap;">' + escHtml(String(r.channel).slice(0, 24)) + '</td>' +
            '<td style="white-space:nowrap;">' + (r.dur ? escHtml(fmtTime(r.dur)) : '—') + '</td>' +
            '<td style="white-space:nowrap;">' + libFmtViews(r.views) + '</td>' +
            '<td style="white-space:nowrap;">' + libDate(r.pub) + '</td>' +
            '<td style="white-space:nowrap;">' + (r.watched ? '✓ done' : r.pct > 0 ? r.pct + '%' : '—') + '</td>' +
            '<td style="white-space:nowrap;">' + (r.addedAt ? libAgo(r.addedAt) : '—') + '</td>' +
            '<td style="white-space:nowrap;"><button type="button" data-a="play">Play</button> <button type="button" data-a="refresh" title="Re-read title, duration, views, date">Refresh</button></td></tr>';
        }).join('');
        bd.querySelector('#libTCount').textContent = list.length + ' rows' + (list.length > 200 ? ' (first 200 shown)' : '') +
          ' · arrows show sort (' + k + ' ' + (d < 0 ? '↓' : '↑') + ')';
        bd.querySelectorAll('th[data-k]').forEach(th => {
          th.textContent = th.textContent.replace(/ [↓↑]$/, '') + (th.dataset.k === k ? (d < 0 ? ' ↓' : ' ↑') : '');
        });
      };
      bd.querySelectorAll('th[data-k]').forEach(th => th.addEventListener('click', () => {
        const k = th.dataset.k;
        if (libTableState.sort === k) libTableState.dir *= -1;
        else { libTableState.sort = k; libTableState.dir = (k === 'title' || k === 'channel') ? 1 : -1; }
        paint();
      }));
      bd.querySelector('#libTQ').addEventListener('input', (e) => { libTableState.q = e.target.value; paint(); });
      bd.querySelector('#libTClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      bd.querySelector('#libTRefresh').addEventListener('click', async (e) => {
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = 'Refreshing…';
        const stale = rows.filter(r => {
          try {
            const vi = deckVinfoGet(r.url) || {};
            return !(vi.title && vi.durSec > 0);
          } catch (err) { return true; }
        }).map(r => r.url);
        const list = stale.length ? stale : rows.map(r => r.url);
        errorLine.textContent = 'Refreshing ' + list.length + ' items…';
        await libRefreshMeta(list.slice(0, 60), null);
        errorLine.textContent = 'Metadata refreshed.';
        try { bd.remove(); } catch (err) {}
        libTableOpen();
      });
      bd.querySelector('#libTBody').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const r = rows[+b.closest('tr').dataset.i];
        if (!r) return;
        if (b.dataset.a === 'play') { try { input.value = r.url; loadUrl(r.url, activeSlot); } catch (err) {} return; }
        b.disabled = true;
        await libRefreshMeta([r.url], null);
        try { bd.remove(); } catch (err) {}
        libTableOpen();
      });
      paint();
      setTimeout(() => { try { bd.querySelector('#libTQ').focus(); } catch (e) {} }, 60);
      return true;
    } catch (e) { return false; }
  }
  // === Resurrection digest: favorites untouched for 6+ months ===
  const RESDIG_KEY = 'deck_resdig_v1';
  const RESDIG_MS = 180 * 86400000;
  function resRows() {
    const stale = [], finished = [], unknown = [];
    try {
      (favorites || []).forEach(f => {
        if (!f || !f.url) return;
        const r = libEnrich(f, false);
        if (r.kind === 'twitch' || r.kind === 'kick' || r.kind === 'youtube-channel') {
          // Live channels: staleness is about the channel, not a video.
          if (r.last && Date.now() - r.last > RESDIG_MS) stale.push({ r, why: 'no watch activity for ' + libAgo(r.last) });
          return;
        }
        if (r.watched) {
          if (r.last && Date.now() - r.last > RESDIG_MS) finished.push({ r, why: 'finished ' + libAgo(r.last) });
          else if (!r.last && r.addedAt && Date.now() - r.addedAt > RESDIG_MS) finished.push({ r, why: 'finished, saved ' + libAgo(r.addedAt) });
          return;
        }
        if (r.last) {
          if (Date.now() - r.last > RESDIG_MS) stale.push({ r, why: 'untouched since ' + libAgo(r.last) });
          return;
        }
        if (r.addedAt) {
          if (Date.now() - r.addedAt > RESDIG_MS) stale.push({ r, why: 'never watched, saved ' + libAgo(r.addedAt) });
          return;
        }
        unknown.push({ r, why: 'never watched, age unknown' });
      });
    } catch (e) {}
    return { stale, finished, unknown };
  }
  function resPrune(urls) {
    // Snapshot first: the modal offers Undo.
    let snap = null;
    try { snap = JSON.stringify(favorites); } catch (e) {}
    const kill = new Set(urls || []);
    let n = 0;
    try {
      const before = favorites.length;
      favorites = favorites.filter(f => !f || !kill.has(f.url));
      n = before - favorites.length;
      saveFavorites(); renderFavorites(); renderChips();
      try { refreshLiveBadges(); } catch (e) {}
    } catch (e) {}
    return { n, snap };
  }
  function resOpen() {
    try {
      const g = resRows();
      const row = (it, j, grp) => '<div class="nch-row" data-g="' + grp + '" data-j="' + j + '"><span class="lp-m"></span><span class="tg-sp"></span>' +
        '<button type="button" data-a="play">Play</button><button type="button" data-a="rm">Remove</button></div>';
      const sec = (title, list, grp, prunable) =>
        (list.length ? '<div class="deck-cal-mon">' + title + ' (' + list.length + ')' +
          (prunable ? ' <button type="button" data-prune="' + grp + '" style="margin-left:8px">Remove all</button>' : '') + '</div>' +
          list.map((it, j) => row(it, j, grp)).join('') : '');
      const bd = msModal('resdigModal', '<h2>Still interested?</h2>' +
        '<p class="hint">Favorites untouched for 6+ months. Play to keep, Remove to prune — Undo restores everything.</p>' +
        '<div class="ev-list" id="resList">' +
        sec('Untouched 6+ months', g.stale, 'stale', true) +
        sec('Finished long ago', g.finished, 'finished', true) +
        sec('Never watched, age unknown', g.unknown, 'unknown', false) +
        ((g.stale.length + g.finished.length + g.unknown.length) ? '' : '<div class="ms-empty">Nothing stale — your library is alive.</div>') +
        '</div><div class="actions"><button type="button" id="resUndo" disabled>Undo prune</button><button type="button" class="primary" id="resClose">Done</button></div>', 'ms-modal');
      const groups = { stale: g.stale, finished: g.finished, unknown: g.unknown };
      bd.querySelectorAll('.nch-row .lp-m').forEach(el => {
        const it = groups[el.closest('.nch-row').dataset.g][+el.closest('.nch-row').dataset.j];
        let rn = (it.r.label || it.r.url || '').slice(0, 60);
        try { if (typeof deckFriendlyLabel === 'function' && it.r.url) rn = deckFriendlyLabel(it.r.url, rn); } catch (e) {}
        el.textContent = rn + ' — ' + it.why;
      });
      let lastSnap = null;
      const undoBtn = bd.querySelector('#resUndo');
      const doPrune = (urls) => {
        const r = resPrune(urls);
        if (r.n > 0) { lastSnap = r.snap; undoBtn.disabled = false; }
        errorLine.textContent = r.n ? ('Pruned ' + r.n + ' favorite' + (r.n === 1 ? '' : 's') + ' (Undo available).') : 'Nothing pruned.';
        try { bd.remove(); } catch (e) {}
        resOpen();
        try {
          const nb = document.querySelector('#resdigModal #resUndo');
          if (nb && lastSnap) { nb.disabled = false; nb.onclick = restoreFn; }
        } catch (e) {}
      };
      const restoreFn = () => {
        try {
          if (!lastSnap) return;
          favorites = JSON.parse(lastSnap);
          saveFavorites(); renderFavorites(); renderChips();
          try { refreshLiveBadges(); } catch (e) {}
          errorLine.textContent = 'Prune undone.';
        } catch (e) {}
        try { bd.remove(); } catch (e2) {}
        resOpen();
      };
      undoBtn.addEventListener('click', restoreFn);
      bd.querySelector('#resClose').addEventListener('click', () => {
        try { localStorage.setItem(RESDIG_KEY, JSON.stringify({ last: Date.now() })); } catch (e) {}
        try { bd.remove(); } catch (e) {}
      });
      bd.addEventListener('click', (e) => {
        const pr = e.target.closest('[data-prune]');
        if (pr) {
          const grp = pr.dataset.prune;
          doPrune(groups[grp].map(it => it.r.url));
          return;
        }
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const it = groups[b.closest('.nch-row').dataset.g][+b.closest('.nch-row').dataset.j];
        if (!it) return;
        if (b.dataset.a === 'play') { try { input.value = it.r.url; loadUrl(it.r.url, activeSlot); } catch (err) {} return; }
        doPrune([it.r.url]);
      });
      return true;
    } catch (e) { return false; }
  }
  function resMaybeNudge() {
    try {
      let last = 0;
      try { last = (JSON.parse(localStorage.getItem(RESDIG_KEY) || '{}') || {}).last || 0; } catch (e) {}
      if (Date.now() - last < 30 * 86400000) return false;
      const g = resRows();
      const n = g.stale.length + g.finished.length;
      if (!n) return false;
      errorLine.textContent = n + ' favorite' + (n === 1 ? '' : 's') + ' untouched for 6+ months — Ctrl+K “Resurrection review”.';
      return true;
    } catch (e) { return false; }
  }
  setTimeout(() => { try { resMaybeNudge(); } catch (e) {} }, 20000);
  setInterval(() => { try { resMaybeNudge(); } catch (e) {} }, 3600000);
  // === Watch-next ranker: ordered "play this" list ===
  function rankMedianDone() {
    try {
      const ds = Object.values(deckWatchLoad() || {}).filter(e => e && e.done && e.dur > 120).map(e => e.dur).sort((a, b) => a - b);
      if (!ds.length) return 0;
      return ds[Math.floor(ds.length / 2)];
    } catch (e) { return 0; }
  }
  function rankScore(r, med) {
    let s = 0;
    const why = [];
    const now = Date.now(), day = 86400000;
    if (r.pub > 0) {
      const age = now - r.pub;
      const rec = age < 0 ? 1 : Math.max(0, 1 - age / (180 * day));
      s += 40 * rec;
      if (age < 7 * day) { s += 5; why.push('fresh'); }
      else if (rec > 0.5) why.push('recent');
    } else { s += 20; }
    if (r.dur > 60) {
      if (med > 0) {
        const ratio = r.dur / med;
        const fit = Math.max(0, 1 - Math.abs(Math.log(ratio)) / 1.6);
        s += 25 * fit;
        if (fit > 0.7) why.push('your length');
      } else { s += 12; }
    }
    if (r.affinity > 0) {
      const a = Math.min(1, Math.log10(1 + r.affinity / 60) / 2);
      s += 25 * a;
      if (a > 0.35) why.push('you watch ' + (r.channel || 'this channel'));
    }
    if (r.t > 10 && !r.watched) { s += 10; why.push('finish it ' + r.pct + '%'); }
    if (r.wl) { s += 3; why.push('watch later'); }
    return { s: Math.round(s * 10) / 10, why };
  }
  function rankList() {
    try {
      const med = rankMedianDone();
      return libPool()
        .filter(r => !r.watched && !r.wlDone && /^(youtube|twitch-vod|kick-vod|twitch|kick)$/.test((function() {
          try { return (parseUrl(r.url) || {}).kind || ''; } catch (e) { return ''; }
        })()))
        .map(r => {
          const sc = rankScore(r, med);
          return { r, s: sc.s, why: sc.why };
        })
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 30);
    } catch (e) { return []; }
  }
  function rankOpen() {
    try {
      const list = rankList();
      const bd = msModal('rankModal', '<h2>Play this</h2>' +
        '<p class="hint">Scored from recency, your finished-video length, channel affinity and in-progress items.</p>' +
        (list.length ? '<div class="ev-list">' + list.map((x, j) =>
          '<div class="nch-row" data-j="' + j + '"><span class="lp-m"></span><span class="tg-sp"></span>' +
          '<button type="button" data-a="play">Play</button><button type="button" data-a="queue">Queue</button></div>'
        ).join('') + '</div>' : '<div class="ms-empty">Nothing to rank — everything saved is watched.</div>') +
        '<div class="actions"><button type="button" id="rankQueueAll">Queue all</button><button type="button" class="primary" id="rankClose">Done</button></div>', 'ms-modal');
      bd.querySelectorAll('.nch-row .lp-m').forEach(el => {
        const x = list[+el.closest('.nch-row').dataset.j];
        el.textContent = '#' + (+el.closest('.nch-row').dataset.j + 1) + ' ' + x.r.label.slice(0, 55) +
          ' — ' + x.s + ' · ' + (x.why.join(', ') || (x.r.dur ? fmtTime(x.r.dur) : 'pick'));
      });
      bd.querySelector('#rankClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      bd.querySelector('#rankQueueAll').addEventListener('click', () => {
        const res = [];
        list.forEach(x => { try { res.push(deckQueueAddItem(x.r.url, x.r.label)); } catch (e) { res.push('bad'); } });
        try { deckQueueReport(res, ''); } catch (e) {}
      });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const x = list[+b.closest('.nch-row').dataset.j];
        if (!x) return;
        if (b.dataset.a === 'play') { try { input.value = x.r.url; loadUrl(x.r.url, activeSlot); } catch (err) {} return; }
        try { deckQueueReport([deckQueueAddItem(x.r.url, x.r.label)], ''); } catch (err) {}
      });
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Library table (sortable + refresh)…', run: () => libTableOpen(), hay: 'library table sort columns duration views date progress refresh metadata' },
        { label: 'Resurrection review (stale favorites)…', run: () => resOpen(), hay: 'resurrection stale old prune favorites review' },
        { label: 'Play this (ranked watch-next)…', run: () => rankOpen(), hay: 'play this rank recommend watch next score' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      libRows: () => { try { return libPool().map(r => ({ url: r.url, label: r.label, dur: r.dur, views: r.views, pub: r.pub, pct: r.pct, watched: r.watched, channel: r.channel, platform: r.platform })); } catch (e) { return []; } },
      libOpen: () => libTableOpen(),
      libRefresh: (urls) => libRefreshMeta(urls, null),
      resRows: () => { try { const g = resRows(); return { stale: g.stale.length, finished: g.finished.length, unknown: g.unknown.length }; } catch (e) { return {}; } },
      resPrune: (urls) => resPrune(urls),
      resOpen: () => resOpen(),
      rankList: () => { try { return rankList().map(x => ({ url: x.r.url, label: x.r.label, s: x.s, why: x.why })); } catch (e) { return []; } },
      rankOpen: () => rankOpen()
    });
  } catch (e) {}
