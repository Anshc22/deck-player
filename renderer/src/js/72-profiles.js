  // ═══ Time / location profiles ═══
  // Named walls applied automatically: by time window (incl. overnight) or
  // by local network (SSID-safe fingerprint: non-internal IPv4s + interface
  // names, labeled by you — no public-IP lookup). First match wins; applies
  // once per match (tracked), re-arms when nothing matches.
  const PRF = { last: null };
  const PRF_KEY = 'deck_time_profiles_v1', NET_KEY = 'deck_net_names_v1';
  function prfAll() { try { return JSON.parse(localStorage.getItem(PRF_KEY) || '[]') || []; } catch (e) { return []; } }
  function prfSave(l) { try { localStorage.setItem(PRF_KEY, JSON.stringify(l.slice(0, 20))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:9', e); } }
  function prfNets() { try { return JSON.parse(localStorage.getItem(NET_KEY) || '{}') || {}; } catch (e) { return {}; } }
  // Pure (tested): HH:MM window contains now (overnight ok).
  function prfInWindow(from, to, now) {
    const hm = (s) => { const m = String(s || '').match(/^(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : null; };
    const f = hm(from), t = hm(to);
    if (f == null || t == null) return true;
    const d = now || new Date();
    const cur = d.getHours() * 60 + d.getMinutes();
    return f <= t ? (cur >= f && cur < t) : (cur >= f || cur < t);
  }
  function prfNetId() {
    try { return localStorage.getItem('deck_net_cur') || ''; } catch (e) { return ''; }
  }
  async function prfRefreshNet() {
    try {
      if (!window.deck || !window.deck.netId) return prfNetId();
      const r = await window.deck.netId();
      const key = ((r && r.nets) || []).map(n => n.iface + '=' + n.ip).sort().join('|');
      let h = 0;
      for (let i = 0; i < key.length; i++) h = ((h * 31 + key.charCodeAt(i)) >>> 0);
      const id = key ? ('net' + h.toString(36)) : '';
      try { localStorage.setItem('deck_net_cur', id); } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:31', e); }
      return id;
    } catch (e) { return prfNetId(); }
  }
  function prfNetName(id) { const m = prfNets(); return (id && m[id]) || (id ? 'Unlabelled network' : 'Unknown network'); }
  // Pure-ish match (tested): profile vs {mins, netId}.
  function prfMatch(p, ctx) {
    if (!p || p.enabled === false) return false;
    if (p.kind === 'time') {
      const d = new Date();
      d.setHours(Math.floor(ctx.mins / 60), ctx.mins % 60, 0, 0);
      if (!prfInWindow(p.from, p.to, d)) return false;
    } else if (p.kind === 'net') {
      if (!p.netId || p.netId !== ctx.netId) return false;
    } else return false;
    return true;
  }
  function prfApply(p) {
    try {
      const n = Math.max(1, Math.min(9, p.layout | 0 || 1));
      const urls = (p.urls || []).filter(Boolean);
      if (typeof dcOpenGrid === 'function' && urls.length) dcOpenGrid(urls, 'Profile “' + p.name + '”:');
      else {
        layoutCount = n >= 7 ? 9 : n >= 5 ? 6 : n >= 3 ? 4 : n >= 2 ? 2 : 1;
        try { applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:55', e); }
        urls.slice(0, layoutCount).forEach((u, i) => setTimeout(() => { try { loadUrl(u, i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:56', e); } }, 100 + i * 150));
        if (!urls.length) errorLine.textContent = 'Profile “' + p.name + '” applied (' + layoutCount + ' slots).';
      }
      return true;
    } catch (e) { return false; }
  }
  async function prfTick(manual) {
    try {
      const now = new Date();
      const ctx = { mins: now.getHours() * 60 + now.getMinutes(), netId: await prfRefreshNet() };
      const hit = prfAll().find(p => prfMatch(p, ctx));
      if (!hit) { PRF.last = null; return null; }
      if (PRF.last === hit.id && !manual) return hit;
      PRF.last = hit.id;
      prfApply(hit);
      try { if (typeof deckNotify === 'function') deckNotify({ title: 'Profile: ' + hit.name, body: 'Switched automatically', url: null }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:71', e); }
      return hit;
    } catch (e) { return null; }
  }
  setInterval(() => prfTick(false), 60000);
  setTimeout(() => prfTick(false), 20000);
  function prfOpen() {
    const bd = msModal('prfModal', '<h2>Time / location profiles</h2><p class="hint">Walls that switch themselves: at a time of day, or on a network you label. Current network: <b id="prfNet">…</b> <button type="button" id="prfNetName">Label it…</button></p><div class="ev-list" id="prfList"></div><div class="actions"><button type="button" id="prfAddTime">+ Time wall…</button><button type="button" id="prfAddNet">+ Network wall…</button><button type="button" id="prfClose">Done</button></div>', 'ms-modal');
    const paint = () => {
      const list = prfAll();
      bd.querySelector('#prfList').innerHTML = list.length ? list.map((p, j) =>
        '<div class="nch-row" data-j="' + j + '"><b></b><em class="lp-s"></em><span class="tg-sp"></span>' +
        '<button type="button" data-a="use">Use now</button><button type="button" data-a="tog">' + (p.enabled === false ? 'Off' : 'On') + '</button><button type="button" data-a="del">×</button></div>').join('')
        : '<div class="ms-empty">No profiles. Snapshot the current wall into one below.</div>';
      bd.querySelectorAll('.nch-row').forEach((row, j) => {
        const p = list[j];
        row.querySelector('b').textContent = p.name;
        row.querySelector('em').textContent = p.kind === 'time' ? (p.from + '–' + p.to) : ('on ' + prfNetName(p.netId));
        if (p.kind !== 'time' && p.netId) row.querySelector('em').title = 'Network id: ' + p.netId;
      });
    };
    const snap = (kind) => {
      const urls = [];
      try { for (let i = 0; i < layoutCount; i++) if (slots[i] && slots[i].url) urls.push(slots[i].url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:94', e); }
      return urls;
    };
    paint();
    prfRefreshNet().then(id => { try { bd.querySelector('#prfNet').textContent = prfNetName(id); bd.querySelector('#prfNet').title = id ? 'Network id: ' + id : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:98', e); } });
    bd.querySelector('#prfNetName').addEventListener('click', async () => {
      const id = await prfRefreshNet();
      const cur = prfNets();
      const v = await askText('Label this network', cur[id] || '');
      if (v == null) return;
      if (String(v).trim()) cur[id] = String(v).trim().slice(0, 30); else delete cur[id];
      try { localStorage.setItem(NET_KEY, JSON.stringify(cur)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:105', e); }
      bd.querySelector('#prfNet').textContent = prfNetName(id);
    });
    const add = async (kind) => {
      const name = await askText('Profile name', kind === 'time' ? 'Evening wall' : 'Office wall');
      if (!name) return;
      let from = '18:00', to = '23:00', netId = '';
      if (kind === 'time') {
        from = (await askText('From (HH:MM)', '18:00')) || '18:00';
        to = (await askText('To (HH:MM)', '23:00')) || '23:00';
      } else {
        netId = await prfRefreshNet();
        if (!netId) { errorLine.textContent = 'Could not fingerprint this network.'; return; }
      }
      const list = prfAll();
      list.push({ id: Date.now().toString(36), name: String(name).slice(0, 40), kind, from, to, netId, layout: layoutCount, urls: snap(), enabled: true });
      prfSave(list); paint();
      errorLine.textContent = 'Profile saved from the current wall (' + snap().length + ' streams).';
    };
    bd.querySelector('#prfAddTime').addEventListener('click', () => add('time'));
    bd.querySelector('#prfAddNet').addEventListener('click', () => add('net'));
    bd.querySelector('#prfList').addEventListener('click', (e) => {
      const row = e.target.closest('.nch-row'), b = e.target.closest('[data-a]');
      if (!row || !b) return;
      const list = prfAll(), p = list[+row.dataset.j];
      if (!p) return;
      if (b.dataset.a === 'del') { list.splice(+row.dataset.j, 1); prfSave(list); paint(); }
      else if (b.dataset.a === 'tog') { p.enabled = p.enabled === false ? true : false; prfSave(list); paint(); }
      else if (b.dataset.a === 'use') { PRF.last = p.id; prfApply(p); }
    });
    bd.querySelector('#prfClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#prfBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'prfBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Time / location profiles…'; b.addEventListener('click', () => prfOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'Time / location profiles: automatic walls…', run: () => prfOpen(), hay: 'profile wall automatic time network location schedule' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:146', e); }
  })();
  try {
    const pb = document.getElementById('prfOpenBtn');
    if (pb && !pb.dataset.pf) { pb.dataset.pf = '1'; pb.addEventListener('click', () => prfOpen()); }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:151', e); }
  try {
    Object.assign(window.__deck25, {
      prfInWindow: (f, t, mins) => { const d = new Date(); d.setHours(Math.floor(mins / 60), mins % 60, 0, 0); return prfInWindow(f, t, d); },
      prfMatch: (p, ctx) => prfMatch(p, ctx),
      prfAdd: (p) => { const l = prfAll(); l.push(p); prfSave(l); return l.length; },
      prfList: () => prfAll(), prfClear: () => prfSave([]),
      prfApply: (i) => { const p = prfAll()[i || 0]; return p ? prfApply(p) : false; },
      prfNet: () => prfRefreshNet(),
      prfOpen: () => { prfOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('72-profiles:162', e); }
