  // ═══ Grouped lists: platform › channel (or AI category), collapsible ═══
  // Media queue, Watch later and Continue watching group their items by
  // platform, then by channel inside a platform that has more than one; with
  // an AI model set up, a list can group by AI category instead (the same
  // categories and cache as History & stats). Every section header collapses
  // and expands, and the state is remembered per list.
  // Items are never moved or wrapped: many modules read
  // `:scope > .queue-item` and treat its position as the queue index. The
  // lists are flex containers, so headers are added as extra children and a
  // CSS `order` places every item under its group — numbering, drag and
  // drop, selection and autoplay order are untouched.
  const LGRP = { lists: {}, aiDone: new Set(), aiBusy: false, aiNext: 0, resolveAt: {} };
  const LG_KEY = 'deck_list_groups_v1';
  const LG_PLAT = { youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', local: 'Local files', spotify: 'Spotify', x: 'X', rumble: 'Rumble', tiktok: 'TikTok', vimeo: 'Vimeo', soundcloud: 'SoundCloud', dailymotion: 'Dailymotion', bandcamp: 'Bandcamp', instagram: 'Instagram', 'instagram-live': 'Instagram', facebook: 'Facebook', trovo: 'Trovo', dgg: 'Destiny.gg', website: 'Websites', other: 'Other' };
  let __lgStoreRaw = null, __lgStoreVal = null;
  function lgStore() {
    try {
      const raw = (typeof deckPrefGet === 'function' ? deckPrefGet(LG_KEY) : localStorage.getItem(LG_KEY)) || '{}';
      if (raw === __lgStoreRaw && __lgStoreVal) return __lgStoreVal;
      __lgStoreRaw = raw;
      __lgStoreVal = JSON.parse(raw) || {};
      return __lgStoreVal;
    } catch (e) { return {}; }
  }
  function lgSave(o) {
    try {
      const raw = JSON.stringify(o);
      localStorage.setItem(LG_KEY, raw);
      __lgStoreRaw = raw;
      __lgStoreVal = o || {};
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:16', e); }
  }
  function lgAiReady() { return typeof aiModelConfigured === 'function' && aiModelConfigured(); }
  function lgMode(id) {
    const o = lgStore()[id] || {};
    const m = ['topics','ai','ai-subtopic','ai-format','off'].includes(o.mode) ? o.mode : 'platform';
    return m.startsWith('ai') && !lgAiReady() ? 'platform' : m;
  }
  function lgSetMode(id, mode) {
    const s = lgStore(); s[id] = Object.assign({}, s[id], { mode }); lgSave(s);
    lgApply(id,{animate:true});
  }
  const LG_SORTS = ['default', 'added-newest', 'added-oldest', 'newest', 'oldest', 'alpha', 'alpha-desc'];
  const LG_SORT_OPTS = [
    ['default', 'Default order'],
    ['added-newest', 'Newest added'],
    ['added-oldest', 'Earliest added'],
    ['newest', 'Newest uploaded'],
    ['oldest', 'Oldest uploaded'],
    ['alpha', 'A → Z'],
    ['alpha-desc', 'Z → A']
  ];
  const LG_ALPHA_CMP = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { sensitivity: 'base', numeric: true });
  function lgSort(id) {
    const o = lgStore()[id] || {};
    return LG_SORTS.includes(o.sort) ? o.sort : 'default';
  }
  function lgSetSort(id, sort) {
    const val = LG_SORTS.includes(sort) ? sort : 'default';
    const s = lgStore(); s[id] = Object.assign({}, s[id], { sort: val }); lgSave(s);
    if (id === 'queue') {
      const inl = document.getElementById('queueInlineSort');
      if (inl && inl.value !== val) inl.value = val;
    }
    lgApply(id, { animate: true });
  }
  function lgItemAddedMs(x) {
    try {
      const cand = Number(x?.info?.addedAt || x?.info?.added || 0);
      return Number.isFinite(cand) && cand > 0 ? cand : 0;
    } catch (_) { return 0; }
  }
  function lgItemPubMs(x) {
    try {
      const vi = (typeof deckVinfoGet === 'function' && x && x.url) ? (deckVinfoGet(x.url) || {}) : {};
      const cand = Number(vi.pubMs || vi.dateMs || x?.info?.publishedAt || x?.info?.dateMs || x?.info?.pubMs || x?.info?.addedAt || 0);
      return Number.isFinite(cand) && cand > 0 ? cand : 0;
    } catch (_) { return 0; }
  }
  function lgItemTitle(x) {
    try {
      const dom = x?.el?.querySelector?.('.q-label,.cc-label,.label')?.textContent?.trim() || '';
      if (dom) return dom;
      const vi = (typeof deckVinfoGet === 'function' && x && x.url) ? (deckVinfoGet(x.url) || {}) : {};
      return String(vi.title || x?.title || '').trim();
    } catch (_) { return String(x?.title || ''); }
  }
  function lgSortItems(arr, sort) {
    if (!arr || arr.length < 2 || sort === 'default') return arr;
    const copy = arr.slice();
    if (sort === 'added-newest') {
      copy.sort((a, b) => (lgItemAddedMs(b) - lgItemAddedMs(a)) || ((b._idx || 0) - (a._idx || 0)));
    } else if (sort === 'added-oldest') {
      copy.sort((a, b) => {
        const ta = lgItemAddedMs(a) || Number.MAX_SAFE_INTEGER;
        const tb = lgItemAddedMs(b) || Number.MAX_SAFE_INTEGER;
        return (ta - tb) || ((a._idx || 0) - (b._idx || 0));
      });
    } else if (sort === 'newest') {
      copy.sort((a, b) => (lgItemPubMs(b) - lgItemPubMs(a)) || LG_ALPHA_CMP(lgItemTitle(a), lgItemTitle(b)));
    } else if (sort === 'oldest') {
      copy.sort((a, b) => {
        const ta = lgItemPubMs(a) || Number.MAX_SAFE_INTEGER;
        const tb = lgItemPubMs(b) || Number.MAX_SAFE_INTEGER;
        return (ta - tb) || LG_ALPHA_CMP(lgItemTitle(a), lgItemTitle(b));
      });
    } else if (sort === 'alpha') {
      copy.sort((a, b) => LG_ALPHA_CMP(lgItemTitle(a), lgItemTitle(b)));
    } else if (sort === 'alpha-desc') {
      copy.sort((a, b) => LG_ALPHA_CMP(lgItemTitle(b), lgItemTitle(a)));
    }
    return copy;
  }
  function lgGroupAddedKey(items, newest) {
    let bestTs = newest ? -1 : Number.MAX_SAFE_INTEGER;
    let bestIdx = newest ? -1 : Number.MAX_SAFE_INTEGER;
    for (const it of (items || [])) {
      const ts = lgItemAddedMs(it) || (newest ? 0 : Number.MAX_SAFE_INTEGER);
      const idx = Number.isFinite(it?._idx) ? it._idx : (newest ? -1 : Number.MAX_SAFE_INTEGER);
      if (newest) {
        if (ts > bestTs || (ts === bestTs && idx > bestIdx)) { bestTs = ts; bestIdx = idx; }
      } else {
        if (ts < bestTs || (ts === bestTs && idx < bestIdx)) { bestTs = ts; bestIdx = idx; }
      }
    }
    return { ts: bestTs, idx: bestIdx };
  }
  function lgGroupUploadMs(items, newest) {
    let best = newest ? 0 : Number.MAX_SAFE_INTEGER;
    for (const it of (items || [])) {
      const t = lgItemPubMs(it);
      if (!t) continue;
      if (newest) { if (t > best) best = t; }
      else { if (t < best) best = t; }
    }
    return best;
  }
  function lgSortGroups(arr, sort, labelFn, itemsFn, isMiscFn) {
    if (!arr || arr.length < 2) return arr;
    const copy = arr.slice();
    copy.sort((a, b) => {
      if (isMiscFn) {
        const ma = isMiscFn(a) ? 1 : 0, mb = isMiscFn(b) ? 1 : 0;
        if (ma !== mb) return ma - mb;
      }
      if (sort === 'added-newest') {
        const ka = lgGroupAddedKey(itemsFn(a), true), kb = lgGroupAddedKey(itemsFn(b), true);
        if (kb.ts !== ka.ts) return kb.ts - ka.ts;
        if (kb.idx !== ka.idx) return kb.idx - ka.idx;
        return LG_ALPHA_CMP(labelFn(a), labelFn(b));
      }
      if (sort === 'added-oldest') {
        const ka = lgGroupAddedKey(itemsFn(a), false), kb = lgGroupAddedKey(itemsFn(b), false);
        if (ka.ts !== kb.ts) return ka.ts - kb.ts;
        if (ka.idx !== kb.idx) return ka.idx - kb.idx;
        return LG_ALPHA_CMP(labelFn(a), labelFn(b));
      }
      if (sort === 'newest') {
        const d = lgGroupUploadMs(itemsFn(b), true) - lgGroupUploadMs(itemsFn(a), true);
        if (d !== 0) return d;
        return LG_ALPHA_CMP(labelFn(a), labelFn(b));
      }
      if (sort === 'oldest') {
        const d = lgGroupUploadMs(itemsFn(a), false) - lgGroupUploadMs(itemsFn(b), false);
        if (d !== 0) return d;
        return LG_ALPHA_CMP(labelFn(a), labelFn(b));
      }
      if (sort === 'alpha') {
        return LG_ALPHA_CMP(labelFn(a), labelFn(b));
      }
      if (sort === 'alpha-desc') {
        return LG_ALPHA_CMP(labelFn(b), labelFn(a));
      }
      return 0;
    });
    return copy;
  }
  function lgCollapsed(id, key) { return !!(((lgStore()[id] || {}).collapsed) || {})[key]; }
  function lgSetCollapsed(id, keys, on) {
    const s = lgStore(); const o = s[id] = Object.assign({}, s[id]); o.collapsed = Object.assign({}, o.collapsed);
    keys.forEach(k => { if (on) o.collapsed[k] = 1; else delete o.collapsed[k]; });
    lgSave(s);
  }
  // Platform + channel for any URL: the same identity History uses (YouTube
  // channel ids / handles, Twitch / Kick logins, local folders).
  function lgIdentity(url, label, info) {
    const r = { plat: 'other', chanKey: '', chanName: '', mediaKey: '', title: label || url || '', known: false, type: 'video', url, info:info||{} };
    try {
      const id = hsIdentity(url, label || '', '', info || {});
      r.plat = id.plat || 'other'; r.known = !!id.known; r.mediaKey = id.mediaKey || ''; r.title = id.title || r.title; r.type = id.type || 'video';
      if (id.known) { r.chanKey = id.key; r.chanName = id.name || ''; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:41', e); }
    if (r.plat === 'youtube-channel') r.plat = 'youtube';
    if (r.plat === 'youtube' && r.chanKey) {
      // A channel URL already identifies the channel, but its UC id is not
      // a display name. Only channel entries may use their label here;
      // a video's label is the video title, never its channel name.
      const opaque = value => { const s = String(value || '').trim(); return !s || /^https?:\/\//i.test(s) || /^UC[\w-]{20,}$/.test(s); };
      if (opaque(r.chanName)) {
        const p = parseUrl(url) || {};
        let candidate = label;
        if (p.kind === 'youtube-channel') { try { candidate = deckBestLabel(url, label || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:51', e); } }
        const name = p.kind === 'youtube-channel' && !opaque(candidate) ? String(candidate).trim() : '';
        r.chanName = name || (p.handle ? '@' + p.handle : 'YouTube channel');
        r.needsName = !name;
      }
    }
    if (r.plat === 'instagram-live') r.plat = 'instagram';
    if (!r.chanKey && info && String(info.channelName || '').trim()) {
      r.chanName = String(info.channelName).trim();
      r.chanKey = r.plat + ':name:' + r.chanName.toLowerCase();
    }
    if (r.plat === 'website') {
      try { const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase(); r.chanKey = 'website:' + host; r.chanName = host; r.known = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:63', e); }
    }
    if (!LG_PLAT[r.plat]) {
      try { const sk = typeof deckSiteKey === 'function' ? deckSiteKey(url) : ''; if (sk && LG_PLAT[sk]) r.plat = sk; else if (/^local/.test(sk || '')) r.plat = 'local'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:66', e); }
      if (!LG_PLAT[r.plat]) r.plat = 'other';
    }
    r.name = r.chanName;
    return r;
  }
  // YouTube videos whose channel isn't known yet: look it up (throttled by
  // deckVinfoCanTry), then regroup.
  function lgResolve(ids) {
    try {
      const todo = ids.filter(x => x.plat === 'youtube' && (!x.known || x.needsName) && x.url && typeof deckVinfoCanTry === 'function' && deckVinfoCanTry(x.url) && Date.now() - (LGRP.resolveAt[x.url] || 0) > 60000).slice(0, 6);
      todo.forEach((x) => {
        LGRP.resolveAt[x.url] = Date.now();
        Promise.resolve(deckVinfoFetch(x.url)).then(() => { try { const v = deckVinfoGet(x.url) || {}; if (v.channelId || v.channelHandle) lgApplyAllSoon(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:79', e); } }).catch(() => {});
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:81', e); }
  }
  // AI categories for every list in AI mode, through the shared classifier.
  async function lgAiRun() {
    if(window.__deckReady!==true){clearTimeout(LGRP.aiTimer);LGRP.aiTimer=setTimeout(lgAiRun,150);return;}
    if (LGRP.aiBusy || Date.now() < LGRP.aiNext || !lgAiReady() || lgPaused()) return;
    const entries = [];
    Object.keys(LGRP.lists).forEach((id) => { if (lgMode(id).startsWith('ai')) (LGRP.lists[id].lastIds || []).forEach(x => { if (x.mediaKey && hsAiNeeds(x)) entries.push(x); }); });
    if (!entries.length) return;
    LGRP.aiBusy = true;
    let r = { changed: false, error: '' };
    try { r = await hsAiClassify(entries, { done: LGRP.aiDone,detail:true,alive:()=>Object.keys(LGRP.lists).some(id=>lgMode(id).startsWith('ai')) }); } catch (e) { r.error = String((e && e.message) || e); }
    LGRP.aiBusy = false;
    Object.keys(LGRP.lists).forEach(id=>lgPaintControls(id,lgMode(id)));
    if(typeof duLibraryGroupControls==='function')duLibraryGroupControls();
    LGRP.aiNext = Date.now() + (r.error ? 60000 : 2000);
    if (r.error) { Object.keys(LGRP.lists).forEach(id => { const L = LGRP.lists[id]; if (L.aiError !== r.error) { L.aiError = r.error; } }); }
    else Object.values(LGRP.lists).forEach(L => { L.aiError = ''; });
    if (r.changed || r.error) lgApplyAllSoon();
    clearTimeout(LGRP.aiTimer);
    LGRP.aiTimer=setTimeout(lgAiRun,r.error?60050:2050);
  }
  let lgSoonT = 0;
  const lgDirty = new Set();
  const lgOwned = id => DeckPanelRuntime.owns(id);
  const lgPaused = () => deckAppHidden || document.hidden;
  // Regrouping every list at once was a single 40–50 ms task on a populated
  // profile, which cost frames when something else was scrolling. One list per
  // animation frame keeps the same result without the stall.
  let lgApplyQueue = [], lgApplyFrame = 0;
  function lgIsVisible(id, box) {
    if (!box || !box.isConnected) return false;
    if (id === 'upnext') {
      const rel = document.getElementById('relatedPanel');
      if (rel && (rel.style.display === 'none' || rel.offsetParent === null)) return false;
    }
    if (id === 'watchlater' || id === 'continue') {
      const lib = document.getElementById('library');
      if (lib && lib.classList.contains('collapsed') && !document.body.classList.contains('popout')) return false;
    }
    return true;
  }
  function lgOverlayOpen() {
    const ids = ['vodBrowser', 'settingsModal', 'histModal', 'fxModal', 'tvLibraryModal', 'palette'];
    for (let i = 0; i < ids.length; i++) {
      const m = document.getElementById(ids[i]);
      if (m && m.classList.contains('open')) return true;
    }
    return false;
  }
  function lgApplyStep() {
    lgApplyFrame = 0;
    if(lgPaused())return;
    const id = lgApplyQueue.shift();
    if (id) {
      const L = LGRP.lists[id];
      const box = L?.container?.();
      if (lgIsVisible(id, box) && !(id === 'queue' && lgOverlayOpen())) {
        try { lgApply(id); } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:apply-chunk', e); }
      } else {
        lgDirty.add(id);
      }
    }
    if (lgApplyQueue.length) lgApplyFrame = requestAnimationFrame(lgApplyStep);
  }
  function lgApplyAllSoon(event) {
    const urls=Array.isArray(event?.detail?.urls)?new Set(event.detail.urls.map(url=>deckVinfoKey(url))):null;
    for(const [id,L] of Object.entries(LGRP.lists))if(lgOwned(id)&&(!urls||(L.lastIds||[]).some(x=>urls.has(deckVinfoKey(x.url)))))lgDirty.add(id);
    if(!lgDirty.size||lgSoonT||lgPaused())return;
    lgSoonT = setTimeout(() => {
      lgSoonT=0;
      const ready = [];
      for (const id of Array.from(lgDirty)) {
        const L = LGRP.lists[id];
        const box = L?.container?.();
        if (lgIsVisible(id, box) && !(id === 'queue' && lgOverlayOpen())) {
          lgDirty.delete(id);
          ready.push(id);
        }
      }
      if (!ready.length) return;
      lgApplyQueue = [...new Set([...lgApplyQueue, ...ready])];
      if (!lgApplyFrame) lgApplyFrame = requestAnimationFrame(lgApplyStep);
    }, 250);
  }

  // Compare grouping inputs and the layout we own before touching the DOM.
  // Views, progress and unrelated provider updates do not change these facts.
  function lgInput(id) {
    const L=LGRP.lists[id],box=L?.container();if(!box||!lgOwned(id))return null;
    const items=(L.items(box)||[]).filter(x=>x?.el&&x.url),mode=lgMode(id),sort=lgSort(id);
    const ids=items.map((x,idx)=>Object.assign(lgIdentity(x.url,x.label,x.info),{el:x.el,_idx:Number.isFinite(x.qIdx)?x.qIdx:idx}));
    const needDate = sort === 'newest' || sort === 'oldest';
    const needAdded = sort === 'added-newest' || sort === 'added-oldest';
    const signature=JSON.stringify([mode,sort,lgAiReady(),(lgStore()[id]||{}).collapsed||{},L.aiError||'',(mode==='topics'||mode.startsWith('ai'))?[hsTopicDepth(),[...hsTopicRemoved()]]:null,ids.map((x,i)=>[
      x.url,x.title,x.plat,x.chanKey,x.chanName,x.known,x.needsName,x.type,
      needDate ? lgItemPubMs(x) : (needAdded ? lgItemAddedMs(x) : 0),
      x.el.classList.contains('current'),x.el.classList.contains('playing'),!!items[i].info?.pinned,
      liveStatus[x.url]||'',typeof avatarCacheGet==='function'?avatarCacheGet(x.url):'',(mode==='topics'||mode.startsWith('ai'))?[hsAiPath(x.mediaKey),hsAiProfile(x.mediaKey)]:null
    ])]);
    return {L,box,items,ids,mode,sort,signature};
  }
  function lgLayoutValue(el) {
    return [el.style.order,el.style.gridColumn,el.style.gridRow,el.style.getPropertyValue('--lg-depth'),
      ...['lg-hidden','lg-in-chan','lg-in-group','lg-ai-item','lg-tail','lg-closed'].map(c=>el.classList.contains(c))].join('|');
  }
  function lgCurrent(input) {
    const {L,box,items,signature}=input,cache=L.groupCache;
    if(!(cache&&cache.box===box&&cache.signature===signature&&cache.items.length===items.length&&items.every((x,i)=>x.el===cache.items[i])&&
      cache.on===box.classList.contains('lg-on')&&cache.reel===box.classList.contains('lg-reel')))return false;
    const kids=DeckWindowedList.children(box);
    return cache.layout.length===kids.length&&cache.layout.every(([el,value],i)=>kids[i]===el&&lgLayoutValue(el)===value);
  }
  function lgAcceptLayout(box) {
    const kids = DeckWindowedList.children(box);
    for(const L of Object.values(LGRP.lists)){
      const cache=L.groupCache;
      if(cache?.box===box&&cache.layout.length===kids.length&&cache.layout.every(([el],i)=>kids[i]===el))cache.layout=cache.layout.map(([el])=>[el,lgLayoutValue(el)]);
    }
  }
  function lgMaintain({L,ids,mode,items},options) {
    L.lastIds=mode!=='off'&&items.length>=(L.min||2)?ids:[];
    if(L.id==='queue')deckQueueNowPlayingSync();
    if(!L.lastIds.length)return;
    if(mode.startsWith('ai')){
      if(!options?.recovery||ids.some(x=>!hsLocalCategory(x.mediaKey)||hsAiProfile(x.mediaKey).version!==2))lgAiRun();
    }else lgResolve(ids);
  }
  // Removing a topic grouping applies to every list and History at once.
  function lgTopicRemove(path) {
    if (!path || !path.length) return;
    hsTopicRemove(path);
    window.dispatchEvent(new CustomEvent('deck-topics-changed'));
    try { deckToast('Removed the “' + path[path.length - 1] + '” grouping. Its videos stay in the list · restore in Settings ▸ AI.', 'ok'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:topic-remove', e); }
  }
  window.addEventListener('deck-topics-changed', () => lgApplyAllSoon());

  // Keep reel cards as direct children (resume, selection and drag handlers
  // depend on that), with platform/channel labels above their cards.
  function lgReelLayout(box) {
    let col = 1;const open=[];
    const ordered=Array.from(box.children).filter(el=>!el.classList.contains('lg-hidden')&&el.style.display!=='none').sort((a,b)=>(+a.style.order||0)-(+b.style.order||0));
    const rows=Math.max(2,...ordered.filter(el=>el.classList.contains('lg-head')).map(el=>(+el.dataset.lgDepth||0)+1));
    const finish = group => {
      if (!group) return;
      col = Math.max(col, group.start + 1);
      group.el.style.gridColumn = group.start + ' / ' + col;
    };
    ordered.forEach(el => {
      if (el.classList.contains('lg-head')) {
        const depth=+el.dataset.lgDepth||0;
        while(open.length>depth)finish(open.pop());
        open[depth]={el,start:col};el.style.gridRow=String(depth+1);
      } else if (el.classList.contains('continue-card')) {
        el.style.gridColumn = String(col++); el.style.gridRow = String(rows+1);
      } else { el.style.gridColumn = '1 / -1'; el.style.gridRow = String(rows+2); }
    });
    while(open.length)finish(open.pop());
  }

  function lgHead(id, box, level, key, label, count, opts) {
    opts = opts || {};
    const h = document.createElement('div');
    const collapsed = lgCollapsed(id, key);
    h.className = 'lg-head lg-' + level + (collapsed ? ' lg-closed' : '') + (opts.current ? ' lg-has-current' : '');
    h.dataset.lgKey = key;
    h._lgItems=opts.items||[];
    h.dataset.lgDepth=String(opts.depth??(level==='chan'?1:0));
    h.style.setProperty('--lg-depth',h.dataset.lgDepth);
    h.tabIndex = 0;
    h.setAttribute('role', 'button');
    h.setAttribute('aria-expanded', String(!collapsed));
    h.innerHTML = '<span class="lg-chev" aria-hidden="true">'+deckIcon('chevDown')+'</span>' + (opts.icon || '') + '<span class="lg-name"></span><span class="lg-count"></span>' + (opts.badge ? '<span class="lg-badge">' + escHtml(opts.badge) + '</span>' : '');
    h.querySelector('.lg-name').textContent = label;
    h.querySelector('.lg-count').textContent = String(count);
    // Tooltip: heading (section · count), one row per line of context, and
    // the click hints in the footer (see the float tip's tip-rich layout).
    h.title = (opts.path || label) + ' · ' + count + (count === 1 ? ' item' : ' items') + (opts.current ? '\n▶ Contains what is playing' : '') + (opts.context ? '\n' + opts.context : '');
    h.setAttribute('data-tip-foot', (collapsed ? 'Click to show' : 'Click to hide') + ' · Alt+click: every section');
    h.setAttribute('aria-label',(opts.path||label)+' · '+count+' items'+(opts.current?' · contains what is playing':''));
    const toggle = (all) => {
      try { document.dispatchEvent(new Event('deck-hide-unpinned-tooltip')); } catch (_) {}
      const on = !lgCollapsed(id, key);
      const keys = all ? DeckWindowedList.children(box).filter(x=>x.classList?.contains('lg-head')&&x.dataset.lgDepth===h.dataset.lgDepth).map(x => x.dataset.lgKey) : [key];
      lgSetCollapsed(id, keys, on);
      if (!lgSyncCollapsed(id)) lgApply(id);
      try { const again = box.querySelector(':scope > .lg-head[data-lg-key="' + CSS.escape(key) + '"]'); if (again && document.activeElement !== again && !all) again.focus({ preventScroll: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:141', e); }
    };
    h.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); toggle(e.altKey); });
    h.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggle(e.altKey); }
      else if (e.key === 'ArrowLeft' && !lgCollapsed(id, key)) { e.preventDefault(); toggle(false); }
      else if (e.key === 'ArrowRight' && lgCollapsed(id, key)) { e.preventDefault(); toggle(false); }
    });
    // AI topic headers can be removed; their items move up one level.
    if (opts.onRemove) {
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'lg-remove'; x.textContent = '×';
      x.title = 'Remove the “' + label + '” grouping (its videos stay in the list) · restore in Settings ▸ AI';
      x.setAttribute('aria-label', 'Remove grouping ' + (opts.path || label));
      x.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); opts.onRemove(); });
      x.addEventListener('keydown', (e) => e.stopPropagation());
      h.appendChild(x);
    }
    // Drags pass through to the list (dropping onto a header = the list).
    h.addEventListener('dragover', (e) => { try { e.preventDefault(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:150', err); } });
    return h;
  }
  function lgSyncCollapsed(id) {
    const L = LGRP.lists[id], box = L?.container();
    if (!box || !box.classList.contains('lg-on')) return false;
    const allNodes = DeckWindowedList.children(box);
    const heads = allNodes.filter(el => el.classList?.contains('lg-head'));
    if (!heads.length) return false;
    try { deckMotionLists?.get?.(id)?.cancel?.(); } catch (_) {}
    heads.sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0));
    const hiddenChildren = new Map();
    for (const h of heads) {
      const k = h.dataset.lgKey || '';
      const pKey = h.dataset.lgParent || '';
      const parentHidden = !!(pKey && hiddenChildren.get(pKey));
      const closed = lgCollapsed(id, k);
      hiddenChildren.set(k, parentHidden || closed);
      h.classList.toggle('lg-closed', closed);
      h.classList.toggle('lg-hidden', parentHidden);
      h.setAttribute('aria-expanded', String(!closed));
      h.setAttribute('data-tip-foot', (closed ? 'Click to show' : 'Click to hide') + ' · Alt+click: every section');
    }
    for (const el of allNodes) {
      if (el.classList?.contains('lg-head')) continue;
      const pKey = el.dataset?.lgParent;
      if (pKey) el.classList.toggle('lg-hidden', !!hiddenChildren.get(pKey));
    }
    if (box.dataset.windowed === 'true') DeckWindowedList.sync(box);
    if (typeof deck189HideEmptyGroups === 'function') deck189HideEmptyGroups(box);
    if (L.orient === 'row' && box.classList.contains('lg-on')) lgReelLayout(box);
    lgPaintControls(id, lgMode(id));
    if (typeof duLibraryGroupControls === 'function') duLibraryGroupControls();
    const input = lgInput(id);
    if (input) L.groupCache = { box, signature: input.signature, items: input.items.map(x => x.el), on: box.classList.contains('lg-on'), reel: box.classList.contains('lg-reel'), layout: DeckWindowedList.children(box).map(el => [el, lgLayoutValue(el)]) };
    return true;
  }
  function lgApply(id, options, prepared) {
    const input=prepared||lgInput(id);if(!input)return;
    if(lgCurrent(input)){lgMaintain(input,options);return false;}
    const {L,box,items,ids,mode,sort}=input;
    const focusHead=document.activeElement?.closest?.('.lg-head'),focusKey=focusHead?.parentElement===box?focusHead.dataset.lgKey:null;
    const wasWindowed = box.dataset.windowed === 'true';
    let complete=false;
    L.applying = true;
    try {
      if (wasWindowed && typeof DeckWindowedList !== 'undefined' && typeof DeckWindowedList.restore === 'function') {
        DeckWindowedList.restore(box);
      }
      box.querySelectorAll(':scope > .lg-head').forEach(h => h.remove());
      Array.from(box.children).forEach(el => { el.style.removeProperty('grid-column'); el.style.removeProperty('grid-row'); });
      items.forEach((x) => { x.el.style.removeProperty('order'); x.el.style.removeProperty('--lg-depth'); delete x.el.dataset.lgParent; x.el.classList.remove('lg-hidden', 'lg-in-chan', 'lg-in-group','lg-ai-item'); });
      // Anything else in the list (drop zone, hints) keeps its place at the end.
      const itemEls = new Set(items.map(x => x.el));
      Array.from(box.children).forEach((el) => { if (el.classList.contains('lg-head') || itemEls.has(el)) return; if (el.classList.contains('lg-tail')) { el.style.removeProperty('order'); el.classList.remove('lg-tail'); } });
      lgPaintControls(id, mode);
      const on = mode !== 'off' && items.length >= (L.min || 2);
      box.classList.toggle('lg-on', on);
      // lg-row belongs to the merged chat log and applies flex to every span.
      box.classList.toggle('lg-reel', L.orient === 'row');
      if (!on) {
        if (sort !== 'default' && ids.length > 1) {
          lgSortItems(ids, sort).forEach((x, idx) => { x.el.style.order = String(idx); });
        }
        L.lastIds = []; complete = true; return;
      }
      Array.from(box.children).forEach((el) => { if (!el.classList.contains('lg-head') && !itemEls.has(el)) { el.classList.add('lg-tail'); el.style.order = '999999'; } });
      // Provider channel names can identify VOD rows before their numeric
      // channel IDs arrive. Reuse an unambiguous resolved channel in this list.
      const named = new Map();
      ids.filter(x => x.known && x.chanName).forEach(x => {
        const key = x.plat + ':' + x.chanName.toLowerCase();
        if (!named.has(key)) named.set(key, x.chanKey);
        else if (named.get(key) !== x.chanKey) named.set(key, null);
      });
      ids.filter(x => !x.known && x.chanName).forEach(x => { const key = named.get(x.plat + ':' + x.chanName.toLowerCase()); if (key) x.chanKey = key; });
      L.lastIds = ids;
      let n = 0;
      const place = (el, hidden, parentKey) => { el.style.order = String(n++); if (hidden) el.classList.add('lg-hidden'); if (parentKey) el.dataset.lgParent = parentKey; else delete el.dataset.lgParent; };
      const playingCanon = new Set();
      try {
        if (Array.isArray(slots)) {
          for (const s of slots) {
            if (!s || !s.url) continue;
            playingCanon.add(s.url);
            if (typeof deckCanonUrl === 'function') playingCanon.add(deckCanonUrl(s.url));
          }
        }
      } catch (_) {}
      const isCur = (list) => {
        if (!playingCanon.size) return false;
        return list.some(x => x.el.classList.contains('playing') || (x.url && (playingCanon.has(x.url) || (typeof deckCanonUrl === 'function' && playingCanon.has(deckCanonUrl(x.url))))));
      };
      const countLive = (list) => { try { return list.filter(x => liveStatus[x.url] === 'on').length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:countLive', e); return 0; } };
      if (mode==='topics'||mode.startsWith('ai')) {
        const waiting=ids.filter(x=>!hsLocalCategory(x.mediaKey)),sorted=ids.filter(x=>hsLocalCategory(x.mediaKey));
        const tree=hsAiTree(sorted,x=>hsAiPath(x.mediaKey,mode==='ai-format'?'format':'subtopic'));
        const paint=(node,parentHidden=false,parentKey='')=>{
          const depth=node.path.length-1,k=(mode==='ai-format'?'fmt:':'cat:')+(depth?JSON.stringify(node.path.map(v=>v.toLowerCase())):node.label.toLowerCase()),closed=lgCollapsed(id,k);
          const summaries=[...new Set(node.items.map(x=>hsAiProfile(x.mediaKey).summary).filter(Boolean))].slice(0,3);
          const nLive=countLive(node.items);
          const h=lgHead(id,box,depth?'topic':'plat',k,node.label,node.items.length,{depth,icon:hsTopicIconHtml(node.path,node.items.map(x=>x.mediaKey)),items:lgSortItems(node.items, sort).map(x=>x.el),current:isCur(node.items),badge:nLive?nLive+' live':'',path:node.path.join(' › '),context:summaries.join('\n'),onRemove:()=>lgTopicRemove(node.path)});
          h.classList.add('lg-ai-head');box.appendChild(h);place(h,parentHidden,parentKey);
          if(mode!=='ai-format')h.dataset.groupPath=JSON.stringify(node.path);else h.dataset.groupFormat='true';
          lgSortItems(node.direct, sort).forEach(x=>{x.el.classList.add('lg-in-group','lg-ai-item');x.el.style.setProperty('--lg-depth',String(Math.min(3,depth+1)));place(x.el,parentHidden||closed,k);});
          lgSortGroups(node.children, sort, c => c.label, c => c.items).forEach(child=>paint(child,parentHidden||closed,k));
        };
        lgSortGroups(tree.children, sort, c => c.label, c => c.items).forEach(node=>paint(node,false,''));
        // No identified topic (or its grouping was removed): a plain row, no group.
        lgSortItems(tree.direct, sort).forEach(x=>place(x.el,false,''));
        if(waiting.length){const key='cat:~waiting',wLive=countLive(waiting),sortedWaiting=lgSortItems(waiting, sort),h=lgHead(id,box,'plat',key,mode==='topics'?'Ungrouped':L.aiError?'Not sorted — '+String(L.aiError).replace(/^HTTP \d+\.\s*/,'').slice(0,48):'Sorting with AI…',waiting.length,{items:sortedWaiting.map(x=>x.el),badge:wLive?wLive+' live':''});if(L.aiError)h.title+='\n'+L.aiError;box.appendChild(h);place(h,false,'');sortedWaiting.forEach(x=>place(x.el,lgCollapsed(id,key),key));}
        if(mode.startsWith('ai'))lgAiRun();
        complete=true;
        return;
      }
      // Platform › channel, sorted by active group/video sort (default: first appearance).
      const plats = new Map();
      ids.forEach((x) => { if (!plats.has(x.plat)) plats.set(x.plat, []); plats.get(x.plat).push(x); });
      const headFrag = document.createDocumentFragment();
      lgSortGroups(Array.from(plats.entries()), sort, ([p]) => LG_PLAT[p] || p, ([, list]) => list).forEach(([plat, list]) => {
        const pk = 'plat:' + plat, pClosed = lgCollapsed(id, pk);
        let icon = '';
        try { icon = '<span class="lg-icon">' + (typeof deckPlatSvg === 'function' ? deckPlatSvg(plat) || '' : '') + '</span>'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:209', e); }
        const live = countLive(list);
        const sortedList = lgSortItems(list, sort);
        const h = lgHead(id, box, 'plat', pk, LG_PLAT[plat] || plat, list.length, { items: sortedList.map(x => x.el), icon, current: isCur(list), badge: live ? live + ' live' : '' });
        headFrag.appendChild(h); place(h, false, '');
        const chans = new Map();
        list.forEach((x) => { const k = x.chanKey || 'misc'; if (!chans.has(k)) chans.set(k, []); chans.get(k).push(x); });
        // A channel level only when it separates something: 2+ buckets.
        if (chans.size < 2) { sortedList.forEach(x => place(x.el, pClosed, pk)); return; }
        lgSortGroups(
          Array.from(chans.entries()),
          sort,
          ([k, cl]) => k === 'misc' ? (plat === 'local' ? 'Other files' : 'Other / channel unknown') : (cl[0].chanName || k),
          ([, cl]) => cl,
          ([k]) => k === 'misc'
        ).forEach(([k, cl]) => {
          // Unknown-channel buckets are per platform (keys never collide).
          const ck = 'chan:' + (k === 'misc' ? plat + ':misc' : k), cClosed = lgCollapsed(id, ck);
          let av = '';
          try { if (k !== 'misc' && typeof deckAvatarTag === 'function') av = '<span class="lg-av">' + deckAvatarTag(cl[0].url, 14) + '</span>'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:222', e); }
          const name = k === 'misc' ? (plat === 'local' ? 'Other files' : 'Other / channel unknown') : (cl[0].chanName || k);
          const cLive = countLive(cl);
          const sortedCl = lgSortItems(cl, sort);
          const ch = lgHead(id, box, 'chan', ck, name, cl.length, { items: sortedCl.map(x => x.el), icon: av, current: isCur(cl), badge: cLive ? cLive + ' live' : '' });
          headFrag.appendChild(ch); place(ch, pClosed, pk);
          sortedCl.forEach(x => { x.el.classList.add('lg-in-chan'); place(x.el, pClosed || cClosed, ck); });
        });
      });
      box.appendChild(headFrag);
      lgResolve(ids);
      complete=true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:230', e); } finally {
      // Queue pins stay above collapsible groups without changing playback identity.
      if (id === 'queue') {
        const pinnedUrls = new Set();
        for (const x of ytQueue) if (x.pinned) pinnedUrls.add(x.url);
        if (pinnedUrls.size) {
          for (const row of box.querySelectorAll(':scope > .queue-item')) {
            if (pinnedUrls.has(row._qurl)) { row.style.order = '-1'; delete row.dataset.lgParent; row.classList.remove('lg-hidden'); }
          }
        }
      }
      if(typeof deck189HideEmptyGroups==='function')deck189HideEmptyGroups(box);
      if (L.orient === 'row' && box.classList.contains('lg-on')) lgReelLayout(box);
      if (wasWindowed && typeof DeckWindowedList !== 'undefined' && typeof DeckWindowedList.mount === 'function') {
        DeckWindowedList.mount(box);
      }
      L.applying = false;
      if (id === 'queue') deckQueueNowPlayingSync();
      lgPaintControls(id, lgMode(id));
      if(typeof duLibraryGroupControls==='function')duLibraryGroupControls();
      if(focusKey&&!focusHead.isConnected&&document.activeElement===document.body)box.querySelector(':scope > .lg-head[data-lg-key="'+CSS.escape(focusKey)+'"]')?.focus({preventScroll:true});
      L.groupCache=complete?{box,signature:input.signature,items:items.map(x=>x.el),on:box.classList.contains('lg-on'),reel:box.classList.contains('lg-reel'),layout:DeckWindowedList.children(box).map(el=>[el,lgLayoutValue(el)])}:null;
    }
  }
  let lgTextContext;
  const lgFitCache = new WeakMap();
  const lgFitPending=new Map();let lgFitFrame=0;
  function lgFitControl(select, knownWidth) {
    if (!select) return;
    if (knownWidth > 0) {
      const cached = lgFitCache.get(select);
      if (cached && Math.abs(cached.width - knownWidth) <= 1 && cached.options.length === select.options.length && Array.from(select.options).every((o, i) => o === cached.options[i] && o.textContent === cached.text[i])) return;
    }
    lgFitPending.set(select, knownWidth || 0);
    if(lgFitFrame)return;
    // Grouping writes every row's layout. Measuring a selector both before
    // and after each write forced a complete grouped Library layout again.
    // Collect all reads after the changes, then apply label changes together.
    lgFitFrame=requestAnimationFrame(()=>{
      lgFitFrame=0;const measurements=[];
      for(const [control, hintW] of lgFitPending){
        if(!control.isConnected)continue;
        const width = hintW > 0 ? Math.round(hintW) : (control.offsetParent === null ? 0 : control.clientWidth);
        if(!width)continue;
        const cached=lgFitCache.get(control);
        if(cached&&Math.abs(cached.width-width)<=1&&cached.options.length===control.options.length&&Array.from(control.options).every((o,i)=>o===cached.options[i]&&o.textContent===cached.text[i]))continue;
        measurements.push({control,width,font:cached?.font||getComputedStyle(control).font});
      }
      lgFitPending.clear();for(const m of measurements)lgFitControlNow(m.control,m.width,m.font);
    });
  }
  function lgFitControlNow(select,width,font) {
    if (!select.isConnected) return;
    const options = Array.from(select.options), cached = lgFitCache.get(select);
    if (cached && Math.abs(cached.width - width) <= 1 && cached.font === font && cached.options.length === options.length && options.every((o,i) => o === cached.options[i] && o.textContent === cached.text[i] && o.title === cached.titles[i])) return;
    if (!lgTextContext) lgTextContext = document.createElement('canvas').getContext('2d');
    lgTextContext.font = font;
    const full = { platform: 'Platform › channel', ai: 'AI topic tree','ai-subtopic':'AI topic tree','ai-format':'AI format › topic', off: 'No grouping' };
    const short = { platform: 'Channels', topics:'Categories', ai: 'AI','ai-subtopic':'AI topics','ai-format':'AI formats', off: 'None' };
    for (const option of options) {
      const label = full[option.value] || option.textContent;
      const text = lgTextContext.measureText(label).width + 28 <= width ? label : short[option.value] || label;
      if (option.textContent !== text) option.textContent = text;
      if (option.title !== label) option.title = label;
    }
    lgFitCache.set(select, { width, font, options, text: options.map(o => o.textContent), titles: options.map(o => o.title) });
  }
  const lgControlObserver = new ResizeObserver(entries => entries.forEach(e => {
    const w = Math.round(e.contentRect?.width || 0);
    if (w > 0) lgFitControl(e.target, w);
  }));
  // Group-mode selector (+ expand / collapse all) in the list's toolbar.
  function lgPaintControls(id, mode) {
    const L = LGRP.lists[id];
    const host = L.controls && L.controls();
    if (!host) return;
    let wrap = (id==='queue'&&document.querySelector('.queue-tools-pop .lg-ctl[data-lg-list="queue"]')) || host.querySelector(':scope > .lg-ctl[data-lg-list="' + id + '"]');
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.className = 'lg-ctl';
      wrap.dataset.lgList = id;
      wrap.innerHTML = '<select class="lg-mode" aria-label="Group ' + escHtml(L.title) + '"></select><select class="lg-sort" aria-label="Sort groups and videos" title="Sort groups and videos">' + LG_SORT_OPTS.map(o => '<option value="' + escHtml(o[0]) + '">' + escHtml(o[1]) + '</option>').join('') + '</select><button type="button" class="lg-refine" data-action-icon="refresh" aria-label="Re-sort with AI" title="Re-sort this list with AI using the available video details">↻</button><button type="button" class="lg-all" data-action-icon="layout" aria-label="Collapse or expand every section"></button>';
      wrap.querySelector('.lg-refine').addEventListener('click',e=>{e.stopPropagation();if(LGRP.aiBusy)return;hsAiCategoriesClear((L.lastIds||[]).map(x=>x.mediaKey).filter(Boolean));LGRP.aiDone.clear();LGRP.aiNext=0;L.aiError='';lgApply(id);});
      const sel = wrap.querySelector('.lg-mode');
      lgControlObserver.observe(sel);
      sel.addEventListener('change', () => lgSetMode(id, sel.value));
      sel.addEventListener('click', e => e.stopPropagation());
      const sortSel = wrap.querySelector('.lg-sort');
      if (sortSel) {
        sortSel.addEventListener('change', () => lgSetSort(id, sortSel.value));
        sortSel.addEventListener('click', e => e.stopPropagation());
      }
      wrap.querySelector('.lg-all').addEventListener('click', (e) => {
        e.stopPropagation();
        const box = L.container();
        // Include off-screen headers held by DeckWindowedList; only visible sections decide anyOpen.
        const kids = box ? (typeof DeckWindowedList !== 'undefined' ? DeckWindowedList.children(box) : Array.from(box.children)) : [];
        const all = kids.filter(el => el && el.classList && el.classList.contains('lg-head'));
        const anyOpen = all.filter(h => !h.classList.contains('lg-hidden')).some(h => !lgCollapsed(id, h.dataset.lgKey));
        lgSetCollapsed(id, all.map(h => h.dataset.lgKey), anyOpen);
        if (!lgSyncCollapsed(id)) lgApply(id);
      });
      if (L.controlsBefore && L.controlsBefore(host)) host.insertBefore(wrap, L.controlsBefore(host)); else host.appendChild(wrap);
    }
    const sel = wrap.querySelector('.lg-mode');
    const sortSel = wrap.querySelector('.lg-sort');
    const curSort = lgSort(id);
    if (sortSel && sortSel.value !== curSort) sortSel.value = curSort;
    if (id === 'queue') {
      const inl = document.getElementById('queueInlineSort');
      if (inl && inl.value !== curSort) inl.value = curSort;
    }
    const opts = [['platform', 'Platform › channel'],['topics','Categories'], ['ai', 'AI topic tree'],['ai-format','AI format › topic'], ['off', 'No grouping']].filter(o => !o[0].startsWith('ai') || lgAiReady());
    const sig = opts.map(o => o[0]).join();
    if (sel.dataset.sig !== sig) { sel.innerHTML = opts.map(o => '<option value="' + escHtml(o[0]) + '">' + escHtml(o[1]) + '</option>').join(''); sel.dataset.sig = sig; }
    if (sel.value !== mode) sel.value = mode==='ai-subtopic'?'ai':mode;
    const refine=wrap.querySelector('.lg-refine');refine.hidden=!mode.startsWith('ai');refine.disabled=LGRP.aiBusy;
    const title = mode.startsWith('ai') ? 'Specific topics in expandable sections, based on available titles, descriptions, tags, chapters and saved speech. Shared with History & stats.' : mode === 'topics' ? 'Shared categories, manual corrections and aliases. Drag media onto a category to correct its classification.' : mode === 'off' ? 'Not grouped' : 'Grouped by platform, then by channel';
    if (sel.title !== title) sel.title = title;
    const box = L.container();
    const kids = box ? (typeof DeckWindowedList !== 'undefined' ? DeckWindowedList.children(box) : Array.from(box.children)) : [];
    const heads = kids.filter(el => el && el.classList && el.classList.contains('lg-head'));
    const btn = wrap.querySelector('.lg-all');
    if (btn.hidden !== (mode === 'off')) btn.hidden = mode === 'off';
    const vis = heads.filter(h => !h.classList.contains('lg-hidden'));
    const anyOpen = vis.length ? vis.some(h => !lgCollapsed(id, h.dataset.lgKey)) : true;
    const text = anyOpen ? '⊟' : '⊞', buttonTitle = anyOpen ? 'Collapse every section' : 'Expand every section';
    if (btn.textContent !== text) btn.textContent = text;
    if (btn.title !== buttonTitle) btn.title = buttonTitle;
    lgFitControl(sel);
  }
  // Register a list; regroups whenever its items change.
  function deckGroupList(id, cfg) {
    LGRP.lists[id] = Object.assign({ title: id, orient: 'col', min: 2 }, cfg);
    const L = LGRP.lists[id];
    const arm = () => {
      const box = L.container();
      if (!box || L.observed === box) return !!box;
      L.observer?.disconnect();L.groupCache=null;
      L.observed = box;
      // Observer callbacks run as a microtask, before the next paint: the
      // list regroups in the same frame it was redrawn (no ungrouped flash).
      // Our own header changes are skipped (headers are filtered out).
      L.observer=new MutationObserver((muts) => {
        if(box.dataset.windowed==='true')return;
        const relevant = muts.some(m => Array.from(m.addedNodes).concat(Array.from(m.removedNodes)).some(nd => nd.nodeType === 1 && !nd.classList.contains('lg-head')));
        if (relevant) {if(lgPaused())lgDirty.add(id);else lgApply(id);}
      });L.observer.observe(box, { childList: true });
      return true;
    };
    L.arm=arm;
    if (arm()) lgApply(id); else setTimeout(() => { if (arm()) lgApply(id); }, 1500);
    return L;
  }
  const lgCancelRecovery=deckEvery(5000,()=>{
    if(window.__deckReady!==true||lgOverlayOpen())return;
    for(const [id,L] of Object.entries(LGRP.lists))if(lgOwned(id)&&L.arm()&&lgIsVisible(id,L.container?.()))lgApply(id,{recovery:true});
  },{when:()=>!document.hidden});
  document.addEventListener('visibilitychange',()=>{if(!lgPaused())lgApplyAllSoon();});
  window.addEventListener('pagehide',()=>{lgCancelRecovery();clearTimeout(lgSoonT);clearTimeout(LGRP.aiTimer);cancelAnimationFrame(lgApplyFrame);Object.values(LGRP.lists).forEach(L=>L.observer?.disconnect());},{once:true});

  // ——— Lists ———
  function lgReelUrl(el,fallback){const value=el.dataset.tipUrl||el.dataset.dragUrl||fallback||el.dataset.ckey||'';return /^yt:[\w-]+$/.test(value)?'https://www.youtube.com/watch?v='+value.slice(3):value;}
  try {
    deckGroupList('queue', {
      title: 'Media library',
      container: () => document.getElementById('queueList'),
      items: (box) => {
        const byUrl = new Map();
        if (typeof ytQueue !== 'undefined' && Array.isArray(ytQueue)) {
          for (let j = 0; j < ytQueue.length; j++) {
            const q = ytQueue[j];
            if (q && q.url && !byUrl.has(q.url)) byUrl.set(q.url, { it: q, qIdx: j });
          }
        }
        return DeckWindowedList.children(box).filter(el=>el.matches('.queue-item')).map((el, i) => {
          const hit = (el._qurl && byUrl.get(el._qurl)) || null;
          const it = hit ? hit.it : ((typeof ytQueue !== 'undefined' && ytQueue[i]) || {});
          const qIdx = hit ? hit.qIdx : i;
          return { el, url: el._qurl || it.url, label: it.label || '', info: it, qIdx };
        });
      },
      controls: () => document.querySelector('#queuePanel > .q-head:not(.q-tools)'),
      controlsBefore: (host) => host.querySelector(':scope > label')
    });
    deckGroupList('upnext', {
      title: 'Up next',
      container: () => document.getElementById('relatedList'),
      items: box => DeckWindowedList.children(box).filter(el=>el.matches('.rel-item')).map(el => ({ el, url: el._it && el._it.url || el.dataset.tipUrl, label: el._it && el._it.title || '', info: {...el._it,channelName:el._it?.channelName||el._it?.channel} })),
      controls: () => document.querySelector('#relatedPanel > .q-head')
    });
    deckGroupList('watchlater', {
      title: 'Watch later', orient: 'row',
      container: () => document.getElementById('wlList'),
      items: (box) => Array.from(box.querySelectorAll(':scope > .continue-card')).map((el, i) => { const w = (typeof watchLater !== 'undefined' && watchLater[i]) || {}; return { el, url: lgReelUrl(el,w.url), label: w.label || '',info:w }; }),
      controls: () => { const l = document.getElementById('wlList'); const r = l && l.parentElement && l.parentElement.querySelector(':scope > .reel-label'); return r; }
    });
    deckGroupList('continue', {
      title: 'Continue watching', orient: 'row',
      container: () => document.getElementById('continueList'),
      items: (box) => Array.from(box.querySelectorAll(':scope > .continue-card')).map((el) => ({ el, url: lgReelUrl(el), label: (el.querySelector('.cc-label') || {}).textContent || '' })),
      controls: () => { const l = document.getElementById('continueList'); const r = l && l.parentElement && l.parentElement.querySelector(':scope > .reel-label'); return r; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:325', e); }
  // Settings ▸ AI changes add / remove the AI option.
  try {
    const ss = document.getElementById('settingsSave');
    if (ss) deckSettingsOnCommit(ss, () => Object.keys(LGRP.lists).forEach(lgApply));
    window.addEventListener('storage', (e) => { if (e && (e.key === LG_KEY || e.key === 'deck_hist_ai_cats_v1')) lgApplyAllSoon(); });
    window.addEventListener('deck-media-info',lgApplyAllSoon);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:331', e); }

  // ——— Favorites: platform sections collapse too ———
  const LG_FAV_KEY = 'deck_fav_groups_collapsed_v1';
  function lgFavPaint() { if(!DeckPanelRuntime.owns('favorites'))return;
    try {
      let closed = {};
      try { closed = JSON.parse(localStorage.getItem(LG_FAV_KEY) || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:338', e); }
      document.querySelectorAll('#favChips .fav-group').forEach((g) => {
        const lab = g.querySelector(':scope > .fav-group-label');
        if (!lab) return;
        // Key from the clean platform name (before the chevron / count are added).
        if (!lab.dataset.lgKey) lab.dataset.lgKey = (lab.textContent || '').trim().toLowerCase();
        const key = lab.dataset.lgKey;
        // Count the chips that survive the live-only/tag post-filters. A
        // collapsed group keeps its full count (CSS collapse, not inline none).
        const chips = Array.from(g.querySelectorAll('.chip'));
        const n = chips.filter(c => c.style.display !== 'none').length;
        g.classList.toggle('lg-collapsed', !!closed[key]);
        lab.setAttribute('role', 'button'); lab.tabIndex = 0;
        lab.setAttribute('aria-expanded', String(!closed[key]));
        lab.title = (closed[key] ? 'Show ' : 'Hide ') + key + ' favorites (' + n + ')';
        if (!lab.querySelector('.lg-chev')) lab.insertAdjacentHTML('afterbegin', '<span class="lg-chev" aria-hidden="true">▾</span>');
        let cnt = lab.querySelector('.lg-count');
        // Apply the shared badge spacing before layout is measured. Waiting
        // for the adaptive observer shrinks this header on every rebuild.
        if (!cnt) { cnt = document.createElement('span'); cnt.className = 'lg-count du-badge'; lab.appendChild(cnt); }
        cnt.textContent = String(n);
        if (!lab.dataset.lgWired) {
          lab.dataset.lgWired = '1';
          const toggle = () => {
            let c = {}; try { c = JSON.parse(localStorage.getItem(LG_FAV_KEY) || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:357', e); }
            const k = lab.dataset.lgKey;
            if (c[k]) delete c[k]; else c[k] = 1;
            try { localStorage.setItem(LG_FAV_KEY, JSON.stringify(c)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:360', e); }
            lgFavPaint();
          };
          lab.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
          lab.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:367', e); }
  }
  try {
    const __renderFavLG = renderFavorites;
    renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return; const r = __renderFavLG.apply(this, arguments); lgFavPaint(); return r; };
    lgFavPaint();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:373', e); }

  // ——— Library Now Playing spotlight + multi-layer group path highlight ———
  function deckQueueCanon(u) {
    if (!u) return '';
    try { return typeof deckCanonUrl === 'function' ? deckCanonUrl(u) : String(u).trim(); } catch (_) { return String(u).trim(); }
  }
  function deckQueuePlayingThumb(url) {
    try {
      const p = parseUrl(url) || {};
      if (p.kind === 'youtube' && p.id) return 'https://i.ytimg.com/vi/' + encodeURIComponent(p.id) + '/mqdefault.jpg';
      if (typeof deckVinfoGet === 'function') {
        const vi = deckVinfoGet(url);
        if (vi && vi.thumb) return vi.thumb;
      }
      if (typeof deckLiveThumb === 'function') {
        const lt = deckLiveThumb(url);
        if (lt) return lt;
      }
    } catch (_) {}
    return '';
  }
  function deckQueueRevealPlaying(targetCanon) {
    try {
      const box = document.getElementById('queueList');
      if (!box) return false;
      const allNodes = DeckWindowedList.children(box);
      const headsByKey = new Map();
      for (const el of allNodes) {
        if (el.classList?.contains('lg-head') && el.dataset?.lgKey) headsByKey.set(el.dataset.lgKey, el);
      }
      let targetRow = allNodes.find(el => el.classList?.contains('queue-item') && deckQueueCanon(el._qurl || '') === targetCanon) || null;
      if (!targetRow) return false;
      // Walk up EVERY nested group layer (platform -> channel, or multi-level AI topics) and expand them all.
      const toExpand = [];
      let pKey = targetRow.dataset?.lgParent || '';
      const seen = new Set();
      while (pKey && !seen.has(pKey)) {
        seen.add(pKey);
        if (lgCollapsed('queue', pKey)) toExpand.push(pKey);
        const h = headsByKey.get(pKey);
        pKey = h?.dataset?.lgParent || '';
      }
      if (toExpand.length) {
        lgSetCollapsed('queue', toExpand, false);
        if (!lgSyncCollapsed('queue')) lgApply('queue');
      }
      const liveRow = DeckWindowedList.children(box).find(el => el.classList?.contains('queue-item') && deckQueueCanon(el._qurl || '') === targetCanon) || targetRow;
      if (liveRow && liveRow.isConnected) {
        liveRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
        liveRow.classList.remove('q-now-flash');
        void liveRow.offsetWidth;
        liveRow.classList.add('q-now-flash');
        setTimeout(() => { try { liveRow.classList.remove('q-now-flash'); } catch (_) {} }, 1200);
      }
      return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:reveal', e); return false; }
  }
  function deckQueueNowPlayingSync() {
    try {
      const panel = document.getElementById('queuePanel');
      const box = document.getElementById('queueList');
      if (!panel || !box) return;
      const activeSlots = [];
      if (Array.isArray(slots)) {
        for (let i = 0; i < slots.length; i++) {
          const s = slots[i];
          if (s && s.url) activeSlots.push({ slotIdx: i, url: s.url, canon: deckQueueCanon(s.url), label: s.label || '' });
        }
      }
      // Put activeSlot first so primary playback leads the spotlight card.
      activeSlots.sort((a, b) => (a.slotIdx === activeSlot ? -1 : b.slotIdx === activeSlot ? 1 : a.slotIdx - b.slotIdx));
      const playingByCanon = new Map();
      for (const s of activeSlots) {
        if (s.canon && !playingByCanon.has(s.canon)) playingByCanon.set(s.canon, s);
      }
      const allNodes = DeckWindowedList.children(box);
      const headsByKey = new Map();
      const rows = [];
      for (const el of allNodes) {
        if (el.classList?.contains('lg-head') && el.dataset?.lgKey) headsByKey.set(el.dataset.lgKey, el);
        else if (el.classList?.contains('queue-item')) rows.push(el);
      }
      const matchedRowsByCanon = new Map();
      const activeAncestorKeys = new Set();
      for (const row of rows) {
        const c = deckQueueCanon(row._qurl || '');
        const isNow = !!(c && playingByCanon.has(c));
        row.classList.toggle('q-now-row', isNow);
        if (isNow) {
          if (!matchedRowsByCanon.has(c)) matchedRowsByCanon.set(c, row);
          let pKey = row.dataset?.lgParent || '';
          const seen = new Set();
          while (pKey && !seen.has(pKey)) {
            seen.add(pKey);
            activeAncestorKeys.add(pKey);
            const h = headsByKey.get(pKey);
            pKey = h?.dataset?.lgParent || '';
          }
        }
      }
      // Sync .lg-has-current across every nesting depth in #queueList.
      for (const [k, h] of headsByKey) {
        h.classList.toggle('lg-has-current', activeAncestorKeys.has(k));
      }
      // Build spotlight items for any playing slot that exists in ytQueue.
      const queueByCanon = new Map();
      if (Array.isArray(ytQueue)) {
        for (const it of ytQueue) {
          if (it && it.url) {
            const c = deckQueueCanon(it.url);
            if (c && !queueByCanon.has(c)) queueByCanon.set(c, it);
          }
        }
      }
      const spotlight = [];
      for (const [c, slotInfo] of playingByCanon) {
        const qItem = queueByCanon.get(c);
        const row = matchedRowsByCanon.get(c) || null;
        if (!qItem && !row) continue;
        // Build multi-layer breadcrumb path (root -> ... -> leaf group)
        const pathParts = [];
        let pKey = row?.dataset?.lgParent || '';
        const seen = new Set();
        while (pKey && !seen.has(pKey)) {
          seen.add(pKey);
          const h = headsByKey.get(pKey);
          const nm = h?.querySelector('.lg-name')?.textContent?.trim();
          if (nm) pathParts.unshift(nm);
          pKey = h?.dataset?.lgParent || '';
        }
        let title = (qItem && qItem.label) || slotInfo.label || '';
        try {
          if (typeof deckVinfoGet === 'function') {
            const vi = deckVinfoGet(slotInfo.url);
            if (vi && vi.title) title = vi.title;
          }
          if (typeof deckFriendlyLabel === 'function') title = deckFriendlyLabel(slotInfo.url, title || slotInfo.url);
        } catch (_) {}
        spotlight.push({
          canon: c,
          url: (qItem && qItem.url) || slotInfo.url,
          slotIdx: slotInfo.slotIdx,
          title: title || slotInfo.url,
          thumb: deckQueuePlayingThumb((qItem && qItem.url) || slotInfo.url),
          path: pathParts.join(' › ')
        });
      }
      let host = document.getElementById('queueNowPlaying');
      if (!spotlight.length) {
        if (host) { host.hidden = true; host.replaceChildren(); }
        return;
      }
      if (!host) {
        host = document.createElement('div');
        host.id = 'queueNowPlaying';
        host.className = 'q-now-playing';
        host.setAttribute('aria-label', 'Currently playing from library');
      }
      if (host.parentElement !== panel || host.nextElementSibling !== box) box.before(host);
      const multiSlot = activeSlots.length > 1;
      const sig = spotlight.map(x => [x.canon, x.slotIdx, x.title, x.path, x.thumb, multiSlot].join('|')).join('||');
      if (host.dataset.sig === sig && !host.hidden) return;
      host.dataset.sig = sig;
      host.hidden = false;
      host.replaceChildren();
      for (const item of spotlight) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'q-now-card';
        btn.dataset.canon = item.canon;
        btn.title = 'Click to expand groups & jump to this video in Library';
        btn.innerHTML =
          '<span class="q-now-eyebrow">' +
            '<span class="q-now-dot" aria-hidden="true"></span>' +
            '<span>Now playing</span>' +
            (multiSlot ? '<span class="q-now-slot">S' + (item.slotIdx + 1) + '</span>' : '') +
            (item.path ? '<span class="q-now-path"></span>' : '') +
          '</span>' +
          '<span class="q-now-body">' +
            (item.thumb ? '<img class="q-now-thumb" alt="" loading="lazy">' : '') +
            '<span class="q-now-title"></span>' +
            '<span class="q-now-go" aria-hidden="true">↗</span>' +
          '</span>';
        if (item.path) btn.querySelector('.q-now-path').textContent = item.path;
        if (item.thumb) btn.querySelector('.q-now-thumb').src = item.thumb;
        btn.querySelector('.q-now-title').textContent = item.title;
        btn.addEventListener('click', () => deckQueueRevealPlaying(item.canon));
        host.appendChild(btn);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:now-playing', e); }
  }
  try {
    if (typeof deckHookAfter === 'function') {
      deckHookAfter('loadUrl', 'lg-queue-now-playing', () => setTimeout(deckQueueNowPlayingSync, 60), { order: 950 });
    }
    if (typeof closeSlot === 'function') {
      const __lgCloseSlot = closeSlot;
      closeSlot = function() {
        const r = __lgCloseSlot.apply(this, arguments);
        setTimeout(deckQueueNowPlayingSync, 30);
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:hooks', e); }

  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      listGroups: (id) => { const L = LGRP.lists[id]; const box = L && L.container(); if (!box) return null; return { mode: lgMode(id), on: box.classList.contains('lg-on'), heads: Array.from(box.querySelectorAll(':scope > .lg-head')).sort((a, b) => (+a.style.order) - (+b.style.order)).map(h => ({ key: h.dataset.lgKey, level: h.classList.contains('lg-chan') ? 'chan' : h.classList.contains('lg-topic')?'topic':'plat',depth:+h.dataset.lgDepth||0, name: h.querySelector('.lg-name').textContent, count: +h.querySelector('.lg-count').textContent, closed: h.classList.contains('lg-closed') })) }; },
      listGroupMode: (id, m) => { if (m !== undefined) lgSetMode(id, m); return lgMode(id); },
      listGroupSort: (id, s) => { if (s !== undefined) lgSetSort(id, s); return lgSort(id); },
      topicClean: (path) => hsTopicClean(path),
      topicRemoved: () => [...hsTopicRemoved()],
      chapterMinEnforce: (list, duration) => deckChapterEnforceMin(list, duration),
      chapterMinHint: (duration) => deckChapterMinHint(duration),
      chapterMergeToTarget: (list, duration) => deckChapterMergeToTarget(list, duration),
      chapterMinCfg: () => deckChapterMinCfg(),
      listGroupApply: (id) => { lgApply(id); return true; },
      listGroupIdentity: (u, l) => lgIdentity(u, l),
      queueNowPlayingSync: () => { deckQueueNowPlayingSync(); return true; },
      queueRevealPlaying: (u) => deckQueueRevealPlaying(deckQueueCanon(u)),
      queueRender: () => { try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:381', e); } return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('188-list-grouping:383', e); }
