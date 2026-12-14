  // ═══ Private slots + cookie containers ═══
  // Private: s.private sticks to the same item across reloads (07), never to
  // a new URL. While set, nothing is recorded: watch log / resume / watched
  // marks (10), recent + URL history + last URL (07), watch-time stats (33),
  // chat day-logs (60). Enabling scrubs the URL from recent, resume and the
  // watch log first. Past aggregate stats stay (they hold no URLs).
  // Containers: named cookie jars persist:deck-<platform>-<name> for separate
  // sign-ins per platform. Sign-in windows open inside a container, the
  // YouTube page-player webview uses the slot's container, and cookies copy
  // one way between a container and the main session — iframe players share
  // the main session, so "Use in players" activates a container's login there.
  const PC = { painted: {} };
  function lfPrivateUrl(url) {
    try {
      const c = deckCanonUrl(url);
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (s && s.private && s.url && deckCanonUrl(s.url) === c) return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:20', e); }
    return false;
  }
  function lfPrivateScrub(url) {
    try { if (deckCanonUrl(localStorage.getItem('deck_last_url') || '') === deckCanonUrl(url)) localStorage.removeItem('deck_last_url'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:24', e); }
    try {
      const c = deckCanonUrl(url);
      recent = recent.filter(r => { try { return deckCanonUrl(r.url) !== c; } catch (e) { return r.url !== url; } });
      saveRecent();
      try { renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:29', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:30', e); }
    try {
      const m = loadResumeMap();
      [resumeKeyFor(url), String(url)].forEach(k => { if (m[k]) delete m[k]; });
      saveResumeMap(m);
      try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:35', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:36', e); }
    try {
      const m = deckWatchLoad();
      const k = resumeKeyFor(url);
      if (m[k]) { delete m[k]; deckWatchSave(m); }
      try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:41', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:42', e); }
  }
  function lfPrivateSet(i, on) {
    const s = slots[i];
    if (!s) return false;
    s.private = !!on;
    if (on && s.url) lfPrivateScrub(s.url);
    try { if (s.parsed?.kind === 'website' && typeof rebuildSlotMedia === 'function') rebuildSlotMedia(i); } catch (_e) { deckDebugCatch('64-private-containers', _e); }
    try { persistLayoutCrash(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:49', e); }
    try { lfPrivatePaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:50', e); }
    return !!s.private;
  }
  function lfPrivatePaint() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const fr = frames[i];
        if (!fr) continue;
        const on = !!(slots[i] && slots[i].private);
        let pill = fr.querySelector('.priv-pill');
        if (on && !pill) {
          pill = document.createElement('span');
          pill.className = 'priv-pill';
          pill.textContent = 'PRIVATE';
          pill.title = 'Private slot — no history, resume, stats or chat logs. /private off to leave.';
          fr.appendChild(pill);
        } else if (!on && pill) pill.remove();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:68', e); }
  }
  deckEvery(5000, lfPrivatePaint);
  setTimeout(lfPrivatePaint, 2000);

  // ——— Containers ———
  const CONT_KEY = 'deck_containers_v1';
  const CONT_LOGIN = { twitch: 'https://www.twitch.tv/login', youtube: 'https://accounts.google.com/', kick: 'https://kick.com/login' };
  const CONT_DOMAINS = { twitch: ['twitch.tv'], youtube: ['youtube.com', 'google.com'], kick: ['kick.com'] };
  function lfContAll() {
    try {
      const o = JSON.parse(localStorage.getItem(CONT_KEY) || '{}') || {};
      return { names: o.names || {}, slot: o.slot || {}, fav: o.fav || {} };
    } catch (e) { return { names: {}, slot: {}, fav: {} }; }
  }
  function lfContSave(o) { try { localStorage.setItem(CONT_KEY, JSON.stringify(o)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:83', e); } }
  function lfContClean(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24); }
  function lfContNames(platform) {
    const all = lfContAll();
    const customs = (all.names[platform] || []).filter(Boolean);
    return ['main'].concat(customs.filter(n => n !== 'main'));
  }
  function lfContPlatformOfSlot(i) {
    try {
      const s = slots[i];
      const k = s && s.parsed && s.parsed.kind;
      if (!k) return null;
      if (k.indexOf('twitch') === 0) return 'twitch';
      if (k.indexOf('youtube') === 0) return 'youtube';
      if (k.indexOf('kick') === 0) return 'kick';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:98', e); }
    return null;
  }
  function lfContFavKey(url) { try { return deckCanonUrl(url); } catch (e) { return String(url || ''); } }
  function lfContainerName(platform, i) {
    try {
      const all = lfContAll();
      const so = all.slot[String(i)] || {};
      if (so[platform] && lfContNames(platform).indexOf(so[platform]) >= 0) return so[platform];
      const s = slots[i];
      if (s && s.url) {
        const fo = all.fav[lfContFavKey(s.url)] || {};
        if (fo[platform] && lfContNames(platform).indexOf(fo[platform]) >= 0) return fo[platform];
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:112', e); }
    return 'main';
  }
  function lfContainerPartition(platform, i) {
    const n = lfContainerName(platform, i);
    if (!n || n === 'main') return null;
    return 'persist:deck-' + lfContClean(platform) + '-' + lfContClean(n);
  }
  // The login/follow windows must use the same jar as the players: the active
  // slot's container for that platform (null = the main session).
  function lfActivePartition(platform) {
    try {
      const i = (typeof activeSlot === 'number') ? activeSlot : 0;
      return lfContainerPartition(platform, i);
    } catch (e) { return null; }
  }
  async function lfContCount(platform, name) {
    try {
      if (!window.deck || !window.deck.containerCookies) return null;
      const r = await window.deck.containerCookies({ op: 'count', platform, name });
      return r && r.ok ? r.cookies : null;
    } catch (e) { return null; }
  }
  function lfContOpen() {
    const plats = ['twitch', 'youtube', 'kick'];
    const bd = msModal('lfContModal', '<h2>Cookie containers</h2><p class="hint">Separate sign-ins per platform — e.g. two Twitch accounts. Sign-in windows open inside a container; the YouTube page player uses the slot’s container. Embed players share the main session, so use <b>Use in players</b> to activate a container’s login there (or <b>Save here</b> to store the players’ login into a container).</p><div id="lfContBody"></div><div class="actions"><button type="button" class="primary" id="lfContClose">Done</button></div>', 'ms-modal');
    const paint = async () => {
      const body = bd.querySelector('#lfContBody');
      const all = lfContAll();
      body.innerHTML = '';
      for (const p of plats) {
        const sec = document.createElement('div');
        sec.innerHTML = '<div class="menu-group-label">' + ({ twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick' }[p] || p) + '</div><div class="ev-list"></div><div class="row" style="gap:6px;margin-top:4px"><input type="text" aria-label="New ' + p + ' container name" placeholder="New container name" autocomplete="off" style="flex:1"><button type="button">Add</button></div>';
        const list = sec.querySelector('.ev-list');
        for (const n of lfContNames(p)) {
          const row = document.createElement('div');
          row.className = 'nch-row';
          row.dataset.p = p; row.dataset.n = n;
          row.innerHTML = '<b></b><em class="lp-s">…</em><span class="tg-sp"></span>' +
            (n === 'main' ? '' :
              '<button type="button" data-a="login">Sign in</button><button type="button" data-a="use">Use in players</button><button type="button" data-a="save">Save here</button><button type="button" data-a="clear">Clear</button><button type="button" data-a="del">×</button>');
          row.querySelector('b').textContent = (n === 'main' ? 'Main session' : n);
          list.appendChild(row);
          lfContCount(p, n).then(c => { try { row.querySelector('em').textContent = (c == null ? '' : (n === 'main' ? '— ' : '') + c + ' cookie' + (c === 1 ? '' : 's')) + (n === 'main' ? (c == null ? '' : ' · ') + 'used by embedded players' : ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:155', e); } });
        }
        const inp = sec.querySelector('input');
        sec.querySelector('button').addEventListener('click', () => {
          const n = lfContClean(inp.value);
          if (!n || n === 'main') return;
          const a2 = lfContAll();
          a2.names[p] = (a2.names[p] || []).concat(n).filter((v, j, arr) => arr.indexOf(v) === j);
          lfContSave(a2); paint();
        });
        body.appendChild(sec);
      }
      const cur = document.createElement('div');
      cur.innerHTML = '<div class="menu-group-label">This slot</div><div class="hint" id="lfContSlot"></div>';
      body.appendChild(cur);
      const i = activeSlot, s = slots[i], plat = lfContPlatformOfSlot(i);
      cur.querySelector('#lfContSlot').textContent = !s ? 'Slot ' + (i + 1) + ' is empty.' : (!plat ? 'Slot ' + (i + 1) + ' is not a Twitch/YouTube/Kick slot.' : 'Slot ' + (i + 1) + ' (' + plat + ') uses: ' + lfContainerName(plat, i));
      if (s && plat) {
        const sel = document.createElement('select');
        lfContNames(plat).forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = n === 'main' ? 'main session' : n; sel.appendChild(o); });
        sel.value = lfContainerName(plat, i);
        sel.addEventListener('change', () => {
          const a3 = lfContAll();
          a3.slot[String(i)] = a3.slot[String(i)] || {};
          if (sel.value === 'main') delete a3.slot[String(i)][plat]; else a3.slot[String(i)][plat] = sel.value;
          lfContSave(a3);
          errorLine.textContent = 'Slot ' + (i + 1) + ' container: ' + sel.value + (sel.value === 'main' ? '.' : ' (sign-ins + page player; embeds still use the main session until “Use in players”).');
        });
        cur.appendChild(sel);
      }
    };
    paint();
    bd.querySelector('#lfContBody').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const row = b.closest('.nch-row');
      const p = row.dataset.p, n = row.dataset.n;
      const part = n === 'main' ? 'main' : ('persist:deck-' + lfContClean(p) + '-' + lfContClean(n));
      const doms = CONT_DOMAINS[p] || [];
      if (b.dataset.a === 'login') {
        const r = await window.deck.containerLogin({ partition: part, url: CONT_LOGIN[p] });
        errorLine.textContent = r && r.ok ? 'Sign in to ' + p + ' as “' + n + '” in the window that opened.' : 'Sign-in window failed: ' + ((r && r.error) || 'unknown');
      } else if (b.dataset.a === 'use') {
        let total = 0;
        for (const d of doms) { const r = await window.deck.containerCookies({ op: 'copy', from: part, to: 'main', domain: d }); if (r && r.ok) total += r.copied; }
        errorLine.textContent = total ? '“' + n + '” is now the login the players see (' + total + ' cookies). Reload the slot.' : '“' + n + '” has no ' + p + ' login yet — Sign in first.';
      } else if (b.dataset.a === 'save') {
        let total = 0;
        for (const d of doms) { const r = await window.deck.containerCookies({ op: 'copy', from: 'main', to: part, domain: d }); if (r && r.ok) total += r.copied; }
        errorLine.textContent = total ? 'Saved the players’ ' + p + ' login into “' + n + '” (' + total + ' cookies).' : 'The players hold no ' + p + ' login to save.';
      } else if (b.dataset.a === 'clear') {
        if (!(await deckConfirm('Sign out of “' + n + '”?', 'Forgets every ' + p + ' cookie in this container — you will need to sign in there again.', 'Forget cookies'))) return;
        await window.deck.containerCookies({ op: 'clear', platform: p, name: n });
        paint();
      } else if (b.dataset.a === 'del') {
        if (!(await deckConfirm('Delete container “' + n + '”?', 'Its ' + p + ' sign-in is forgotten too.', 'Delete'))) return;
        await window.deck.containerCookies({ op: 'clear', platform: p, name: n });
        const a4 = lfContAll();
        a4.names[p] = (a4.names[p] || []).filter(x => x !== n);
        lfContSave(a4); paint();
      }
    });
    bd.querySelector('#lfContClose').addEventListener('click', () => bd.remove());
    return bd;
  }

  // ——— Menu, palette, shortcuts ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#lfPrivBtn')) {
        [['lfPrivBtn', 'Private slot: on / off', () => { lfPrivateSet(activeSlot, !(slots[activeSlot] && slots[activeSlot].private)); errorLine.textContent = slots[activeSlot] && slots[activeSlot].private ? 'Slot ' + (activeSlot + 1) + ' is private — no history, resume, stats or chat logs.' : 'Slot ' + (activeSlot + 1) + ' is no longer private.'; }],
         ['lfContBtn', 'Cookie containers: separate sign-ins…', () => lfContOpen()]].forEach(([id, t, fn]) => {
          const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b);
        });
      }
      [
        { label: 'Private slot: on / off (no history, resume, stats)', run: () => { lfPrivateSet(activeSlot, !(slots[activeSlot] && slots[activeSlot].private)); }, hay: 'private incognito history resume stats' },
        { label: 'Cookie containers: separate sign-ins per platform…', run: () => lfContOpen(), hay: 'container account signin login twitch second partition' }
      ].forEach(x => deckPaletteExtra.push(x));
      if (!DECK_SC.defs.some(x => x.id === 'private-slot')) DECK_SC.defs.push({ id: 'private-slot', label: 'Private slot on/off', def: '' });
      deckRebuildShortcutIndex();
      const __runPc = deckRunAction;
      deckRunAction = function(id) {
        if (id === 'private-slot') { lfPrivateSet(activeSlot, !(slots[activeSlot] && slots[activeSlot].private)); return true; }
        return __runPc.apply(this, arguments);
      };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:242', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      privateSet: (i, on) => lfPrivateSet(i, on),
      privateUrl: (u) => lfPrivateUrl(u),
      privateSlots: () => slots.map((s, i) => (s && s.private) ? i : -1).filter(i => i >= 0),
      contNames: (p) => lfContNames(p),
      contAdd: (p, n) => { n = lfContClean(n); if (!n || n === 'main') return null; const a = lfContAll(); a.names[p] = (a.names[p] || []).concat(n).filter((v, j, arr) => arr.indexOf(v) === j); lfContSave(a); return n; },
      contDel: (p, n) => { const a = lfContAll(); a.names[p] = (a.names[p] || []).filter(x => x !== n); lfContSave(a); return true; },
      contSlot: (i, p, n) => { const a = lfContAll(); a.slot[String(i)] = a.slot[String(i)] || {}; if (!n || n === 'main') delete a.slot[String(i)][p]; else a.slot[String(i)][p] = n; lfContSave(a); return lfContainerName(p, i); },
      contName: (p, i) => lfContainerName(p, i),
      contPartition: (p, i) => lfContainerPartition(p, i),
      contActivePartition: (p) => lfActivePartition(p),
      contCount: (p, n) => lfContCount(p, n),
      contOpen: () => { lfContOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('64-private-containers:259', e); }
