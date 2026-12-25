  // ——— Convenience pass ———
  //   • Escape never stops your streams (opt-in in Settings ▸ General)
  //   • URL box: clicking selects it all, so a paste replaces the old link;
  //     a channel name + Enter lists matching channels (↓ ↑ Enter plays)
  //   • Copied a stream link? A chip offers to play or queue it
  //   • Empty slots have one-click actions (paste, recent, who's live, find)
  //   • Chat filters sit behind a "Filters" button (shown when one is on)
  //   • Slot settings: quick speed buttons; rows that don't apply are hidden
  //   • The Media queue shrinks to a slim rail while empty (drop still works)
  const CV = { clipLast: '', clipTimer: 0 };
  function cvPref(key, def) { try { const v = localStorage.getItem(key); return v == null ? def : v === '1'; } catch (e) { return def; } }
  (function() {
    [['setEscStops', 'deck_esc_stops', false], ['setClipChip', 'deck_clip_chip', true], ['setQueueRail', 'deck_queue_rail', true]].forEach(([id, key, def]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.checked = cvPref(key, def);
      el.addEventListener('change', () => { try { localStorage.setItem(key, el.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:17', e); } if (key === 'deck_queue_rail') cvQueueRail(); });
    });
  })();
  function cvFirstEmptySlot() { for (let i = 0; i < layoutCount; i++) if (!slots[i]) return i; return -1; }
  function cvLabel(url) {
    try { const v = deckVinfoGet(url); if (v && v.title) return v.title; } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:22', e); }
    try { const p = parseUrl(url); if (p && p.label) return p.label; } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:23', e); }
    return String(url).replace(/^https?:\/\/(www\.)?/, '').slice(0, 60);
  }

  // ——— URL box ———
  (function() {
    let justFocused = false;
    input.addEventListener('focus', () => { justFocused = true; setTimeout(() => { try { if (document.activeElement === input && input.value) input.select(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:30', e); } }, 0); });
    // Keep the selection made on focus (the click's mouseup would clear it).
    input.addEventListener('mouseup', (e) => { if (justFocused) { justFocused = false; if (input.selectionStart === input.selectionEnd) { e.preventDefault(); input.select(); } } });
    input.addEventListener('blur', () => { justFocused = false; });
    // Enter on a name: find the channel instead of "Unsupported link".
    form.addEventListener('submit', async (e) => {
      const raw = String(input.value || '').trim();
      if (!raw || raw.charAt(0) === '/' || /^(https?:|www\.|[a-z]:\\|file:)/i.test(raw)) return;
      let p = null;
      try { p = parseUrl(raw); } catch (err) { if (typeof deckWarn === 'function') deckWarn('52-convenience:39', err); }
      if (p || !deckChannelQueryOk(raw)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      errorLine.textContent = 'Looking for channels named “' + raw + '”…';
      const list = await deckChannelSearchAll(raw);
      if (String(input.value || '').trim() !== raw) return;
      if (!list.length) { errorLine.textContent = 'No YouTube, Twitch or Kick channel matches “' + raw + '”.'; return; }
      try { input.focus(); showUrlSuggest(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('52-convenience:46', err); }
      // The channel rows arrive a moment later (and may re-render once
      // more): keep the first one highlighted until the user moves.
      const t0 = Date.now();
      let moved = false;
      const onKey = (ev) => { if (/^Arrow(Up|Down)$/.test(ev.key)) moved = true; };
      input.addEventListener('keydown', onKey);
      const iv = setInterval(() => {
        const row = urlSuggestEl && urlSuggestEl.querySelector('.us-chan');
        if (moved || String(input.value || '').trim() !== raw || Date.now() - t0 > 3000) {
          clearInterval(iv); input.removeEventListener('keydown', onKey); return;
        }
        if (row && !urlSuggestEl.querySelector('.us-row.on')) {
          urlSuggestAt = +row.dataset.i;
          urlSuggestEl.querySelectorAll('.us-row').forEach((r) => r.classList.toggle('on', r === row));
          errorLine.textContent = list.length + ' channel' + (list.length === 1 ? '' : 's') + ' found — Enter plays “' + list[0].label + '” (' + list[0].platform + '), ↓ ↑ to pick another.';
        }
      }, 80);
    }, true);
  })();

  // ——— A stream link you just copied ———
  let cvClipEl = null;
  function cvClipMenuClose() { if (cvClipEl && DU.menu && cvClipEl.contains(DU.menu.opener)) duMenuClose(); }
  function cvClipHide() { try { cvClipMenuClose(); if (cvClipEl) cvClipEl.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:69', e); } cvClipEl = null; clearTimeout(CV.clipTimer); }
  function cvClipOpenNewSlot(url, el) {
    if (cvClipEl !== el) return;
    if (layoutCount >= MAX_SLOTS) return;
    const nextSlot = layoutCount;
    cvClipHide();
    input.value = url;
    if (typeof ensureLayoutForSlot === 'function') ensureLayoutForSlot(nextSlot);
    setActiveSlot(nextSlot);
    loadUrl(url, nextSlot);
  }
  function cvClipPaint() {
    const b=cvClipEl?.querySelector('.dk-clip-play');if(!b)return;
    // Always offer the slot picker (busy slots get replaced).
    b.innerHTML=deckIcon('play')+(layoutCount>1?' Play in slot… ▾':' Play in slot 1'+(!slots[0]?' (empty)':''));
    if(layoutCount>1)b.setAttribute('aria-haspopup','menu');
    else {b.removeAttribute('aria-haspopup');b.removeAttribute('aria-expanded');}
    const nb=cvClipEl?.querySelector('.dk-clip-new');
    if(nb){
      const allBusy=cvFirstEmptySlot()<0&&layoutCount<MAX_SLOTS;
      nb.hidden=!allBusy;
      if(allBusy){
        nb.innerHTML=deckIcon('plus')+' Open in new slot';
        nb.title='Add Slot '+(layoutCount+1)+' and play copied link there';
      }
    }
  }
  function cvClipPlay(url, el) {
    if(cvClipEl!==el)return;
    const play=n=>{
      if(cvClipEl!==el)return;
      if(n>=layoutCount){cvClipPlay(url,el);return;}
      cvClipHide();input.value=url;setActiveSlot(n);loadUrl(url,n);
    };
    const preferred=cvFirstEmptySlot();
    if(layoutCount===1){play(0);return;}
    const anchor=el.querySelector('.dk-clip-play');
    if(DU.menu?.opener===anchor){duMenuClose();return;}
    const actions=[];
    for(let n=0;n<layoutCount;n++){
      const b=document.createElement('button');b.type='button';
      b.dataset.slot=n;
      b.textContent='Slot '+(n+1)+' · '+(slots[n]?'Replace '+(slots[n].customLabel||slotDisplayLabel(n)||'current stream'):'Empty');
      b.addEventListener('click',()=>play(n));actions.push(b);
    }
    if(preferred<0&&layoutCount<MAX_SLOTS){
      const nb=document.createElement('button');nb.type='button';
      nb.dataset.slot='new';
      nb.textContent='Open in new slot (Slot '+(layoutCount+1)+')';
      nb.addEventListener('click',()=>cvClipOpenNewSlot(url,el));actions.push(nb);
    }
    duMenuOpen(anchor,actions);
    const popup=DU.menu.el;popup.classList.add('clip-slot-menu');popup.setAttribute('role','menu');popup.setAttribute('aria-label','Play copied link in slot');
    popup.lastElementChild.remove();
    const options=[...popup.querySelectorAll('button')],focus=preferred>=0?preferred:activeSlot;
    options.forEach((b,n)=>{b.setAttribute('role','menuitem');b.tabIndex=n===focus?0:-1;});
    (options[focus]||options[0]).focus();
    popup.addEventListener('keydown',e=>{
      const at=options.indexOf(document.activeElement);
      const next=e.key==='Home'?0:e.key==='End'?options.length-1:e.key==='ArrowDown'?(at+1)%options.length:e.key==='ArrowUp'?(at+options.length-1)%options.length:-1;
      if(next>=0){e.preventDefault();e.stopPropagation();options.forEach((b,n)=>{b.tabIndex=n===next?0:-1;});options[next].focus();}
    });
  }
  deckHook('applyLayout','52-clipboard-slots',function(next,args){const r=next(args);cvClipMenuClose();cvClipPaint();return r;},{order:deckWrapperOrder()});
  window.addEventListener('resize',cvClipMenuClose);
  function cvClipShow(url) {
    cvClipHide();
    const el = document.createElement('div');
    el.className = 'dk-clip';
    el.setAttribute('role', 'status');
    el.innerHTML = deckIcon('copy') + '<span class="dk-clip-t">Copied: <b></b></span>' + deckPlatSvg(deckPlatOf(url)) +
      '<button type="button" class="dk-clip-play"></button>' +
      '<button type="button" class="dk-clip-new" hidden></button>' +
      '<button type="button" class="dk-clip-queue" title="Add to Media library or Media queue">' + deckIcon('queue') + ' Add…</button>' +
      '<button type="button" class="dk-clip-x" title="Dismiss">' + deckIcon('x') + '</button>';
    el.querySelector('b').textContent = cvLabel(url);
    el.querySelector('.dk-clip-play').addEventListener('click', e => { e.stopPropagation(); cvClipPlay(url,el); });
    el.querySelector('.dk-clip-new').addEventListener('click', e => { e.stopPropagation(); cvClipOpenNewSlot(url,el); });
    el.querySelector('.dk-clip-queue').addEventListener('click', e => {
      e.stopPropagation();
      clearTimeout(CV.clipTimer);
      CV.clipTimer = setTimeout(cvClipHide, 25000);
      if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(e.currentTarget, url, () => cvLabel(url));
      else { cvClipHide(); deckQueueReport([deckQueueAddItem(url)], '“' + cvLabel(url).slice(0, 50) + '”'); }
    });
    el.querySelector('.dk-clip-x').addEventListener('click', cvClipHide);
    form.insertAdjacentElement('beforebegin', el);
    cvClipEl = el;
    cvClipPaint();
    CV.clipTimer = setTimeout(cvClipHide, 25000);
    try { const f = deckVinfoFetch(url); if (f) f.then(() => { try { if (cvClipEl === el) el.querySelector('b').textContent = cvLabel(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:88', e); } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:88', e); }
  }
  async function cvClipCheck() {
    if (!cvPref('deck_clip_chip', true) || !document.hasFocus()) return;
    let t = '';
    try { t = String(await navigator.clipboard.readText() || '').trim(); } catch (e) { return; }
    if (!t || t === CV.clipLast || t.length > 400 || /\s/.test(t)) return;
    CV.clipLast = t;
    let p = null;
    try { p = parseUrl(t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:97', e); }
    if (!p || !/^https?:/i.test(t)) return;
    if (String(input.value || '').trim() === t) return;
    for (let i = 0; i < MAX_SLOTS; i++) { try { if (slots[i] && deckCanonUrl(slots[i].url) === deckCanonUrl(t)) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:100', e); } }
    cvClipShow(t);
  }
  // What was on the clipboard at launch is not "just copied".
  setTimeout(async () => { try { CV.clipLast = String(await navigator.clipboard.readText() || '').trim(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:104', e); } }, 600);
  window.addEventListener('focus', () => setTimeout(cvClipCheck, 150));
  document.addEventListener('copy', () => setTimeout(() => { CV.clipLast = ''; }, 0));

  // ——— Empty slots: inline URL bar + one-click actions ———
  emptyHtml = function(n) {
    const isClean = (!Array.isArray(ytQueue) || !ytQueue.length) && (!Array.isArray(favorites) || !favorites.length);
    const onboard = n === 0 && isClean
      ? '<div class="dk-onboard" data-onboard="1">' +
          '<button type="button" class="dk-onboard-btn" data-onboard-act="sync">' + deckIcon('sync') + '<span>Restore via Cloud Sync</span></button>' +
          '<button type="button" class="dk-onboard-btn" data-onboard-act="accounts">' + deckIcon('user') + '<span>Sign in to accounts</span></button>' +
          '<button type="button" class="dk-onboard-btn" data-onboard-act="folder">' + deckIcon('folder') + '<span>Add local folder</span></button>' +
        '</div>'
      : '';
    return '<div class="screen-empty dk-empty" data-slot="' + n + '"><p>Slot ' + (n + 1) + ' is empty</p>' +
      '<form class="dk-empty-url" data-slot="' + n + '" autocomplete="off">' +
        '<input type="text" class="dk-empty-input" placeholder="Paste YouTube/Twitch/Kick/web URL…" aria-label="Paste a video, channel or website link for Slot ' + (n + 1) + '" spellcheck="false">' +
        '<button type="submit" class="dk-empty-go" data-no-action-icon title="Open link in Slot ' + (n + 1) + '">Open</button>' +
      '</form>' +
      '<div class="dk-empty-acts">' +
        '<button type="button" data-act="website" data-slot="' + n + '" data-keep-action-label="" title="Open integrated browser" data-tip="Open integrated browser">' + deckIcon('globe') + '<span>Web</span></button>' +
        '<button type="button" data-act="paste" data-slot="' + n + '" data-keep-action-label="" title="Paste link from clipboard" data-tip="Paste link from clipboard">' + deckIcon('copy') + '<span>Paste</span></button>' +
        '<button type="button" data-act="recent" data-slot="' + n + '" data-keep-action-label="" title="Recent &amp; favorites" data-tip="Recent &amp; favorites">' + deckIcon('clock') + '<span>Recent</span></button>' +
        '<button type="button" data-act="live" data-slot="' + n + '" data-keep-action-label="" title="Browse live by category" data-tip="Browse live by category">' + deckIcon('live') + '<span>Live</span></button>' +
        '<button type="button" data-act="find" data-slot="' + n + '" data-keep-action-label="" title="Find a channel" data-tip="Find a channel">' + deckIcon('search') + '<span>Channels</span></button>' +
      '</div>' + onboard + '<p class="hint">…or drop a link, favorite or queue item here' + (() => {
        const scId = 'focus-slot-' + (n + 1);
        const k = typeof deckShortcutKey === 'function' ? deckShortcutKey(scId) : (n < 9 ? ('Alt+' + (n + 1)) : '');
        return '<span class="se-key" data-sc-wrap="' + scId + '"' + (k ? '' : ' hidden') + '>Focus slot <kbd data-sc-kbd="' + scId + '">' + (k ? k.replace(/\+/g, ' ') : '') + '</kbd></span>';
      })() + '</p></div>';
  };
  if (playersEl && !playersEl._dkOnboardBound) {
    playersEl._dkOnboardBound = true;
    playersEl.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-onboard-act]') : null;
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const act = b.getAttribute('data-onboard-act');
      if (act === 'sync' || act === 'accounts') {
        document.getElementById('settingsBtn')?.click();
        setTimeout(() => {
          const target = act === 'sync' ? /Backups/i : /Accounts/i;
          const nav = [...document.querySelectorAll('#settingsModal .set-nav-item')].find(el => target.test(el.textContent || ''));
          if (nav) nav.click();
        }, 120);
      } else if (act === 'folder') {
        if (window.__deck25 && typeof window.__deck25.msAddFolder === 'function') {
          window.__deck25.msAddFolder();
        } else {
          document.getElementById('fileInput')?.click();
        }
      }
    }, true);
  }
  if (playersEl && !playersEl._dkEmptyUrlBound) {
    playersEl._dkEmptyUrlBound = true;
    playersEl.addEventListener('submit', (e) => {
      const f = e.target && e.target.closest && e.target.closest('.dk-empty-url');
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      const inp = f.querySelector('.dk-empty-input');
      const val = String((inp && inp.value) || '').trim();
      if (!val) { if (inp) inp.focus(); return; }
      const n = Math.max(0, parseInt(f.getAttribute('data-slot') || '0', 10) || 0);
      const isUrlLike = /^(https?:\/\/|file:\/\/|[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$))/i.test(val) || (typeof parseUrl === 'function' && !!parseUrl(val));
      if (!isUrlLike) {
        if (inp) inp.focus();
        try { errorLine.textContent = 'Enter a valid YouTube, Twitch, Kick or website link for Slot ' + (n + 1) + '.'; } catch (_) {}
        return;
      }
      try { if (typeof setActiveSlot === 'function') setActiveSlot(n); } catch (_) {}
      try { if (typeof input !== 'undefined' && input) input.value = val; } catch (_) {}
      if (typeof loadUrl === 'function') loadUrl(val, n);
    }, true);
    playersEl.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('.dk-empty-url')) e.stopPropagation();
    }, true);
  }
  function cvRefreshEmpty() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      try { if (!slots[i] && screens[i] && screens[i].querySelector('.screen-empty') && !screens[i].querySelector('.dk-empty')) screens[i].innerHTML = emptyHtml(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:120', e); }
    }
  }
  cvRefreshEmpty();
  let cvEmptyRaf = 0;
  try {
    new MutationObserver((muts) => {
      let need = false;
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if ((n.classList.contains('screen-empty') && !n.classList.contains('dk-empty')) || (n.childElementCount > 0 && n.querySelector('.screen-empty:not(.dk-empty)'))) { need = true; break; }
        }
        if (need) break;
      }
      if (!need || cvEmptyRaf) return;
      cvEmptyRaf = requestAnimationFrame(() => { cvEmptyRaf = 0; cvRefreshEmpty(); });
    }).observe(playersEl, { childList: true, subtree: true });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:124', e); }
  function cvRecentMenu(slot, anchor) {
    try { deckCtxClose(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:126', e); }
    const items = [];
    const seen = {};
    (recent || []).forEach(r => { if (r && r.url && !seen[r.url]) { seen[r.url] = 1; items.push({ url: r.url, label: r.label, tag: 'Recent' }); } });
    (favorites || []).forEach(f => { if (f && f.url && !seen[f.url]) { seen[f.url] = 1; items.push({ url: f.url, label: f.label, tag: '★' }); } });
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu dk-empty-menu';
    m.innerHTML = '<div class="ctx-head">' + deckIcon('clock') + '<span>Play in slot ' + (slot + 1) + '</span></div>';
    if (!items.length) m.insertAdjacentHTML('beforeend', '<div class="ctx-item" style="cursor:default"><span>Nothing yet — play something and it shows here.</span></div>');
    items.slice(0, 14).forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctx-item';
      b.setAttribute('data-no-action-icon', '');
      let shown = '';
      try {
        shown = (typeof deckFriendlyLabel === 'function') ? deckFriendlyLabel(it.url, it.label || it.url) : String(it.label || it.url).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '');
      } catch (e) { shown = String(it.label || it.url).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, ''); }
      if (typeof deckCtxHeadFill === 'function') {
        deckCtxHeadFill(b, it.url, shown);
        if (!b.querySelector(':scope > .dk-avp, :scope > .dk-plat, :scope > .dk-site-mark, :scope > svg')) {
          b.insertAdjacentHTML('afterbegin', deckIcon('play'));
        }
      } else {
        b.innerHTML = (deckPlatSvg(deckPlatOf(it.url)) || deckIcon('play')) + '<span class="ctx-title"></span>';
        b.querySelector('.ctx-title').textContent = shown;
      }
      const em = document.createElement('em');
      em.textContent = it.tag;
      b.appendChild(em);
      b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); input.value = it.url; loadUrl(it.url, slot); });
      m.appendChild(b);
    });
    document.body.appendChild(m);
    m._openedAt = performance.now(); m._anchor = anchor;
    deckCtxEl = m;
    const r = anchor.getBoundingClientRect(), mr = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - mr.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - mr.height - 8)) + 'px';
  }
  document.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.dk-empty [data-act]') : null;
    const box = e.target && e.target.closest ? e.target.closest('.dk-empty') : null;
    if (!box) return;
    const slot = +box.dataset.slot;
    if (!b) {
      // The home shelf, inline URL form, and mini popular cards own their own
      // clicks: focusing the main link box here steals focus / scrolls away.
      if (e.target && e.target.closest && e.target.closest('.dk-home, .dk-empty-url, .du-mini-popular')) return;
      try { input.focus(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('52-convenience:empty-focus', err); }
      return;
    }
    try { setActiveSlot(slot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('52-convenience:157', err); }
    e.stopPropagation();
    const act = b.dataset.act;
    if (act === 'paste') {
      let t = '';
      try { t = String(await navigator.clipboard.readText() || '').trim(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('52-convenience:163', err); }
      let p = null;
      try { p = t && parseUrl(t); } catch (err) { if (typeof deckWarn === 'function') deckWarn('52-convenience:165', err); }
      if (p) { input.value = t; loadUrl(t, slot); }
      else { input.value = ''; input.focus(); errorLine.textContent = t ? 'The clipboard has no stream link — paste one into the box, or type a channel name.' : 'The clipboard is empty — copy a stream link first.'; }
    } else if (act === 'website') deckWebsiteBlank(slot);
    else if (act === 'recent') cvRecentMenu(slot, b);
    else if (act === 'live') { try { if (typeof catOpen === 'function') catOpen(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('52-convenience:169', err); } }
    else if (act === 'find') { input.value = ''; input.focus(); errorLine.textContent = 'Type a channel name (YouTube, Twitch, Kick) or paste a link — it plays in slot ' + (slot + 1) + '.'; }
  }, true);

  // ——— Chat filters behind a button ———
  (function() {
    const row = document.getElementById('chatFilterRow');
    const cs = document.getElementById('chatSearch');
    if (!row || !cs) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'chatFiltersBtn';
    btn.className = 'dk-filters-btn';
    btn.title = 'Chat filters: hide bots / spam / new chatters, mute or highlight words, ping';
    cs.insertAdjacentElement('afterend', btn);
    const active = () => {
      let n = 0;
      ['cfBots', 'cfEmote', 'cfNew'].forEach(id => { const el = document.getElementById(id); if (el && el.checked) n++; });
      ['cfMute', 'cfHi'].forEach(id => { const el = document.getElementById(id); if (el && el.value.trim()) n++; });
      return n;
    };
    const paint = () => {
      const open = document.body.classList.contains('chat-filters-open');
      const n = active();
      btn.innerHTML = deckIcon('eye') + '<span>Filters</span>' + (n ? '<em>' + n + '</em>' : '');
      btn.classList.toggle('on', open || n > 0);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    btn.addEventListener('click', () => {
      document.body.classList.toggle('chat-filters-open');
      try { localStorage.setItem('deck_chat_filters_open', document.body.classList.contains('chat-filters-open') ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:199', e); }
      paint();
    });
    if (localStorage.getItem('deck_chat_filters_open') === '1' || active()) document.body.classList.add('chat-filters-open');
    row.addEventListener('input', paint); row.addEventListener('change', paint);
    paint();
  })();

  // ——— Slot settings popup: quick speeds; hide what does not apply ———
  try {
    const __openSlotPopupCv = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __openSlotPopupCv.apply(this, arguments);
      try {
        const pop = slotPopupEl;
        const s = slots[i];
        if (!pop || !s || !s.parsed) return r;
        const k = s.parsed.kind;
        let live = k === 'twitch' || k === 'kick';
        try { if ((k === 'youtube' || k === 'youtube-channel') && deckYtSlotLive(s)) live = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:218', e); }
        const rowOf = (label) => [...pop.querySelectorAll('.slot-popup-row')].find(x => (x.firstElementChild && x.firstElementChild.textContent.trim()) === label);
        const spd = rowOf('Speed');
        if (spd && live) {
          spd.remove();
          pop.querySelectorAll('.slot-popup-note').forEach(n => { if (/Speed needs/.test(n.textContent)) n.remove(); });
        } else if (spd && !spd.querySelector('.dk-speeds')) {
          pop.querySelectorAll('.slot-popup-note').forEach(n => { if (/Speed needs/.test(n.textContent)) n.remove(); });
          const wrap = document.createElement('div');
          wrap.className = 'slot-popup-row dk-speeds-row';
          const stepVal = () => (typeof deckSpeedStep === 'function' ? deckSpeedStep() : 0.25);
          const stepLbl = String(Math.round(stepVal() * 100) / 100);
          wrap.innerHTML = '<span></span><span class="slot-popup-opts dk-speeds">' +
            '<button type="button" class="spd-step" data-spd-step="-1" title="Decrease speed by ' + stepLbl + '×" aria-label="Decrease speed by ' + stepLbl + '">−</button>' +
            [1, 1.25, 1.5, 1.75, 2].map(v => '<button type="button" data-spd="' + v + '">' + v + '×</button>').join('') +
            '<button type="button" class="spd-step" data-spd-step="1" title="Increase speed by ' + stepLbl + '×" aria-label="Increase speed by ' + stepLbl + '">+</button></span>';
          spd.insertAdjacentElement('afterend', wrap);
          const mark = () => { const cur = slotSpeed(i); wrap.querySelectorAll('button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.spd - cur) < 0.01)); };
          wrap.addEventListener('click', (e) => {
            const step = e.target.closest('button[data-spd-step]');
            const b = step || e.target.closest('button[data-spd]');
            if (!b || !slots[i]) return;
            const v = step
              ? Math.max(0, Math.min(3, Math.round((slotSpeed(i) + (+step.dataset.spdStep) * stepVal()) * 100) / 100))
              : +b.dataset.spd;
            slots[i].speed = v;
            applySlotSpeed(i);
            const sl = pop.querySelector('#slotSpeedSlider'), sv = pop.querySelector('#slotSpeedVal');
            if (sl) sl.value = String(v);
            if (sv) sv.textContent = v.toFixed(2) + '×';
            errorLine.textContent = 'Speed ' + v.toFixed(2) + '× on slot ' + (i + 1) + ' (remembered for this ' + (k === 'youtube' ? 'video' : /^local/.test((slots[i].parsed && slots[i].parsed.kind) || '') ? 'file' : 'VOD') + ').';
            mark();
          });
          const sl = pop.querySelector('#slotSpeedSlider');
          if (sl) sl.addEventListener('input', mark);
          mark();
        }
        const cc = rowOf('Captions');
        if (cc && !(k === 'youtube' || k === 'youtube-channel')) cc.remove();
        // Keep the popup inside the window after rows changed.
        const pr = pop.getBoundingClientRect();
        if (pr.bottom > innerHeight - 8) pop.style.top = Math.max(8, innerHeight - pr.height - 8) + 'px';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:252', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:255', e); }

  // ——— Media library: a slim rail while empty ———
  const qPanel = document.getElementById('queuePanel');
  if (qPanel && !qPanel.querySelector('.q-rail')) {
    const rail = document.createElement('button');
    rail.type = 'button';
    rail.className = 'q-rail';
    rail.title = 'Media Library (empty) — saved channels & videos; drop links here or click to open';
    rail.innerHTML = deckIcon('folder') + '<span>Media Library</span>';
    rail.addEventListener('click', () => { document.body.classList.add('queue-rail-open'); cvQueueRail(); });
    qPanel.insertBefore(rail, qPanel.firstChild);
  }
  function cvQueueRail() {
    if (document.body.classList.contains('queue-hover-open')) {
      document.body.classList.remove('queue-rail', 'queue-hidden');
      return;
    }
    const empty = !ytQueue.length;
    const on = cvPref('deck_queue_rail', true) && empty && !document.body.classList.contains('queue-rail-open') && !document.body.classList.contains('queue-menu-open') && !document.body.classList.contains('panelwin') &&
      !(qPanel && qPanel.classList.contains('in-slot-dock'));
    document.body.classList.toggle('queue-rail', on);
    if (!empty) document.body.classList.remove('queue-rail-open', 'queue-menu-open');
  }
  try {

    deckHook('renderQueue', '52-convenience-__renderQueueCv', function(next, args) { const __renderQueueCv = function() { return next(Array.from(arguments)); }; return (function() { const r = __renderQueueCv.apply(this, arguments); try { cvQueueRail(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:279', e); } return r; }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:280', e); }
  // Dragging anything over the window opens it as a full drop zone.
  let cvDragT = 0;
  document.addEventListener('dragenter', () => { document.body.classList.add('queue-drag'); clearTimeout(cvDragT); }, true);
  const cvDragEnd = () => { clearTimeout(cvDragT); cvDragT = setTimeout(() => document.body.classList.remove('queue-drag'), 250); };
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) cvDragEnd(); }, true);
  document.addEventListener('drop', cvDragEnd, true);
  document.addEventListener('dragend', cvDragEnd, true);
  // Leaving an opened, still-empty queue folds it back.
  if (qPanel) qPanel.addEventListener('mouseleave', () => { if (!ytQueue.length && !document.body.classList.contains('queue-menu-open') && document.body.classList.contains('queue-rail-open')) setTimeout(() => { if (!qPanel.matches(':hover') && !qPanel.contains(document.activeElement) && !document.querySelector('#deckFloatTip:hover, #deckThumbWatchBtn:hover')) { document.body.classList.remove('queue-rail-open'); cvQueueRail(); } }, 600); });
  cvQueueRail();

  try {
    Object.assign(window.__deck25, {
      clipOffer: (u) => { cvClipShow(u); return !!cvClipEl; },
      clipCheck: () => cvClipCheck(),
      queueRail: () => document.body.classList.contains('queue-rail')
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('52-convenience:298', e); }
