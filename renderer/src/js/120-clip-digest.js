  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("clip-digests",run,["library"]);else run();})(function(){
  // ═══ Clip-of-the-day digest ═══
  // One standout clip per day from followed Twitch + Kick channels (top clips
  // of the week, deterministic pick per date so every launch agrees), cached
  // per day. Play, queue, or download it straight into the offline library.
  const CD = { busy: false, pick: null, err: null, pool: [] };
  function cdGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function cdPut(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:7', e); } }
  function cdDayKey(d) { const t = d || new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  function cdChannels() {
    const tw = [], kick = [];
    try {
      (favorites || []).forEach(f => {
        let p = null;
        try { p = parseUrl(f.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:14', e); }
        if (!p || !p.channel) return;
        if (p.kind === 'twitch') { const l = p.channel.toLowerCase(); if (!tw.includes(l)) tw.push(l); }
        if (p.kind === 'kick') { const l = p.channel.toLowerCase(); if (!kick.includes(l)) kick.push(l); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:19', e); }
    return { tw, kick };
  }
  async function cdPool(mock) {
    const out = [];
    const { tw, kick } = cdChannels();
    const jobs = [];
    tw.slice(0, 8).forEach(login => jobs.push((async () => {
      try {
        const r = mock ? { ok: true, clips: (mock.tw || []) } : await window.deck.twClips({ login, period: 'week', first: 10 });
        ((r && r.clips) || []).slice(0, 6).forEach(c => out.push({ plat: 'twitch', login, title: c.title, url: c.url, thumb: c.thumb, views: c.views || 0, game: c.game || '' }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:30', e); }
    })()));
    kick.slice(0, 8).forEach(ch => jobs.push((async () => {
      try {
        const r = mock ? { ok: true, clips: (mock.kick || []) } : await window.deck.kickClips({ channel: ch, limit: 10 });
        ((r && r.clips) || []).slice(0, 6).forEach(c => out.push({ plat: 'kick', login: ch, title: c.title, url: c.url, thumb: c.thumb, views: c.views || 0, game: '' }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:36', e); }
    })()));
    await Promise.all(jobs);
    return out;
  }
  function cdPick(pool, day) {
    if (!pool.length) return null;
    let h = 0;
    String(day).split('').forEach(c => { h = ((h * 31) + c.charCodeAt(0)) >>> 0; });
    const ranked = pool.slice().sort((a, b) => (b.views || 0) - (a.views || 0));
    return ranked[h % ranked.length];
  }
  async function cdToday(mock) {
    const day = cdDayKey();
    if (!mock) {
      try {
        const hit = JSON.parse(cdGet('deck_clipday_v1', '{}') || '{}');
        if (hit && hit.day === day && hit.pick) return hit.pick;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:54', e); }
    }
    const pool = await cdPool(mock);
    CD.pool = pool;
    const pick = cdPick(pool, day);
    if (pick && !mock) cdPut('deck_clipday_v1', { day, pick });
    return pick;
  }
  async function cdOpen(mock) {
    const chans = cdChannels();
    if (!mock && !chans.tw.length && !chans.kick.length) { errorLine.textContent = 'Favorite a Twitch or Kick channel first — the clip digest picks from their top clips.'; return null; }
    const bd = msModal('cdModal', '<h2>Clip of the day</h2>' +
      '<div class="ev-list" id="cdBody"><div class="ms-empty">Picking today’s clip…</div></div>' +
      '<div class="actions"><button type="button" id="cdPlay">Play</button><button type="button" id="cdQueue">Queue</button><button type="button" id="cdDl">Download</button><button type="button" class="primary" id="cdClose">Close</button></div>', 'ms-modal');
    const paint = (pick) => {
      try { if (typeof deckHoverStop === 'function') deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:69', e); }
      const body = bd.querySelector('#cdBody');
      if (!pick) { body.innerHTML = '<div class="ms-empty">No clips this week — try again tomorrow.</div>'; return; }
      const pickMeta = (pick.plat === 'kick' ? 'Kick · ' : 'Twitch · ') + pick.login + (pick.game ? ' · ' + pick.game : '') + (pick.views ? ' · ' + pick.views + ' views' : '');
      body.innerHTML = '<div class="cd-hero">' +
        (pick.thumb ? '<img loading="lazy" decoding="async" alt="" src="' + escHtml(pick.thumb) + '" data-remove-on-error="1">' : '') +
        '<div><b></b><span class="lp-s">' + escHtml(pickMeta) + ' · ' + escHtml(cdDayKey()) + '</span></div></div>';
      body.querySelector('b').textContent = pick.title || pick.url;
      bd._pick = pick;
    };
    CD.busy = true;
    try { paint(await cdToday(mock)); }
    catch (e) { paint(null); }
    CD.busy = false;
    const act = (fn) => { const p = bd._pick; if (!p) return; try { fn(p); } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:82', e); } };
    bd.querySelector('#cdPlay').addEventListener('click', () => act(p => { bd.remove(); loadUrl(p.url, activeSlot); }));
    bd.querySelector('#cdQueue').addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      act(p => {
        if (typeof deckAddMenuOpen === 'function') { deckAddMenuOpen(btn, p.url, p.title || p.url); return; }
        if (typeof deckQueueAddItem === 'function' && deckInQueue(p.url) < 0) { deckQueueAddItem(p.url, p.title || p.url); try { saveQueue(); renderQueue(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:85', err); } }
        errorLine.textContent = 'Queued today’s clip.';
      });
    });
    bd.querySelector('#cdDl').addEventListener('click', () => act(async (p) => {
      try {
        if (typeof cdDownloadClip === 'function') await cdDownloadClip(p.url, p.title);
        else errorLine.textContent = 'Clip downloads need the app bridge.';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:92', e); }
    }));
    bd.querySelector('#cdClose').addEventListener('click', () => bd.remove());
    // Hover-play: the hero clip plays muted inside its thumbnail.
    try {
      if (typeof deckHoverWire === 'function') deckHoverWire(bd.querySelector('#cdBody'), {
        cardSel: '.cd-hero', imgSel: 'img',
        urlOf: () => { try { return (bd._pick && bd._pick.url) || null; } catch (e) { return null; } },
        itemOf: () => { try { return bd._pick || null; } catch (e) { return null; } }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:102', e); }
    return bd;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#cdBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'cdBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Clip of the day…'; b.addEventListener('click', () => cdOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'Clip of the day…', run: () => cdOpen(), hay: 'clip day digest best funny moment daily' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:113', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      clipDay: (mock) => cdOpen(mock),
      clipDayPick: (mock) => cdToday(mock),
      clipDayCache: () => { try { return JSON.parse(cdGet('deck_clipday_v1', '{}') || '{}'); } catch (e) { return {}; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('120-clip-digest:121', e); }

  });
