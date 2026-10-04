  // ——— YouTube comments ———
  // Read the comments of any YouTube video / VOD without leaving Deck:
  //   • chat panel: YouTube videos and past lives get "Chat replay · Comments"
  //     (uploads open on Comments — they have no chat)
  //   • right-click any YouTube video anywhere (slots, queue, Up Next, VOD
  //     browser, history, playlists…) ▸ Comments… — a Comments window
  //   • Ctrl+K "Comments: …", hover cards show the comment count
  // Top / Newest, more pages as you scroll, replies, creator / pinned /
  // hearted marks, timestamps ("12:34") seek the video, links open in your
  // browser, and the chat search box filters them. Source: your YouTube API
  // key when set (Settings), else YouTube's site (main-modules/youtube-comments).
  const YTC = {};   // videoId -> { sort, items, next, loading, err, total, source, replies: { id: {...} } }
  function ytcVid(url) {
    try { const p = parseUrl(String(url || '')); if (p && (p.kind === 'youtube' || p.kind === 'youtube-channel') && /^[\w-]{11}$/.test(p.id || '')) return p.id; } catch (e) {}
    return null;
  }
  function ytcState(vid) {
    if (!YTC[vid]) YTC[vid] = { sort: localStorage.getItem('deck_ytc_sort') === 'new' ? 'new' : 'top', items: [], next: null, loading: false, err: '', total: null, source: '', replies: {}, loaded: false };
    return YTC[vid];
  }
  function ytcViews(vid) { return document.querySelectorAll('.ytc-view[data-vid="' + vid + '"]'); }
  function ytcRenderAll(vid) { ytcViews(vid).forEach(ytcRender); }
  async function ytcLoad(vid, more) {
    const st = ytcState(vid);
    if (st.loading || (more && !st.next)) return;
    st.loading = true; st.err = '';
    ytcRenderAll(vid);
    let r = null;
    try { r = window.deck && window.deck.ytComments ? await window.deck.ytComments({ videoId: vid, sort: st.sort, next: more ? st.next : undefined }) : { ok: false, error: 'Restart Deck to read comments.' }; } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    st.loading = false;
    if (r && r.ok) {
      const seen = {};
      if (!more) st.items = [];
      st.items.forEach(c => { seen[c.id] = 1; });
      (r.comments || []).forEach(c => { if (!seen[c.id]) { st.items.push(c); seen[c.id] = 1; } });
      st.next = r.next || null;
      if (r.total != null) st.total = r.total;
      st.source = r.source || st.source;
      st.loaded = true;
      try { if (st.total != null) deckVinfoSet('https://www.youtube.com/watch?v=' + vid, { commentCount: st.total }); } catch (e) {}
    } else {
      st.err = (r && r.error) || 'Comments did not load.';
      st.disabled = !!(r && r.disabled);
    }
    ytcRenderAll(vid);
  }
  async function ytcLoadReplies(vid, c, more) {
    const st = ytcState(vid);
    const rs = st.replies[c.id] || (st.replies[c.id] = { open: true, items: [], next: c.repliesToken, loading: false, err: '' });
    if (rs.loading || !rs.next) return;
    rs.loading = true; ytcRenderAll(vid);
    let r = null;
    try { r = await window.deck.ytComments({ videoId: vid, replies: rs.next }); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    rs.loading = false;
    if (r && r.ok) {
      const seen = {}; rs.items.forEach(x => { seen[x.id] = 1; });
      (r.comments || []).forEach(x => { if (!seen[x.id]) { rs.items.push(x); seen[x.id] = 1; } });
      rs.next = r.next || null;
    } else rs.err = (r && r.error) || 'Replies did not load.';
    ytcRenderAll(vid);
  }
  // Text → HTML: timestamps become seek buttons, links open in the browser
  // with the same hover preview as chat links (shared .chat-link hook:
  // the document-level handler opens them + shows #linkPreview).
  const YTC_BARE_TLDS = 'com|net|org|io|tv|gg|be|ly|fm|to|dev|app|link|live|video|stream|music|info|biz|co|me|us|uk|de|fr|ru|jp|br|in|au|ca|xyz|site|online|store|blog|news|tube|watch';
  function ytcLinkHtml(raw, href) {
    let url = String(href || ''), trail = '';
    const m = url.match(/[.,;:!?]+$/);
    if (m) { trail = m[0]; url = url.slice(0, -trail.length); }
    if (url.endsWith(')') && (url.split('(').length <= url.split(')').length)) { url = url.slice(0, -1); trail = ')' + trail; }
    if (!/^https?:\/\//i.test(url) || url.length < 11) return escHtml(raw);
    const short = String(raw).replace(/^https?:\/\//i, '').replace(/^www\./i, '').slice(0, 48) + (String(raw).length > 60 ? '…' : '');
    return '<a class="ytc-link chat-link" href="' + escHtml(url) + '" target="_blank" rel="noopener" data-url="' + escHtml(url) + '" title="' + escHtml(url) + '">' + escHtml(short) + '</a>' + escHtml(trail);
  }
  function ytcRich(text) {
    const re = new RegExp('(https?://[^\\s<>"]+|www\\.[^\\s<>"]+|\\b[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9][a-z0-9-]*)+\\.[a-z]{2,}(?:/[^\\s<>"]*)?|\\b(?:\\d{1,2}:)?\\d{1,2}:\\d{2}\\b)', 'gi');
    const parts = String(text || '').split(re);
    return parts.map((p, k) => {
      if (k % 2 === 0) return escHtml(p);
      if (/^https?:\/\//i.test(p)) return ytcLinkHtml(p, p);
      if (/^www\./i.test(p)) return ytcLinkHtml(p, 'https://' + p);
      if (/:/.test(p)) {
        const sec = p.split(':').reduce((a, x) => a * 60 + (+x), 0);
        return '<button type="button" class="ytc-ts" data-t="' + sec + '" title="Jump to ' + escHtml(p) + '">' + escHtml(p) + '</button>';
      }
      // Bare domain: only familiar TLDs, so "file.txt" / "v2.0" stay text.
      if (new RegExp('\\.(' + YTC_BARE_TLDS + ')([\\/:]|$)', 'i').test(p)) return ytcLinkHtml(p, 'https://' + p);
      return escHtml(p);
    }).join('');
  }
  function ytcWhen(c) {
    if (c.published) { const ms = Date.parse(c.published); if (ms) return deckAgo(ms); }
    return c.when || '';
  }
  function ytcRowHtml(c, vid, reply) {
    const st = ytcState(vid);
    const rs = st.replies[c.id];
    return '<div class="ytc-row' + (reply ? ' is-reply' : '') + (c.pinned ? ' is-pinned' : '') + '" data-id="' + escHtml(c.id) + '">' +
      (c.avatar ? '<img class="ytc-av" alt="" loading="lazy" src="' + escHtml(c.avatar) + '">' : '<span class="ytc-av"></span>') +
      '<div class="ytc-body">' +
        '<div class="ytc-top">' + (c.pinned ? '<span class="ytc-pill">' + deckIcon('pin') + 'Pinned</span>' : '') +
          '<b class="ytc-author' + (c.isCreator ? ' is-creator' : '') + '">' + escHtml(c.author || 'Someone') + '</b>' + (c.verified ? '<span class="ytc-ver" title="Verified">✓</span>' : '') +
          (c.isCreator ? '<span class="ytc-pill ytc-creator">Creator</span>' : '') + '<span class="ytc-when">' + escHtml(ytcWhen(c)) + '</span></div>' +
        '<div class="ytc-text">' + ytcRich(c.text) + '</div>' +
        '<div class="ytc-foot">' + (c.likes ? '<span class="ytc-likes" title="' + c.likes.toLocaleString() + ' likes">' + deckIcon('thumb') + deckCompactViewers(c.likes) + '</span>' : '') +
          (c.hearted ? '<span class="ytc-heart" title="Hearted by the creator">♥</span>' : '') +
          (!reply && c.replies ? '<button type="button" class="ytc-rep-btn" data-id="' + escHtml(c.id) + '">' + (rs && rs.open ? '▾ Hide' : '▸ ' + deckCompactViewers(c.replies)) + ' repl' + (c.replies === 1 ? 'y' : 'ies') + '</button>' : '') +
        '</div>' +
        (!reply && rs && rs.open ? '<div class="ytc-replies">' + rs.items.map(x => ytcRowHtml(x, vid, true)).join('') +
          (rs.loading ? '<div class="ytc-note">Loading replies…</div>' : '') + (rs.err ? '<div class="ytc-note ytc-err">' + escHtml(rs.err) + '</div>' : '') +
          (rs.next && !rs.loading ? '<button type="button" class="ytc-more-rep" data-id="' + escHtml(c.id) + '">More replies</button>' : '') + '</div>' : '') +
      '</div></div>';
  }
  function ytcRender(view) {
    const vid = view.dataset.vid;
    const st = ytcState(vid);
    if (!st.loaded && !st.loading && !st.err) { ytcLoad(vid); return; }
    let q = '';
    try { if (view.closest('#chatBody')) q = deckChatSearchQ(); else q = String((view.querySelector('.ytc-q') || {}).value || '').trim().toLowerCase(); } catch (e) {}
    const list = st.items.filter(c => !q || (c.author + ' ' + c.text).toLowerCase().indexOf(q) >= 0);
    const head = view.querySelector('.ytc-head');
    const body = view.querySelector('.ytc-list');
    head.querySelector('.ytc-count').textContent = (st.total != null ? deckCompactViewers(st.total) + ' comments' : 'Comments') + (q ? ' · ' + list.length + ' match' + (list.length === 1 ? '' : 'es') : '') + (st.source ? ' · via ' + (st.source === 'api' ? 'YouTube API' : 'YouTube') : '');
    head.querySelector('.ytc-sort').value = st.sort;
    const keep = body.scrollTop;
    let html = list.map(c => ytcRowHtml(c, vid, false)).join('');
    if (st.loading) html += '<div class="ytc-note">Loading comments…</div>';
    else if (st.err) html += '<div class="ytc-note ytc-err">' + escHtml(st.err) + (st.disabled ? '' : ' <button type="button" class="ytc-retry">Retry</button>') + '</div>';
    else if (!list.length) html += '<div class="ytc-note">' + (q ? 'No comments match “' + escHtml(q) + '” (in what is loaded).' : 'No comments yet.') + '</div>';
    if (st.next && !st.loading && !st.err) html += '<button type="button" class="ytc-more">Load more comments</button>';
    body.innerHTML = html;
    body.scrollTop = keep;
    // Comment rows carry chat-link previews now: drop a stale preview whose
    // link just re-rendered away (same guard the chat panels use).
    try { if (typeof deckNoteChatRerender === 'function') deckNoteChatRerender(); } catch (e) {}
  }
  // One comments view: header (count · sort · refresh · open on YouTube) + list.
  function ytcView(vid, slot, withSearch) {
    const v = document.createElement('div');
    v.className = 'ytc-view';
    v.dataset.vid = vid;
    v.dataset.slot = String(slot == null ? -1 : slot);
    v.innerHTML = '<div class="ytc-head">' + deckIcon('chat') + '<span class="ytc-count">Comments</span>' +
      (withSearch ? '<input type="search" class="ytc-q" placeholder="Search comments…" spellcheck="false">' : '') +
      '<select class="ytc-sort" title="Order"><option value="top">Top</option><option value="new">Newest</option></select>' +
      '<button type="button" class="ytc-refresh" title="Reload">' + deckIcon('refresh') + '</button>' +
      '<button type="button" class="ytc-open" title="Open this video’s comments on YouTube">' + deckIcon('link') + '</button></div>' +
      '<div class="ytc-list"></div>';
    v.querySelector('.ytc-sort').addEventListener('change', (e) => {
      const st = ytcState(vid);
      st.sort = e.target.value; st.items = []; st.next = null; st.replies = {}; st.loaded = false;
      try { localStorage.setItem('deck_ytc_sort', st.sort); } catch (err) {}
      ytcLoad(vid);
    });
    v.querySelector('.ytc-refresh').addEventListener('click', () => { const st = ytcState(vid); st.items = []; st.next = null; st.replies = {}; st.loaded = false; ytcLoad(vid); });
    v.querySelector('.ytc-open').addEventListener('click', () => ytcOpenExternal('https://www.youtube.com/watch?v=' + vid + '#comments'));
    const q = v.querySelector('.ytc-q');
    if (q) q.addEventListener('input', () => ytcRender(v));
    const list = v.querySelector('.ytc-list');
    list.addEventListener('click', (e) => {
      const t = e.target;
      const ts = t.closest('.ytc-ts');
      if (ts) { e.preventDefault(); ytcSeek(vid, +ts.dataset.t, +v.dataset.slot); return; }
      const a = t.closest('a.ytc-link');
      if (a) {
        // Comment links share the chat-link hook: the document-level handler
        // already opened them on capture — never open a second copy. Only
        // cover the no-bridge fallback (plain-browser dev).
        if (a.classList && a.classList.contains('chat-link')) {
          try { if (!(window.deck && window.deck.openExternal)) { e.preventDefault(); window.open(a.getAttribute('href'), '_blank'); } } catch (err) {}
          return;
        }
        e.preventDefault(); e.stopPropagation(); ytcOpenExternal(a.getAttribute('href')); return;
      }
      if (t.closest('.ytc-more')) { ytcLoad(vid, true); return; }
      if (t.closest('.ytc-retry')) { ytcState(vid).loaded = false; ytcLoad(vid); return; }
      const rb = t.closest('.ytc-rep-btn, .ytc-more-rep');
      if (rb) {
        const st = ytcState(vid);
        const c = st.items.find(x => x.id === rb.dataset.id);
        if (!c) return;
        const rs = st.replies[c.id];
        if (rb.classList.contains('ytc-rep-btn') && rs && rs.open) { rs.open = false; ytcRenderAll(vid); return; }
        if (rs && !rb.classList.contains('ytc-more-rep')) { rs.open = true; if (rs.items.length) { ytcRenderAll(vid); return; } }
        ytcLoadReplies(vid, c, rb.classList.contains('ytc-more-rep'));
      }
    });
    // More as you reach the bottom.
    list.addEventListener('scroll', () => {
      const st = ytcState(vid);
      if (st.next && !st.loading && list.scrollHeight - list.scrollTop - list.clientHeight < 200) ytcLoad(vid, true);
    });
    setTimeout(() => ytcRender(v), 0);
    return v;
  }
  function ytcOpenExternal(url) {
    try { if (window.deck && window.deck.openExternal) { window.deck.openExternal(url); return; } } catch (e) {}
    try { window.open(url, '_blank'); } catch (e) {}
  }
  // A timestamp: seek the slot that plays this video, else play it from there.
  function ytcSeek(vid, sec, slotHint) {
    let si = -1;
    const plays = (i) => slots[i] && ytcVid(slots[i].url) === vid;
    if (slotHint >= 0 && plays(slotHint)) si = slotHint;
    else for (let i = 0; i < MAX_SLOTS; i++) if (plays(i)) { si = i; break; }
    if (si >= 0 && deckSeekSlot(si, sec)) { errorLine.textContent = 'Slot ' + (si + 1) + ' → ' + fmtTime(sec) + '.'; return; }
    const url = 'https://www.youtube.com/watch?v=' + vid + '&t=' + sec + 's';
    input.value = url;
    loadUrl(url, activeSlot);
  }

  // ——— Chat panel: "Chat replay · Comments" for YouTube videos / VODs ———
  function ytcTabFor(i, vid) {
    try { const v = localStorage.getItem('deck_ytc_tab_' + vid); if (v) return v; } catch (e) {}
    let pastLive = false;
    try { pastLive = deckVinfoGet(slots[i].url).pastLive === 1; } catch (e) {}
    return pastLive ? 'replay' : 'comments';
  }
  try {
    const __buildVodChatPanelYtc = buildVodChatPanel;
    buildVodChatPanel = function(i) {
      const inner = __buildVodChatPanelYtc.apply(this, arguments);
      const s = slots[i];
      const vid = s && ytcVid(s.url);
      if (!vid || (s.parsed && s.parsed.kind !== 'youtube' && s.parsed.kind !== 'youtube-channel')) return inner;
      const host = document.createElement('div');
      host.className = 'ytc-host';
      host.dataset.slot = String(i);
      const tabs = document.createElement('div');
      tabs.className = 'ytc-tabs';
      tabs.innerHTML = '<button type="button" data-t="replay">' + deckIcon('chat') + 'Chat replay</button><button type="button" data-t="comments">' + deckIcon('text') + 'Comments</button>';
      const view = ytcView(vid, i, false);
      host.appendChild(tabs); host.appendChild(inner); host.appendChild(view);
      const show = (t) => {
        host.dataset.tab = t;
        tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
        inner.hidden = t !== 'replay';
        view.hidden = t !== 'comments';
        if (t === 'comments') ytcRender(view);
      };
      tabs.addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; try { localStorage.setItem('deck_ytc_tab_' + vid, b.dataset.t); } catch (err) {} show(b.dataset.t); });
      show(ytcTabFor(i, vid));
      return host;
    };
  } catch (e) {}
  // The chat search box also filters comments.
  (function() {
    const cs = document.getElementById('chatSearch');
    if (cs) cs.addEventListener('input', () => document.querySelectorAll('#chatBody .ytc-view').forEach(v => { if (!v.hidden) ytcRender(v); }));
  })();

  // ——— Comments window (any YouTube video, from anywhere) ———
  function deckCommentsOpen(url, title) {
    const vid = ytcVid(url);
    if (!vid) { errorLine.textContent = 'Comments are for YouTube videos.'; return; }
    let bd = document.getElementById('ytcModal');
    if (!bd) {
      bd = document.createElement('div');
      bd.className = 'modal-backdrop ytc-backdrop';
      bd.id = 'ytcModal';
      bd.innerHTML = '<div class="modal ytc-modal" role="dialog" aria-label="Comments"><div class="ytc-mhead"><div class="ytc-mtitle"></div><button type="button" class="ytc-mplay" title="Play this video">' + deckIcon('play') + ' Play</button><button type="button" class="hs-close ytc-mclose" title="Close (Esc)">' + deckIcon('x') + '</button></div><div class="ytc-mbody"></div></div>';
      document.body.appendChild(bd);
      bd.addEventListener('click', (e) => { if (e.target === bd) bd.classList.remove('open'); });
      bd.querySelector('.ytc-mclose').addEventListener('click', () => bd.classList.remove('open'));
    }
    let t = title || '';
    try { t = t || deckVinfoGet('https://www.youtube.com/watch?v=' + vid).title || ''; } catch (e) {}
    bd.querySelector('.ytc-mtitle').innerHTML = deckPlatSvg('youtube') + '<span></span>';
    bd.querySelector('.ytc-mtitle span').textContent = t || 'YouTube video ' + vid;
    const playBtn = bd.querySelector('.ytc-mplay');
    playBtn.onclick = () => { const u = 'https://www.youtube.com/watch?v=' + vid; input.value = u; loadUrl(u, activeSlot); };
    const body = bd.querySelector('.ytc-mbody');
    body.innerHTML = '';
    let slot = -1;
    for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && ytcVid(slots[i].url) === vid) { slot = i; break; }
    body.appendChild(ytcView(vid, slot, true));
    bd.classList.add('open');
    if (!t) { try { const f = deckVinfoFetch('https://www.youtube.com/watch?v=' + vid); if (f) f.then(() => { const tt = deckVinfoGet('https://www.youtube.com/watch?v=' + vid).title; if (tt) bd.querySelector('.ytc-mtitle span').textContent = tt; }); } catch (e) {} }
  }
  // Right-click menu: "Comments…" on any YouTube video.
  try {
    const __ctxOpenYtc = deckCtxOpen;
    deckCtxOpen = function(x, y, tg) {
      const r = __ctxOpenYtc.apply(this, arguments);
      try {
        const vid = tg && ytcVid(tg.url);
        const m = deckCtxEl;
        if (vid && m && !m.querySelector('.ctx-ytc')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctx-item ctx-ytc';
          const st = YTC[vid];
          b.innerHTML = deckIcon('text') + '<span>Comments…</span>' + (st && st.total != null ? '<em>' + deckCompactViewers(st.total) + '</em>' : '');
          b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); deckCommentsOpen(tg.url, tg.title); });
          const after = m.querySelector('.ctx-item');
          if (after && after.nextSibling) m.insertBefore(b, after.nextSibling); else m.appendChild(b);
          const rr = m.getBoundingClientRect();
          if (rr.bottom > innerHeight - 8) m.style.top = Math.max(8, innerHeight - rr.height - 8) + 'px';
        }
      } catch (e) {}
      return r;
    };
  } catch (e) {}
  // Hover cards: the comment count when known.
  try {
    const __mediaTipYtc = deckMediaTipHtml;
    deckMediaTipHtml = function(url, hint) {
      let h = __mediaTipYtc.apply(this, arguments);
      try {
        const vid = ytcVid(url);
        const n = vid && ((YTC[vid] && YTC[vid].total != null) ? YTC[vid].total : deckVinfoGet(url).commentCount);
        if (vid && n != null) {
          const line = '<div class="mt-line mt-dim">' + escHtml(deckCompactViewers(n)) + ' comments · right-click ▸ Comments…</div>';
          h = h.indexOf('<div class="mt-hint">') >= 0 ? h.replace('<div class="mt-hint">', line + '<div class="mt-hint">') : h + line;
        }
      } catch (e) {}
      return h;
    };
  } catch (e) {}
  // Ctrl+K
  try {
    const __bpiYtc = buildPaletteItems;
    buildPaletteItems = function(q) {
      for (let k = deckPaletteExtra.length - 1; k >= 0; k--) if (deckPaletteExtra[k] && deckPaletteExtra[k].__ytc) deckPaletteExtra.splice(k, 1);
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i], vid = s && ytcVid(s.url);
        if (!vid) continue;
        deckPaletteExtra.push({ label: 'Comments: S' + (i + 1) + ' ' + (function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(s.url, String(s.label || '').replace(/^YouTube\s*·\s*/, '')); } catch (e) {} return String(s.label || '').replace(/^YouTube\s*·\s*/, '').slice(0, 50); })(), run: ((u, t) => () => deckCommentsOpen(u, t))(s.url, s.label), icon: 'text', hay: 'youtube comments replies read', __ytc: true });
      }
      return __bpiYtc.apply(this, arguments);
    };
  } catch (e) {}
  try {
    Object.assign(window.__deck25, {
      comments: (url) => { const vid = ytcVid(url); const st = vid && YTC[vid]; return st ? { vid, n: st.items.length, total: st.total, sort: st.sort, source: st.source, err: st.err, loading: st.loading, next: !!st.next, first: st.items.slice(0, 3).map(c => ({ author: c.author, text: c.text.slice(0, 60), when: c.when || c.published, replies: c.replies, pinned: c.pinned, isCreator: c.isCreator })) } : null; },
      commentsOpen: (url, title) => deckCommentsOpen(url, title),
      // Test: put a comment on top (e.g. with a timestamp) and redraw.
      commentsInject: (url, text) => { const vid = ytcVid(url); const st = ytcState(vid); st.items.unshift({ id: 'test-' + Date.now(), author: '@deck-test', text, likes: 0, when: 'now', replies: 0 }); ytcRenderAll(vid); return true; }
    });
  } catch (e) {}
