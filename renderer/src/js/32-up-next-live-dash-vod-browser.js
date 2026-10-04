  // ——— Up next engine v2: related sidebar per slot (YT search / Twitch same-game / Kick same-channel) ———
  var deckRelItems = [];
  var deckRelFor = -1;
  var deckRelPreviewEl = null;
  function deckRelPreviewShow(row, it, e) {
    try {
      deckRelPreviewHide();
      if (!it || (!it.thumb && !(it.title && it.title.length > 24))) return;
      var el = document.createElement('div');
      el.className = 'rel-preview';
      var hostHtml = '';
      try {
        const hu = new URL(it.url || '');
        if (hu.hostname) hostHtml = '<div class="rp-host"><img loading="lazy" alt="" src="https://www.google.com/s2/favicons?domain=' + encodeURIComponent(hu.hostname) + '&sz=64" onerror="this.remove()"><span>' + escHtml(hu.hostname) + '</span></div>';
      } catch (e) {}
      el.innerHTML = (it.thumb ? '<img alt="">' : '') + hostHtml +
        '<div class="rp-title"></div><div class="rp-sub"></div>';
      if (it.thumb) el.querySelector('img').src = it.thumb;
      el.querySelector('.rp-title').textContent = it.title || it.url || '';
      el.querySelector('.rp-sub').textContent = it.sub || '';
      try {
        var _lat = it.liveAt || null;
        if (_lat) {
          var _d = new Date(_lat);
          var _ds = isNaN(_d) ? String(_lat).slice(0, 10) : _d.toLocaleDateString() + ' ' + _d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
          el.querySelector('.rp-sub').textContent += ' · live ' + _ds;
        }
      } catch (e2) {}
      document.body.appendChild(el);
      deckRelPreviewEl = el;
      deckRelPreviewMove(e);
    } catch (err) {}
  }
  function deckRelPreviewMove(e) {
    try {
      const el = deckRelPreviewEl;
      if (!el || !document.contains(el)) return;
      const pad = 12;
      const w = Math.min(300, window.innerWidth - 24);
      const h = el.offsetHeight || 240;
      let x = (e && e.clientX != null ? e.clientX : window.innerWidth / 2) + 16;
      if (x + w > window.innerWidth - 8) x = (e && e.clientX != null ? e.clientX : 0) - w - 16;
      let y = (e && e.clientY != null ? e.clientY : 100) - 20;
      y = Math.max(8, Math.min(y, window.innerHeight - h - 8));
      el.style.left = Math.max(8, x) + 'px';
      el.style.top = y + 'px';
    } catch (err) {}
  }
  function deckRelPreviewHide() {
    try {
      if (deckRelPreviewEl) deckRelPreviewEl.remove();
      deckRelPreviewEl = null;
    } catch (e) { try { deckRelPreviewEl = null; } catch (e2) {} }
  }
  function renderRelated() {
    var list = document.getElementById('relatedList');
    if (!list) return;
    list.innerHTML = '';
    if (deckRelItems === null) {
      list.innerHTML = '<div style="font-size:12px;color:var(--text-faint);padding:6px 0">Loading suggestions…</div>';
      return;
    }
    if (!deckRelItems.length) {
      list.innerHTML = '<div style="font-size:12px;color:var(--text-faint);padding:6px 0">No suggestions for this slot.</div>';
      return;
    }
    deckRelItems.forEach(function(it) {
      if (it.info) {
        var hint = document.createElement('div');
        hint.style.cssText = 'font-size:12px;color:var(--text-faint);padding:6px 0';
        hint.textContent = it.info;
        list.appendChild(hint);
        return;
      }
      var row = document.createElement('div');
      row.className = 'rel-item';
      var tagHtml = '';
      try {
        if (it.tag === 'live' || it.watching) tagHtml = '<span class="rel-tag tag-live">LIVE</span>';
        else if (it.pastLive) tagHtml = '<span class="rel-tag tag-vod" title="A finished live stream, saved as a video">PAST LIVE</span>';
        else if (deckIsShortItem(it)) tagHtml = '<span class="rel-tag tag-video">SHORT</span>';
        else if (it.tag === 'vod') tagHtml = '<span class="rel-tag tag-vod">VOD</span>';
        else if (it.tag === 'video') tagHtml = '<span class="rel-tag tag-video">VIDEO</span>';
        else if (it.tag === 'upcoming') tagHtml = '<span class="rel-tag tag-upcoming">SOON</span>';
      } catch (e) {}
      const showThumb = !!it.thumb;
      row.innerHTML = (showThumb ? '<img loading="lazy" alt="" onerror="this.remove()">' : '') +
        '<div class="rel-meta"><div class="rel-title"><span class="rel-title-text"></span></div>' +
        '<div class="rel-sub">' + tagHtml + '<span class="rel-sub-text"></span></div>' + deckWatchedBadge(it.url) + '</div>' +
        '<button type="button" class="rel-play" title="Play in slot ' + (deckRelFor + 1) + '">▶</button>' +
        '<button type="button" class="rel-queue" title="Add to queue">＋</button>';
      if (showThumb) row.querySelector('img').src = it.thumb;
      try { const w = deckWatchInfo(it.url); if (w && w.done) row.classList.add('watched'); } catch (e) {}
      try {
        row.querySelector('.rel-title-text').textContent = (typeof deckFriendlyLabel === 'function') ? deckFriendlyLabel(it.url, it.title || it.url) : (it.title || it.url);
      } catch (e) { row.querySelector('.rel-title-text').textContent = it.title || it.url; }
      // Views / viewers (live), compact: "Same channel · 3d · 19.5K views".
      // Live rows carry a tagged count the viewer ticker keeps current.
      const subEl = row.querySelector('.rel-sub-text');
      let subTail = (it.views != null && !it.watching ? ' · ' + deckCompactViewers(it.views) + ' views' : '');
      try {
        if (typeof deckMetaLine === 'function' && (it.views != null || it.dur != null) && !it.watching) {
          const segs = deckMetaLine({ views: it.views, durSec: it.dur });
          if (segs.length) subTail = ' · ' + segs.join(' · ');
        }
      } catch (e) {}
      subEl.textContent = (it.sub || '') + subTail;
      try {
        if (typeof rydTag === 'function' && typeof rydVidOf === 'function' && rydVidOf(it.url)) {
          const rs = document.createElement('span');
          rs.innerHTML = ' · ' + rydTag(it.url);
          subEl.appendChild(rs);
        }
      } catch (e) {}
      if (it.views != null && it.watching) {
        subEl.insertAdjacentHTML('beforeend', (it.sub ? ' · ' : '') + '<span data-vv-url="' + escHtml(it.url) + '" data-vv-fmt="watching">' + deckCompactViewers(it.views) + ' watching</span>');
      }
      // Hover: the shared media card (full title, channel, upload date,
      // length, your history); drag: onto a slot or into the media queue.
      try { deckVinfoSeed(it); } catch (e) {}
      row.dataset.tipUrl = it.url;
      row.dataset.dragUrl = it.url;
      row.dataset.tipHint = '▶ plays in slot ' + ((deckRelFor >= 0 ? deckRelFor : activeSlot) + 1) + ' · ＋ or drag to queue';
      row.querySelector('.rel-play').addEventListener('click', function() {
        loadUrl(it.url, deckRelFor >= 0 ? deckRelFor : activeSlot);
      });
      row.querySelector('.rel-queue').addEventListener('click', function() {
        ytQueue.push({ url: it.url, label: it.title || it.url, id: (parseUrl(it.url) || {}).id });
        saveQueue(); renderQueue();
        document.body.classList.remove('queue-hidden');
        let qName = it.title || it.url;
        try { if (typeof deckFriendlyLabel === 'function') qName = deckFriendlyLabel(it.url, qName); } catch (e) {}
        errorLine.textContent = 'Queued: ' + String(qName).slice(0, 60);
      });
      list.appendChild(row);
    });
    try { if (typeof rydPaint === 'function') rydPaint(list); } catch (e) {}
  }

  function deckDashRenderItems() {
    var itemsEl = document.getElementById('dashItems');
    if (!itemsEl) return;
    var q = dashFilter.trim().toLowerCase();
    var list = favorites.filter(function(f) {
      try { if (typeof deckBlockedVideo === 'function' && deckBlockedVideo({ url: f.url, channel: f.label })) return false; } catch (e) {}
      if (!q) return true;
      var m = liveMeta[f.url] || {};
      return String(f.label || '').toLowerCase().indexOf(q) >= 0 || String(m.game || '').toLowerCase().indexOf(q) >= 0;
    });
    var rank = function(f) { var s = liveStatus[f.url]; return s === 'on' ? 0 : (s === 'off' ? 1 : 2); };
    list.sort(function(a, b) {
      if (dashSort === 'viewers') return ((liveMeta[b.url] || {}).viewers || 0) - ((liveMeta[a.url] || {}).viewers || 0);
      if (dashSort === 'name') return String(a.label || '').localeCompare(String(b.label || ''));
      return rank(a) - rank(b);
    });
    itemsEl.innerHTML = list.map(function(f) {
      var st = liveStatus[f.url] || 'unk';
      var badge = st === 'on' ? '<span class="live-badge on">LIVE</span>' : (st === 'off' ? '<span class="live-badge off">OFF</span>' : '<span class="live-badge unk">?</span>');
      var m = liveMeta[f.url] || {};
      var extra = (st === 'on' && m.viewers != null ? '<span class="dash-viewers" data-vv-url="' + escHtml(f.url) + '" data-vv-fmt="watching" title="' + Number(m.viewers).toLocaleString() + ' watching now">' + deckCompactViewers(m.viewers) + ' watching</span>' : '') +
        (m.game ? '<span class="dash-game">' + escHtml(m.game) + '</span>' : '');
      return '<div class="item" data-url="' + String(f.url).replace(/"/g, '&quot;') + '">' + badge + ' ' + deckAvatarTag(f.url, 16) + ' ' +
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis">' + escHtml(f.label) + '</span>' + extra +
        '<button type="button" class="pin-btn" data-url="' + String(f.url).replace(/"/g, '&quot;') + '" style="padding:2px 8px">Play</button></div>';
    }).join('');
    itemsEl.querySelectorAll('button[data-url]').forEach(function(b) {
      b.addEventListener('click', function() { input.value = b.getAttribute('data-url'); loadUrl(b.getAttribute('data-url')); });
    });
  }
  renderLiveDash = function() {
    liveDash.innerHTML = '';
    // Heading + × so the panel says what it is and can be closed where it is.
    var head = document.createElement('div');
    head.className = 'dash-head';
    head.innerHTML = '<b>Who is live?</b><button type="button" class="dash-x" title="Close" aria-label="Close Who is live?">×</button>';
    head.querySelector('.dash-x').addEventListener('click', function() { liveDash.classList.remove('open'); try { liveDashBtn.classList.remove('active'); } catch (e) {} });
    liveDash.appendChild(head);
    if (!favorites.length) {
      var empty = document.createElement('div');
      empty.className = 'dash-empty';
      empty.innerHTML = '<span>No favorites yet — ★ a channel to see it here and get a toast when it goes live.</span><button type="button" class="pin-btn">Browse live categories…</button>';
      empty.querySelector('button').addEventListener('click', function() { try { catOpen(); } catch (e) {} });
      liveDash.appendChild(empty);
      return;
    }
    var bar = document.createElement('div');
    bar.className = 'dash-toolbar';
    bar.innerHTML = '<input type="search" id="dashFilterInput" placeholder="Filter name / game…">' +
      '<select id="dashSortSel"><option value="status">Live first</option><option value="viewers">Viewers ↓</option><option value="name">Name A–Z</option></select>' +
      '<label title="Tray toast + sound + open a free slot when a favorite goes live"><input type="checkbox" id="dashAutoOpenChk"> Auto-open live</label>';
    liveDash.appendChild(bar);
    var fi = bar.querySelector('#dashFilterInput');
    fi.value = dashFilter;
    fi.addEventListener('input', function() { dashFilter = fi.value; deckDashRenderItems(); });
    var so = bar.querySelector('#dashSortSel');
    so.value = dashSort;
    so.addEventListener('change', function() { dashSort = so.value; deckLS('deck_dash_sort', dashSort); deckDashRenderItems(); });
    var ao = bar.querySelector('#dashAutoOpenChk');
    ao.checked = dashAutoOpen;
    ao.addEventListener('change', function() { dashAutoOpen = ao.checked; deckLS('deck_dash_autoopen', dashAutoOpen ? '1' : '0'); });
    var itemsEl = document.createElement('div');
    itemsEl.id = 'dashItems';
    liveDash.appendChild(itemsEl);
    deckDashRenderItems();
  };

  // ——— Live dashboard v2: viewer/game meta, filter + sort, notify-and-auto-open ———
  var liveMeta = {};
  var deckPrevLive = {};
  var dashFilter = '';
  var dashSort = deckLS('deck_dash_sort') || 'status';
  var dashAutoOpen = deckLSBool('deck_dash_autoopen', false);
  async function deckFetchLiveMeta(f) {
    try {
      var p = parseUrl(f.url);
      if (!p) return;
      if (p.kind === 'twitch' && p.channel && appSettings.twitchClientId && window.deck.fetchJson) {
        var r = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(String(p.channel).toLowerCase()));
        var d = r && r.data && r.data.data && r.data.data[0];
        if (d) liveMeta[f.url] = { viewers: d.viewer_count || 0, game: d.game_name || '' };
      } else if (p.kind === 'kick' && p.channel && window.deck.fetchJson) {
        var kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel));
        var ls = kr && kr.data && kr.data.livestream;
        if (ls) liveMeta[f.url] = { viewers: ls.viewer_count || ls.viewers || 0, game: (ls.categories && ls.categories[0] && ls.categories[0].name) || '' };
      } else if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && appSettings.youtubeApiKey && window.deck.fetchJson) {
        const videoId = p.id || (typeof ytLiveVideo !== 'undefined' && ytLiveVideo[f.url]) || '';
        if (videoId) {
          const yr = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=' + encodeURIComponent(videoId) + '&key=' + encodeURIComponent(appSettings.youtubeApiKey));
          const it = yr && yr.data && yr.data.items && yr.data.items[0];
          const v = it && it.liveStreamingDetails && it.liveStreamingDetails.concurrentViewers;
          if (v != null) liveMeta[f.url] = { viewers: +v || 0, game: '' };
        }
      }
    } catch (e) {}
  }
  function deckOnFavWentLive(f) {
    let openedSlot = -1;
    let favAv = null, favPlat = '';
    try { favPlat = (typeof deckPlatOf === 'function') ? deckPlatOf(f.url) : ''; } catch (e) {}
    try { if (typeof avatarCacheGet === 'function') favAv = avatarCacheGet(f.url) || null; } catch (e) {}
    var favLiveName = function(ff) {
      var n = (ff && ff.label) || (ff && ff.url) || '';
      try { if (typeof deckFriendlyLabel === 'function') n = deckFriendlyLabel(ff.url, n); } catch (e) {}
      return n;
    };
    // The panel type (live chat vs replay) depends on live status — a flip
    // to live must rebuild chats so a stale replay panel becomes live chat.
    try { refreshChats(); } catch (e) {}
    if (dashAutoOpen) {
      var slot = deck26FreeSlot();
      if (slot < 0) slot = activeSlot;
      try { ensureLayoutForSlot(slot); } catch (e) {}
      loadUrl(f.url, slot);
      openedSlot = slot;
      errorLine.textContent = '🔴 Auto-opened ' + favLiveName(f) + ' (went live).';
      try { if (typeof deckToast === 'function') deckToast(errorLine.textContent, 'info', { avatar: favAv, platform: favPlat }); } catch (e) {}
    } else {
      errorLine.textContent = '🔴 ' + favLiveName(f) + ' just went live!';
      try { if (typeof deckToast === 'function') deckToast(errorLine.textContent, 'info', { avatar: favAv, platform: favPlat }); } catch (e) {}
    }
    try {
      const meta = (typeof liveMeta !== 'undefined' && liveMeta[f.url]) || {};
      let thumb = null;
      try {
        if (typeof avatarCacheGet === 'function') thumb = avatarCacheGet(f.url) || null;
      } catch (e) {}
      if (typeof deckNotify === 'function') deckNotify({
        title: (f.label || 'Favorite') + ' is live',
        body: 'Deck favorite just went live — click to open.',
        url: f.url, slot: openedSlot,
        viewers: (meta.viewers != null) ? meta.viewers : null,
        game: meta.game || null,
        thumbUrl: thumb,
        avatar: thumb
      });
    } catch (e) {}
    deck26Beep();
  }
  var __refreshLiveBadgesV26 = refreshLiveBadges;
  refreshLiveBadges = async function() {
    await __refreshLiveBadgesV26();
    try {
      await Promise.all(favorites.filter(function(f) { return liveStatus[f.url] === 'on'; }).map(deckFetchLiveMeta));
      favorites.forEach(function(f) {
        var now = liveStatus[f.url];
        var was = deckPrevLive[f.url];
        if (now === 'on' && was && was !== 'on') deckOnFavWentLive(f);
        if (now !== 'on') delete liveMeta[f.url];
        deckPrevLive[f.url] = now;
      });
      renderFavorites();
      if (liveDash.classList.contains('open')) renderLiveDash();
      try { deckSlotStatsPaint(); } catch (e) {}
      try { deckChatViewerPaint(); } catch (e) {}
    } catch (e) {}
  };

  async function deckVodBrowserOpen() {
    try {
      var s = slots[activeSlot];
      var p = s && s.parsed ? s.parsed : (s && s.url ? parseUrl(s.url) : null);
      if (!p) { errorLine.textContent = 'VOD browser needs a loaded slot (Twitch/Kick channel or YouTube video).'; return; }
      var body = deck26Modal('VOD browser', 780);
      var bar = document.createElement('div');
      bar.className = 'dash-toolbar';
      bar.innerHTML = '<label>From <input type="date" id="vodFrom"></label>' +
        '<label>To <input type="date" id="vodTo"></label>' +
        '<label>Min <input type="number" id="vodMin" min="0" placeholder="0" style="width:56px">m</label>' +
        '<label>Max <input type="number" id="vodMax" min="0" placeholder="∞" style="width:56px">m</label>' +
        '<select id="vodSort"><option value="date">Newest</option><option value="views">Views ↓</option><option value="duration">Longest</option></select>' +
        '<button type="button" class="fx-modal-btn" id="vodReload">Apply</button>';
      body.appendChild(bar);
      var grid = document.createElement('div');
      grid.className = 'vod-grid';
      grid.id = 'vodGrid';
      grid.innerHTML = '<p class="hint">Loading VODs…</p>';
      body.appendChild(grid);
      bar.querySelector('#vodFrom').value = deckVodState.from;
      bar.querySelector('#vodTo').value = deckVodState.to;
      bar.querySelector('#vodMin').value = deckVodState.minMin || '';
      bar.querySelector('#vodMax').value = deckVodState.maxMin || '';
      bar.querySelector('#vodSort').value = deckVodState.sort;
      bar.querySelector('#vodReload').addEventListener('click', function() {
        deckVodState.from = bar.querySelector('#vodFrom').value;
        deckVodState.to = bar.querySelector('#vodTo').value;
        deckVodState.minMin = parseInt(bar.querySelector('#vodMin').value, 10) || 0;
        deckVodState.maxMin = parseInt(bar.querySelector('#vodMax').value, 10) || 0;
        deckVodState.sort = bar.querySelector('#vodSort').value;
        deckVodRenderGrid();
      });
      try {
        deckVodKeyfreeNote = false;
        deckVodState.items = await deckVodFetch(p);
      } catch (e) {
        grid.innerHTML = '';
        var hint = document.createElement('p');
        hint.className = 'hint';
        hint.textContent = String((e && e.message) || e);
        grid.appendChild(hint);
        return;
      }
      deckVodRenderGrid();
    } catch (e) { errorLine.textContent = 'VOD browser failed: ' + String((e && e.message) || e).slice(0, 100); }
  }
  try {
    var oldVodBtn = document.getElementById('vodBrowserBtn');
    if (oldVodBtn) {
      var newVodBtn = oldVodBtn.cloneNode(true);
      oldVodBtn.parentNode.replaceChild(newVodBtn, oldVodBtn);
      newVodBtn.textContent = 'VOD browser (grid + filters)';
      newVodBtn.addEventListener('click', function() { deckVodBrowserOpen(); });
    }
  } catch (e) {}

  async function deckVodFetch(p) {
    var out = [];
    try {
      if (p && !p.channel && p.video && deckVodChannel[p.video]) p = Object.assign({}, p, { channel: deckVodChannel[p.video] });
    } catch (e) {}
    if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && p.channel) {
      if (!appSettings.twitchClientId) throw new Error('Twitch VODs need a Client-ID in Settings.');
      var ur = await window.deck.fetchJson('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(String(p.channel).toLowerCase()));
      var u0 = ur && ur.data && ur.data.data && ur.data.data[0];
      if (!u0) throw new Error('Twitch user not found.');
      var vr = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?user_id=' + encodeURIComponent(u0.id) + '&type=archive&first=40');
      ((vr && vr.data && vr.data.data) || []).forEach(function(v) {
        out.push({ url: 'https://www.twitch.tv/videos/' + v.id, title: v.title, ts: Date.parse(v.published_at || v.created_at || '') || 0, liveAt: (v.created_at || v.published_at || null),
          dur: deckVodParseTwitchDur(v.duration), views: v.view_count != null ? v.view_count : null,
          thumb: (v.thumbnail_url || '').replace('%{width}', '320').replace('%{height}', '180') });
      });
    } else if ((p.kind === 'kick' || p.kind === 'kick-vod') && p.channel) {
      var kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel) + '/videos');
      var karr = (kr && kr.data) || [];
      if (!Array.isArray(karr)) karr = [];
      karr.slice(0, 40).forEach(function(v) {
        var th = v.thumbnail && (v.thumbnail.src || v.thumbnail.url || (typeof v.thumbnail === 'string' ? v.thumbnail : ''));
        // The playable id is video.uuid (the top-level slug does not open).
        out.push({ url: 'https://kick.com/' + p.channel + '/videos/' + ((v.video && v.video.uuid) || v.uuid || v.slug || v.id || ''), title: v.title || v.session_title || 'Kick VOD',
          ts: Date.parse(v.created_at || '') || 0, liveAt: (v.created_at || v.published_at || null), dur: Math.round((v.duration || 0) / 1000), views: v.views != null ? v.views : (v.video && v.video.views != null ? v.video.views : null), thumb: th || '' });
      });
    } else if (p.kind === 'youtube' || p.kind === 'youtube-channel') {
      var key = String(appSettings.youtubeApiKey || '').trim();
      var chId = p.channelId || null;
      if (!chId && p.id && key) {
        var dv = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/videos?part=snippet&id=' + encodeURIComponent(p.id) + '&key=' + encodeURIComponent(key));
        chId = dv && dv.data && dv.data.items && dv.data.items[0] && dv.data.items[0].snippet && dv.data.items[0].snippet.channelId;
      }
      if (!chId && !key && window.deck.fetchText) {
        // Key-free channel resolution: scrape the channelId off the page.
        try {
          var pageUrl = null;
          if (/^UC[A-Za-z0-9_-]{10,}$/.test(p.channelId || '')) pageUrl = null;
          if (!pageUrl && p.id) pageUrl = 'https://www.youtube.com/watch?v=' + encodeURIComponent(p.id);
          if (!pageUrl && p.handle) pageUrl = 'https://www.youtube.com/@' + encodeURIComponent(p.handle);
          else if (!pageUrl && p.legacy) pageUrl = 'https://www.youtube.com/user/' + encodeURIComponent(p.legacy);
          else if (!pageUrl && p.channelId) pageUrl = 'https://www.youtube.com/channel/' + encodeURIComponent(p.channelId);
          if (pageUrl) {
            var pg = await window.deck.fetchText(pageUrl);
            var ph = pg && pg.text ? pg.text : '';
            var cm = ph.match(/"channelId":"(UC[A-Za-z0-9_-]{10,})"/) || ph.match(/"externalId":"(UC[A-Za-z0-9_-]{10,})"/);
            if (cm) chId = cm[1];
          }
        } catch (e) {}
      }
      if (!chId) throw new Error('Could not resolve the channel.');
      if (!key) {
        // Key-free listing via the channel RSS feed (newest ~15). No
        // durations/views without the API — sorts by date work, the rest
        // show a note instead of failing.
        var rss = await window.deck.fetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(chId));
        var rx = rss && rss.text ? rss.text : '';
        if (/sorry|unusual traffic/i.test(rx)) throw new Error('YouTube is rate-limiting Deck — add an API key in Settings.');
        var entries = rx.match(/<entry>[\s\S]*?<\/entry>/g) || [];
        var dec = function(s) { return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'"); };
        entries.forEach(function(en) {
          var idm = en.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
          if (!idm) return;
          var tm = en.match(/<title>([^<]*)<\/title>/);
          var pm = en.match(/<published>([^<]*)<\/published>/);
          out.push({ url: 'https://www.youtube.com/watch?v=' + idm[1], title: dec(tm && tm[1]) || idm[1],
            ts: (pm && Date.parse(pm[1])) || 0, dur: 0, views: null,
            thumb: 'https://i.ytimg.com/vi/' + idm[1] + '/mqdefault.jpg' });
        });
        if (!out.length) throw new Error('No videos in the channel feed.');
        deckVodKeyfreeNote = true;
        return out;
      }
      var sr = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=date&maxResults=25&channelId=' + encodeURIComponent(chId) + '&key=' + encodeURIComponent(key));
      var ids = ((sr && sr.data && sr.data.items) || []).map(function(it) { return it.id && it.id.videoId; }).filter(Boolean);
      if (ids.length) {
        var dr = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics,snippet&id=' + ids.map(encodeURIComponent).join(',') + '&key=' + encodeURIComponent(key));
        ((dr && dr.data && dr.data.items) || []).forEach(function(v) {
          out.push({ url: 'https://www.youtube.com/watch?v=' + v.id, title: v.snippet && v.snippet.title,
            ts: Date.parse(v.snippet && v.snippet.publishedAt || '') || 0,
            dur: deckVodParseIsoDur(v.contentDetails && v.contentDetails.duration),
            views: v.statistics && v.statistics.viewCount != null ? +v.statistics.viewCount : null,
            thumb: 'https://i.ytimg.com/vi/' + v.id + '/mqdefault.jpg' });
        });
      }
    } else {
      throw new Error('VOD browser needs a Twitch/Kick channel or YouTube video in the active slot.');
    }
    return out;
  }

  // ——— VOD browser v2: thumbnail grid + date-range / duration / views filters ———
  var deckVodState = { items: [], sort: 'date', from: '', to: '', minMin: 0, maxMin: 0 };
  var deckVodKeyfreeNote = false;
  function deckVodParseTwitchDur(s) {
    var m = /(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/.exec(String(s || ''));
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }
  function deckVodParseIsoDur(s) {
    var m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(String(s || ''));
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }
  function deckVodFiltered() {
    var items = deckVodState.items.slice();
    var from = deckVodState.from ? new Date(deckVodState.from + 'T00:00:00').getTime() : 0;
    var to = deckVodState.to ? new Date(deckVodState.to + 'T23:59:59').getTime() : 0;
    if (from) items = items.filter(function(v) { return (v.ts || 0) >= from; });
    if (to) items = items.filter(function(v) { return (v.ts || 0) <= to; });
    if (deckVodState.minMin > 0) items = items.filter(function(v) { return (v.dur || 0) >= deckVodState.minMin * 60; });
    if (deckVodState.maxMin > 0) items = items.filter(function(v) { return (v.dur || 0) <= deckVodState.maxMin * 60; });
    if (deckVodState.sort === 'views') items.sort(function(a, b) { return (b.views || 0) - (a.views || 0); });
    else if (deckVodState.sort === 'duration') items.sort(function(a, b) { return (b.dur || 0) - (a.dur || 0); });
    else items.sort(function(a, b) { return (b.ts || 0) - (a.ts || 0); });
    return items;
  }
  function deckVodRenderGrid() {
    var grid = document.getElementById('vodGrid');
    if (!grid) return;
    var items = deckVodFiltered();
    grid.innerHTML = '';
    if (deckVodKeyfreeNote) {
      var note = document.createElement('p');
      note.className = 'hint';
      note.textContent = 'Key-free listing: dates only — add a YouTube API key in Settings for views + durations (Views/Longest sort needs them).';
      grid.appendChild(note);
    }
    if (!items.length) { grid.innerHTML += '<p class="hint">No VODs match these filters.</p>'; return; }
    items.slice(0, 60).forEach(function(v) {
      var card = document.createElement('div');
      card.className = 'vod-card';
      card.innerHTML = (v.thumb ? '<img loading="lazy" alt="">' : '') + deckWatchedBar(v.url) +
        '<div class="vod-meta"><div class="vod-title"></div><div class="vod-sub"><span>' +
        (v.dur ? fmtTime(v.dur) : '—') + '</span><span>' + (v.views != null ? v.views + ' views' : '') + '</span><span>' +
        (v.ts ? new Date(v.ts).toLocaleDateString() : '') + '</span></div>' + deckWatchedBadge(v.url) + '</div>';
      if (v.thumb) card.querySelector('img').src = v.thumb;
      card.querySelector('.vod-title').textContent = v.title || v.url;
      try { deckVinfoSet(v.url, { title: v.title, pubMs: v.ts || null, durSec: v.dur || null, thumb: v.thumb }); } catch (e) {}
      card.dataset.tipUrl = v.url;
      card.dataset.tipHint = 'Click to play in slot ' + (activeSlot + 1);
      card.addEventListener('click', function() {
        loadUrl(v.url, activeSlot);
        var back = document.getElementById('fxModal');
        if (back) back.classList.remove('open');
      });
      grid.appendChild(card);
    });
  }

