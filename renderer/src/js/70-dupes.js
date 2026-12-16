  // ═══ Cross-platform duplicates ═══
  // The same stream archived in two places (Twitch VOD + YouTube upload,
  // Kick VOD + Twitch highlight): normalized titles within ±60 s duration
  // and ±3 days, on 2+ platforms. Pure grouping (tested) over library items;
  // modal groups offer either copy. Feed: favorites + watch log + queue.
  function dupNormTitle(t) {
    return String(t || '').toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\b(part|episode|ep|day|#)\s*\d+\b/gu, ' ')
      .replace(/\b(live|vod|reupload|re-upload|archive|full|highlights?)\b/gu, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function dupPlat(url) {
    try {
      const u = String(url || '');
      if (/twitch\.tv|clips\.twitch/i.test(u)) return 'twitch';
      if (/kick\.com/i.test(u)) return 'kick';
      if (/youtu\.?be|youtube\.com/i.test(u)) return 'youtube';
      if (/^file:|^local/i.test(u)) return 'file';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:20', e); }
    return 'other';
  }
  // Pure (tested): items [{url, title, dur, ts}] → groups [{key, items[]}].
  function dupGroups(items) {
    const norm = (items || []).map(it => ({
      url: it.url, title: String(it.title || it.url || ''), plat: dupPlat(it.url),
      dur: +it.dur || 0, ts: +it.ts || 0
    })).filter(x => x.url && dupNormTitle(x.title).length >= 4);
    const groups = [];
    const used = new Set();
    for (let i = 0; i < norm.length; i++) {
      if (used.has(i)) continue;
      const a = norm[i], key = dupNormTitle(a.title);
      const g = [a];
      for (let j = i + 1; j < norm.length; j++) {
        if (used.has(j)) continue;
        const b = norm[j];
        if (dupNormTitle(b.title) !== key) continue;
        if (a.dur && b.dur && Math.abs(a.dur - b.dur) > 60) continue;
        if (a.ts && b.ts && Math.abs(a.ts - b.ts) > 3 * 86400000) continue;
        g.push(b); used.add(j);
      }
      const plats = new Set(g.map(x => x.plat));
      if (g.length >= 2 && plats.size >= 2) { used.add(i); groups.push({ key, items: g }); }
    }
    return groups;
  }
  function dupFeed() {
    const out = [], seen = new Set();
    const push = (url, title, dur, ts) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      out.push({ url, title: title || url, dur: dur || 0, ts: ts || 0 });
    };
    try {
      (favorites || []).forEach(f => {
        let dur = 0;
        try { const w = deckWatchInfo(f.url); dur = (w && w.dur) || 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:58', e); }
        let meta = null;
        try { meta = (typeof metaFor === 'function' && metaFor(f.url)) || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:60', e); }
        push(f.url, f.label, dur || (meta && meta.durSec) || 0, 0);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:63', e); }
    try {
      const log = deckWatchLoad();
      Object.keys(log).forEach(k => {
        const e = log[k];
        const url = /^yt:/.test(k) ? 'https://www.youtube.com/watch?v=' + k.slice(3) : k;
        if (/^https?:|^file:/i.test(url)) push(url, e.label, e.dur, e.last);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:71', e); }
    try { (ytQueue || []).forEach(q => push(q.url, q.label, 0, 0)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:72', e); }
    return out;
  }
  function dupOpen() {
    const groups = dupGroups(dupFeed()).filter(group=>!duplicateAliasRejected(group.items.map(item=>item.url)));
    const bd = msModal('dupModal', '<h2>Cross-platform duplicates</h2><p class="hint">The same stream saved twice — a Twitch VOD and its YouTube upload, a Kick VOD and a highlight. Keep whichever copy you prefer.</p><div class="ev-list" id="dupList"></div><div class="actions"><button type="button" class="primary" id="dupClose">Close</button></div>', 'ms-modal');
    bd.querySelector('#dupList').innerHTML = groups.length ? groups.map((g, j) =>
      '<div class="dup-group" data-j="' + j + '"><div class="dup-t"></div>' +
      g.items.map((it, k) => '<button type="button" class="dup-item" data-j="' + j + '" data-k="' + k + '"><span class="vm-tag">' + escHtml(it.plat) + '</span><span class="lp-m"></span><span class="lp-s"></span></button>').join('') + '</div>').join('')
      : '<div class="ms-empty">No cross-posts found in favorites, history and queue.</div>';
    bd.querySelectorAll('.dup-group').forEach((box, j) => {
      box.querySelector('.dup-t').textContent = groups[j].items[0].title.slice(0, 80);
      box.querySelectorAll('.dup-item').forEach((b, k) => {
        const it = groups[j].items[k];
        b.querySelector('.lp-m').textContent = String(it.title).slice(0, 60);
        b.querySelector('.lp-s').textContent = [(it.dur ? fmtTime(it.dur) : ''), (it.ts ? deckDate(new Date(it.ts)) : '')].filter(Boolean).join(' · ');
      });
    });
    bd.querySelector('#dupList')._groups = groups;
    bd.querySelector('#dupList').addEventListener('click', (e) => {
      const b = e.target.closest('.dup-item');
      if (!b) return;
      const it = bd.querySelector('#dupList')._groups[+b.dataset.j].items[+b.dataset.k];
      bd.remove();
      input.value = it.url;
      loadUrl(it.url, activeSlot);
    });
    bd.querySelector('#dupClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  // ——— Same channel saved twice (URL variants) ———
  // deckCanonUrl normalizes most variants (youtu.be↔watch, twitch case,
  // kick case), but a YouTube @handle and its channel ID canonize
  // differently — so youtube-channel entries also resolve through cached
  // video/channel info to a channel ID first. Anything still unresolvable
  // falls back to its lowercased handle. Approximation, documented in the
  // modal hint; exact-URL dupes always match.
  function dupCanonKey(f) {
    try {
      const url = f && f.url;
      if (!url) return '';
      let p = null;
      try { p = (typeof parseUrl === 'function') ? parseUrl(url) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:114', e); }
      if (p && p.kind === 'youtube-channel') {
        if (p.channelId) return 'ytch:' + p.channelId;
        try {
          const vi = (typeof deckVinfoGet === 'function' && deckVinfoGet(url)) || {};
          if (vi.channelId) return 'ytch:' + vi.channelId;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:120', e); }
        if (p.handle) return 'ytch:@' + String(p.handle).toLowerCase();
        if (p.legacy) return 'ytch:~' + String(p.legacy).toLowerCase();
      }
      if (typeof deckCanonUrl === 'function') return deckCanonUrl(url);
      return 'raw:' + String(url).trim().toLowerCase();
    } catch (e) { return ''; }
  }
  // Pure: favorites → [{ key, items: [{ fav, idx }] }] with 2+ items.
  function dupCanonGroups(list) {
    const favs = list || (typeof favorites !== 'undefined' ? favorites : []);
    const byKey = {};
    (favs || []).forEach((f, idx) => {
      if (!f || !f.url) return;
      const k = dupCanonKey(f);
      if (!k) return;
      (byKey[k] = byKey[k] || []).push({ fav: f, idx });
    });
    return Object.keys(byKey)
      .filter(k => byKey[k].length >= 2)
      .map(k => ({ key: k, items: byKey[k] }))
      .sort((a, b) => b.items.length - a.items.length || String(a.key).localeCompare(String(b.key)));
  }
  function dupCanonName(g) {
    try {
      const f = g.items[0] && g.items[0].fav;
      if (!f) return g.key;
      if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(f.url, f.label || f.url);
      return f.label || f.url;
    } catch (e) { return g.key; }
  }
  function dupCanonRemove(url) {
    try {
      if (typeof favorites === 'undefined') return 0;
      const before = favorites.length;
      favorites = favorites.filter(f => !f || f.url !== url);
      if (favorites.length === before) return 0;
      try { saveFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:157', e); }
      try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:158', e); }
      try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:159', e); }
      return 1;
    } catch (e) { return 0; }
  }
  function dupCanonOpen() {
    const groups = dupCanonGroups();
    const nDupes = groups.reduce((a, g) => a + g.items.length, 0);
    const bd = msModal('dupCanonModal',
      '<h2>Duplicate favorites</h2>' +
      '<p class="hint">' + (groups.length
        ? escHtml(groups.length + ' channel' + (groups.length === 1 ? '' : 's') + ' saved ' + nDupes + ' times in total. Same channel under different links counts too (matching is best-effort for @handle vs channel ID).')
        : 'Every favorite points to a different channel.') + '</p>' +
      '<div class="ev-list" id="dupCanonList" style="max-height:46vh;overflow:auto;"></div>' +
      '<div class="actions"><button type="button" class="primary" id="dupCanonClose">Close</button></div>', 'ms-modal');
    const paint = () => {
      const gs = dupCanonGroups();
      const box = bd.querySelector('#dupCanonList');
      if (!gs.length) { box.innerHTML = '<div class="ms-empty">No duplicates. Every favorite points to a different channel.</div>'; return; }
      box.innerHTML = '';
      gs.forEach((g) => {
        const card = document.createElement('div');
        card.className = 'dup-group';
        // Newest = explicit addedAt, else list order (push-appended).
        const age = (it) => (it.fav && typeof it.fav.addedAt === 'number') ? it.fav.addedAt : it.idx;
        const newest = g.items.slice().sort((a, b) => age(b) - age(a))[0];
        let av = '';
        try {
          const u0 = g.items[0].fav.url;
          const p0 = (typeof parseUrl === 'function') ? parseUrl(u0) : null;
          if (p0 && p0.kind === 'youtube' && p0.id) av = '<img class="mt-av" alt="" loading="lazy" src="https://i.ytimg.com/vi/' + p0.id + '/default.jpg">';
          else if (typeof deckAvatarTag === 'function') av = deckAvatarTag(u0, 22);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:190', e); }
        let plat = '';
        try { if (!deckAvHasPlat(av) && typeof deckPlatSvg === 'function') { const k = ((typeof deckPlatOf === 'function' && deckPlatOf(g.items[0].fav.url)) || ''); if (k) plat = deckPlatSvg(k); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:192', e); }
        const head = document.createElement('div');
        head.className = 'dup-ghead';
        head.innerHTML = av + plat + '<b></b><code class="lp-s"></code><em></em>';
        head.querySelector('b').textContent = dupCanonName(g);
        head.querySelector('code').textContent = g.key;
        head.querySelector('em').textContent = g.items.length + (g.items.length === 1 ? ' entry' : ' entries');
        const keep = document.createElement('button');
        keep.type = 'button'; keep.className = 'pin-btn'; keep.textContent = 'Keep newest';
        keep.title = 'Keep the most recently added entry, remove the rest';
        keep.addEventListener('click', () => {
          g.items.forEach((it) => { if (it !== newest) dupCanonRemove(it.fav.url); });
          paint();
        });
        head.appendChild(keep);
        card.appendChild(head);
        g.items.forEach((it) => {
          const row = document.createElement('div');
          row.className = 'nch-row';
          const isNewest = it === newest;
          const isLast = g.items.filter(x => (favorites || []).some(f => f && f.url === x.fav.url)).length <= 1;
          row.innerHTML = '<span class="lp-m"></span><span class="lp-s"></span>' +
            (isNewest ? '<span class="live-badge vid">NEWEST</span>' : '');
          row.querySelector('.lp-m').textContent = String(it.fav.label || it.fav.url).slice(0, 70);
          row.querySelector('.lp-s').textContent = (it.fav && typeof it.fav.addedAt === 'number')
            ? 'added ' + deckDate(new Date(it.fav.addedAt))
            : 'added — (date not recorded)';
          const rm = document.createElement('button');
          rm.type = 'button'; rm.textContent = 'Remove';
          rm.title = isLast ? 'Cannot remove the last remaining entry' : 'Remove this favorite';
          rm.disabled = !!isLast;
          rm.addEventListener('click', () => { dupCanonRemove(it.fav.url); paint(); });
          row.appendChild(rm);
          card.appendChild(row);
        });
        box.appendChild(card);
      });
    };
    paint();
    bd.querySelector('#dupCanonClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:231', e); } });
    return bd;
  }
  // ——— Favorites health: dead / banned / inactive / unreachable ———
  // One URL at a time through the main-process link-checker (key-free),
  // 4 workers, progress in the header, closing the modal aborts the run.
  // Rename auto-detect is impossible (favorites store no platform IDs), so
  // renames surface as DEAD with a manual Retarget action instead.
  const FAVH_KEY = 'deck_favhealth_v1';
  function favHealthLoad() { try { return JSON.parse(localStorage.getItem(FAVH_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function favHealthSave(m) {
    try {
      const ks = Object.keys(m);
      if (ks.length > 200) ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)).slice(0, ks.length - 200).forEach(k => delete m[k]);
      localStorage.setItem(FAVH_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:246', e); }
  }
  function favHealthPill(st) {
    const s = String(st || 'unknown');
    if (s === 'dead') return '<span class="live-badge off">DEAD</span>';
    if (s === 'private') return '<span class="live-badge off">PRIVATE</span>';
    if (s === 'inactive') return '<span class="live-badge unk">INACTIVE</span>';
    if (s === 'offline') return '<span class="live-badge unk">OFFLINE</span>';
    return '<span class="live-badge unk">UNKNOWN</span>';
  }
  function favHealthMedia(f) {
    try {
      const p = (typeof parseUrl === 'function') ? parseUrl(f.url) : null;
      if (p && p.kind === 'youtube' && p.id) return '<img class="mt-av" alt="" loading="lazy" src="https://i.ytimg.com/vi/' + p.id + '/default.jpg">';
      if (typeof deckAvatarTag === 'function') return deckAvatarTag(f.url, 22);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:261', e); }
    return '';
  }
  function favHealthPlat(f) {
    try {
      if (typeof deckPlatSvg === 'function') {
        const k = (typeof deckPlatOf === 'function' && deckPlatOf(f.url)) || '';
        if (k) return deckPlatSvg(k);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:270', e); }
    return '';
  }
  async function favHealthCheck(urls, into, onStep, isOpen) {
    let i = 0, done = 0;
    const workers = [];
    for (let w = 0; w < 4; w++) {
      workers.push((async () => {
        while (isOpen()) {
          const u = urls[i++];
          if (!u) return;
          try {
            const r = (window.deck && window.deck.linkCheck) ? await window.deck.linkCheck(u) : { status: 'unknown', reason: 'no bridge' };
            into[u] = { status: (r && r.status) || 'unknown', reason: (r && r.reason) || '', ts: Date.now() };
          } catch (e) { into[u] = { status: 'unknown', reason: 'check failed', ts: Date.now() }; }
          done++;
          try { onStep(done, urls.length); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:286', e); }
        }
      })());
    }
    await Promise.all(workers);
    return into;
  }
  async function favHealthOpen() {
    const favs = (typeof favorites !== 'undefined' ? favorites : []).filter(f => f && f.url);
    const bd = msModal('favHealthModal',
      '<h2>Favorites health</h2>' +
      '<p class="hint" id="favHealthSum">Checking…</p>' +
      '<div class="ev-list" id="favHealthList" style="max-height:46vh;overflow:auto;"></div>' +
      '<div class="actions"><span id="favHealthBulk" style="margin-right:auto"></span><button type="button" class="primary" id="favHealthClose">Close</button></div>', 'ms-modal');
    const box = bd.querySelector('#favHealthList');
    const sum = bd.querySelector('#favHealthSum');
    let open = true;
    let healthObserver = null;
    bd.querySelector('#favHealthClose').addEventListener('click', () => {
      open = false;
      if (healthObserver) healthObserver.disconnect();
      bd.remove();
    });
    try {
      healthObserver = deckBodyObserve(() => {
        if (!bd.isConnected) { open = false; healthObserver.disconnect(); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:313', e); }
    const paint = (results, doneCount, total) => {
      try {
        if (!open) return;
        const keys = Object.keys(results);
        const bad = keys.filter(u => { const s = results[u].status; return s === 'dead' || s === 'private' || s === 'inactive' || s === 'offline'; });
        const unk = keys.filter(u => results[u].status === 'unknown');
        const ok = keys.filter(u => results[u].status === 'ok');
        sum.textContent = (doneCount < total ? ('Checking ' + doneCount + '/' + total + '… ') : '') +
          bad.length + ' need attention · ' + unk.length + ' unchecked · ' + ok.length + ' healthy';
        box.innerHTML = '';
        const rows = (list) => {
          list.forEach((u) => {
            const f = favs.find(x => x.url === u) || { url: u, label: u };
            const r = results[u];
            const row = document.createElement('div');
            row.className = 'nch-row';
            row.innerHTML = '<span class="hb-media"></span><span class="lp-m"></span>';
            try { row.querySelector('.hb-media').innerHTML = (function() { const m = favHealthMedia(f); return m + (deckAvHasPlat(m) ? '' : favHealthPlat(f)); })(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:331', e); }
            const lab = row.querySelector('.lp-m');
            try {
              lab.textContent = (typeof deckFriendlyLabel === 'function' ? deckFriendlyLabel(u, f.label || u) : (f.label || u)).slice(0, 60);
            } catch (e) { lab.textContent = String(f.label || u).slice(0, 60); }
            const sub = document.createElement('span');
            sub.className = 'lp-s';
            sub.innerHTML = favHealthPill(r.status) + ' <span class="lp-sub"></span>';
            sub.querySelector('.lp-sub').textContent = r.reason || r.status;
            row.appendChild(sub);
            const mk = (t, title, fn, primary) => {
              const b = document.createElement('button');
              b.type = 'button'; if (primary) b.className = 'primary';
              b.textContent = t; b.title = title || t;
              b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(b); });
              row.appendChild(b);
              return b;
            };
            const isUnk = r.status === 'unknown';
            mk('Open', 'Verify in the browser', () => { try { deckHistOpenLink(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:350', e); } });
            if (!isUnk) {
              mk('Retarget', 'Point this favorite at a new URL', (b) => favHealthRetarget(row, f, repaint, results));
              mk('Remove', 'Remove this favorite', () => {
                try {
                  favorites = favorites.filter(x => !x || x.url !== u);
                  saveFavorites(); renderFavorites(); renderChips();
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:357', e); }
                try { delete results[u]; state.total = Math.max(0, state.total - 1); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:358', e); }
                repaint();
              });
            } else {
              mk('Retry', 'Check this one again', async (b) => {
                b.disabled = true;
                try {
                  const rr = (window.deck && window.deck.linkCheck) ? await window.deck.linkCheck(u) : null;
                  results[u] = { status: (rr && rr.status) || 'unknown', reason: (rr && rr.reason) || '', ts: Date.now() };
                  const m = favHealthLoad(); m[u] = results[u]; favHealthSave(m);
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:368', e); }
                repaint();
              });
            }
            box.appendChild(row);
          });
        };
        // Unhealthy first, then unknown (own section), healthy collapsed away.
        rows(bad);
        if (unk.length) {
          const h = document.createElement('div');
          h.className = 'menu-group-label';
          h.textContent = "Couldn't check (" + unk.length + ')';
          box.appendChild(h);
          rows(unk);
        }
        const bulk = bd.querySelector('#favHealthBulk');
        bulk.innerHTML = '';
        const deadOnly = bad.filter(u => results[u].status === 'dead');
        if (deadOnly.length && !bulk.querySelector('button')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = 'Remove all dead (' + deadOnly.length + ')';
          b.title = 'Removes DEAD only — banned, private and inactive are kept';
          b.addEventListener('click', () => {
            bulk.innerHTML = '';
            const q = document.createElement('span');
            q.textContent = 'Remove ' + deadOnly.length + ' dead favorites? Banned and inactive are kept. ';
            const yes = document.createElement('button');
            yes.type = 'button'; yes.className = 'primary'; yes.textContent = 'Remove ' + deadOnly.length;
            const no = document.createElement('button');
            no.type = 'button'; no.textContent = 'Cancel';
            yes.addEventListener('click', () => {
              try {
                const gone = {};
                deadOnly.forEach(u => { gone[u] = true; delete results[u]; });
                state.total = Math.max(0, state.total - deadOnly.length);
                favorites = favorites.filter(x => !x || !gone[x.url]);
                saveFavorites(); renderFavorites(); renderChips();
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:407', e); }
              repaint();
            });
            no.addEventListener('click', () => paint(results, doneCount, total));
            bulk.appendChild(q); bulk.appendChild(yes); bulk.appendChild(no);
          });
          bulk.appendChild(b);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:415', e); }
    };
    // Cached results paint instantly; the sweep refreshes them in place.
    const cached = favHealthLoad();
    const results = {};
    const urls = favs.map(f => f.url);
    const state = { total: favs.length };
    urls.forEach((u) => { if (cached[u]) results[u] = cached[u]; });
    const repaint = () => paint(results, state.total, state.total);
    paint(results, Object.keys(results).length, state.total);
    await favHealthCheck(urls, results, (d, t) => paint(results, d, t), () => open);
    if (!open) return bd;
    const m = favHealthLoad();
    Object.keys(results).forEach((u) => { m[u] = results[u]; });
    favHealthSave(m);
    repaint();
    return bd;
  }
  function favHealthRetarget(row, f, repaint, results) {
    results = results || {};   // the dialog's live results map (repaint reads it)
    try {
      let box = row.querySelector('.fav-retarget');
      if (box) { box.remove(); return; }
      box = document.createElement('div');
      box.className = 'fav-retarget';
      box.innerHTML = '<input type="text" placeholder="Paste new channel URL" style="flex:1;min-width:140px">' +
        '<span class="lp-s"></span><button type="button">Save</button><button type="button">Cancel</button>';
      const inp = box.querySelector('input'), msg = box.querySelector('.lp-s');
      const btns = box.querySelectorAll('button');
      btns[1].addEventListener('click', () => { try { box.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:444', e); } });
      btns[0].disabled = true;
      const check = async () => {
        const v = inp.value.trim();
        btns[0].disabled = true;
        if (!v) { msg.textContent = ''; return; }
        msg.textContent = 'Resolving…';
        try {
          const r = (window.deck && window.deck.linkCheck) ? await window.deck.linkCheck(v) : null;
          if (r && (r.status === 'ok' || r.status === 'inactive')) {
            msg.textContent = '✓ ' + (r.status === 'ok' ? 'reachable' : 'reachable (inactive)');
            btns[0].disabled = false;
          } else msg.textContent = '× ' + ((r && (r.reason || r.status)) || 'unreachable');
        } catch (e) { msg.textContent = '× check failed'; }
      };
      let t = 0;
      inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(check, 400); });
      btns[0].addEventListener('click', () => {
        const v = inp.value.trim();
        if (!v || btns[0].disabled) return;
        (async () => {
          try {
            const it = favorites.find(x => x && x.url === f.url);
            if (it) {
              it.url = v;
              try { if (typeof deckFriendlyLabel === 'function') it.label = deckFriendlyLabel(v, it.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:469', e); }
              saveFavorites(); renderFavorites(); renderChips();
            }
            try {
              delete results[f.url];
              const rr = (window.deck && window.deck.linkCheck) ? await window.deck.linkCheck(v) : null;
              results[v] = { status: (rr && rr.status) || 'unknown', reason: (rr && rr.reason) || '', ts: Date.now() };
              const m = favHealthLoad(); delete m[f.url]; m[v] = results[v]; favHealthSave(m);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:477', e); }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:478', e); }
          try { box.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:479', e); }
          try { repaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:480', e); }
        })();
      });
      row.appendChild(box);
      setTimeout(() => { try { inp.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:484', e); } }, 60);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:485', e); }
  }
  (function() {
    try {
      deckPaletteExtra.push({ label: 'Favorites health: dead, banned and silent channels…', run: () => favHealthOpen(), hay: 'favorites health dead banned inactive check links' });
      deckPaletteExtra.push({ label: 'Smart favorites: channels you watch but haven\'t pinned…', run: () => smartFavOpen(), hay: 'smart favorites suggest watched channels radar pin' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:491', e); }
  })();
  // ——— Smart favorites: channels you watch but haven't pinned ———
  // Source of truth is the remembered-channels store (platform/id/secs/last).
  // Suggested = watched >= threshold and not a favorite and not dismissed.
  // Radar = watched at least a minute but below threshold: keep an eye on
  // them, they graduate to Suggested once you watch more.
  const SMART_KEY = 'deck_smartfav_v1';
  function smartFavPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(SMART_KEY) || '{}') || {};
      return { minMin: (p.minMin >= 2 && p.minMin <= 120) ? p.minMin : 10, dismissed: (p.dismissed && typeof p.dismissed === 'object') ? p.dismissed : {} };
    } catch (e) { return { minMin: 10, dismissed: {} }; }
  }
  function smartFavSave(p) {
    try {
      const ks = Object.keys(p.dismissed || {});
      if (ks.length > 200) ks.sort().slice(0, ks.length - 200).forEach(k => delete p.dismissed[k]);
      localStorage.setItem(SMART_KEY, JSON.stringify({ minMin: p.minMin, dismissed: p.dismissed || {} }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:510', e); }
  }
  function smartFavSecs(s) {
    s = Math.max(0, Math.round(+s || 0));
    if (s < 60) return s + 's watched';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm watched';
    const h = Math.floor(m / 60);
    return h + 'h ' + (m % 60) + 'm watched';
  }
  function smartFavAgo(ts) {
    try { if (typeof deckAgo === 'function' && ts) return 'last ' + deckAgo(ts); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:521', e); }
    return '';
  }
  function smartFavChanUrl(e) {
    try {
      if (e.platform === 'twitch') return 'https://www.twitch.tv/' + e.id;
      if (e.platform === 'kick') return 'https://kick.com/' + e.id;
      if (e.platform === 'youtube') {
        if (/^UC[A-Za-z0-9_-]{20,}$/.test(e.id)) return 'https://www.youtube.com/channel/' + e.id;
        if (/^@/.test(e.id)) return 'https://www.youtube.com/' + e.id;
        return 'https://www.youtube.com/channel/' + e.id;
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:533', err); }
    return '';
  }
  function smartFavIsFaved(e) {
    try {
      const url = smartFavChanUrl(e);
      if (url && typeof deckFindFavorite === 'function' && deckFindFavorite(url)) return true;
      // Match on platform+id directly: favorites resolve through vbFromUrl,
      // plus cached video/channel info for @handle vs channel-ID splits.
      const favs = (typeof favorites !== 'undefined' ? favorites : []);
      for (let i = 0; i < favs.length; i++) {
        const f = favs[i];
        if (!f || !f.url) continue;
        try {
          if (typeof dupCanonKey === 'function') {
            const fk = dupCanonKey(f);
            if (e.platform === 'twitch' && fk === 'tw:' + String(e.id).toLowerCase()) return true;
            if (e.platform === 'kick' && fk === 'kick:' + String(e.id).toLowerCase()) return true;
            if (e.platform === 'youtube' && typeof fk === 'string' && fk.indexOf('ytch:') === 0) {
              const want = String(e.id).toLowerCase();
              if (fk === 'ytch:' + want || fk === 'ytch:@' + want.replace(/^@/, '')) return true;
              if (/^UC/i.test(e.id || '')) {
                try {
                  const vi = (typeof deckVinfoGet === 'function' && deckVinfoGet(f.url)) || {};
                  if (vi.channelId && String(vi.channelId).toLowerCase() === want) return true;
                } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:558', err); }
              }
            }
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:562', err); }
        try {
          if (typeof vbFromUrl === 'function') {
            const c = vbFromUrl(f.url);
            if (c && c.platform === e.platform && String(c.channel || '').toLowerCase() === String(e.id || '').toLowerCase()) return true;
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:568', err); }
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:570', err); }
    return false;
  }
  // Pure-ish (tested through the hook): { suggested, radar } over the store.
  function smartFavCandidates(minMin) {
    const prefs = smartFavPrefs();
    const th = (minMin != null ? minMin : prefs.minMin) * 60;
    let m = {};
    try { m = (typeof deckViewedChannels === 'function') ? deckViewedChannels() : {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:578', e); }
    const suggested = [], radar = [];
    Object.keys(m || {}).forEach((k) => {
      const e = m[k] || {};
      if (!e.platform || !e.id || !(e.secs >= 60)) return;
      if (prefs.dismissed && prefs.dismissed[k]) return;
      if (smartFavIsFaved(e)) return;
      const item = { key: k, platform: e.platform, id: e.id, name: e.name || e.id, secs: e.secs || 0, last: e.last || 0 };
      ((e.secs >= th) ? suggested : radar).push(item);
    });
    const byStrong = (a, b) => (b.secs - a.secs) || ((b.last || 0) - (a.last || 0));
    suggested.sort(byStrong);
    radar.sort(byStrong);
    return { suggested: suggested.slice(0, 30), radar: radar.slice(0, 30) };
  }
  function smartFavAdd(key) {
    try {
      const m = (typeof deckViewedChannels === 'function') ? deckViewedChannels() : {};
      const e = m[key];
      if (!e) return 0;
      const url = smartFavChanUrl(e);
      if (!url) return 0;
      if (typeof deckFindFavorite === 'function' && deckFindFavorite(url)) return 0;
      let label = e.name || e.id;
      try { if (typeof deckFriendlyLabel === 'function') label = deckFriendlyLabel(url, (e.platform === 'youtube' ? 'YouTube · ' : e.platform === 'twitch' ? 'Twitch · ' : 'Kick · ') + label); } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:602', err); }
      favorites.push({ url, label, kind: e.platform === 'youtube' ? 'youtube-channel' : e.platform });
      try { saveFavorites(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:604', err); }
      try { renderFavorites(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:605', err); }
      try { renderChips(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('70-dupes:606', err); }
      return 1;
    } catch (e) { return 0; }
  }
  function smartFavDismiss(key) {
    try {
      const p = smartFavPrefs();
      p.dismissed[key] = 1;
      smartFavSave(p);
      return 1;
    } catch (e) { return 0; }
  }
  function smartFavOpen() {
    const prefs = smartFavPrefs();
    const bd = msModal('smartFavModal',
      '<h2>Smart favorites</h2>' +
      '<p class="hint">Channels you actually watch but haven\'t pinned. Add them, or dismiss the ones you never want suggested.</p>' +
      '<div class="sf-bar"><label>Suggest after <select id="smartFavTh">' +
      [2, 5, 10, 20, 30].map(m => '<option value="' + m + '"' + (prefs.minMin === m ? ' selected' : '') + '>' + m + ' min</option>').join('') +
      '</select> watched</label><span class="lp-s" id="smartFavCount"></span></div>' +
      '<div class="menu-group-label">Suggested</div>' +
      '<div class="ev-list" id="smartFavList" style="max-height:30vh;overflow:auto;"></div>' +
      '<div class="menu-group-label">On your radar</div>' +
      '<p class="hint" id="smartFavRadarHint">Watched a little, but not enough yet — they graduate to Suggested once you watch more.</p>' +
      '<div class="ev-list" id="smartFavRadar" style="max-height:22vh;overflow:auto;"></div>' +
      '<div class="actions"><button type="button" class="primary" id="smartFavClose">Close</button></div>', 'ms-modal');
    const paint = () => {
      const p = smartFavPrefs();
      const { suggested, radar } = smartFavCandidates(p.minMin);
      const cnt = bd.querySelector('#smartFavCount');
      try { cnt.textContent = suggested.length + ' suggested · ' + radar.length + ' on radar'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:636', e); }
      const row = (it) => {
        const el = document.createElement('div');
        el.className = 'nch-row';
        el.innerHTML = '<span class="hb-media"></span><span class="lp-m"></span><span class="lp-s"></span>';
        try {
          let plat = '';
          if (typeof deckPlatSvg === 'function') plat = deckPlatSvg(it.platform) || '';
          el.querySelector('.hb-media').innerHTML = plat;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:645', e); }
        try { el.querySelector('.lp-m').textContent = String(it.name || it.id).slice(0, 60); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:646', e); }
        try { el.querySelector('.lp-s').textContent = smartFavSecs(it.secs) + (it.last ? ' · ' + smartFavAgo(it.last) : ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:647', e); }
        const add = document.createElement('button');
        add.type = 'button'; add.className = 'primary'; add.textContent = 'Add ★';
        add.title = 'Pin ' + (it.name || it.id) + ' to favorites';
        add.addEventListener('click', (ev) => { ev.stopPropagation(); smartFavAdd(it.key); paint(); });
        const no = document.createElement('button');
        no.type = 'button'; no.textContent = 'Dismiss';
        no.title = 'Never suggest this channel again';
        no.addEventListener('click', (ev) => { ev.stopPropagation(); smartFavDismiss(it.key); paint(); });
        el.appendChild(add); el.appendChild(no);
        try {
          el.style.cursor = 'pointer';
          el.title = 'Open channel in the browser';
          el.addEventListener('click', () => { try { deckHistOpenLink(smartFavChanUrl(it)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:660', e); } });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:661', e); }
        return el;
      };
      const list = bd.querySelector('#smartFavList');
      list.innerHTML = '';
      if (!suggested.length) list.innerHTML = '<div class="ms-empty">Nothing over the threshold yet. Lower it, or keep watching.</div>';
      else suggested.forEach(it => list.appendChild(row(it)));
      const rr = bd.querySelector('#smartFavRadar');
      rr.innerHTML = '';
      if (!radar.length) rr.innerHTML = '<div class="ms-empty">Radar clear — every watched channel is either suggested or pinned.</div>';
      else radar.forEach(it => rr.appendChild(row(it)));
    };
    try {
      bd.querySelector('#smartFavTh').addEventListener('change', (ev) => {
        const p = smartFavPrefs();
        const v = parseInt(ev.target.value, 10);
        p.minMin = [2, 5, 10, 20, 30].includes(v) ? v : 10;
        smartFavSave(p);
        paint();
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:681', e); }
    bd.querySelector('#smartFavClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:682', e); } });
    paint();
    return bd;
  }
  try {
    Object.assign(window.__deck25, {
      dupCanonGroups: () => dupCanonGroups().map(g => ({ key: g.key, urls: g.items.map(x => x.fav.url) })),
      dupCanonOpen: () => { dupCanonOpen(); return true; },
      dupCanonRemove: (url) => dupCanonRemove(url),
      favHealthOpen: () => { favHealthOpen(); return true; },
      favHealthCheck: (urls) => favHealthCheck(urls, {}, () => {}, () => true),
      smartFavOpen: () => { smartFavOpen(); return true; },
      smartFavCandidates: (minMin) => smartFavCandidates(minMin),
      smartFavAdd: (key) => smartFavAdd(key),
      smartFavDismiss: (key) => smartFavDismiss(key),
      smartFavThreshold: (v) => {
        const p = smartFavPrefs();
        if (v == null) return p.minMin;
        const n = parseInt(v, 10);
        p.minMin = [2, 5, 10, 20, 30].includes(n) ? n : 10;
        smartFavSave(p);
        return p.minMin;
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:706', e); }
  try {
    Object.assign(window.__deck25, {
      dupNorm: (t) => dupNormTitle(t), dupGroups: (items) => dupGroups(items),
      dupFeed: () => dupFeed().length, dupOpen: () => { dupOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('70-dupes:712', e); }
