  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("vertical-viewer",run);else run();})(function(){
  // ═══ Vertical feed: Shorts / TikTok / Reels, swipe up and down ═══
  // A slot mode, not a new player: the slot shows 9:16 centered and steps
  // through a feed — Shorts of the channel playing here, Shorts from your
  // YouTube channels (mixed, newest first), or the short-form links saved in
  // your favorites / Watch Later / queue (Shorts, TikToks, Reels).
  // ↑ / ↓ (when the slot is active), the ▲ ▼ buttons, the mouse wheel or a
  // vertical swipe on the bars beside the video step; a finished video
  // moves on by itself. Loading anything else into the slot ends the feed.
  const VF = {};
  const VF_SRC = { channel: 'Shorts · this channel', subs: 'Shorts · your channels', links: 'Saved short links' };
  function vfIsShortUrl(u) {
    try {
      const s = String(u || '');
      if (/youtube\.com\/shorts\//i.test(s)) return true;
      const p = parseUrl(s);
      return !!(p && (p.kind === 'tiktok-video' || (p.kind === 'instagram' && p.type === 'reel')));
    } catch (e) { return false; }
  }
  function vfShortItem(v) {
    const id = v.id || ((String(v.url || '').match(/[?&]v=([\w-]{11})|shorts\/([\w-]{11})/) || []).slice(1).find(Boolean));
    return id ? { url: 'https://www.youtube.com/shorts/' + id, label: v.title || ('Short · ' + id), channel: v.chName || v.channel || '', ts: v.ts || 0 } : null;
  }
  async function vfShortsOf(target, name) {
    if (!window.deck || !window.deck.ytChannelTab || !target) return [];
    try {
      const r = await window.deck.ytChannelTab({ target, tab: 'shorts', sort: 'latest' });
      if (!r || !r.ok || r.missingTab) return [];
      const ch = (r.channel && r.channel.title) || name || '';
      return (r.items || []).map(v => vfShortItem(Object.assign({}, v, { chName: ch }))).filter(Boolean);
    } catch (e) { return []; }
  }
  async function vfItems(src, i) {
    if (src === 'channel') {
      const s = slots[i];
      if (!s) return [];
      let target = '', name = '';
      try {
        const p = s.parsed || {};
        if (p.kind === 'youtube-channel') target = p.channelId || (p.handle ? '@' + p.handle : '') || p.legacy || '';
        if (!target) { const vi = deckVinfoGet(s.url) || {}; target = vi.channelId || ''; name = vi.channel || ''; }
        if (!target && typeof deckVinfoFetch === 'function') { await deckVinfoFetch(s.url); const vi = deckVinfoGet(s.url) || {}; target = vi.channelId || ''; name = vi.channel || ''; }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:42', e); }
      const list = await vfShortsOf(target, name);
      // Start at the Short that is playing, when it is in the list.
      try {
        const cur = (s.parsed && s.parsed.id) || '';
        const at = list.findIndex(x => x.url.indexOf(cur) >= 0);
        if (at > 0) list.unshift(list.splice(at, 1)[0]);
        else if (cur && vfIsShortUrl(s.url) && at < 0) list.unshift({ url: 'https://www.youtube.com/shorts/' + cur, label: s.label || cur, channel: name });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:50', e); }
      return list;
    }
    if (src === 'subs') {
      let chans = [];
      try { chans = vbFavChannels().filter(c => c.platform === 'youtube').slice(0, 10); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:55', e); }
      const lists = [];
      for (let k = 0; k < chans.length; k += 3) {
        const part = await Promise.all(chans.slice(k, k + 3).map(c => vfShortsOf(c.channel, c.name)));
        part.forEach(l => lists.push(l.slice(0, 12)));
      }
      // Newest first where dated; round-robin keeps channels mixed.
      const out = [];
      for (let r = 0; r < 12; r++) lists.forEach((l) => { if (l[r]) out.push(l[r]); });
      return out;
    }
    const seen = {}, out = [];
    const add = (u, label) => { if (!u || seen[u] || !vfIsShortUrl(u)) return; seen[u] = 1; out.push({ url: u, label: label || u, channel: '' }); };
    try { (favorites || []).forEach(f => add(f.url, f.label)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:68', e); }
    try { (watchLater || []).forEach(w => { if (!w.done) add(w.url, w.label); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:69', e); }
    try { (ytQueue || []).forEach(q => add(q.url, q.label)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:70', e); }
    return out;
  }
  function vfFrame(i) { return document.querySelector('.screen-frame[data-slot="' + i + '"]'); }
  function vfPaint(i) {
    const st = VF[i];
    const fr = vfFrame(i);
    if (!fr) return;
    let ui = fr.querySelector(':scope > .vf-ui');
    if (!st) { if (ui) ui.remove(); fr.classList.remove('vf-on'); return; }
    fr.classList.add('vf-on');
    if (!ui) {
      ui = document.createElement('div');
      ui.className = 'vf-ui';
      ui.innerHTML = '<div class="vf-top"><span class="vf-src"></span><span class="vf-n"></span><button type="button" class="vf-x" title="Leave the vertical feed">×</button></div>' +
        '<div class="vf-nav"><button type="button" class="vf-up" title="Previous (↑)">▲</button><button type="button" class="vf-dn" title="Next (↓)">▼</button></div>' +
        '<div class="vf-cap"><b></b><em></em></div><div class="vf-gut vf-gl"></div><div class="vf-gut vf-gr"></div>';
      ui.querySelector('.vf-up').addEventListener('click', (e) => { e.stopPropagation(); vfStep(i, -1); });
      ui.querySelector('.vf-dn').addEventListener('click', (e) => { e.stopPropagation(); vfStep(i, 1); });
      ui.querySelector('.vf-x').addEventListener('click', (e) => { e.stopPropagation(); vfClose(i); });
      // Wheel + swipe on the bars beside the 9:16 video (the player itself
      // keeps its own pointer events).
      let wheelAt = 0;
      ui.querySelectorAll('.vf-gut').forEach((g) => {
        g.addEventListener('wheel', (e) => { e.preventDefault(); if (Date.now() - wheelAt < 550 || Math.abs(e.deltaY) < 8) return; wheelAt = Date.now(); vfStep(i, e.deltaY > 0 ? 1 : -1); }, { passive: false });
        window.DeckDragControls.bind(g,{start:e=>({y:e.clientY}),end:(context,e,reason)=>{if(reason!=='up')return;const dy=e.clientY-context.y;if(Math.abs(dy)>50)vfStep(i,dy<0?1:-1);}});
      });
      fr.appendChild(ui);
    }
    const it = st.items[st.idx] || {};
    ui.querySelector('.vf-src').textContent = VF_SRC[st.src] || 'Feed';
    ui.querySelector('.vf-n').textContent = (st.idx + 1) + ' / ' + st.items.length;
    ui.querySelector('.vf-cap b').textContent = String(it.label || '').slice(0, 100);
    ui.querySelector('.vf-cap em').textContent = it.channel || '';
    ui.querySelector('.vf-up').disabled = st.idx <= 0;
    ui.querySelector('.vf-dn').disabled = st.idx >= st.items.length - 1;
  }
  // Same video, whatever the link form (shorts/ vs watch?v=): kind + id.
  function vfCanon(u) {
    try { const p = parseUrl(String(u || '')); if (p) return p.kind.replace(/-channel$/, '') + ':' + (p.id || p.video || p.channel || p.user || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:111', e); }
    return String(u || '');
  }
  function vfGo(i, idx) {
    const st = VF[i];
    if (!st || !st.items[idx]) return false;
    st.idx = idx;
    st.cur = st.items[idx].url;
    st.busyUntil = Date.now() + 4000;
    st.going = true;
    try { loadUrl(st.cur, i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:121', e); }
    st.going = false;
    vfPaint(i);
    return true;
  }
  function vfStep(i, d) {
    const st = VF[i];
    if (!st) return false;
    const to = st.idx + d;
    if (to < 0) { pbFlash('Start of the feed.'); return false; }
    if (to >= st.items.length) { pbFlash('End of the feed.'); return false; }
    return vfGo(i, to);
  }
  async function vfOpen(i, src) {
    if (typeof i !== 'number') i = activeSlot;
    if (!src) {
      const s = slots[i];
      src = s && s.parsed && /^youtube/.test(s.parsed.kind) ? 'channel' : 'links';
    }
    errorLine.textContent = 'Vertical feed: loading ' + (VF_SRC[src] || src).toLowerCase() + '…';
    let items = [];
    try { items = await vfItems(src, i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:142', e); }
    if (!items.length) {
      errorLine.textContent = src === 'channel' ? 'No Shorts found for this channel.' : (src === 'subs' ? 'No Shorts from your YouTube channels (favorite some channels first).' : 'No saved short links — favorite or queue some Shorts, TikToks or Reels.');
      return false;
    }
    VF[i] = { src, items, idx: 0, cur: '', busyUntil: 0 };
    // Already playing the first one: keep it, no reload.
    if (slots[i] && vfCanon(slots[i].url) === vfCanon(items[0].url)) { VF[i].cur = slots[i].url; vfPaint(i); }
    else vfGo(i, 0);
    try { setActiveSlot(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:151', e); }
    errorLine.textContent = 'Vertical feed: ' + items.length + ' videos · ↑ / ↓ to move.';
    return true;
  }
  function vfClose(i) {
    if (!VF[i]) return false;
    delete VF[i];
    vfPaint(i);
    errorLine.textContent = 'Vertical feed closed.';
    return true;
  }
  // Something else loaded into the slot: the feed ends (at once when it
  // goes through loadUrl, else on the next check).
  try {

    deckHook('loadUrl', '162-vertical-feed-__loadUrlVf', function(next, args) { const __loadUrlVf = function() { return next(Array.from(arguments)); }; return (function(raw, slot) {
      const i = typeof slot === 'number' ? slot : activeSlot;
      const st = VF[i];
      const r = __loadUrlVf.apply(this, arguments);
      try { if (st && !st.going && VF[i] === st && vfCanon(raw) !== vfCanon(st.cur)) { delete VF[i]; vfPaint(i); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:170', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:173', e); }
  // Something else loaded into the slot: the feed ends.
  setInterval(() => {
    Object.keys(VF).forEach((k) => {
      const i = +k, st = VF[i];
      if (!st || Date.now() < st.busyUntil) return;
      const s = slots[i];
      if (!s || (st.cur && vfCanon(s.url) !== vfCanon(st.cur))) { delete VF[i]; vfPaint(i); }
    });
  }, 1000);
  // Finished → next in the feed (before queue / related autoplay).
  try {
    const __autoNextVf = deckAutoplayNext;
    deckAutoplayNext = async function(i) {
      if (VF[i] && VF[i].idx < VF[i].items.length - 1) { vfStep(i, 1); return 'vfeed'; }
      return __autoNextVf.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:190', e); }
  // YouTube embeds that end without Deck's autoplay firing (Shorts).
  setInterval(() => {
    Object.keys(VF).forEach((k) => {
      const i = +k, st = VF[i];
      if (!st || Date.now() < st.busyUntil) return;
      try {
        const y = PB.yt[i];
        if (y && y.state === 0 && st._endedAt !== st.cur) { st._endedAt = st.cur; vfStep(i, 1); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:199', e); }
    });
  }, 1000);
  document.addEventListener('keydown', (e) => {
    try {
      const st = VF[activeSlot];
      if (!st || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('.modal-backdrop.open, .palette-backdrop.open')) return;
      // Open menus and lists use ↑ / ↓ to move between their items.
      if (t && t.closest && t.closest('[role=menu], [role=listbox], [role=tree], [role=grid], .deck-ctx-menu, .slot-popup')) return;
      if (document.querySelector('.deck-ctx-menu, .slot-popup, .pl-menu, .setx-pop')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      vfStep(activeSlot, e.key === 'ArrowDown' ? 1 : -1);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:216', err); }
  }, true);
  function vfChooser() {
    const i = activeSlot;
    const bd = msModal('vfModal', '<h2>Vertical feed</h2><p class="hint">Plays 9:16 in slot ' + (i + 1) + ' · ↑ / ↓, wheel or swipe beside the video to move.</p>' +
      '<div class="vf-pick"><button type="button" data-src="channel">Shorts of the channel playing here</button><button type="button" data-src="subs">Shorts from your YouTube channels</button><button type="button" data-src="links">Saved short links (Shorts, TikTok, Reels)</button></div>' +
      '<div class="actions">' + (VF[i] ? '<button type="button" id="vfOff">Leave feed</button>' : '') + '<button type="button" id="vfCancel">Cancel</button></div>', 'ms-modal');
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.src) { bd.remove(); vfOpen(i, b.dataset.src); }
      else if (b.id === 'vfOff') { bd.remove(); vfClose(i); }
      else if (b.id === 'vfCancel') bd.remove();
    });
    return bd;
  }
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !document.getElementById('vfeedBtn')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'vfeedBtn'; b.textContent = 'Vertical feed (Shorts / TikTok)…';
      b.title = 'Swipeable 9:16 feed in the active slot: Shorts, TikToks, Reels';
      b.addEventListener('click', () => vfChooser());
      const s = (typeof deckMenuSection === 'function') ? deckMenuSection('View & slots') : null;
      (s || menu).appendChild(b);
    }
    Object.assign(DECK_MENU_ICONS, { vfeedBtn: 'verticalFeed' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:243', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Vertical feed: Shorts of this channel', run: () => vfOpen(activeSlot, 'channel'), hay: 'shorts vertical feed swipe 9:16 tiktok reels channel' },
      { label: 'Vertical feed: Shorts from your channels', run: () => vfOpen(activeSlot, 'subs'), hay: 'shorts vertical feed swipe subscriptions favorites mixed' },
      { label: 'Vertical feed: saved short links (Shorts / TikTok / Reels)', run: () => vfOpen(activeSlot, 'links'), hay: 'shorts tiktok reels instagram vertical feed saved links' },
      { label: 'Vertical feed: leave', run: () => { if (!vfClose(activeSlot)) errorLine.textContent = 'No vertical feed in the active slot.'; }, hay: 'shorts vertical feed exit close leave' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:251', e); }
  try {
    const __runCmdVf = deckRunCommand;
    deckRunCommand = function(raw) {
      const m = /^\/(feed|shorts)\b\s*(\w*)/i.exec(String(raw || '').trim());
      if (m) {
        const a = (m[2] || '').toLowerCase();
        if (a === 'off' || a === 'exit') vfClose(activeSlot);
        else if (!a) vfChooser();
        else vfOpen(activeSlot, { channel: 'channel', this: 'channel', subs: 'subs', mine: 'subs', links: 'links', saved: 'links', tiktok: 'links' }[a] || 'links');
        return true;
      }
      return __runCmdVf.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:265', e); }
  try {
    Object.assign(window.__deck25, {
      vfOpenWith: (i, items, src) => { VF[i] = { src: src || 'links', items: items.slice(), idx: 0, cur: '', busyUntil: 0 }; vfGo(i, 0); return true; },
      vfOpen: (i, src) => vfOpen(i, src),
      vfStep: (i, d) => vfStep(i, d),
      vfClose: (i) => vfClose(i),
      vfState: (i) => VF[i] ? { src: VF[i].src, idx: VF[i].idx, n: VF[i].items.length, cur: VF[i].cur } : null,
      vfIsShort: (u) => vfIsShortUrl(u)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('162-vertical-feed:275', e); }

  });
