  // ═══ Live times: uptime, "went live at", usual start, viewer graph ═══
  //   • Every time a channel is seen live, its go-live time is kept (Twitch
  //     and Kick report the real start; YouTube falls back to first sighting).
  //     Twitch / Kick channels also seed their history from recent past
  //     broadcasts, so a usual time is known on day one.
  //   • LIVE badges on chips read "LIVE · 2h 14m" (hover: went live at …).
  //   • Offline chips show when a usual stream starts next ("~in 3h"), from
  //     the channel's history: a time of day seen on 3+ days, or the same
  //     weekday + time on 2+ weeks, within ±45 min.
  //   • Each live slot draws a sparkline of its viewer count this session.
  const LT_KEY = 'deck_live_starts_v1';
  const LT = { m: null, seedAt: {}, seeding: {}, series: {} };
  function ltAll() {
    if (LT.m) return LT.m;
    try { LT.m = JSON.parse(localStorage.getItem(LT_KEY) || '{}') || {}; } catch (e) { LT.m = {}; }
    return LT.m;
  }
  let ltSaveT = 0;
  function ltSave() {
    clearTimeout(ltSaveT);
    ltSaveT = setTimeout(() => {
      try {
        const m = ltAll(), ks = Object.keys(m);
        if (ks.length > 300) ks.sort((a, b) => (m[a].seen || 0) - (m[b].seen || 0)).slice(0, ks.length - 300).forEach(k => delete m[k]);
        localStorage.setItem(LT_KEY, JSON.stringify(m));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:26', e); }
    }, 400);
  }
  // Channel identity: a Twitch channel and its VODs share one history.
  function ltKey(url) {
    try { const k = typeof deckCpKey === 'function' ? deckCpKey(url) : null; if (k) return k; } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:31', e); }
    return String(url || '');
  }
  function ltParse(t) {
    if (t == null || t === '') return 0;
    if (typeof t === 'number') return t > 1e12 ? t : t * 1000;
    let s = String(t).trim();
    // Kick: "2026-10-06 21:09:19" is UTC.
    if (/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(s)) s = s.replace(' ', 'T') + 'Z';
    const v = Date.parse(s);
    return isFinite(v) ? v : 0;
  }
  // A session start: exact when the platform says so, else first sighting.
  function deckLiveStartNote(url, startedAt, approx) {
    try {
      const k = ltKey(url);
      if (!k) return;
      const m = ltAll();
      const e = m[k] || (m[k] = { starts: [], cur: 0 });
      let t = ltParse(startedAt);
      if (!t) {
        if (e.cur && Date.now() - (e.curSeen || 0) < 20 * 60000) { e.curSeen = Date.now(); return; }   // same session
        t = Date.now(); approx = true;
      }
      if (t > Date.now() + 60000) return;
      // Same session (start times within 10 min): refine instead of adding.
      if (e.cur && Math.abs(e.cur - t) < 10 * 60000) { if (!approx) { e.cur = t; e.approx = false; e.starts[e.starts.length - 1] = t; } e.curSeen = Date.now(); e.seen = Date.now(); ltSave(); return; }
      e.cur = t; e.approx = !!approx; e.curSeen = Date.now(); e.seen = Date.now();
      if (!e.starts.some(x => Math.abs(x - t) < 30 * 60000)) { e.starts.push(t); e.starts.sort((a, b) => a - b); if (e.starts.length > 80) e.starts = e.starts.slice(-80); }
      ltSave();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:61', e); }
  }
  function ltCurrent(url) {
    try {
      if (typeof liveStatus === 'undefined' || liveStatus[url] !== 'on') return null;
      const e = ltAll()[ltKey(url)];
      if (!e || !e.cur || Date.now() - e.cur > 48 * 3600e3) return null;
      return { at: e.cur, approx: !!e.approx };
    } catch (e) { return null; }
  }
  // ——— Usual start, weekday by weekday ———
  // Each weekday gets its own odds and usual time: a Mon–Fri streamer is not
  // expected on Saturday, a Sunday-only show is found days ahead. A start
  // before 04:00 belongs to the evening before (a 01:00 start is Friday
  // night, not Saturday). Official schedules (Twitch schedule, YouTube
  // scheduled streams — Upcoming events, 56) win over any estimate.
  const DAY = 1440, WEEK = 7 * 1440;
  const LT_DAY_START = 4 * 60, LT_WINDOW_DAYS = 70, LT_AHEAD_DAYS = 14;
  function ltMinOfWeek(t) { const d = new Date(t); return d.getDay() * DAY + d.getHours() * 60 + d.getMinutes(); }
  // { w: weekday of the stream day, m: minutes from that day's 00:00 (may
  // pass 1440 for after-midnight starts), day: that day's local midnight }
  function ltStreamDay(t) {
    const d = new Date(t);
    let m = d.getHours() * 60 + d.getMinutes();
    const base = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (m < LT_DAY_START) { m += DAY; base.setDate(base.getDate() - 1); }
    return { w: base.getDay(), m, day: base.getTime() };
  }
  // Densest ±60 min group of start minutes: its median and spread.
  function ltCluster(ms) {
    if (!ms.length) return null;
    const s = ms.slice().sort((a, b) => a - b);
    let best = [];
    s.forEach((x) => { const g = s.filter(y => Math.abs(y - x) <= 60); if (g.length > best.length) best = g; });
    const med = best[Math.floor((best.length - 1) / 2)];
    const dev = best.map(x => Math.abs(x - med)).sort((a, b) => a - b);
    return { med, spread: Math.max(10, dev[Math.floor((dev.length - 1) / 2)] || 0), n: best.length, all: s.length };
  }
  function ltMed(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; }
  // Per-channel model from the last 10 weeks of starts.
  function ltModel(url, now) {
    now = now || Date.now();
    const e = ltAll()[ltKey(url)];
    const raw = ((e && e.starts) || []).filter(t => t < now && now - t < LT_WINDOW_DAYS * 86400000);
    // One session per stream day (a restart after a crash is the same show).
    const byDay = {};
    raw.forEach((t) => { const sd = ltStreamDay(t); if (!byDay[sd.day] || t < byDay[sd.day].t) byDay[sd.day] = { t, sd }; });
    const sessions = Object.values(byDay).sort((a, b) => a.t - b.t);
    if (sessions.length < 2) return null;
    const firstDay = sessions[0].sd.day, today = ltStreamDay(now).day;
    // How many of each weekday the history covers (for the odds). Today only
    // counts once it has had its stream — not streamed *yet* isn't a miss.
    const occ = [0, 0, 0, 0, 0, 0, 0];
    let dayCount = 0;
    for (let d = new Date(firstDay); d.getTime() < today; d.setDate(d.getDate() + 1)) { occ[d.getDay()]++; dayCount++; }
    if (byDay[today]) { occ[new Date(today).getDay()]++; dayCount++; }
    const days = [0, 1, 2, 3, 4, 5, 6].map((w) => {
      const own = sessions.filter(x => x.sd.w === w);
      const c = ltCluster(own.map(x => x.sd.m));
      return { w, n: own.length, occ: occ[w], p: Math.min(1, own.length / Math.max(1, occ[w])), med: c ? c.med : null, spread: c ? c.spread : null, tight: c ? c.n : 0 };
    });
    const overall = ltCluster(sessions.map(x => x.sd.m));
    const durs = sessions.map(x => (e.dur && e.dur[x.t]) || 0).filter(v => v > 600).map(v => v * 1000);
    return { days, overall, total: sessions.length, dayCount: Math.max(1, dayCount), dailyRate: Math.min(1, sessions.length / Math.max(1, dayCount)), since: sessions[0].t, last: sessions[sessions.length - 1].t, weeks: Math.max(1, (now - sessions[0].t) / (7 * 86400000)), dur: ltMed(durs) };
  }
  // Usual time for a weekday: its own when it has two or more streams,
  // else the channel's overall time.
  function ltDayTime(md, dw) {
    if (dw.n >= 2 && dw.med != null) return { m: dw.med, spread: dw.spread };
    return md.overall ? { m: md.overall.med, spread: Math.max(md.overall.spread, 30) } : null;
  }
  // Is this weekday a streaming day? 'week' when that weekday's own record
  // says so (2+ streams on ~45% of them), 'day' when the weekday is barely
  // covered yet but the channel streams most days at a steady time (a new
  // daily streamer), false otherwise.
  function ltDailySteady(md) { return !!(md.overall && md.overall.n >= 3 && md.dailyRate >= 0.6); }
  function ltDayOn(md, dw) {
    if (dw.occ >= 3 || (dw.occ >= 2 && dw.n >= 2)) return dw.n >= 2 && dw.p >= 0.45 ? 'week' : false;
    if (dw.occ === 2 && dw.n === 1) return ltDailySteady(md) ? 'day' : false;
    if (ltDailySteady(md)) return 'day';
    return dw.n >= 1 && md.overall && md.overall.n >= 3 && dw.med != null && Math.abs(dw.med - md.overall.med) <= 60 ? 'week' : false;
  }
  function ltPredict(url, now) {
    now = now || Date.now();
    try {
      const md = ltModel(url, now);
      if (!md) return null;
      const base = new Date(ltStreamDay(now).day);
      for (let k = 0; k <= LT_AHEAD_DAYS; k++) {
        const D = new Date(base); D.setDate(base.getDate() + k);
        const dw = md.days[D.getDay()];
        const basis = ltDayOn(md, dw);
        if (!basis) continue;
        const tm = ltDayTime(md, dw);
        if (!tm) continue;
        const at = D.getTime() + tm.m * 60000;
        // Running late is still "today" until well past the usual spread.
        const grace = Math.max(30, Math.min(120, tm.spread * 2));
        if (at + grace * 60000 < now) continue;
        const sf = tm.spread <= 30 ? 1 : tm.spread <= 60 ? 0.8 : 0.6;
        const conf = basis === 'day' ? md.dailyRate * Math.min(1, md.overall.n / 5) * sf : Math.min(1, dw.p) * Math.min(1, dw.n / 4) * sf;
        return {
          at, inMin: (at - now) / 60000, late: at < now, hits: basis === 'day' ? md.total : dw.n, of: basis === 'day' ? md.dayCount : dw.occ, p: basis === 'day' ? md.dailyRate : dw.p, spread: tm.spread, conf,
          level: conf >= 0.6 ? 'likely' : conf >= 0.3 ? 'probably' : 'maybe', weekday: D.getDay(), basis, model: md
        };
      }
      return null;
    } catch (e) { return null; }
  }
  // Official upcoming stream for this channel (Twitch schedule / YouTube
  // scheduled stream), from Upcoming events.
  function ltOfficial(url, now) {
    now = now || Date.now();
    try {
      if (typeof EV === 'undefined' || !EV || !Array.isArray(EV.list)) return null;
      const k = ltKey(url);
      const hits = EV.list.map(x => Object.assign({}, x, { start: +x.start < 1e12 ? +x.start * 1000 : +x.start }))
        .filter(x => x && x.url && x.start && x.start > now - 30 * 60000 && x.start - now < LT_AHEAD_DAYS * 86400000 && ltKey(x.url) === k)
        .sort((a, b) => a.start - b.start);
      return hits[0] ? { at: hits[0].start, title: hits[0].title || '', platform: hits[0].platform || '' } : null;
    } catch (e) { return null; }
  }
  // Usual weekly pattern, e.g. "Mon–Fri ~7:30 PM · Sat ~2 PM".
  let __ltWdCache = null;
  const LT_WD = () => { if (!__ltWdCache) { const f = new Intl.DateTimeFormat([], { weekday: 'short' }); __ltWdCache = [0, 1, 2, 3, 4, 5, 6].map(w => f.format(new Date(2024, 0, 7 + w))); } return __ltWdCache; };
  function ltMinClock(m) { return DeckDateTime.time(Date.UTC(2024,0,1,0,Math.round(m/5)*5),{...deckDatePrefs(),dateTimeZone:'UTC'}); }
  function ltPattern(md) {
    if (!md) return '';
    const names = LT_WD();
    const order = [1, 2, 3, 4, 5, 6, 0];
    const on = order.map(w => md.days[w]).filter(dw => ltDayOn(md, dw)).map(dw => ({ w: dw.w, m: ltDayTime(md, dw).m }));
    if (!on.length) return '';
    const groups = [];
    on.forEach((d) => {
      const g = groups[groups.length - 1];
      if (g && Math.abs(g.m - d.m) <= 30) g.ws.push(d.w); else groups.push({ ws: [d.w], m: d.m });
    });
    const wsText = (ws) => {
      if (ws.length === 7) return 'Daily';
      const idx = ws.map(w => order.indexOf(w));
      const run = idx.every((v, i) => !i || v === idx[i - 1] + 1);
      return run && ws.length >= 3 ? names[ws[0]] + '–' + names[ws[ws.length - 1]] : ws.map(w => names[w]).join(', ');
    };
    return groups.map(g => wsText(g.ws) + ' ~' + ltMinClock(g.m)).join(' · ');
  }
  // Twitch / Kick: past broadcasts carry their start times and lengths —
  // enough history for a usual time without waiting weeks. Once a day.
  async function ltSeed(url) {
    const k = ltKey(url);
    if (!k || LT.seeding[k] || Date.now() - ((ltAll()[k] || {}).seeded || 0) < 86400000) return;
    let p = null;
    try { p = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:211', e); }
    if (!p || !p.channel || !(p.kind === 'twitch' || p.kind === 'kick') || !window.deck) return;
    LT.seeding[k] = 1;
    try {
      let vids = [];
      if (p.kind === 'twitch' && window.deck.twitchPublic) {
        const r = await window.deck.twitchPublic({ op: 'videos', login: p.channel });
        vids = ((r && r.videos) || []).map(v => ({ t: ltParse(v.publishedAt), s: +v.dur || 0, title: v.title || '' }));
      } else if (p.kind === 'kick' && window.deck.fetchJson) {
        const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel.toLowerCase()) + '/videos');
        vids = (Array.isArray(r && r.data) ? r.data : []).map(v => ({ t: ltParse(v.start_time || v.created_at), s: Math.round((+v.duration || 0) / 1000), title: v.session_title || '' }));
      }
      const m = ltAll();
      const e = m[k] || (m[k] = { starts: [], cur: 0 });
      e.dur = e.dur || {};
      e.titles = e.titles || {};
      vids.filter(v => v.t).forEach((v) => {
        let t = e.starts.find(x => Math.abs(x - v.t) < 30 * 60000);
        if (!t) { e.starts.push(v.t); t = v.t; }
        if (v.s > 0) e.dur[t] = v.s;
        // Stream titles ("back Monday", "last stream before vacation") feed
        // the AI live-time prediction (192).
        if (v.title) e.titles[t] = String(v.title).slice(0, 140);
      });
      e.starts.sort((a, b) => a - b);
      if (e.starts.length > 120) e.starts = e.starts.slice(-120);
      Object.keys(e.dur).forEach((t) => { if (e.starts.indexOf(+t) < 0) delete e.dur[t]; });
      { const tk = Object.keys(e.titles).map(Number).sort((a, b) => a - b); if (tk.length > 40) tk.slice(0, tk.length - 40).forEach(t => delete e.titles[t]); }
      e.seeded = Date.now(); e.seen = e.seen || Date.now();
      ltSave();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:241', e); }
    delete LT.seeding[k];
  }
  // ——— Text ———
  function ltDur(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    const h = Math.floor(m / 60);
    return h ? h + 'h ' + String(m % 60).padStart(2, '0') + 'm' : m + 'm';
  }
  function ltDurShort(ms) { const m = Math.round(ms / 60000 / 15) * 15, h = Math.floor(m / 60); return h ? h + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '') : Math.max(15, m) + 'm'; }
  const ltClock = (t) => deckTime(new Date(t));
  // Relative to `now` when given (predictions for another moment), else the clock.
  function ltDay(t, now) {
    const d = new Date(t), n = new Date(now || Date.now());
    if (d.toDateString() === n.toDateString()) return 'today';
    const y = new Date(n); y.setDate(n.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'yesterday';
    const tm = new Date(n); tm.setDate(n.getDate() + 1);
    if (d.toDateString() === tm.toDateString()) return 'tomorrow';
    return Math.abs(d-n)>6*86400000?deckDate(d):new Intl.DateTimeFormat(deckDatePrefs().dateLocale||undefined,{weekday:'short',timeZone:deckDatePrefs().dateTimeZone||undefined}).format(d);
  }
  function ltInText(min) {
    if (min < 60) return 'in ' + Math.max(1, Math.round(min)) + 'm';
    if (min < 24 * 60) return 'in ' + Math.round(min / 60) + 'h';
    const hrs = Math.round(min / 60), d = Math.floor(hrs / 24), h = hrs % 24;
    return 'in ' + d + 'd' + (h ? ' ' + h + 'h' : '');
  }
  // Short chip text: "~in 25m", "~7:30 PM", "~tmrw 7:30 PM", "~Tue 7:30 PM".
  function ltWhenShort(at, now, exact) {
    now = now || Date.now();
    const min = (at - now) / 60000, pre = exact ? '' : '~';
    if (min <= 0) return exact ? 'starting' : 'late · usually ' + ltClock(at);
    if (min < 60) return pre + 'in ' + Math.max(1, Math.round(min)) + 'm';
    const day = ltDay(at, now);
    if (day === 'today') return pre + ltClock(at);
    if (day === 'tomorrow') return pre + 'tmrw ' + ltClock(at);
    return pre + day + ' ' + ltClock(at);
  }
  function deckLiveTimesFor(url) {
    const cur = ltCurrent(url);
    if (cur) return { live: true, upText: ltDur(Date.now() - cur.at), tip: 'Went live at ' + ltClock(cur.at) + (ltDay(cur.at) !== 'today' ? ' ' + ltDay(cur.at) : '') + (cur.approx ? ' (about — first seen then)' : '') + ' · up ' + ltDur(Date.now() - cur.at), at: cur.at };
    if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') return null;
    const now = Date.now();
    const off = ltOfficial(url, now);
    const p = ltPredict(url, now);
    const md = p ? p.model : ltModel(url, now);
    const pat = ltPattern(md);
    const usual = pat ? 'Usually live ' + pat + (md && md.dur ? ' · streams ~' + ltDurShort(md.dur) : '') : '';
    const from = md ? ' — from ' + md.total + ' stream' + (md.total === 1 ? '' : 's') + ' in the last ' + Math.max(1, Math.round(md.weeks)) + ' week' + (Math.round(md.weeks) === 1 ? '' : 's') : '';
    if (off && (!p || p.late || off.at <= p.at + 3 * 3600e3)) {
      return {
        live: false, scheduled: true, at: off.at, nextText: ltWhenShort(off.at, now, true), level: 'scheduled', confPct: 100, spread: 0, scheduledTitle: off.title || '', title: off.title || '', pattern: pat, dur: md && md.dur,
        tip: 'Scheduled: ' + ltDay(off.at) + ' ' + ltClock(off.at) + ' (' + ltInText(Math.max(1, (off.at - now) / 60000)) + ')' + (off.title ? ' · “' + off.title.slice(0, 80) + '”' : '') + ' · 100% confident (scheduled)' + (usual ? ' · ' + usual : '')
      };
    }
    if (!p) return pat ? { live: false, at: 0, nextText: '', level: 'none', pattern: pat, dur: md && md.dur, tip: usual + from } : null;
    return {
      live: false, at: p.at, nextText: ltWhenShort(p.at, now), late: p.late, level: p.level, conf: p.conf, confPct: Math.round(p.conf * 100), spread: p.spread, scheduledAt: off ? off.at : 0, scheduledTitle: off ? (off.title || '') : '', pattern: pat, dur: md && md.dur, hits: p.hits, of: p.of,
      tip: (p.late ? 'Running late — usually live by ' + ltClock(p.at) : 'Next stream ' + p.level + ' ' + ltDay(p.at) + ' around ' + ltClock(p.at) + ' (' + ltInText(p.inMin) + ', ±' + Math.round(p.spread) + 'm)') +
        (p.basis === 'day' ? ' · streamed on ' + p.hits + ' of the last ' + p.of + (p.of === 1 ? ' day' : ' days') : ' · on ' + LT_WD()[p.weekday] + 's: ' + p.hits + ' of the last ' + p.of) + ' · ' + Math.round(p.conf * 100) + '% confident' + (off ? ' · Also scheduled: ' + ltDay(off.at) + ' ' + ltClock(off.at) + (off.title ? ' “' + off.title.slice(0, 80) + '”' : '') : '') + (usual ? ' · ' + usual : '') + from
    };
  }
  try { deckLiveTimesFor = deckHookable('liveTimes', deckLiveTimesFor); } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:303', e); }   // hooks: 01a
  // Soonest expected start (0 when unknown) — favorites "Next live" sort.
  function deckLiveNextAt(url) {
    try {
      if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') return 1;
      const lt = deckLiveTimesFor(url);
      return lt && !lt.live && lt.at ? lt.at : 0;
    } catch (e) { return 0; }
  }
  // ——— Chips ———
  try {
    // Hook (01a), order 100: the AI marker (192, order 50) wraps this one.
    deckHook('badgeHtml', 'live-times-chip', function(next, args) {
      const url = args[0];
      const html = next(args);
      try {
        const lt = deckLiveTimesFor(url);
        if (!lt) { try { if (liveStatus[url] === 'off') ltSeed(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:320', e); } return html; }
        const tip = escHtml(lt.tip);
        if (lt.live) return html.replace('<span class="live-badge on">LIVE</span>', '<span class="live-badge on lt-up" data-lt-start="' + lt.at + '" data-tip="' + tip + '">LIVE · ' + lt.upText + '</span>');
        if (!lt.nextText) return html;
        return html + '<span class="lt-next lt-' + lt.level + (lt.late ? ' lt-late' : '') + '" data-lt-at="' + lt.at + '"' + (lt.scheduled ? ' data-lt-exact="1"' : '') + ' data-tip="' + tip + '">' + escHtml(lt.nextText) + '</span>';
      } catch (e) { return html; }
    }, { order: 100 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:327', e); }
  // Uptime / countdown tick in place (chip lists skip unchanged re-renders).
  deckEvery(30000,() => {
    try {
      document.querySelectorAll('.lt-up[data-lt-start]').forEach((el) => { const text='LIVE · '+ltDur(Date.now()-(+el.dataset.ltStart));if(el.textContent!==text)el.textContent=text; });
      document.querySelectorAll('.lt-next[data-lt-at]').forEach((el) => {
        const at = +el.dataset.ltAt, min = (at - Date.now()) / 60000;
        if (min < -120) { el.remove(); return; }
        const text=ltWhenShort(at,Date.now(),el.dataset.ltExact==='1');if(el.textContent!==text)el.textContent=text;
        el.classList.toggle('lt-late', min <= 0 && el.dataset.ltExact !== '1');
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:338', e); }
  });
  // Live checks feed start times; first sighting covers YouTube.
  try {
    const __trackLT = deckTrackLive;
    deckTrackLive = function(url, st) {
      const r = __trackLT.apply(this, arguments);
      try {
        if (st === 'on') { const e = ltAll()[ltKey(url)]; if (!e || !e.cur || Date.now() - (e.curSeen || 0) > 20 * 60000) deckLiveStartNote(url, null, true); else { e.curSeen = Date.now(); } }
        else if (st === 'off') {
          const e = ltAll()[ltKey(url)];
          if (e && e.cur) {
            // Session length for "streams ~4h" (exact starts only).
            const len = (Date.now() - e.cur) / 1000;
            if (!e.approx && len > 600 && len < 86400 && e.starts.indexOf(e.cur) >= 0) { e.dur = e.dur || {}; e.dur[e.cur] = Math.round(len); }
            e.cur = 0; ltSave();
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:356', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:359', e); }

  // ——— Viewer graph per slot ———
  const LT_SERIES_MAX = 240;
  try {
    const __lvSetLT = deckLVSet;
    deckLVSet = function(url, r) {
      const out = __lvSetLT.apply(this, arguments);
      try {
        if (r && r.live && r.startedAt) deckLiveStartNote(url, r.startedAt);
        if (r && r.live && r.viewers != null) {
          const a = LT.series[url] || (LT.series[url] = []);
          const now = Date.now();
          if (!a.length || now - a[a.length - 1].t > 10000) a.push({ t: now, v: +r.viewers || 0 });
          else a[a.length - 1].v = +r.viewers || 0;
          if (a.length > LT_SERIES_MAX) a.splice(0, a.length - LT_SERIES_MAX);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:376', e); }
      return out;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:379', e); }
  function ltSpark(a,w,h){const clean=(a||[]).filter(r=>Number.isFinite(r.v)&&Number.isFinite(r.t));return DeckCharts.spark(clean,{w,h,gap:10*60000,className:'lt-spark '+(clean.at(-1)?.v>=clean[0]?.v?'up':'down')});}
  function ltSparkPaint() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        const fr = frames[i];
        const el = fr && fr.querySelector(':scope > .slot-stats');
        if (!el) continue;
        const old = el.querySelector('.lt-spark');
        if (old) old.remove();
        const a = s && LT.series[s.url];
        if (!s || !a || a.length < 3 || !el.classList.contains('live')) { el.removeAttribute('data-tip'); continue; }
        el.insertAdjacentHTML('afterbegin', ltSpark(a, 44, 14));
        const vs = a.map(p => p.v);
        const cur = ltCurrent(s.url);
        el.setAttribute('data-tip', 'Viewers this session: now ' + deckCompactViewers(vs[vs.length - 1]) + ' · peak ' + deckCompactViewers(Math.max(...vs)) + ' · low ' + deckCompactViewers(Math.min(...vs)) +
          ' · over ' + ltDur(a[a.length - 1].t - a[0].t) + (cur ? ' · live for ' + ltDur(Date.now() - cur.at) : ''));
        el.setAttribute('data-tip-pos', 'below');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:406', e); }
  }
  try {
    const __statsLT = deckSlotStatsPaint;
    deckSlotStatsPaint = function() { const r = __statsLT.apply(this, arguments); ltSparkPaint(); return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:411', e); }
  deckEvery(15000, ltSparkPaint);
  try {
    Object.assign(window.__deck25, {
      liveStartNote: (u, t, a) => deckLiveStartNote(u, t, a),
      liveTimes: (u) => deckLiveTimesFor(u),
      badgeHtml: (u) => badgeHtml(u),
      livePredict: (u, now) => { const p = ltPredict(u, now); if (p) delete p.model; return p; },
      liveModel: (u, now) => ltModel(u, now),
      livePattern: (u, now) => ltPattern(ltModel(u, now)),
      liveOfficial: (u, now) => ltOfficial(u, now),
      liveWhenShort: (at, now, exact) => ltWhenShort(at, now, exact),
      liveNextAt: (u) => deckLiveNextAt(u),
      liveSeed: (u) => ltSeed(u),
      liveStarts: (u) => (ltAll()[ltKey(u)] || {}).starts || [],
      viewerSeries: (u, pts) => { if (pts) LT.series[u] = pts; return LT.series[u] || []; },
      sparkPaint: () => ltSparkPaint()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('170-live-times:429', e); }
