  // ═══ Shared library rows (favorites + watch-later, enriched) ═══
  // One enrichment used by the table, the resurrection digest and the ranker:
  // metadata (vinfo/meta), progress (resume/watch log), channel + affinity.
  // addedAt going forward: anything already saved when this first loads keeps
  // addedAt null (age unknown); anything new gets stamped at save time.
  const libKnownUrls = new Set();
  try { (favorites || []).forEach(f => { if (f && f.url) libKnownUrls.add(f.url); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:7', e); }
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
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:18', e); }
      return __saveFavAdded.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:21', e); }
  function libWatchEntry(url, snapshot) {
    try { return (snapshot ? snapshot.watch : deckWatchLoad())[resumeKeyFor(url)] || null; } catch (e) { return null; }
  }
  function libSnapshot() { return Object.assign(deckWatchSnapshot(true), { viewed: deckViewedChannels() }); }
  function libEnrich(f, isWl, snapshot) {
    const url = (f && f.url) || '';
    let vi = {}, meta = null, r = null, w = null;
    try { vi = deckVinfoGet(url) || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:28', e); }
    try { meta = metaFor(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:29', e); }
    try { r = getResume(url, snapshot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:30', e); }
    try { w = libWatchEntry(url, snapshot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:31', e); }
    const dur = (vi.durSec > 0 ? vi.durSec : null) || ((meta && meta.durSec > 0) ? meta.durSec : null) || ((r && r.dur > 0) ? r.dur : null) || ((w && w.dur > 0) ? w.dur : null);
    const pub = (vi.pubMs > 0 ? vi.pubMs : null) || ((meta && meta.dateMs > 0) ? meta.dateMs : null);
    let watched = false;
    try { watched = deckIsWatched(url, snapshot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:35', e); }
    const t = (r && r.t > 0) ? r.t : 0;
    const pct = watched ? 100 : (dur && t > 0 ? Math.max(1, Math.min(99, Math.round(t / dur * 100))) : (t > 0 ? 1 : 0));
    let last = 0;
    try {
      if (w && w.last) last = Math.max(last, w.last);
      if (r && r.ts) last = Math.max(last, r.ts);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:42', e); }
    let platform = '', channel = '', chanId = '';
    try {
      const c = (typeof vbFromUrl === 'function') ? vbFromUrl(url) : null;
      if (c) { platform = c.platform || ''; channel = c.channel || ''; }
      if (vi.channelId) chanId = vi.channelId;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:48', e); }
    let affinity = 0, chanName = vi.channel || '';
    try {
      const m = snapshot ? snapshot.viewed : (typeof deckViewedChannels === 'function') ? deckViewedChannels() : {};
      Object.keys(m).forEach(k => {
        const e = m[k] || {};
        if (e.platform === platform && (e.id === channel || e.id === chanId) && (e.secs || 0) > affinity) {
          affinity = e.secs || 0;
          if (e.name) chanName = e.name;
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:59', e); }
    return {
      url, label: (f && f.label) || vi.title || url, kind: (f && f.kind) || '',
      tags: (f && f.tags) || [], addedAt: (f && typeof f.addedAt === 'number') ? f.addedAt : null,
      wl: !!isWl, favorite:!isWl, wlDone: !!(f && f.done),
      title: vi.title || '', channel: chanName || channel, platform, chanId,
      dur: dur || 0, views: (vi.views != null ? vi.views : null), pub: pub || 0,
      t, pct, watched, last, affinity,
      thumb: (function() {
        try {
          if (vi.thumb) return vi.thumb;
          const p = parseUrl(url);
          if (p && p.kind === 'youtube' && p.id) return 'https://i.ytimg.com/vi/' + p.id + '/mqdefault.jpg';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:72', e); }
        return '';
      })()
    };
  }
  function libPool() {
    const rows = [], seen = new Set(), snapshot = libSnapshot();
    try { (favorites || []).forEach(f => { if (f && f.url) { rows.push(libEnrich(f, false, snapshot)); seen.add(f.url); } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:79', e); }
    try {
      (typeof watchLater !== 'undefined' && watchLater ? watchLater : []).forEach(w => {
        if (!w || !w.url || w.done) return;
        if (seen.has(w.url)) { const row=rows.find(r=>r.url===w.url);if(row)row.wl=true;return; }
        seen.add(w.url); rows.push(libEnrich(w, true, snapshot));
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:86', e); }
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
    try { if (typeof dcAgo === 'function' && ts) return dcAgo(ts); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:98', e); }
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
    try { return ts ? deckDate(new Date(ts)) : '—'; } catch (e) { return '—'; }
  }
  // ═══ Table view: sortable columns + metadata refresh ═══
  const libTableState = { sort: 'added', dir: -1, q: '' };
  function libAutoLabel(url, label) {
    try {
      if (!label || label === url) return true;
      const p = parseUrl(url);
      if (p && p.kind === 'youtube' && p.id && /^YouTube · [A-Za-z0-9_-]{11}$/.test(label)) return true;
      if (/^youtu\.be\//.test(label)) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:119', e); }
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:135', e); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:136', e); }
      try { if (onOne) onOne(u); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:137', e2); }
    }
    try { saveFavorites(); renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:139', e); }
    return done;
  }
  function libTableOpen() {
    const bd = msModal('libTableModal', '<h2>Library table</h2><p class="hint">Favorites and Watch Later. Sort any column, narrow the list, or export the matching rows.</p><div class="row"><button type="button" id="libTRefresh">Refresh stale metadata</button><button type="button" id="libTClose" class="primary">Done</button></div><div id="libTableHost"></div><p class="hint" id="libTCount" role="status" aria-live="polite"></p>', 'ms-modal');
    let rows=libPool(),refreshing=false;
    const title=r=>'<span class="dt-library-item">'+(/^https?:\/\//i.test(r.thumb||'')?'<img src="'+escHtml(r.thumb)+'" alt="" width="64" height="36" loading="lazy" data-remove-on-error="1">':'')+'<span class="dt-library-title" title="'+escHtml(r.label)+'">'+escHtml(r.label)+'</span></span>';
    const paint=()=>DeckTables.mount(bd.querySelector('#libTableHost'),{id:'library',label:'Saved library',rows,rowKey:r=>r.url,rowAttributes:(_r,i)=>'data-i="'+i+'"',defaultSort:'added',defaultDir:-1,empty:'No saved items yet. Add a favorite or save a video to Watch Later.',columns:[
      {id:'title',label:'Title',value:r=>r.label,render:title,hideable:false},
      {id:'channel',label:'Channel',value:r=>r.channel},
      {id:'platform',label:'Platform',value:r=>r.platform},
      {id:'duration',label:'Duration',value:r=>r.dur||null,text:r=>r.dur?fmtTime(r.dur):'—'},
      {id:'views',label:'Views',value:r=>r.views,text:r=>libFmtViews(r.views)},
      {id:'published',label:'Published',value:r=>r.pub||null,text:r=>libDate(r.pub)},
      {id:'progress',label:'Progress',value:r=>r.watched?100:r.pct||0,text:r=>r.watched?'Done':r.pct>0?r.pct+'%':'Not started'},
      {id:'added',label:'Added',value:r=>r.addedAt||null,text:r=>r.addedAt?deckDateTime(new Date(r.addedAt)):'—'},
      {id:'actions',label:'Actions',sort:false,search:false,hideable:false,export:false,render:r=>'<button type="button" data-a="play" aria-label="Play '+escHtml(r.label)+'">Play</button> <button type="button" data-a="refresh" aria-label="Refresh metadata for '+escHtml(r.label)+'">Refresh</button>'}
    ],filters:[
      {id:'platform',label:'Platform',options:items=>[...new Set(items.map(r=>r.platform).filter(Boolean))].sort(),test:(r,v)=>r.platform===v},
      {id:'progress',label:'Progress',options:[['new','Not started'],['started','In progress'],['done','Finished']],test:(r,v)=>v==='done'?r.watched:v==='started'?!r.watched&&r.pct>0:!r.watched&&!r.pct},
      {id:'collection',label:'Collection',options:[['favorites','Favorites'],['later','Watch Later']],test:(r,v)=>v==='later'?r.wl:r.favorite}
    ]});
    const refresh=async(urls,button)=>{
      if(refreshing)return;refreshing=true;
      const hadFocus=document.activeElement===button,focusUrl=button.closest('tr')?.dataset.rowKey;
      const message=bd.querySelector('#libTCount'),text=button.textContent;button.disabled=true;button.textContent='Refreshing…';bd.querySelector('#libTRefresh').disabled=true;
      message.textContent='Refreshing '+urls.length+' items…';
      try{await libRefreshMeta(urls,null);if(!bd.isConnected||!bd.classList.contains('open'))return;const scroll=bd.querySelector('.dt-scroll'),top=scroll.scrollTop,left=scroll.scrollLeft;rows=libPool();paint();scroll.scrollTop=top;scroll.scrollLeft=left;message.textContent='Metadata refreshed.';if(hadFocus&&focusUrl&&document.activeElement===document.body&&uaTopDialog()===bd)bd.querySelector('[data-row-key="'+CSS.escape(focusUrl)+'"] [data-a="refresh"]')?.focus({preventScroll:true});}
      catch(_){if(bd.isConnected)message.textContent='Could not refresh metadata. Try again shortly.';}
      finally{refreshing=false;if(bd.isConnected){button.disabled=false;button.textContent=text;bd.querySelector('#libTRefresh').disabled=false;}}
    };
    bd.querySelector('#libTRefresh').onclick=event=>{const stale=rows.filter(r=>{const vi=deckVinfoGet(r.url)||{};return !(vi.title&&vi.durSec>0);});refresh((stale.length?stale:rows).map(r=>r.url).slice(0,60),event.currentTarget);};
    bd.querySelector('#libTClose').onclick=()=>bd.remove();
    bd.querySelector('#libTableHost').addEventListener('click',event=>{const button=event.target.closest('[data-a]');if(!button||!bd.contains(button))return;const row=rows[+button.closest('tr').dataset.i];if(!row)return;if(button.dataset.a==='play'){input.value=row.url;loadUrl(row.url,activeSlot);}else refresh([row.url],button);});
    paint();setTimeout(()=>{if(bd.isConnected)bd.querySelector('.dt-search')?.focus();},60);return true;
  }
  // === Resurrection digest: favorites untouched for 6+ months ===
  const RESDIG_KEY = 'deck_resdig_v1';
  const RESDIG_MS = 180 * 86400000;
  function resRows() {
    const stale = [], finished = [], unknown = [], snapshot = libSnapshot();
    try {
      (favorites || []).forEach(f => {
        if (!f || !f.url) return;
        const r = libEnrich(f, false, snapshot);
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:265', e); }
    return { stale, finished, unknown };
  }
  function resPrune(urls) {
    // Snapshot first: the modal offers Undo.
    let snap = null;
    try { snap = JSON.stringify(favorites); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:271', e); }
    const kill = new Set(urls || []);
    let n = 0;
    try {
      const before = favorites.length;
      favorites = favorites.filter(f => !f || !kill.has(f.url));
      n = before - favorites.length;
      saveFavorites(); renderFavorites(); renderChips();
      try { refreshLiveBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:279', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:280', e); }
    return { n, snap };
  }
  function resurOpen() {   // not resOpen: the Resource meter owns that name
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
        try { if (typeof deckFriendlyLabel === 'function' && it.r.url) rn = deckFriendlyLabel(it.r.url, rn); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:304', e); }
        el.textContent = rn + ' — ' + it.why;
      });
      let lastSnap = null;
      const undoBtn = bd.querySelector('#resUndo');
      const doPrune = (urls) => {
        const r = resPrune(urls);
        if (r.n > 0) { lastSnap = r.snap; undoBtn.disabled = false; }
        errorLine.textContent = r.n ? ('Pruned ' + r.n + ' favorite' + (r.n === 1 ? '' : 's') + ' (Undo available).') : 'Nothing pruned.';
        try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:313', e); }
        resurOpen();
        try {
          const nb = document.querySelector('#resdigModal #resUndo');
          if (nb && lastSnap) { nb.disabled = false; nb.onclick = restoreFn; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:318', e); }
      };
      const restoreFn = () => {
        try {
          if (!lastSnap) return;
          favorites = JSON.parse(lastSnap);
          saveFavorites(); renderFavorites(); renderChips();
          try { refreshLiveBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:325', e); }
          errorLine.textContent = 'Prune undone.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:327', e); }
        try { bd.remove(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:328', e2); }
        resurOpen();
      };
      undoBtn.addEventListener('click', restoreFn);
      bd.querySelector('#resClose').addEventListener('click', () => {
        try { localStorage.setItem(RESDIG_KEY, JSON.stringify({ last: Date.now() })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:333', e); }
        try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:334', e); }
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
        if (b.dataset.a === 'play') { try { input.value = it.r.url; loadUrl(it.r.url, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:347', err); } return; }
        doPrune([it.r.url]);
      });
      return true;
    } catch (e) { return false; }
  }
  function resMaybeNudge() {
    try {
      let last = 0;
      try { last = (JSON.parse(localStorage.getItem(RESDIG_KEY) || '{}') || {}).last || 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:356', e); }
      if (Date.now() - last < 30 * 86400000) return false;
      const g = resRows();
      const n = g.stale.length + g.finished.length;
      if (!n) return false;
      errorLine.textContent = n + ' favorite' + (n === 1 ? '' : 's') + ' untouched for 6+ months — Ctrl+K “Resurrection review”.';
      return true;
    } catch (e) { return false; }
  }
  setTimeout(() => { try { resMaybeNudge(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:365', e); } }, 20000);
  setInterval(() => { try { resMaybeNudge(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:366', e); } }, 3600000);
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
      bd.querySelector('#rankClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:434', e); } });
      bd.querySelector('#rankQueueAll').addEventListener('click', (e) => {
        e.stopPropagation();
        const entries = list.map(x => ({ url: x.r.url, label: x.r.label }));
        if (typeof deckAddManyMenuOpen === 'function') {
          deckAddManyMenuOpen(e.currentTarget, entries, { emptyText: 'Nothing to add.' });
          return;
        }
        const res = [];
        list.forEach(x => { try { res.push(deckQueueAddItem(x.r.url, x.r.label)); } catch (err) { res.push('bad'); } });
        try { deckQueueReport(res, ''); } catch (err) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:438', err); }
      });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const x = list[+b.closest('.nch-row').dataset.j];
        if (!x) return;
        if (b.dataset.a === 'play') { try { input.value = x.r.url; loadUrl(x.r.url, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:445', err); } return; }
        e.stopPropagation();
        if (typeof deckAddMenuOpen === 'function') { deckAddMenuOpen(b, x.r.url, x.r.label); return; }
        try { deckQueueReport([deckQueueAddItem(x.r.url, x.r.label)], ''); } catch (err) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:446', err); }
      });
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Library table (sortable + refresh)…', run: () => libTableOpen(), hay: 'library table sort columns duration views date progress refresh metadata' },
        { label: 'Resurrection review (stale favorites)…', run: () => resurOpen(), hay: 'resurrection stale old prune favorites review' },
        { label: 'Play this (ranked watch-next)…', run: () => rankOpen(), hay: 'play this rank recommend watch next score' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:458', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      libRows: () => { try { return libPool().map(r => ({ url: r.url, label: r.label, dur: r.dur, views: r.views, pub: r.pub, pct: r.pct, watched: r.watched, channel: r.channel, platform: r.platform })); } catch (e) { return []; } },
      libOpen: () => libTableOpen(),
      libRefresh: (urls) => libRefreshMeta(urls, null),
      libraryResRows: () => { try { const g = resRows(); return { stale: g.stale.length, finished: g.finished.length, unknown: g.unknown.length }; } catch (e) { return {}; } },
      resPrune: (urls) => resPrune(urls),
      resurOpen: () => resurOpen(),
      rankList: () => { try { return rankList().map(x => ({ url: x.r.url, label: x.r.label, s: x.s, why: x.why })); } catch (e) { return []; } },
      rankOpen: () => rankOpen()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('94-library-digest-rank:471', e); }
