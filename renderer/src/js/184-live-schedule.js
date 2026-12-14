  // ═══ Live schedule: when your channels go live ═══
  // One view of every favorite channel: live now, then whoever is expected
  // next — official schedules first (Twitch schedule, YouTube scheduled
  // streams), else the weekday-aware estimate from 170 — with each channel's
  // usual week ("Mon–Fri ~7:30 PM · Sat ~2 PM"), a 7-day strip and how sure
  // the estimate is. Opening it fetches past-broadcast history for Twitch /
  // Kick channels that have none yet; YouTube channels learn as they're seen
  // live. The same week + next stream shows on channel hover cards.
  const LS = { busy: false, filter: 'week' };
  function lsChannels() {
    const out = [], seen = {};
    try {
      (favorites || []).forEach((f) => {
        if (!f || !f.url) return;
        let p = null; try { p = parseUrl(f.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:15', e); }
        if (!p || !DECK_CHANNEL_KINDS[p.kind]) return;
        const k = ltKey(f.url);
        if (seen[k]) return;
        seen[k] = 1;
        out.push({ url: f.url, label: f.label || '', kind: p.kind });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:22', e); }
    return out;
  }
  function lsName(c) {
    try { if (typeof deckFriendlyLabel === 'function') return String(deckFriendlyLabel(c.url, c.label || c.url)).replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:26', e); }
    return c.label || c.url;
  }
  // 7 cells Mon → Sun: filled by how often the channel streams that day.
  function lsWeekStrip(md, nextW, tips = true) {
    const names = LT_WD(), order = [1, 2, 3, 4, 5, 6, 0], today = ltStreamDay(Date.now()).w;
    return '<span class="lw" aria-hidden="true">' + order.map((w) => {
      const dw = md ? md.days[w] : null;
      const on = !!(md && dw && ltDayOn(md, dw));
      const p = dw ? Math.min(1, dw.p) : 0;
      const tm = on ? ltDayTime(md, dw) : null;
      const tip = names[w] + (dw && dw.n ? ': ' + dw.n + ' of the last ' + dw.occ + (tm ? ', ~' + ltMinClock(tm.m) : '') : ': no streams');
      return '<i class="lw-d' + (on ? ' on' : '') + (w === today ? ' today' : '') + (w === nextW ? ' next' : '') + '" style="--p:' + (dw && dw.n ? Math.max(0.18, p).toFixed(2) : 0) + '"' + (tips ? ' title="' + escHtml(tip) + '"' : '') + '>' + escHtml(names[w].charAt(0)) + '</i>';
    }).join('') + '</span>';
  }
  function lsRowData(c, now) {
    const live = (typeof liveStatus !== 'undefined' && liveStatus[c.url] === 'on');
    const lt = deckLiveTimesFor(c.url);
    const md = ltModel(c.url, now);
    let state = 'none', at = 0;
    if (live) state = 'live';
    else if (lt && lt.scheduled) { state = 'scheduled'; at = lt.at; }
    else if (lt && lt.at) { state = lt.late ? 'late' : 'estimate'; at = lt.at; }
    return { c, live, lt, md, state, at, pattern: (lt && lt.pattern) || ltPattern(md) };
  }
  function lsRowHtml(r, now) {
    const esc = (s) => escHtml(String(s == null ? '' : s));
    let av = '';
    try { av = typeof deckAvatarTag === 'function' ? deckAvatarTag(r.c.url, 30) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:54', e); }
    let when = '', sub = '', pill = '';
    if (r.state === 'live') {
      when = 'LIVE now' + (r.lt && r.lt.live ? ' · ' + r.lt.upText : '');
      pill = '<span class="ls-pill live">live</span>';
    } else if (r.state === 'scheduled') {
      when = ltDay(r.at).replace(/^./, x => x.toUpperCase()) + ' ' + ltClock(r.at);
      sub = ltInText(Math.max(1, (r.at - now) / 60000)) + (r.lt && (r.lt.scheduledTitle || r.lt.title) ? ' · “' + String(r.lt.scheduledTitle || r.lt.title).slice(0, 60) + '”' : '');
      pill = '<span class="ls-pill sched">scheduled' + (r.lt && r.lt.confPct != null ? ' · ' + r.lt.confPct + '%' : '') + '</span>';
    } else if (r.state === 'estimate' || r.state === 'late') {
      when = r.state === 'late' ? 'Late — usually ' + ltClock(r.at) : '~' + ltDay(r.at).replace(/^./, x => x.toUpperCase()) + ' ' + ltClock(r.at);
      sub = r.state === 'late' ? 'expected ' + Math.max(1, Math.round((now - r.at) / 60000)) + 'm ago' : ltInText((r.at - now) / 60000);
      pill = '<span class="ls-pill ' + esc(r.lt.level) + '">' + esc(r.lt.level) + (r.lt.confPct != null ? ' · ' + r.lt.confPct + '%' : '') + '</span>';
    } else {
      when = r.md ? 'No regular schedule' : (LS.busy && /twitch|kick/.test(r.c.kind) ? 'Reading past streams…' : 'Not enough history yet');
      sub = r.md ? '' : (r.c.kind === 'youtube-channel' ? 'learns each time it’s seen live' : '');
    }
    const nextW = r.at ? new Date(r.at - LT_DAY_START * 60000).getDay() : -1;
    const details = [when,sub,r.lt?.tip].filter(Boolean).join(' · ');
    return '<div class="ls-row ls-' + r.state + '" data-url="' + esc(r.c.url) + '" data-tip-url="' + esc(r.c.url) + '" data-tip-hint="' + esc(details) + '" tabindex="0" role="button" aria-label="' + esc(lsName(r.c) + ' · ' + when) + '" aria-description="' + esc(details) + '">' +
      '<span class="ls-av">' + av + '</span>' +
      '<span class="ls-main"><b>' + esc(lsName(r.c)) + '</b><em>' + esc(r.pattern ? 'Usually ' + r.pattern + (r.md && r.md.dur ? ' · ~' + ltDurShort(r.md.dur) : '') : (r.md ? r.md.total + ' streams, no fixed days' : '')) + '</em></span>' +
      lsWeekStrip(r.md, nextW, false) +
      '<span class="ls-when"><b>' + esc(when) + '</b>' + (sub ? '<em>' + esc(sub) + '</em>' : '') + '</span>' + pill + '</div>';
  }
  try { lsRowHtml = deckHookable('lsRowHtml', lsRowHtml); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:78', e); }   // hooks: 01a
  function lsListPaint(list, html) {
    const template=document.createElement('template');template.innerHTML=html;
    const fresh=Array.from(template.content.children),old=new Map(Array.from(list.querySelectorAll(':scope > .ls-row')).map(row=>[row.dataset.url,row]));
    const focused=document.activeElement?.closest('.ls-row'),top=list.scrollTop,keep=new Set();
    fresh.forEach((next,index)=>{
      const row=next.matches('.ls-row') ? old.get(next.dataset.url)||next : next;keep.add(row);
      if(row!==next){
        for(const attr of next.attributes)if(row.getAttribute(attr.name)!==attr.value)row.setAttribute(attr.name,attr.value);
        // Keep the source row and unchanged artwork alive while times update.
        const children=Array.from(next.children);
        children.forEach((child,k)=>{if(!row.children[k])row.append(child);else if(row.children[k].outerHTML!==child.outerHTML)row.children[k].replaceWith(child);});
        while(row.children.length>children.length)row.lastElementChild.remove();
      }
      if(list.children[index]!==row)list.insertBefore(row,list.children[index]||null);
    });
    Array.from(list.children).forEach(row=>{if(!keep.has(row))row.remove();});
    if(focused?.isConnected&&document.activeElement!==focused)focused.focus({preventScroll:true});
    if(list.scrollTop!==top)list.scrollTop=top;
  }
  function lsPaint() {
    const bd = document.getElementById('liveSchedModal');
    if (!bd) return;
    const now = Date.now();
    const rows = lsChannels().map(c => lsRowData(c, now));
    const rank = { live: 0, late: 1, scheduled: 2, estimate: 2, none: 3 };
    rows.sort((a, b) => (rank[a.state] - rank[b.state]) || ((a.at || Infinity) - (b.at || Infinity)) || lsName(a.c).localeCompare(lsName(b.c)));
    const limit = LS.filter === 'day' ? 24 * 3600e3 : LS.filter === 'week' ? 7 * 86400e3 : Infinity;
    const shown = rows.filter(r => r.state === 'live' || r.state === 'late' || (r.at && r.at - now <= limit) || LS.filter === 'all');
    const counts = { live: rows.filter(r => r.state === 'live').length, day: rows.filter(r => r.at && r.at - now <= 24 * 3600e3).length };
    const list = bd.querySelector('.ls-list');
    lsListPaint(list, shown.length ? shown.map(r => lsRowHtml(r, now)).join('')
      : '<div class="ms-empty">' + (rows.length ? (LS.filter === 'all' ? 'No channels.' : 'Nobody is expected ' + (LS.filter === 'day' ? 'in the next 24 hours' : 'this week') + ' — try All.') : 'Favorite some Twitch, Kick or YouTube channels (★) and their usual times show up here.') + '</div>');
    const head = bd.querySelector('.ls-sum');
    if (head) head.textContent = counts.live + ' live now · ' + counts.day + ' expected in the next 24 hours · ' + rows.length + (rows.length === 1 ? ' channel' : ' channels');
    bd.querySelectorAll('[data-ls-f]').forEach(b => b.classList.toggle('on', b.dataset.lsF === LS.filter));
    window.dispatchEvent(new CustomEvent('deck-tooltip-refresh',{detail:{urls:shown.map(r=>r.c.url)}}));
  }
  try { lsPaint = deckHookable('lsPaint', lsPaint); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:96', e); }   // hooks: 01a
  async function lsSeedAll() {
    if (LS.busy) return;
    LS.busy = true;
    try {
      const todo = lsChannels().filter(c => /^(twitch|kick)$/.test(c.kind) && Date.now() - ((ltAll()[ltKey(c.url)] || {}).seeded || 0) > 86400000);
      lsPaint();
      for (const c of todo) {
        if (!document.getElementById('liveSchedModal')) break;
        try { await ltSeed(c.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:105', e); }
        lsPaint();
        await new Promise(r => setTimeout(r, 250));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:109', e); }
    LS.busy = false;
    lsPaint();
  }
  function deckOpenLiveSchedule() {
    const bd = msModal('liveSchedModal', '<h2>When channels go live</h2>' +
      '<p class="hint">Official schedules first; otherwise Deck estimates from each channel’s past streams, day by day of the week. <span class="ls-sum"></span></p>' +
      '<div class="ls-bar"><span class="ls-tabs" role="tablist">' + [['day', 'Next 24 h'], ['week', 'This week'], ['all', 'All channels']].map(([k, l]) => '<button type="button" class="pin-btn" data-ls-f="' + k + '" role="tab">' + l + '</button>').join('') + '</span>' +
      '<span class="ls-legend"><span class="ls-pill sched">scheduled</span><span class="ls-pill likely">likely</span><span class="ls-pill probably">probably</span><span class="ls-pill maybe">maybe</span></span></div>' +
      '<div class="ls-list"></div>' +
      '<div class="actions"><button type="button" id="lsUpcoming">Upcoming events…</button><button type="button" class="primary" id="lsClose">Close</button></div>', 'ms-modal ms-wide ls-modal');
    bd.querySelectorAll('[data-ls-f]').forEach(b => b.addEventListener('click', () => { LS.filter = b.dataset.lsF; lsPaint(); }));
    bd.querySelector('#lsClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#lsUpcoming').addEventListener('click', () => { bd.remove(); try { evOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:122', e); } });
    const open = (row) => { const u = row && row.dataset.url; if (!u) return; bd.remove(); try { deckDropUrlToSlot(u, activeSlot); } catch (e) { loadUrl(u, activeSlot); } };
    bd.querySelector('.ls-list').addEventListener('click', (e) => open(e.target.closest('.ls-row')));
    bd.querySelector('.ls-list').addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e.target.closest('.ls-row')); });
    lsPaint();
    lsSeedAll();
    const tick = setInterval(() => { if (!document.getElementById('liveSchedModal')) { clearInterval(tick); return; } lsPaint(); }, 30000);
    return bd;
  }
  try { deckOpenLiveSchedule = deckHookable('liveScheduleOpen', deckOpenLiveSchedule); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:131', e); }   // hooks: 01a

  // ——— Channel hover card: next stream + usual week ———
  try {
    const __tipLS = deckMediaTipHtml;
    deckMediaTipHtml = function(url, hint) {
      const html = __tipLS.apply(this, arguments);
      try {
        let p = null; try { p = parseUrl(String(url || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:139', e); }
        if (!p || !DECK_CHANNEL_KINDS[p.kind]) return html;
        const now = Date.now();
        const r = lsRowData({ url, label: '', kind: p.kind }, now);
        if (r.state === 'none' && !r.pattern) return html;
        const esc = (s) => escHtml(String(s == null ? '' : s));
        let line = '';
        if (r.state === 'scheduled') line = '<b>Scheduled:</b> ' + esc(ltDay(r.at) + ' ' + ltClock(r.at) + ' · ' + ltInText(Math.max(1, (r.at - now) / 60000)) + (r.lt.scheduledTitle ? ' · “' + r.lt.scheduledTitle.slice(0, 80) + '”' : '') + (r.lt.confPct != null ? ' · ' + r.lt.confPct + '% confident' : ''));
        else if (r.state === 'estimate') line = '<b>Next live:</b> ' + esc('~' + ltDay(r.at) + ' ' + ltClock(r.at) + ' · ' + ltInText((r.at - now) / 60000) + ' · ' + r.lt.level + (r.lt.confPct != null ? ' · ' + r.lt.confPct + '% confident' : '') + (r.lt.spread != null ? ' ±' + Math.round(r.lt.spread) + 'm' : '') + (r.lt.scheduledAt ? ' · Also scheduled: ' + ltDay(r.lt.scheduledAt) + ' ' + ltClock(r.lt.scheduledAt) + (r.lt.scheduledTitle ? ' “' + String(r.lt.scheduledTitle).slice(0, 80) + '”' : '') : ''));
        else if (r.state === 'late') line = '<b>Running late</b> — usually live by ' + esc(ltClock(r.at));
        const nextW = r.at ? new Date(r.at - LT_DAY_START * 60000).getDay() : -1;
        const block = '<div class="mt-line mt-sched">' + (line ? line + '<br>' : '') + lsWeekStrip(r.md, nextW) +
          (r.pattern ? ' <span class="mt-pat">' + esc(r.pattern + (r.md && r.md.dur ? ' · ~' + ltDurShort(r.md.dur) : '')) + '</span>' : '') + '</div>';
        // After the live / offline line, before the uploads.
        const i = html.indexOf('<div class="mt-latest">');
        if (html.indexOf('<div class="mt-line">Offline</div>') >= 0) return html.replace('<div class="mt-line">Offline</div>', '<div class="mt-line">Offline</div>' + block);
        return i >= 0 ? html.slice(0, i) + block + html.slice(i) : html + block;
      } catch (e) { return html; }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:158', e); }

  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !menu.querySelector('#liveSchedBtn')) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'liveSchedBtn'; b.setAttribute('data-dm', '1');
      b.textContent = 'When channels go live…'; b.addEventListener('click', () => deckOpenLiveSchedule()); menu.appendChild(b);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:166', e); }
  try {
    deckPaletteExtra.push({ label: 'When channels go live (schedule)…', run: () => deckOpenLiveSchedule(), hay: 'live schedule when going live estimate next stream weekday usual time calendar' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:169', e); }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      liveSchedule: () => { deckOpenLiveSchedule(); return true; },
      liveSchedRows: () => lsChannels().map(c => { const r = lsRowData(c, Date.now()); return { url: c.url, state: r.state, at: r.at, pattern: r.pattern, level: r.lt && r.lt.level }; }),
      liveSchedFilter: (f) => { LS.filter = f; lsPaint(); return LS.filter; },
      mediaTipHtml: (u) => deckMediaTipHtml(u, '')
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('184-live-schedule:177', e); }
