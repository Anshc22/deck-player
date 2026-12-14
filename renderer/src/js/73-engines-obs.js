  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("external-engines",run);else run();})(function(){
  // ═══ Custom search engines + OBS WebSocket ═══
  // Engines: user {name, url with %s} rows in Ctrl+K for any query ≥3 chars;
  // open in a Deck slot or the system browser. OBS: minimal v5 client —
  // scene follows the active slot (template {n} {label}), auth handshake,
  // backoff reconnect, test button. Pure helpers (tested).
  const ENG_KEY = 'deck_search_engines_v1';
  function engAll() { try { return JSON.parse(localStorage.getItem(ENG_KEY) || '[]') || []; } catch (e) { return []; } }
  function engSave(l) { try { localStorage.setItem(ENG_KEY, JSON.stringify(l.slice(0, 20))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:8', e); } }
  // Pure (tested): engine + query → final URL (%s or appended).
  function engUrl(e, q) {
    const t = String((e && e.url) || '').trim();
    if (!/^https?:\/\//i.test(t)) return null;
    q = String(q || '');
    return /%s/i.test(t) ? t.replace(/%s/i, encodeURIComponent(q)) : t + encodeURIComponent(q);
  }
  function engItems(q) {
    q = String(q || '').trim();
    if (q.length < 3 || /^https?:/i.test(q)) return [];
    return engAll().slice(0, 5).map(e => ({ url: engUrl(e, q), name: e.name, inDeck: e.inDeck !== false }))
      .filter(x => x.url).map(x => Object.assign({ label: 'Search ' + x.name + ': ' + q }, x));
  }
  const __bpiEng = buildPaletteItems;
  buildPaletteItems = function(q) {
    const r = __bpiEng.apply(this, arguments);
    try {
      const items = engItems(q);
      if (items.length && Array.isArray(paletteItems)) {
        items.forEach(it => paletteItems.push({
          label: it.label, icon: 'search', __gs: 'commands',
          run: () => {
            if (it.inDeck) { input.value = it.url; loadUrl(it.url, activeSlot); }
            else if (window.deck && window.deck.openExternal) window.deck.openExternal(it.url);
          }
        }));
        try { buildPaletteItems._eng = items.length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:35', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:37', e); }
    return r;
  };
  function engOpen() {
    const bd = msModal('engModal', '<h2>Search engines</h2><p class="hint">Extra rows in Ctrl+K. URL needs %s where the query goes (else it is appended). Open in a Deck slot, or the system browser.</p><div class="ev-list" id="engList"></div><div class="actions"><button type="button" id="engAdd">Add engine</button><button type="button" class="primary" id="engClose">Done</button></div>', 'ms-modal');
    const paint = () => {
      const list = engAll();
      bd.querySelector('#engList').innerHTML = list.length ? list.map((e, j) => '<div class="nch-row" data-j="' + j + '"><b></b><em class="lp-s"></em><span class="tg-sp"></span><button type="button" data-a="deck">Deck slot</button><button type="button" data-a="ext">Browser</button><button type="button" data-a="del">×</button></div>').join('') : '<div class="ms-empty">None yet. Try MDN, npm, Steam.</div>';
      bd.querySelectorAll('.nch-row').forEach((row, j) => {
        const e = list[j];
        row.querySelector('b').textContent = e.name;
        const em = row.querySelector('em');
        em.textContent = '';
        const uBtn = typeof deckUrlIconEl === 'function' ? deckUrlIconEl(e.url, { cls: 'eng-url-ic' }) : null;
        if (uBtn) em.appendChild(uBtn);
        else em.textContent = String(e.url).slice(0, 60);
        row.querySelector('[data-a="deck"]').textContent = e.inDeck !== false ? 'Deck slot ✓' : 'Deck slot';
        row.querySelector('[data-a="ext"]').textContent = e.inDeck !== false ? 'Browser' : 'Browser ✓';
      });
    };
    paint();
    bd.querySelector('#engAdd').addEventListener('click', async () => {
      const name = await askText('Engine name', 'MDN');
      if (!name) return;
      const url = await askText('Search URL (%s = query)', 'https://developer.mozilla.org/search?q=%s');
      if (!url || !/^https?:\/\//i.test(url)) { errorLine.textContent = 'Needs an http(s) URL.'; return; }
      const list = engAll();
      list.push({ id: Date.now().toString(36), name: String(name).slice(0, 30), url: String(url).slice(0, 300), inDeck: true });
      engSave(list); paint();
    });
    bd.querySelector('#engList').addEventListener('click', (e) => {
      const row = e.target.closest('.nch-row'), b = e.target.closest('[data-a]');
      if (!row || !b) return;
      const list = engAll(), it = list[+row.dataset.j];
      if (!it) return;
      if (b.dataset.a === 'del') { list.splice(+row.dataset.j, 1); engSave(list); paint(); }
      else { it.inDeck = b.dataset.a === 'deck'; engSave(list); paint(); }
    });
    bd.querySelector('#engClose').addEventListener('click', () => bd.remove());
    return bd;
  }

  // ——— OBS WebSocket v5 ———
  const OBS = { ws: null, want: false, retry: 0, timer: 0, lastScene: null };
  function obsCfg() {
    try { return Object.assign({ on: false, host: '127.0.0.1', port: 4455, pass: '', tpl: 'Deck S{n}' }, JSON.parse(localStorage.getItem('deck_obs_v1') || '{}')); } catch (e) { return { on: false, host: '127.0.0.1', port: 4455, pass: '', tpl: 'Deck S{n}' }; }
  }
  function obsSaveCfg(o) { try { localStorage.setItem('deck_obs_v1', JSON.stringify(o)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:80', e); } }
  // Pure (tested): scene name from template {n} {label}.
  function obsScene(tpl, n, label) {
    return String(tpl || 'Deck S{n}').replace(/\{n\}/g, String(n)).replace(/\{label\}/g, String(label || '').slice(0, 60));
  }
  // Pure (tested, async): v5 auth response from password/salt/challenge.
  async function obsAuth(pw, salt, challenge) {
    const enc = new TextEncoder();
    const sha = (bytes) => crypto.subtle.digest('SHA-256', bytes);
    const b64 = (buf) => { const bs = new Uint8Array(buf); let s = ''; for (let i = 0; i < bs.length; i++) s += String.fromCharCode(bs[i]); return btoa(s); };
    const unb64 = (x) => { const bin = atob(x); const bs = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bs[i] = bin.charCodeAt(i); return bs; };
    const secret = b64(await sha(enc.encode(String(pw || '') + String(salt || ''))));
    const sb = unb64(secret), cb = enc.encode(String(challenge || ''));
    const both = new Uint8Array(sb.length + cb.length);
    both.set(sb, 0); both.set(cb, sb.length);
    return b64(await sha(both));
  }
  function obsStatus(t) {
    try {
      const els = document.querySelectorAll('#obsStatus');
      els.forEach(el => { el.textContent = String(t).charAt(0).toUpperCase() + String(t).slice(1); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:101', e); }
    try { errorLine.textContent = 'OBS: ' + t; } catch (err) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:102', err); }
  }
  function obsConnect(manual) {
    const c = obsCfg();
    if (manual) { c.on = true; obsSaveCfg(c); }
    OBS.want = true; OBS.retry = 0;
    obsOpen();
  }
  function obsDisconnect(manual) {
    if (manual) { const c = obsCfg(); c.on = false; obsSaveCfg(c); }
    OBS.want = false;
    clearTimeout(OBS.timer);
    try { if (OBS.ws) OBS.ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:114', e); }
    OBS.ws = null;
    obsStatus('disconnected');
  }
  function obsOpen() {
    const c = obsCfg();
    if (!c.on && !OBS.want) return;
    OBS.want = true;
    try { if (OBS.ws) OBS.ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:122', e); }
    let ws = null;
    try { ws = new WebSocket('ws://' + c.host + ':' + (c.port | 0 || 4455)); } catch (e) { obsFail('bad address'); return; }
    OBS.ws = ws;
    ws.onopen = () => { obsStatus('connected, waiting for OBS hello…'); };
    ws.onclose = () => {
      if (OBS.ws === ws) OBS.ws = null;
      if (!OBS.want) return;
      const wait = Math.min(30000, 5000 * Math.pow(2, Math.min(3, OBS.retry++)));
      obsStatus('reconnecting in ' + Math.round(wait / 1000) + 's…');
      clearTimeout(OBS.timer);
      OBS.timer = setTimeout(() => { if (OBS.want) obsOpen(); }, wait);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:135', e); } };
    ws.onmessage = async (ev) => {
      let m = null;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || m.op == null) return;
      if (m.op === 0) {
        const auth = m.d && m.d.authentication;
        let resp = null;
        if (auth) {
          try { resp = await obsAuth(c.pass, auth.salt, auth.challenge); }
          catch (e) { obsFail('auth error'); return; }
        }
        try { ws.send(JSON.stringify({ op: 1, d: Object.assign({ rpcVersion: 1 }, resp ? { authentication: resp } : {}) })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:147', e); }
      } else if (m.op === 2) {
        obsStatus('linked — scenes follow the active slot');
        OBS.retry = 0;
        obsPush();
      }
    };
  }
  function obsFail(t) { obsStatus(t); OBS.want = false; try { if (OBS.ws) OBS.ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:155', e); } OBS.ws = null; }
  function obsPush() {
    try {
      if (!OBS.ws || OBS.ws.readyState !== 1) return false;
      const s = slots[activeSlot];
      const name = obsScene(obsCfg().tpl, activeSlot + 1, (s && s.label) || '');
      const now = Date.now();
      if (name === OBS.lastScene || now - (OBS.lastAt || 0) < 1200) return true;
      OBS.lastAt = now;
      OBS.lastScene = name;
      OBS.ws.send(JSON.stringify({ op: 6, d: { requestType: 'SetCurrentProgramScene', requestId: 'deck' + Date.now(), requestData: { sceneName: name } } }));
      return true;
    } catch (e) { return false; }
  }
  try {
    deckHookAfter('setActiveSlot', '73-obs-scene', () => {
      try { if (OBS.want) { OBS.lastScene = null; obsPush(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:173', e); }
    }, { order: 70 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:176', e); }
  function obsOpenDlg() {
    const c = obsCfg();
    const bd = msModal('obsModal', '<h2>OBS WebSocket</h2>' +
      '<label class="mp-t obs-on"><input type="checkbox" id="obsOn"> Switch OBS scenes with the active slot</label>' +
      '<p class="hint">In OBS: Tools → WebSocket Server Settings → Enable, port 4455 (and a password). Scene names come from the template.</p>' +
      '<div class="obs-grid"><label for="obsHost">Host</label><input type="text" id="obsHost" autocomplete="off">' +
      '<label for="obsPort">Port</label><input type="number" id="obsPort">' +
      '<label for="obsPass">Password</label><input type="password" id="obsPass" autocomplete="off">' +
      '<label for="obsTpl">Scene template</label><input type="text" id="obsTpl" autocomplete="off" placeholder="Deck S{n}">' +
      '<span>Status</span><span class="hint" id="obsStatus" style="margin:0"></span></div>' +
      '<div class="actions"><button type="button" id="obsTest">Test scene now</button><button type="button" id="obsClose">Done</button></div>', 'ms-modal obs-modal');
    bd.querySelector('#obsHost').value = c.host; bd.querySelector('#obsPort').value = c.port;
    bd.querySelector('#obsPass').value = c.pass; bd.querySelector('#obsTpl').value = c.tpl;
    bd.querySelector('#obsOn').checked = !!c.on;
    bd.querySelector('#obsStatus').textContent = (OBS.ws && OBS.ws.readyState === 1) ? 'Connected' : 'Not connected';
    // Every edit is saved right away, so Esc / the backdrop / × never lose anything.
    const save = () => obsSaveCfg({ on: bd.querySelector('#obsOn').checked, host: bd.querySelector('#obsHost').value.trim() || '127.0.0.1', port: +bd.querySelector('#obsPort').value || 4455, pass: bd.querySelector('#obsPass').value, tpl: bd.querySelector('#obsTpl').value || 'Deck S{n}' });
    ['obsHost', 'obsPort', 'obsPass', 'obsTpl'].forEach(id => { const el = bd.querySelector('#' + id); el.addEventListener('input', save); el.addEventListener('change', save); });
    bd.querySelector('#obsOn').addEventListener('change', () => {
      const was = obsCfg().on;
      save();
      if (bd.querySelector('#obsOn').checked && !was) obsConnect(true);
      if (!bd.querySelector('#obsOn').checked && was) obsDisconnect(true);
    });
    bd.querySelector('#obsTest').addEventListener('click', () => { save(); obsConnect(true); bd.querySelector('#obsOn').checked = true; });
    bd.querySelector('#obsClose').addEventListener('click', () => { save(); bd.remove(); });
    return bd;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#obsBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'obsBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'OBS: scenes follow the active slot…'; b.addEventListener('click', () => obsOpenDlg()); menu.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'OBS WebSocket: scenes follow the active slot…', run: () => obsOpenDlg(), hay: 'obs websocket scene switch stream' });
      deckPaletteExtra.push({ label: 'Search engines for Ctrl+K…', run: () => engOpen(), hay: 'search engine custom mdn palette' });
      if (obsCfg().on) setTimeout(() => obsOpen(), 8000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:215', e); }
  })();
  try {
    const ob = document.getElementById('obsOpenBtn');
    if (ob && !ob.dataset.eg) { ob.dataset.eg = '1'; ob.addEventListener('click', () => obsOpenDlg()); }
    const eb = document.getElementById('engOpenBtn');
    if (eb && !eb.dataset.eg) { eb.dataset.eg = '1'; eb.addEventListener('click', () => engOpen()); }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:222', e); }
  try {
    Object.assign(window.__deck25, {
      engAdd: (e) => { const l = engAll(); l.push(e); engSave(l); return l.length; },
      engList: () => engAll(), engClear: () => engSave([]),
      engUrl: (e, q) => engUrl(e, q), engItems: (q) => engItems(q),
      engOpen: () => { engOpen(); return true; },
      obsScene: (t, n, l) => obsScene(t, n, l),
      obsAuth: (p, s, c) => obsAuth(p, s, c),
      obsCfg: (o) => { if (o !== undefined) obsSaveCfg(Object.assign(obsCfg(), o)); return obsCfg(); },
      obsPush: () => obsPush(), obsOpen: () => { obsOpenDlg(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('73-engines-obs:234', e); }

  });
