  // ═══ Home shelf in the empty slot ═══
  // With nothing playing the big empty slot only offered buttons, and what
  // you'd actually pick (a favorite that's live, the video you were halfway
  // through) sat below the fold in the library. The active empty slot (or the
  // first one) now shows one row each of: favorites live now, Continue
  // watching (else Recent), and popular live streams. Click plays there;
  // right-click gives the usual menu. Only in slots big enough to hold it.
  const HOME = {
    popular: [], popularAt: 0, popularBusy: false, popularMoreBusy: false,
    popCur: { twGames: null, twGameIdx: 0, twDone: false, kick: '', kickDone: false, ytPool: [], ytIdx: 0 },
    upNextExtra: [], upNextLimit: 32, upNextMoreBusy: false, upNextBooted: false,
    upNextChanPool: null, upNextChanIdx: 0, upNextVisitedYt: new Set(), upNextDone: false,
    pendingAdvance: {},
    sig: ''
  };
  const HOME_MIN_W = 560, HOME_MIN_H = 380;
  function homeOn() { try { return (typeof deckPrefGet === 'function' ? deckPrefGet('deck_empty_home') : localStorage.getItem('deck_empty_home')) !== '0'; } catch (e) { return true; } }
  // The card already shows the platform mark: no "Twitch · " prefix.
  const HOME_ACRONYM_RE = /\b(cnn|nba|ign|bbc|espn|ufc|nfl|nhl|mlb|f1|tv|hd|uhd|ai|dgg|lol|cs2|csgo|gta|mmo|rpg|fps|vod|irl|asmr|nyt|wsj|cnbc|msnbc|fox|abc|cbs|nbc|pbs|npr|hbo|bbc1|bbc2)\b/gi;
  function homeFixAcronyms(str) {
    return String(str || '').replace(HOME_ACRONYM_RE, m => m.toUpperCase());
  }
  function homeName(url, label) {
    let n = String(label || '').trim();
    if (!n || /^https?:/i.test(n)) { try { if (typeof deckFriendlyLabel === 'function') n = deckFriendlyLabel(url, label || url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:14', e); } }
    let out = String(n || url).replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/i, '');
    try { if (typeof deckCleanLocalTitle === 'function') out = deckCleanLocalTitle(out); } catch (_) {}
    return homeFixAcronyms(out);
  }
  function homeThumb(url) {
    try { const t = deckLiveThumb(url); if (t) return t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:18', e); }
    try { const t = deckTipThumb(url); if (t) return t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:19', e); }
    return '';
  }
  function homeLive() {
    return (favorites || []).filter(f => f && f.url && liveStatus[f.url] === 'on').map(f => {
      const m = (typeof liveMeta !== 'undefined' && liveMeta[f.url]) || {};
      let title = '';
      try { title = deckLiveTitle(f.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:26', e); }
      return {
        url: f.url, name: homeName(f.url, f.label), title: title || m.game || '', live: true,
        viewers: m.viewers != null ? +m.viewers : null, thumb: homeThumb(f.url),
        avatar: (typeof avatarCacheGet === 'function' && avatarCacheGet(f.url)) || ''
      };
    }).sort((a, b) => (b.viewers || 0) - (a.viewers || 0));
  }
  function homeContinue() {
    try {
      const m = loadResumeMap();
      const snapshot = deckWatchSnapshot();
      const candidates = Object.keys(m).map(k => ({ k, r: m[k] }))
        .filter(x => x.r && typeof x.r.t === 'number' && x.r.t >= 10 && x.r.dur && x.r.t < x.r.dur - 8)
        .map(x => ({ x, url: x.r.u || (/^yt:[A-Za-z0-9_-]{6,}$/.test(x.k) ? 'https://www.youtube.com/watch?v=' + x.k.slice(3) : x.k) }))
        .filter(o => /^(https?:|file:)/.test(o.url))
        .sort((a, b) => (b.x.r.ts || 0) - (a.x.r.ts || 0));
      const items = [];
      for (const o of candidates) {
        if (typeof deckIsWatched === 'function' ? deckIsWatched(o.url, snapshot) : (o.x.r.t / o.x.r.dur * 100 >= deckWatchedPct(o.url, snapshot) || deckWatchInfo(o.url, snapshot)?.done)) continue;
        if (items.length < 16) deckVideoFactsFetch(o.url);
        items.push({ url: o.url, name: homeName(o.url, o.x.r.label), title: '', dur: o.x.r.dur, pct: Math.round(o.x.r.t / o.x.r.dur * 100), left: Math.max(0, o.x.r.dur - o.x.r.t), thumb: homeThumb(o.url) });
      }
      return items;
    } catch (e) { return []; }
  }
  // Continue Watching must not visibly reorder while you watch something
  // else: resume saves update r.ts every few seconds and the throttled
  // repaint re-sorted by it, swapping neighbouring cards live. Freeze the
  // order per shelf session (new items append), refresh every 5 minutes,
  // on manual watch toggles, and whenever the shelf unmounts.
  let homeContOrder = null, homeContOrderAt = 0;
  function homeStableContinue(cont) {
    const now = Date.now();
    if (!homeContOrder || now - homeContOrderAt > 5 * 60e3) { homeContOrder = cont.map(x => x.url); homeContOrderAt = now; return cont; }
    const rank = new Map(homeContOrder.map((u, i) => [u, i]));
    const known = [], fresh = [];
    for (const x of cont) (rank.has(x.url) ? known : fresh).push(x);
    known.sort((a, b) => rank.get(a.url) - rank.get(b.url));
    const merged = known.concat(fresh);
    homeContOrder = merged.map(x => x.url);
    return merged;
  }
  function homeRecent() {
    const seen = {};
    return (recent || []).filter(r => r && r.url && !seen[r.url] && (seen[r.url] = 1)).slice(0, 32)
      .map(r => ({ url: r.url, name: homeName(r.url, r.label), title: '', thumb: homeThumb(r.url), live: liveStatus[r.url] === 'on' }));
  }
  function homeUpNext(excluded=[], limit=32){
    const canonical=url=>{try{return deckCanonUrl(url)||url;}catch(_){return url;}},seen=new Set(excluded.map(canonical)),snapshot=deckWatchSnapshot();
    let dismissed={};try{dismissed=unLoad().hide||{};} catch (_e) { deckDebugCatch('181-empty-home', _e); }
    const related=Array.isArray(deckRelItems)?(typeof deckRelVisibleItems==='function'?deckRelVisibleItems(deckRelItems):deckRelItems).filter(item=>item&&!item.info):[];
    const relatedSet=new Set(related);
    const extra=(typeof HOME!=='undefined'&&Array.isArray(HOME.upNextExtra))?HOME.upNextExtra:[];
    const extraSet=new Set(extra);
    const candidates=related.concat(ytQueue||[],watchLater||[],extra),items=[];
    const cap=typeof limit==='number'&&limit>0?limit:Infinity;
    for(const item of candidates){
      const url=item?.url,isRelated=relatedSet.has(item)||extraSet.has(item),live=!!(item.live||item.watching||item.channelLive||item.tag==='live'||liveStatus[url]==='on');
      if(!url||! /^(https?:|file:)/i.test(url)||item.done||!isRelated&&live||dismissed[url])continue;
      if(typeof parseUrl==='function'){const kind=parseUrl(url)?.kind;if(!live&&['twitch','kick','youtube-channel'].includes(kind))continue;}
      const key=canonical(url);if(seen.has(key)||(slots||[]).some(slot=>slot?.url&&canonical(slot.url)===key))continue;
      try{if(deckWatchInfo(url,snapshot)?.done)continue;} catch (_e) { deckDebugCatch('181-empty-home', _e); }
      const info=typeof deckVinfoGet==='function'?deckVinfoGet(url)||{}:{};
      seen.add(key);items.push({url,name:homeName(url,item.label||item.title||info.title||item.name),title:info.channel||item.channel||'',thumb:info.thumb||item.thumb||homeThumb(url),dur:item.dur||item.duration||info.durSec||0,live,viewers:item.views??item.viewers});
      if(items.length>=cap)break;
    }
    return items;
  }
  // Popular live streams: Twitch + Kick + YouTube, refreshed every 5 minutes
  // while a home shelf is on screen.
  const DECK_YT_LIVE_POPULAR = [
    { handle: '@LofiGirl', name: 'Lofi Girl', title: 'lofi hip hop radio — beats to relax/study to' },
    { handle: '@SkyNews', name: 'Sky News', title: 'Watch Sky News live' },
    { handle: '@AlJazeeraEnglish', name: 'Al Jazeera English', title: 'Al Jazeera English Live' },
    { handle: '@NASA', name: 'NASA', title: 'NASA Live' }
  ];
  const DECK_STARTER_CHANNELS = [
    { platform: 'twitch', channel: 'shroud', label: 'shroud', url: 'https://www.twitch.tv/shroud' },
    { platform: 'twitch', channel: 'lirik', label: 'LIRIK', url: 'https://www.twitch.tv/lirik' },
    { platform: 'kick', channel: 'trainwreckstv', label: 'Trainwreckstv', url: 'https://kick.com/trainwreckstv' },
    { platform: 'kick', channel: 'xqc', label: 'xQc', url: 'https://kick.com/xqc' },
    { platform: 'youtube', channel: '@LofiGirl', label: 'Lofi Girl', url: 'https://www.youtube.com/@LofiGirl/live' },
    { platform: 'youtube', channel: '@MKBHD', label: 'MKBHD', url: 'https://www.youtube.com/@MKBHD' }
  ];
  function deckStarterChannels() {
    const out = [];
    const seen = new Set();
    const push = (it) => {
      if (!it || !it.url || seen.has(it.url)) return;
      seen.add(it.url);
      out.push(it);
    };
    (HOME.popular || []).slice(0, 6).forEach((s) => {
      const p = typeof parseUrl === 'function' ? parseUrl(s.url) : null;
      const plat = p && p.kind === 'kick' ? 'kick' : (p && p.kind && p.kind.startsWith('youtube') ? 'youtube' : 'twitch');
      const ch = (p && (p.channel || p.handle || p.id)) || s.name;
      push({ platform: plat, channel: ch, label: s.name || ch, url: s.url });
    });
    DECK_STARTER_CHANNELS.forEach(push);
    return out.slice(0, 6);
  }
  function deckStarterStripEl(heading, onPick) {
    const wrap = document.createElement('div');
    wrap.className = 'dk-starter-strip';
    const lbl = document.createElement('span');
    lbl.className = 'dk-starter-lbl';
    lbl.textContent = heading || 'Try a popular channel:';
    wrap.appendChild(lbl);
    deckStarterChannels().forEach((ch) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dk-starter-chip';
      b.innerHTML = (typeof deckPlatSvg === 'function' ? deckPlatSvg(ch.platform) : '') + '<span>' + escHtml(ch.label) + '</span>';
      b.title = 'Open ' + ch.label + ' (' + ch.platform + ')';
      b.addEventListener('click', () => {
        if (typeof onPick === 'function') { onPick(ch); return; }
        const mainInp = document.getElementById('urlInput');
        const mainForm = document.getElementById('loadForm');
        if (mainInp && mainForm) {
          mainInp.value = ch.url;
          mainForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        } else if (typeof loadUrl === 'function') {
          loadUrl(ch.url);
        }
      });
      wrap.appendChild(b);
    });
    return wrap;
  }
  function homeCanonKey(url) {
    try { return (typeof deckCanonUrl === 'function' ? deckCanonUrl(url) : '') || String(url || '').toLowerCase(); } catch (_) { return String(url || '').toLowerCase(); }
  }
  function homeCanLoadMore(key) {
    if (!navigator.onLine || !window.deck) return false;
    if (key === 'pop') {
      const c = HOME.popCur;
      return !!(HOME.popularBusy || !c.twDone || !c.kickDone || c.ytIdx < c.ytPool.length);
    }
    if (key === 'next') return !HOME.upNextDone;
    return false;
  }
  function homeFetchKickPage(cursor, first) {
    if (window.deck.kickBrowse) {
      return window.deck.kickBrowse({ op: 'streams', first: first || 16, cursor: cursor || '' }).then((r) => {
        if (!r || !r.ok) return { streams: [], next: null };
        return {
          streams: (r.streams || []).map((x) => ({
            url: x.url, name: x.name || x.login, title: x.title || '', game: x.game || '',
            viewers: typeof x.viewers === 'number' ? x.viewers : null, thumb: x.thumb || '', live: true
          })),
          next: r.next || null
        };
      }).catch(() => ({ streams: [], next: null }));
    }
    if (window.deck.fetchJson) {
      const url = 'https://web.kick.com/api/v1/livestreams?limit=' + (first || 16) + '&sort=viewer_count_desc' + (cursor ? '&after=' + encodeURIComponent(cursor) : '');
      return window.deck.fetchJson(url).then((r) => {
        const list = (r && r.ok && r.data && r.data.data && r.data.data.livestreams) || [];
        const next = (r && r.ok && r.data && r.data.data && r.data.data.pagination && r.data.data.pagination.next_cursor) || null;
        return {
          streams: list.map((x) => {
            const slug = x && x.channel && x.channel.slug;
            if (!slug) return null;
            return {
              url: 'https://kick.com/' + slug,
              name: (x.channel && (x.channel.user && x.channel.user.username || slug)) || slug,
              title: x.title || '', game: (x.category && x.category.name) || '',
              viewers: typeof x.viewer_count === 'number' ? x.viewer_count : null,
              thumb: (x.thumbnail && x.thumbnail.src) || '', live: true
            };
          }).filter(Boolean),
          next: next && next !== cursor ? next : null
        };
      }).catch(() => ({ streams: [], next: null }));
    }
    return Promise.resolve({ streams: [], next: null });
  }
  function homePopMerge(base, tw, kc, yt) {
    const seen = new Set(base.map(x => homeCanonKey(x.url)));
    const added = [];
    const push = (it) => {
      if (!it || !it.url) return;
      const k = homeCanonKey(it.url);
      if (seen.has(k)) return;
      seen.add(k);
      added.push(it);
    };
    const maxLen = Math.max(tw.length, kc.length, yt.length);
    for (let k = 0; k < maxLen; k++) {
      if (tw[k]) push(tw[k]);
      if (kc[k]) push(kc[k]);
      if (yt[k]) push(yt[k]);
    }
    return added;
  }
  function homePopularFetch() {
    if (HOME.popularBusy || Date.now() - HOME.popularAt < 5 * 60000 || !window.deck) return;
    if (!navigator.onLine) return;
    HOME.popularBusy = true;
    const twJob = window.deck.twBrowse
      ? window.deck.twBrowse({ op: 'top', first: 24 }).then((r) => (r && r.ok ? {
          streams: (r.streams || []).map((s) => ({ url: s.url, name: s.name, title: s.title || '', game: s.game || '', viewers: s.viewers, thumb: s.thumb, live: true }))
        } : { streams: [] })).catch(() => ({ streams: [] }))
      : Promise.resolve({ streams: [] });
    const kickJob = homeFetchKickPage('', 16);
    const ytJob = (window.deck.ytTrending ? window.deck.ytTrending().then((r) => {
      if (r && r.ok && Array.isArray(r.items) && r.items.length) {
        return r.items.map((v) => ({
          url: v.url || (v.id ? 'https://www.youtube.com/watch?v=' + v.id : ''),
          name: v.channel || v.title || 'YouTube Live',
          title: v.title || '', game: 'YouTube Live',
          viewers: typeof v.viewers === 'number' ? v.viewers : null,
          thumb: v.thumb || (v.id ? 'https://i.ytimg.com/vi/' + v.id + '/mqdefault_live.jpg' : ''),
          live: true
        })).filter(x => x.url);
      }
      return [];
    }).catch(() => []) : Promise.resolve([])).then((arr) => {
      if (arr.length) return arr;
      if (!window.deck.ytChannelLive) return [];
      return Promise.all(DECK_YT_LIVE_POPULAR.map((ch) => window.deck.ytChannelLive(ch.handle).then((r) => {
        if (!r || !r.live || !r.videoId) return null;
        return {
          url: 'https://www.youtube.com/watch?v=' + r.videoId,
          name: ch.name, title: r.title || ch.title, game: 'YouTube Live',
          viewers: typeof r.viewers === 'number' ? r.viewers : null,
          thumb: 'https://i.ytimg.com/vi/' + r.videoId + '/mqdefault_live.jpg', live: true
        };
      }).catch(() => null))).then((a) => a.filter(Boolean));
    });
    Promise.all([twJob, kickJob, ytJob]).then(([tw, kc, yt]) => {
      HOME.popCur.twGames = null;
      HOME.popCur.twGameIdx = 0;
      HOME.popCur.twDone = !window.deck.twBrowse;
      HOME.popCur.kick = kc.next || '';
      HOME.popCur.kickDone = !kc.next;
      const ytFirst = yt.slice(0, 8);
      HOME.popCur.ytPool = yt.slice(8);
      HOME.popCur.ytIdx = 0;
      const merged = homePopMerge([], tw.streams, kc.streams, ytFirst);
      if (merged.length) {
        if ((HOME_PAGE.at.pop || 0) === 0 || !HOME.popular.length) HOME.popular = merged;
        else HOME.popular = HOME.popular.concat(homePopMerge(HOME.popular, tw.streams, kc.streams, ytFirst));
      }
    }).catch(() => {}).finally(() => {
      // Failed requests need the same backoff as empty/successful responses.
      // homePaint calls this fetcher again; leaving the timestamp at zero
      // made an unavailable bridge retry continuously.
      HOME.popularAt = Date.now(); HOME.popularBusy = false; homePaint();
    });
  }
  function homePopularMore() {
    if (HOME.popularBusy || HOME.popularMoreBusy || !window.deck || !navigator.onLine) return Promise.resolve(0);
    if (!homeCanLoadMore('pop')) return Promise.resolve(0);
    HOME.popularMoreBusy = true;
    const c = HOME.popCur;
    const twJob = (!c.twDone && window.deck.twBrowse)
      ? (async () => {
          try {
            if (!Array.isArray(c.twGames)) {
              const g = await window.deck.twBrowse({ op: 'games', first: 40 });
              c.twGames = (g && g.ok && Array.isArray(g.games)) ? g.games.map(x => x && x.name).filter(Boolean) : [];
              c.twGameIdx = 0;
            }
            if (c.twGameIdx >= c.twGames.length) { c.twDone = true; return { streams: [] }; }
            const name = c.twGames[c.twGameIdx++];
            if (c.twGameIdx >= c.twGames.length) c.twDone = true;
            const r = await window.deck.twBrowse({ op: 'game', name, first: 24 });
            return (r && r.ok) ? {
              streams: (r.streams || []).map((s) => ({ url: s.url, name: s.name, title: s.title || '', game: s.game || name || '', viewers: s.viewers, thumb: s.thumb, live: true }))
            } : { streams: [] };
          } catch (_) { return { streams: [] }; }
        })()
      : Promise.resolve({ streams: [] });
    const kickJob = (!c.kickDone && c.kick) ? homeFetchKickPage(c.kick, 16) : Promise.resolve({ streams: [], next: null });
    const ytSlice = c.ytPool.slice(c.ytIdx, c.ytIdx + 6);
    c.ytIdx += ytSlice.length;
    return Promise.all([twJob, kickJob]).then(([tw, kc]) => {
      if (!c.kickDone) { c.kick = kc.next || ''; c.kickDone = !kc.next; }
      const added = homePopMerge(HOME.popular, tw.streams, kc.streams, ytSlice);
      if (added.length) {
        HOME.popular = HOME.popular.concat(added);
        if (typeof HOME.pendingAdvance.pop === 'number') {
          HOME_PAGE.at.pop = HOME.pendingAdvance.pop;
          delete HOME.pendingAdvance.pop;
        }
      } else {
        delete HOME.pendingAdvance.pop;
      }
      return added.length;
    }).catch(() => { delete HOME.pendingAdvance.pop; return 0; }).finally(() => {
      HOME.popularMoreBusy = false;
      homePaint();
    });
  }
  function homeUpNextNextYtSeed(peek) {
    const pools = [HOME.upNextExtra || [], Array.isArray(deckRelItems) ? deckRelItems : [], ytQueue || [], watchLater || [], recent || []];
    for (const pool of pools) {
      for (const it of pool) {
        const u = it && it.url;
        if (!u || typeof parseUrl !== 'function') continue;
        const p = parseUrl(u);
        if (p && p.kind === 'youtube' && p.id && !HOME.upNextVisitedYt.has(p.id)) {
          if (!peek) HOME.upNextVisitedYt.add(p.id);
          return p.id;
        }
      }
    }
    return '';
  }
  function homeUpNextMore() {
    if (HOME.upNextMoreBusy || !window.deck) return Promise.resolve(0);
    HOME.upNextLimit = Math.max(HOME.upNextLimit || 32, 32) + 24;
    if (!navigator.onLine) { homePaint(); return Promise.resolve(0); }
    HOME.upNextMoreBusy = true;
    const seen = new Set((HOME.upNextExtra || []).map(x => homeCanonKey(x.url)));
    const pushExtra = (arr) => {
      let n = 0;
      for (const it of (arr || [])) {
        if (!it || !it.url) continue;
        const k = homeCanonKey(it.url);
        if (seen.has(k)) continue;
        seen.add(k);
        HOME.upNextExtra.push(it);
        n++;
      }
      return n;
    };
    const run = async () => {
      let added = 0;
      // 1. Pull batches from remembered watched channels + favorites across YouTube/Twitch/Kick.
      if (!Array.isArray(HOME.upNextChanPool)) {
        try {
          HOME.upNextChanPool = (typeof deckSuggestCrossPlatformChannels === 'function')
            ? deckSuggestCrossPlatformChannels('', '', 12) : [];
        } catch (_) { HOME.upNextChanPool = []; }
        HOME.upNextChanIdx = 0;
      }
      if (typeof deckChannelFeed === 'function' && HOME.upNextChanIdx < HOME.upNextChanPool.length) {
        const batch = HOME.upNextChanPool.slice(HOME.upNextChanIdx, HOME.upNextChanIdx + 3);
        HOME.upNextChanIdx += batch.length;
        const results = await Promise.all(batch.map(ch => Promise.resolve(deckChannelFeed(ch)).catch(() => [])));
        const maxLen = Math.max(0, ...results.map(r => (Array.isArray(r) ? r.length : 0)));
        const mixed = [];
        for (let i = 0; i < maxLen; i++) {
          for (const r of results) if (Array.isArray(r) && r[i]) mixed.push(r[i]);
        }
        added += pushExtra(mixed);
      }
      // 2. Walk YouTube related-video graph for true infinite suggestions.
      if (added < 8 && window.deck.fetchText && typeof deckParseYTRelated === 'function') {
        for (let tries = 0; tries < 2 && added < 8; tries++) {
          const seedId = homeUpNextNextYtSeed();
          if (!seedId) break;
          try {
            const rh = await window.deck.fetchText('https://www.youtube.com/watch?v=' + encodeURIComponent(seedId));
            const rtxt = rh && (rh.text || rh);
            if (typeof rtxt === 'string' && rtxt) {
              const rel = deckParseYTRelated(rtxt, seedId).map(v => ({
                url: 'https://www.youtube.com/watch?v=' + v.videoId,
                title: v.title, channel: v.channel || '', views: v.views, watching: v.watching,
                tag: v.upcoming ? 'upcoming' : v.live ? 'live' : 'video',
                upcoming: !!v.upcoming, live: !!v.live, pastLive: !!v.pastLive, thumb: v.thumb
              }));
              added += pushExtra(rel);
            }
          } catch (_) {}
        }
      }
      if (added === 0 && HOME.upNextChanIdx >= HOME.upNextChanPool.length && !homeUpNextNextYtSeed(true)) {
        HOME.upNextDone = true;
      }
      if (typeof HOME.pendingAdvance.next === 'number') {
        if (added > 0 || HOME.upNextLimit > 32) HOME_PAGE.at.next = HOME.pendingAdvance.next;
        delete HOME.pendingAdvance.next;
      }
      return added;
    };
    return run().catch(() => { delete HOME.pendingAdvance.next; return 0; }).finally(() => {
      HOME.upNextMoreBusy = false;
      homePaint();
    });
  }
  function homeLoadMore(key) {
    if (key === 'pop') return homePopularMore();
    if (key === 'next') return homeUpNextMore();
    return Promise.resolve(0);
  }
  function homeCard(it, idx) {
    const plat = (() => { try { return deckPlatOf(it.url); } catch (e) { return ''; } })();
    const sub = it.live
      ? (it.viewers != null ? deckCompactViewers(it.viewers) + ' watching' : 'Live now') + (it.game ? ' · ' + it.game : '')
      : it.pct != null ? it.pct + '% · ' + fmtTime(it.left) + ' left' : '';
    const hasImg = !!(it.thumb || it.avatar);
    const loadMode = idx < 6 ? 'eager' : 'lazy';
    const factsHtml = !it.live ? deckVideoFactsHtml(it.url, it.dur) : '';
    const titleTrim = String(it.title || '').trim();
    const dupChan = !it.live && titleTrim && factsHtml && factsHtml.toLowerCase().includes(titleTrim.toLowerCase());
    const showTitle = titleTrim && !dupChan;
    return '<button type="button" class="dk-home-card" data-url="' + escHtml(it.url) + '" data-tip-url="' + escHtml(it.url) + '" data-drag-url="' + escHtml(it.url) + '" draggable="true">' +
      '<span class="dk-home-th' + (hasImg ? '' : ' thumb-ready') + '">' + (it.thumb ? '<img alt="" loading="' + loadMode + '" decoding="async" src="' + escHtml(it.thumb) + '">' : (it.avatar ? '<img class="av" alt="" loading="' + loadMode + '" decoding="async" src="' + escHtml(it.avatar) + '">' : (deckPlatSvg(plat) || deckIcon('play')))) +
        (it.live ? '<span class="dk-home-live">LIVE</span>' : '') +
        (it.pct != null ? '<span class="dk-home-bar"><i style="width:' + Math.max(3, Math.min(100, it.pct)) + '%"></i></span>' : '') +
      '</span>' +
      '<span class="dk-home-txt"><b data-truncate>' + escHtml(it.name) + '</b>' +
        (showTitle ? '<em class="t" data-truncate>' + escHtml(titleTrim) + '</em>' : '') +
        (sub || plat ? '<em class="s" data-truncate>' + (plat ? deckPlatSvg(plat) : '') + escHtml(sub) + '</em>' : '') +
        factsHtml + '</span></button>';
  }
  function homeSection(key, cls, icon, title, note, items) {
    if (!items.length) return '';
    return '<section class="dk-home-sec ' + cls + '" data-home-sec="' + key + '" data-home-title="' + escHtml(title) + '"><h4>' + deckIcon(icon) + '<span>' + title + '</span>' + (note ? '<em>' + note + '</em>' : '') + '</h4>' +
      '<div class="dk-home-rowwrap">' +
        '<button type="button" class="dk-home-arrow prev" data-home-nav="-1" aria-label="Earlier ' + title + '" title="Show earlier ' + title + '" hidden>' + deckIcon('back') + '</button>' +
        '<div class="dk-home-row">' + items.map((it, idx) => homeCard(it, idx)).join('') + '</div>' +
        '<button type="button" class="dk-home-arrow next" data-home-nav="1" aria-label="More ' + title + '" title="Show more ' + title + '" hidden>' + deckIcon('forward') + '</button>' +
      '</div></section>';
  }
  // Each row pages through its items: the arrows show the next set until the
  // list is exhausted, then the arrow disables. The index lives per section so
  // a repaint (new thumb, live check) keeps the page the user was on.
  const HOME_PAGE = { at: {} };
  function homeCols(row, knownWidth, knownCompact) {
    const home = knownWidth != null ? null : row.closest('.dk-home');
    const width = knownWidth != null ? knownWidth : (home?.clientWidth || row.clientWidth);
    const compact = knownCompact != null ? knownCompact : !!home?.classList.contains('compact');
    const gap = compact ? 8 : 10, gutters = compact ? 48 : 56;
    const cols = Math.max(1, Math.min(8, Math.floor((width - gutters + gap) / ((compact ? 190 : 210) + gap))));
    const gtc = 'repeat(' + cols + ',minmax(0,1fr))';
    if (row.style.gridTemplateColumns !== gtc) row.style.gridTemplateColumns = gtc;
    return cols;
  }
  function homePage(sec, dir) {
    if (!sec) return;
    const row = sec.querySelector('.dk-home-row');
    if (!row) return;
    const key = sec.getAttribute('data-home-sec') || '';
    const cols = Math.max(1, parseInt(sec.getAttribute('data-home-cols'), 10) || 1);
    // Page starts only: the last page may be partial but must not overlap.
    const lastAt = Math.max(0, (Math.ceil(row.children.length / cols) - 1) * cols);
    const cur = Math.max(0, parseInt(sec.getAttribute('data-home-at'), 10) || 0);
    if (dir > 0 && cur + cols >= row.children.length && homeCanLoadMore(key)) {
      HOME.pendingAdvance[key] = cur + cols;
      homeLoadMore(key);
      return;
    }
    const at = Math.max(0, Math.min(lastAt, cur + dir * cols));
    if(at===cur)return;
    if (dir > 0 && at + cols * 2 >= row.children.length && homeCanLoadMore(key)) {
      homeLoadMore(key);
    }
    row._homeSlide?.();
    const mo=window.__deckMotion;
    const motion=!document.hidden&&typeof row.animate==='function'&&!(mo?mo.off():matchMedia('(prefers-reduced-motion: reduce)').matches);
    let ghost,rect,host;
    if(motion){
      host=row.parentElement;rect=row.getBoundingClientRect();const h=host.getBoundingClientRect();
      ghost=row.cloneNode(true);ghost.removeAttribute('id');ghost.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));ghost.classList.add('dk-home-slide-ghost');ghost.inert=true;ghost.setAttribute('aria-hidden','true');
      Object.assign(ghost.style,{left:(rect.left-h.left)+'px',top:(rect.top-h.top)+'px',width:rect.width+'px',height:rect.height+'px'});
    }
    HOME_PAGE.at[key] = at;
    homePaginate(sec.closest('.dk-home'));
    if(ghost){
      host.append(ghost);const distance=Math.min(rect.width*.35,180)*dir;
      const style=mo?mo.style():'slide';
      const options={duration:mo?mo.ms(260):260,easing:'cubic-bezier(.2,.75,.25,1)'};
      const outFrames=style==='fade'?[{opacity:1},{opacity:0}]:style==='scale'?[{transform:'none',opacity:1},{transform:'scale(.96)',opacity:0}]:[{transform:'translateX(0)',opacity:1},{transform:'translateX('+(-distance)+'px)',opacity:0}];
      const inFrames=style==='fade'?[{opacity:0},{opacity:1}]:style==='scale'?[{transform:'scale(.96)',opacity:0},{transform:'none',opacity:1}]:[{transform:'translateX('+distance+'px)',opacity:0},{transform:'translateX(0)',opacity:1}];
      const outgoing=ghost.animate(outFrames,options);
      const incoming=row.animate(inFrames,options);
      const cleanup=()=>{outgoing.cancel();incoming.cancel();ghost.remove();if(row._homeSlide===cleanup)row._homeSlide=null;};row._homeSlide=cleanup;
      Promise.allSettled([outgoing.finished,incoming.finished]).then(cleanup);
    }
  }
  function homeMeasureArrows(el) {
    if (!el) return;
    const reads = [];
    el.querySelectorAll('.dk-home-sec').forEach((sec) => {
      const row = sec.querySelector('.dk-home-row');
      if (!row || !row.parentElement) return;
      const at = Number(sec.getAttribute('data-home-at')) || 0;
      const picture = row.children[at]?.querySelector('.dk-home-th');
      if (picture) reads.push({ wrap: row.parentElement, r: picture.getBoundingClientRect(), wr: row.parentElement.getBoundingClientRect() });
    });
    for (const m of reads) {
      const val = (m.r.top - m.wr.top + m.r.height / 2) + 'px';
      if (m.wrap.style.getPropertyValue('--home-arrow-y') !== val) m.wrap.style.setProperty('--home-arrow-y', val);
    }
  }
  function homePaginate(el, measureArrows) {
    if (!el) return;
    const secs = Array.from(el.querySelectorAll('.dk-home-sec'));
    if (!secs.length) return;
    // Read container width ONCE before writing gridTemplateColumns across all sections.
    const homeW = el.clientWidth;
    const compact = el.classList.contains('compact');
    const plans = [];
    for (const sec of secs) {
      const row = sec.querySelector('.dk-home-row');
      if (!row || !row.children.length) continue;
      plans.push({ sec, row, cards: Array.from(row.children), cols: homeCols(row, homeW || undefined, compact) });
    }
    for (const { sec, row, cards, cols } of plans) {
      const key = sec.getAttribute('data-home-sec') || '';
      const prev = sec.querySelector('.dk-home-arrow.prev');
      const next = sec.querySelector('.dk-home-arrow.next');
      if(prev)prev.hidden=false;
      if(next)next.hidden=false;
      const paged=cards.length>cols,alwaysArrows=true;
      const pages = Math.max(1, Math.ceil(cards.length / cols));
      // The last page starts on a page boundary too, so it can be partial but
      // never repeats a card from the page before it.
      const lastAt = Math.max(0, (pages - 1) * cols);
      // Keep the raw offset the user landed on: a resize can measure a
      // transient width, and storing the snapped value would drift the page.
      const raw = HOME_PAGE.at[key] || 0;
      const at = Math.max(0, Math.min(lastAt, Math.floor(raw / cols) * cols));
      const end = Math.min(cards.length, at + cols);
      cards.forEach((c, i) => { const off = i < at || i >= end; if (c.classList.contains('dk-home-off') !== off) c.classList.toggle('dk-home-off', off); });
      // Lazily fetch video facts for visible + next page on Continue Watching / Up Next.
      if ((key === 'cont' || key === 'next') && typeof deckVideoFactsFetch === 'function') {
        const prefEnd = Math.min(cards.length, end + cols);
        for (let fi = at; fi < prefEnd; fi++) {
          const fu = cards[fi] && cards[fi].dataset && cards[fi].dataset.url;
          if (fu) deckVideoFactsFetch(fu);
        }
      }
      const name = sec.getAttribute('data-home-title') || '';
      // Horizontal trackpad / Shift+wheel scroll pages the shelf smoothly.
      const wrap = row.parentElement;
      if (wrap && !wrap._deckWheelBound) {
        wrap._deckWheelBound = '1';
        let wheelAt = 0;
        wrap.addEventListener('wheel', (e) => {
          const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
          if (Math.abs(dx) < 18) return;
          e.preventDefault();
          const now = Date.now();
          if (now - wheelAt < 240) return;
          wheelAt = now;
          homePage(sec, dx > 0 ? 1 : -1);
        }, { passive: false });
      }
      // Bind directly on the button as well as the shared handler: rows are
      // rebuilt often, and a capture listener elsewhere must not be able to
      // swallow a paging click.
      [[prev, -1], [next, 1]].forEach(([b, dir]) => {
        if (!b || b._deckPageBound) return;
        b._deckPageBound = '1';
        // Paging controls must not activate their slot on pointerdown:
        // activation runs auto-fit/layout side effects (grid converts)
        // instead of just paging the row.
        b.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
        b.addEventListener('click', (e) => {
          if (b.disabled) return;
          e.preventDefault();
          e.stopPropagation();
          homePage(sec, dir);
        });
      });
      if (prev) {
        const ph = !paged&&!alwaysArrows, pd = at <= 0;
        const pt = pd ? 'Start of ' + name : 'Show earlier ' + name;
        const pa = pd ? 'Start of ' + name : 'Earlier ' + name;
        if (prev.hidden !== ph) prev.hidden = ph;
        if (prev.disabled !== pd) prev.disabled = pd;
        if (prev.title !== pt) prev.title = pt;
        if (prev.getAttribute('aria-label') !== pa) prev.setAttribute('aria-label', pa);
      }
      if (next) {
        const canMore = homeCanLoadMore(key);
        const busy = (key === 'pop' && HOME.popularMoreBusy) || (key === 'next' && HOME.upNextMoreBusy);
        const nh = !paged && !alwaysArrows && !canMore;
        const nd = end >= cards.length && !canMore;
        const nt = busy && end >= cards.length ? 'Loading more ' + name + '…' : nd ? 'End of ' + name : 'Show more ' + name;
        const na = busy && end >= cards.length ? 'Loading more ' + name : nd ? 'End of ' + name : 'More ' + name;
        if (next.hidden !== nh) next.hidden = nh;
        if (next.disabled !== nd) next.disabled = nd;
        if (next.title !== nt) next.title = nt;
        if (next.getAttribute('aria-label') !== na) next.setAttribute('aria-label', na);
      }
      if (sec.getAttribute('data-home-at') !== String(at)) sec.setAttribute('data-home-at', String(at));
      if (sec.getAttribute('data-home-cols') !== String(cols)) sec.setAttribute('data-home-cols', String(cols));
    }
    if (measureArrows !== false) homeMeasureArrows(el);
  }
  function homeRelatedSoon(){
    const seed=slots[activeSlot]?.url||slots.find(slot=>slot?.url)?.url||'library';
    if(HOME.relatedBusy||HOME.relatedSeed===seed&&Date.now()-(HOME.relatedAt||0)<300000)return;
    HOME.relatedSeed=seed;HOME.relatedAt=Date.now();HOME.relatedBusy=true;
    Promise.resolve(deckRelatedFetch(activeSlot)).catch(()=>{}).finally(()=>{HOME.relatedBusy=false;homeSoon();});
  }
  const homeRenderRelated=renderRelated;
  renderRelated=function(){const result=homeRenderRelated.apply(this,arguments);homeSoon();return result;};
  function homeTarget() {
    if (!homeOn()) return -1;
    const n = typeof layoutCount === 'number' ? layoutCount : 1;
    // Keep multi-slot layouts clean and balanced: only mount the full Home
    // discovery feed when viewing a single slot.
    if (n > 1) return -1;
    if (activeSlot < n && !slots[activeSlot]) return activeSlot;
    for (let i = 0; i < n; i++) if (!slots[i]) return i;
    return -1;
  }
  function homeFitKey(box) {
    const r = box.getBoundingClientRect(), css = getComputedStyle(box);
    return [r.width, r.height, window.devicePixelRatio, document.body.className, document.documentElement.className,
      css.fontFamily, css.fontSize, css.lineHeight, css.padding, css.gap].join('|');
  }
  function homeInstall(el,html){
    if(!el.children.length){el.innerHTML=html;return;}
    const next=document.createElement('div');next.innerHTML=html;
    const sections=new Map([...el.children].map(section=>[section.dataset.homeSec,section])),keep=[];
    const sync=(parent,nodes)=>{const wanted=new Set(nodes);for(const node of [...parent.children])if(!wanted.has(node))node.remove();nodes.forEach((node,index)=>{if(parent.children[index]!==node)parent.insertBefore(node,parent.children[index]||null);});};
    const top=el.parentElement.scrollTop,focused=el.contains(document.activeElement)?document.activeElement:null;
    for(const fresh of [...next.children]){
      const old=sections.get(fresh.dataset.homeSec),row=old?.querySelector('.dk-home-row'),incoming=fresh.querySelector('.dk-home-row');
      if(!row||!incoming){keep.push(fresh);continue;}
      const cards=new Map([...row.children].map(card=>[card.dataset.url,card]));
      const nodes=[...incoming.children].map(card=>{const prior=cards.get(card.dataset.url);if(!prior)return card;if(deckVisualMarkupKey(prior.innerHTML)!==deckVisualMarkupKey(card.innerHTML))prior.innerHTML=card.innerHTML;return prior;});
      sync(row,nodes);keep.push(old);
    }
    sync(el,keep);el.parentElement.scrollTop=top;if(focused?.isConnected&&document.activeElement!==focused)focused.focus({preventScroll:true});
  }
  function homeSyncSingleEmpty() {
    try {
      const n = typeof layoutCount === 'number' ? layoutCount : 1;
      const want = n === 1 && !(Array.isArray(slots) && slots[0]);
      if (document.body.classList.contains('dk-single-empty') !== want) document.body.classList.toggle('dk-single-empty', want);
    } catch (_) {}
  }
  function homePaint() {
    homeSyncSingleEmpty();
    if(!DeckPanelRuntime.owns('players'))return;
    if(deckAppHidden||document.hidden)return;
    if (document.querySelector('#vodBrowser.open, #settingsModal.open, #fxModal.open, #tvLibraryModal.open')) return;
    try {
      const t = homeTarget();
      document.querySelectorAll('.dk-home').forEach(el => { const box = el.closest('.dk-empty'); if (!box || +box.dataset.slot !== t) { el.remove(); if (box) box.classList.remove('has-home'); } });
      if (t < 0 || !screens[t]) return;
      const box = screens[t].querySelector('.dk-empty');
      if (!box) return;
      const r = box.getBoundingClientRect();
      const fits = r.width >= HOME_MIN_W && r.height >= HOME_MIN_H;
      let el = box.querySelector('.dk-home');
      if (!fits) { if (el) el.remove(); box.classList.remove('has-home'); return; }
      homePopularFetch();
      homeRelatedSoon();
      const live = homeLive();
      const liveUrls = new Set(live.map(x => x.url));
      const cont = homeStableContinue(homeContinue());
      const rec = cont.length ? [] : homeRecent().filter(x => !liveUrls.has(x.url));
      const pop = HOME.popular.filter(x => !liveUrls.has(x.url));
      const upNext = homeUpNext(live.concat(cont, rec, pop).map(item => item.url), HOME.upNextLimit);
      // If Up Next is sparse on an empty slot, automatically fetch a first
      // batch of cross-platform channel / related suggestions.
      if (!HOME.upNextBooted && upNext.length < 12 && !HOME.upNextMoreBusy && navigator.onLine) {
        HOME.upNextBooted = true;
        homeUpNextMore();
      }
      // Taller slots fit all three rows; shorter ones keep the first two.
      const rows = [
        homeSection('live', 'live', 'live', 'Live now', 'from your favorites', live),
        cont.length ? homeSection('cont', 'cont', 'clock', 'Continue watching', '', cont) : homeSection('recent', 'cont', 'clock', 'Recent', '', rec),
        homeSection('pop', 'pop', 'zap', 'Popular live', 'Twitch · Kick · YouTube', pop),
        homeSection('next', 'next', 'play', 'Up next', 'related suggestions, queue & saved videos', upNext)
      ].filter(Boolean);
      if (!rows.length) { if (el) el.remove(); box.classList.remove('has-home'); return; }
      const content = deckVisualMarkupKey(rows.join('')), fit = box._homeFit;
      // The fitting loop may choose fewer rows than `rows` contains. Starting
      // again from the full set on every observer tick rebuilt all the cards,
      // whose mutations scheduled this painter again. Reuse the fitted result
      // until content or the actual layout/font measurements change.
      if (fit && fit.content === content && fit.key === homeFitKey(box) && fit.el === el) return;
      if (!el) { el = document.createElement('div'); el.className = 'dk-home'; box.appendChild(el); }
      if (!box.classList.contains('has-home')) box.classList.add('has-home');
      // As many rows as the slot holds without clipping the buttons above.
      // Smaller cards before fewer rows.
      for (let n = rows.length; n >= (upNext.length?rows.length:1); n--) {
        const html = rows.slice(0, n).join('');
        const visualKey=deckVisualMarkupKey(html);
        if (el._h !== visualKey) { el._h = visualKey; homeInstall(el,html); }
        for (const compact of [false, true]) {
          el.classList.toggle('compact', compact);
          el.querySelectorAll('.dk-home-row').forEach(row=>row.dataset.homeRows='1');
          homePaginate(el, false);
          if (box.scrollHeight <= box.clientHeight + 1) {
            homeMeasureArrows(el);
            box._homeFit = { content, key: homeFitKey(box), el };
            return;
          }
        }
      }
      // Preserve the fourth shelf on shorter screens; scrolling beats losing it.
      if(upNext.length){el.classList.add('compact');const html=rows.join(''),key=deckVisualMarkupKey(html);if(el._h!==key){homeInstall(el,html);el._h=key;}el.querySelectorAll('.dk-home-row').forEach(row=>row.dataset.homeRows='1');homePaginate(el);box._homeFit={content,key:homeFitKey(box),el};return;}
      el.remove(); box.classList.remove('has-home');
      box._homeFit = { content, key: homeFitKey(box), el: null };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:147', e); }
  }
  try { homePaint = deckHookable('homePaint', homePaint); } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:149', e); }   // hooks: 01a
  // Row arrows page through the shelf. The buttons bind in homePaginate (they
  // are rebuilt with the cards) and stop the click before the empty slot's own
  // handler can focus the link box.
  document.addEventListener('click', (e) => {
    const c = e.target && e.target.closest ? e.target.closest('.dk-home-card') : null;
    if (!c) return;
    const box = c.closest('.dk-empty');
    if (!box) return;
    e.stopPropagation();
    const slot = +box.dataset.slot;
    try { input.value = c.dataset.url; loadUrl(c.dataset.url, slot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:157', err); }
  });
  // Clicking the empty slot focuses the link box; a card click must not.
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('.dk-home-card')) {
      try { const box = e.target.closest('.dk-empty'); if (box) setActiveSlot(+box.dataset.slot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:162', err); }
    }
  }, true);
  // Right-click a card: the usual media menu. (The slot-level handler would
  // see an empty slot and offer nothing, so this runs first.)
  window.addEventListener('contextmenu', (e) => {
    const c = e.target && e.target.closest ? e.target.closest('.dk-home-card') : null;
    if (!c) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    try { const t = c.querySelector('b'); deckCtxOpen(e.clientX, e.clientY, { url: c.dataset.url, title: t ? t.textContent : '' }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:172', err); }
  }, true);
  let homeT = 0, homeContinueAt = 0, homeWatchAt = 0, homeInfoAt = 0;
  // Painting measures the slot (forced layout): wait for an idle moment so it
  // never lands inside startup or a burst of slot changes.
  function homeSoon() {
    homeSyncSingleEmpty();
    if (typeof deckBootDone !== 'undefined' && !deckBootDone) return;
    clearTimeout(homeT);
    if(deckAppHidden||document.hidden)return;
    // Native playback time updates also mutate the player subtree. With all
    // visible slots occupied there is no shelf to measure or repaint.
    if(homeTarget()<0&&!playersEl.querySelector('.dk-home')){homeContOrder=null;return;}
    homeT = setTimeout(() => { if (typeof requestIdleCallback === 'function') requestIdleCallback(() => homePaint(), { timeout: 600 }); else homePaint(); }, 180);
  }
  function homeOnCollections(e) {
    // setResume() fires deck-collections-changed('continue') every few seconds
    // while any video plays; throttling those ticks avoids rebuilding the home
    // shelf 15-30x per minute on multi-slot layouts with an empty slot.
    const kind = e && e.detail && (typeof e.detail === 'string' ? e.detail : e.detail.kind);
    if (kind === 'continue') {
      const hasPlaying = Array.isArray(slots) && slots.some(s => s && s.url);
      if (hasPlaying && Date.now() - homeContinueAt < 15000) return;
      homeContinueAt = Date.now();
    }
    homeSoon();
  }
  function homeOnWatchChanged(e) {
    // Playback progress updates also emit deck-watch-changed; throttle automatic
    // ticks while a slot is playing while letting explicit manual toggles repaint.
    const manual = !!(e && e.detail && (e.detail.manual || e.detail.explicit));
    if (manual) homeContOrder = null;
    const hasPlaying = Array.isArray(slots) && slots.some(s => s && s.url);
    if (!manual && hasPlaying && Date.now() - homeWatchAt < 15000) return;
    homeWatchAt = Date.now();
    homeSoon();
  }
  function homeOnMediaInfo() {
    const now = Date.now();
    const vbOpen = typeof deckVB !== 'undefined' && deckVB && deckVB.el && deckVB.el.classList.contains('open');
    if (vbOpen && now - homeInfoAt < 4000) return;
    const hasPlaying = Array.isArray(slots) && slots.some(s => s && s.url);
    if (hasPlaying && now - homeInfoAt < 2500) return;
    homeInfoAt = now;
    homeSoon();
  }
  function homeOnPlayersMutate(records) {
    // Ignore DOM churn inside active player slots or inside the home shelf
    // itself; only repaint when slot structure or empty-slot boxes change.
    let relevant = false;
    for (let i = 0; i < records.length; i++) {
      const m = records[i];
      if (!m || m.type !== 'childList') continue;
      const t = m.target;
      if (t === playersEl) { relevant = true; break; }
      if (t && t.closest && t.closest('.dk-home')) continue;
      if (t && t.classList && (t.classList.contains('screen-frame') || t.classList.contains('screen'))) {
        const touched = (nodes) => {
          for (let j = 0; j < nodes.length; j++) {
            const n = nodes[j];
            if (n && n.nodeType === 1 && (n.classList.contains('dk-empty') || n.tagName === 'IFRAME' || n.tagName === 'WEBVIEW' || n.classList.contains('nv-wrap'))) return true;
          }
          return false;
        };
        if (touched(m.addedNodes) || touched(m.removedNodes)) { relevant = true; break; }
      }
    }
    if (relevant) homeSoon();
  }
  window.addEventListener('deck-media-info',homeOnMediaInfo);
  window.addEventListener('deck-watch-changed',homeOnWatchChanged);
  window.addEventListener('deck-collections-changed',homeOnCollections);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)homeSoon();});
  try {
    new MutationObserver(homeOnPlayersMutate).observe(playersEl, { childList: true, subtree: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(homeSoon).observe(playersEl);
    const __rfHome = renderFavorites;
    renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return; const r = __rfHome.apply(this, arguments); homeSoon(); return r; };
    deckHookAfter('setActiveSlot', '181-empty-home', () => { homeSoon(); }, { order: 60 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:188', e); }
  deckEvery(20000, () => { if (!document.hidden) homeSoon(); });
  setTimeout(homeSoon, 1500);
  // Settings ▸ off switch lives in the More menu (View).
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !document.getElementById('emptyHomeToggle')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'emptyHomeToggle';
      const paint = () => { b.textContent = (homeOn() ? 'Hide' : 'Show') + ' home shelf in empty slots'; };
      paint();
      b.title = 'Live favorites, Continue watching and popular streams inside an empty slot';
      b.addEventListener('click', () => { try { localStorage.setItem('deck_empty_home', homeOn() ? '0' : '1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:200', e); } paint(); homePaint(); errorLine.textContent = 'Home shelf ' + (homeOn() ? 'shown' : 'hidden') + ' in empty slots.'; });
      const sec = typeof deckMenuSection === 'function' ? deckMenuSection('View') : null;
      (sec || menu).appendChild(b);
      try { if (typeof DECK_MENU_ICONS === 'object') DECK_MENU_ICONS.emptyHomeToggle = 'homeShelf'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:203', e); }
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:205', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      homeUpNext: (excluded, limit) => homeUpNext(excluded, limit),
      homeContinue: () => homeContinue(),
      homeStableContinue: () => homeStableContinue(homeContinue()),
      homePopularMore: () => homePopularMore(),
      homeUpNextMore: () => homeUpNextMore(),
      homeState: () => ({
        popularCount: HOME.popular.length,
        popCur: { twDone: HOME.popCur.twDone, twGameIdx: HOME.popCur.twGameIdx, kick: !!HOME.popCur.kick, kickDone: HOME.popCur.kickDone, ytPoolLeft: Math.max(0, HOME.popCur.ytPool.length - HOME.popCur.ytIdx) },
        upNextExtra: HOME.upNextExtra.length,
        upNextLimit: HOME.upNextLimit,
        upNextDone: HOME.upNextDone,
        pages: Object.assign({}, HOME_PAGE.at)
      }),
      homePaint: () => { homePaint(); const el = document.querySelector('.dk-home'); return el ? { slot: +el.closest('.dk-empty').dataset.slot, secs: Array.from(el.querySelectorAll('.dk-home-sec h4 span')).map(s => s.textContent), cards: el.querySelectorAll('.dk-home-card').length } : null; },
      homeSeedPopular: (list) => { HOME.popular = list; HOME.popularAt = Date.now(); homePaint(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('181-empty-home:211', e); }
