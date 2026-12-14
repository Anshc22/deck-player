  // ——— Watch history: per-day calendar + watch-time stats per channel/platform ———
  var HIST_KEY = 'deck_history_v2';
  var __deckHistData = null;
  function __deckHistEnsure() {
    if (!__deckHistData) {
      __deckHistData = { days: {} };
      try { var __hd = JSON.parse(localStorage.getItem(HIST_KEY) || 'null'); if (__hd && __hd.days) __deckHistData = __hd; } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:5', e); }
    }
    return __deckHistData;
  }
  // Lazy proxy avoids synchronously JSON.parse()-ing ~1.8 MB of watch history at boot.
  var deckHist = new Proxy({}, {
    get: function(_, prop) { return __deckHistEnsure()[prop]; },
    set: function(_, prop, val) { __deckHistEnsure()[prop] = val; return true; },
    has: function(_, prop) { return prop in __deckHistEnsure(); },
    deleteProperty: function(_, prop) { return delete __deckHistEnsure()[prop]; },
    ownKeys: function() { return Reflect.ownKeys(__deckHistEnsure()); },
    getOwnPropertyDescriptor: function(_, prop) { return Object.getOwnPropertyDescriptor(__deckHistEnsure(), prop); }
  });
  var deckHistRev = 0;
  var deckHistUIReady = false;
  var __deckHistSaveT = 0, __deckHistDirty = false;
  function deckHistSaveNow() {
    clearTimeout(__deckHistSaveT); __deckHistSaveT = 0;
    if (!__deckHistDirty) return;
    __deckHistDirty = false;
    try {
      var target = (deckHist && typeof deckHist === 'object' && deckHist.days) ? deckHist : __deckHistEnsure();
      var keys = Object.keys(target.days).sort();
      while (keys.length > 400) { delete target.days[keys.shift()]; }
      localStorage.setItem(HIST_KEY, JSON.stringify(target));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:11', e); }
  }
  function deckHistSave(immediate) {
    deckHistRev++;
    __deckHistDirty = true;
    if (immediate) { deckHistSaveNow(); return; }
    clearTimeout(__deckHistSaveT);
    __deckHistSaveT = setTimeout(deckHistSaveNow, 2000);
  }
  window.addEventListener('pagehide', deckHistSaveNow);
  window.addEventListener('beforeunload', deckHistSaveNow);
  function deckHistPlatform(s) {
    try {
      var k = (s.parsed && s.parsed.kind) || s.kind || '';
      if (k.indexOf('youtube') === 0) return 'youtube';
      if (k.indexOf('twitch') === 0) return 'twitch';
      if (k.indexOf('kick') === 0) return 'kick';
      if (k.indexOf('local') === 0) return 'local';
      if (k.indexOf('spotify') === 0) return 'spotify';
      return k ? String(k).split('-')[0] : 'other';
    } catch (e) { return 'other'; }
  }
  function deckHistDayKey(d) {
    // Local calendar day (toISOString is UTC and misattributes late-night
    // sessions to the wrong date).
    try {
      d = d || new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    } catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  function deckHistAdd(label, plat, ms, url, info) {
    return hsRecord(label, plat, ms, url, info);
  }
  // Measure elapsed playback; paused/offline/private slots do not accrue time.
  setInterval(function() {
    try { hsTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:37', e); }
  }, 1000);
  function deckHistLabel(k) {
    // History keys are labels-or-URLs: resolve URLs to condensed titles +
    // avatars so rows read as videos, not links. Uncached YouTube titles
    // backfill via oEmbed, then the open modal refreshes.
    try {
      var s = String(k || '');
      var isUrl = /^(https?:\/\/|kick\.com|twitch\.tv|youtu\.be|youtube\.com)/i.test(s);
      if (isUrl) {
        var t = (typeof displayTitle === 'function') ? displayTitle({ url: s, label: s }) : s;
        if (/^https?:\/\//i.test(t)) {
          try {
            var p = (typeof parseUrl === 'function') ? parseUrl(s) : null;
            if (p && p.kind === 'youtube' && p.id && typeof fetchYtTitle === 'function' && typeof titleCache !== 'undefined' && !titleCache[p.id] && !titleInflight[p.id]) {
              fetchYtTitle(p.id).then(function() {
                try { if (document.querySelector('.hist-stats')) deckHistModal(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:53', e); }
              }).catch(function() {});
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:56', e); }
          t = (typeof deckShortUrl === 'function') ? deckShortUrl(s) : s;
        }
        var av = '';
        try { if (typeof deckAvatarTag === 'function') av = deckAvatarTag(s, 14); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:60', e); }
        return { text: t, av: av, full: ((typeof fullTitle === 'function') ? fullTitle({ url: s, label: s }) : s) || s };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:63', e); }
    return { text: String(k || ''), av: '', full: String(k || '') };
  }
  function deckHistVal(v) { return (v && typeof v === 'object') ? (v.ms || 0) : (v || 0); }
  function deckHistGuessPlat(label) {
    try {
      var s = String(label || '');
      if (/^twitch\b/i.test(s) || /twitch\.tv/i.test(s)) return 'twitch';
      if (/^kick\b/i.test(s) || /kick\.com/i.test(s)) return 'kick';
      if (/youtube|youtu\.be|uchar|UC[A-Za-z0-9_-]{10,}|^LIVE ·/i.test(s)) return 'youtube';
      if (/spotify/i.test(s)) return 'spotify';
      if (/^file:|^blob:|local/i.test(s)) return 'local';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:75', e); }
    return '';
  }
  function deckHistPlay(url) {
    try {
      if (!url) return false;
      var box = document.getElementById('fxModal');
      if (box) box.classList.remove('open');
      try { if (typeof input !== 'undefined' && input) input.value = url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:83', e); }
      if (typeof loadUrl === 'function') { loadUrl(url, (typeof activeSlot === 'number') ? activeSlot : 0); return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:85', e); }
    return false;
  }
  function deckHistOpenLink(url) {
    try {
      if (!url) return false;
      if (window.deck && window.deck.openExternal) { window.deck.openExternal(url); return true; }
      try { window.open(url, '_blank', 'noopener'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:92', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:93', e); }
    return false;
  }
  function deckHistThumb(url) {
    // Prefer the cached video artwork; channel-only entries keep their avatar.
    try {
      const cached=typeof deckVinfoGet==='function'&&deckVinfoGet(url);
      if(cached?.thumb)return {thumb:cached.thumb};
      var p = (typeof parseUrl === 'function') ? parseUrl(String(url || '')) : null;
      if (p && p.kind === 'youtube' && p.id && typeof deckTipThumb === 'function') return { thumb: deckTipThumb(url) };
      if (typeof deckAvatarTag === 'function') return { avatar: deckAvatarTag(url, 22) };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:102', e); }
    return {};
  }
  function deckHistBarRows(stats, obj, title, urlMap, isPlat, totMs) {
    var head = document.createElement('div');
    head.className = 'menu-group-label';
    head.textContent = title;
    stats.appendChild(head);
    var ks = Object.keys(obj);
    if (!ks.length) return;
    var max = Math.max.apply(null, [1].concat(ks.map(function(k) { return deckHistVal(obj[k]); })));
    ks.sort(function(a, b) { return deckHistVal(obj[b]) - deckHistVal(obj[a]); }).slice(0, 10).forEach(function(k) {
      var ms = deckHistVal(obj[k]);
      var row = document.createElement('div');
      row.className = 'hist-bar-row';
      var mins = Math.round(ms / 60000);
      var url = (urlMap && urlMap[k]) || null;
      if (!url && /^(https?:\/\/|kick\.com|twitch\.tv|youtu\.be|youtube\.com)/i.test(String(k || ''))) url = String(k);
      row.innerHTML = '<span class="hb-media"></span><span class="hb-label"></span><span class="hb-track"><span class="hb-fill" style="display:block;width:' + Math.round(ms / max * 100) + '%"></span></span><span class="hb-val">' + (mins >= 90 ? (mins / 60).toFixed(1) + 'h' : mins + 'm') + '</span>';
      var media = row.querySelector('.hb-media');
      var lab = row.querySelector('.hb-label');
      if (isPlat) {
        var pk = String(k || '').toLowerCase();
        var svg = '';
        try { if (typeof deckPlatSvg === 'function') svg = deckPlatSvg(pk === 'youtube-channel' ? 'youtube' : pk) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:126', e); }
        if (svg) media.innerHTML = svg;
        lab.textContent = ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', dgg: 'DGG', local: 'Local files', spotify: 'Spotify' })[pk] || (pk.charAt(0).toUpperCase() + pk.slice(1));
        var pct = totMs ? Math.round(ms / totMs * 100) : 0;
        row.title = lab.textContent + ': ' + mins + ' min watched (' + pct + '% of total)';
      } else {
        var hl = url ? deckHistLabel(url) : deckHistLabel(k);
        var plat = '';
        try {
          if (url && typeof deckPlatOf === 'function') plat = deckPlatOf(url) || '';
          if (!plat) plat = deckHistGuessPlat(k);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:137', e); }
        var psvg = '';
        try { if (plat && typeof deckPlatSvg === 'function') psvg = deckPlatSvg(plat) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:139', e); }
        var th = url ? deckHistThumb(url) : {};
        if (th.thumb) {
          var im = document.createElement('img');
          im.className = 'hist-thumb';
          im.alt = '';
          im.loading = 'lazy';
          im.src = th.thumb;
          im.onerror = function() { try { im.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:147', e); } };
          media.appendChild(im);
        } else if (th.avatar) {
          media.innerHTML = th.avatar;
        } else if (hl.av) {
          media.innerHTML = hl.av;
        }
        if (psvg && !media.querySelector('.dk-plat-badge')) {
          var pi = document.createElement('span');
          pi.className = 'hist-plat';
          pi.innerHTML = psvg;
          media.appendChild(pi);
        }
        lab.textContent = hl.text;
        row.title = hl.full + '\n' + mins + ' min watched' + (url ? '\n' + url + '\nClick: play in active slot' : '');
        if (url) {
          row.classList.add('playable');
          row.setAttribute('role', 'button');
          row.setAttribute('tabindex', '0');
          row.setAttribute('data-url', url);
          var go = function(ev) { try { if (ev) ev.preventDefault(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:167', e); } deckHistPlay(url); };
          row.addEventListener('click', go);
          row.addEventListener('keydown', function(ev) {
            try { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); deckHistPlay(url); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:170', e); }
          });
          var link = document.createElement('button');
          link.type = 'button';
          link.className = 'hist-link';
          link.textContent = '🔗';
          link.title = 'Open link: ' + url;
          link.setAttribute('aria-label', 'Open link: ' + url);
          link.addEventListener('click', function(ev) { try { ev.stopPropagation(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:178', e); } deckHistOpenLink(url); });
          lab.appendChild(link);
        }
      }
      stats.appendChild(row);
    });
  }
  // ——— History day filter: click or drag calendar days to filter the stats ———
  // null = all days; otherwise an array of 'YYYY-MM-DD' keys. Modal
  // refreshes (oEmbed backfill) preserve it; fresh opens reset it.
  var deckHistSel = null;
  var deckHistDrag = null; // { cal, order, anchor, cur, moved, prevSingle }
  function deckHistSelRange(order, a, b) {
    var ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia < 0 || ib < 0) return [a];
    return order.slice(Math.min(ia, ib), Math.max(ia, ib) + 1);
  }
  function deckHistSelPaint(cal, order, a, b) {
    var set = {};
    deckHistSelRange(order, a, b).forEach(function(k) { set[k] = 1; });
    try {
      cal.querySelectorAll('.hc-day').forEach(function(cell) {
        var on = !!set[cell.dataset.day];
        cell.classList.toggle('sel', on);
        cell.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:204', e); }
  }
  // One document-level mouseup: ends a calendar drag wherever the pointer is.
  // Registered once at boot (NOT inside deckHistModal — that re-runs per open).
  document.addEventListener('mouseup', function(e) {
    if (!deckHistDrag) return;
    var d = deckHistDrag; deckHistDrag = null;
    try { d.cal.classList.remove('selecting'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:211', err); }
    if (!document.body.contains(d.cal)) return;
    var inCal = e && e.target && e.target.closest && e.target.closest('.hist-cal');
    if (!d.moved && !inCal) {
      // Pressed a day but released elsewhere: cancel, restore previous paint.
      try {
        d.cal.querySelectorAll('.hc-day').forEach(function(cell) {
          var on = !!(deckHistSel && deckHistSel.indexOf(cell.dataset.day) >= 0);
          cell.classList.toggle('sel', on);
          cell.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      } catch (err2) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:222', err2); }
      return;
    }
    var keys = deckHistSelRange(d.order, d.anchor, d.cur);
    // Plain click on the already-sole-selected day clears back to all days.
    if (!d.moved && keys.length === 1 && d.prevSingle === d.anchor) deckHistSel = null;
    else deckHistSel = keys;
    deckHistModal();
  });
  function deckHistModal() {
    // Detached panels boot before the later statistics modules initialize.
    if (!deckHistUIReady) { queueMicrotask(function() { if (deckHistUIReady) hsOpen(); }); return; }
    return hsOpen();
  }
  try {
    var hb = document.getElementById('historyBtn');
    if (hb) hb.addEventListener('click', function() { deckHistSel = null; deckHistModal(); });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:239', e); }

  // ——— Continue-watching v2: per-item "mark finished" + resume-all ———
  var __renderContinueV26 = renderContinue;
  renderContinue = function() { if(!DeckPanelRuntime.owns('continue'))return;
    __renderContinueV26();
    try {
      var list = document.getElementById('continueList');
      if (!list) return;
      var m = loadResumeMap();
      var cards = document.querySelectorAll('#continueReel .continue-card[data-ckey]');
      cards.forEach(function(card) {
        var key = card.dataset.ckey;
        var it = m[key] ? { url: key, r: m[key] } : null;
        if (!it || card.querySelector('.cc-done')) return;
        var done = document.createElement('button');
        done.type = 'button';
        done.className = 'cc-done';
        done.textContent = '✓';
        done.title = 'Mark finished (drops the resume point)';
        // styled by .continue-card .cc-done (compact card layout)
        done.addEventListener('click', function(e) {
          e.stopPropagation();
          clearResume(it.url);
          try { deckWatchMarkDone(it.url, it.r.label); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:263', e2); }
          let doneName = it.r.label || it.url;
          try { if (typeof deckFriendlyLabel === 'function') doneName = deckFriendlyLabel(it.url, doneName); } catch (e3) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:265', e3); }
          errorLine.textContent = 'Marked finished: ' + doneName;
          scheduleContinue();
        });
        card.appendChild(done);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:271', e); }
  };
  try {
    var cra = document.getElementById('continueResumeAll');
    if (cra) cra.addEventListener('click', function() {
      // Resume exactly the playable cards shown, using their real URLs.
      var items = Array.from(document.querySelectorAll('#continueList .continue-card[data-ckey]'))
        .map(function(card) { return card.dataset.tipUrl; }).filter(Boolean);
      if (!items.length) { errorLine.textContent = 'Nothing to resume.'; return; }
      var free = [];
      for (var i = 0; i < layoutCount; i++) if (!slots[i]) free.push(i);
      var n = 0;
      items.forEach(function(url) {
        var slot = free.shift();
        if (slot == null) return;
        try { ensureLayoutForSlot(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:286', e); }
        (function(u, k, delay) { setTimeout(function() { if (!slots[k]) loadUrl(u, k); }, delay); })(url, slot, 120 * n);
        n++;
      });
      errorLine.textContent = n ? ('Resuming ' + n + ' item(s) into free slots…') : 'No free slots — close one first.';
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:292', e); }
  try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:293', e); }

  // ——— v26 test hooks ———
  window.__deck26 = {
    clipToggle: function(slot) { return deckClipToggle(slot); },
    clipSave: function() { return deckClipSave(); },
    clipOn: function() { return deckClip.on; },
    clipBuffered: function() { return deckClip.chunks.length; },
    clipDiag: function() {
      try {
        return {
          on: deckClip.on,
          rec: deckClip.rec ? deckClip.rec.state : null,
          mime: deckClip.rec ? deckClip.rec.mimeType : null,
          capTracks: (deckClip.cap && deckClip.cap.recStream) ? deckClip.cap.recStream.getTracks().map(function(t) { return t.kind + '/' + t.readyState + '/' + (t.muted ? 'muted' : 'live'); }) : null,
          srcTracks: (deckClip.cap && deckClip.cap.stream) ? deckClip.cap.stream.getTracks().map(function(t) { return t.kind + '/' + t.readyState + '/' + (t.muted ? 'muted' : 'live'); }) : null,
          canvas: (deckClip.cap && deckClip.cap.canvas) ? [deckClip.cap.canvas.width, deckClip.cap.canvas.height] : null,
          videoReady: (deckClip.cap && deckClip.cap.video) ? deckClip.cap.video.readyState : null,
          chunks: deckClip.chunks.length,
          init: !!deckClip.init,
          err: document.getElementById('errorLine').textContent
        };
      } catch (e) { return { diagErr: String((e && e.message) || e) }; }
    },
    screenshot: function(slot, burst) { return deckScreenshot(slot, burst); },
    marker: function() { return deckDropMarker(); },
    markers: function() { return (deckRec.markers || []).slice(); },
    audioOnly: function(v) { if (v !== undefined) { deckRecAudioOnly = !!v; deckLS('deck_rec_audio_only', deckRecAudioOnly ? '1' : '0'); deckRecAudioUi(); } return deckRecAudioOnly; },
    audioRecActive: function() { return deckAudioRec.active; },
    sched: function() { return deckSched.slice(); },
    schedAdd: function(e) { deckSched.push(e); deckSchedSave(); return deckSched.length; },
    schedTick: function() { return deckSchedTick(); },
    schedInWindow: function(e, d) { return deckSchedInWindow(e, d); },
    checkLive: function(url) { return deckCheckLiveUrl(url); },
    wl: function() { return watchLater.slice(); },
    wlAdd: deckWLAdd,
    wlDone: function(url, v) { var w = watchLater.find(function(x) { return x.url === url; }); if (w) { w.done = v !== false; deckWLSave(); renderWL(); } return !!w; },
    playlists: function() { return Object.keys(deckPlaylists); },
    playlistSave: function(name, items) { deckPlaylists[name] = items || []; deckPlSave(); deckPlRefreshSelect(); return true; },
    related: function() { return deckRelItems; },
    relatedFetch: function(slot) { return deckRelatedFetch(slot); },
    hist: function() { return deckHist; },
    histAdd: function(l, p, ms, url) { deckHistAdd(l, p, ms, url); deckHistSave(); return true; },
    mixEQ: deckSetSlotEQ,
    mixComp: deckSetSlotComp,
    mixChan: deckSetSlotChan,
    nudgeDelay: deckNudgeDelay,
    dashMeta: function() { return liveMeta; },
    vodOpen: function() { return deckVodBrowserOpen(); }
  };

  // ——— Live viewer counts (YouTube / Twitch / Kick) for queue, up-next, chat ———
  // One shared lookup so every list agrees: already-known data first (favorites
  // dashboard meta + per-slot YouTube stats), then a short-lived cache filled by
  // a fetch. YouTube is key-free (watch page concurrentViewers), Kick uses its
  // public channel API, Twitch needs the Client-ID from Settings (helix).
  var deckVV = {};          // url -> { viewers, at }
  var deckVVBusy = {};
  var deckVVTimer = null;
  var deckVV_TTL = 60000;
  function deckVVBadge(v) { return '👁 ' + deckCompactViewers(v); }
  function deckVVValue(url) {
    try {
      if (!url) return null;
      if (typeof liveMeta !== 'undefined' && liveMeta[url] && liveMeta[url].viewers != null) {
        return +liveMeta[url].viewers || 0;
      }
      var vs = (typeof deckViewStats !== 'undefined') ? deckViewStats[url] : null;
      if (vs && vs.live && vs.viewers != null) return +vs.viewers || 0;
      var c = deckVV[url];
      if (c && c.viewers != null && (Date.now() - (c.at || 0)) < deckVV_TTL * 5) return +c.viewers || 0;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:364', e); }
    return null;
  }
  function deckVVSkipped(p) {
    if (!p) return true;
    if (p.kind === 'twitch') return !p.channel;
    if (p.kind === 'kick') return !p.channel;
    if (p.kind === 'youtube-channel') return !(p.channelId || p.handle || p.legacy);
    if (p.kind === 'youtube') return !p.id;
    return true;
  }
  // Only worth a network call when the row can actually be a livestream.
  function deckVVWorthProbe(url, label) {
    try {
      var p = parseUrl(String(url || ''));
      if (deckVVSkipped(p)) return false;
      if (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube-channel') return true;
      if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') return true;
      if (typeof ytLiveVideo !== 'undefined' && ytLiveVideo[url]) return true;
      return /(^|\W)LIVE(\W|$)/i.test(String(label || ''));
    } catch (e) { return false; }
  }
  async function deckVVFetch(url) {
    var p = null;
    try { p = parseUrl(String(url || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:388', e); }
    if (deckVVSkipped(p) || !window.deck) return null;
    try {
      if (p.kind === 'kick' && window.deck.fetchJson) {
        var kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel));
        var ls = kr && kr.data && kr.data.livestream;
        if (!ls) return null;                                        // offline
        var kv = (ls.viewer_count != null ? ls.viewer_count : ls.viewers);
        return kv == null ? null : (+kv || 0);
      }
      if (p.kind === 'twitch' && window.deck.fetchJson) {
        var tr = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(String(p.channel).toLowerCase())
        );
        var td = tr && tr.data && tr.data.data && tr.data.data[0];
        return td ? (+td.viewer_count || 0) : null;
      }
      if (p.kind === 'youtube-channel' && window.deck.ytChannelLive) {
        var target = p.channelId || (p.handle ? '@' + p.handle : (p.legacy ? '@' + p.legacy : null));
        var lr = await window.deck.ytChannelLive(target);
        if (lr && lr.ok && lr.live && lr.viewers != null) return +lr.viewers || 0;
        return null;
      }
      if (p.kind === 'youtube' && p.id && window.deck.ytVideoDetails) {
        var yd = await window.deck.ytVideoDetails(p.id);
        if (yd && yd.ok && yd.live && yd.viewers != null) return +yd.viewers || 0;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:415', e); }
    return null;
  }
  function deckVVRepaint() {
    clearTimeout(deckVVTimer);
    deckVVTimer = setTimeout(function() {
      try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:421', e); }
      try { renderRelated(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:422', e); }
      try { deckChatViewerPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:423', e); }
    }, 350);
  }
  function deckVVRequest(url, label) {
    try {
      if (!deckVVWorthProbe(url, label)) return;
      var c = deckVV[url];
      if (c && (Date.now() - (c.at || 0)) < deckVV_TTL) return;
      if (deckVVBusy[url]) return;
      deckVVBusy[url] = true;
      deckVVFetch(url).then(function(v) {
        delete deckVVBusy[url];
        deckVV[url] = { viewers: (v == null ? null : +v), at: Date.now() };
        if (v != null) deckVVRepaint();
      }).catch(function() {
        delete deckVVBusy[url];
        deckVV[url] = { viewers: null, at: Date.now() };
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:441', e); }
  }

  // Queue rows: LIVE flag + viewer count, refreshed on every render (cached).
  function deckQueuePaintViewers() {
    try {
      if (!queueList || !ytQueue.length) return;
      deckQueueRows().forEach(function(row, idx) {
        var item = ytQueue[idx];
        if (!item || !item.url) return;
        var v = deckVVValue(item.url);
        var live = (typeof liveStatus !== 'undefined' && liveStatus[item.url] === 'on') || v != null;
        try {
          var lab = row.querySelector('.q-label');
          if (lab && live && !lab.querySelector('.live-badge')) {
            lab.insertAdjacentHTML('afterbegin', '<span class="live-badge on">LIVE</span>');
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:458', e); }
        var badge = row.querySelector('.q-viewers');
        if (v == null) {
          if (badge) badge.remove();
          deckVVRequest(item.url, item.label);
          return;
        }
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'q-viewers';
          var q2sub = row.querySelector('.q2-sub');
          var firstBtn = row.querySelector(':scope > button');
          if (q2sub) q2sub.appendChild(badge); else if (firstBtn) row.insertBefore(badge, firstBtn); else row.appendChild(badge);
        }
        badge.textContent = deckVVBadge(v);
        badge.title = deckCompactViewers(v) + ' watching now';
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:475', e); }
  }
  
  deckHook('renderQueue', '33-history-hooks-viewers-__renderQueueVV', function(next, args) { const __renderQueueVV = function() { return next(Array.from(arguments)); }; return (function() {
    __renderQueueVV();
    try { deckQueuePaintViewers(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:480', e); }
  }).apply(this, args); }, { order: deckWrapperOrder() });
  // Up-next rows: append the viewer count to live items before they render, so
  // Kick/YouTube rows read like Twitch's helix-fed rows. Rows whose sub line
  // already says "… watching" are left alone (never duplicated).
  function deckRelEnrichItems() {
    try {
      if (typeof deckRelItems === 'undefined' || !deckRelItems || !deckRelItems.length) return;
      deckRelItems.forEach(function(it) {
        if (!it || it.info || !it.url || it.__vvDone) return;
        if (it.watching && it.views != null) { it.__vvDone = 1; return; }
        var v = deckVVValue(it.url);
        if (v != null) {
          it.views = v; it.watching = true;
          it.__vvDone = 1;
        } else if (it.tag === 'live' || /(^|\W)LIVE(\W|$)/i.test(String(it.sub || ''))) {
          deckVVRequest(it.url, it.title);
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:499', e); }
  }
  var __renderRelatedVV = renderRelated;
  renderRelated = function() { if(!DeckPanelRuntime.owns('upnext'))return;
    try { deckRelEnrichItems(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:503', e); }
    __renderRelatedVV();
  };
  if (typeof deckBootDone !== 'undefined' && deckBootDone) {
    try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:506', e); }
    try { renderRelated(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:507', e); }
  }

  updateSlotChrome();
  // UX test hooks (drive the new controls from the e2e suite).
  try {
    // Slot chrome reorg (runs once at boot): the × close button is pinned to the
  // frame's top-right corner, and focus/swap/theater hide behind a ⋯ toggle
  // so the top-left cluster stays compact. All buttons stay in the DOM.
  try {
    frames.forEach((f, i) => {
      const close = f.querySelector('.slot-controls .close-slot');
      if (close) f.appendChild(close);
      const bar = f.querySelector('.slot-controls');
      if (bar && !bar.querySelector('.slot-more-btn')) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'slot-more-btn';
        more.setAttribute('data-slot', String(i));
        more.textContent = '⋯';
        more.title = 'More slot actions';
        more.setAttribute('aria-label', 'More slot actions');
        more.setAttribute('aria-haspopup', 'menu');
        more.setAttribute('aria-expanded', 'false');
        more.addEventListener('click', (e) => {
          e.stopPropagation();
          // A dropdown under ⋯ (the toolbar no longer grows and shifts its
          // buttons under the pointer); a second click closes it.
          if (deckSlotMoreClose() === more) return;
          deckSlotMoreOpen(+more.getAttribute('data-slot'), more);
        });
        bar.appendChild(more);
      }
      f.querySelectorAll('.focus-btn').forEach(b => b.classList.add('slot-extra'));
      // Solo: a headphones icon with a name instead of a bare "S" (icons
      // are defined in a later part, so after boot).
      const solo = bar && bar.querySelector('.solo-btn');
      if (solo) {
        solo.setAttribute('aria-label', 'Solo audio');
        setTimeout(() => { try { if (!solo.querySelector('svg')) solo.innerHTML = deckIcon('headphones'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:545', e); } }, 0);
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:548', e); }
  let deckSlotMoreEl = null;
  function deckSlotMoreClose() {
    const m = deckSlotMoreEl;
    if (!m) return null;
    deckSlotMoreEl = null;
    const a = m._anchor;
    try { m.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:555', e); }
    if (a) { a.classList.remove('active'); a.setAttribute('aria-expanded', 'false'); }
    try { frames.forEach(f => f.classList.remove('pc-pop')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:557', e); }
    return a;
  }
  function deckSlotMoreOpen(i, anchor) {
    deckSlotMoreClose();
    try { deckCloseSlotMenu(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:562', e); }
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu slot-more-menu';
    m.setAttribute('role', 'menu');
    m._anchor = anchor;
    const loaded = (function() { try { return loadedSlotCount(); } catch (e) { return 2; } })();
    const focused = !!(focusMode && activeSlot === i);
    const th = !!(typeof DECK_SLOT_THEATER !== 'undefined' && DECK_SLOT_THEATER.slot === i);
    const owner=slots[i],swapTarget=activeSlot;
    const item = (act, icon, label, hint, off, checked) => '<button type="button" class="ctx-item" role="' + (checked==null?'menuitem':'menuitemcheckbox') + '"' + (checked==null?'':' aria-checked="'+String(!!checked)+'"') + ' data-act="' + act + '"' +
      (off ? ' disabled title="' + off + '"' : '') + '>' + (typeof deckIcon === 'function' ? deckIcon(icon) : '') +
      '<span>' + label + '</span>' + (hint ? '<em>' + hint + '</em>' : '') + '</button>';
    // Shortcuts act on the active slot: show them only for it.
    const key = (id) => { try { if (i !== activeSlot) return ''; const c = deckCurrentCombo(id); return c ? deckComboLabel(c) : ''; } catch (e) { return ''; } };
    m.innerHTML =
      item('solo','headphones',owner?.solo ? 'Release solo audio' : 'Solo audio',key('solo'),owner?'':'Load a stream first',!!owner?.solo) +
      item('focus', 'focus', focused ? 'Leave focus' : 'Focus (dim others)', key('focus'), !focused && (loaded < 1 || layoutCount < 2) ? (loaded < 1 ? 'Load a stream first' : 'Needs 2+ slots in the grid') : '') +
      (i!==swapTarget ? item('swap-active','shuffle','Swap with active slot ('+(swapTarget+1)+')','',owner?'':'Load a stream first') : '') +
      item('swap', 'shuffle', 'Swap or move…', '', layoutCount < 2 ? 'Needs 2+ slots in the grid' : '') +
      item('pip','pip','Picture in picture…','',owner?'':'Load a stream first') +
      item('theater', 'monitor', th ? 'Leave slot theater' : 'Theater this slot', key('theater-slot'), '');
    const host=document.fullscreenElement;
    (host&&host.contains(anchor)?host:document.body).appendChild(m);
    deckSlotMoreEl = m;
    anchor.classList.add('active');
    anchor.setAttribute('aria-expanded', 'true');
    // Keep this slot's toolbar showing while the menu is open.
    try { frames.forEach((f, k) => f.classList.toggle('pc-pop', k === i)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:584', e); }
    try {
      const r = anchor.getBoundingClientRect();
      const w = m.offsetWidth, h = m.offsetHeight;
      m.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left))) + 'px';
      m.style.top = Math.round(r.bottom + 6 + h <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - h)) + 'px';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:590', e); }
    m.addEventListener('mousedown', (e) => e.stopPropagation());
    m.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('.ctx-item');
      if (!b || b.disabled) return;
      const act = b.dataset.act;
      deckSlotMoreClose();
      if (act === 'solo' || act === 'pip' || act === 'swap-active') {
        if(!owner||slots[i]!==owner)return;
        if(act==='solo')toggleSolo(i);
        else if(act==='pip')deckPipSlot(i,false);
        else if(swapTarget<layoutCount)deckSwapSlots(i,swapTarget);
      } else if (act === 'focus') {
        if (focused) { focusMode = false; try { applyFocusMode(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:599', err); } }
        else { const fb = frames[i] && frames[i].querySelector('.focus-btn'); if (fb) fb.click(); }
      } else if (act === 'swap') {
        try { deckOpenSlotMenu(i, anchor); } catch (err) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:602', err); }
      } else if (act === 'theater') {
        try { deckToggleSlotTheater(i); } catch (err) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:604', err); }
      }
    });
    m.addEventListener('keydown', (e) => {
      const its = [...m.querySelectorAll('.ctx-item:not([disabled])')];
      const k = its.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = its.length ? its[(k + (e.key === 'ArrowDown' ? 1 : -1) + its.length) % its.length] : null;
        if (n) n.focus();
      }
    });
    try { const first = m.querySelector('.ctx-item:not([disabled])'); if (first && document.activeElement === anchor) first.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:616', e); }
    return m;
  }
  try {
    document.addEventListener('mousedown', (e) => {
      if (!deckSlotMoreEl) return;
      if (deckSlotMoreEl.contains(e.target)) return;
      const a = deckSlotMoreEl._anchor;
      if (a && (a === e.target || a.contains(e.target))) return;   // the ⋯ click toggles it
      deckSlotMoreClose();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && deckSlotMoreEl) { const a = deckSlotMoreClose(); try { if (a) a.focus(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:627', err); } }
    }, true);
    window.addEventListener('resize', () => deckSlotMoreClose());
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:630', e); }
  window.__deckUX = {
      setAudioOnly: (v) => { setAudioOnly(v); return { on: audioOnly, players: playersEl.classList.contains('audio-only') }; },
      audioOnly: () => audioOnly,
      layout: () => layoutCount,
      ensureSlot: (i) => { ensureLayoutForSlot(i); return layoutCount; },
      autoFit: () => layoutAutoFit,
      focus: () => focusMode,
      focusOn: (v) => { focusMode = !!v; applyFocusMode(); return focusMode; },
      loaded: () => loadedSlotCount(),
      activeSlot: () => activeSlot,
      resumeAll: () => deckResumeAllSlots(),
      nudge: (i) => { deckNudgeYouTube(i); return true; },
      startRecord: (slot) => deckStartRecord(slot),
      stopRecord: () => { deckRecStop(); return deckRec.active; },
      recording: () => deckRec.active,
      sendBar: () => { const b = document.getElementById('chatSend'); return b ? getComputedStyle(b).display : 'none'; },
      send: () => deckSendChat(),
      // Live-badge poll (favorites + loaded slots) for tests.
      // force=true clears the OFF/error throttle so a re-check runs immediately.
      livePoll: (force,entry) => { try { if (force) deckLiveCache = {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:650', e); } return entry==='legacy'?refreshLiveBadges():refreshLiveBadgesBatched(); },
      liveState: (url) => { try { return liveStatus[url] || 'unk'; } catch (e) { return 'unk'; } },
      // Audio engine hooks (mixer + tests).
      mixVol: (i, v) => deckSetSlotVol(i, v),
      mixPan: (i, v) => deckSetSlotPan(i, v),
      mixMono: (i, on) => deckSetSlotMono(i, on),
      mixDelay: (i, ms) => deckSetSlotDelay(i, ms),
      mixState: (i) => deckSlotAudio(i),
      mixLevel: (i) => deckSlotLevel(i),
      hasGraph: (i) => { try { return !!deckAudioNodes[i]; } catch (e) { return false; } },
      gainVal: (i) => { try { return deckAudioNodes[i].gain.gain.value; } catch (e) { return null; } },
      panVal: (i) => { try { return deckAudioNodes[i].pan.pan ? deckAudioNodes[i].pan.pan.value : 0; } catch (e) { return null; } },
      delayVal: (i) => { try { return deckAudioNodes[i].delay.delayTime.value; } catch (e) { return null; } },
      mixer: (open) => { setMixerOpen(open); return document.getElementById('mixerPanel').style.display; },
      // Feature pack v26 hooks (clips, screenshots, watch later, scheduler, history…)
      v26: () => window.__deck26 || null,
      // Live viewer counts (YouTube / Twitch / Kick) — queue + up-next + chat.
      liveViewers: (url) => deckVVValue(url),
      liveViewersFetch: (url) => deckVVFetch(url),
      liveViewersCache: () => deckVV,
      relItems: () => (typeof deckRelItems === 'undefined' ? [] : deckRelItems),
      eqVal: (i, band) => { try { return deckAudioNodes[i].eq[band].gain.value; } catch (e) { return null; } },
      compOn: (i) => { try { return deckAudioNodes[i].comp.ratio.value > 1; } catch (e) { return null; } },
      chanMode: (i) => { try { return deckAudioNodes[i].ch; } catch (e) { return null; } }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:675', e); }
  // ——— Watched badges on queue rows, recent chips and Watch Later cards ———
  function deckDecorateWatched() {
    try {
      // These lists can hold hundreds of rows. Read once per decoration pass,
      // including unwatched items, rather than parse the log for every badge.
      const snapshot = deckWatchSnapshot();
      deckQueueRows().forEach(function(row, idx) {
        const it = ytQueue[idx];
        if (!it || row.querySelector('.watched-badge')) return;
        const b = deckWatchedBadge(it.url, snapshot);
        // Queue v2 keeps metadata together. Direct row children inherit the
        // legacy grid's fourth column/third row and create blank card space.
        if (b) (row.querySelector('.q2-sub') || row).insertAdjacentHTML('beforeend', b);
      });
      document.querySelectorAll('#chips .chip[data-url], #historyChips .chip[data-url]').forEach(function(chip) {
        const w = deckWatchInfo(chip.dataset.url, snapshot);
        chip.classList.toggle('watched', !!w);
        if (w && !chip.querySelector('.watched-dot')) {
          const d = document.createElement('span');
          d.className = 'watched-dot' + (w.done ? ' done' : '');
          d.textContent = w.done ? '✓' : (w.pct != null ? w.pct + '%' : '✓');
          d.title = 'Watched ' + (w.done ? 'to the end' : (w.pct != null ? w.pct + '%' : 'partly')) + ' · ' + deckWatchDatesText(w);
          chip.appendChild(d);
        }
      });
      document.querySelectorAll('#wlList .wl-card').forEach(function(card, idx) {
        const w0 = watchLater[idx];
        if (!w0 || card.querySelector('.watched-badge')) return;
        const b = deckWatchedBadge(w0.url, snapshot);
        const sub = card.querySelector('.cc-sub');
        if (b && sub) sub.insertAdjacentHTML('afterend', '<div class="cc-watched">' + b + '</div>');
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:708', e); }
  }
  // Outermost wrappers: decorate after every render of these lists.
  (function() {
    const after = (orig) => function() { const r = orig.apply(this, arguments); try { deckDecorateWatched(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:712', e); } return r; };
    try { renderQueue = after(renderQueue); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:713', e); }
    try { renderChips = after(renderChips); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:714', e); }
    try { renderWL = after(renderWL); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:715', e); }
    try { deckDecorateWatched(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:716', e); }
    deckEvery(15000, () => { try { deckDecorateWatched(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('33-history-hooks-viewers:717', e); } });
  })();
