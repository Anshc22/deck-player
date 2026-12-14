  // === Chat layout selection is wired in 04/05. ===
  function chatLayout(mode) {
    try {
      if (mode !== undefined) {
        if (['tabs', 'stack', 'grid', 'merged'].indexOf(mode) < 0) return chatStackAll;
        chatStackAll = mode;
        try { localStorage.setItem('deck_chat_view', mode); } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:7', e); }
        try { applyChatViewLabel(); refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:8', e); }
      }
      return chatStackAll;
    } catch (e) { return null; }
  }
  // === Description search (cached vinfo descs + on-demand fetch) ===
  const DESC_KEY = 'deck_desc_v1';
  function descCacheGet(k) { try { const m = JSON.parse(localStorage.getItem(DESC_KEY) || '{}') || {}; return m[k] || null; } catch (e) { return null; } }
  function descCachePut(k, desc) {
    try {
      const m = JSON.parse(localStorage.getItem(DESC_KEY) || '{}') || {};
      m[k] = { desc: String(desc).slice(0, 4000), ts: Date.now() };
      const ks = Object.keys(m);
      if (ks.length > 100) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 100).forEach(x => delete m[x]); }
      localStorage.setItem(DESC_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:23', e); }
  }
  function descKeyFor(url) {
    try {
      const p = parseUrl(url);
      if (p && p.kind === 'youtube' && p.id) return 'yt:' + p.id;
      return typeof deckCanonUrl === 'function' ? deckCanonUrl(url) : String(url || '');
    } catch (e) { return String(url || ''); }
  }
  async function descTextFor(url) {
    try {
      const k = descKeyFor(url);
      const hit = descCacheGet(k);
      if (hit && hit.desc) return hit.desc;
      let vid = null;
      try { const p = parseUrl(url); if (p && p.kind === 'youtube' && p.id) vid = p.id; } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:38', e); }
      if (!vid || !window.deck || !window.deck.ytVideoDetails) return '';
      const d = await window.deck.ytVideoDetails(vid);
      const desc = (d && (d.desc || d.description)) || '';
      if (desc) descCachePut(k, desc);
      return desc;
    } catch (e) { return ''; }
  }
  function descSnippet(desc, q) {
    const i = String(desc || '').toLowerCase().indexOf(String(q || '').toLowerCase());
    if (i < 0) return '';
    return '…' + String(desc).slice(Math.max(0, i - 60), i + 120).replace(/\s+/g, ' ') + '…';
  }
  async function descSearchOpen(prefill) {
    try {
      const q = prefill != null ? prefill : await askText('Search video descriptions', '');
      if (q == null || !String(q).trim()) return false;
      const bd = msModal('descSearchModal', '<h2>Descriptions matching "' + escHtml(String(q).slice(0, 50)) + '"</h2>' +
        '<div class="ev-list" id="dsList"><div class="ms-empty">Searching library…</div></div>' +
        '<div class="actions"><button type="button" class="primary" id="dsClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#dsClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:58', e); } });
      const pool = (typeof libPool === 'function') ? libPool() : [];
      const vids = pool.filter(r => {
        try { return ((parseUrl(r.url) || {}).kind === 'youtube'); } catch (e) { return false; }
      }).slice(0, 40);
      const hits = [];
      for (const r of vids) {
        const desc = await descTextFor(r.url);
        if (desc && desc.toLowerCase().indexOf(String(q).toLowerCase()) >= 0) hits.push({ r, snip: descSnippet(desc, q) });
        if (hits.length >= 20) break;
      }
      const list = bd.querySelector('#dsList');
      list.innerHTML = hits.length ? hits.map((h, j) =>
        '<div class="nch-row" data-j="' + j + '"><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="play">Play</button></div>'
      ).join('') : '<div class="ms-empty">No descriptions match (only cached/fetched YouTube descriptions are searched).</div>';
      list._hits = hits;
      list.querySelectorAll('.nch-row .lp-m').forEach(el => {
        const h = hits[+el.closest('.nch-row').dataset.j];
        el.textContent = h.r.label.slice(0, 55) + ' — ' + h.snip.slice(0, 110);
      });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a="play"]');
        if (!b) return;
        const h = list._hits[+b.closest('.nch-row').dataset.j];
        if (!h) return;
        try { try { bd.remove(); } catch (x) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:83', x); } input.value = h.r.url; loadUrl(h.r.url, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:83', err); }
      });
      return true;
    } catch (e) { return false; }
  }
  // === Quote search: "which video said X" across cached transcripts ===
  function quoteCachedVids() {
    const out = [];
    try {
      const a = JSON.parse(localStorage.getItem('deck_transcript_v1') || '{}') || {};
      Object.keys(a).forEach(vid => { if (a[vid] && a[vid].segments && a[vid].segments.length) out.push({ vid, segs: a[vid].segments, pasted: false }); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:94', e); }
    try {
      const b = JSON.parse(localStorage.getItem('deck_transcripts_custom_v1') || '{}') || {};
      Object.keys(b).forEach(vid => { if (b[vid] && b[vid].segments && b[vid].segments.length) out.push({ vid, segs: b[vid].segments, pasted: true }); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:98', e); }
    return out;
  }
  function quoteLabel(vid) {
    try {
      // Only the title is needed here. Avoid canonicalization, favorites,
      // duration and view-stat merges for every video in a transcript scan.
      const title = deckVinfo['yt:' + vid]?.title || titleCache[vid];
      if (title) return title;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:105', e); }
    return 'YouTube · ' + vid;
  }
  async function quoteSearchOpen(prefill) {
    try {
      const q = prefill != null ? prefill : await askText('Which video said…?', '');
      if (q == null || !String(q).trim()) return false;
      const qq = String(q).toLowerCase();
      const hits = [];
      quoteCachedVids().forEach(v => {
        (v.segs || []).forEach(s => {
          if (s && s.text && s.text.toLowerCase().indexOf(qq) >= 0 && hits.length < 60) {
            hits.push({ vid: v.vid, t: s.t || 0, text: s.text, pasted: v.pasted });
          }
        });
      });
      const bd = msModal('quoteSearchModal', '<h2>"' + escHtml(String(q).slice(0, 50)) + '" — said in…</h2>' +
        '<p class="hint">Only videos with a fetched or pasted transcript are searchable. Open Transcript on a video to add it.</p>' +
        (hits.length ? '<div class="ev-list">' + hits.slice(0, 40).map((h, j) =>
          '<div class="nch-row" data-j="' + j + '"><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="seek">' + (h.t >= 0 ? escHtml(fmtTime(h.t)) : 'open') + '</button></div>'
        ).join('') + '</div>' : '<div class="ms-empty">No transcript contains that line yet.</div>') +
        '<div class="actions"><button type="button" class="primary" id="qsClose">Done</button></div>', 'ms-modal');
      bd._hits = hits;
      bd.querySelectorAll('.nch-row .lp-m').forEach(el => {
        const h = hits[+el.closest('.nch-row').dataset.j];
        el.textContent = quoteLabel(h.vid).slice(0, 45) + ' — ' + h.text.slice(0, 90);
      });
      bd.querySelector('#qsClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:132', e); } });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a="seek"]');
        if (!b) return;
        const h = bd._hits[+b.closest('.nch-row').dataset.j];
        if (!h) return;
        try { try { bd.remove(); } catch (x) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:138', x); } tNoteSeekOrLoad({ url: 'https://www.youtube.com/watch?v=' + h.vid, t: Math.max(0, h.t) }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:138', err); }
      });
      return true;
    } catch (e) { return false; }
  }
  // === Operators builder: visual form composing the library query ===
  function opsBuilderOpen() {
    try {
      const inp = document.getElementById('librarySearch');
      const cur = inp ? inp.value : '';
      const bd = msModal('opsModal', '<h2>Build a library filter</h2>' +
        '<div class="ev-list">' +
        '<label>Words <input id="opText" type="text" style="width:100%" value=""></label>' +
        '<label>Must have tag <input id="opTag" type="text" placeholder="#music" style="width:100%"></label>' +
        '<label>Must NOT have tag <input id="opNoTag" type="text" placeholder="#shorts" style="width:100%"></label>' +
        '<label>Live state <select id="opLive"><option value="">either</option><option value="live:on">live now</option><option value="live:off">not live</option></select></label>' +
        '<label>Game contains <input id="opGame" type="text" style="width:100%"></label>' +
        '<label>Duration <select id="opDur"><option value="">any</option><option value="dur:<5m">under 5 min</option><option value="dur:5m-20m">5–20 min</option><option value="dur:>20m">over 20 min</option><option value="dur:>1h">over an hour</option></select></label>' +
        '</div><div class="actions"><button type="button" id="opClear">Clear</button><button type="button" class="primary" id="opApply">Apply</button></div>', 'ms-modal');
      const normTag = (v, prefix) => {
        v = String(v || '').trim().replace(/^#+/, '');
        return v ? (prefix + v) : '';
      };
      bd.querySelector('#opApply').addEventListener('click', () => {
        const parts = [];
        const t = bd.querySelector('#opText').value.trim();
        if (t) parts.push(t);
        const tag = normTag(bd.querySelector('#opTag').value, '#');
        if (tag) parts.push(tag);
        const notag = normTag(bd.querySelector('#opNoTag').value, '-#');
        if (notag) parts.push(notag);
        const live = bd.querySelector('#opLive').value;
        if (live) parts.push(live);
        const game = bd.querySelector('#opGame').value.trim();
        if (game) parts.push('game:' + game);
        const dur = bd.querySelector('#opDur').value;
        if (dur) parts.push(dur);
        const q = parts.join(' ');
        try {
          if (inp) {
            inp.value = q;
            inp.dispatchEvent(new Event('input', { bubbles: true }));
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:181', e); }
        try { bd.remove(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:182', e2); }
      });
      bd.querySelector('#opClear').addEventListener('click', () => {
        try { if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:185', e); }
        try { bd.remove(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:186', e2); }
      });
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Chat layout: tabs / stack / grid / merged…', run: () => { const order = ['tabs', 'stack', 'grid', 'merged']; chatLayout(order[(order.indexOf(chatLayout()) + 1) % order.length]); }, hay: 'chat layout grid columns stack tabs merged view' },
        { label: 'Search video descriptions…', run: () => descSearchOpen(), hay: 'search description text cached fetch' },
        { label: 'Which video said…? (quote search)', run: () => quoteSearchOpen(), hay: 'quote search transcript said which video' },
        { label: 'Build a library filter…', run: () => opsBuilderOpen(), hay: 'operators builder filter query tags duration live' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:199', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      chatLayout: (m) => chatLayout(m),
      descSearch: (q) => descSearchOpen(q),
      descText: (url) => descTextFor(url),
      quoteSearch: (q) => quoteSearchOpen(q),
      opsBuilder: () => opsBuilderOpen()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('96-chat-search:209', e); }
