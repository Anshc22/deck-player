  // ═══ Twitch clip downloads + Kick clips browser ═══
  // Twitch clips resolve to an mp4 (main process scrapes the clip page) and
  // download through the offline library (dl-start). Kick channels get the
  // same top-clips browser Twitch has (Kick clips are direct mp4s: they play
  // natively and download without resolving).
  async function cdDownloadClip(url, title, mock) {
    try {
      if (!window.deck || !window.deck.clipResolve || !window.deck.dlStart) { errorLine.textContent = 'Clip downloads need the app bridge — restart Deck.'; return { ok: false }; }
      errorLine.textContent = 'Resolving clip…';
      const r = await window.deck.clipResolve({ url, mock });
      if (!r || !r.ok || !r.mp4) { errorLine.textContent = 'Could not download that clip (' + ((r && r.error) || 'no file') + ').'; return { ok: false, error: (r && r.error) || 'no file' }; }
      const d = await window.deck.dlStart({ sourceUrl: r.mp4, name: (title || r.title || 'clip').slice(0, 80) });
      if (d && d.ok) { errorLine.textContent = 'Downloading clip — see More ▸ Offline library.'; return { ok: true, id: d.id }; }
      errorLine.textContent = 'Download failed (' + ((d && d.error) || '?') + ').';
      return { ok: false };
    } catch (e) { errorLine.textContent = 'Download failed.'; return { ok: false }; }
  }
  const KC = { chan: null, items: [], sel: new Map(), busy: false, err: null };
  KC.q = ''; KC.sort = 'views';
  function kcFiltered() {
    const q = KC.q.trim().toLowerCase();
    const list = KC.items.filter(v => !q || ((v.title || '') + ' ' + (v.channel || '')).toLowerCase().indexOf(q) >= 0);
    const by = {
      views: (a, b) => (b.views || 0) - (a.views || 0),
      newest: (a, b) => (b.ts || 0) - (a.ts || 0),
      shortest: (a, b) => (a.dur || 0) - (b.dur || 0),
      longest: (a, b) => (b.dur || 0) - (a.dur || 0),
      az: (a, b) => String(a.title || '').localeCompare(String(b.title || ''))
    }[KC.sort] || ((a, b) => (b.views || 0) - (a.views || 0));
    return list.sort(by);
  }
  function kcChannels() {
    const out = [];
    try {
      (favorites || []).forEach(f => {
        let p = null;
        try { p = parseUrl(f.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:37', e); }
        if (p && p.kind === 'kick' && p.channel && !out.some(x => x.login === p.channel.toLowerCase())) {
          out.push({ login: p.channel.toLowerCase(), name: (f.label || p.channel).replace(/^(Twitch|YouTube|Kick)\s*[·-]\s*/i, '').slice(0, 24) });
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:42', e); }
    return out;
  }
  async function kcLoad(mock) {
    if (!KC.chan || KC.busy) return;
    KC.busy = true; kcPaint();
    try {
      const r = mock ? mock : await window.deck.kickClips({ channel: KC.chan, limit: 24 });
      KC.items = (r && r.ok && r.clips) || [];
      KC.err = (r && !r.ok) ? r.error : null;
    } catch (e) { KC.items = []; KC.err = String((e && e.message) || e).slice(0, 80); }
    KC.busy = false; kcPaint();
  }
  function kcPaint() {
    const grid = document.getElementById('kcGrid');
    if (!grid) return;
    const list = kcFiltered();
    const crumb = document.getElementById('kcCrumb');
    if (crumb) crumb.textContent = KC.busy ? 'Loading…' : (KC.err ? KC.err : (list.length + ' of ' + KC.items.length + ' clips · ' + KC.chan));
    grid.innerHTML = KC.busy ? '<div class="ms-empty">Loading…</div>' : list.map(v =>
      '<div class="cat-card' + (KC.sel.has(v.url) ? ' on' : '') + '" data-u="' + escHtml(v.url) + '" data-t="' + escHtml(v.title || '') + '">' +
      '<div class="cat-th">' + (v.thumb ? '<img loading="lazy" alt="" src="' + escHtml(v.thumb) + '" data-remove-on-error="1">' : '') + '<span class="cat-v">' + escHtml(String(v.views || 0)) + ' views</span><i class="cat-ck">✓</i></div>' +
      '<div class="cat-m"><b></b><span></span></div></div>').join('') || (KC.busy ? '' : '<div class="ms-empty">Nothing matches — clear the search.</div>');
    grid.querySelectorAll('.cat-card').forEach(el => {
      const v = list.find(x => x.url === el.dataset.u) || {};
      el.querySelector('b').textContent = v.title || el.dataset.t;
      el.querySelector('span:last-child').textContent = [(v.dur ? fmtTime(v.dur) : ''), (v.mp4 ? 'mp4' : '')].filter(Boolean).join(' · ');
    });
    const sel = document.getElementById('kcSel');
    if (sel) sel.textContent = KC.sel.size ? KC.sel.size + ' selected' : 'Click clips to select several, then open them together.';
  }
  function kcOpen(mock) {
    const chans = kcChannels();
    if (!mock && !chans.length) { errorLine.textContent = 'Favorite a Kick channel first — the Kick clips browser lists their clips.'; return null; }
    if (mock && mock.chans) mock.chans.forEach(c => { if (!chans.some(x => x.login === c)) chans.push({ login: c, name: c }); });
    if (!KC.chan || !chans.some(c => c.login === KC.chan)) KC.chan = chans[0].login;
    let bd = document.getElementById('kcModal');
    if (!bd) {
      bd = msModal('kcModal', '<h2>Kick clips</h2>' +
        '<div class="cat-top"><span class="cp-modes" id="kcTabs"></span></div>' +
        '<div class="cat-top"><input type="search" id="kcQ" placeholder="Search title…" autocomplete="off" style="flex:1;min-width:140px">' +
        '<select id="kcSort" title="Sort"><option value="views">Top views</option><option value="newest">Newest</option><option value="shortest">Shortest</option><option value="longest">Longest</option><option value="az">A–Z</option></select></div>' +
        '<div class="cat-crumb" id="kcCrumb"></div><div class="cat-grid" id="kcGrid"></div>' +
        '<div class="actions"><span class="hint" id="kcSel" style="margin:0;flex:1"></span><button type="button" id="kcDl">Download selected</button><button type="button" id="kcQueue">Queue selected</button><button type="button" id="kcOpenGrid" class="primary">Open selected in a grid</button><button type="button" id="kcClose">Close</button></div>', 'ms-modal cat-modal');
      bd.querySelector('#kcTabs').addEventListener('click', (e) => {
        const b = e.target.closest('[data-c]');
        if (!b) return;
        KC.chan = b.dataset.c; KC.sel.clear(); kcPaintTabs(bd); kcLoad();
      });
      const grid = bd.querySelector('#kcGrid');
      try { if (typeof cbHovWire === 'function') cbHovWire(grid); } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:92', e); }
      let kcQT = null;
      bd.querySelector('#kcQ').addEventListener('input', (e) => { clearTimeout(kcQT); kcQT = setTimeout(() => { KC.q = e.target.value; kcPaint(); }, 250); });
      bd.querySelector('#kcSort').addEventListener('change', (e) => { KC.sort = e.target.value; kcPaint(); });
      grid.addEventListener('click', (e) => {
        const c = e.target.closest('.cat-card');
        if (!c || !c.dataset.u) return;
        window.DeckRangeSelection.toggleMap(grid, '.cat-card', KC.sel, e, c, u => KC.items.find(v => v.url === u) || { url: u, title: u }); kcPaint();
      });
      grid.addEventListener('dblclick', (e) => { const c = e.target.closest('.cat-card'); if (c && c.dataset.u) { bd.remove(); loadUrl(c.dataset.u, activeSlot); } });
      bd.querySelector('#kcQueue').addEventListener('click', (e) => {
        e.stopPropagation();
        const entries = [];
        KC.sel.forEach((it, u) => entries.push({ url: u, label: (it && it.title) || u }));
        if (typeof deckAddManyMenuOpen === 'function') {
          deckAddManyMenuOpen(e.currentTarget, entries, { emptyText: 'Select one or more clips first.' });
          return;
        }
        let n = 0;
        KC.sel.forEach((it, u) => { if (typeof deckQueueAddItem === 'function' && deckInQueue(u) < 0) { deckQueueAddItem(u, (it && it.title) || u); n++; } });
        try { saveQueue(); renderQueue(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:105', err); }
        errorLine.textContent = 'Queued ' + n + ' clip' + (n === 1 ? '' : 's') + '.';
      });
      bd.querySelector('#kcOpenGrid').addEventListener('click', () => {
        const urls = Array.from(KC.sel.keys());
        bd.remove();
        try {
          if (typeof dcOpenGrid === 'function') dcOpenGrid(urls, 'Kick clips:');
          else urls.slice(0, 4).forEach((u, i) => setTimeout(() => loadUrl(u, i), 100 + i * 150));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:114', e); }
        KC.sel.clear();
      });
      bd.querySelector('#kcDl').addEventListener('click', async () => {
        const urls = Array.from(KC.sel.keys());
        if (!urls.length) return;
        errorLine.textContent = 'Downloading ' + urls.length + ' clip' + (urls.length === 1 ? '' : 's') + '…';
        for (const u of urls) {
          const it = KC.sel.get(u) || {};
          if (it.mp4 && window.deck && window.deck.dlStart) {
            try { await window.deck.dlStart({ sourceUrl: it.mp4, name: String(it.title || 'kick clip').slice(0, 80) }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:124', e); }
          } else await cdDownloadClip(u, it.title);
        }
        errorLine.textContent = 'Clip downloads queued — see More ▸ Offline library.';
      });
      bd.querySelector('#kcClose').addEventListener('click', () => bd.remove());
    } else bd.classList.add('open');
    kcPaintTabs(bd);
    kcLoad(mock && mock.payload);
    return bd;
  }
  function kcPaintTabs(bd) {
    const chans = kcChannels();
    const el = (bd || document).querySelector('#kcTabs');
    if (el) el.innerHTML = chans.map(c => '<button type="button" class="cp-chip' + (c.login === KC.chan ? ' on' : '') + '" data-c="' + escHtml(c.login) + '">' + escHtml(c.name) + '</button>').join('');
  }
  async function kcDlPrompt(mock) {
    try {
      const raw = mock && mock.url ? mock.url : await askText('Download a clip', '', 'Paste a Twitch or Kick clip link — it saves into the offline library');
      if (!raw || !String(raw).trim()) return { ok: false };
      return cdDownloadClip(String(raw).trim(), 'clip', mock && mock.mock);
    } catch (e) { return { ok: false }; }
  }
  // Twitch clips modal: add a "Download selected" button when it opens (the
  // modal is owned by 69-clips-browse.js, so extend it without touching it).
  function kcWatchTwitchModal() {
    try {
      deckBodyObserve(() => {
        try {
          const bd = document.getElementById('cbModal');
          if (!bd || bd.querySelector('#cbDl')) return;
          const actions = bd.querySelector('.actions');
          if (!actions) return;
          const b = document.createElement('button');
          b.type = 'button'; b.id = 'cbDl'; b.textContent = 'Download selected';
          actions.insertBefore(b, actions.querySelector('#cbClose') || null);
          b.addEventListener('click', async () => {
            let urls = [];
            try { urls = Array.from(document.querySelectorAll('#cbGrid .cat-card.on')).map(c => c.dataset.u).filter(Boolean); } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:162', e); }
            if (!urls.length) { errorLine.textContent = 'Select Twitch clips first (click them).'; return; }
            errorLine.textContent = 'Downloading ' + urls.length + ' clip' + (urls.length === 1 ? '' : 's') + '…';
            for (const u of urls) {
              let t = u;
              try { const card = document.querySelector('#cbGrid .cat-card[data-u="' + u.replace(/"/g, '') + '"]'); t = (card && card.dataset.t) || u; } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:167', e); }
              await cdDownloadClip(u, t);
            }
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:171', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:173', e); }
  }
  kcWatchTwitchModal();
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#kcBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'kcBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Kick clips…'; b.addEventListener('click', () => kcOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push(
        { label: 'Kick clips: best per followed channel…', run: () => kcOpen(), hay: 'kick clip best top funny moments' },
        { label: 'Download a Twitch / Kick clip…', run: () => kcDlPrompt(), hay: 'download clip mp4 offline save twitch kick' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:187', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      kickClipsOpen: (mock) => { kcOpen(mock); return true; },
      kickClipsFilter: (q, sort) => { if (q !== undefined) KC.q = q; if (sort) KC.sort = sort; kcPaint(); return kcFiltered().length; },
      kickClipsOf: (channel, limit) => window.deck.kickClips({ channel, limit: limit || 24 }),
      kickClipsState: () => ({ chan: KC.chan, n: KC.items.length, sel: KC.sel.size }),
      clipDownload: (u, t, mock) => cdDownloadClip(u, t, mock),
      clipDlPrompt: (mock) => kcDlPrompt(mock)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('121-clips-dl-kick:198', e); }
