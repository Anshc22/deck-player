  // ——— Find any channel (not only the ones in your library) ———
  // One search over YouTube, Twitch and Kick, used everywhere there is a
  // search box: the URL bar suggestions, Ctrl+K, the library search, the live
  // dashboard filter and the VOD browser. Results can be played, starred or
  // opened in the VOD browser straight away.
  const DECK_CS_CACHE = {};
  const DECK_PLAT_NAME = { youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick' };
  function deckChannelUrl(c) {
    if (c.platform === 'youtube') return /^UC[\w-]{20,}$/.test(c.channel) ? 'https://www.youtube.com/channel/' + c.channel : 'https://www.youtube.com/' + (String(c.channel).charAt(0) === '@' ? c.channel : '@' + c.channel);
    if (c.platform === 'twitch') return 'https://www.twitch.tv/' + String(c.channel).toLowerCase();
    if (c.platform === 'kick') return 'https://kick.com/' + String(c.channel).toLowerCase();
    return '';
  }
  // A query worth searching for channels: words, not a link / command / filter.
  function deckChannelQueryOk(q) {
    q = String(q || '').trim();
    return q.length >= 3 && !/^(https?:|www\.|\/|[a-z]:\\)/i.test(q) && !/\b\w+:\S/.test(q) && !/[\\/]/.test(q);
  }
  // "twitch xqc" / "kick xqc" / "yt xqc" narrow the search to one platform.
  function deckChannelQueryPlat(q) {
    const m = String(q || '').trim().match(/^(twitch|tw|kick|youtube|yt)\s+(.+)$/i);
    if (!m) return null;
    const p = m[1].toLowerCase();
    return { plat: p === 'tw' ? 'twitch' : p === 'yt' ? 'youtube' : p, q: m[2].trim() };
  }
  // Relevance: exact name > prefix > contains, then audience size, live bonus.
  function deckChannelScore(c, q) {
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const qn = norm(q);
    const names = [norm(c.label), norm(c.channel), norm(c.handle)].filter(Boolean);
    let s = 0;
    if (names.some(n => n === qn)) s += 1000;
    else if (names.some(n => n.indexOf(qn) === 0)) s += 400;
    else if (names.some(n => n.indexOf(qn) >= 0)) s += 150;
    s += Math.log10((+c.followers || 0) + 1) * 25;
    if (c.live) s += 30;
    return s;
  }
  function deckSubsCount(t) {
    const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
    return m ? Math.round(parseFloat(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[String(m[2] || '').toUpperCase()] || 1)) : 0;
  }
  async function deckChannelSearchAll(q, plat) {
    q = String(q || '').trim();
    plat = plat || 'auto';
    if (plat === 'auto') { const pq = deckChannelQueryPlat(q); if (pq) { plat = pq.plat; q = pq.q; } }
    if (q.length < 2) return [];
    const key = plat + '|' + q.toLowerCase();
    const hit = DECK_CS_CACHE[key];
    if (hit && hit.list && Date.now() - hit.ts < 300000) return hit.list;
    if (hit && hit.p) return hit.p;
    const want = (x) => plat === 'auto' || plat === x;
    const jobs = [];
    if (want('youtube') && window.deck && window.deck.ytChannelSearch) jobs.push(window.deck.ytChannelSearch(q).then(r => (r && r.ok ? r.channels : []).slice(0, 8).map(c => ({ platform: 'youtube', channel: c.id, handle: c.handle, label: c.title, sub: [c.handle, c.subs].filter(Boolean).join(' · '), thumb: c.thumb, live: false, followers: deckSubsCount(c.subs) }))).catch(() => []));
    // Twitch: the public web search needs no Client-ID; Helix is the fallback.
    if (want('twitch')) {
      const helix = () => !appSettings.twitchClientId ? [] : window.deck.fetchJson('https://api.twitch.tv/helix/search/channels?first=8&query=' + encodeURIComponent(q)).then(r => ((r && r.data && r.data.data) || []).map(c => ({ platform: 'twitch', channel: c.broadcaster_login, label: c.display_name, sub: c.game_name || '', thumb: c.thumbnail_url, live: !!c.is_live }))).catch(() => []);
      const gql = window.deck && window.deck.twBrowse ? window.deck.twBrowse({ op: 'search', q }).then(r => (r && r.ok && r.channels) || null).catch(() => null) : Promise.resolve(null);
      jobs.push(gql.then(list => (list && list.length) ? list.map(c => ({ platform: 'twitch', channel: c.login, label: c.name || c.login, sub: c.followers ? deckCompactViewers(c.followers) + ' followers' : '', thumb: c.avatar || '', live: !!c.live, followers: c.followers || 0 })) : helix()));
    }
    if (want('kick')) jobs.push(window.deck.fetchJson('https://kick.com/api/search?searched_word=' + encodeURIComponent(q)).then(r => (((r && r.data && r.data.channels) || [])).slice(0, 12).map(c => { const f = c.followers_count || c.followersCount || 0; return { platform: 'kick', channel: c.slug, label: (c.user && c.user.username) || c.slug, sub: f ? deckCompactViewers(f) + ' followers' : '', thumb: (c.user && (c.user.profile_pic || c.user.profilePic)) || '', live: !!(c.is_live || c.isLive), followers: f }; })).catch(() => []));
    const p = Promise.all(jobs).then((lists) => {
      // One merged list, best match first (exact names on every platform
      // rise together, then the biggest audiences).
      const out = [];
      lists.forEach(l => (l || []).forEach(c => { if (c && c.channel) out.push(c); }));
      out.forEach(c => { c.score = deckChannelScore(c, q); });
      out.sort((a, b) => b.score - a.score);
      out.forEach(c => { c.url = deckChannelUrl(c); c.saved = !!(favorites || []).some(f => f.url === c.url); });
      DECK_CS_CACHE[key] = { ts: Date.now(), list: out };
      return out;
    }).catch(() => { delete DECK_CS_CACHE[key]; return []; });
    DECK_CS_CACHE[key] = { p };
    return p;
  }
  function deckChannelStar(c) {
    try {
      if ((favorites || []).some(f => f.url === c.url)) { let dn = c.label; try { if (typeof deckFriendlyLabel === 'function') dn = deckFriendlyLabel(c.url, dn); } catch (e) {} errorLine.textContent = '“' + dn + '” is already in ★ favorites.'; return false; }
      toggleFavorite({ url: c.url, label: DECK_PLAT_NAME[c.platform] + ' · ' + c.label, kind: c.platform === 'youtube' ? 'youtube-channel' : c.platform });
      errorLine.textContent = 'Added “' + c.label + '” to ★ favorites.';
      c.saved = true;
      return true;
    } catch (e) { return false; }
  }
  function deckChannelPlay(c, slot) {
    input.value = c.url;
    loadUrl(c.url, typeof slot === 'number' ? slot : activeSlot);
  }
  // A result row: picture, name, platform, LIVE; ▶ play · ★ favorite · VODs.
  function deckChannelRow(c, onDone) {
    const row = document.createElement('div');
    row.className = 'dk-chan-row';
    row.dataset.dragUrl = c.url;
    row.dataset.tipUrl = c.url;
    row.draggable = true;
    row.innerHTML = (c.thumb ? '<img class="dk-chan-av" alt="" loading="lazy">' : deckPlatSvg(c.platform, 'dk-chan-av')) +
      '<span class="dk-chan-main"><b></b><em></em></span>' +
      (c.live ? '<span class="live-badge on">LIVE</span>' : '') +
      '<span class="dk-chan-plat">' + deckPlatSvg(c.platform) + DECK_PLAT_NAME[c.platform] + '</span>' +
      '<button type="button" class="dk-chan-act" data-act="play" title="Play in slot ' + (activeSlot + 1) + '">' + deckIcon('play') + '</button>' +
      '<button type="button" class="dk-chan-act" data-act="star" title="' + (c.saved ? 'Already in ★ favorites' : 'Add to ★ favorites') + '">' + deckIcon('star') + '</button>' +
      '<button type="button" class="dk-chan-act" data-act="vods" title="Browse VODs / videos">' + deckIcon('film') + '</button>';
    if (c.thumb) { const im = row.querySelector('img'); im.src = c.thumb; im.onerror = () => { im.replaceWith(document.createRange().createContextualFragment(deckPlatSvg(c.platform, 'dk-chan-av'))); }; }
    row.querySelector('b').textContent = c.label;
    row.querySelector('em').textContent = c.sub || (c.saved ? 'In your favorites' : '');
    if (c.saved) row.querySelector('[data-act="star"]').classList.add('on');
    row.addEventListener('mousedown', (e) => { if (e.target.closest('input')) return; e.preventDefault(); });
    row.addEventListener('click', (e) => {
      const act = (e.target.closest('[data-act]') || {}).dataset ? (e.target.closest('[data-act]') || { dataset: {} }).dataset.act : '';
      if (act === 'star') { if (deckChannelStar(c)) { e.target.closest('[data-act]').classList.add('on'); } return; }
      if (act === 'vods') { deckVodBrowserOpen({ platform: c.platform, channel: c.channel }); if (onDone) onDone(); return; }
      deckChannelPlay(c);
      if (onDone) onDone();
    });
    return row;
  }
  // Fill a box with channel results for q (debounced by the caller).
  async function deckChannelResultsInto(box, q, opts) {
    opts = opts || {};
    if (!box) return;
    if (!deckChannelQueryOk(q)) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.dataset.q = q;
    box.innerHTML = '<div class="dk-chan-head">' + deckIcon('search') + '<span>Channels on YouTube · Twitch · Kick</span><em>searching…</em></div>';
    const list = await deckChannelSearchAll(q);
    if (box.dataset.q !== q) return;   // a newer search took over
    box.innerHTML = '<div class="dk-chan-head">' + deckIcon('search') + '<span>Channels on YouTube · Twitch · Kick</span><em>' +
      (list.length ? list.length + ' found' : 'none found') + '</em>' +
      '<button type="button" class="dk-chan-close" title="Hide">' + deckIcon('x') + '</button></div>';
    box.querySelector('.dk-chan-close').addEventListener('click', () => { box.hidden = true; });
    const wrap = document.createElement('div');
    wrap.className = 'dk-chan-list';
    list.slice(0, opts.max || 12).forEach(c => wrap.appendChild(deckChannelRow(c, opts.onDone)));
    box.appendChild(wrap);
  }

  // 1. URL bar: a "Channels" section under the usual suggestions.
  (function() {
    if (!urlSuggestEl) return;
    let t = 0, lastQ = '';
    const __showUrlSuggest = showUrlSuggest;
    showUrlSuggest = function() {
      __showUrlSuggest.apply(this, arguments);
      const q = String(input.value || '').trim();
      clearTimeout(t);
      if (!deckChannelQueryOk(q)) return;
      lastQ = q;
      t = setTimeout(async () => {
        const list = await deckChannelSearchAll(q);
        if (lastQ !== String(input.value || '').trim() || document.activeElement !== input || !list.length) return;
        __showUrlSuggest.apply(this, arguments);   // fresh base list for this text
        const start = urlSuggestEl.hidden ? 0 : urlSuggestRows.length;
        if (urlSuggestEl.hidden) { urlSuggestRows = []; urlSuggestAt = -1; }
        let html = '<div class="us-head">' + deckIcon('search') + ' Channels on YouTube · Twitch · Kick</div>';
        list.slice(0, 6).forEach((c, k) => {
          html += '<button type="button" class="us-row us-chan" data-i="' + (start + k) + '" data-url="' + escHtml(c.url) + '">' +
            (c.thumb ? '<img class="deck-av" style="width:18px;height:18px" alt="" src="' + escHtml(c.thumb) + '">' : deckPlatSvg(c.platform)) +
            '<span class="us-meta"><span class="us-title"></span><span class="us-url"></span></span>' +
            '<span class="us-kind">' + deckPlatSvg(c.platform) + (c.live ? 'LIVE' : 'CHANNEL') + '</span></button>';
        });
        if (!urlSuggestEl.hidden) {
          // keep the base rows' listeners: append instead of replacing
          urlSuggestEl.insertAdjacentHTML('beforeend', html);
        } else {
          urlSuggestEl.innerHTML = html;
        }
        list.slice(0, 6).forEach((c, k) => {
          const row = urlSuggestEl.querySelector('.us-row[data-i="' + (start + k) + '"]');
          if (!row) return;
          row.querySelector('.us-title').textContent = c.label;
          row.querySelector('.us-url').textContent = (c.sub ? c.sub + ' · ' : '') + c.url.replace(/^https:\/\/(www\.)?/, '') + (c.saved ? ' · ★' : '');
          row.addEventListener('mousedown', (e) => e.preventDefault());
          row.addEventListener('click', (e) => { e.preventDefault(); hideUrlSuggest(); deckChannelPlay(c); try { input.blur(); } catch (err) {} });
          urlSuggestRows.push(c.url);
        });
        urlSuggestEl.hidden = false;
      }, 350);
    };
    // Enter on a highlighted suggestion plays it (channels included).
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !urlSuggestEl || urlSuggestEl.hidden || urlSuggestAt < 0 || !urlSuggestRows[urlSuggestAt]) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const u = urlSuggestRows[urlSuggestAt];
      hideUrlSuggest();
      input.value = u;
      loadUrl(u);
    }, true);
  })();

  // 2. Ctrl+K: channel results for what you type.
  (function() {
    let t = 0;
    const __bpiChan = buildPaletteItems;
    buildPaletteItems = function(q) {
      for (let i = deckPaletteExtra.length - 1; i >= 0; i--) if (deckPaletteExtra[i] && deckPaletteExtra[i].__ch) deckPaletteExtra.splice(i, 1);
      const qq = String(q || '').trim();
      if (deckChannelQueryOk(qq)) {
        const pq = deckChannelQueryPlat(qq);
        const hit = DECK_CS_CACHE[(pq ? pq.plat + '|' + pq.q.toLowerCase() : 'auto|' + qq.toLowerCase())];
        if (hit && hit.list) {
          // The query (incl. a "twitch"/"kick" prefix) is part of every hay so
          // the fuzzy filter never drops a result the search returned.
          // __rank keeps the search's relevance order inside each section.
          hit.list.slice(0, 10).forEach((c, k) => {
            const hay = qq + ' channel ' + c.platform + ' ' + DECK_PLAT_NAME[c.platform] + ' ' + c.channel + ' ' + c.label;
            const tag = ' (' + DECK_PLAT_NAME[c.platform] + (c.live ? ', live' : '') + (c.sub ? ' · ' + c.sub : '') + ')';
            deckPaletteExtra.push({ label: 'Play channel: ' + c.label + tag, run: () => deckChannelPlay(c), icon: 'plat:' + c.platform, thumb: c.thumb || '', hay, url: c.url, __ch: true, __rank: k });
            deckPaletteExtra.push({ label: 'VOD browser: ' + c.label + ' (' + DECK_PLAT_NAME[c.platform] + ')', run: () => deckVodBrowserOpen({ platform: c.platform, channel: c.channel }), icon: 'plat:' + c.platform, hay, __ch: true, __rank: k });
            if (!c.saved && k < 3) deckPaletteExtra.push({ label: 'Add to favorites: ' + c.label + ' (' + DECK_PLAT_NAME[c.platform] + ')', run: () => deckChannelStar(c), icon: 'star', hay, __ch: true, __rank: 50 + k, __gs: 'commands' });
          });
        } else {
          clearTimeout(t);
          t = setTimeout(async () => {
            await deckChannelSearchAll(qq);   // resolves the platform prefix itself
            try { if (palette.classList.contains('open') && String(paletteInput.value || '').trim() === qq && typeof deckPaletteRefreshSoon === 'function') deckPaletteRefreshSoon(paletteInput.value); } catch (e) {}
          }, 350);
        }
      }
      return __bpiChan.apply(this, arguments);
    };
  })();

  // 3. Library search: channels beyond your library under the search box.
  (function() {
    const ls = document.getElementById('librarySearch');
    const body = document.getElementById('libraryBody');
    if (!ls || !body) return;
    const box = document.createElement('div');
    box.id = 'libChanSearch';
    box.className = 'dk-chan-box';
    box.hidden = true;
    body.insertBefore(box, body.firstChild);
    let t = 0;
    ls.addEventListener('input', () => { clearTimeout(t); const q = ls.value.trim(); t = setTimeout(() => deckChannelResultsInto(box, q), 450); });
    ls.addEventListener('search', () => { if (!ls.value) { box.hidden = true; box.innerHTML = ''; } });
  })();

  // 4. Live dashboard filter: channels not in your favorites. The dashboard
  // redraws itself (filter, live refresh), so the box is kept and re-attached.
  const deckDashChanBox = document.createElement('div');
  deckDashChanBox.id = 'dashChanSearch';
  deckDashChanBox.className = 'dk-chan-box';
  deckDashChanBox.hidden = true;
  function deckDashChanAttach() { try { if (liveDash && deckDashChanBox.parentNode !== liveDash) liveDash.appendChild(deckDashChanBox); } catch (e) {} }
  try {
    const __renderLiveDashCs = renderLiveDash;
    renderLiveDash = function() { const r = __renderLiveDashCs.apply(this, arguments); deckDashChanAttach(); return r; };
  } catch (e) {}
  try { new MutationObserver(() => { if (deckDashChanBox.parentNode !== liveDash && liveDash.childElementCount) deckDashChanAttach(); }).observe(liveDash, { childList: true }); } catch (e) {}
  document.addEventListener('input', (e) => {
    const f = e.target;
    if (!f || f.id !== 'dashFilterInput') return;
    deckDashChanAttach();
    clearTimeout(f._dkT);
    const q = f.value.trim();
    f._dkT = setTimeout(() => { deckDashChanAttach(); deckChannelResultsInto(deckDashChanBox, q, { max: 8 }); }, 450);
  });

  // 5. VOD browser search uses the same results (one cache).
  try { window.__deck25.channelSearch = (q, plat) => deckChannelSearchAll(q, plat).then(l => l.map(c => ({ platform: c.platform, channel: c.channel, label: c.label, url: c.url, live: c.live, saved: c.saved }))); } catch (e) {}
