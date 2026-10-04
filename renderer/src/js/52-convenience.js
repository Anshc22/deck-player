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
      el.addEventListener('change', () => { try { localStorage.setItem(key, el.checked ? '1' : '0'); } catch (e) {} if (key === 'deck_queue_rail') cvQueueRail(); });
    });
  })();
  function cvFirstEmptySlot() { for (let i = 0; i < layoutCount; i++) if (!slots[i]) return i; return -1; }
  function cvLabel(url) {
    try { const v = deckVinfoGet(url); if (v && v.title) return v.title; } catch (e) {}
    try { const p = parseUrl(url); if (p && p.label) return p.label; } catch (e) {}
    return String(url).replace(/^https?:\/\/(www\.)?/, '').slice(0, 60);
  }

  // ——— URL box ———
  (function() {
    let justFocused = false;
    input.addEventListener('focus', () => { justFocused = true; setTimeout(() => { try { if (document.activeElement === input && input.value) input.select(); } catch (e) {} }, 0); });
    // Keep the selection made on focus (the click's mouseup would clear it).
    input.addEventListener('mouseup', (e) => { if (justFocused) { justFocused = false; if (input.selectionStart === input.selectionEnd) { e.preventDefault(); input.select(); } } });
    input.addEventListener('blur', () => { justFocused = false; });
    // Enter on a name: find the channel instead of "Unsupported link".
    form.addEventListener('submit', async (e) => {
      const raw = String(input.value || '').trim();
      if (!raw || raw.charAt(0) === '/' || /^(https?:|www\.|[a-z]:\\|file:)/i.test(raw)) return;
      let p = null;
      try { p = parseUrl(raw); } catch (err) {}
      if (p || !deckChannelQueryOk(raw)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      errorLine.textContent = 'Looking for channels named “' + raw + '”…';
      const list = await deckChannelSearchAll(raw);
      if (String(input.value || '').trim() !== raw) return;
      if (!list.length) { errorLine.textContent = 'No YouTube, Twitch or Kick channel matches “' + raw + '”.'; return; }
      try { input.focus(); showUrlSuggest(); } catch (err) {}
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
  function cvClipHide() { try { if (cvClipEl) cvClipEl.remove(); } catch (e) {} cvClipEl = null; clearTimeout(CV.clipTimer); }
  function cvClipShow(url) {
    cvClipHide();
    const empty = cvFirstEmptySlot();
    const target = empty >= 0 ? empty : activeSlot;
    const el = document.createElement('div');
    el.className = 'dk-clip';
    el.setAttribute('role', 'status');
    el.innerHTML = deckIcon('copy') + '<span class="dk-clip-t">Copied: <b></b></span>' + deckPlatSvg(deckPlatOf(url)) +
      '<button type="button" class="dk-clip-play">' + deckIcon('play') + ' Play in slot ' + (target + 1) + (empty >= 0 ? ' (empty)' : '') + '</button>' +
      '<button type="button" class="dk-clip-queue" title="Add to the Media queue">' + deckIcon('queue') + ' Queue</button>' +
      '<button type="button" class="dk-clip-x" title="Dismiss">' + deckIcon('x') + '</button>';
    el.querySelector('b').textContent = cvLabel(url);
    el.querySelector('.dk-clip-play').addEventListener('click', () => { cvClipHide(); input.value = url; loadUrl(url, target); });
    el.querySelector('.dk-clip-queue').addEventListener('click', () => { cvClipHide(); deckQueueReport([deckQueueAddItem(url)], '“' + cvLabel(url).slice(0, 50) + '”'); });
    el.querySelector('.dk-clip-x').addEventListener('click', cvClipHide);
    form.insertAdjacentElement('beforebegin', el);
    cvClipEl = el;
    CV.clipTimer = setTimeout(cvClipHide, 25000);
    try { const f = deckVinfoFetch(url); if (f) f.then(() => { try { if (cvClipEl === el) el.querySelector('b').textContent = cvLabel(url); } catch (e) {} }); } catch (e) {}
  }
  async function cvClipCheck() {
    if (!cvPref('deck_clip_chip', true) || !document.hasFocus()) return;
    let t = '';
    try { t = String(await navigator.clipboard.readText() || '').trim(); } catch (e) { return; }
    if (!t || t === CV.clipLast || t.length > 400 || /\s/.test(t)) return;
    CV.clipLast = t;
    let p = null;
    try { p = parseUrl(t); } catch (e) {}
    if (!p || !/^https?:/i.test(t)) return;
    if (String(input.value || '').trim() === t) return;
    for (let i = 0; i < MAX_SLOTS; i++) { try { if (slots[i] && deckCanonUrl(slots[i].url) === deckCanonUrl(t)) return; } catch (e) {} }
    cvClipShow(t);
  }
  // What was on the clipboard at launch is not "just copied".
  setTimeout(async () => { try { CV.clipLast = String(await navigator.clipboard.readText() || '').trim(); } catch (e) {} }, 600);
  window.addEventListener('focus', () => setTimeout(cvClipCheck, 150));
  document.addEventListener('copy', () => setTimeout(() => { CV.clipLast = ''; }, 0));

  // ——— Empty slots: one-click actions ———
  emptyHtml = function(n) {
    return '<div class="screen-empty dk-empty" data-slot="' + n + '"><p>Slot ' + (n + 1) + ' is empty</p>' +
      '<div class="dk-empty-acts">' +
        '<button type="button" data-act="paste" data-slot="' + n + '" title="Paste link">' + deckIcon('copy') + '<span>Paste link</span></button>' +
        '<button type="button" data-act="recent" data-slot="' + n + '" title="Recent &amp; favorites">' + deckIcon('clock') + '<span>Recent &amp; favorites</span></button>' +
        '<button type="button" data-act="live" data-slot="' + n + '" title="Who is live?">' + deckIcon('live') + '<span>Who is live?</span></button>' +
        '<button type="button" data-act="find" data-slot="' + n + '" title="Find a channel">' + deckIcon('search') + '<span>Find a channel</span></button>' +
      '</div><p class="hint">…or drop a link, favorite or queue item here<span class="se-key">Focus slot <kbd>Alt+' + (n + 1) + '</kbd></span></p></div>';
  };
  function cvRefreshEmpty() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      try { if (!slots[i] && screens[i] && screens[i].querySelector('.screen-empty') && !screens[i].querySelector('.dk-empty')) screens[i].innerHTML = emptyHtml(i); } catch (e) {}
    }
  }
  cvRefreshEmpty();
  try { new MutationObserver(() => cvRefreshEmpty()).observe(playersEl, { childList: true, subtree: true }); } catch (e) {}
  function cvRecentMenu(slot, anchor) {
    try { deckCtxClose(); } catch (e) {}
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
      b.innerHTML = (deckPlatSvg(deckPlatOf(it.url)) || deckIcon('play')) + '<span></span><em></em>';
      try {
        b.querySelector('span').textContent = (typeof deckFriendlyLabel === 'function') ? deckFriendlyLabel(it.url, it.label || it.url) : String(it.label || it.url).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '');
      } catch (e) { b.querySelector('span').textContent = String(it.label || it.url).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, ''); }
      b.querySelector('em').textContent = it.tag;
      b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); input.value = it.url; loadUrl(it.url, slot); });
      m.appendChild(b);
    });
    document.body.appendChild(m);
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
    try { setActiveSlot(slot); } catch (err) {}
    if (!b) { try { input.focus(); } catch (err) {} return; }
    e.stopPropagation();
    const act = b.dataset.act;
    if (act === 'paste') {
      let t = '';
      try { t = String(await navigator.clipboard.readText() || '').trim(); } catch (err) {}
      let p = null;
      try { p = t && parseUrl(t); } catch (err) {}
      if (p) { input.value = t; loadUrl(t, slot); }
      else { input.value = ''; input.focus(); errorLine.textContent = t ? 'The clipboard has no stream link — paste one into the box, or type a channel name.' : 'The clipboard is empty — copy a stream link first.'; }
    } else if (act === 'recent') cvRecentMenu(slot, b);
    else if (act === 'live') { try { document.getElementById('liveDashBtn').click(); } catch (err) {} }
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
      try { localStorage.setItem('deck_chat_filters_open', document.body.classList.contains('chat-filters-open') ? '1' : '0'); } catch (e) {}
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
        try { if ((k === 'youtube' || k === 'youtube-channel') && deckYtSlotLive(s)) live = true; } catch (e) {}
        const rowOf = (label) => [...pop.querySelectorAll('.slot-popup-row')].find(x => (x.firstElementChild && x.firstElementChild.textContent.trim()) === label);
        const spd = rowOf('Speed');
        if (spd && live) {
          spd.remove();
          pop.querySelectorAll('.slot-popup-note').forEach(n => { if (/Speed needs/.test(n.textContent)) n.remove(); });
        } else if (spd && !spd.querySelector('.dk-speeds')) {
          pop.querySelectorAll('.slot-popup-note').forEach(n => { if (/Speed needs/.test(n.textContent)) n.remove(); });
          const wrap = document.createElement('div');
          wrap.className = 'slot-popup-row dk-speeds-row';
          wrap.innerHTML = '<span></span><span class="slot-popup-opts dk-speeds">' + [1, 1.25, 1.5, 1.75, 2].map(v => '<button type="button" data-spd="' + v + '">' + v + '×</button>').join('') + '</span>';
          spd.insertAdjacentElement('afterend', wrap);
          const mark = () => { const cur = slotSpeed(i); wrap.querySelectorAll('button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.spd - cur) < 0.01)); };
          wrap.addEventListener('click', (e) => {
            const b = e.target.closest('button[data-spd]');
            if (!b || !slots[i]) return;
            const v = +b.dataset.spd;
            slots[i].speed = v;
            applySlotSpeed(i);
            const sl = pop.querySelector('#slotSpeedSlider'), sv = pop.querySelector('#slotSpeedVal');
            if (sl) sl.value = String(v);
            if (sv) sv.textContent = v.toFixed(2) + '×';
            errorLine.textContent = 'Speed ' + v + '× on slot ' + (i + 1) + ' (remembered for this ' + (k === 'youtube' ? 'video' : 'VOD') + ').';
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
      } catch (e) {}
      return r;
    };
  } catch (e) {}

  // ——— Media queue: a slim rail while empty ———
  const qPanel = document.getElementById('queuePanel');
  if (qPanel && !qPanel.querySelector('.q-rail')) {
    const rail = document.createElement('button');
    rail.type = 'button';
    rail.className = 'q-rail';
    rail.title = 'Media queue (empty) — drop videos here, or click to open';
    rail.innerHTML = deckIcon('queue') + '<span>Queue</span>';
    rail.addEventListener('click', () => { document.body.classList.add('queue-rail-open'); cvQueueRail(); });
    qPanel.insertBefore(rail, qPanel.firstChild);
  }
  function cvQueueRail() {
    const empty = !ytQueue.length;
    const on = cvPref('deck_queue_rail', true) && empty && !document.body.classList.contains('queue-rail-open');
    document.body.classList.toggle('queue-rail', on);
    if (!empty) document.body.classList.remove('queue-rail-open');
  }
  try {
    const __renderQueueCv = renderQueue;
    renderQueue = function() { const r = __renderQueueCv.apply(this, arguments); try { cvQueueRail(); } catch (e) {} return r; };
  } catch (e) {}
  // Dragging anything over the window opens it as a full drop zone.
  let cvDragT = 0;
  document.addEventListener('dragenter', () => { document.body.classList.add('queue-drag'); clearTimeout(cvDragT); }, true);
  const cvDragEnd = () => { clearTimeout(cvDragT); cvDragT = setTimeout(() => document.body.classList.remove('queue-drag'), 250); };
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) cvDragEnd(); }, true);
  document.addEventListener('drop', cvDragEnd, true);
  document.addEventListener('dragend', cvDragEnd, true);
  // Leaving an opened, still-empty queue folds it back.
  if (qPanel) qPanel.addEventListener('mouseleave', () => { if (!ytQueue.length && document.body.classList.contains('queue-rail-open')) setTimeout(() => { if (!qPanel.matches(':hover') && !qPanel.contains(document.activeElement)) { document.body.classList.remove('queue-rail-open'); cvQueueRail(); } }, 600); });
  cvQueueRail();

  try {
    Object.assign(window.__deck25, {
      clipOffer: (u) => { cvClipShow(u); return !!cvClipEl; },
      clipCheck: () => cvClipCheck(),
      queueRail: () => document.body.classList.contains('queue-rail')
    });
  } catch (e) {}
