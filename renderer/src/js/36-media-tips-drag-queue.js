  // ——— Media info: one card-style tooltip for every video / channel ———
  // Elements carrying data-tip-url (queue rows, Continue / Watch Later cards,
  // Up Next rows, VOD cards, recent + favorite chips) hover as a card:
  // thumbnail, full title, channel (avatar + name), upload date, length and
  // your history — how much you watched, where you stopped, what is left,
  // when. data-tip-hint adds the element's action line ("Click to resume…").
  // YouTube details come from what Deck already saw (Up Next / search / feeds)
  // and, when something is missing, one watch-page read per video (cached).
  const VINFO_KEY = 'deck_vinfo_v1';
  let deckVinfo = {};
  try { deckVinfo = JSON.parse(localStorage.getItem(VINFO_KEY) || '{}') || {}; } catch (e) { deckVinfo = {}; }
  let deckVinfoSaveT = 0;
  function deckVinfoSave() {
    clearTimeout(deckVinfoSaveT);
    deckVinfoSaveT = setTimeout(() => {
      try {
        const ks = Object.keys(deckVinfo);
        if (ks.length > 800) ks.sort((a, b) => (deckVinfo[a].ts || 0) - (deckVinfo[b].ts || 0)).slice(0, ks.length - 800).forEach(k => delete deckVinfo[k]);
        localStorage.setItem(VINFO_KEY, JSON.stringify(deckVinfo));
      } catch (e) {}
    }, 800);
  }
  function deckVinfoKey(url) {
    try { const p = parseUrl(String(url || '')); if (p && p.kind === 'youtube' && p.id) return 'yt:' + p.id; } catch (e) {}
    try { return deckCanonUrl(url); } catch (e) { return String(url || ''); }
  }
  function deckVinfoSet(url, patch) {
    const k = deckVinfoKey(url);
    if (!k) return;
    const cur = deckVinfo[k] || {};
    let changed = false;
    Object.keys(patch || {}).forEach(f => {
      const v = patch[f];
      if (v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return;
      if (cur[f] !== v) { cur[f] = v; changed = true; }
    });
    if (changed) { cur.ts = Date.now(); deckVinfo[k] = cur; deckVinfoSave(); }
    if (changed && cur.title) { try { if (typeof updateSlotPicker === 'function') updateSlotPicker(); } catch (e) {} }
  }
  // Everything known about a URL, merged from Deck's caches.
  function deckVinfoGet(url) {
    const out = Object.assign({}, deckVinfo[deckVinfoKey(url)] || {});
    try {
      const m = metaFor(url);
      if (m) { if (!out.durSec && m.durSec) out.durSec = m.durSec; if (!out.pubMs && m.dateMs) out.pubMs = m.dateMs; }
    } catch (e) {}
    try {
      const p = parseUrl(String(url || ''));
      if (!out.title && p && p.kind === 'youtube' && p.id && titleCache[p.id]) out.title = titleCache[p.id];
    } catch (e) {}
    return out;
  }
  // Up Next / search rows: title, channel, "3 days ago", "18:13".
  function deckVinfoSeed(it) {
    try {
      if (!it || !it.url) return;
      const ch = String(it.channel || '').trim() || (/^(Same channel|YouTube)\b/.test(String(it.sub || '')) ? '' : String(it.sub || '').replace(/^Upcoming · /, '').replace(/ · LIVE$/, '').trim());
      deckVinfoSet(it.url, { title: it.title, channel: ch, pubText: it.ago, pubMs: it.pubMs, durSec: deckDurSec(it.len), thumb: it.thumb,
        views: it.watching ? null : it.views, viewsAt: it.views != null && !it.watching ? Date.now() : null,
        pastLive: it.pastLive ? 1 : null, channelId: it.channelId || null });
    } catch (e) {}
  }
  function deckDurSec(txt) {
    const m = String(txt || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    return m ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
  }
  // Missing YouTube details: read the watch page once per video per session.
  const deckVinfoInflight = {};
  function deckVinfoFetch(url) {
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) {}
    if (!p || p.kind !== 'youtube' || !p.id || !window.deck || !window.deck.fetchText) return null;
    const v = deckVinfoGet(url);
    if (v.title && v.channel && v.channelId && v.pubMs && v.durSec && v.views != null && Date.now() - (v.viewsAt || 0) < 86400000) return null;
    if (deckVinfoInflight[p.id]) return deckVinfoInflight[p.id];
    // Dropped from the map on settle: a hung/failed read must never pin
    // every later caller behind the same dead promise all session.
    const done = () => { try { if (deckVinfoInflight[p.id] === pr) delete deckVinfoInflight[p.id]; } catch (e) {} };
    const pr = (async () => {
      try {
        const r = await window.deck.fetchText('https://www.youtube.com/watch?v=' + encodeURIComponent(p.id));
        let t = r && (r.text || r);
        if (typeof t !== 'string') return;
        const str = (re) => { const m = t.match(re); if (!m) return ''; try { return JSON.parse('"' + m[1] + '"'); } catch (e) { return m[1]; } };
        const pub = str(/"(?:publishDate|uploadDate)"\s*:\s*"([^"]+)"/);
        const len = str(/"lengthSeconds"\s*:\s*"(\d+)"/);
        const vd = t.indexOf('"videoDetails"');
        const vdt = vd >= 0 ? t.slice(vd, vd + 6000) : '';
        const title = (vdt.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1];
        const owner = str(/"ownerChannelName"\s*:\s*"((?:[^"\\]|\\.)*)"/) || ((vdt.match(/"author"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1] || '');
        let ttl = '';
        if (title) { try { ttl = JSON.parse('"' + title + '"'); } catch (e) { ttl = title; } }
        const pubMs = Date.parse(pub);
        const vc = (vdt.match(/"viewCount"\s*:\s*"(\d+)"/) || [])[1];
        const cid = (vdt.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/) || [])[1];
        // Exact like count from the watch page (RYD only estimates likes).
        let likes = null;
        try {
          const lm = t.match(/Like this video along with ([\d,]+)/);
          if (lm) likes = parseInt(lm[1].replace(/,/g, ''), 10);
          else {
            const sm = t.match(/"likeCount":"([\d.,]+[KMB]?)/);
            if (sm) {
              const mm = String(sm[1]).match(/([\d.,]+)\s*([KMB])?/i);
              if (mm) likes = Math.round(parseFloat(mm[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[String(mm[2] || '').toUpperCase()] || 1));
            }
          }
          if (!(likes >= 0)) likes = null;
        } catch (e) { likes = null; }
        // A finished live stream (auto-VOD) vs a regular upload.
        const pastLive = /"isLiveContent"\s*:\s*true/.test(vdt) && !/"isLiveNow"\s*:\s*true/.test(t);
        deckVinfoSet(url, { title: ttl, channel: owner, channelId: cid, pubMs: isFinite(pubMs) ? pubMs : null, durSec: len ? +len : null,
          views: vc ? +vc : null, viewsAt: vc ? Date.now() : null, pastLive: pastLive ? 1 : 0, likes });
      } catch (e) {}
    })();
    deckVinfoInflight[p.id] = pr;
    try { pr.then(done, done); } catch (e) {}
    return pr;
  }

  // Channel preview data (banner, subscribers, latest uploads) for the merged
  // hover card. Same source the old channel popup used; 5-min client cache.
  const deckChanPrevCache = new Map();
  function deckChanPrevKey(url) {
    try {
      const c = (typeof deckChannelOf === 'function') ? deckChannelOf(url) : null;
      if (!c || !c.platform || !c.channel) return null;
      return { platform: c.platform, ref: String(c.channel) };
    } catch (e) { return null; }
  }
  function deckChanPrevSync(url) {
    try {
      const k = deckChanPrevKey(url);
      if (!k) return null;
      const hit = deckChanPrevCache.get(k.platform + ':' + k.ref);
      if (hit && Date.now() - hit.at < 5 * 60000) return hit.v;
    } catch (e) {}
    return null;
  }
  async function deckChanPrev(url) {
    const hit = deckChanPrevSync(url);
    if (hit) return hit;
    const k = deckChanPrevKey(url);
    if (!k || !window.deck || !window.deck.chanPreview) return null;
    try {
      const v = await window.deck.chanPreview({ platform: k.platform, ref: k.ref });
      if (v && v.ok) {
        deckChanPrevCache.set(k.platform + ':' + k.ref, { at: Date.now(), v });
        if (deckChanPrevCache.size > 60) deckChanPrevCache.delete(deckChanPrevCache.keys().next().value);
        return v;
      }
    } catch (e) {}
    return null;
  }
  function deckDateLine(ms) {
    try {
      const d = new Date(ms);
      const days = (Date.now() - ms) / 86400000;
      const date = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
      return days < 30 ? date + ' (' + deckAgo(ms) + ')' : date;
    } catch (e) { return ''; }
  }
  // One canonical video/stream meta line, same segments and order
  // everywhere: views · date · duration. Only known segments are shown.
  function deckMetaLine(o) {
    o = o || {};
    const segs = [];
    try { if (o.views != null && isFinite(+o.views)) segs.push(deckCompactViewers(o.views) + ' views'); } catch (e) {}
    try {
      const pre = o.streamed ? 'Streamed ' : 'Uploaded ';
      if (o.dateMs) { const dl = deckDateLine(o.dateMs); if (dl) segs.push(pre + dl); }
      else if (o.dateText) segs.push(/^streamed|^uploaded/i.test(o.dateText) ? o.dateText : (pre + o.dateText));
      else if (o.agoText) segs.push(/^streamed|^uploaded/i.test(o.agoText) ? o.agoText : (pre + o.agoText));
    } catch (e) {}
    try { if (o.durSec != null && isFinite(+o.durSec) && +o.durSec > 0) segs.push(fmtTime(o.durSec)); } catch (e) {}
    return segs;
  }
  const DECK_CHANNEL_KINDS = { twitch: 1, kick: 1, 'youtube-channel': 1, rumble: 1, trovo: 1, facebook: 1 };

  function deckMediaTipHtml(url, hint) {
    const esc = (s) => escHtml(String(s == null ? '' : s));
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) {}
    const kind = (p && p.kind) || '';
    const v = deckVinfoGet(url);
    let av = '';
    try { const a = avatarCacheGet(url); if (a) av = '<img class="mt-av" alt="" src="' + esc(a) + '">'; } catch (e) {}
    let label = '';
    try { label = displayTitle({ url, label: (p && p.label) || '' }); } catch (e) {}
    const rows = [];
    if (DECK_CHANNEL_KINDS[kind]) {
      // Channel card: who, live now?, newest upload. The name you saved it
      // under wins; then the Twitch / Kick login; then YouTube's channel
      // title (a raw UC… id is never shown as the name).
      let favName = '';
      try { const fv = (favorites || []).find(x => x.url === url) || (recent || []).find(x => x.url === url); if (fv && fv.label) favName = fv.label; } catch (e) {}
      const strip = (x) => String(x || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '');
      const isId = (x) => /^UC[\w-]{10,}/.test(strip(x));
      const cands = [favName, kind === 'twitch' || kind === 'kick' ? (p && p.channel) : '', v.channel, p && p.handle ? '@' + p.handle : '', label];
      const name = strip(cands.find(x => x && !isId(x)) || cands.find(Boolean) || url);
      const platName = kind === 'youtube-channel' ? 'YouTube' : kind.charAt(0).toUpperCase() + kind.slice(1);
      let prev = null;
      try { prev = deckChanPrevSync(url); } catch (e) {}
      if (prev && prev.banner) rows.push('<img class="mt-ban" alt="" src="' + esc(prev.banner) + '">');
      rows.push('<div class="mt-chan mt-chan-big">' + av + '<span>' + esc(name) + '</span><em>' + deckPlatSvg(kind) + esc(platName) + '</em></div>');
      if (prev && prev.subs != null) {
        let subsTxt = '';
        try { subsTxt = deckCompactViewers(prev.subs) + ' ' + (prev.subsLabel || ''); } catch (e) { subsTxt = String(prev.subs); }
        rows.push('<div class="mt-line mt-subs">' + esc(subsTxt) + '</div>');
      }
      let st = '';
      try { st = liveStatus[url]; } catch (e) {}
      let lm = null;
      try { lm = liveMeta[url]; } catch (e) {}
      const isLive = st === 'on';
      if (isLive) rows.push('<div class="mt-line mt-live">🔴 LIVE' + (lm && lm.viewers != null ? ' · <span data-vv-url="' + esc(url) + '" data-vv-fmt="full">' + esc(Number(lm.viewers).toLocaleString()) + ' watching</span>' : '') + (lm && lm.game ? ' · ' + esc(lm.game) : '') + '</div>');
      else if (st === 'off') rows.push('<div class="mt-line">Offline</div>');
      // Live stream row first (when live): plays the live stream itself,
      // alongside the latest VODs — same click / drag / right-click as rows.
      let liveRow = null;
      if (isLive) {
        try {
          const pl = (prev && prev.live) || {};
          const liveUrl = pl.url || url;
          const bits = [];
          const vv = pl.viewers != null ? pl.viewers : (lm && lm.viewers);
          if (vv != null) { try { bits.push(deckCompactViewers(vv) + ' watching'); } catch (e) { bits.push(String(vv)); } }
          const gm = pl.game || (lm && lm.game);
          if (gm) bits.push(gm);
          liveRow = { url: liveUrl, title: pl.title || (name + ' — live now'), thumb: pl.thumb || '', bits: bits.join(' · ') };
        } catch (e) { liveRow = null; }
      }
      try {
        const up = deckUploads[url];
        const nv = deckUploadsNew(url);
        const plast = (prev && prev.latest && prev.latest.length) ? prev.latest.slice(0, liveRow ? 2 : 3) : null;
        const last = plast ? null : (up && up.videos && up.videos.slice().sort((a, b) => b.ts - a.ts)[0]);
        if (last) rows.push('<div class="mt-line">Latest upload: ' + esc(last.title) + ' · ' + esc(deckAgo(last.ts)) + '</div>');
        if (nv.length) rows.push('<div class="mt-line mt-new">' + nv.length + ' new (last 7 days, under 5% watched)</div>');
        if (plast || liveRow) rows.push('<div class="mt-latest">' + (liveRow ? '<div class="mt-li mt-liverow" data-drag-url="' + esc(liveRow.url || '') + '">' + (liveRow.thumb ? '<img loading="lazy" alt="" src="' + esc(liveRow.thumb) + '">' : '') + '<span><b>🔴 ' + esc(liveRow.title || 'Live now') + '</b><em>' + esc(liveRow.bits || 'Live now') + '</em></span></div>' : '') + (plast || []).map(function(v) {
          const bits = [];
          try { if (v.dur) bits.push(fmtTime(v.dur)); } catch (e) {}
          try { if (v.views != null) bits.push(deckCompactViewers(v.views) + ' views'); } catch (e) {}
          try { const ag = v.ago || (v.ts ? deckAgo(v.ts) : ''); if (ag) bits.push(ag); } catch (e) {}
          return '<div class="mt-li" data-drag-url="' + esc(v.url || '') + '">' + (v.thumb ? '<img loading="lazy" alt="" src="' + esc(v.thumb) + '">' : '') + '<span><b>' + esc(v.title || '') + '</b><em>' + esc(bits.join(', ')) + '</em></span></div>';
        }).join('') + '</div>');
      } catch (e) {}
    } else {
      let thumb = v.thumb || '';
      try { thumb = deckTipThumb(url) || thumb; } catch (e) {}
      if (thumb) {
        let bar = '';
        try { if (typeof rydBar === 'function') bar = rydBar(url); } catch (e) {}
        rows.push(bar
          ? '<span class="ryd-wrap mt-thumbwrap"><img class="mt-thumb" alt="" src="' + esc(thumb) + '">' + bar + '</span>'
          : '<img class="mt-thumb" alt="" src="' + esc(thumb) + '">');
      }
      rows.push('<div class="mt-title">' + esc(v.title || label || deckShortUrl(url)) + '</div>');
      let chan = v.channel || (p && p.channel) || '';
      const plat = deckPlatOf(url);
      if (chan || av || plat) rows.push('<div class="mt-chan">' + av + '<span>' + esc(chan || '…') + '</span>' + (plat ? '<em>' + deckPlatSvg(plat) + esc(plat === 'youtube' ? 'YouTube' : plat === 'twitch' ? 'Twitch' : 'Kick') + '</em>' : '') + '</div>');
      const meta = [];
      const streamed = kind === 'twitch-vod' || kind === 'kick-vod' || v.pastLive === 1;
      if (v.pastLive === 1 && kind === 'youtube') rows.push('<div class="mt-line mt-kind">Past live stream (auto-saved VOD)</div>');
      let dur = v.durSec || 0;
      let w = null, r = null;
      try { w = deckWatchInfo(url); } catch (e) {}
      try { r = getResume(url); } catch (e) {}
      if (!dur && w && w.dur) dur = w.dur;
      // Live now: concurrent viewers (slot stats / live checks); else total views.
      let live = null;
      try { const vs = deckViewStats[url]; if (vs && vs.live && vs.viewers != null) live = vs.viewers; } catch (e) {}
      try { if (live == null && liveStatus[url] === 'on' && liveMeta[url] && liveMeta[url].viewers != null) live = liveMeta[url].viewers; } catch (e) {}
      if (live != null) rows.push('<div class="mt-line mt-live">● LIVE · <span data-vv-url="' + esc(url) + '" data-vv-fmt="watching">' + esc(deckCompactViewers(live)) + ' watching</span></div>');
      else {
        let views = v.views;
        try { const vs = deckViewStats[url]; if (vs && !vs.live && vs.views != null) views = vs.views; } catch (e) {}
        try { if (typeof deckMetaLine === 'function') meta.push.apply(meta, deckMetaLine({ views, dateMs: v.pubMs, dateText: v.pubText, streamed, durSec: dur })); } catch (e) {}
        if (!meta.length && views != null) meta.push(deckCompactViewers(views) + ' views');
      }
      if (meta.length) rows.push('<div class="mt-line mt-facts">' + meta.map((x, i, a) => '<span>' + esc(x) + (i < a.length - 1 ? '<i class="mt-sep"> · </i>' : '') + '</span>').join('') + '</div>');
      try { if (typeof rydTag === 'function') { const tag = rydTag(url); if (tag) rows.push('<div class="mt-line">' + tag + '</div>'); } } catch (e) {}
      if (w && w.done) {
        rows.push('<div class="mt-watch done">✓ Watched to the end · ' + esc(deckAgo(w.last)) + '</div>');
      } else if (w || r) {
        const at = (r && r.t) || (w && w.max) || 0;
        const pct = dur ? Math.max(0, Math.min(100, Math.round(at / dur * 100))) : (w && w.pct);
        const bits = ['Watched ' + (pct != null ? pct + '%' : 'partly')];
        if (at >= 10) bits.push('stopped at ' + fmtTime(at));
        if (dur && at) bits.push(fmtTime(Math.max(0, dur - at)) + ' left');
        const when = (w && w.last) || (r && r.ts);
        if (when) bits.push(deckAgo(when));
        rows.push('<div class="mt-watch mt-facts">' + bits.map((x, i, a) => '<span>' + esc(x) + (i < a.length - 1 ? '<i class="mt-sep"> · </i>' : '') + '</span>').join('') + '</div>' +
          (pct != null ? '<div class="mt-bar"><i style="width:' + pct + '%"></i></div>' : ''));
        if (w && w.first && w.last && w.last - w.first > 3600000) rows.push('<div class="mt-line mt-dim">First watched ' + esc(new Date(w.first).toLocaleDateString()) + '</div>');
      } else if (kind === 'youtube' || kind === 'twitch-vod' || kind === 'kick-vod') {
        rows.push('<div class="mt-line mt-dim">Not watched yet</div>');
      }
    }
    if (hint) rows.push('<div class="mt-hint">' + esc(hint) + '</div>');
    return rows.join('');
  }

  // ——— Drag anything into the media queue ———
  // Cards and rows with data-drag-url drag their URL (thumbnails no longer
  // drag the image instead). The queue takes: library items, Up Next rows,
  // slots (what that slot is playing), links / thumbnails from a browser,
  // several links at once, and local media files.
  document.addEventListener('dragstart', (e) => {
    try {
      const el = e.target && e.target.closest ? e.target.closest('[data-drag-url]') : null;
      if (!el) return;
      const u = el.getAttribute('data-drag-url');
      if (!u) return;
      const dt = e.dataTransfer;
      try { dt.clearData(); } catch (err) {}
      dt.setData('application/x-deck-url', u);
      dt.setData('text/uri-list', u);
      dt.setData('text/plain', u);
      dt.effectAllowed = 'copyMove';
      document.body.classList.add('deck-dragging');
    } catch (err) {}
  }, true);
  const deckObserveDraggables = () => {
    try { document.querySelectorAll('[data-drag-url]:not([draggable="true"])').forEach(el => { el.draggable = true; el.querySelectorAll('img').forEach(im => { im.draggable = false; }); }); } catch (e) {}
  };

  // A dropped/entered string → media URLs Deck can play.
  function deckUrlsFromText(txt) {
    const out = [];
    String(txt || '').split(/\s+|(?=https?:\/\/)/i).forEach(s => {
      s = s.trim().replace(/^[<("']+|[>)"',]+$/g, '');
      if (!/^https?:\/\//i.test(s)) return;
      const th = s.match(/i\d?\.ytimg\.com\/(?:vi|vi_webp)\/([A-Za-z0-9_-]{11})\//);   // a YouTube thumbnail
      if (th) s = 'https://www.youtube.com/watch?v=' + th[1];
      let ok = false;
      try { ok = !!parseUrl(s); } catch (e) {}
      if (ok && out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }
  function deckSlotNowUrl(i) {
    const s = slots[i];
    if (!s) return '';
    return s.url || '';
  }
  function deckBestLabel(url, fallback) {
    const v = deckVinfoGet(url);
    let t = v.title || '';
    if (!t) { try { t = displayTitle({ url, label: fallback || '' }); } catch (e) {} }
    return t || fallback || url;
  }
  // Add one item; returns 'added' | 'dup' | 'bad'.
  function deckQueueAddItem(url, label, extra) {
    if (!url) return 'bad';
    let p = null;
    try { p = parseUrl(url); } catch (e) {}
    const local = extra && extra.blobUrl;
    if (!p && !local) return 'bad';
    try { if (!local && deckInQueue(url) >= 0) return 'dup'; } catch (e) {}
    const best = local ? (label || url) : deckBestLabel(url, label || (p && p.label));
    let finalLabel = (!local && best === url && p && p.label) ? p.label : best;
    try { if (!local && typeof deckFriendlyLabel === 'function') finalLabel = deckFriendlyLabel(url, finalLabel); } catch (e) {}
    const item = Object.assign({ url, label: finalLabel, kind: (p && p.kind) || (extra && extra.kind) || 'url', id: p && p.id }, extra || {});
    if (p && p.kind === 'spotify' && p.type === 'track') item.spUri = 'spotify:track:' + p.id;
    ytQueue.push(item);
    // Title not known yet (dropped link): fill it in when it arrives.
    if (!local && !deckVinfoGet(url).title) {
      try {
        const f = deckVinfoFetch(url);
        if (f) f.then(() => {
          const t = deckVinfoGet(url).title;
          if (t && ytQueue.indexOf(item) >= 0 && item.label !== t) { item.label = t; saveQueue(); renderQueue(); }
        });
      } catch (e) {}
    }
    return 'added';
  }
  function deckQueueReport(res, what) {
    const n = res.filter(r => r === 'added').length, d = res.filter(r => r === 'dup').length, b = res.filter(r => r === 'bad').length;
    if (n) { saveQueue(); renderQueue(); document.body.classList.remove('queue-hidden'); }
    errorLine.textContent = n
      ? 'Queued ' + (n === 1 && what ? what : n + ' item' + (n === 1 ? '' : 's')) + (d ? ' · ' + d + ' already in the queue' : '') + (b ? ' · ' + b + ' not playable' : '') + '.'
      : (d ? 'Already in the queue.' : 'Nothing playable to queue there.');
  }
  function deckQueueDrop(e) {
    const dt = e.dataTransfer;
    if (!dt) return;
    const types = Array.from(dt.types || []);
    // Row reordering inside the queue has its own handler.
    if (types.indexOf('application/x-deck-qreorder') >= 0 || types.indexOf('application/x-deck-queue') >= 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    try { document.getElementById('queuePanel').classList.remove('drag-over'); } catch (err) {}
    const res = [];
    let what = '';
    // Local media files
    const files = Array.from(dt.files || []).filter(f => /^(video|audio)\//.test(f.type) || /\.(mp4|mkv|webm|mov|avi|m4v|mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(f.name));
    files.forEach(f => {
      const fu = deckLocalUrlForFile(f);
      if (fu) { res.push(deckQueueAddItem(fu, f.name)); what = f.name; return; }
      const blob = URL.createObjectURL(f);
      const isVideo = /^video\//.test(f.type) || /\.(mp4|mkv|webm|mov|avi|m4v)$/i.test(f.name);
      res.push(deckQueueAddItem(blob, f.name, { blobUrl: blob, kind: isVideo ? 'local-video' : 'local-audio' }));
      what = f.name;
    });
    if (!files.length && dt.files && dt.files.length) { errorLine.textContent = 'Only video / audio files can be queued.'; return; }
    if (!files.length) {
      // A slot dragged in: queue what it is playing.
      const slotIdx = dt.getData('application/x-deck-slot');
      let urls = [];
      if (slotIdx !== '' && slotIdx != null && isFinite(+slotIdx)) {
        const su = deckSlotNowUrl(+slotIdx);
        if (su) urls = [su];
        else { errorLine.textContent = 'Slot ' + (+slotIdx + 1) + ' is empty.'; return; }
      } else {
        const direct = dt.getData('application/x-deck-url') || dt.getData('application/x-deck-fav') || dt.getData('application/x-deck-recent');
        urls = direct ? [direct] : deckUrlsFromText(dt.getData('text/uri-list') + '\n' + dt.getData('text/plain'));
        if (!urls.length) {
          const html = dt.getData('text/html') || '';
          const hrefs = []; html.replace(/(?:href|src)="([^"]+)"/g, (m, h) => { hrefs.push(h.replace(/&amp;/g, '&')); return m; });
          urls = deckUrlsFromText(hrefs.join(' '));
        }
      }
      urls.forEach(u => { res.push(deckQueueAddItem(u, '')); const q = ytQueue[ytQueue.length - 1]; what = (q && q.url === u && q.label) || u; });
      urls.forEach(u => { try { deckVinfoFetch(u); } catch (err) {} });
    }
    if (!res.length) { errorLine.textContent = 'Nothing playable to queue there — drop a video, stream, link or media file.'; return; }
    deckQueueReport(res, what ? '"' + String(what).slice(0, 60) + '"' : '');
  }
  try {
    const qp = document.getElementById('queuePanel');
    if (qp) {
      // Capture: runs before the older favorites-only drop handler.
      qp.addEventListener('drop', deckQueueDrop, true);
      qp.addEventListener('dragover', (e) => {
        const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
        if (types.indexOf('application/x-deck-qreorder') >= 0) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
        qp.classList.add('drag-over');
      }, true);
    }
  } catch (e) {}

  // ——— "Add current": what the focused slot is playing, not the URL box ———
  // The slot's URL follows in-player navigation (YouTube end screens, series
  // autoplay), so this is the video actually on screen.
  function deckQueueAddCurrent() {
    const s = slots[activeSlot];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty — play something there first (or drag anything into the queue).'; return; }
    let r;
    if (s.kind === 'local-video' || s.kind === 'local-audio' || (s.parsed && s.parsed.blobUrl)) {
      const blob = (s.parsed && s.parsed.blobUrl) || s.url;
      r = deckQueueAddItem(blob, s.label, { blobUrl: blob, kind: s.kind || (s.parsed && s.parsed.kind) });
    } else {
      r = deckQueueAddItem(s.url, s.label);
      try { deckVinfoFetch(s.url); } catch (e) {}
    }
    deckQueueReport([r], '"' + String(deckBestLabel(s.url, s.label)).slice(0, 60) + '" from slot ' + (activeSlot + 1));
  }
  try {
    const qa = document.getElementById('queueAddBtn');
    if (qa) {
      // Capture + stopImmediatePropagation: replaces the older URL-box handlers.
      qa.addEventListener('click', (e) => { e.stopImmediatePropagation(); e.preventDefault(); deckQueueAddCurrent(); }, true);
      const tip = () => { const s = slots[activeSlot]; qa.title = s && s.url ? 'Queue what slot ' + (activeSlot + 1) + ' is playing: ' + deckBestLabel(s.url, s.label) : 'Queue what the focused slot is playing (slot ' + (activeSlot + 1) + ' is empty)'; qa.removeAttribute('data-tip'); };
      qa.addEventListener('mouseenter', tip, true);
      tip();
    }
  } catch (e) {}

  // ★ next to the URL box: the focused slot's current media unless the box
  // holds a different link you typed/pasted and have not played.
  const deckLastLoaded = {};
  try {
    const fb = document.getElementById('favAddBtn');
    if (fb) fb.addEventListener('click', (e) => {
      try {
        const s = slots[activeSlot];
        const raw = input.value.trim();
        const typedOther = raw && !slots.some((x, i) => x && (x.url === raw || deckLastLoaded[i] === raw));
        if (typedOther || !s || !s.url || !parseUrl(s.url)) return;   // older handler favorites the box
        e.stopImmediatePropagation(); e.preventDefault();
        const p = parseUrl(s.url);
        const dup = deckFindFavorite(s.url);
        if (dup) { let dn = dup.label || dup.url; try { if (typeof deckFriendlyLabel === 'function') dn = deckFriendlyLabel(dup.url, dn); } catch (e) {} errorLine.textContent = 'Already in ★ favorites (' + dn + ').'; return; }
        let k = 'youtube';
        ['twitch', 'kick', 'rumble', 'trovo', 'facebook', 'spotify'].forEach(x => { if (p.kind.startsWith(x)) k = x; });
        toggleFavorite({ url: s.url, label: deckBestLabel(s.url, s.label || p.label), kind: k });
        let addedName = deckBestLabel(s.url, s.label);
        try { if (typeof deckFriendlyLabel === 'function') addedName = deckFriendlyLabel(s.url, addedName); } catch (e) {}
        errorLine.textContent = '★ Added slot ' + (activeSlot + 1) + ': ' + addedName;
      } catch (err) {}
    }, true);
  } catch (e) {}

  // ——— Wiring: tooltip + drag attributes on every library list ———
  function deckTagLists() {
    try {
      // Not #favChips: its inspector strips tooltip attributes on arrival,
      // so tagging them there only ping-ponged attributes on every render.
      document.querySelectorAll('#chips .chip[data-url], #historyChips .chip[data-url]').forEach(c => {
        if (c.dataset.tipUrl !== c.dataset.url) c.dataset.tipUrl = c.dataset.url;
        c.dataset.tipHint = 'Click to play · drag to slot or queue' + (c.closest('#favChips') ? ' · Alt+click to tag' : '');
      });
      document.querySelectorAll('#queueList .queue-item').forEach((row, idx) => { const it = ytQueue[idx]; if (it && it.url && !it.blobUrl) row.dataset.tipUrl = it.url; });
      document.querySelectorAll('#wlList .wl-card').forEach((card, idx) => { const w = watchLater[idx]; if (w && w.url) { card.dataset.tipUrl = w.url; card.dataset.dragUrl = w.url; } });
    } catch (e) {}
    deckObserveDraggables();
  }
  (function() {
    const wrap = (name, orig) => function() { const r = orig.apply(this, arguments); try { deckTagLists(); } catch (e) {} return r; };
    try { renderQueue = wrap('q', renderQueue); } catch (e) {}
    try { renderChips = wrap('c', renderChips); } catch (e) {}
    try { renderFavorites = wrap('f', renderFavorites); } catch (e) {}
    try { renderWL = wrap('w', renderWL); } catch (e) {}
    const __loadUrlTips = loadUrl;
    loadUrl = function(raw, targetSlot) {
      try { deckLastLoaded[typeof targetSlot === 'number' ? targetSlot : activeSlot] = String(raw || '').trim(); } catch (e) {}
      return __loadUrlTips.apply(this, arguments);
    };
    // Cards rendered by other code paths (Continue, Up Next, VODs) tag
    // themselves; this picks up their drag state.
    try { new MutationObserver(() => deckObserveDraggables()).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    deckTagLists();
    try {
      const empty = 'Queue empty — drag anything here (videos, streams, cards, links, files) or press “Add current”.';
      const __rq = renderQueue;
      renderQueue = function() { const r = __rq.apply(this, arguments); try { if (!ytQueue.length && queueList.firstElementChild && !queueList.querySelector('.queue-item')) queueList.firstElementChild.textContent = empty; } catch (e) {} return r; };
      renderQueue();
    } catch (e) {}
  })();
