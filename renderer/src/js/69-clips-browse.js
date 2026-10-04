  // ═══ Clips browser ═══
  // Top Twitch clips of the week (day/month too) per followed channel —
  // key-free via tw-clips. Favorite channels as tabs, multiselect like the
  // category wall: open in a grid or queue. Clips play in slots natively
  // (twitch-clip embeds).
  const CB = { chan: null, period: 'week', items: [], sel: new Set(), busy: false };
  function cbChannels() {
    const out = [];
    try {
      (favorites || []).forEach(f => {
        let p = null;
        try { p = parseUrl(f.url); } catch (e) {}
        if (p && p.kind === 'twitch' && p.channel && !out.some(x => x.login === p.channel.toLowerCase())) {
          out.push({ login: p.channel.toLowerCase(), name: (f.label || p.channel).replace(/^(Twitch|YouTube|Kick)\s*[·-]\s*/i, '').slice(0, 24) });
        }
      });
    } catch (e) {}
    return out;
  }
  function cbCompact(n) { try { return deckCompactViewers(n); } catch (e) { return String(n); } }
  async function cbLoad() {
    if (!CB.chan || CB.busy || !window.deck || !window.deck.twClips) return;
    CB.busy = true;
    cbPaint();
    try {
      const r = await window.deck.twClips({ login: CB.chan, period: CB.period, first: 24 });
      CB.items = (r && r.ok && r.clips) || [];
      CB.err = (r && !r.ok) ? r.error : null;
    } catch (e) { CB.items = []; CB.err = String((e && e.message) || e).slice(0, 80); }
    CB.busy = false;
    cbPaint();
  }
  function cbOpen() {
    const chans = cbChannels();
    if (!chans.length) { errorLine.textContent = 'Favorite a Twitch channel first — the clips browser lists their top clips.'; return null; }
    if (!CB.chan || !chans.some(c => c.login === CB.chan)) CB.chan = chans[0].login;
    let bd = document.getElementById('cbModal');
    if (bd) { bd.classList.add('open'); cbLoad(); return bd; }
    bd = msModal('cbModal', '<h2>Top clips</h2>' +
      '<div class="cat-top"><span class="cp-modes" id="cbTabs"></span>' +
      '<select id="cbPeriod" title="Period"><option value="day">Today</option><option value="week" selected>This week</option><option value="month">This month</option></select></div>' +
      '<div class="cat-crumb" id="cbCrumb"></div><div class="cat-grid" id="cbGrid"></div>' +
      '<div class="actions"><span class="hint" id="cbSel" style="margin:0;flex:1"></span><button type="button" id="cbClear">Clear</button><button type="button" id="cbQueue">Queue selected</button><button type="button" id="cbOpenGrid" class="primary">Open selected in a grid</button><button type="button" id="cbClose">Close</button></div>', 'ms-modal cat-modal');
    const paintTabs = () => {
      bd.querySelector('#cbTabs').innerHTML = chans.map(c => '<button type="button" class="cp-chip' + (c.login === CB.chan ? ' on' : '') + '" data-c="' + c.login + '">' + c.name.replace(/</g, '&lt;') + '</button>').join('');
    };
    paintTabs();
    bd.querySelector('#cbPeriod').value = CB.period;
    const paintSel = () => {
      const n = CB.sel.size;
      bd.querySelector('#cbSel').textContent = n ? n + ' selected' : 'Click clips to select several, then open them together.';
      bd.querySelector('#cbOpenGrid').disabled = !n;
      bd.querySelector('#cbQueue').disabled = !n;
    };
    const grid = bd.querySelector('#cbGrid');
    grid._paintSel = paintSel;
    bd.querySelector('#cbTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      CB.chan = b.dataset.c; CB.sel.clear();
      paintTabs(); paintSel(); cbLoad();
    });
    bd.querySelector('#cbPeriod').addEventListener('change', (e) => { CB.period = e.target.value; CB.sel.clear(); paintSel(); cbLoad(); });
    const urlOf = (u) => CB.items.find(v => v.url === u);
    grid.addEventListener('click', (e) => {
      const c = e.target.closest('.cat-card');
      if (!c || !c.dataset.u) return;
      if (CB.sel.has(c.dataset.u)) CB.sel.delete(c.dataset.u); else CB.sel.set(c.dataset.u, urlOf(c.dataset.u) || { url: c.dataset.u, title: c.dataset.t || c.dataset.u });
      c.classList.toggle('on', CB.sel.has(c.dataset.u));
      paintSel();
    });
    grid.addEventListener('dblclick', (e) => { const c = e.target.closest('.cat-card'); if (c && c.dataset.u) { bd.remove(); loadUrl(c.dataset.u, activeSlot); } });
    bd.querySelector('#cbClear').addEventListener('click', () => { CB.sel.clear(); grid.querySelectorAll('.cat-card.on').forEach(x => x.classList.remove('on')); paintSel(); });
    bd.querySelector('#cbQueue').addEventListener('click', () => {
      let n = 0;
      CB.sel.forEach((it, u) => { if (typeof deckQueueAddItem === 'function' && deckInQueue(u) < 0) { deckQueueAddItem(u, (it && it.title) || u); n++; } });
      try { saveQueue(); renderQueue(); document.body.classList.remove('queue-hidden'); } catch (e) {}
      errorLine.textContent = 'Queued ' + n + ' clip' + (n === 1 ? '' : 's') + '.';
    });
    bd.querySelector('#cbOpenGrid').addEventListener('click', () => {
      const urls = Array.from(CB.sel.keys());
      bd.remove();
      try {
        if (typeof dcOpenGrid === 'function') dcOpenGrid(urls, 'Clips:');
        else { urls.slice(0, 4).forEach((u, i) => setTimeout(() => loadUrl(u, i), 100 + i * 150)); }
      } catch (e) {}
      CB.sel.clear();
    });
    bd.querySelector('#cbClose').addEventListener('click', () => bd.remove());
    // Keep selection across reloads of the same list.
    const __paint = cbPaint;
    cbPaint = function() { __paint(); paintSel(); };
    paintSel();
    cbLoad();
    return bd;
  }
  function cbPaint() {
    const grid = document.getElementById('cbGrid');
    if (!grid) return;
    const crumb = document.getElementById('cbCrumb');
    if (crumb) crumb.textContent = CB.busy ? 'Loading…' : (CB.err ? CB.err : (CB.items.length ? CB.items.length + ' clips · ' + CB.chan : 'No clips this period — try month.'));
    grid.innerHTML = CB.busy ? '<div class="ms-empty">Loading…</div>' : CB.items.map(v =>
      '<div class="cat-card' + (CB.sel.has(v.url) ? ' on' : '') + '" data-u="' + v.url.replace(/"/g, '&quot;') + '" data-t="' + String(v.title || '').replace(/"/g, '&quot;') + '">' +
      '<div class="cat-th"><img loading="lazy" alt="" src="' + String(v.thumb || '').replace(/"/g, '&quot;') + '" onerror="this.remove()"><span class="cat-v">' + cbCompact(v.views) + ' views</span><i class="cat-ck">✓</i></div>' +
      '<div class="cat-m"><b></b><span></span></div></div>').join('') || (CB.busy ? '' : '<div class="ms-empty">Nothing here.</div>');
    grid.querySelectorAll('.cat-card').forEach(el => {
      const v = CB.items.find(x => x.url === el.dataset.u) || {};
      el.querySelector('b').textContent = v.title || el.dataset.t;
      el.querySelector('span:last-child').textContent = [(v.game || ''), (v.dur ? fmtTime(v.dur) : '')].filter(Boolean).join(' · ');
    });
    if (grid._paintSel) { try { grid._paintSel(); } catch (e) {} }
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#cbBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'cbBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Top clips this week…'; b.addEventListener('click', () => cbOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'Top clips: this week’s best per followed channel…', run: () => cbOpen(), hay: 'clip twitch best top week funny moments' });
    } catch (e) {}
  })();
  try {
    Object.assign(window.__deck25, {
      clipsOpen: () => { cbOpen(); return true; },
      clipsOf: (login, period) => window.deck.twClips({ login, period: period || 'week', first: 24 }),
      clipsState: () => ({ chan: CB.chan, n: CB.items.length, sel: CB.sel.size })
    });
  } catch (e) {}
