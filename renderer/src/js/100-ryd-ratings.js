  // ═══ YouTube like / dislike ratings (Return YouTube Dislike data) ═══
  // Likes are exact from the watch page when known (RYD only estimates
  // likes); dislikes come from RYD's free public API, no key. Entries refresh
  // every 6 hours (500-entry cache), so on-screen ratings stay current.
  // Paints compact counts plus a like-ratio bar on YouTube thumbnails and
  // rows: VOD browser cards, Up Next rows, hover media cards. Videos with no
  // rating data at all (0 likes and 0 dislikes) show nothing — never a
  // meaningless 50/50 bar. Toggle: Settings → Library → ratings.
  const RYD_KEY = 'deck_ryd_v1';
  const RYD_TTL = 6 * 3600 * 1000;
  function rydOn() { try { return (typeof deckPrefGet === 'function' ? deckPrefGet('deck_ratings') : localStorage.getItem('deck_ratings')) !== '0'; } catch (e) { return true; } }
  function rydAll() { try { const m = deckJsonCacheGet(RYD_KEY, (raw) => { try { return JSON.parse(raw || '{}') || {}; } catch (e) { return {}; } }); return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; } }
  let rydSaveTimer = 0, rydSavePending = null;
  function rydSaveNow(m) {
    try {
      const ks = Object.keys(m);
      if (ks.length > 500) ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)).slice(0, ks.length - 500).forEach(k => delete m[k]);
      localStorage.setItem(RYD_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:18', e); }
  }
  function rydSave(m) {
    rydSavePending = m;
    if (rydSaveTimer) return;
    rydSaveTimer = setTimeout(() => {
      rydSaveTimer = 0;
      const cur = rydSavePending; rydSavePending = null;
      if (cur) rydSaveNow(cur);
    }, 1500);
  }
  window.addEventListener('pagehide', () => {
    if (rydSaveTimer) { clearTimeout(rydSaveTimer); rydSaveTimer = 0; }
    if (rydSavePending) { const cur = rydSavePending; rydSavePending = null; rydSaveNow(cur); }
  });
  // A YouTube video id for this URL, else '' (channels / lives / others skip).
  function rydVidOf(url) {
    try {
      const p = parseUrl(String(url || ''));
      if (p && p.kind === 'youtube' && p.id) return p.id;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:25', e); }
    return '';
  }
  function rydCached(vid) {
    try {
      const m = rydAll();
      const e = m[vid];
      if (e && typeof e.likes === 'number' && Date.now() - (e.ts || 0) < RYD_TTL) return e;
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:33', err); }
    return null;
  }
  const rydInflight = {};
  async function rydFetchVid(vid) {
    try {
      if (!vid || !rydOn()) return null;
      const hit = rydCached(vid);
      if (hit) return hit;
      if (rydInflight[vid]) return rydInflight[vid];
      if (!window.deck || !window.deck.fetchJson) return null;
      rydInflight[vid] = (async () => {
        try {
          const r = await window.deck.fetchJson('https://returnyoutubedislikeapi.com/votes?videoId=' + encodeURIComponent(vid));
          const d = r && r.data;
          if (!d || d.deleted || typeof d.likes !== 'number' || typeof d.dislikes !== 'number') return null;
          const e = { likes: d.likes, dislikes: d.dislikes, rating: +d.rating || 0, ts: Date.now() };
          const m = rydAll();
          m[vid] = e;
          rydSave(m);
          return e;
        } catch (err) { return null; }
        finally { try { delete rydInflight[vid]; } catch (err2) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:55', err2); } }
      })();
      return rydInflight[vid];
    } catch (e) { return null; }
  }
  function rydNum(n) {
    try { if (typeof deckCompactViewers === 'function') return deckCompactViewers(n); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:61', e); }
    try { if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'; if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K'; return String(n); } catch (err) { return ''; }
  }
  // Inline counts placeholder (painted when data lands).
  function rydTag(url) {
    const vid = rydVidOf(url);
    if (!vid || !rydOn()) return '';
    return '<span class="ryd" data-ryd="' + vid + '"></span>';
  }
  // Thumbnail overlay bar placeholder (extension-style like ratio).
  function rydBar(url) {
    const vid = rydVidOf(url);
    if (!vid || !rydOn()) return '';
    return '<span class="ryd-bar" data-rydbar="' + vid + '" style="display:none"><i></i></span>';
  }
  function rydDrop(el) {
    try {
      const prev = el.previousSibling;
      if (prev && prev.nodeType === 3 && /^\s*·?\s*$/.test(prev.textContent || '')) prev.remove();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:80', e); }
    try { el.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:81', e); }
  }
  function rydPaintOne(el) {
    try {
      const vid = el.getAttribute('data-ryd') || el.getAttribute('data-rydbar');
      if (!vid) return;
      const e = rydCached(vid);
      if (!e) {
        rydFetchVid(vid).then((got) => {
          try {
            if (got && el.isConnected && (el.getAttribute('data-ryd') || el.getAttribute('data-rydbar')) === vid) rydPaintOne(el);
            else if (!got && el.isConnected && el.classList.contains('ryd')) rydDrop(el);
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:93', err); }
        });
        return;
      }
      // Exact YouTube like count wins over the estimate when we have it.
      let likes = e.likes, dislikes = e.dislikes;
      try {
        const vi = (typeof deckVinfoGet === 'function') ? deckVinfoGet('https://www.youtube.com/watch?v=' + vid) : {};
        if (vi && isFinite(+vi.likes) && +vi.likes >= 0) likes = Math.floor(+vi.likes);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:102', err); }
      // No rating data at all: show nothing (never a 50/50 bar).
      if ((!likes && !dislikes)) {
        if (el.hasAttribute('data-rydbar')) el.style.display = 'none';
        else rydDrop(el);
        return;
      }
      if (el.hasAttribute('data-rydbar')) {
        const total = (likes || 0) + (dislikes || 0);
        const pct = total > 0 ? Math.max(0, Math.min(100, likes / total * 100)) : 50;
        const bar = el.querySelector('i');
        if (bar) bar.style.width = pct.toFixed(1) + '%';
        el.style.display = '';
        el.title = rydNum(likes) + ' likes · ' + rydNum(dislikes) + ' dislikes';
      } else {
        el.textContent = '▲ ' + rydNum(likes) + ' · ▼ ' + rydNum(dislikes);
        el.title = Number(likes).toLocaleString() + ' likes · ' + Number(dislikes).toLocaleString() + ' dislikes (Return YouTube Dislike)';
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:120', err); }
  }
  function rydPaint(root) {
    try {
      if (!rydOn()) return;
      (root || document).querySelectorAll('[data-ryd],[data-rydbar]').forEach(rydPaintOne);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:126', e); }
  }
  // VOD browser cards: bar on the thumbnail + counts in the meta line.
  function rydCard(card, url) {
    try {
      if (!rydOn() || !rydVidOf(url)) return;
      const th = card.querySelector('.vb-thumb');
      if (th && !th.querySelector('[data-rydbar]')) th.insertAdjacentHTML('beforeend', rydBar(url));
      const sub = card.querySelector('.vod-sub');
      if (sub && !sub.querySelector('[data-ryd]')) {
        const s = document.createElement('span');
        s.className = 'ryd';
        s.setAttribute('data-ryd', rydVidOf(url));
        // The separator rides inside the (nowrap) counts, so a wrapped line
        // never ends on a dangling "·".
        if (sub.textContent.trim()) { s.classList.add('ryd-sep'); sub.appendChild(document.createTextNode(' ')); }
        sub.appendChild(s);
      }
      rydPaint(card);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:145', e); }
  }
  // Settings wiring (Library & recommendations section).
  function rydSyncSettings() {
    try { const cb = document.getElementById('setRatings'); if (cb) cb.checked = rydOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:149', e); }
  }
  function rydSaveSettings() {
    try { const cb = document.getElementById('setRatings'); if (cb) localStorage.setItem('deck_ratings', cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:152', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(rydSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, rydSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:159', e); }
  deckEvery(30000, () => { try { rydPaint(document); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:160', e); } });
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'YouTube ratings (likes/dislikes): on / off', run: () => { const on = !rydOn(); try { localStorage.setItem('deck_ratings', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:164', e); } try { rydSyncSettings(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:164', err); } errorLine.textContent = 'Like / dislike ratings ' + (on ? 'on.' : 'off.'); }, hay: 'ratings likes dislikes return youtube dislike' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:166', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      ratings: (v) => { if (v !== undefined) { try { localStorage.setItem('deck_ratings', v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:170', e); } } return rydOn(); },
      ratingFor: (url) => rydFetchVid(rydVidOf(url)),
      ratingPaint: (root) => { rydPaint(root); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-ryd-ratings:174', e); }
