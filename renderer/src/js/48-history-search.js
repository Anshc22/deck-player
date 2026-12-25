  // ——— Watch history: search everything you watched ———
  // Every video, VOD and stream from the watch log (plus live streams from
  // Continue watching), searchable by title / channel, filtered by date,
  // platform, length and finished / in progress, sorted as you like.
  // Click a row to play (resumes where you stopped); right-click for more.
  const HS = { q: '', date: 'all', from: '', to: '', plat: 'all', dur: 'any', status: 'any', sort: 'recent', shown: 60 };
  function deckHistItems() {
    const out = [];
    const seen = {};
    let log = {}, rmap = {};
    try { log = deckWatchLoad(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:11', e); }
    try { if (typeof loadResumeMap === 'function') rmap = loadResumeMap() || {}; } catch (e) { rmap = {}; }
    const fakeChan = /^(?:from your library|same channel|channel you watch|youtube|twitch|kick|unknown)$/i;
    Object.keys(log).forEach((k) => {
      const e = log[k];
      if (!e) return;
      const url = /^yt:/.test(k) ? 'https://www.youtube.com/watch?v=' + k.slice(3) : k;
      if (!/^https?:|^file:/i.test(url)) return;
      const v = (function() { try { return deckVinfoGet(url); } catch (err) { return {}; } })();
      const rk = (function() { try { return typeof resumeKeyFor === 'function' ? resumeKeyFor(url) : ''; } catch (err) { return ''; } })();
      const re = rmap[k] || rmap[url] || (rk ? rmap[rk] : null) || null;
      let w = null;
      try { w = deckWatchInfo(url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('48-history-search:19', err); }
      const kind = (function() { try { return (parseUrl(url) || {}).kind || ''; } catch (err) { return ''; } })();
      const live = kind === 'twitch' || kind === 'kick' || (kind === 'youtube-channel');
      const bestKnown = (function() { try { return typeof deckBestLabel === 'function' ? deckBestLabel(url, '') : ''; } catch (err) { return ''; } })();
      const rawTitle = v.title || (re && re.label) || bestKnown || e.label || url;
      const bestTitle = (function() { try { return typeof deckNameFor === 'function' ? deckNameFor(url, rawTitle) : rawTitle; } catch (err) { return rawTitle; } })();
      const rawChan = (v.channel && !fakeChan.test(String(v.channel).trim()) ? v.channel : '') || (typeof deckChanNameFor === 'function' ? deckChanNameFor(url) : '');
      const webCtx = (/^https?:/i.test(url) && typeof deckWebsitePageContext === 'function') ? deckWebsitePageContext(url, { title: bestTitle || rawTitle, channel: rawChan }) : null;
      const resolvedChan = (rawChan && !fakeChan.test(String(rawChan).trim()) ? rawChan : '') || (webCtx && webCtx.channel) || '';
      const displayUrl = (webCtx && webCtx.displayUrl) || (/^https?:/i.test(url) && typeof deckWebsiteDisplayUrl === 'function' ? deckWebsiteDisplayUrl(url) : '');
      seen[url] = 1;
      out.push({
        url, kind, live, plat: deckPlatOf(url) || (/^file:/i.test(url) ? 'file' : 'other'),
        title: (kind === 'website' && webCtx ? webCtx.title : (bestTitle || rawTitle)),
        channel: resolvedChan,
        displayUrl,
        notes: (function() { try { return getNote(url) || ''; } catch (err) { return ''; } })(),
        first: e.first || e.last || 0, last: e.last || e.first || 0,
        dur: e.dur || v.durSec || (re && re.dur) || 0, max: e.max || 0,
        done: !!(w && w.done), pct: w && w.pct != null ? w.pct : null,
        thumb: (function() { try { return deckTipThumb(url) || v.thumb || ''; } catch (err) { return v.thumb || ''; } })()
      });
    });
    try {
      const cw = JSON.parse(localStorage.getItem('deck_live_cw_v1') || '{}') || {};
      Object.keys(cw).forEach((u) => {
        if (seen[u]) return;
        const e = cw[u];
        out.push({ url: u, kind: e.platform, live: true, plat: e.platform, title: e.label || e.channel || u, channel: e.channel || '', first: e.since || e.last, last: e.last || e.since, dur: 0, max: 0, done: false, pct: null, thumb: '' });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:40', e); }
    return out;
  }
  function deckHistRowTitle(it) {
    if (it && it.kind === 'website') {
      const t = String(it.title || '').replace(/\s+/g, ' ').trim();
      if (t && !/^https?:\/\//i.test(t) && t.toLowerCase() !== 'video') {
        return typeof condenseTitle === 'function' ? condenseTitle(t, 88) : t.slice(0, 88);
      }
      if (typeof deckWebsiteLabel === 'function' && it.url) return deckWebsiteLabel(it.url);
    }
    try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(it.url, it.title || it.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:44', e); }
    return it.title;
  }
  function deckWatchKeysFor(url) {
    const keys = new Set([String(url || '')]);
    try { keys.add(String(resumeKeyFor(url))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:49', e); }
    try {
      const m = String(url || '').match(/[?&]v=([A-Za-z0-9_-]{6,})/);
      if (m) { keys.add('yt:' + m[1]); keys.add('https://www.youtube.com/watch?v=' + m[1]); }
      const short = String(url || '').match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
      if (short) { keys.add('yt:' + short[1]); keys.add('https://www.youtube.com/watch?v=' + short[1]); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:55', e); }
    keys.delete(''); keys.delete('undefined'); keys.delete('null');
    return [...keys];
  }
  function deckWatchErase(urls) {
    const list = (Array.isArray(urls) ? urls : [urls]).map(String).filter(Boolean);
    if (!list.length) return 0;
    const keySets = list.map(deckWatchKeysFor);
    const dropKeys = (raw, keysToDrop) => {
      let obj = {};
      try { obj = JSON.parse(raw || '{}') || {}; } catch (e) { obj = {}; }
      let n = 0;
      for (const keys of keysToDrop) for (const k of keys) if (Object.prototype.hasOwnProperty.call(obj, k)) { delete obj[k]; n++; }
      return { obj, n };
    };
    let removed = 0;
    try {
      const r = dropKeys(localStorage.getItem('deck_watched_v1'), keySets);
      removed += r.n;
      try { localStorage.setItem('deck_watched_v1', JSON.stringify(r.obj)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:74', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:75', e); }
    try {
      const r = dropKeys(localStorage.getItem('deck_resume_v1'), keySets);
      try { localStorage.setItem('deck_resume_v1', JSON.stringify(r.obj)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('48-history-search:78', e2); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:79', e); }
    try {
      const r = dropKeys(localStorage.getItem('deck_live_cw_v1'), list.map(u => [u]));
      try { localStorage.setItem('deck_live_cw_v1', JSON.stringify(r.obj)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('48-history-search:82', e2); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:83', e); }
    try { if (typeof renderContinue === 'function') renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:84', e); }
    try { if (typeof scheduleContinue === 'function') scheduleContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:85', e); }
    try { if (typeof deckWatchNotify === 'function') deckWatchNotify(list); } catch (_e) { deckDebugCatch('48-history-search', _e); }
    return removed;
  }
  function deckWatchClearAll() {
    try { localStorage.removeItem('deck_watched_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:89', e); }
    try { localStorage.removeItem('deck_resume_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:90', e); }
    try { localStorage.removeItem('deck_live_cw_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:91', e); }
    try { if (typeof renderContinue === 'function') renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:92', e); }
    try { if (typeof scheduleContinue === 'function') scheduleContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:93', e); }
    try { if (typeof deckWatchNotify === 'function') deckWatchNotify(null, true); } catch (_e) { deckDebugCatch('48-history-search', _e); }
  }
  function deckHistFilter(items) {
    const q = HS.q.trim().toLowerCase();
    const now = Date.now(), day = 86400000;
    let from = 0, to = Infinity;
    if (HS.date === 'today') { const d = new Date(); d.setHours(0, 0, 0, 0); from = d.getTime(); }
    else if (HS.date === '7d') from = now - 7 * day;
    else if (HS.date === '30d') from = now - 30 * day;
    else if (HS.date === '1y') from = now - 365 * day;
    else if (HS.date === 'custom') {
      if (HS.from) from = new Date(HS.from + 'T00:00:00').getTime();
      if (HS.to) to = new Date(HS.to + 'T23:59:59').getTime();
    }
    let list = items.filter((it) => {
      if (it.last < from || it.last > to) return false;
      if (HS.plat !== 'all' && it.plat !== HS.plat) return false;
      if (HS.dur !== 'any') {
        if (HS.dur === 'live') { if (!it.live) return false; }
        else {
          if (!it.dur) return false;
          if (HS.dur === 'short' && !(it.dur < 600)) return false;
          if (HS.dur === 'mid' && !(it.dur >= 600 && it.dur <= 3600)) return false;
          if (HS.dur === 'long' && !(it.dur > 3600)) return false;
        }
      }
      if (HS.status === 'done' && !it.done) return false;
      if (HS.status === 'partial' && (it.done || it.live)) return false;
      if (q) {
        const hay = (it.title + ' ' + it.channel + ' ' + (it.notes || '') + ' ' + it.url + ' ' + it.plat).toLowerCase();
        if (!q.split(/\s+/).every(w => hay.indexOf(w) >= 0)) return false;
      }
      return true;
    });
    const by = {
      recent: (a, b) => b.last - a.last,
      oldest: (a, b) => a.last - b.last,
      longest: (a, b) => (b.dur || 0) - (a.dur || 0),
      most: (a, b) => (b.max || 0) - (a.max || 0),
      title: (a, b) => String(a.title).localeCompare(String(b.title))
    }[HS.sort] || ((a, b) => b.last - a.last);
    return list.sort(by);
  }
  function deckHistOpen() {
    let bd = document.getElementById('histSearchModal');
    if (!bd) {
      bd = document.createElement('div');
      bd.className = 'modal-backdrop hs-backdrop';
      bd.id = 'histSearchModal';
      bd.innerHTML = '<div class="modal hs-modal" role="dialog" aria-label="Watch history">' +
        '<div class="hs-head"><h3>' + deckIcon('history') + ' Watch history</h3><span class="hs-count"></span><button type="button" class="hs-close" aria-label="Close watch history" title="Close (Esc)">' + deckIcon('x') + '</button></div>' +
        '<div class="hs-filters">' +
          '<label class="hs-q">' + deckIcon('search') + '<input type="search" id="hsQ" aria-label="Search watch history" placeholder="Search titles, channels…" autocomplete="off" spellcheck="false"></label>' +
          '<select id="hsDate" aria-label="Date range" title="When you watched it"><option value="all">Any time</option><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="1y">Last year</option><option value="custom">Between dates…</option></select>' +
          '<span class="hs-range" hidden><input type="date" id="hsFrom" aria-label="From date" title="From"><span>–</span><input type="date" id="hsTo" aria-label="To date" title="To"></span>' +
          '<select id="hsPlat" aria-label="Platform filter" title="Platform"><option value="all">All platforms</option><option value="youtube">YouTube</option><option value="twitch">Twitch</option><option value="kick">Kick</option><option value="dgg">DGG</option><option value="file">Files</option><option value="website">Websites</option><option value="other">Other</option></select>' +
          '<select id="hsDur" aria-label="Duration filter" title="Length"><option value="any">Any length</option><option value="short">Under 10 min</option><option value="mid">10 min – 1 h</option><option value="long">Over 1 h</option><option value="live">Live streams</option></select>' +
          '<select id="hsStatus" aria-label="Watch status filter" title="Progress"><option value="any">Watched or not</option><option value="done">Finished</option><option value="partial">In progress</option></select>' +
          '<select id="hsSort" aria-label="Sort watch history" title="Sort"><option value="recent">Most recent</option><option value="oldest">Oldest</option><option value="longest">Longest</option><option value="most">Most watched</option><option value="title">Title A–Z</option></select>' +
        '</div><div class="hs-tools"><span class="hs-tools-hint">Remove single videos with ×, or clear many at once.</span><span class="hs-tools-actions"><button type="button" id="hsClearFiltered" title="Remove every video currently matching these filters">Clear filtered</button><button type="button" id="hsClearAll" class="danger" title="Remove all watch history, resume points and live continue entries">Clear all history</button></span></div><div class="hs-list"></div><div class="hs-more"></div></div>';
      document.body.appendChild(bd);
      const $ = (s) => bd.querySelector(s);
      bd.addEventListener('click', (e) => { if (e.target === bd) { try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('48-history-search:155', err); } bd.classList.remove('open'); } });
      $('.hs-close').addEventListener('click', () => { try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('48-history-search:156', err); } bd.classList.remove('open'); });
      let t = 0;
      $('#hsQ').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { HS.q = e.target.value; HS.shown = 60; deckHistRender(); }, 150); });
      [['#hsDate', 'date'], ['#hsPlat', 'plat'], ['#hsDur', 'dur'], ['#hsStatus', 'status'], ['#hsSort', 'sort'], ['#hsFrom', 'from'], ['#hsTo', 'to']].forEach(([sel, k]) => {
        $(sel).addEventListener('change', (e) => { HS[k] = e.target.value; HS.shown = 60; $('.hs-range').hidden = HS.date !== 'custom'; deckHistRender(); });
      });
      $('#hsClearFiltered').addEventListener('click', async () => {
        const list = deckHistFilter(deckHistItems());
        if (!list.length) { try { errorLine.textContent = 'Nothing matches these filters — nothing to clear.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:164', e); } return; }
        let ok = true;
        try { ok = await deckConfirm('Clear ' + list.length + ' filtered videos?', 'These entries are removed from watch history, resume points and Continue watching. This cannot be undone.', 'Clear filtered'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:166', e); }
        if (!ok) return;
        deckWatchErase(list.map(it => it.url));
        try { errorLine.textContent = 'Cleared ' + list.length + ' video' + (list.length === 1 ? '' : 's') + ' from watch history.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:169', e); }
        deckHistRender();
      });
      $('#hsClearAll').addEventListener('click', async () => {
        const n = deckHistItems().length;
        if (!n) { try { errorLine.textContent = 'Watch history is already empty.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:174', e); } return; }
        let ok = true;
        try { ok = await deckConfirm('Clear all watch history?', 'All ' + n + ' entries, resume points and live continue entries are removed. This cannot be undone.', 'Clear history'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:176', e); }
        if (!ok) return;
        deckWatchClearAll();
        try { errorLine.textContent = 'Watch history cleared.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:179', e); }
        deckHistRender();
      });
    }
    bd.classList.add('open');
    deckHistRender();
    try { deckListKeys(bd.querySelector('.hs-list'), { itemSel: '.hs-row', onPick: (row) => row.click() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:185', e); }
    // Focus the search for immediate typing — but only if the user hasn't
    // focused something else first (on a busy boot this timer slips and
    // would otherwise yank focus out of a row being keyboard-navigated).
    setTimeout(() => { try { const a = document.activeElement; if (!a || a === document.body) bd.querySelector('#hsQ').focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:189', e); } }, 60);
  }
  function deckHistRender() {
    const bd = document.getElementById('histSearchModal');
    if (!bd) return;
    try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:194', e); }
    try {
      if (typeof deckHoverWire === 'function') deckHoverWire(bd.querySelector('.hs-list'), {
        cardSel: '.hs-row', imgSel: 'img.hs-thumb',
        urlOf: (row) => { try { return row.dataset.tipUrl || null; } catch (e) { return null; } },
        itemOf: (row) => { try { return row._it || null; } catch (e) { return null; } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:201', e); }
    const all = deckHistItems();
    const list = deckHistFilter(all);
    const box = bd.querySelector('.hs-list');
    bd.querySelector('.hs-count').textContent = list.length + ' of ' + all.length + ' shown';
    const clearFiltered = bd.querySelector('#hsClearFiltered'), clearAll = bd.querySelector('#hsClearAll');
    if (clearFiltered) { clearFiltered.disabled = !list.length; clearFiltered.textContent = list.length && list.length !== all.length ? 'Clear filtered (' + list.length + ')' : 'Clear filtered'; }
    if (clearAll) clearAll.disabled = !all.length;
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<p class="hint hs-empty">' + (all.length ? 'Nothing matches these filters.' : 'Nothing watched yet — videos, VODs and streams you play show up here.') + '</p>';
      if (!all.length && typeof deckStarterStripEl === 'function') {
        box.appendChild(deckStarterStripEl('Try a popular channel:', (ch) => {
          const modal = box.closest('.modal-backdrop');
          if (modal) modal.classList.remove('open');
          const mainInp = document.getElementById('urlInput');
          const mainForm = document.getElementById('loadForm');
          if (mainInp && mainForm) {
            mainInp.value = ch.url;
            mainForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
          }
        }));
      }
    }
    let lastDay = '';
    list.slice(0, HS.shown).forEach((it) => {
      const dayKey=DeckDateTime.format(it.last,'yyyy-MM-dd',deckDatePrefs(),'date'),day=deckDate(dayKey);
      if (HS.sort === 'recent' || HS.sort === 'oldest') {
        if (dayKey !== lastDay) { const h = document.createElement('div'); h.className = 'hs-day';h.dataset.day=dayKey; h.textContent = day; box.appendChild(h); lastDay = dayKey; }
      }
      const row = document.createElement('div');
      row.className = 'hs-row' + (it.done ? ' done' : '') + (it.kind === 'website' ? ' website-history' : '');
      row.dataset.tipUrl = it.url;
      row.dataset.dragUrl = it.url;
      row._it = it;
      row.dataset.tipHint = 'Click to play in slot ' + (activeSlot + 1) + (it.done || it.live ? '' : ' (resumes)') + ' · drag to a slot or the queue · right-click for more';
      if (it.kind === 'website') row.dataset.tipHint = 'Click to open this website · drag to a slot or the queue · right-click for more';
      row.draggable = true;
      row.innerHTML = (it.thumb ? '<img class="hs-thumb" alt="" loading="lazy">' : '<span class="hs-thumb hs-noimg">' + ((typeof deckSiteIcon === 'function' ? deckSiteIcon(it.url, it.plat, 'dk-plat') : '') || (deckPlatSvg(it.plat) || deckIcon('film'))) + '</span>') +
        '<span class="hs-main"><b></b><em></em></span>' +
        '<span class="hs-side"><span class="hs-when"></span><span class="hs-prog"></span></span>' +
        '<button type="button" class="hs-del" title="Remove from watch history">×</button>';
      if (it.thumb) { const im = row.querySelector('img'); im.src = it.thumb; im.onerror = () => im.replaceWith(document.createRange().createContextualFragment('<span class="hs-thumb hs-noimg">' + ((typeof deckSiteIcon === 'function' ? deckSiteIcon(it.url, it.plat, 'dk-plat') : '') || (deckPlatSvg(it.plat) || deckIcon('film'))) + '</span>')); }
      const rowTitle = deckHistRowTitle(it);
      row.querySelector('b').textContent = rowTitle;
      const em = row.querySelector('em');
      em.innerHTML = (typeof deckSiteIcon === 'function' ? deckSiteIcon(it.url, it.plat, 'dk-plat') : '') || deckPlatSvg(it.plat);
      const dispUrl = it.displayUrl || (/^https?:/i.test(it.url || '') && typeof deckWebsiteDisplayUrl === 'function' ? deckWebsiteDisplayUrl(it.url) : '');
      const metaBits = [it.channel, it.live ? 'live stream' : (it.dur ? fmtTime(it.dur) : '')].filter(Boolean);
      if (metaBits.length) {
        const ch = document.createElement('span');
        ch.className = 'hs-chan';
        ch.textContent = metaBits.join(' · ');
        em.appendChild(ch);
      }
      if (dispUrl && it.url) {
        const uBtn = typeof deckUrlIconEl === 'function' ? deckUrlIconEl(it.url, { cls: 'hs-url-ic', displayUrl: dispUrl }) : null;
        if (uBtn) em.appendChild(uBtn);
      }
      row.querySelector('.hs-main').insertAdjacentHTML('beforeend', it.kind === 'website' ? deckWatchDatesHtml(it).replaceAll('watched', 'visited') : deckWatchDatesHtml(it));
      row.querySelector('.hs-when').textContent = '';
      const datesText = it.kind === 'website' ? deckWatchDatesText(it).replaceAll('watched', 'visited') : deckWatchDatesText(it);
      row.title = [rowTitle, it.channel, it.url, datesText].filter(Boolean).join('\n');
      row.querySelector('.hs-prog').innerHTML = it.live ? '<span class="live-badge vid">STREAM</span>' : (it.done ? '<span class="hs-done">' + deckIcon('eye') + ' Finished</span>' : (it.pct != null ? '<span class="hs-bar"><i style="width:' + Number(it.pct) + '%"></i></span>' + Number(it.pct) + '%' : (it.max ? fmtTime(it.max) : '')));
      if (it.kind === 'website') row.querySelector('.hs-prog').textContent = 'WEBSITE';
      row.querySelector('.hs-del').setAttribute('aria-label', 'Remove ' + deckHistRowTitle(it) + ' from watch history');
      row.querySelector('.hs-del').addEventListener('click', (ev) => {
        ev.stopPropagation();
        deckWatchErase(it.url);
        try { errorLine.textContent = 'Removed from watch history.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:246', e); }
        deckHistRender();
      });
      row.addEventListener('click', (ev) => { if (ev.target && ev.target.closest && ev.target.closest('.hs-del, .hs-url-ic')) return; input.value = it.url; loadUrl(it.url, activeSlot); });
      box.appendChild(row);
    });
    const more = bd.querySelector('.hs-more');
    more.innerHTML = '';
    if (list.length > HS.shown) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'fx-modal-btn';
      b.textContent = 'Show more (' + (list.length - HS.shown) + ' left)';
      b.addEventListener('click', () => { HS.shown += 120; deckHistRender(); });
      more.appendChild(b);
    }
  }
  (function() {
    const b = document.getElementById('historySearchBtn');
    if (b) b.addEventListener('click', () => { try { document.getElementById('moreMenu').classList.remove('open'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:264', e); } deckHistOpen(); });
  })();
  try {
    deckPaletteExtra.push({ label: 'Watch history: search everything you watched…', run: () => deckHistOpen(), icon: 'history', hay: 'history search watched past filter date platform duration' });
    Object.assign(window.__deck25, {
      history: (f) => { Object.assign(HS, f || {}); return deckHistFilter(deckHistItems()).map(x => ({ url: x.url, title: x.title, plat: x.plat, dur: x.dur, last: x.last, done: x.done, live: x.live })); },
      historyOpen: (f) => { Object.assign(HS, f || {}); deckHistOpen(); return document.querySelectorAll('#histSearchModal .hs-row').length; },
      historyRemove: (url) => { deckWatchErase(url); deckHistRender(); return deckHistItems().length; },
      historyClearFiltered: () => { const list = deckHistFilter(deckHistItems()); deckWatchErase(list.map(x => x.url)); deckHistRender(); return deckHistItems().length; },
      historyClearAll: () => { deckWatchClearAll(); deckHistRender(); return deckHistItems().length; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('48-history-search:275', e); }
