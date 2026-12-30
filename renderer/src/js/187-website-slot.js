  // Websites use the same loadUrl lifecycle as media: resume before teardown,
  // audio, private mode, queue/favorites, undo and session checkpoints.
  const WEBSITE_KEY = 'deck_websites_v1';
  let websiteData = { pages: {}, sites: {}, modes: {} };
  try { const d = JSON.parse(localStorage.getItem(WEBSITE_KEY) || '{}'); for (const key of ['pages', 'sites', 'modes']) if (d[key] && typeof d[key] === 'object' && !Array.isArray(d[key])) websiteData[key] = d[key]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:5', e); }
  const websiteVolatileModes = new Map(), websiteBadIcons = new Set(), websiteLiveForms = new Map();
  let websiteSaveTimer = null, websitePaintTimer = null;
  const __webNormCache = new Map();
  function deckWebsiteIsLocalHost(val) {
    return /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.(?:local|lan)|[a-z0-9-]+:\d{1,5})(:|\/|$)/i.test(val);
  }
  function deckWebsiteNorm(raw) {
    const key = String(raw || '');
    if (__webNormCache.has(key)) return __webNormCache.get(key);
    let value = key.trim(), out = '';
    if (value.toLowerCase() === 'about:blank') out = 'about:blank';
    else if (value) {
      const isHostPort = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*:\d{1,5}(?:[/?#].*)?$/i.test(value);
      if (isHostPort || !/^[a-z][a-z0-9+.-]*:/i.test(value)) {
        value = (deckWebsiteIsLocalHost(value) ? 'http://' : 'https://') + value;
      }
      try { const u = new URL(value); out = /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch (e) { out = ''; }
    }
    if (__webNormCache.size >= 2048) __webNormCache.delete(__webNormCache.keys().next().value);
    __webNormCache.set(key, out);
    return out;
  }
  function deckWebsiteLabel(url) {
    try { const u = new URL(url), tail = u.pathname.split('/').filter(Boolean).slice(-2).join('/'); return (u.hostname.replace(/^www\./, '') + (tail ? ' › ' + tail : '')).slice(0, 120); } catch (e) { return String(url || '').slice(0, 120); }
  }
  function deckWebsiteDisplayUrl(url, maxLen) {
    maxLen = maxLen || 96;
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) return String(url || '').slice(0, maxLen);
      const host = u.hostname.replace(/^www\./i, '');
      let path = '/';
      try { path = decodeURIComponent(u.pathname || '/'); } catch (_) { path = u.pathname || '/'; }
      if (path === '/') path = '';
      const kept = [];
      const drop = /^(?:utm_.*|si|pp|feature|fbclid|gclid|igshid|ref|ref_src|ref_url|s|t_?src|ab_channel)$/i;
      u.searchParams.forEach((val, key) => {
        if (!val || drop.test(key)) return;
        kept.push(key + '=' + val);
      });
      const qs = kept.length ? '?' + kept.join('&') : '';
      const full = host + path + qs;
      return full.length > maxLen ? full.slice(0, maxLen - 1) + '…' : full;
    } catch (_) {
      const s = String(url || '').replace(/^https?:\/\/(?:www\.)?/i, '');
      return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
    }
  }
  function deckWebsitePageContext(url, entry) {
    const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
    const displayUrl = deckWebsiteDisplayUrl(url, 96);
    const v = (function() { try { return typeof deckVinfoGet === 'function' ? (deckVinfoGet(url) || {}) : {}; } catch (_) { return {}; } })();
    let u = null;
    try { u = new URL(url); } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    const host = u ? u.hostname.replace(/^www\./i, '').toLowerCase() : '';
    const segs = u ? u.pathname.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch (_) { return s; } }) : [];
    const fakeChan = /^(?:from your library|same channel|channel you watch|youtube|twitch|kick|unknown|www\.youtube\.com|youtube\.com|www\.twitch\.tv|twitch\.tv|kick\.com|x\.com|twitter\.com)$/i;
    let channel = clean(entry?.channel || '');
    if (fakeChan.test(channel)) channel = '';
    if (!channel && v.channel && !fakeChan.test(clean(v.channel))) channel = clean(v.channel);
    if (!channel && typeof deckChanNameFor === 'function') {
      try { const c = clean(deckChanNameFor(url)); if (c && !fakeChan.test(c)) channel = c; } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    }
    let section = '';
    let fallbackTitle = '';
    if (/(?:^|\.)youtube\.com$/.test(host) || host === 'youtu.be') {
      const s0 = segs[0] || '', s1 = segs[1] || '';
      if (/^@/.test(s0)) {
        if (!channel) channel = s0;
        const tab = s1 ? s1.charAt(0).toUpperCase() + s1.slice(1) : '';
        fallbackTitle = tab ? (channel + ' · ' + tab + ' — YouTube') : (channel + ' — YouTube');
      } else if ((s0 === 'c' || s0 === 'user') && s1) {
        if (!channel) channel = s1;
        fallbackTitle = channel + ' — YouTube';
      } else if (s0 === 'channel' && s1) {
        if (!channel) channel = s1;
        fallbackTitle = (channel || s1) + ' — YouTube';
      } else if (s0 === 'results') {
        const q = clean(u?.searchParams.get('search_query') || '');
        section = q ? ('Search: ' + q) : 'Search';
        fallbackTitle = q ? (q + ' — YouTube Search') : 'YouTube Search';
      } else if (s0 === 'feed' && s1) {
        const feedMap = { subscriptions: 'Subscriptions', history: 'History', library: 'Library', you: 'You', playlists: 'Playlists', channels: 'Channels', trending: 'Trending', courses: 'Courses' };
        section = feedMap[s1.toLowerCase()] || (s1.charAt(0).toUpperCase() + s1.slice(1));
        fallbackTitle = section + ' — YouTube';
      } else if (s0 === 'shorts' && s1) {
        section = 'Shorts';
        fallbackTitle = v.title || ('YouTube Short · ' + s1);
      } else if (s0 === 'playlist') {
        section = 'Playlist';
        fallbackTitle = v.title || 'YouTube Playlist';
      } else if (s0 === 'watch' || host === 'youtu.be') {
        fallbackTitle = v.title || 'YouTube Video';
      } else if (!segs.length) {
        section = 'Home';
        fallbackTitle = 'YouTube Home';
      }
    } else if (/(?:^|\.)twitch\.tv$/.test(host)) {
      const s0 = segs[0] || '', s1 = segs[1] || '', s2 = segs[2] || '';
      const reserved = new Set(['directory', 'downloads', 'jobs', 'settings', 'p', 'u', 'videos', 'search', 'subscriptions', 'inventory', 'drops', 'wallet', 'turbo']);
      if (s0 === 'directory') {
        section = s1 === 'category' && s2 ? ('Category: ' + s2.replace(/-/g, ' ')) : (s1 ? s1.charAt(0).toUpperCase() + s1.slice(1) : 'Browse');
        fallbackTitle = section + ' — Twitch';
      } else if (s0 === 'videos' && s1) {
        section = 'VOD';
        fallbackTitle = v.title || ('Twitch VOD ' + s1);
      } else if (s0 === 'search') {
        const q = clean(u?.searchParams.get('term') || '');
        section = q ? ('Search: ' + q) : 'Search';
        fallbackTitle = q ? (q + ' — Twitch Search') : 'Twitch Search';
      } else if (s0 && !reserved.has(s0.toLowerCase())) {
        if (!channel) channel = s0;
        const tab = s1 ? s1.charAt(0).toUpperCase() + s1.slice(1) : '';
        fallbackTitle = tab ? (channel + ' · ' + tab + ' — Twitch') : (channel + ' — Twitch');
      } else if (!segs.length) {
        section = 'Home';
        fallbackTitle = 'Twitch Home';
      }
    } else if (/(?:^|\.)kick\.com$/.test(host)) {
      const s0 = segs[0] || '', s1 = segs[1] || '';
      const reserved = new Set(['browse', 'categories', 'following', 'search', 'video', 'dashboard', 'transactions', 'settings']);
      if (s0 && !reserved.has(s0.toLowerCase())) {
        if (!channel) channel = s0;
        fallbackTitle = channel + ' — Kick';
      } else if (s0) {
        section = s1 ? (s0.charAt(0).toUpperCase() + s0.slice(1) + ': ' + s1) : (s0.charAt(0).toUpperCase() + s0.slice(1));
        fallbackTitle = section + ' — Kick';
      } else {
        section = 'Home';
        fallbackTitle = 'Kick Home';
      }
    } else if (host === 'x.com' || host === 'twitter.com') {
      const s0 = segs[0] || '', s1 = segs[1] || '';
      const reserved = new Set(['home', 'explore', 'notifications', 'messages', 'search', 'i', 'settings', 'compose']);
      if (s0 === 'search') {
        const q = clean(u?.searchParams.get('q') || '');
        section = q ? ('Search: ' + q) : 'Search';
        fallbackTitle = q ? (q + ' — X Search') : 'X Search';
      } else if (s0 && !reserved.has(s0.toLowerCase())) {
        if (!channel) channel = '@' + s0.replace(/^@/, '');
        fallbackTitle = s1 === 'status' ? ('Post by ' + channel + ' — X') : (channel + ' — X');
      } else if (s0) {
        section = s0.charAt(0).toUpperCase() + s0.slice(1);
        fallbackTitle = section + ' — X';
      }
    } else if (/(?:^|\.)reddit\.com$/.test(host)) {
      if ((segs[0] === 'r' || segs[0] === 'u' || segs[0] === 'user') && segs[1]) {
        const pref = segs[0] === 'r' ? 'r/' : 'u/';
        if (!channel) channel = pref + segs[1];
        fallbackTitle = channel + ' — Reddit';
      }
    } else if (host === 'github.com' && segs[0] && segs[1]) {
      if (!channel) channel = segs[0] + '/' + segs[1];
    }
    const rawTitle = clean(entry?.title || '');
    const isGenericTitle = !rawTitle || /^https?:\/\//i.test(rawTitle) || /^(?:video|youtube|twitch|kick|x|twitter|www\.youtube\.com|youtube\.com)$/i.test(rawTitle) || rawTitle.toLowerCase() === host;
    let title = '';
    if (!isGenericTitle) title = rawTitle;
    else if (v.title && !/^https?:\/\//i.test(v.title)) title = clean(v.title);
    else if (fallbackTitle) title = fallbackTitle;
    else if (rawTitle && !/^https?:\/\//i.test(rawTitle)) title = rawTitle;
    else title = deckWebsiteLabel(url);
    return { title, channel: channel || section, displayUrl, thumb: v.thumb || '' };
  }
  function deckWebSlotOfEl(el) { for (let i = 0; i < MAX_SLOTS; i++) if (screens[i]?.contains(el)) return i; return -1; }
  function deckIsWebSlot(i) { return !!screens[i]?.querySelector('webview[data-website],webview[data-xfeed]'); }
  function deckWebsiteSave() {
    clearTimeout(websiteSaveTimer);
    websiteSaveTimer = setTimeout(() => {
      const pruneIcons = (maxDataIcons) => {
        const dataKeys = [];
        for (const [k, v] of Object.entries(websiteData.sites)) {
          if (v && typeof v.icon === 'string' && v.icon.startsWith('data:')) {
            if (v.icon.length > 16384) delete v.icon;
            else dataKeys.push([k, v.last || 0, 'sites']);
          }
        }
        for (const [k, v] of Object.entries(websiteData.pages)) {
          if (v && typeof v.icon === 'string' && v.icon.startsWith('data:')) {
            if (v.icon.length > 16384 || maxDataIcons === 0) delete v.icon;
            else dataKeys.push([k, v.last || 0, 'pages']);
          }
        }
        if (dataKeys.length > maxDataIcons) {
          dataKeys.sort((a, b) => a[1] - b[1]).slice(0, dataKeys.length - maxDataIcons).forEach(([k, , bucket]) => {
            if (websiteData[bucket]?.[k]) delete websiteData[bucket][k].icon;
          });
        }
      };
      try {
        for (const [key, max] of [['pages', 600], ['sites', 250], ['modes', 600]]) {
          const entries = Object.keys(websiteData[key]);
          if (entries.length > max) entries.sort((a, b) => (websiteData[key][a]?.last || 0) - (websiteData[key][b]?.last || 0)).slice(0, entries.length - max).forEach(k => delete websiteData[key][k]);
        }
        pruneIcons(80);
        localStorage.setItem(WEBSITE_KEY, JSON.stringify(websiteData));
      } catch (e) {
        try {
          pruneIcons(0);
          for (const key of ['pages', 'sites']) {
            const entries = Object.keys(websiteData[key]).sort((a, b) => (websiteData[key][a]?.last || 0) - (websiteData[key][b]?.last || 0));
            entries.slice(0, Math.ceil(entries.length * 0.25)).forEach(k => delete websiteData[key][k]);
          }
          localStorage.setItem(WEBSITE_KEY, JSON.stringify(websiteData));
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:28', e2); }
      }
    }, 180);
  }
  function deckWebsiteIsNativeMedia(url) {
    try {
      const p = __parseWebsite(url);
      return !!(p && p.kind && p.kind !== 'webvideo' && p.kind !== 'website');
    } catch (e) { return false; }
  }
  function deckWebsiteMode(url, mode) {
    url = deckWebsiteNorm(url); if (!url) return '';
    const isNative = deckWebsiteIsNativeMedia(url);
    if (mode) {
      if (typeof deckParseUrlInvalidate === 'function') deckParseUrlInvalidate();
      const current = slots[activeSlot];
      // For native media URLs (YouTube, Twitch, Kick, etc.), keep 'website' mode
      // one-shot in volatile memory so later normal opens always use the player.
      if (isNative && mode === 'website') {
        websiteVolatileModes.set(url, 'website');
        if (websiteData.modes[url]) { delete websiteData.modes[url]; deckWebsiteSave(); }
      } else if (current?.private && deckWebsiteNorm(current.url) === url) websiteVolatileModes.set(url, mode);
      else { websiteVolatileModes.delete(url); websiteData.modes[url] = { mode, last: Date.now() }; deckWebsiteSave(); }
    }
    const vol = websiteVolatileModes.get(url);
    if (vol) return vol;
    const saved = websiteData.modes[url]?.mode || '';
    if (isNative && saved === 'website') return '';
    return saved;
  }
  const __parseWebsite = parseUrl;
  parseUrl = function(raw) {
    let p = __parseWebsite.apply(this, arguments);
    const url = deckWebsiteNorm(raw);
    if(url==='about:blank')return {kind:'website',page:url,url,label:'New browser'};
    if (!url) return p;
    const mode = deckWebsiteMode(url);
    if (mode !== 'website' && p && p.kind !== 'webvideo') return p;
    if (mode === 'video') return p;
    if (!p) {
      const host = new URL(url).hostname;
      if (!/^https?:/i.test(String(raw)) && !host.includes('.') && host !== 'localhost' && !host.includes(':')) return null;
      p = __parseWebsite.call(this, url);
      if (mode !== 'website' && p && p.kind !== 'webvideo') return p;
    }
    return { kind: 'website', page: url, url, label: websiteData.pages[url]?.title || deckWebsiteLabel(url) };
  };
  
  deckHook('loadUrl', '187-website-slot-__loadWebsite', function(next, args) { const __loadWebsite = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot, options) { const norm = deckWebsiteNorm(raw); const favWeb = norm && !options?.forceNative && favorites.some(f => deckWebsiteNorm(f.url) === norm && f.openAs === 'website'); if (favWeb && !websiteVolatileModes.get(norm)) { deckWebsiteMode(norm, 'website'); } const p = parseUrl(raw); const oneShot = norm && websiteVolatileModes.get(norm) === 'website' && deckWebsiteIsNativeMedia(norm); const clearOneShot = () => { if (websiteVolatileModes.get(norm) === 'website') { websiteVolatileModes.delete(norm); if (typeof deckParseUrlInvalidate === 'function') deckParseUrlInvalidate(); } }; const r = __loadWebsite.call(this, p?.kind === 'website' ? p.page : raw, targetSlot, options); if (oneShot) { if (r && typeof r.finally === 'function') r.finally(clearOneShot); else setTimeout(clearOneShot, 0); } return r; }).apply(this, args); }, { order: deckWrapperOrder() });
  function deckWebsiteOpen(raw, targetSlot, options) {
    const url = deckWebsiteNorm(raw);
    if (!url) { errorLine.textContent = 'Enter a website address such as https://example.com.'; return false; }
    deckWebsiteMode(url, 'website'); return loadUrl(url, targetSlot, options);
  }
  function deckVisibleEmptySlots() {
    const vis = Math.max(1, Math.min(MAX_SLOTS, typeof layoutCount === 'number' ? layoutCount : 1));
    const out = [];
    for (let k = 0; k < vis; k++) {
      if (!(slots[k] && slots[k].url)) out.push(k);
    }
    return out;
  }
  function deckOpenInSlotTarget(url, target, opts, statusLabel) {
    if (target >= layoutCount) {
      try { if (typeof deckReserveSlot === 'function') deckReserveSlot(target); } catch (_e) { deckDebugCatch('187-website-slot', _e); }
      layoutCount = Math.max(layoutCount, (typeof layoutAutoFit !== 'undefined' && layoutAutoFit && typeof minimalLayoutFor === 'function') ? minimalLayoutFor(target + 1) : (target + 1));
      try { applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:open-new-slot-layout', e); }
    }
    try { setActiveSlot(target); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:open-new-slot-active', e); }
    const forceWebsite = !!(opts && opts.website);
    let isNative = false;
    if (!forceWebsite) {
      try {
        const p = parseUrl(url);
        isNative = !!(p && p.kind && p.kind !== 'website' && p.kind !== 'webvideo');
      } catch (_) { isNative = false; }
    }
    try {
      if (isNative) loadUrl(url, target);
      else deckWebsiteOpen(url, target);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:open-new-slot-load', e); return false; }
    try { errorLine.textContent = (statusLabel || 'Opened in slot ') + (target + 1) + '.'; } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    return true;
  }
  function deckOpenInEmptySlot(raw, opts) {
    const url = deckWebsiteNorm(raw);
    if (!url) { errorLine.textContent = 'Invalid link.'; return false; }
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'open-empty-slot', url, website: !!(opts && opts.website), slot: Number.isInteger(opts && opts.slot) ? opts.slot : undefined }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:open-empty-slot-remote', e); }
      try { if (typeof deckSecondarySay === 'function') deckSecondarySay('Opened in an empty slot on the main window.'); } catch (_e) { deckDebugCatch('187-website-slot', _e); }
      return true;
    }
    const vis = Math.max(1, Math.min(MAX_SLOTS, typeof layoutCount === 'number' ? layoutCount : 1));
    let target = (opts && Number.isInteger(opts.slot) && opts.slot >= 0 && opts.slot < vis && !(slots[opts.slot] && slots[opts.slot].url))
      ? opts.slot
      : deckVisibleEmptySlots()[0];
    if (!Number.isInteger(target)) {
      return deckOpenInNewSlot(url, Object.assign({}, opts, { forceNew: true }));
    }
    return deckOpenInSlotTarget(url, target, opts, 'Opened in empty slot ');
  }
  function deckOpenInNewSlot(raw, opts) {
    const url = deckWebsiteNorm(raw);
    if (!url) { errorLine.textContent = 'Invalid link.'; return false; }
    if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
      try { deckPanelRemote({ type: 'open-new-slot', url, website: !!(opts && opts.website), forceNew: !!(opts && opts.forceNew) }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:open-new-slot-remote', e); }
      try { if (typeof deckSecondarySay === 'function') deckSecondarySay('Opened in a new slot on the main window.'); } catch (_e) { deckDebugCatch('187-website-slot', _e); }
      return true;
    }
    const vis = Math.max(1, Math.min(MAX_SLOTS, typeof layoutCount === 'number' ? layoutCount : 1));
    let free = -1;
    if (opts && opts.forceNew) {
      for (let k = vis; k < MAX_SLOTS; k++) {
        if (!(slots[k] && slots[k].url)) { free = k; break; }
      }
      if (free < 0) free = Array.from({ length: MAX_SLOTS }, (_, k) => k).find(k => !(slots[k] && slots[k].url));
    } else {
      free = Array.from({ length: MAX_SLOTS }, (_, k) => k).find(k => !(slots[k] && slots[k].url));
    }
    if (!Number.isInteger(free) || free < 0) {
      if (typeof deckToast === 'function') deckToast('All slots are in use. Close a slot or add this link to Media queue.', 'info');
      else errorLine.textContent = 'All slots are in use. Close a slot or add this link to Media queue.';
      return false;
    }
    return deckOpenInSlotTarget(url, free, opts, 'Opened in new slot ');
  }
  let deckLinkMenuEl = null;
  function deckLinkMenuClose() {
    try {
      if (deckLinkMenuEl) {
        if (typeof deckLinkMenuEl._off === 'function') deckLinkMenuEl._off();
        deckLinkMenuEl.remove();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:link-menu-close', e); }
    deckLinkMenuEl = null;
  }
  function deckPlaceMenuBeside(m, opts) {
    const r = m.getBoundingClientRect();
    const pad = 6, gap = 10;
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 720;
    let left, top;
    const ar = opts && opts.anchorRect;
    if (ar && Number.isFinite(ar.left) && Number.isFinite(ar.top)) {
      const right = Number.isFinite(ar.right) ? ar.right : (ar.left + (ar.width || 0));
      const bottom = Number.isFinite(ar.bottom) ? ar.bottom : (ar.top + (ar.height || 0));
      if (right + gap + r.width <= vw - pad) { left = right + gap; top = ar.top; }
      else if (ar.left - gap - r.width >= pad) { left = ar.left - gap - r.width; top = ar.top; }
      else {
        left = ar.left;
        top = (bottom + 6 + r.height <= vh - pad) ? (bottom + 6) : (ar.top - r.height - 6);
      }
    } else {
      const px = Number(opts && opts.x) || 0, py = Number(opts && opts.y) || 0;
      left = (px + gap + r.width <= vw - pad) ? (px + gap) : (px - r.width - gap);
      top = (py + 6 + r.height <= vh - pad) ? (py + 6) : (py - r.height - 6);
    }
    m.style.left = Math.max(pad, Math.min(vw - r.width - pad, Math.round(left))) + 'px';
    m.style.top = Math.max(pad, Math.min(vh - r.height - pad, Math.round(top))) + 'px';
  }
  function deckLinkMenuOpen(opts) {
    const url = deckWebsiteNorm(opts && opts.url);
    if (!url) return null;
    deckLinkMenuClose();
    try { if (typeof deckCtxClose === 'function') deckCtxClose(); } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    try { if (typeof xfMenuClose === 'function') xfMenuClose(); } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    let parsed = null;
    try { parsed = parseUrl(url); } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    const isNative = !!(parsed && parsed.kind && parsed.kind !== 'website' && parsed.kind !== 'webvideo');
    const items = [];
    if (Array.isArray(opts.prependItems)) items.push(...opts.prependItems);
    if (typeof opts.onOpenHere === 'function') {
      items.push({ icon: 'globe', label: opts.openHereLabel || 'Open link here', run: opts.onOpenHere });
    }
    const isSecondary = typeof deckSecondaryAll === 'function' && deckSecondaryAll();
    const emptySlots = isSecondary ? [] : deckVisibleEmptySlots();
    const canAddNewSlot = isSecondary || (typeof layoutCount === 'number' ? layoutCount : 1) < MAX_SLOTS;
    if (isSecondary) {
      items.push({
        icon: 'play',
        label: 'Open in empty slot',
        run: () => deckOpenInEmptySlot(url, { website: !!opts.forceNewSlotWebsite })
      });
    } else if (emptySlots.length > 0) {
      const targetEmpty = emptySlots[0];
      items.push({
        icon: 'play',
        label: 'Open in empty slot (Slot ' + (targetEmpty + 1) + ')',
        run: () => deckOpenInEmptySlot(url, { website: !!opts.forceNewSlotWebsite, slot: targetEmpty })
      });
    }
    if (canAddNewSlot || emptySlots.length === 0) {
      items.push({
        icon: 'grid',
        label: 'Open in new slot',
        run: () => deckOpenInNewSlot(url, { website: !!opts.forceNewSlotWebsite, forceNew: true })
      });
    }
    if (typeof opts.onOpenInDeck === 'function') {
      items.push({ icon: isNative ? 'play' : 'globe', label: opts.openInDeckLabel || (isNative ? 'Play in Deck' : 'Read website in Deck'), run: opts.onOpenInDeck });
    } else if (opts.source !== 'website') {
      items.push({
        icon: isNative ? 'play' : 'globe',
        label: isNative ? 'Play in current slot' : 'Read website in Deck',
        run: () => {
          if (isNative) { try { loadUrl(url, activeSlot); } catch (_e) { deckDebugCatch('187-website-slot', _e); } }
          else deckWebsiteOpen(url, activeSlot);
        }
      });
    } else if (isNative && typeof opts.onPlayHere === 'function') {
      items.push({ icon: 'play', label: 'Play in current slot', run: opts.onPlayHere });
    }
    if (Array.isArray(opts.extraItems)) items.push(...opts.extraItems);
    const title = String(opts.label || deckWebsitePage(url).title || deckWebsiteLabel(url)).trim();
    if (window.DeckPlayQueue && typeof window.DeckPlayQueue.has === 'function') {
      const inPq = window.DeckPlayQueue.has(url);
      items.push(inPq
        ? { icon: 'queue', label: 'Remove from Media queue', run: () => window.DeckPlayQueue.remove(url) }
        : { icon: 'queue', label: 'Add to Media queue', run: () => window.DeckPlayQueue.add(url, title) });
    }
    if (typeof deckQueueAddItem === 'function' && typeof deckInQueue === 'function') {
      items.push(deckInQueue(url) >= 0
        ? { icon: 'folder', label: 'Remove from Media library', run: () => deckQueueRemoveUrl(url) }
        : { icon: 'folder', label: 'Add to Media library', run: () => { const res = deckQueueAddItem(url, title); try { deckQueueReport([res], ''); } catch (_) { errorLine.textContent = 'Added to Media library.'; } } });
    }
    if (opts.showFavorite) {
      const isFav = favorites.some(f => deckWebsiteNorm(f.url) === url);
      items.push({
        icon: 'star',
        label: isFav ? 'Remove from Favorites' : 'Favorite link',
        run: () => {
          toggleFavorite({ url, label: title, kind: (parsed && parsed.kind) || 'website' });
          if (typeof opts.onFavoriteChange === 'function') opts.onFavoriteChange();
        }
      });
    }
    items.push({
      icon: 'window',
      label: 'Open in browser',
      run: () => { try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); else window.open(url, '_blank'); } catch (_e) { deckDebugCatch('187-website-slot', _e); } }
    });
    items.push({
      icon: 'copy',
      label: 'Copy link',
      run: () => { try { navigator.clipboard.writeText(url); errorLine.textContent = 'Link copied.'; } catch (_e) { deckDebugCatch('187-website-slot', _e); } }
    });
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu deck-link-menu';
    m.setAttribute('role', 'menu');
    m.dataset.linkUrl = url;
    const head = document.createElement('div');
    head.className = 'ctx-head';
    if (isNative && typeof deckCtxHeadFill === 'function') {
      deckCtxHeadFill(head, url, String(title || url).slice(0, 80));
    } else {
      head.innerHTML = deckWebsiteIcon(url, 'dk-plat-inline', 16) + '<span></span>';
      head.querySelector('span').textContent = String(title || url).slice(0, 80);
    }
    m.appendChild(head);
    items.forEach((it, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ctx-item';
      b.setAttribute('role', 'menuitem');
      b.dataset.k = String(k);
      b.innerHTML = (typeof deckIcon === 'function' && it.icon ? deckIcon(it.icon) : '') + '<span></span>';
      b.querySelector('span').textContent = it.label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        deckLinkMenuClose();
        try { it.run(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:link-menu-run', err); }
      });
      m.appendChild(b);
    });
    const onKey = (e) => {
      if (!deckLinkMenuEl || !deckLinkMenuEl.isConnected) return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { deckLinkMenuClose(); return; }
      const its = Array.from(m.querySelectorAll('.ctx-item'));
      const idx = its.indexOf(document.activeElement);
      let next = 0;
      if (e.key === 'ArrowDown') next = idx < 0 ? 0 : (idx + 1) % its.length;
      else if (e.key === 'ArrowUp') next = idx <= 0 ? its.length - 1 : idx - 1;
      else if (e.key === 'End') next = its.length - 1;
      its[next]?.focus({ preventScroll: true });
    };
    const onDown = (e) => { if (deckLinkMenuEl && !deckLinkMenuEl.contains(e.target)) deckLinkMenuClose(); };
    const onBlur = () => setTimeout(() => { if (deckLinkMenuEl && !deckLinkMenuEl.contains(document.activeElement)) deckLinkMenuClose(); }, 150);
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('blur', onBlur);
    m._off = () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('blur', onBlur);
    };
    document.body.appendChild(m);
    deckPlaceMenuBeside(m, opts);
    deckLinkMenuEl = m;
    setTimeout(() => { try { const f = m.querySelector('.ctx-item'); if (f) f.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('187-website-slot', _e); } }, 0);
    return m;
  }
  function deckWebsiteBlank(i=activeSlot){return deckWebsiteOpen('about:blank',i);}
  function deckWebsiteVideo(raw, targetSlot) {
    const url = deckWebsiteNorm(raw); if (!url) return false;
    deckWebsiteMode(url, 'video'); return loadUrl(url, targetSlot);
  }
  function deckWebsitePage(url) { return websiteData.pages[deckWebsiteNorm(url)] || {}; }
  function deckWebsiteOrigin(url) { try { return new URL(url).origin; } catch (e) { return ''; } }
  function deckWebsiteIconSrc(url) {
    const origin = deckWebsiteOrigin(url), page = deckWebsitePage(url), icon = page.icon || websiteData.sites[origin]?.icon || '';
    if(url==='about:blank')return '';
    if (icon && !websiteBadIcons.has(icon)) return icon;
    const fallback = origin ? origin + '/favicon.ico' : '';
    return fallback && !websiteBadIcons.has(fallback) ? fallback : '';
  }
  function deckWebsiteIcon(url, cls, size) {
    const src = deckWebsiteIconSrc(url), c = (cls || 'dk-plat-inline') + ' deck-website-icon';
    const style = size ? ' style="width:' + size + 'px;height:' + size + 'px"' : '';
    return src ? '<img class="' + c + '" data-website-icon="' + escHtml(url) + '" data-dk-plat-badge="website" src="' + escHtml(src) + '" alt="" loading="lazy"' + style + '>' : '<span class="' + c + '" aria-hidden="true"' + style + '>' + deckIcon('globe') + '</span>';
  }
  function deckWebsiteIs(url, kind) {
    try {
      const pk = url ? parseUrl(url)?.kind : '';
      if (pk) return pk === 'website';
      return kind === 'website';
    } catch (e) { return kind === 'website'; }
  }
  function deckWebsitePaint() {
    clearTimeout(websitePaintTimer);
    websitePaintTimer = setTimeout(() => {
      try { renderChips(); renderFavorites(); renderQueue(); updateSlotPicker(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:84', e); }
      document.querySelectorAll('.website-browser').forEach(root => { if (root._wbPaint) root._wbPaint(); });
    }, 100);
  }
  function deckWebsiteRemember(w, options) {
    const i = deckWebSlotOfEl(w), s = slots[i];
    if (!s || s.parsed?.kind !== 'website') return;
    let url = ''; try { url = deckWebsiteNorm(options?.url || w.getURL()); } catch (e) { return; }
    if (!url) return;
    if(url==='about:blank'){s.url=url;s.parsed.page=url;s.parsed.url=url;s.parsed.label='New browser';s.label='New browser';updateSlotChrome();return;}
    const old = s.url, previousTitle = s.parsed.label, stored = deckWebsitePage(url);
    let liveTitle = '';
    if (!options?.title) {
      try {
        const wt = String(w.getTitle?.() || '').trim();
        if (wt && !/^https?:\/\//i.test(wt) && !/just a moment|verify you are human|verification failed/i.test(wt)) liveTitle = wt;
      } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    }
    const candTitle = String(options?.title || liveTitle || '').trim();
    const isGeneric = t => !t || /^https?:\/\//i.test(t) || /^(?:youtube|twitch|kick|x|twitter)$/i.test(t);
    const pickedTitle = (!isGeneric(candTitle) ? candTitle : (!isGeneric(stored.title) ? stored.title : (candTitle || stored.title || deckWebsiteLabel(url))));
    const title = String(pickedTitle).trim().slice(0, 300);
    const channel = String(options?.channel || stored.channel || '').trim().slice(0, 120);
    s.url = url; s.kind = 'website'; s.parsed.page = url; s.parsed.url = url; s.parsed.label = title;
    if (!s.label || s.label === previousTitle || s.label === old) s.label = title;
    if (activeSlot === i && document.activeElement !== input && (!input.value.trim() || deckWebsiteNorm(input.value) === deckWebsiteNorm(old))) input.value = url;
    if (!s.private && !deckWebsiteIsAuthNoise(url)) {
      const now = Date.now(), entry = Object.assign({ first: now, visits: 0 }, stored, { url, title, last: now }, channel ? { channel } : {});
      if (options?.visit) entry.visits++;
      if (options?.icon) entry.icon = options.icon;
      if (options?.scroll && Number.isFinite(options.scroll.x) && Number.isFinite(options.scroll.y)) { entry.x = Math.max(0, options.scroll.x); entry.y = Math.max(0, options.scroll.y); }
      websiteData.pages[url] = entry;
      const origin = deckWebsiteOrigin(url);
      websiteData.sites[origin] = Object.assign({}, websiteData.sites[origin], { last: now }, options?.icon ? { icon: options.icon } : {});
      const resolvedKind = parseUrl(url)?.kind || 'website';
      if (options?.visit || !recent.some(r => r.url === url)) { recent = [{ url, label: title, kind: resolvedKind }].concat(recent.filter(r => r.url !== url)).slice(0, 60); pushHistory(url); }
      if (options?.visit && activeSlot === i) { try { localStorage.setItem('deck_last_url', url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:107', e); } }
      for (const list of [recent, favorites, ytQueue]) for (const item of list) if (deckWebsiteNorm(item.url) === url) {
        if (!item.label || item.label === previousTitle || item.label === stored.title || item.label === deckWebsiteLabel(url) || item.label === url) item.label = title;
        if (item.openAs !== 'website') item.kind = resolvedKind;
      }
      const ctx = deckWebsitePageContext(url, entry);
      if (resolvedKind === 'website') deckVinfoSet(url, { title: ctx.title, channel: ctx.channel || new URL(url).hostname, thumb: ctx.thumb || deckWebsiteIconSrc(url) });
      saveRecent(); saveFavorites(); saveQueue(); deckWebsiteSave();
    }
    updateSlotPicker(); updateSlotChrome();
    deckWebsiteSubmitLabel();
    if (options?.visit || options?.icon || (options?.title && stored.title !== title) || (options?.channel && stored.channel !== channel)) deckWebsitePaint();
  }
  function deckWebsiteIsAuthNoise(raw) {
    try {
      const s = String(raw || '').trim();
      if (!s || /^about:|^chrome-error:/i.test(s)) return true;
      const u = new URL(s);
      const h = u.hostname.toLowerCase();
      const p = u.pathname.toLowerCase();
      if (/^(?:accounts\.google\.[a-z.]+|accounts\.youtube\.com)$/i.test(h)) return true;
      if (/(?:^|\.)youtube\.com$/i.test(h) && /^\/signin(?:\/|$)/i.test(p)) return true;
      if (/\/v\d+\/signin\/|\/servicelogin|\/signin\/rejected/i.test(p)) return true;
      return false;
    } catch (_) { return false; }
  }
  function deckWebsiteSuggestKey(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      u.searchParams.delete('themeRefresh');
      u.hash = '';
      const q = u.searchParams.toString();
      return (u.origin + u.pathname.replace(/\/+$/, '') + (q ? '?' + q : '')).toLowerCase();
    } catch (_) { return String(raw || '').trim().toLowerCase(); }
  }
  let deckWebSugEl = null, deckWebSugCtx = null;
  function deckWebSugClose() {
    if (deckWebSugEl) { deckWebSugEl.hidden = true; deckWebSugEl.innerHTML = ''; }
    if (deckWebSugCtx?.input) deckWebSugCtx.input.setAttribute('aria-expanded', 'false');
    deckWebSugCtx = null;
  }
  function deckWebSugEnsure() {
    if (deckWebSugEl) return deckWebSugEl;
    const stale = document.getElementById('deckWebsiteSuggestions');
    if (stale) try { stale.remove(); } catch (_e) {}
    const el = document.createElement('div');
    el.id = 'deckWebsiteSuggest';
    el.className = 'website-suggest';
    el.setAttribute('role', 'listbox');
    el.setAttribute('aria-label', 'Address suggestions');
    el.hidden = true;
    el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('click', (e) => {
      const row = e.target.closest('.ws-row');
      if (!row || !deckWebSugCtx) return;
      const idx = Number(row.dataset.i);
      const item = deckWebSugCtx.items[idx];
      if (!item) return;
      const { input: inp, onPick } = deckWebSugCtx;
      deckWebSugClose();
      inp.value = item.url;
      onPick(item.url);
    });
    document.body.appendChild(el);
    document.addEventListener('pointerdown', (e) => {
      if (!deckWebSugCtx || !deckWebSugEl || deckWebSugEl.hidden) return;
      if (deckWebSugEl.contains(e.target) || deckWebSugCtx.anchor.contains(e.target)) return;
      deckWebSugClose();
    }, true);
    window.addEventListener('resize', () => { if (deckWebSugCtx) deckWebSugPlace(); });
    window.addEventListener('blur', () => deckWebSugClose());
    deckWebSugEl = el;
    return el;
  }
  function deckWebSugPlace() {
    if (!deckWebSugEl || deckWebSugEl.hidden || !deckWebSugCtx?.anchor?.isConnected) { deckWebSugClose(); return; }
    const r = deckWebSugCtx.anchor.getBoundingClientRect();
    if (!r.width && !r.height) { deckWebSugClose(); return; }
    const vw = window.innerWidth, vh = window.innerHeight, pad = 8;
    const width = Math.max(240, Math.min(r.width, vw - pad * 2));
    const left = Math.max(pad, Math.min(r.left, vw - width - pad));
    const below = vh - r.bottom - pad - 4;
    const above = r.top - pad - 4;
    const openBelow = below >= 150 || below >= above;
    const maxH = Math.max(96, Math.min(300, (openBelow ? below : above)));
    deckWebSugEl.style.left = Math.round(left) + 'px';
    deckWebSugEl.style.width = Math.round(width) + 'px';
    deckWebSugEl.style.maxHeight = Math.round(maxH) + 'px';
    if (openBelow) {
      deckWebSugEl.style.top = Math.round(r.bottom + 4) + 'px';
      deckWebSugEl.style.bottom = 'auto';
    } else {
      deckWebSugEl.style.top = 'auto';
      deckWebSugEl.style.bottom = Math.round(vh - r.top + 4) + 'px';
    }
  }
  function deckWebSugCollect(query) {
    const q = String(query || '').trim().toLowerCase();
    const seen = new Set(), out = [];
    const favSet = new Set();
    try { (favorites || []).forEach(f => { if (f?.url) favSet.add(deckWebsiteSuggestKey(f.url)); }); } catch (_e) {}
    const push = (u, t, last, isFav) => {
      const url = deckWebsiteNorm(u);
      if (!url || deckWebsiteIsAuthNoise(url)) return;
      const key = deckWebsiteSuggestKey(url);
      if (!key || seen.has(key)) return;
      const title = String(t || '').trim();
      const hay = (url + ' ' + title).toLowerCase();
      if (q && hay.indexOf(q) === -1) return;
      seen.add(key);
      let score = (last ? 3 : 0) + (isFav ? 1 : 0);
      if (q) {
        const bare = url.replace(/^https?:\/\/(?:www\.)?/i, '').toLowerCase();
        const isRoot = /^[^/?#]+\/?$/.test(bare);
        if (bare.startsWith(q)) score += isRoot ? 10 : 6;
        else if (title.toLowerCase().startsWith(q)) score += 4;
        else if (bare.indexOf(q) >= 0) score += 2;
      }
      out.push({ url, title: title || deckWebsiteLabel(url), last: last || 0, fav: isFav || favSet.has(key), score });
    };
    try {
      Object.values(websiteData.pages || {})
        .sort((a, b) => (b?.last || 0) - (a?.last || 0))
        .forEach(p => push(p?.url, p?.title, p?.last, false));
    } catch (_e) {}
    try { (favorites || []).forEach(f => push(f?.url, f?.label, 0, true)); } catch (_e) {}
    try { (recent || []).forEach(r => push(r?.url, r?.label, 0, false)); } catch (_e) {}
    if (q) out.sort((a, b) => (b.score - a.score) || (b.last - a.last));
    return out.slice(0, 10);
  }
  function deckWebSugPaint(anchor, inp, onPick) {
    const items = deckWebSugCollect(inp.value);
    if (!items.length) { deckWebSugClose(); return; }
    const el = deckWebSugEnsure();
    deckWebSugCtx = { anchor, input: inp, items, at: -1, onPick };
    inp.setAttribute('aria-expanded', 'true');
    const frag = document.createDocumentFragment();
    items.forEach((it, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ws-row';
      btn.setAttribute('role', 'option');
      btn.dataset.i = String(idx);
      const ic = document.createElement('span');
      ic.className = 'ws-ic';
      ic.innerHTML = deckWebsiteIcon(it.url, 'website-favicon', 16);
      const meta = document.createElement('span');
      meta.className = 'ws-meta';
      const titleEl = document.createElement('span');
      titleEl.className = 'ws-title';
      titleEl.textContent = it.title.slice(0, 120);
      const urlEl = document.createElement('span');
      urlEl.className = 'ws-url';
      urlEl.textContent = it.url.replace(/^https?:\/\//i, '').slice(0, 140);
      meta.append(titleEl, urlEl);
      btn.append(ic, meta);
      if (it.fav) {
        const star = document.createElement('span');
        star.className = 'ws-fav';
        star.textContent = '★';
        btn.appendChild(star);
      }
      frag.appendChild(btn);
    });
    el.replaceChildren(frag);
    el.hidden = false;
    deckWebSugPlace();
  }
  function deckWebSugMove(delta) {
    if (!deckWebSugCtx || !deckWebSugEl || deckWebSugEl.hidden) return false;
    const n = deckWebSugCtx.items.length;
    if (!n) return false;
    deckWebSugCtx.at = (deckWebSugCtx.at + delta + n) % n;
    const rows = deckWebSugEl.querySelectorAll('.ws-row');
    rows.forEach((r, idx) => {
      const on = idx === deckWebSugCtx.at;
      r.classList.toggle('on', on);
      if (on) r.scrollIntoView({ block: 'nearest' });
    });
    return true;
  }
  function deckWebsiteCommand(w, action, extra) {
    try { return window.deck?.websiteCommand({ guestId: w.getWebContentsId(), action, ...extra }); } catch (e) { return Promise.resolve({ ok: false }); }
  }
  function deckWebsiteBuild(parsed) {
    const root = document.createElement('div'); root.className = 'website-browser';
    root.innerHTML = '<div class="website-toolbar" role="toolbar" aria-label="Website navigation">' +
      '<button type="button" data-web-action="back" aria-label="Back" title="Back (Alt+Left)" disabled>‹</button><button type="button" data-web-action="forward" aria-label="Forward" title="Forward (Alt+Right)" disabled>›</button>' +
      '<button type="button" data-web-action="reload" aria-label="Reload website" title="Reload (Ctrl+R)">↻</button>' +
      '<form class="website-address"><span class="website-face"></span><span class="website-sec-badge" aria-hidden="true"></span><input type="text" aria-label="Website address" aria-autocomplete="list" aria-expanded="false" spellcheck="false" autocomplete="off"><button type="submit" aria-label="Go to website address" title="Go">Go</button></form>' +
      '<button type="button" data-web-action="favorite" aria-label="Favorite website" title="Favorite this page (Ctrl+D)">☆</button><button type="button" data-web-action="find" aria-label="Find in website" title="Find in page (Ctrl+F)">⌕</button><button type="button" data-web-action="annotate" aria-label="Annotate elements, regions and drawings" title="Annotate elements, regions and drawings">'+deckIcon('brush')+'</button><button type="button" data-web-action="capture" aria-label="Capture screenshot" title="Capture screenshot">'+deckIcon('camera')+'</button><button type="button" data-web-action="more" aria-label="More website options" aria-haspopup="menu" title="Queue, another slot, zoom and more">⋯</button><div class="website-progress" aria-hidden="true"></div></div>' +
      '<form class="website-find" hidden><input type="text" aria-label="Find in website text" placeholder="Find in page"><span aria-live="polite"></span><button type="button" data-web-action="find-prev" aria-label="Previous match">↑</button><button type="submit" aria-label="Next match">↓</button><button type="button" data-web-action="find-close" aria-label="Close website search">×</button></form>' +
      '<div class="website-notice" role="status" hidden><span></span><div class="website-notice-acts"><button type="button" class="primary" data-web-action="verify">Verify in window</button><button type="button" data-web-action="external">Open browser</button><button type="button" data-web-action="retry">Retry</button><button type="button" data-web-action="dismiss" aria-label="Dismiss website notice">×</button></div></div>';
    const w = document.createElement('webview');
    const slotMatch = slots.findIndex(s => s && s.parsed === parsed);
    const isPrivSlot = !!(slotMatch >= 0 && slots[slotMatch]?.private);
    w.setAttribute('partition', isPrivSlot ? ('deck-web-priv-' + slotMatch) : 'persist:web'); w.setAttribute('allowpopups', 'true'); w.setAttribute('allowfullscreen', 'true');
    w.setAttribute('webpreferences', 'sandbox=yes,contextIsolation=yes,nodeIntegration=no');
    // Native UA and client hints remain consistent for login/verification.
    w.dataset.website = parsed.page; w.src = parsed.page; root.appendChild(w);
    const address = root.querySelector('.website-address input'), find = root.querySelector('.website-find'), notice = root.querySelector('.website-notice');
    const restore = Object.assign({}, deckWebsitePage(parsed.page));
    let loading = true, ready = false, restoreSent = false, findTimer = null, findGeneration = 0, findOrdinal = 0, findText = '', pendingUrl = '';
    const current = () => { try { return deckWebsiteNorm(w.getURL()) || parsed.page; } catch (e) { return parsed.page; } };
    function paint() {
      const url = current(), shown = (loading && pendingUrl) ? pendingUrl : (url==='about:blank'?'':url);
      if (document.activeElement !== address) address.value = shown;
      address.placeholder='Search or enter address';
      const addrForm = root.querySelector('.website-address');
      const isHttpInsecure = /^http:\/\//i.test(shown) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(shown);
      if (addrForm) {
        addrForm.dataset.insecure = isHttpInsecure ? '1' : '';
        addrForm.title = isHttpInsecure ? 'Not secure (HTTP)' : (/^https:\/\//i.test(shown) ? 'Connection is secure (HTTPS)' : '');
        const badge = addrForm.querySelector('.website-sec-badge');
        if (badge) {
          badge.textContent = isHttpInsecure ? '⚠ Not secure' : '';
          badge.hidden = !isHttpInsecure;
        }
      }
      root.classList.toggle('is-loading', !!loading && url !== 'about:blank');
      const icon = deckWebsiteIconSrc(url), face = root.querySelector('.website-face');
      if (face.dataset.icon !== icon) { face.dataset.icon = icon; face.innerHTML = deckWebsiteIcon(url, 'website-favicon', 16); }
      const star = root.querySelector('[data-web-action="favorite"]'), saved = favorites.some(f => deckWebsiteNorm(f.url) === url);
      star.textContent = saved ? '★' : '☆'; star.setAttribute('aria-pressed', String(saved));
      if(ready)try { root.querySelector('[data-web-action="back"]').disabled = !w.canGoBack(); root.querySelector('[data-web-action="forward"]').disabled = !w.canGoForward(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:146', e); }
      const reload = root.querySelector('.website-toolbar [data-web-action="reload"]'); reload.textContent = loading ? '×' : '↻'; reload.setAttribute('aria-label', loading ? 'Stop loading website' : 'Reload website');
    }
    root._wbPaint = paint;
    function announce(text, challenge) { notice.hidden = !text; notice.querySelector('span').textContent = text; notice.querySelector('[data-web-action="verify"]').hidden = !challenge; }
    function showFind() { find.hidden = false; find.querySelector('input').focus(); find.querySelector('input').select(); }
    function search(next, forward) {
      const text = find.querySelector('input').value, generation = ++findGeneration;
      try { if (text.trim()) w.findInPage(text, { findNext: !!next, forward: forward !== false }); else { find.querySelector('span').textContent = ''; w.stopFindInPage('clearSelection'); return; } } catch (e) { return; }
      // Some Chromium guest versions do not deliver found-in-page results.
      // Keep search useful there using the browser's own text selection.
      setTimeout(async () => {
        if (!w.isConnected || generation !== findGeneration || find.hidden || find.dataset.nativeGeneration === String(generation)) return;
        try {
          const query = JSON.stringify(text), backwards = forward === false;
          const result = await w.executeJavaScript('(() => { const q=' + query + ', body=(document.body?.innerText||"").toLowerCase(), needle=q.toLowerCase(); let count=0,at=0; while(needle && (at=body.indexOf(needle,at))!==-1){count++;at+=needle.length;} if(' + (!next || findText !== text) + ') window.getSelection()?.removeAllRanges(); const found=window.find(q,false,' + backwards + ',true,false,true,false); return {count,found}; })()');
          if (generation !== findGeneration || !w.isConnected) return;
          if (!next || findText !== text) findOrdinal = backwards ? result.count : 1;
          else findOrdinal = result.count ? (findOrdinal - 1 + (backwards ? -1 : 1) + result.count) % result.count + 1 : 0;
          findText = text;
          find.querySelector('span').textContent = result.count ? findOrdinal + ' / ' + result.count : result.found ? 'Match found' : 'No matches';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:167', e); }
      }, 250);
    }
    w.addEventListener('found-in-page', e => { const r = e.result || {}; if (r.finalUpdate) find.dataset.nativeGeneration = String(findGeneration); find.querySelector('span').textContent = r.matches ? r.activeMatchOrdinal + ' / ' + r.matches : 'No matches'; });
    async function action(name) {
      try {
        if (name === 'back' && w.canGoBack()) w.goBack();
        else if (name === 'forward' && w.canGoForward()) w.goForward();
        else if (name === 'reload') { if (loading) w.stop(); else w.reload(); }
        else if (name === 'retry') w.reload();
        else if (name === 'favorite') { const i = deckWebSlotOfEl(w), u = current(); toggleFavorite({ url: u, label: slots[i]?.label || deckWebsiteLabel(u), kind: 'website', openAs: 'website' }); paint(); }
        else if (name === 'find') showFind();
        else if (name === 'capture'||name==='annotate') deckWebsiteCapture(w);
        else if (name === 'find-prev') search(true, false);
        else if (name === 'find-close') { clearTimeout(findTimer); findGeneration++; find.hidden = true; w.stopFindInPage('clearSelection'); w.focus(); }
        else if (name === 'more') {
          deckWebsiteMenu(root,w,showFind,current());
        }
        else if (name === 'verify') deckWebsiteCommand(w, 'verify');
        else if (name === 'external') window.deck?.openExternal(current());
        else if (name === 'dismiss') notice.hidden = true;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:195', e); }
    }
    root.addEventListener('click', e => { const b = e.target.closest('[data-web-action]'); if (b) { e.stopPropagation(); if (b.dataset.webAction === 'reload' && e.shiftKey && !loading) { deckWebsiteCommand(w, 'reload-clean'); return; } action(b.dataset.webAction); } });
    const addrFormEl = root.querySelector('.website-address');
    const navigateTo = (u) => {
      deckWebSugClose();
      pendingUrl = u; loading = true; address.value = u; w.loadURL(u).catch(() => {}); w.focus();
    };
    const submitAddress = (completeDotCom) => {
      deckWebSugClose();
      const url = deckWebsiteAddress(address.value, completeDotCom ? { completeDotCom: true } : undefined);
      if (url) { pendingUrl = url; loading = true; address.value = url; w.loadURL(url).catch(() => {}); w.focus(); }
      else { address.setCustomValidity('Enter an address or search.'); address.reportValidity(); }
    };
    addrFormEl.addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); submitAddress(false); });
    address.addEventListener('input', () => {
      address.setCustomValidity('');
      deckWebSugPaint(addrFormEl, address, navigateTo);
    });
    let addrSelectPending = false;
    address.addEventListener('focus', () => {
      addrSelectPending = true;
      try { address.select(); } catch (_e) {}
      deckWebSugPaint(addrFormEl, address, navigateTo);
    });
    address.addEventListener('mouseup', (e) => { if (addrSelectPending) { addrSelectPending = false; e.preventDefault(); try { address.select(); } catch (_e) {} } });
    address.addEventListener('blur', () => {
      addrSelectPending = false;
      setTimeout(() => { if (deckWebSugCtx?.input === address && document.activeElement !== address) deckWebSugClose(); }, 120);
    });
    address.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' && deckWebSugCtx?.input === address) { e.preventDefault(); deckWebSugMove(1); return; }
      if (e.key === 'ArrowUp' && deckWebSugCtx?.input === address) { e.preventDefault(); deckWebSugMove(-1); return; }
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && deckWebSugCtx?.input === address && deckWebSugCtx.at >= 0) {
        const picked = deckWebSugCtx.items[deckWebSugCtx.at];
        if (picked) { e.preventDefault(); e.stopPropagation(); navigateTo(picked.url); return; }
      }
      if (e.key === 'Escape') {
        if (deckWebSugCtx?.input === address && deckWebSugEl && !deckWebSugEl.hidden) { e.preventDefault(); e.stopPropagation(); deckWebSugClose(); return; }
        const u = current(); address.value = u === 'about:blank' ? '' : u; w.focus();
      }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); submitAddress(true); }
    });
    find.addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); search(true, true); });
    find.querySelector('input').addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(() => search(false, true), 120); });
    find.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); action('find-close'); }
      else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); search(true, false); }
      else if (e.key === 'F3') { e.preventDefault(); e.stopPropagation(); search(true, !e.shiftKey); }
    });
    w._wbAction = data => {
      const url = deckWebsiteNorm(data.url) || current(), i = deckWebSlotOfEl(w);
      if (i < 0) return;
      if (data.action === 'focus') return;
      else if (data.action === 'address') { address.focus(); address.select(); }
      else if (data.action === 'find') showFind();
      else if (data.action === 'capture') deckWebsiteCapture(w);
      else if (data.action === 'zoom') {
        const factor = Math.max(0.5, Math.min(3, Number(data.factor) || 1));
        if (slots[i]) { slots[i].zoom = factor; try { persistLayoutCrash(); } catch (_e) { deckDebugCatch('187-website-slot', _e); } }
        root.querySelector('[data-web-action="more"]').title = 'Zoom ' + Math.round(factor * 100) + '% · queue, another slot and more';
      }
      else if (data.action === 'download') {
        const fn = String(data.filename || 'file');
        if (data.state === 'started') { if (typeof deckToast === 'function') deckToast('Downloading ' + fn + '…', 'info'); }
        else if (data.state === 'completed') { if (typeof deckToast === 'function') deckToast('Saved ' + fn, 'ok'); }
        else if (data.state && data.state !== 'cancelled') { if (typeof deckToast === 'function') deckToast('Download failed: ' + fn, 'warn'); }
      }
      else if (data.action === 'perm-denied') {
        const perm = String(data.permission || 'permission');
        if (typeof deckToast === 'function') deckToast('Site permission blocked (' + perm + '). Use Open browser for full permissions.', 'info');
      }
      else if (data.action === 'queue') {
        const lbl = deckWebsitePage(url).title || deckWebsiteLabel(url);
        if (window.DeckPlayQueue && typeof window.DeckPlayQueue.add === 'function') window.DeckPlayQueue.add(url, lbl);
        else deckQueueReport([deckQueueAddItem(url, lbl)], 'website');
      }
      else if (data.action === 'library') deckQueueReport([deckQueueAddItem(url, deckWebsitePage(url).title || deckWebsiteLabel(url))], 'website');
      else if (data.action === 'favorite') { if (!favorites.some(f => deckWebsiteNorm(f.url) === url)) toggleFavorite({ url, label: deckWebsitePage(url).title || deckWebsiteLabel(url), kind: 'website', openAs: 'website' }); paint(); }
      else if (data.action === 'copy') navigator.clipboard.writeText(url).catch(() => {});
      else if (data.action === 'external') window.deck?.openExternal(url);
      else if (data.action === 'video') deckWebsiteVideo(url, i);
      else if (data.action === 'close-slot') { if (typeof closeSlot === 'function') closeSlot(i); }
      else if (data.action === 'fullscreen-slot') {
        try {
          const fr = frames[i];
          if (fr) {
            if (document.fullscreenElement === fr) document.exitFullscreen().catch(() => {});
            else if (fr.requestFullscreen) fr.requestFullscreen().catch(() => {});
          }
        } catch (_e) { deckDebugCatch('187-website-slot', _e); }
      }
      else if (data.action === 'empty-slot') deckOpenInEmptySlot(url);
      else if (data.action === 'new-slot') deckOpenInNewSlot(url, { forceNew: true });
      else if (data.action === 'link-ctx') {
        const r = w.getBoundingClientRect();
        const x = data.absolute ? (+data.x || 0) : (r.left + (+data.x || 0));
        const y = data.absolute ? (+data.y || 0) : (r.top + (+data.y || 0));
        const extraItems = [];
        if (data.mediaType === 'image') {
          extraItems.push({ icon: 'copy', label: 'Copy image', run: () => deckWebsiteCommand(w, 'copy-image', { x: data.px ?? data.x, y: data.py ?? data.y }) });
          if (data.srcURL) extraItems.push({ icon: 'download', label: 'Save image…', run: () => deckWebsiteCommand(w, 'save-image', { url: data.srcURL }) });
        } else if (data.mediaType === 'video' && typeof deckIdentifySong === 'function') {
          extraItems.push({ icon: 'songId', label: 'Identify song…', run: () => deckIdentifySong(i) });
        }
        const meta = (w._wbLastCtxMeta && Date.now() - (w._wbLastCtxMeta.ts || 0) < 2500 && deckWebsiteNorm(w._wbLastCtxMeta.url) === deckWebsiteNorm(url))
          ? w._wbLastCtxMeta : null;
        const parsedLink = typeof parseUrl === 'function' ? parseUrl(url) : null;
        const isKickClip = /^https?:\/\/(?:www\.)?kick\.com\/[^/?#]+\/clips?\/[^/?#]+/i.test(url);
        const isMediaLink = isKickClip || !!(parsedLink && /^(youtube|youtube-channel|twitch|twitch-vod|twitch-clip|kick|kick-vod|kick-clip)$/.test(parsedLink.kind || ''));
        const bestTitle = String((meta && meta.title) || data.linkText || deckWebsitePage(url).title || '').trim();
        if (isMediaLink && typeof deckCtxOpen === 'function') {
          // Seed channel/title metadata extracted from the guest card DOM so
          // "Favorite channel", "Browse videos", "Copy title", and the header
          // resolve immediately for YouTube, Twitch, and Kick cards.
          try {
            if (meta && meta.channel && parsedLink) {
              if ((parsedLink.kind === 'twitch-vod' || parsedLink.kind === 'twitch-clip' || parsedLink.kind === 'kick-vod' || parsedLink.kind === 'kick-clip') && parsedLink.video && typeof deckVodChannel === 'object' && !deckVodChannel[parsedLink.video]) {
                let slug = '';
                if (meta.channelUrl) {
                  try { slug = new URL(meta.channelUrl).pathname.split('/').filter(Boolean)[0] || ''; } catch (_) {}
                }
                deckVodChannel[parsedLink.video] = slug || meta.channel;
              }
              if (parsedLink.kind === 'youtube' && parsedLink.id && typeof deckVinfoSet === 'function') {
                const existing = typeof deckVinfoGet === 'function' ? (deckVinfoGet(url) || {}) : {};
                const patch = {};
                if (bestTitle && !existing.title) patch.title = bestTitle;
                if (meta.channel && !existing.channel) patch.channel = meta.channel;
                if (meta.channelUrl && !existing.channelId) {
                  const cm = meta.channelUrl.match(/\/channel\/(UC[A-Za-z0-9_-]{20,})/);
                  if (cm) patch.channelId = cm[1];
                }
                if (Object.keys(patch).length) deckVinfoSet(url, patch);
              }
            }
          } catch (_e) { deckDebugCatch('187-website-slot', _e); }
          deckCtxOpen(x, y, {
            url,
            title: bestTitle || undefined,
            fromWebsite: true,
            extraItems,
            onOpenHere: () => { w.loadURL(url).catch(() => {}); },
            onPlayHere: () => { loadUrl(url, i); },
            onFavoriteChange: paint
          });
          return;
        }
        deckLinkMenuOpen({
          x, y, url,
          label: String(bestTitle || deckWebsiteLabel(url)).trim(),
          source: 'website',
          extraItems,
          onOpenHere: () => { w.loadURL(url).catch(() => {}); },
          onPlayHere: () => { loadUrl(url, i); },
          showFavorite: true,
          onFavoriteChange: paint
        });
      }
    };
    w.addEventListener('did-start-loading', () => { loading = true; paint(); });
    w.addEventListener('did-stop-loading', () => { loading = false; pendingUrl = ''; paint(); });
    w.addEventListener('dom-ready', () => {
      ready=true;
      try {
        const i = deckWebSlotOfEl(w);
        if (i >= 0) {
          w.setAudioMuted(!!effectiveMuted(i));
          const initVol = (typeof slots[i]?.volume === 'number' && isFinite(slots[i].volume)) ? Math.max(0, Math.min(100, slots[i].volume)) : 100;
          try { if (typeof w.send === 'function') w.send('deck-website-volume', { volume: effectiveMuted(i) ? 0 : (initVol / 100) }); } catch (_) {}
          const savedZoom = Number(slots[i]?.zoom);
          if (Number.isFinite(savedZoom) && savedZoom >= 0.5 && savedZoom <= 3 && Math.abs(savedZoom - 1) > 0.001) {
            w.setZoomFactor(savedZoom);
            root.querySelector('[data-web-action="more"]').title = 'Zoom ' + Math.round(savedZoom * 100) + '% · queue, another slot and more';
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:221', e); }
      if (!restoreSent) {
        restoreSent = true;
        const curU = current();
        const savedForms = websiteLiveForms.get(curU);
        if (curU === parsed.page && (Number.isFinite(restore.y) || (savedForms && savedForms.length))) {
          try { w.send('deck-website-restore', { x: restore.x || 0, y: restore.y || 0, forms: savedForms || [] }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:222', e); }
        }
      }
      paint();
    });
    const seedMediaMeta = (targetUrl, meta, fallbackTitle) => {
      try {
        const parsedLink = typeof parseUrl === 'function' ? parseUrl(targetUrl) : null;
        if (!meta || !parsedLink) return;
        const bestTitle = String(meta.title || fallbackTitle || '').trim();
        if (meta.channel && (parsedLink.kind === 'twitch-vod' || parsedLink.kind === 'twitch-clip' || parsedLink.kind === 'kick-vod' || parsedLink.kind === 'kick-clip') && parsedLink.video && typeof deckVodChannel === 'object' && !deckVodChannel[parsedLink.video]) {
          let slug = '';
          if (meta.channelUrl) {
            try { slug = new URL(meta.channelUrl).pathname.split('/').filter(Boolean)[0] || ''; } catch (_) {}
          }
          deckVodChannel[parsedLink.video] = slug || meta.channel;
        }
        if (typeof deckVinfoSet === 'function' && (parsedLink.kind === 'youtube' || parsedLink.kind === 'twitch-vod' || parsedLink.kind === 'twitch-clip' || parsedLink.kind === 'kick-vod' || parsedLink.kind === 'kick-clip')) {
          const existing = typeof deckVinfoGet === 'function' ? (deckVinfoGet(targetUrl) || {}) : {};
          const patch = {};
          if (bestTitle && !existing.title) patch.title = bestTitle;
          if (meta.channel && !existing.channel) patch.channel = meta.channel;
          if (meta.channelUrl && !existing.channelId) {
            const cm = meta.channelUrl.match(/\/channel\/(UC[A-Za-z0-9_-]{20,})/);
            if (cm) patch.channelId = cm[1];
          }
          if (Object.keys(patch).length) deckVinfoSet(targetUrl, patch);
        }
      } catch (_e) { deckDebugCatch('187-website-slot', _e); }
    };
    w.addEventListener('ipc-message', e => {
      if (e.channel === 'deck-website-ctx-meta' && e.args?.[0]?.url) { w._wbLastCtxMeta = e.args[0]; return; }
      if (e.channel === 'deck-website-video-ctx' && e.args?.[0]?.url) {
        const d = e.args[0];
        const i = deckWebSlotOfEl(w);
        const url = deckWebsiteNorm(d.url) || String(d.url || '');
        if (!url) return;
        const r = w.getBoundingClientRect();
        let zoom = 1;
        try { const z = Number(slots[i]?.zoom); if (Number.isFinite(z) && z > 0) zoom = z; } catch (_) {}
        const x = Math.round(r.left + (+d.clientX || 0) * zoom);
        const y = Math.round(r.top + (+d.clientY || 0) * zoom);
        seedMediaMeta(url, d, d.title);
        const extraItems = [
          { icon: d.paused ? 'play' : 'pause', label: d.paused ? 'Play video' : 'Pause video', run: () => { try { w.send('deck-website-video-act', { action: 'play-pause' }); } catch (_) {} } },
          { icon: 'sync', label: d.loop ? 'Loop video ✓' : 'Loop video', run: () => { try { w.send('deck-website-video-act', { action: 'loop' }); } catch (_) {} } }
        ];
        if (d.currentTime > 0) {
          extraItems.push({
            icon: 'copy',
            label: 'Copy video URL at current time',
            run: () => {
              try {
                const u = new URL(url);
                if (/(?:^|\.)youtube\.com$/i.test(u.hostname)) u.searchParams.set('t', d.currentTime + 's');
                else if (/(?:^|\.)twitch\.tv$/i.test(u.hostname)) u.searchParams.set('t', d.currentTime + 's');
                navigator.clipboard.writeText(u.href).catch(() => {});
                if (typeof deckToast === 'function') deckToast('Copied video URL at ' + fmtTime(d.currentTime), 'info');
              } catch (_) {}
            }
          });
        }
        if (d.srcUrl && d.srcUrl !== url) {
          extraItems.push({ icon: 'copy', label: 'Copy direct video source URL', run: () => { try { navigator.clipboard.writeText(d.srcUrl).catch(() => {}); } catch (_) {} } });
        }
        if (typeof deckIdentifySong === 'function') {
          extraItems.push({ icon: 'songId', label: 'Identify song…', run: () => deckIdentifySong(i) });
        }
        const parsedLink = typeof parseUrl === 'function' ? parseUrl(url) : null;
        const isKickClip = /^https?:\/\/(?:www\.)?kick\.com\/[^/?#]+\/clips?\/[^/?#]+/i.test(url);
        const isMediaLink = isKickClip || !!(parsedLink && /^(youtube|youtube-channel|twitch|twitch-vod|twitch-clip|kick|kick-vod|kick-clip)$/.test(parsedLink.kind || ''));
        const bestTitle = String(d.title || deckWebsitePage(url).title || '').trim();
        if (isMediaLink && typeof deckCtxOpen === 'function') {
          deckCtxOpen(x, y, {
            url,
            title: bestTitle || undefined,
            fromWebsite: true,
            extraItems,
            onOpenHere: () => { w.loadURL(url).catch(() => {}); },
            onPlayHere: () => { loadUrl(url, i); },
            onFavoriteChange: paint
          });
        } else if (typeof deckLinkMenuOpen === 'function') {
          deckLinkMenuOpen({
            x, y, url,
            label: String(bestTitle || deckWebsiteLabel(url)).trim(),
            source: 'website',
            extraItems,
            onOpenHere: () => { w.loadURL(url).catch(() => {}); },
            onPlayHere: () => { loadUrl(url, i); },
            showFavorite: true,
            onFavoriteChange: paint
          });
        }
        return;
      }
      if (e.channel === 'deck-website-drag' && e.args?.[0]) {
        const d = e.args[0];
        clearTimeout(w._wbDragArmTimer);
        if (d.active && d.url) {
          seedMediaMeta(d.url, d, d.title);
          window.__deckWebDrag = { url: d.url, title: d.title || '', channel: d.channel || '', channelUrl: d.channelUrl || '', ts: Date.now() };
          // Arm drop-catchers right after Chromium enters its OS drag loop so
          // all stream slots, Media Library, Media Queue, and empty grid accept drops.
          w._wbDragArmTimer = setTimeout(() => {
            if (window.__deckWebDrag && window.__deckWebDrag.url === d.url) {
              document.body.classList.add('deck-dragging');
            }
          }, 50);
        } else {
          window.__deckWebDrag = null;
          document.body.classList.remove('deck-dragging');
          document.querySelectorAll('.drop-catcher.drag-over').forEach(c => c.classList.remove('drag-over'));
        }
        return;
      }
      if (e.channel === 'deck-website-video-progress' && e.args?.[0]) {
        try {
          const d = e.args[0];
          const rawUrl = deckWebsiteNorm(d.url) || current();
          const t = Math.floor(Number(d.t) || 0);
          const dur = Math.floor(Number(d.dur) || 0);
          if (rawUrl && dur >= 15 && t >= 2 && typeof setResume === 'function') {
            const parsedMedia = __parseWebsite(rawUrl);
            const lbl = String(d.title || '').replace(/\s*-\s*YouTube$/i, '').trim() || deckWebsiteLabel(rawUrl);
            setResume(rawUrl, t, lbl, dur, parsedMedia);
            const idx = deckWebSlotOfEl(w);
            if (idx >= 0 && slots[idx]) {
              slots[idx]._resumeSavedT = t;
              slots[idx]._resumeSavedDur = dur;
            }
          }
        } catch (_) {}
        return;
      }
      if (e.channel === 'deck-website-auxclick' && e.args?.[0]?.url) { deckOpenInNewSlot(e.args[0].url); return; }
      if (e.channel === 'deck-website-key' && e.args?.[0]?.key === 'f') {
        const idx = deckWebSlotOfEl(w);
        const fr = idx >= 0 ? frames[idx] : null;
        if (fr) {
          if (document.fullscreenElement === fr) document.exitFullscreen().catch(() => {});
          else if (fr.requestFullscreen) fr.requestFullscreen().catch(() => {});
        }
        return;
      }
      if (e.channel !== 'deck-website-state' || !e.args?.[0]) return;
      const state = e.args[0]; const normU = deckWebsiteNorm(state.url); if (normU !== current()) return;
      if (Array.isArray(state.forms) && state.forms.length) { websiteLiveForms.delete(normU); websiteLiveForms.set(normU, state.forms); while (websiteLiveForms.size > 20) websiteLiveForms.delete(websiteLiveForms.keys().next().value); }
      else if (restoreSent && Array.isArray(state.forms)) websiteLiveForms.delete(normU);
      const challenge = !!state.challenge;
      if (challenge) announce('This site requires browser verification. Complete the check below. If it fails, try a verification window or your browser.', true);
      else if (!notice.dataset.failed) announce('', false);
      deckWebsiteRemember(w, { title: challenge ? undefined : state.title, channel: challenge ? undefined : state.channel, scroll: state });
    });
    let lastResumeUrlSent = '';
    const sendVideoResumeFor = (targetUrl) => {
      try {
        const u = deckWebsiteNorm(targetUrl) || current();
        if (!u || u === lastResumeUrlSent || typeof getResume !== 'function') return;
        const parsedMedia = __parseWebsite(u);
        const rs = getResume(u, parsedMedia);
        if (!rs || !Number.isFinite(rs.t) || rs.t < 5) return;
        if (rs.dur && rs.dur > 0 && (rs.t / rs.dur) >= 0.95) return;
        lastResumeUrlSent = u;
        setTimeout(() => {
          try { if (w.isConnected) w.send('deck-website-video-resume', { url: u, t: Math.floor(rs.t) }); } catch (_) {}
        }, 400);
      } catch (_) {}
    };
    const navigate = e => {
      if (e.url && !deckWebsiteNorm(e.url)) return;
      pendingUrl = ''; notice.dataset.failed = ''; announce('', false);
      if (e.type === 'did-navigate' && !find.hidden) { clearTimeout(findTimer); findGeneration++; findOrdinal = 0; findText = ''; find.hidden = true; find.querySelector('span').textContent = ''; try { w.stopFindInPage('clearSelection'); } catch (_e) {} }
      deckWebsiteRemember(w, { visit: true, url: e.url }); paint();
      sendVideoResumeFor(e.url);
    };
    w.addEventListener('did-navigate', navigate); w.addEventListener('did-navigate-in-page', navigate);
    w.addEventListener('did-finish-load', () => sendVideoResumeFor(current()));
    w.addEventListener('page-title-updated', e => { if (!/just a moment|verify you are human|verification failed/i.test(e.title || '')) deckWebsiteRemember(w, { title: e.title }); paint(); });
    w.addEventListener('page-favicon-updated', e => {
      const icon = (e.favicons || []).find(src => /^https?:/i.test(src) || (/^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i.test(src) && src.length < 16384));
      if (icon) deckWebsiteRemember(w, { icon }); paint();
    });
    w.addEventListener('did-fail-load', e => {
      if (e.errorCode === -3 || e.isMainFrame === false) return;
      loading = false; pendingUrl = ''; notice.dataset.failed = '1';
      const desc = String(e.errorDescription || e.errorCode || '');
      const friendly = /ERR_CERT_|CERT_/i.test(desc) ? 'Security certificate error (' + desc + ').'
        : /ERR_NAME_NOT_RESOLVED/i.test(desc) ? 'Site address could not be found (DNS lookup failed).'
        : /ERR_INTERNET_DISCONNECTED/i.test(desc) ? 'No internet connection.'
        : /ERR_CONNECTION_REFUSED/i.test(desc) ? 'The site refused the connection.'
        : /ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT/i.test(desc) ? 'The site took too long to respond.'
        : 'Could not load this page (' + desc + ').';
      announce(friendly + ' Retry or open it in your browser.', false); paint();
    });
    w.addEventListener('render-process-gone', () => { loading = false; notice.dataset.failed = '1'; announce('This page stopped unexpectedly. Retry or open it in your browser.', false); paint(); });
    paint(); return root;
  }
  const __buildWebsite = buildIframe;
  buildIframe = function(parsed, muted) { return parsed?.kind === 'website' ? deckWebsiteBuild(parsed, muted) : __buildWebsite.apply(this, arguments); };
  const __chromeWebsite = updateSlotChrome;
  updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return;
    const result = __chromeWebsite.apply(this, arguments);
    frames.forEach((frame, i) => {
      const on = slots[i]?.parsed?.kind === 'website'; frame.classList.toggle('website-slot', on);if(frame.draggable!==!on)frame.draggable=!on;
      const handle = frame.querySelector('.slot-label');if(handle&&!handle.draggable)handle.draggable=true;
      if (on) frame.querySelector('.pb-wheel')?.remove();
    });
    return result;
  };
  try {
    window.deck?.onWebsiteEvent(data => {
      if (data && data.action === 'http-auth' && data.reqId) {
        const host = String(data.host || 'site');
        const realm = data.realm ? (' (' + data.realm + ')') : '';
        (async () => {
          try {
            const raw = await askText('Sign in to ' + host, '', 'Enter username:password for ' + host + realm);
            if (!raw) { window.deck.websiteAuthReply(data.reqId, null); return; }
            const idx = raw.indexOf(':');
            const username = idx >= 0 ? raw.slice(0, idx) : raw;
            const password = idx >= 0 ? raw.slice(idx + 1) : '';
            window.deck.websiteAuthReply(data.reqId, { username, password });
          } catch (_) { window.deck.websiteAuthReply(data.reqId, null); }
        })();
        return;
      }
      const w = Array.from(document.querySelectorAll('webview[data-website]')).find(el => { try { return el.getWebContentsId() === data.guestId; } catch (e) { return false; } });
      if (w) { w._wbAction(data); return; }
      // Fallback for detached popup windows whose guestId isn't an in-slot webview (ID 19).
      const url = deckWebsiteNorm(data && data.url);
      if (!url) return;
      const lbl = deckWebsitePage(url).title || deckWebsiteLabel(url);
      if (data.action === 'empty-slot') deckOpenInEmptySlot(url);
      else if (data.action === 'new-slot') deckOpenInNewSlot(url, { forceNew: true });
      else if (data.action === 'queue') {
        if (window.DeckPlayQueue && typeof window.DeckPlayQueue.add === 'function') window.DeckPlayQueue.add(url, lbl);
        else deckQueueReport([deckQueueAddItem(url, lbl)], 'website');
      }
      else if (data.action === 'library') deckQueueReport([deckQueueAddItem(url, lbl)], 'website');
      else if (data.action === 'favorite') {
        if (!favorites.some(f => deckWebsiteNorm(f.url) === url)) toggleFavorite({ url, label: lbl, kind: 'website', openAs: 'website' });
      }
      else if (data.action === 'copy') navigator.clipboard.writeText(url).catch(() => {});
      else if (data.action === 'external') window.deck?.openExternal(url);
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:255', e); }
  document.addEventListener('error', e => {
    const img = e.target; if (!img?.matches?.('img[data-website-icon]')) return;
    websiteBadIcons.add(img.getAttribute('src'));
    const replacement = document.createElement('span'); replacement.innerHTML = deckWebsiteIcon(img.dataset.websiteIcon, img.className, parseInt(img.style.height, 10) || 16); img.replaceWith(replacement.firstElementChild);
  }, true);
  // Shared helpers give every existing surface the same site icon.
  const __siteKeyWebsite = deckSiteKey, __siteSrcWebsite = deckSiteIconSrc, __siteIconWebsite = deckSiteIcon, __avWebsite = deckAvatarTag, __recentWebsite = deckRecentMark, __platWebsite = deckPlatOf;
  deckSiteKey = function(url, kind) { return deckWebsiteIs(url, kind) ? 'website' : __siteKeyWebsite.apply(this, arguments); };
  deckSiteIconSrc = function(url, kind) { return deckWebsiteIs(url, kind) ? deckWebsiteIconSrc(url) : __siteSrcWebsite.apply(this, arguments); };
  deckSiteIcon = function(url, kind, cls) { return deckWebsiteIs(url, kind) ? deckWebsiteIcon(url, cls) : __siteIconWebsite.apply(this, arguments); };
  deckAvatarTag = function(url, size) { return deckWebsiteIs(url) ? deckWebsiteIcon(url, 'deck-av', size || 16) : __avWebsite.apply(this, arguments); };
  deckRecentMark = function(url, kind) { return deckWebsiteIs(url, kind) ? { key: 'website', html: deckWebsiteIcon(url, 'dk-plat dk-site-mark') } : __recentWebsite.apply(this, arguments); };
  deckPlatOf = function(url) { return deckWebsiteIs(url) ? 'website' : __platWebsite.apply(this, arguments); };
  try { PLATFORM_TITLE.website = 'Websites'; PLATFORM_ICON.website = PLATFORM_ICON.other; } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:269', e); }
  const __kindWebsite = kindColor;
  kindColor = function(kind) { return kind === 'website' ? '#6bbca0' : __kindWebsite.apply(this, arguments); };
  const __thumbWebsite = deckTipThumb, __homeWebsite = homeCard;
  deckTipThumb = function(url) { return deckWebsiteIs(url) ? deckWebsiteIconSrc(url) : __thumbWebsite.apply(this, arguments); };
  homeCard = function(item) { const html = __homeWebsite.apply(this, arguments); return deckWebsiteIs(item?.url) ? html.replace('class="dk-home-card"', 'class="dk-home-card website-card"') : html; };
  function deckWebsiteSubmitLabel() {
    const button = form.querySelector('button[type="submit"]');
    if (!button) return;
    const website = deckWebsiteIs(input.value.trim());
    button.textContent = website ? 'Open' : 'Play';
    button.title = website ? 'Open this website in the selected slot' : 'Play in the selected slot';
  }
  input.addEventListener('input', deckWebsiteSubmitLabel);
  function deckWebsitePrompt() {
    const p = askText('Open a website', '', 'Website address — Ctrl+Enter appends .com');
    setTimeout(() => {
      const inp = document.querySelector('#askModal input[type="text"], .ask-modal input[type="text"], #askInput');
      if (inp && !inp._deckWebCtrlEnter) {
        inp._deckWebCtrlEnter = true;
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
            e.preventDefault(); e.stopPropagation();
            const completed = deckWebsiteAddress(inp.value, { completeDotCom: true });
            if (completed) inp.value = completed;
            inp.closest('form')?.requestSubmit?.() || document.getElementById('askOk')?.click();
          }
        }, true);
      }
    }, 0);
    return p.then(raw => { const url = deckWebsiteAddress(raw); if (url) return deckWebsiteOpen(url, activeSlot); });
  }
  const __popupWebsite = openSlotPopup;
  openSlotPopup = function(i) {
    const result = __popupWebsite.apply(this, arguments);
    if (slots[i]?.parsed?.kind === 'website' && slotPopupEl) {
      slotPopupEl.querySelectorAll('[data-k="quality"],[data-k="speed"],[data-k="cc"],[data-k="autoNext"]').forEach(opts => { const row = opts.closest('.slot-popup-row'); if (!row) return; let next = row.nextElementSibling; while (next?.classList.contains('slot-popup-note')) { const old = next; next = next.nextElementSibling; old.remove(); } row.remove(); });
    }
    return result;
  };
  const __historyWebsite = deckHistItems;
  deckHistItems = function() {
    const list = __historyWebsite.apply(this, arguments), seen = new Set(list.map(x => x.url));
    for (const entry of Object.values(websiteData.pages)) {
      if (!entry?.url || entry.url === 'about:blank' || seen.has(entry.url)) continue;
      const ctx = deckWebsitePageContext(entry.url, entry);
      let thumb = ctx.thumb || '';
      if (!thumb) {
        try {
          const p = __parseWebsite(entry.url);
          if (p && p.kind === 'youtube' && p.id) thumb = 'https://i.ytimg.com/vi/' + encodeURIComponent(p.id) + '/mqdefault.jpg';
        } catch (_e) { deckDebugCatch('187-website-slot', _e); }
      }
      list.push({
        url: entry.url,
        title: ctx.title,
        kind: 'website',
        plat: 'website',
        channel: ctx.channel,
        displayUrl: ctx.displayUrl,
        first: entry.first,
        last: entry.last,
        dur: 0,
        max: 0,
        done: false,
        pct: null,
        live: false,
        thumb: thumb || deckWebsiteIconSrc(entry.url)
      });
    }
    return list;
  };
  const __eraseWebsite = deckWatchErase, __clearWebsite = deckWatchClearAll;
  deckWatchErase = function(urls) { let removed = 0; for (const url of Array.isArray(urls) ? urls : [urls]) if (websiteData.pages[url]) { delete websiteData.pages[url]; removed++; } if (removed) deckWebsiteSave(); return removed + __eraseWebsite.apply(this, arguments); };
  deckWatchClearAll = function() { websiteData.pages = {}; deckWebsiteSave(); return __clearWebsite.apply(this, arguments); };
  const __privateWebsite = lfPrivateScrub;
  lfPrivateScrub = function(raw) {
    const url = deckWebsiteNorm(raw), mode = websiteData.modes[url]?.mode;
    if (mode) websiteVolatileModes.set(url, mode);
    delete websiteData.pages[url]; delete websiteData.modes[url]; deckWebsiteSave();
    if (typeof deckParseUrlInvalidate === 'function') deckParseUrlInvalidate();
    return __privateWebsite.apply(this, arguments);
  };
  window.addEventListener('storage', e => { if (e.key !== WEBSITE_KEY) return; try { const d = JSON.parse(e.newValue || '{}'); for (const key of ['pages', 'sites', 'modes']) if (d[key] && typeof d[key] === 'object') websiteData[key] = d[key]; deckWebsitePaint(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:308', err); } });
  try {
    deckPaletteExtra.push({ label: 'Open website in slot…', run: deckWebsitePrompt, hay: 'open website browser page slot surf url link liquipedia wiki' });
    const menu = document.getElementById('moreMenu');
    if (menu && !document.getElementById('websiteOpenBtn')) { const b = document.createElement('button'); b.type = 'button'; b.id = 'websiteOpenBtn'; b.setAttribute('data-dm', '1'); b.textContent = 'Open website in slot…'; b.addEventListener('click', deckWebsitePrompt); menu.appendChild(b); }
    input.placeholder = 'Paste a video, channel or website link…'; input.setAttribute('aria-label', 'Media link, website address or command');
    deckWebsiteSubmitLabel();
    Object.assign(window.__deck25, {
      websiteOpen: (url, i) => deckWebsiteOpen(url, i),
      websiteVideo: (url, i) => deckWebsiteVideo(url, i),
      websitePage: url => Object.assign({}, deckWebsitePage(url)),
      openInNewSlot: (url, opts) => deckOpenInNewSlot(url, opts),
      openInEmptySlot: (url, opts) => deckOpenInEmptySlot(url, opts),
      linkMenuOpen: opts => deckLinkMenuOpen(opts),
      linkMenuClose: () => deckLinkMenuClose()
    });
    updateSlotPicker();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('187-website-slot:317', e); }
