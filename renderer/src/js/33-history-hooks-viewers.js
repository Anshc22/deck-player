  // ——— Watch history: per-day calendar + watch-time stats per channel/platform ———
  var HIST_KEY = 'deck_history_v2';
  var deckHist = { days: {} };
  try { var __hd = JSON.parse(localStorage.getItem(HIST_KEY) || 'null'); if (__hd && __hd.days) deckHist = __hd; } catch (e) {}
  function deckHistSave() {
    try {
      var keys = Object.keys(deckHist.days).sort();
      while (keys.length > 400) { delete deckHist.days[keys.shift()]; }
      localStorage.setItem(HIST_KEY, JSON.stringify(deckHist));
    } catch (e) {}
  }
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
  function deckHistAdd(label, plat, ms, url) {
    var day = deckHistDayKey();
    var d = deckHist.days[day] || (deckHist.days[day] = { ms: 0, byChan: {}, byPlat: {} });
    d.ms += ms;
    var c = String(label || 'unknown').slice(0, 60);
    if (typeof d.byChan[c] === 'object' && d.byChan[c]) d.byChan[c].ms = (d.byChan[c].ms || 0) + ms;
    else if (typeof d.byChan[c] === 'number') d.byChan[c] += ms;
    else d.byChan[c] = ms;
    // URL map (new): label -> playable URL, so rows can show icons,
    // thumbnails and play on click. Old day entries without it stay plain.
    try {
      if (url && /^https?:|^file:|^blob:/i.test(String(url))) {
        if (!d.byChanUrl) d.byChanUrl = {};
        d.byChanUrl[c] = String(url);
      }
    } catch (e) {}
    d.byPlat[plat] = (d.byPlat[plat] || 0) + ms;
  }
  // Watch-time accumulator: every 30 s each loaded slot banks 30 s.
  setInterval(function() {
    try {
      var dirty = false;
      for (var i = 0; i < MAX_SLOTS; i++) {
        var s = slots[i];
        if (!s || !s.url || s.private) continue;
        var hlabel = s.label || s.url;
        try { if (typeof deckFriendlyLabel === 'function') hlabel = deckFriendlyLabel(s.url, hlabel); } catch (e) {}
        deckHistAdd(hlabel, deckHistPlatform(s), 30000, s.url);
        dirty = true;
      }
      if (dirty) deckHistSave();
    } catch (e) {}
  }, 30000);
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
                try { if (document.querySelector('.hist-stats')) deckHistModal(); } catch (e) {}
              }).catch(function() {});
            }
          } catch (e) {}
          t = (typeof deckShortUrl === 'function') ? deckShortUrl(s) : s;
        }
        var av = '';
        try { if (typeof deckAvatarTag === 'function') av = deckAvatarTag(s, 14); } catch (e) {}
        return { text: t, av: av, full: ((typeof fullTitle === 'function') ? fullTitle({ url: s, label: s }) : s) || s };
      }
    } catch (e) {}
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
    } catch (e) {}
    return '';
  }
  function deckHistPlay(url) {
    try {
      if (!url) return false;
      var box = document.getElementById('fxModal');
      if (box) box.classList.remove('open');
      try { if (typeof input !== 'undefined' && input) input.value = url; } catch (e) {}
      if (typeof loadUrl === 'function') { loadUrl(url, (typeof activeSlot === 'number') ? activeSlot : 0); return true; }
    } catch (e) {}
    return false;
  }
  function deckHistOpenLink(url) {
    try {
      if (!url) return false;
      if (window.deck && window.deck.openExternal) { window.deck.openExternal(url); return true; }
      try { window.open(url, '_blank', 'noopener'); return true; } catch (e) {}
    } catch (e) {}
    return false;
  }
  function deckHistThumb(url) {
    // Video thumbnail for YouTube videos; channel avatar otherwise.
    try {
      var p = (typeof parseUrl === 'function') ? parseUrl(String(url || '')) : null;
      if (p && p.kind === 'youtube' && p.id && typeof deckTipThumb === 'function') return { thumb: deckTipThumb(url) };
      if (typeof deckAvatarTag === 'function') return { avatar: deckAvatarTag(url, 22) };
    } catch (e) {}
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
        try { if (typeof deckPlatSvg === 'function') svg = deckPlatSvg(pk === 'youtube-channel' ? 'youtube' : pk) || ''; } catch (e) {}
        if (svg) media.innerHTML = svg;
        lab.textContent = ({ youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', local: 'Local files', spotify: 'Spotify' })[pk] || (pk.charAt(0).toUpperCase() + pk.slice(1));
        var pct = totMs ? Math.round(ms / totMs * 100) : 0;
        row.title = lab.textContent + ': ' + mins + ' min watched (' + pct + '% of total)';
      } else {
        var hl = url ? deckHistLabel(url) : deckHistLabel(k);
        var plat = '';
        try {
          if (url && typeof deckPlatOf === 'function') plat = deckPlatOf(url) || '';
          if (!plat) plat = deckHistGuessPlat(k);
        } catch (e) {}
        var psvg = '';
        try { if (plat && typeof deckPlatSvg === 'function') psvg = deckPlatSvg(plat) || ''; } catch (e) {}
        var th = url ? deckHistThumb(url) : {};
        if (th.thumb) {
          var im = document.createElement('img');
          im.className = 'hist-thumb';
          im.alt = '';
          im.loading = 'lazy';
          im.src = th.thumb;
          im.onerror = function() { try { im.remove(); } catch (e) {} };
          media.appendChild(im);
        } else if (th.avatar) {
          media.innerHTML = th.avatar;
        } else if (hl.av) {
          media.innerHTML = hl.av;
        }
        if (psvg) {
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
          var go = function(ev) { try { if (ev) ev.preventDefault(); } catch (e) {} deckHistPlay(url); };
          row.addEventListener('click', go);
          row.addEventListener('keydown', function(ev) {
            try { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); deckHistPlay(url); } } catch (e) {}
          });
          var link = document.createElement('button');
          link.type = 'button';
          link.className = 'hist-link';
          link.textContent = '🔗';
          link.title = 'Open link: ' + url;
          link.setAttribute('aria-label', 'Open link: ' + url);
          link.addEventListener('click', function(ev) { try { ev.stopPropagation(); } catch (e) {} deckHistOpenLink(url); });
          lab.appendChild(link);
        }
      }
      stats.appendChild(row);
    });
  }
  function deckHistModal() {
    var body = deck26Modal('History & stats', 720);
    var days = deckHist.days;
    if (!Object.keys(days || {}).length) {
      var empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'No watch history yet — Deck records watch time automatically (every 30 s) while streams play. Come back after watching something.';
      body.appendChild(empty);
      return;
    }
    var cal = document.createElement('div');
    cal.className = 'hist-cal';
    cal.appendChild(document.createElement('span'));
    ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach(function(dn) {
      var h = document.createElement('span');
      h.className = 'hc-head';
      h.textContent = dn;
      cal.appendChild(h);
    });
    var today = new Date();
    var dow = (today.getDay() + 6) % 7; // Monday = 0
    var monday = new Date(today); monday.setDate(today.getDate() - dow);
    for (var w = 9; w >= 0; w--) {
      var wk = new Date(monday); wk.setDate(monday.getDate() - w * 7);
      var lab = document.createElement('span');
      lab.textContent = (wk.getMonth() + 1) + '/' + wk.getDate();
      cal.appendChild(lab);
      for (var dd = 0; dd < 7; dd++) {
        var day = new Date(wk); day.setDate(wk.getDate() + dd);
        var key = deckHistDayKey(day);
        var rec = days[key];
        var cell = document.createElement('div');
        cell.className = 'hc-day';
        var mins = rec ? Math.round((rec.ms || 0) / 60000) : 0;
        if (mins) cell.style.background = 'rgba(255,182,74,' + Math.min(1, 0.25 + mins / 180).toFixed(2) + ')';
        cell.title = key + ': ' + (mins ? mins + ' min watched' : 'no watch history');
        cal.appendChild(cell);
      }
    }
    body.appendChild(cal);
    var totChan = {}, totPlat = {}, totMs = 0, totUrls = {};
    Object.keys(days).forEach(function(k) {
      var d = days[k] || {};
      totMs += d.ms || 0;
      Object.keys(d.byChan || {}).forEach(function(c) { totChan[c] = (totChan[c] || 0) + deckHistVal(d.byChan[c]); });
      Object.keys((d.byChanUrl || {})).forEach(function(c) { if (!totUrls[c]) totUrls[c] = d.byChanUrl[c]; });
      Object.keys(d.byPlat || {}).forEach(function(p) { totPlat[p] = (totPlat[p] || 0) + d.byPlat[p]; });
    });
    var dcnt = Object.keys(days).length;
    var sum = document.createElement('p');
    sum.className = 'hint';
    sum.textContent = 'Total watched: ' + Math.floor(totMs / 3600000) + 'h ' + Math.round((totMs % 3600000) / 60000) + 'm across ' + dcnt + ' day' + (dcnt === 1 ? '' : 's') + '. Newest week at the bottom; hover a cell for details.';
    body.appendChild(sum);
    var stats = document.createElement('div');
    stats.className = 'hist-stats';
    deckHistBarRows(stats, totChan, 'BY CHANNEL', totUrls, false, totMs);
    deckHistBarRows(stats, totPlat, 'BY PLATFORM', null, true, totMs);
    body.appendChild(stats);
    var clr = document.createElement('button');
    clr.type = 'button'; clr.className = 'fx-modal-btn danger'; clr.textContent = 'Clear history…';
    clr.style.marginTop = '10px';
    clr.style.marginBottom = '6px';
    clr.addEventListener('click', function() { deckConfirm('Clear all watch history?', 'Every day in the calendar and all watch-time stats are deleted. This cannot be undone.', 'Clear history').then(function(ok) { if (!ok) return; deckHist = { days: {} }; deckHistSave(); deckHistModal(); }); });
    body.appendChild(clr);
  }
  try {
    var hb = document.getElementById('historyBtn');
    if (hb) hb.addEventListener('click', deckHistModal);
  } catch (e) {}

  // ——— Continue-watching v2: per-item "mark finished" + resume-all ———
  var __renderContinueV26 = renderContinue;
  renderContinue = function() {
    __renderContinueV26();
    try {
      var list = document.getElementById('continueList');
      if (!list) return;
      var m = loadResumeMap();
      var items = Object.keys(m).map(function(url) { return { url: url, r: m[url] }; })
        .filter(function(x) { return x.r && typeof x.r.t === 'number' && x.r.t >= 3; })
        .filter(function(x) { return !(x.r.dur && x.r.t >= x.r.dur - 8); })
        .sort(function(a, b) { return (b.r.ts || 0) - (a.r.ts || 0); })
        .slice(0, 12);
      var cards = document.querySelectorAll('#continueReel .continue-card[data-ckey]');
      cards.forEach(function(card) {
        var it = null;
        for (var j = 0; j < items.length; j++) if (items[j].url === card.dataset.ckey) { it = items[j]; break; }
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
          try { deckWatchMarkDone(it.url, it.r.label); } catch (e2) {}
          let doneName = it.r.label || it.url;
          try { if (typeof deckFriendlyLabel === 'function') doneName = deckFriendlyLabel(it.url, doneName); } catch (e3) {}
          errorLine.textContent = 'Marked finished: ' + doneName;
          scheduleContinue();
        });
        card.appendChild(done);
      });
    } catch (e) {}
  };
  try {
    var cra = document.getElementById('continueResumeAll');
    if (cra) cra.addEventListener('click', function() {
      var m = loadResumeMap();
      var items = Object.keys(m).filter(function(u) { var r = m[u]; return r && r.t >= 10 && !(r.dur && r.t >= r.dur - 8); })
        .sort(function(a, b) { return (m[b].ts || 0) - (m[a].ts || 0); });
      if (!items.length) { errorLine.textContent = 'Nothing to resume.'; return; }
      var n = 0;
      items.forEach(function(url) {
        var slot = deck26FreeSlot();
        if (slot < 0) return;
        try { ensureLayoutForSlot(slot); } catch (e) {}
        (function(u, k) { setTimeout(function() { loadUrl(u, k); }, 120 * k); })(url, n);
        n++;
      });
      errorLine.textContent = n ? ('Resuming ' + n + ' item(s) into free slots…') : 'No free slots — close one first.';
    });
  } catch (e) {}
  try { renderContinue(); } catch (e) {}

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
    dashAutoOpen: function(v) { if (v !== undefined) { dashAutoOpen = !!v; deckLS('deck_dash_autoopen', dashAutoOpen ? '1' : '0'); } return dashAutoOpen; },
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
    } catch (e) {}
    return null;
  }
  function deckVVSkipped(p) {
    if (!p) return true;
    if (p.kind === 'twitch') return !appSettings.twitchClientId;   // helix needs the Client-ID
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
    try { p = parseUrl(String(url || '')); } catch (e) {}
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
    } catch (e) {}
    return null;
  }
  function deckVVRepaint() {
    clearTimeout(deckVVTimer);
    deckVVTimer = setTimeout(function() {
      try { renderQueue(); } catch (e) {}
      try { renderRelated(); } catch (e) {}
      try { deckChatViewerPaint(); } catch (e) {}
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
    } catch (e) {}
  }

  // Queue rows: LIVE flag + viewer count, refreshed on every render (cached).
  function deckQueuePaintViewers() {
    try {
      if (!queueList || !ytQueue.length) return;
      queueList.querySelectorAll('.queue-item').forEach(function(row, idx) {
        var item = ytQueue[idx];
        if (!item || !item.url) return;
        var v = deckVVValue(item.url);
        var live = (typeof liveStatus !== 'undefined' && liveStatus[item.url] === 'on') || v != null;
        try {
          var lab = row.querySelector('.q-label');
          if (lab && live && !lab.querySelector('.live-badge')) {
            lab.insertAdjacentHTML('afterbegin', '<span class="live-badge on">LIVE</span>');
          }
        } catch (e) {}
        var badge = row.querySelector('.q-viewers');
        if (v == null) {
          if (badge) badge.remove();
          deckVVRequest(item.url, item.label);
          return;
        }
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'q-viewers';
          var firstBtn = row.querySelector('button');
          if (firstBtn) row.insertBefore(badge, firstBtn); else row.appendChild(badge);
        }
        badge.textContent = deckVVBadge(v);
        badge.title = deckCompactViewers(v) + ' watching now';
      });
    } catch (e) {}
  }
  var __renderQueueVV = renderQueue;
  renderQueue = function() {
    __renderQueueVV();
    try { deckQueuePaintViewers(); } catch (e) {}
  };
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
    } catch (e) {}
  }
  var __renderRelatedVV = renderRelated;
  renderRelated = function() {
    try { deckRelEnrichItems(); } catch (e) {}
    __renderRelatedVV();
  };
  try { renderQueue(); } catch (e) {}
  try { renderRelated(); } catch (e) {}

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
        setTimeout(() => { try { if (!solo.querySelector('svg')) solo.innerHTML = deckIcon('headphones'); } catch (e) {} }, 0);
      }
    });
  } catch (e) {}
  let deckSlotMoreEl = null;
  function deckSlotMoreClose() {
    const m = deckSlotMoreEl;
    if (!m) return null;
    deckSlotMoreEl = null;
    const a = m._anchor;
    try { m.remove(); } catch (e) {}
    if (a) { a.classList.remove('active'); a.setAttribute('aria-expanded', 'false'); }
    try { frames.forEach(f => f.classList.remove('pc-pop')); } catch (e) {}
    return a;
  }
  function deckSlotMoreOpen(i, anchor) {
    deckSlotMoreClose();
    try { deckCloseSlotMenu(); } catch (e) {}
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu slot-more-menu';
    m.setAttribute('role', 'menu');
    m._anchor = anchor;
    const loaded = (function() { try { return loadedSlotCount(); } catch (e) { return 2; } })();
    const focused = !!(focusMode && activeSlot === i);
    const th = !!(typeof DECK_SLOT_THEATER !== 'undefined' && DECK_SLOT_THEATER.slot === i);
    const item = (act, icon, label, hint, off) => '<button type="button" class="ctx-item" role="menuitem" data-act="' + act + '"' +
      (off ? ' disabled title="' + off + '"' : '') + '>' + (typeof deckIcon === 'function' ? deckIcon(icon) : '') +
      '<span>' + label + '</span>' + (hint ? '<em>' + hint + '</em>' : '') + '</button>';
    // Shortcuts act on the active slot: show them only for it.
    const key = (id) => { try { if (i !== activeSlot) return ''; const c = deckCurrentCombo(id); return c ? deckComboLabel(c) : ''; } catch (e) { return ''; } };
    m.innerHTML =
      item('focus', 'focus', focused ? 'Leave focus' : 'Focus (dim others)', key('focus'), !focused && loaded < 2 ? 'Needs 2+ streams' : '') +
      item('swap', 'shuffle', 'Swap or move…', '', layoutCount < 2 ? 'Needs 2+ slots in the grid' : '') +
      item('theater', 'monitor', th ? 'Leave slot theater' : 'Theater this slot', key('theater-slot'), '');
    document.body.appendChild(m);
    deckSlotMoreEl = m;
    anchor.classList.add('active');
    anchor.setAttribute('aria-expanded', 'true');
    // Keep this slot's toolbar showing while the menu is open.
    try { frames.forEach((f, k) => f.classList.toggle('pc-pop', k === i)); } catch (e) {}
    try {
      const r = anchor.getBoundingClientRect();
      const w = m.offsetWidth, h = m.offsetHeight;
      m.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left))) + 'px';
      m.style.top = Math.round(r.bottom + 6 + h <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - h)) + 'px';
    } catch (e) {}
    m.addEventListener('mousedown', (e) => e.stopPropagation());
    m.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('.ctx-item');
      if (!b || b.disabled) return;
      const act = b.dataset.act;
      deckSlotMoreClose();
      if (act === 'focus') {
        if (focused) { focusMode = false; try { applyFocusMode(); } catch (err) {} }
        else { const fb = frames[i] && frames[i].querySelector('.focus-btn'); if (fb) fb.click(); }
      } else if (act === 'swap') {
        try { deckOpenSlotMenu(i, anchor); } catch (err) {}
      } else if (act === 'theater') {
        try { deckToggleSlotTheater(i); } catch (err) {}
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
    try { const first = m.querySelector('.ctx-item:not([disabled])'); if (first && document.activeElement === anchor) first.focus(); } catch (e) {}
    return m;
  }
  try {
    document.addEventListener('mousedown', (e) => {
      if (!deckSlotMoreEl) return;
      const a = deckSlotMoreEl._anchor;
      if (a && (a === e.target || a.contains(e.target))) return;   // the ⋯ click toggles it
      deckSlotMoreClose();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && deckSlotMoreEl) { const a = deckSlotMoreClose(); try { if (a) a.focus(); } catch (err) {} }
    }, true);
    window.addEventListener('resize', () => deckSlotMoreClose());
  } catch (e) {}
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
      livePoll: (force) => { try { if (force) deckLiveCache = {}; } catch (e) {} return refreshLiveBadgesBatched(); },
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
  } catch (e) {}
  // ——— Watched badges on queue rows, recent chips and Watch Later cards ———
  function deckDecorateWatched() {
    try {
      document.querySelectorAll('#queueList .queue-item').forEach(function(row, idx) {
        const it = ytQueue[idx];
        if (!it || row.querySelector('.watched-badge')) return;
        const b = deckWatchedBadge(it.url);
        // Own line under the title: the narrow rail ellipsizes the title itself.
        if (b) row.insertAdjacentHTML('beforeend', b);
      });
      document.querySelectorAll('#chips .chip[data-url], #historyChips .chip[data-url]').forEach(function(chip) {
        const w = deckWatchInfo(chip.dataset.url);
        chip.classList.toggle('watched', !!w);
        if (w && !chip.querySelector('.watched-dot')) {
          const d = document.createElement('span');
          d.className = 'watched-dot' + (w.done ? ' done' : '');
          d.textContent = w.done ? '✓' : (w.pct != null ? w.pct + '%' : '✓');
          d.title = 'Watched ' + (w.done ? 'to the end' : (w.pct != null ? w.pct + '%' : 'partly')) + ' · last ' + new Date(w.last).toLocaleString();
          chip.appendChild(d);
        }
      });
      document.querySelectorAll('#wlList .wl-card').forEach(function(card, idx) {
        const w0 = watchLater[idx];
        if (!w0 || card.querySelector('.watched-badge')) return;
        const b = deckWatchedBadge(w0.url);
        const sub = card.querySelector('.cc-sub');
        if (b && sub) sub.insertAdjacentHTML('afterend', '<div class="cc-watched">' + b + '</div>');
      });
    } catch (e) {}
  }
  // Outermost wrappers: decorate after every render of these lists.
  (function() {
    const after = (orig) => function() { const r = orig.apply(this, arguments); try { deckDecorateWatched(); } catch (e) {} return r; };
    try { renderQueue = after(renderQueue); } catch (e) {}
    try { renderChips = after(renderChips); } catch (e) {}
    try { renderWL = after(renderWL); } catch (e) {}
    try { deckDecorateWatched(); } catch (e) {}
    setInterval(() => { try { deckDecorateWatched(); } catch (e) {} }, 15000);
  })();
