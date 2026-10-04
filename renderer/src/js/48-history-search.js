  // ——— Watch history: search everything you watched ———
  // Every video, VOD and stream from the watch log (plus live streams from
  // Continue watching), searchable by title / channel, filtered by date,
  // platform, length and finished / in progress, sorted as you like.
  // Click a row to play (resumes where you stopped); right-click for more.
  const HS = { q: '', date: 'all', from: '', to: '', plat: 'all', dur: 'any', status: 'any', sort: 'recent', shown: 60 };
  function deckHistItems() {
    const out = [];
    const seen = {};
    let log = {};
    try { log = deckWatchLoad(); } catch (e) {}
    Object.keys(log).forEach((k) => {
      const e = log[k];
      if (!e) return;
      const url = /^yt:/.test(k) ? 'https://www.youtube.com/watch?v=' + k.slice(3) : k;
      if (!/^https?:|^file:/i.test(url)) return;
      const v = (function() { try { return deckVinfoGet(url); } catch (err) { return {}; } })();
      let w = null;
      try { w = deckWatchInfo(url); } catch (err) {}
      const kind = (function() { try { return (parseUrl(url) || {}).kind || ''; } catch (err) { return ''; } })();
      const live = kind === 'twitch' || kind === 'kick' || (kind === 'youtube-channel');
      seen[url] = 1;
      out.push({
        url, kind, live, plat: deckPlatOf(url) || (/^file:/i.test(url) ? 'file' : 'other'),
        title: v.title || e.label || url, channel: v.channel || '',
        notes: (function() { try { return getNote(url) || ''; } catch (err) { return ''; } })(),
        first: e.first || e.last || 0, last: e.last || e.first || 0,
        dur: e.dur || v.durSec || 0, max: e.max || 0,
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
    } catch (e) {}
    return out;
  }
  function deckHistRowTitle(it) {
    try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(it.url, it.title || it.url); } catch (e) {}
    return it.title;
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
        '<div class="hs-head"><h3>' + deckIcon('history') + ' Watch history</h3><span class="hs-count"></span><button type="button" class="hs-close" title="Close (Esc)">' + deckIcon('x') + '</button></div>' +
        '<div class="hs-filters">' +
          '<label class="hs-q">' + deckIcon('search') + '<input type="search" id="hsQ" placeholder="Search titles, channels…" autocomplete="off" spellcheck="false"></label>' +
          '<select id="hsDate" title="When you watched it"><option value="all">Any time</option><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="1y">Last year</option><option value="custom">Between dates…</option></select>' +
          '<span class="hs-range" hidden><input type="date" id="hsFrom" title="From"><span>–</span><input type="date" id="hsTo" title="To"></span>' +
          '<select id="hsPlat" title="Platform"><option value="all">All platforms</option><option value="youtube">YouTube</option><option value="twitch">Twitch</option><option value="kick">Kick</option><option value="file">Files</option><option value="other">Other</option></select>' +
          '<select id="hsDur" title="Length"><option value="any">Any length</option><option value="short">Under 10 min</option><option value="mid">10 min – 1 h</option><option value="long">Over 1 h</option><option value="live">Live streams</option></select>' +
          '<select id="hsStatus" title="Progress"><option value="any">Watched or not</option><option value="done">Finished</option><option value="partial">In progress</option></select>' +
          '<select id="hsSort" title="Sort"><option value="recent">Most recent</option><option value="oldest">Oldest</option><option value="longest">Longest</option><option value="most">Most watched</option><option value="title">Title A–Z</option></select>' +
        '</div><div class="hs-list"></div><div class="hs-more"></div></div>';
      document.body.appendChild(bd);
      const $ = (s) => bd.querySelector(s);
      bd.addEventListener('click', (e) => { if (e.target === bd) bd.classList.remove('open'); });
      $('.hs-close').addEventListener('click', () => bd.classList.remove('open'));
      let t = 0;
      $('#hsQ').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { HS.q = e.target.value; HS.shown = 60; deckHistRender(); }, 150); });
      [['#hsDate', 'date'], ['#hsPlat', 'plat'], ['#hsDur', 'dur'], ['#hsStatus', 'status'], ['#hsSort', 'sort'], ['#hsFrom', 'from'], ['#hsTo', 'to']].forEach(([sel, k]) => {
        $(sel).addEventListener('change', (e) => { HS[k] = e.target.value; HS.shown = 60; $('.hs-range').hidden = HS.date !== 'custom'; deckHistRender(); });
      });
    }
    bd.classList.add('open');
    deckHistRender();
    setTimeout(() => { try { bd.querySelector('#hsQ').focus(); } catch (e) {} }, 60);
  }
  function deckHistRender() {
    const bd = document.getElementById('histSearchModal');
    if (!bd) return;
    const all = deckHistItems();
    const list = deckHistFilter(all);
    const box = bd.querySelector('.hs-list');
    bd.querySelector('.hs-count').textContent = list.length + ' of ' + all.length + ' shown';
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<p class="hint hs-empty">' + (all.length ? 'Nothing matches these filters.' : 'Nothing watched yet — videos, VODs and streams you play show up here.') + '</p>';
    }
    let lastDay = '';
    list.slice(0, HS.shown).forEach((it) => {
      const day = new Date(it.last).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      if (HS.sort === 'recent' || HS.sort === 'oldest') {
        if (day !== lastDay) { const h = document.createElement('div'); h.className = 'hs-day'; h.textContent = day; box.appendChild(h); lastDay = day; }
      }
      const row = document.createElement('div');
      row.className = 'hs-row' + (it.done ? ' done' : '');
      row.dataset.tipUrl = it.url;
      row.dataset.dragUrl = it.url;
      row.dataset.tipHint = 'Click to play in slot ' + (activeSlot + 1) + (it.done || it.live ? '' : ' (resumes)') + ' · drag to a slot or the queue · right-click for more';
      row.draggable = true;
      row.innerHTML = (it.thumb ? '<img class="hs-thumb" alt="" loading="lazy">' : '<span class="hs-thumb hs-noimg">' + (deckPlatSvg(it.plat) || deckIcon('film')) + '</span>') +
        '<span class="hs-main"><b></b><em></em></span>' +
        '<span class="hs-side"><span class="hs-when"></span><span class="hs-prog"></span></span>';
      if (it.thumb) { const im = row.querySelector('img'); im.src = it.thumb; im.onerror = () => im.replaceWith(document.createRange().createContextualFragment('<span class="hs-thumb hs-noimg">' + (deckPlatSvg(it.plat) || deckIcon('film')) + '</span>')); }
      row.querySelector('b').textContent = deckHistRowTitle(it);
      const em = row.querySelector('em');
      em.innerHTML = deckPlatSvg(it.plat);
      em.appendChild(document.createTextNode([it.channel, it.live ? 'live stream' : (it.dur ? fmtTime(it.dur) : '')].filter(Boolean).join(' · ')));
      row.querySelector('.hs-when').textContent = new Date(it.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + (HS.sort === 'recent' || HS.sort === 'oldest' ? '' : ' · ' + new Date(it.last).toLocaleDateString());
      row.querySelector('.hs-prog').innerHTML = it.live ? '<span class="live-badge vid">STREAM</span>' : (it.done ? '<span class="hs-done">' + deckIcon('eye') + ' Finished</span>' : (it.pct != null ? '<span class="hs-bar"><i style="width:' + it.pct + '%"></i></span>' + it.pct + '%' : (it.max ? fmtTime(it.max) : '')));
      row.addEventListener('click', () => { input.value = it.url; loadUrl(it.url, activeSlot); bd.classList.remove('open'); });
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
    if (b) b.addEventListener('click', () => { try { document.getElementById('moreMenu').classList.remove('open'); } catch (e) {} deckHistOpen(); });
  })();
  try {
    deckPaletteExtra.push({ label: 'Watch history: search everything you watched…', run: () => deckHistOpen(), icon: 'history', hay: 'history search watched past filter date platform duration' });
    Object.assign(window.__deck25, {
      history: (f) => { Object.assign(HS, f || {}); return deckHistFilter(deckHistItems()).map(x => ({ url: x.url, title: x.title, plat: x.plat, dur: x.dur, last: x.last, done: x.done, live: x.live })); },
      historyOpen: (f) => { Object.assign(HS, f || {}); deckHistOpen(); return document.querySelectorAll('#histSearchModal .hs-row').length; }
    });
  } catch (e) {}
