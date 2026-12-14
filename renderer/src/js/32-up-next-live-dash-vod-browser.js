  // ——— Up next engine v2: related sidebar per slot (YT search / Twitch same-game / Kick same-channel) ———
  var deckRelItems = [];
  var deckRelFor = -1;
  var deckRelPreviewEl = null;
  var deckRelFetchGen = 0;
  const deckRelLiveCache = new Map();
  function deckRelInvalidateLives() {
    deckRelLiveCache.forEach(entry => { entry.at = 0; });
  }
  function deckRelPrioritize(items, limit) {
    const live = [], rest = [], seen = new Set();
    (items || []).forEach(it => {
      if (!it) return;
      let key = it.url;
      try { if (key) key = deckCanonUrl(key); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:15', e); }
      if (key && seen.has(key)) return;
      if (key) seen.add(key);
      (it.channelLive ? live : rest).push(it);
    });
    // The ordinary suggestion limit never drops a channel's live streams.
    return live.concat(rest.slice(0, limit));
  }
  async function deckRelChannelLives(p) {
    if (!p || !window.deck) return null;
    const platform = p.kind === 'youtube' || p.kind === 'youtube-channel' ? 'youtube' :
      p.kind === 'twitch' || p.kind === 'twitch-vod' ? 'twitch' : p.kind === 'kick' || p.kind === 'kick-vod' ? 'kick' : '';
    let target = platform === 'youtube' ? p.channelId || (p.handle ? '@' + p.handle : p.legacy ? '@' + p.legacy : p.id) : p.channel;
    if (!target && platform === 'twitch' && p.video && window.deck.twitchPublic) {
      try { const owner = await window.deck.twitchPublic({ op: 'owner', video: p.video }); if (owner && owner.ok) target = owner.login; } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:29', e); }
    }
    if (!platform || !target) return null;
    const key = platform + ':' + String(target).toLowerCase();
    const hit = deckRelLiveCache.get(key);
    if (hit && hit.promise) return hit.promise;
    if (hit && Date.now() - hit.at < 30000) return hit.data;
    const promise = (async () => {
      const items = [];
      if (platform === 'youtube' && window.deck.ytChannelTab) {
        let continuation, channel = null;
        const tokens = new Set();
        do {
          const r = await window.deck.ytChannelTab({ target, tab: 'streams', sort: 'latest', continuation });
          if (!r || !r.ok) return null;
          channel = r.channel || channel;
          const live = (r.items || []).filter(v => v.live && !v.upcoming);
          live.forEach(v => items.push({ url: v.url || 'https://www.youtube.com/watch?v=' + v.id,
            title: v.title, thumb: v.thumb, views: v.views, watching: true, tag: 'live', channelLive: true,
            liveChannelKey: key, channel: channel && channel.title || '', channelId: channel && channel.id || '', sub: 'Same channel · LIVE' }));
          // Live streams precede the archives. Continue while the live group
          // spans pages; a repeated token must never cause an endless request.
          continuation = live.length ? r.continuation : null;
          if (continuation && tokens.has(continuation)) break;
          if (continuation) tokens.add(continuation);
        } while (continuation);
        if (!items.length && window.deck.ytChannelLive) {
          const r = await window.deck.ytChannelLive(channel && channel.id || target);
          if (r && r.ok && !r.limited && r.live && r.videoId) items.push({ url: 'https://www.youtube.com/watch?v=' + r.videoId,
            title: channel && channel.title || 'Live stream', views: r.viewers, watching: true, tag: 'live', channelLive: true,
            liveChannelKey: key, channel: channel && channel.title || '', channelId: channel && channel.id || '', sub: 'Same channel · LIVE' });
          else if (!r || !r.ok || r.limited) return null;
        }
      } else if (platform !== 'youtube' && typeof deckLVFetch === 'function') {
        const url = platform === 'twitch' ? 'https://www.twitch.tv/' + target : 'https://kick.com/' + target;
        const r = await deckLVFetch(url);
        if (!r) return null;
        if (r.live) items.push({ url, title: r.title || target, views: r.viewers, watching: true, tag: 'live',
          channelLive: true, liveChannelKey: key, channel: target, sub: 'Same channel · LIVE' });
      } else return null;
      const result = { key, items: deckRelPrioritize(items, 0) };
      result.items.forEach(it => { try { liveStatus[it.url] = 'on'; deckVinfoSeed(it); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:70', e); } });
      return result;
    })().catch(() => null);
    deckRelLiveCache.set(key, { promise });
    if (deckRelLiveCache.size > 24) deckRelLiveCache.delete(deckRelLiveCache.keys().next().value);
    const result = await promise;
    const data = result || hit && hit.data || null;
    deckRelLiveCache.set(key, { at: Date.now() - (result ? 0 : 25000), data });
    if (deckRelLiveCache.size > 24) deckRelLiveCache.delete(deckRelLiveCache.keys().next().value);
    return data;
  }
  async function deckRelRefreshLives() {
    const panel = document.getElementById('relatedPanel');
    const index = deckRelFor >= 0 ? deckRelFor : activeSlot;
    const s = slots[index], gen = deckRelFetchGen;
    if (!panel || panel.style.display === 'none' || document.hidden || !s || !Array.isArray(deckRelItems)) return;
    const url = s.url;
    if ((s.parsed && s.parsed.kind === 'local') || (typeof deckLocalReal === 'function' && deckLocalReal(url))) return;
    const contexts = [{ parsed: s.parsed }];
    try {
      const channel = deckSlotChannel(index);
      const suggest = typeof deckSuggestCrossPlatformChannels === 'function'
        ? deckSuggestCrossPlatformChannels(channel && channel.platform, channel && channel.id, 3)
        : (deckRememberChannels() && channel ? deckSuggestChannels(channel.platform, channel.id) : []);
      suggest.forEach(c => contexts.push({
        parsed: { kind: c.platform === 'youtube' ? 'youtube-channel' : c.platform, channel: c.id, channelId: c.platform === 'youtube' ? c.id : undefined },
        name: c.name || c.id
      }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:96', e); }
    const results = await Promise.all(contexts.map(async context => {
      const result = await deckRelChannelLives(context.parsed);
      if (!result) return null;
      return { key: result.key, items: result.items.map(it => context.name ? Object.assign({}, it, {
        fromWatched: true, sub: 'Channel you watch · ' + context.name
      }) : it) };
    }));
    if (gen !== deckRelFetchGen || !slots[index] || slots[index].url !== url || !Array.isArray(deckRelItems)) return;
    const fresh = results.filter(Boolean), keys = new Set(fresh.map(result => result.key));
    if (!fresh.length) return;
    const keep = deckRelItems.filter(it => !it.channelLive || !keys.has(it.liveChannelKey));
    deckRelItems = deckRelPrioritize(fresh.flatMap(result => result.items).concat(keep), 60);
    renderRelated();
  }
  setInterval(() => { deckRelRefreshLives().catch(() => {}); }, 30000);
  try { Object.assign(window.__deck25, { relRefreshLives: () => { deckRelInvalidateLives(); return deckRelRefreshLives(); } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:112', e); }
  var deckRelFilter = 'all';
  try {
    const saved = localStorage.getItem('deck_upnext_filter_v1');
    if (['all', 'live', 'past-live', 'vod'].includes(saved)) deckRelFilter = saved;
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:117', e); }
  // One classification serves the filter, badges and autoplay. Provider
  // flags take precedence over URL fallbacks and cached metadata.
  function deckRelContentType(it) {
    if (!it || it.info || !it.url) return 'other';
    if (it.upcoming || it.tag === 'upcoming') return 'upcoming';
    if (it.tag === 'live' || it.watching || it.live === true) return 'live';
    if (it.pastLive || it.tag === 'past-live') return 'past-live';
    try {
      const meta = typeof deckVinfoGet === 'function' ? deckVinfoGet(it.url) : null;
      if (it.pastLive == null && meta && meta.pastLive) return 'past-live';
      const p = parseUrl(it.url);
      const k = p && p.kind;
      if (k === 'twitch-vod' || k === 'kick-vod') return it.pastLive === false ? 'vod' : 'past-live';
      if (['twitch', 'kick', 'trovo', 'rumble', 'facebook'].includes(k)) {
        return typeof liveStatus !== 'undefined' && liveStatus[it.url] === 'off' ? 'other' : 'live';
      }
      if (typeof liveStatus !== 'undefined' && liveStatus[it.url] === 'on') return 'live';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:135', e); }
    return 'vod';
  }
  function deckRelVisibleItems(items) {
    return (Array.isArray(items) ? items : []).filter(it => it && (it.info ||
      (it.url && !deckRelAlreadyWatching(it) && (deckRelFilter === 'all' || deckRelContentType(it) === deckRelFilter))));
  }
  function deckRelAlreadyWatching(it) {
    if (deckRelContentType(it) !== 'live') return false;
    let candidate = null;
    try { candidate = parseUrl(it.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:145', e); }
    return slots.some(s => {
      if (!s || !s.url) return false;
      try {
        if (deckCanonUrl(s.url) === deckCanonUrl(it.url)) return true;
        const p = s.parsed || parseUrl(s.url);
        if (candidate && candidate.kind === 'youtube' && candidate.id && p && p.id === candidate.id && /^youtube/.test(p.kind)) return true;
        if (candidate && p && ['twitch', 'kick'].includes(candidate.kind) && p.kind === candidate.kind && candidate.channel && p.channel) {
          return candidate.channel.toLowerCase() === p.channel.toLowerCase();
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:155', e); }
      return false;
    });
  }
  // Slot changes refresh the view, while the full candidate list stays intact
  // so closing a stream makes it eligible again without a provider request.
  let deckRelPlayingSignature = '', deckRelPlayingTimer = null;
  const __chromeRelatedPlaying = updateSlotChrome;
  updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return;
    const result = __chromeRelatedPlaying.apply(this, arguments);
    const signature = slots.map(s => s ? s.url + '|' + (s.parsed && s.parsed.id || '') : '').join('\n');
    if (signature !== deckRelPlayingSignature) {
      deckRelPlayingSignature = signature;
      if (deckRelPlayingTimer == null) deckRelPlayingTimer = setTimeout(() => {
        deckRelPlayingTimer = null;
        const panel = document.getElementById('relatedPanel');
        if (panel && panel.style.display !== 'none') renderRelated();
      }, 100);
    }
    return result;
  };
  function deckRelPaintFilter() {
    document.querySelectorAll('#relatedFilters [data-rel-filter]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.relFilter === deckRelFilter));
    });
  }
  try {
    const filters = document.getElementById('relatedFilters');
    if (filters) filters.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rel-filter]');
      if (!b || !filters.contains(b)) return;
      deckRelFilter = b.dataset.relFilter;
      try { localStorage.setItem('deck_upnext_filter_v1', deckRelFilter); } catch (err) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:187', err); }
      deckRelPreviewHide();
      renderRelated();
      const list = document.getElementById('relatedList');
      if (list) list.scrollTop = 0;
    });
    deckRelPaintFilter();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:194', e); }
  function deckRelPreviewShow(row, it, e) {
    try {
      deckRelPreviewHide();
      if (!it || (!it.thumb && !(it.title && it.title.length > 24))) return;
      var el = document.createElement('div');
      el.className = 'rel-preview';
      var hostHtml = '';
      try {
        const hu = new URL(it.url || '');
        if (hu.hostname) hostHtml = '<div class="rp-host"><img loading="lazy" alt="" src="https://www.google.com/s2/favicons?domain=' + encodeURIComponent(hu.hostname) + '&sz=64" data-remove-on-error="1"><span>' + escHtml(hu.hostname) + '</span></div>';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:205', e); }
      el.innerHTML = (it.thumb ? '<img loading="lazy" alt="">' : '') + hostHtml +
        '<div class="rp-title"></div><div class="rp-sub"></div>';
      if (it.thumb) el.querySelector('img').src = it.thumb;
      el.querySelector('.rp-title').textContent = it.title || it.url || '';
      el.querySelector('.rp-sub').textContent = it.sub || '';
      try {
        var _lat = it.liveAt || null;
        if (_lat) {
          var _d = new Date(_lat);
          var _ds = isNaN(_d) ? String(_lat).slice(0, 10) : deckDate(_d) + ' ' + deckTime(_d);
          el.querySelector('.rp-sub').textContent += ' · live ' + _ds;
        }
      } catch (e2) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:218', e2); }
      document.body.appendChild(el);
      deckRelPreviewEl = el;
      deckRelPreviewMove(e);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:222', err); }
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
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:237', err); }
  }
  function deckRelPreviewHide() {
    try {
      if (deckRelPreviewEl) deckRelPreviewEl.remove();
      deckRelPreviewEl = null;
    } catch (e) { try { deckRelPreviewEl = null; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:243', e2); } }
  }
  function renderRelated() { if(!DeckPanelRuntime.owns('upnext'))return;
    var list = document.getElementById('relatedList');
    if (!list) return;
    deckRelPaintFilter();
    try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:249', e); }
    list.innerHTML = '';
    if (deckRelItems === null) {
      list.innerHTML = '<div class="rel-empty" role="status">Loading suggestions…</div>';
      return;
    }
    const visible = deckRelVisibleItems(deckRelItems);
    if (!visible.some(it => !it.info && it.url)) {
      const names = { live: 'live streams', 'past-live': 'past live streams', vod: 'VODs' };
      const empty = document.createElement('div');
      empty.className = 'rel-empty';
      empty.setAttribute('role', 'status');
      empty.textContent = deckRelFilter === 'all' ? 'No suggestions for this slot.' :
        'No ' + names[deckRelFilter] + ' in these suggestions. Choose All or refresh.';
      // A source with no related feed (local file, website…) says so once,
      // without a Refresh that can never find anything.
      const unsupported = deckRelFilter === 'all' && visible.find(it => it.info && /work for/.test(it.info));
      if (unsupported) empty.replaceChildren(duEmpty('↗', 'No suggestions here. ' + unsupported.info));
      else empty.replaceChildren(duEmpty('↗', empty.textContent, 'Refresh', () => { Promise.resolve(deckRelatedFetch(activeSlot)).then(renderRelated).catch(e => deckWarn('related.refresh', e)); }));
      list.appendChild(empty);
      if (unsupported) return;
    }
    const watchSnapshot = deckWatchSnapshot();
    visible.forEach(function(it) {
      if (it.info) {
        var hint = document.createElement('div');
        hint.style.cssText = 'font-size:calc(12px * var(--font-scale, 1));color:var(--text-faint);padding:6px 0';
        hint.textContent = it.info;
        list.appendChild(hint);
        return;
      }
      var row = document.createElement('div');
      row.className = 'rel-item';
      const contentType = deckRelContentType(it);
      row.dataset.contentType = contentType;
      var tagHtml = '';
      try {
        if (contentType === 'live') tagHtml = '<span class="rel-tag tag-live">LIVE</span>';
        else if (contentType === 'past-live') tagHtml = '<span class="rel-tag tag-vod" title="A finished live stream, saved as a video">PAST LIVE</span>';
        else if (deckIsShortItem(it)) tagHtml = '<span class="rel-tag tag-video">SHORT</span>';
        else if (it.tag === 'vod') tagHtml = '<span class="rel-tag tag-vod">VOD</span>';
        else if (it.tag === 'video') tagHtml = '<span class="rel-tag tag-video">VIDEO</span>';
        else if (it.tag === 'upcoming') tagHtml = '<span class="rel-tag tag-upcoming">SOON</span>';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:286', e); }
      const showThumb = !!it.thumb;
      let placeholderIcon = '▶';
      try { placeholderIcon = deckPlatSvg(deckPlatOf(it.url)) || placeholderIcon; } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:289', e); }
      row.innerHTML = (showThumb ? '<img loading="lazy" alt="" data-reveal-next-on-error="1">' : '') +
        '<span class="rel-thumb-empty" aria-hidden="true"' + (showThumb ? ' hidden' : '') + '>' + placeholderIcon + '</span>' +
        '<div class="rel-meta"><div class="rel-title"><span class="rel-title-text"></span></div>' +
        '<div class="rel-sub">' + (function() { try { return (typeof deckSiteIcon === 'function') ? deckSiteIcon(it.url, null, 'dk-plat-inline') : ''; } catch (e) { return ''; } })() + tagHtml + '<span class="rel-sub-text"></span></div>' + deckWatchedBadge(it.url, watchSnapshot) + '</div>' +
        '<div class="rel-acts"><button type="button" class="rel-play" aria-label="Play suggestion" title="Play in slot ' + ((deckRelFor >= 0 ? deckRelFor : activeSlot) + 1) + '">▶</button>' +
        '<button type="button" class="rel-queue" aria-label="Add to Media library or Media queue" title="Add to Media library or Media queue">＋</button></div>';
      if (showThumb) row.querySelector('img').src = it.thumb;
      try { const w = deckWatchInfo(it.url, watchSnapshot); if (w && w.done) row.classList.add('watched'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:297', e); }
      try {
        row.querySelector('.rel-title-text').textContent = (typeof deckFriendlyLabel === 'function') ? deckFriendlyLabel(it.url, it.title || it.url) : (it.title || it.url);
      } catch (e) { row.querySelector('.rel-title-text').textContent = it.title || it.url; }
      // Views / viewers (live), compact: "Same channel · 3d · 19.5K views".
      // Live rows carry a tagged count the viewer ticker keeps current.
      const subEl = row.querySelector('.rel-sub-text');
      try { deckVinfoSeed(it); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:304', e); }
      let displaySub = String(it.sub || '').replace(/^Channel you watch\s*·\s*/i, '');
      if (contentType === 'live') displaySub = displaySub.replace(/^LIVE\s*·\s*/i, '');
      subEl.innerHTML = displaySub ? '<span class="media-fact">' + escHtml(displaySub) + '</span>' : '';
      if (contentType !== 'live') {
        subEl.insertAdjacentHTML('beforeend', deckViewsHtml(it.url, it.views != null ? it.views : it.viewCount));
        if (it.dur > 0) subEl.insertAdjacentHTML('beforeend', '<span class="media-fact">' + escHtml(fmtTime(it.dur)) + '</span>');
      }
      subEl.title = subEl.textContent;
      try {
        if (typeof rydTag === 'function' && typeof rydVidOf === 'function' && rydVidOf(it.url)) {
          const rs = document.createElement('span');
          rs.innerHTML = ' · ' + rydTag(it.url);
          subEl.appendChild(rs);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:319', e); }
      if (it.views != null && contentType === 'live') {
        subEl.insertAdjacentHTML('beforeend', (it.sub ? ' · ' : '') + '<span data-vv-url="' + escHtml(it.url) + '" data-vv-fmt="watching">' + deckCompactViewers(it.views) + ' watching</span>');
      }
      // Hover: the shared media card (full title, channel, upload date,
      // length, your history); drag: onto a slot or into the media queue.
      try { deckVinfoSeed(it); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:325', e); }
      row.dataset.tipUrl = it.url;
      if(contentType!=='live'){try{deckCardUploadDate(row,it.url);deckVideoFactsObserve(row);} catch (_e) { deckDebugCatch('32-up-next-live-dash-vod-browser', _e); } }
      row.dataset.dragUrl = it.url;
      row._it = it;
      row.dataset.tipHint = '▶ plays in slot ' + ((deckRelFor >= 0 ? deckRelFor : activeSlot) + 1) + ' · ＋ or drag to queue';
      row.draggable = true;
      row.addEventListener('dragstart', function(ev) {
        try {
          ev.dataTransfer.setData('text/plain', it.url);
          ev.dataTransfer.effectAllowed = 'copy';
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:335', err); }
      });
      row.querySelector('.rel-play').addEventListener('click', function() {
        loadUrl(it.url, deckRelFor >= 0 ? deckRelFor : activeSlot);
      });
      // ＋ / ✓: toggles queue membership and follows queue changes elsewhere.
      deckQueueBtnBind(row.querySelector('.rel-queue'), it.url, it.title || it.url);
      list.appendChild(row);
    });
    try { if (typeof rydPaint === 'function') rydPaint(list); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:350', e); }
    // Hover-play: muted in-thumb previews for suggestion rows.
    try {
      if (typeof deckHoverWire === 'function') deckHoverWire(list, {
        cardSel: '.rel-item', imgSel: 'img',
        urlOf: (row) => { try { return row.dataset.tipUrl || null; } catch (e) { return null; } },
        itemOf: (row) => { try { return row._it || null; } catch (e) { return null; } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:358', e); }
  }

  // Live dashboard removed (the "Who is live?" panel + button): live status
  // still flows to favorite badges, toasts, tray and automation.
  // ——— Live meta for badges/toasts: viewer/game counts per live favorite ———
  var liveMeta = {};
  var deckPrevLive = {};
  const deckLiveMetaAt=new Map(),deckLiveMetaRequests=new Map();
  function deckLiveMetaStore(url,value){
    liveMeta[url]=value;deckLiveMetaAt.set(url,Date.now());
    if(deckLiveMetaAt.size>512)deckLiveMetaAt.delete(deckLiveMetaAt.keys().next().value);
  }
  async function deckFetchLiveMeta(f) {
    if(liveMeta[f.url]&&Date.now()-(deckLiveMetaAt.get(f.url)||0)<15000)return;
    if(deckLiveMetaRequests.has(f.url))return deckLiveMetaRequests.get(f.url);
    const job=(async()=>{
    try {
      var p = parseUrl(f.url);
      if (!p) return;
      if (p.kind === 'twitch' && p.channel && deckTwitchReads() && window.deck.fetchJson) {
        var r = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(String(p.channel).toLowerCase()));
        var d = r && r.data && r.data.data && r.data.data[0];
        if (d) deckLiveMetaStore(f.url,{ viewers: d.viewer_count || 0, game: d.game_name || '' });
      } else if (p.kind === 'kick' && p.channel && window.deck.fetchJson) {
        var kr = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel));
        var ls = kr && kr.data && kr.data.livestream;
        if (ls) deckLiveMetaStore(f.url,{ viewers: ls.viewer_count || ls.viewers || 0, game: (ls.categories && ls.categories[0] && ls.categories[0].name) || '' });
      } else if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && appSettings.youtubeApiKey && window.deck.fetchJson) {
        const videoId = p.id || (typeof ytLiveVideo !== 'undefined' && ytLiveVideo[f.url]) || '';
        if (videoId) {
          const yr = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=' + encodeURIComponent(videoId) + '&key=' + encodeURIComponent(appSettings.youtubeApiKey));
          const it = yr && yr.data && yr.data.items && yr.data.items[0];
          const v = it && it.liveStreamingDetails && it.liveStreamingDetails.concurrentViewers;
          if (v != null) deckLiveMetaStore(f.url,{ viewers: +v || 0, game: '' });
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:387', e); }
    })();deckLiveMetaRequests.set(f.url,job);
    try{return await job;}finally{deckLiveMetaRequests.delete(f.url);}
  }
  function deckOnFavWentLive(f) {
    // Another path (or window) already announced this live session.
    if (typeof deckLiveAlertClaim === 'function' && !deckLiveAlertClaim(f.url)) { try { refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:391', e); } return; }
    let openedSlot = -1;
    const identity = deckChannelNoticeIdentity(f.url, f);
    // The panel type (live chat vs replay) depends on live status — a flip
    // to live must rebuild chats so a stale replay panel becomes live chat.
    try { refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:396', e); }
    deckChannelNotice(f.url, f, name => '🔴 ' + name + ' just went live!');
    try {
      const meta = (typeof liveMeta !== 'undefined' && liveMeta[f.url]) || {};
      const thumb = identity.avatar;
      if (appSettings.notifyLive !== false && typeof deckNotify === 'function') deckNotify({
        title: identity.name + ' is live',
        body: 'Deck favorite just went live — click to open.',
        url: f.url, slot: openedSlot,
        viewers: (meta.viewers != null) ? meta.viewers : null,
        game: meta.game || null,
        thumbUrl: thumb,
        avatar: thumb,
        channelName: identity.name,
        // deckChannelNotice above is the in-app toast; this adds Windows only.
        toast: false, liveKey: f.url, liveClaimed: true
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:413', e); }
    deck26Beep();
  }
  var __refreshLiveBadgesV26 = refreshLiveBadges;
  refreshLiveBadges = async function() {
    await __refreshLiveBadgesV26();
    try {
      const before=deckLivePaintKey(favorites);
      await Promise.all(favorites.filter(function(f) { return liveStatus[f.url] === 'on'; }).map(deckFetchLiveMeta));
      favorites.forEach(function(f) {
        var now = liveStatus[f.url];
        var was = deckPrevLive[f.url];
        if (now === 'on' && was && was !== 'on' && deckLiveNotifyGate(f.url)) deckOnFavWentLive(f);
        if (now !== 'on') delete liveMeta[f.url];
        deckPrevLive[f.url] = now;
      });
      if(before!==deckLivePaintKey(favorites))deckLivePaint(1);
      try { deckSlotStatsPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:429', e); }
      try { deckChatViewerPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:430', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:431', e); }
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
      try { deckListKeys(grid, { itemSel: '.vod-card', onPick: (row) => row.click() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:454', e); }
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:490', e); }

  async function deckVodFetch(p) {
    var out = [];
    try {
      if (p && !p.channel && p.video && deckVodChannel[p.video]) p = Object.assign({}, p, { channel: deckVodChannel[p.video] });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:496', e); }
    if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && p.channel) {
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:539', e); }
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
    const watchSnapshot = deckWatchSnapshot();
    items.slice(0, 60).forEach(function(v) {
      var card = document.createElement('div');
      card.className = 'vod-card';
      card.innerHTML = (v.thumb ? '<img loading="lazy" alt="">' : '') + deckWatchedBar(v.url, watchSnapshot) +
        '<div class="vod-meta"><div class="vod-title"></div><div class="vod-sub"><span>' +
        (v.dur ? fmtTime(v.dur) : '—') + '</span><span>' + (v.views != null ? v.views + ' views' : '') + '</span><span>' +
        (v.ts ? deckDate(new Date(v.ts)) : '') + '</span></div>' + deckWatchedBadge(v.url, watchSnapshot) + '</div>';
      if (v.thumb) card.querySelector('img').src = v.thumb;
      card.querySelector('.vod-title').textContent = v.title || v.url;
      try { deckVinfoSet(v.url, { title: v.title, pubMs: v.ts || null, durSec: v.dur || null, thumb: v.thumb }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('32-up-next-live-dash-vod-browser:628', e); }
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

