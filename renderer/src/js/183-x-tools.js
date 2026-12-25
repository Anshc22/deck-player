  // Browser essentials for the X panel, without replacing X's account actions.
  const XF_TOOLS = { findGuest: null, findRequest: 0, findTimer: null };
  const XF_DESTINATIONS = {
    home: ['Home', '/home'], explore: ['Explore', '/explore'], notifications: ['Notifications', '/notifications'],
    mentions: ['Mentions', '/notifications/mentions'], bookmarks: ['Bookmarks', '/i/bookmarks'],
    messages: ['Messages', '/messages'], profile: ['My profile', ''], lists: ['Lists', '/i/lists'],
    communities: ['Communities', '/i/communities'], compose: ['Write a post', '/compose/post'], settings: ['X settings', '/settings/account']
  };
  function xfToolsMarkup() {
    return '<div class="xf-tools-drawer" hidden>' +
      '<div class="xf-destinations"><select data-xf-destination aria-label="Go to X section"><option value="">Go to…</option>' +
      Object.entries(XF_DESTINATIONS).map(([key, entry]) => '<option value="' + key + '">' + entry[0] + '</option>').join('') +
      '</select><button type="button" class="xf-btn" data-xf="saved" aria-expanded="false">Saved pages</button>' +
      '<button type="button" class="xf-btn" data-xf="find">Find</button></div>' +
      '<form class="xf-search" role="search" aria-label="Search X"><input data-xf-query aria-label="Search X, open @profile or paste an X link" placeholder="Search X, @profile or X link" maxlength="2000">' +
      '<select data-xf-filter aria-label="X search filter"><option value="live">Latest</option><option value="top">Top</option><option value="user">People</option><option value="image">Photos</option><option value="video">Videos</option></select><button type="submit" class="xf-btn">Go</button></form>' +
      '<div class="xf-saved" hidden><div><select data-xf-shortcuts aria-label="Saved X pages"><option value="">No saved pages</option></select>' +
      '<button type="button" class="xf-btn" data-xf="save-page">Save current</button><button type="button" class="xf-btn" data-xf="remove-page">Remove</button></div>' +
      '<small>Shortcuts saved in Deck. X bookmarks are in Go to.</small></div>' +
      '</div>' +
      '<form class="xf-find" hidden role="search" aria-label="Find in loaded X page"><input data-xf-find-text aria-label="Find text in loaded posts" placeholder="Find in loaded posts">' +
      '<span data-xf-find-result role="status"></span><button type="button" class="xf-btn" data-xf="find-prev" aria-label="Previous match">Previous</button><button type="submit" class="xf-btn">Next</button><button type="button" class="xf-btn" data-xf="find-close">Close find</button></form>' +
      '<div class="xf-feedback" hidden role="status"><span></span><button type="button" class="xf-btn" data-xf="retry">Retry</button></div>';
  }
  function xfFeedback(text, retry = false) {
    const row = XFD.host?.querySelector('.xf-feedback');
    if (!row) return;
    row.hidden = !text;
    row.querySelector('span').textContent = text;
    row.querySelector('button').hidden = !retry;
  }
  function xfCanonicalUrl(raw) {
    try {
      const url = new URL(String(raw || '').trim());
      if (!/^https?:$/.test(url.protocol) || !/^(?:www\.|m\.|mobile\.)?(x|twitter)\.com$/i.test(url.hostname) || url.username || url.password || url.port) return '';
      url.protocol = 'https:'; url.hostname = 'x.com';
      for (const key of ['s', 't', 'ref_src', 'ref_url']) url.searchParams.delete(key);
      return url.href;
    } catch (_) { return ''; }
  }
  async function xfNavigate(raw) {
    const url = xfCanonicalUrl(raw);
    if (!url) { xfFeedback('Enter an X link, @profile or search terms.'); return false; }
    const wv = XFD.wv?.isConnected ? XFD.wv : xfLoad();
    if (!wv) return false;
    XFD.restore = null; XFD.restoring = false; XFD.viewEpoch = (XFD.viewEpoch || 0) + 1;
    wv._xfPicked = true;
    xfFindClose(false); xfFeedback('Loading X…');
    try { await wv.loadURL(url); return true; }
    catch (_) { if (XFD.wv === wv) xfFeedback('X could not load this page. Check your connection and retry.', true); return false; }
  }
  async function xfDestination(key) {
    const entry = XF_DESTINATIONS[key];
    if (!entry) return;
    const source = XFD.wv, epoch = XFD.viewEpoch;
    let path = entry[1];
    if (['profile', 'lists', 'messages', 'communities', 'compose'].includes(key) && XFD.wv?.isConnected) {
      const selectors = { profile: '[data-testid="AppTabBar_Profile_Link"],[data-testid="DashButton_ProfileIcon_Link"]', lists: 'a[href$="/lists"]', messages: 'a[data-testid="AppTabBar_DirectMessage_Link"],a[href="/messages"],a[href="/i/chat"]', communities: 'a[href$="/communities"]', compose: 'a[data-testid="SideNav_NewTweet_Button"],a[href="/compose/post"],a[href="/compose/tweet"]' };
      try {
        const link = await XFD.wv.executeJavaScript('document.querySelector(' + JSON.stringify(selectors[key]) + ')?.href || ""');
        if (xfCanonicalUrl(link)) path = link;
      } catch (_e) { deckDebugCatch('183-x-tools', _e); }
    }
    if (XFD.wv !== source || XFD.viewEpoch !== epoch) return;
    if (!path) { xfFeedback('Your profile link is not available yet. Sign in, or enter your @username above.'); return; }
    await xfNavigate(path.startsWith('https:') ? path : 'https://x.com' + path);
  }
  function xfSearch() {
    const text = XFD.host.querySelector('[data-xf-query]').value.trim();
    if (!text) { XFD.host.querySelector('[data-xf-query]').focus(); return; }
    if (/^@[A-Za-z0-9_]{1,15}$/.test(text)) return xfNavigate('https://x.com/' + text.slice(1));
    if (/^(?:https?:\/\/)?(?:www\.|m\.|mobile\.)?(?:x|twitter)\.com(?:[/?#]|$)/i.test(text)) return xfNavigate(/^https?:/i.test(text) ? text : 'https://' + text);
    if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^(?:from|to|filter|since|until|lang|url|list|has|is|min_faves|min_retweets|min_replies):/i.test(text)) { xfFeedback('Only X links open here. Enter search terms to search X.'); return; }
    const url = new URL('https://x.com/search');
    url.searchParams.set('q', text); url.searchParams.set('src', 'typed_query');
    const filter = XFD.host.querySelector('[data-xf-filter]').value;
    if (filter !== 'top') url.searchParams.set('f', filter);
    return xfNavigate(url.href);
  }
  function xfSavedPages() {
    try {
      const list = JSON.parse(xfGet('deck_xfeed_shortcuts_v1', '[]'));
      return Array.isArray(list) ? list.filter(p => p && xfCanonicalUrl(p.url)).slice(0, 60).map(p => ({ url: xfCanonicalUrl(p.url), title: String(p.title || p.url).slice(0, 120) })) : [];
    } catch (_) { return []; }
  }
  function xfSavedPaint(selected) {
    const list = XFD.host?.querySelector('[data-xf-shortcuts]');
    if (!list) return;
    const value = selected || list.value, pages = xfSavedPages();
    list.replaceChildren(new Option(pages.length ? 'Choose saved page…' : 'No saved pages', ''));
    pages.forEach(p => list.add(new Option(p.title, p.url)));
    if (pages.some(p => p.url === value)) list.value = value;
    XFD.host.querySelector('[data-xf="remove-page"]').disabled = !list.value;
  }
  async function xfSavePage() {
    const wv = XFD.wv;
    if (!wv?.isConnected) return;
    const url = xfCanonicalUrl(wv.getURL());
    if (!url) return;
    let title = url;
    try { title = await wv.executeJavaScript('document.title'); } catch (_e) { deckDebugCatch('183-x-tools', _e); }
    if (!wv.isConnected || XFD.wv !== wv || xfCanonicalUrl(wv.getURL()) !== url) return;
    const list = [{ url, title: String(title || url).slice(0, 120) }, ...xfSavedPages().filter(p => p.url !== url)].slice(0, 60);
    xfPut('deck_xfeed_shortcuts_v1', JSON.stringify(list)); xfSavedPaint(url); xfFeedback('Page saved in Deck.');
  }
  function xfZoom(value) {
    const zoom = Math.max(0.75, Math.min(2, Math.round(value * 10) / 10));
    xfPut('deck_xfeed_zoom', zoom);
    document.querySelectorAll('webview[data-xfeed]').forEach(wv => { try { wv.setZoomFactor(zoom); } catch (_e) { deckDebugCatch('183-x-tools', _e); } });
    xfFeedback('X text zoom: ' + Math.round(zoom * 100) + '%');
  }
  function xfZoomValue() { return Math.max(0.75, Math.min(2, Number(xfGet('deck_xfeed_zoom', '1')) || 1)); }
  function xfExpand(want) {
    const host = XFD.host;
    if (!host) return;
    host.classList.toggle('xf-expanded', !!want);
    if (want && host.classList.contains('in-slot-dock')) {
      for (const prop of ['position', 'left', 'top', 'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height', 'flex', 'margin', 'z-index']) host.style.removeProperty(prop);
    }
    const button = host.querySelector('[data-xf="expand"]');
    button.textContent = want ? 'Restore' : 'Expand';
    button.setAttribute('aria-pressed', String(!!want));
    try { XFD.wv?.send('deck-x-expanded', !!want); } catch (_e) { deckDebugCatch('183-x-tools', _e); }
    if (!want) { try { dockSchedule(); } catch (_e) { deckDebugCatch('183-x-tools', _e); } }
  }
  function xfFindClose(focus = true) {
    clearTimeout(XF_TOOLS.findTimer); XF_TOOLS.findRequest++;
    const wv = XF_TOOLS.findGuest;
    XF_TOOLS.findGuest = null;
    const bar = XFD.host?.querySelector('.xf-find');
    if (bar) { bar.hidden = true; bar.querySelector('[data-xf-find-result]').textContent = ''; }
    try { if (wv?.isConnected) { wv.stopFindInPage('clearSelection'); if (focus) wv.focus(); } } catch (_e) { deckDebugCatch('183-x-tools', _e); }
  }
  function xfFindShow() {
    if (!XFD.wv?.isConnected) xfLoad();
    XF_TOOLS.findGuest = XFD.wv;
    const bar = XFD.host.querySelector('.xf-find'); bar.hidden = false;
    bar.querySelector('input').focus(); bar.querySelector('input').select();
  }
  function xfFind(next = false, forward = true) {
    const wv = XF_TOOLS.findGuest, bar = XFD.host?.querySelector('.xf-find');
    if (!wv?.isConnected || !bar || bar.hidden) return;
    const text = bar.querySelector('input').value, request = ++XF_TOOLS.findRequest;
    clearTimeout(XF_TOOLS.findTimer);
    if (!text.trim()) { wv.stopFindInPage('clearSelection'); bar.querySelector('span').textContent = ''; return; }
    try { wv._xfFindRequestId = wv.findInPage(text, { findNext: next, forward }); }
    catch (_) { bar.querySelector('span').textContent = 'Search unavailable'; return; }
    // Keep feedback useful on Chromium versions that omit native result events.
    XF_TOOLS.findTimer = setTimeout(async () => {
      if (request !== XF_TOOLS.findRequest || bar.hidden || !wv.isConnected) return;
      try {
        const found = await wv.executeJavaScript('window.find(' + JSON.stringify(text) + ',false,' + !forward + ',true,false,true,false)');
        if (request === XF_TOOLS.findRequest && !bar.hidden) bar.querySelector('span').textContent = found ? 'Match found' : 'No matches';
      } catch (_e) { deckDebugCatch('183-x-tools', _e); }
    }, 350);
  }
  function xfToolsReady(wv, where) {
    try { wv.setZoomFactor(xfZoomValue()); wv.send('deck-x-context', where); wv.send('deck-x-expanded', where === 'panel' && XFD.host?.classList.contains('xf-expanded')); } catch (_e) { deckDebugCatch('183-x-tools', _e); }
  }
  function xfToolsWire(host) {
    host.querySelector('[data-xf-destination]').addEventListener('change', e => { const key = e.target.value; e.target.value = ''; xfDestination(key); });
    host.querySelector('.xf-search').addEventListener('submit', e => { e.preventDefault(); xfSearch(); });
    host.querySelector('[data-xf-filter]').addEventListener('change', e => xfPut('deck_xfeed_search_filter', e.target.value));
    const filter = xfGet('deck_xfeed_search_filter', 'live');
    if (['live', 'top', 'user', 'image', 'video'].includes(filter)) host.querySelector('[data-xf-filter]').value = filter;
    host.querySelector('[data-xf-shortcuts]').addEventListener('change', e => { xfSavedPaint(e.target.value); if (e.target.value) xfNavigate(e.target.value); });
    host.querySelector('.xf-find').addEventListener('submit', e => { e.preventDefault(); xfFind(true); });
    host.querySelector('[data-xf-find-text]').addEventListener('input', () => xfFind());
    host.querySelector('.xf-find').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); xfFindClose(); } else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); xfFind(true, false); } });
    xfSavedPaint();
  }
  function xfToolsAction(what) {
    if (what === 'tools-toggle') {
      const drawer = XFD.host && XFD.host.querySelector('.xf-tools-drawer');
      const btn = XFD.host && XFD.host.querySelector('[data-xf="tools-toggle"]');
      if (drawer) {
        drawer.hidden = !drawer.hidden;
        if (btn) { btn.classList.toggle('on', !drawer.hidden); btn.setAttribute('aria-expanded', String(!drawer.hidden)); }
        if (!drawer.hidden) { const inp = drawer.querySelector('[data-xf-query]'); if (inp) inp.focus(); }
      }
      return true;
    }
    if (what === 'expand') xfExpand(!XFD.host.classList.contains('xf-expanded'));
    else if (what === 'collapse') xfExpand(false);
    else if (what === 'saved') { const bar = XFD.host.querySelector('.xf-saved'); bar.hidden = !bar.hidden; XFD.host.querySelector('[data-xf="saved"]').setAttribute('aria-expanded', String(!bar.hidden)); xfSavedPaint(); }
    else if (what === 'save-page') xfSavePage();
    else if (what === 'remove-page') { const value = XFD.host.querySelector('[data-xf-shortcuts]').value; xfPut('deck_xfeed_shortcuts_v1', JSON.stringify(xfSavedPages().filter(p => p.url !== value))); xfSavedPaint(); }
    else if (what === 'find') xfFindShow();
    else if (what === 'find-prev' || what === 'find-next') { if (XFD.host.querySelector('.xf-find').hidden) xfFindShow(); xfFind(true, what === 'find-next'); }
    else if (what === 'find-close') xfFindClose();
    else if (what === 'zoom-in') xfZoom(xfZoomValue() + 0.1);
    else if (what === 'zoom-out') xfZoom(xfZoomValue() - 0.1);
    else if (what === 'zoom-reset') xfZoom(1);
    else if (what === 'retry') { xfFeedback('Loading X…'); try { XFD.wv?.reload(); } catch (_e) { deckDebugCatch('183-x-tools', _e); } }
    else return false;
    return true;
  }
  async function xfOpenLinkedPage(url) {
    if (!/^https?:\/\//i.test(url)) return false;
    const free = xfFreeSlot();
    if (free >= 0) { await deckWebsiteOpen(url, free); return true; }
    deckWebsiteMode(url, 'website');
    return deckDropUrlToSlot(url, activeSlot);
  }
  window.addEventListener('storage', e => { if (e.key === 'deck_xfeed_shortcuts_v1') xfSavedPaint(); if (e.key === 'deck_xfeed_zoom') document.querySelectorAll('webview[data-xfeed]').forEach(w => { try { w.setZoomFactor(xfZoomValue()); } catch (_e) { deckDebugCatch('183-x-tools', _e); } }); });
  document.addEventListener('keydown', e => {
    if (!XFD.on || xfImageView || e.defaultPrevented || e.isComposing || document.querySelector('.modal-backdrop.open,.palette-backdrop.open')) return;
    if (e.key === 'Escape' && !e.target.closest?.('.xf-find') && XFD.host?.classList.contains('xf-expanded')) { e.preventDefault(); xfExpand(false); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && XFD.host?.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); xfFindShow(); }
  }, true);
