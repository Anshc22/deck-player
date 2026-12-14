  // ═══ Network health: latency, connectivity, breakage log, history ═══
  // Every probe (and a 60 s live-estimate tick) appends {t, bps, rttMs, src}
  // to deck_net_hist_v1 (cap 500 ≈ 8 h); failures, offline/online flips and
  // slow-link moments go to deck_net_log_v1 (cap 200). The net pill opens
  // this modal: now, 2 h sparkline, min/avg/max, and the breakage log.
  const NETH_KEY = 'deck_net_hist_v1', NETL_KEY = 'deck_net_log_v1';
  function deckNetHist() {
    try { const a = JSON.parse(localStorage.getItem(NETH_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  // Keep detailed recent points, hourly means for the last 90 days and daily
  // means older than that. Long ranges remain meaningful without storing
  // hundreds of thousands of 15-second samples.
  function deckNetHistSave(a) {
    try {
      const now = Date.now(), hour = 3600000, day = 86400000;
      const recentCut = now - 24 * hour, hourlyCut = now - 90 * day;
      const recent = [], buckets = new Map();
      for (const s of a) {
        if (!s || !isFinite(s.t) || !(s.bps > 0)) continue;
        if (s.t >= recentCut) { recent.push(s); continue; }
        const size = s.t >= hourlyCut ? hour : day;
        const key = Math.floor(s.t / size);
        const cur = buckets.get(key) || { t: key * size + size / 2, bps: 0, rtt: 0, rn: 0, n: 0, src: 'rollup' };
        cur.bps += s.bps;
        if (s.rtt != null && isFinite(s.rtt)) { cur.rtt += s.rtt; cur.rn++; }
        cur.n++;
        buckets.set(key, cur);
      }
      const rolled = [...buckets.values()].map(b => ({ t: Math.round(b.t), bps: Math.round(b.bps / b.n), rtt: b.rn ? Math.round(b.rtt / b.rn) : null, src: 'rollup' }));
      const out = rolled.concat(recent).sort((x, y) => x.t - y.t);
      localStorage.setItem(NETH_KEY, JSON.stringify(out.slice(-20000)));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:11', e); }
  }
  function deckNetLog() {
    try { const a = JSON.parse(localStorage.getItem(NETL_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function deckNetLogSave(a) {
    try { localStorage.setItem(NETL_KEY, JSON.stringify(a.slice(-200))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:17', e); }
  }
  function deckNetLogAdd(kind, detail) {
    try {
      const log = deckNetLog();
      const last = log[log.length - 1];
      if (last && last.kind === kind && Date.now() - last.t < 60000) return;
      log.push({ t: Date.now(), kind, detail: String(detail || '').slice(0, 120) });
      deckNetLogSave(log);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:26', e); }
  }
  // Called by the probe (74) after every attempt, success or fail.
  function deckNetSample(bps, rttMs, src) {
    try {
      if (bps != null && isFinite(bps) && bps > 0) {
        const h = deckNetHist();
        const last = h[h.length - 1];
        if (!last || Date.now() - last.t > 15000 || Math.abs(last.bps - bps) / Math.max(1, last.bps) > 0.25) {
          h.push({ t: Date.now(), bps: Math.round(bps), rtt: rttMs != null ? Math.round(rttMs) : null, src: src || 'probe' });
          deckNetHistSave(h);
        }
        try {
          let n = 0;
          for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && slots[i].url) n++;
          if (n >= 1 && bps < 2e6) deckNetLogAdd('slow', '~' + pfNetFmt(bps) + ' with ' + n + ' stream' + (n === 1 ? '' : 's'));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:42', e); }
      } else {
        deckNetLogAdd('probe-fail', 'bandwidth probe failed');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:46', e); }
  }
  try {
    window.addEventListener('online', () => { try { deckNetLogAdd('online', 'connectivity restored'); pfNetPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:49', e); } });
    window.addEventListener('offline', () => { try { deckNetLogAdd('offline', 'connectivity lost'); pfNetPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:50', e); } });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:51', e); }
  // Live tick: record what the pill sees (hls estimate while native players
  // run, else the downlink guess) so history covers playback, not just probes.
  setInterval(() => {
    try {
      if (typeof p4Est !== 'function') return;
      const e = p4Est();
      if (e && e.bps != null && e.src !== 'probe') deckNetSample(e.bps, null, e.src);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('145-net-health:59', err); }
  }, 60000);
  function deckNetConn() {
    try {
      if (!navigator.onLine) return 'offline';
      const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (!c) return 'online';
      const parts = [];
      if (c.effectiveType) parts.push(c.effectiveType);
      if (c.saveData) parts.push('metered');
      else if (c.type && c.type !== 'unknown') parts.push(c.type);
      return 'online' + (parts.length ? ' · ' + parts.join(' · ') : '');
    } catch (e) { return '?'; }
  }
  function deckNetStats(windowMs) {
    const series = deckNetSeries(windowMs);
    const rows = series.rows;
    if (!rows.length) return null;
    let mn = Infinity, mx = 0, sum = 0;
    rows.forEach(s => { mn = Math.min(mn, s.bps); mx = Math.max(mx, s.bps); sum += s.bps; });
    const sorted = rows.map(s => s.bps).sort((a, b) => a - b);
    const pick = (f) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))];
    return {
      n: rows.length, min: mn, max: mx, avg: Math.round(sum / rows.length), median: pick(0.5), p95: pick(0.95),
      mode: series.mode, limit: series.limit, hidden: series.hidden, rawN: series.all.length,
      rawMax: series.all.reduce((a, s) => Math.max(a, s.bps), 0)
    };
  }
  // One 1.5 Gbps burst would otherwise set the chart's y-max and squash the
  // 50–250 Mbps band everyone actually lives in. Filtering is high-side only:
  // slow dips are real symptoms and stay on the chart.
  const NET_OUTLIER_KEY = 'deck_net_outlier_v1';
  const NET_OUTLIER_MODES = [
    ['all', 'All samples'],
    ['tukey', 'Hide outliers'],
    ['p99', 'Hide top 1%'],
    ['p95', 'Hide top 5%']
  ];
  function deckNetOutlierMode() {
    try {
      const v = localStorage.getItem(NET_OUTLIER_KEY) || 'all';
      return NET_OUTLIER_MODES.some(m => m[0] === v) ? v : 'all';
    } catch (e) { return 'all'; }
  }
  function deckNetOutlierLabel(mode) {
    const m = NET_OUTLIER_MODES.find(x => x[0] === mode);
    return m ? m[1] : 'All samples';
  }
  function deckNetOutlierLimit(values, mode) {
    if (mode === 'all' || !values || values.length < 4) return Infinity;
    const sorted = values.slice().sort((a, b) => a - b);
    const pick = (f) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))];
    if (mode === 'tukey') {
      const q1 = pick(0.25), q3 = pick(0.75), iqr = q3 - q1;
      // A flat line has no IQR to widen the fence; cutting there would hide
      // ordinary jitter, so leave the series untouched.
      return iqr > 0 ? q3 + 1.5 * iqr : Infinity;
    }
    return mode === 'p99' ? pick(0.99) : pick(0.95);
  }
  // Raw rows stay available for exports and the breakage log; chart and stats
  // read the filtered series so both always describe the same picture.
  function deckNetSeries(windowMs) {
    const all = deckNetRows(windowMs);
    const mode = deckNetOutlierMode();
    const limit = deckNetOutlierLimit(all.map(s => s.bps), mode);
    const rows = isFinite(limit) ? all.filter(s => s.bps <= limit) : all.slice();
    return { mode, limit, all, rows, hidden: all.length - rows.length };
  }
  // Rough per-stream need at the quality Deck picks by default.
  const NET_NEED = { '1080p': 6e6, '720p': 3e6, '480p': 1.5e6 };
  function pfNetRangeAgo(ms) {
    const H = 3600000, D = 86400000;
    if (ms >= 365 * D) return Math.round(ms / (365 * D)) + 'y ago';
    if (ms >= 30 * D) return Math.round(ms / (30 * D)) + 'mo ago';
    if (ms >= D) return Math.round(ms / D) + 'd ago';
    if (ms >= H) return Math.round(ms / H) + 'h ago';
    return Math.round(ms / 60000) + 'm ago';
  }
  const NET_RANGE_MIN = 10 * 1000;
  const NET_RANGE_MAX = 5 * 365 * 24 * 60 * 60 * 1000;
  const NET_CUSTOM_KEY = 'deck_net_custom_v1';
  const NET_CUSTOM_UNITS = [
    ['s', 1000, 'seconds', 'second'],
    ['m', 60 * 1000, 'minutes', 'minute'],
    ['h', 60 * 60 * 1000, 'hours', 'hour'],
    ['d', 24 * 60 * 60 * 1000, 'days', 'day'],
    ['w', 7 * 24 * 60 * 60 * 1000, 'weeks', 'week'],
    ['mo', 30 * 24 * 60 * 60 * 1000, 'months', 'month'],
    ['y', 365 * 24 * 60 * 60 * 1000, 'years', 'year']
  ];
  const NET_RANGES = [
    ['1m', 60 * 1000, '1 minute'],
    ['5m', 5 * 60 * 1000, '5 minutes'],
    ['15m', 15 * 60 * 1000, '15 minutes'],
    ['30m', 30 * 60 * 1000, '30 minutes'],
    ['1h', 60 * 60 * 1000, '1 hour'],
    ['3h', 3 * 60 * 60 * 1000, '3 hours'],
    ['6h', 6 * 60 * 60 * 1000, '6 hours'],
    ['12h', 12 * 60 * 60 * 1000, '12 hours'],
    ['24h', 24 * 60 * 60 * 1000, '24 hours'],
    ['3d', 3 * 24 * 60 * 60 * 1000, '3 days'],
    ['1w', 7 * 24 * 60 * 60 * 1000, '1 week'],
    ['15d', 15 * 24 * 60 * 60 * 1000, '15 days'],
    ['1mo', 30 * 24 * 60 * 60 * 1000, '1 month'],
    ['3mo', 90 * 24 * 60 * 60 * 1000, '3 months'],
    ['6mo', 180 * 24 * 60 * 60 * 1000, '6 months'],
    ['1y', 365 * 24 * 60 * 60 * 1000, '1 year']
  ];
  function netRangeParts(ms) {
    const clamped = Math.max(NET_RANGE_MIN, Math.min(NET_RANGE_MAX, Math.round(ms)));
    for (let i = NET_CUSTOM_UNITS.length - 1; i >= 0; i--) {
      const [u, mult] = NET_CUSTOM_UNITS[i];
      if (clamped >= mult && clamped % mult === 0) return { val: clamped / mult, unit: u };
    }
    for (let i = NET_CUSTOM_UNITS.length - 1; i >= 0; i--) {
      const [u, mult] = NET_CUSTOM_UNITS[i];
      if (clamped >= mult) return { val: Math.round(clamped / mult), unit: u };
    }
    return { val: Math.round(clamped / 1000), unit: 's' };
  }
  function netRangeShort(ms) {
    const preset = NET_RANGES.find(r => r[1] === ms);
    if (preset) return preset[0];
    const p = netRangeParts(ms);
    return p.val + p.unit;
  }
  function netRangeLabel(ms) {
    const preset = NET_RANGES.find(r => r[1] === ms);
    if (preset) return preset[2];
    const p = netRangeParts(ms);
    const meta = NET_CUSTOM_UNITS.find(x => x[0] === p.unit) || NET_CUSTOM_UNITS[1];
    return p.val + ' ' + (p.val === 1 ? meta[3] : meta[2]);
  }
  function netCustomLoad() {
    try {
      const raw = JSON.parse(localStorage.getItem(NET_CUSTOM_KEY) || 'null');
      if (raw && isFinite(+raw.val) && +raw.val > 0 && NET_CUSTOM_UNITS.some(u => u[0] === raw.unit)) {
        return { val: Math.round(+raw.val), unit: raw.unit };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:custom-load', e); }
    return { val: 45, unit: 'm' };
  }
  function netCustomToMs(val, unit) {
    const meta = NET_CUSTOM_UNITS.find(u => u[0] === unit);
    const n = Number(val);
    if (!meta || !isFinite(n) || n <= 0) return null;
    const ms = Math.round(n * meta[1]);
    return Math.max(NET_RANGE_MIN, Math.min(NET_RANGE_MAX, ms));
  }
  function deckNetRows(windowMs) {
    const cut = Date.now() - windowMs;
    return deckNetHist().filter(s => s.t >= cut && s.bps > 0);
  }
  // Stability from the spread of samples (coefficient of variation).
  function deckNetStability(rows) {
    if (!rows || rows.length < 3) return null;
    const avg = rows.reduce((a, s) => a + s.bps, 0) / rows.length;
    const sd = Math.sqrt(rows.reduce((a, s) => a + Math.pow(s.bps - avg, 2), 0) / rows.length);
    const cv = avg ? sd / avg : 1;
    return { cv, label: cv < 0.25 ? 'Stable' : cv < 0.55 ? 'Variable' : 'Unstable', tone: cv < 0.25 ? 'ok' : cv < 0.55 ? 'warn' : 'bad' };
  }
  // Share of samples fast enough for one 1080p stream, minus offline time.
  function deckNetUptime(rows, windowMs) {
    if (!rows || !rows.length) return null;
    const good = rows.filter(s => s.bps >= NET_NEED['1080p']).length / rows.length;
    const off = deckNetOfflineMs(windowMs);
    return Math.max(0, Math.min(100, Math.round(good * 100 - (off / windowMs) * 100)));
  }
  // Total lost-connectivity time inside a window, from offline→online pairs
  // in the breakage log (an unterminated 'offline' counts to now).
  function deckNetOfflineMs(windowMs) {
    try {
      const lg = deckNetLog().filter(x => x.t >= Date.now() - windowMs);
      let off = 0, downAt = null;
      lg.forEach(x => { if (x.kind === 'offline') downAt = x.t; else if (x.kind === 'online' && downAt) { off += x.t - downAt; downAt = null; } });
      if (downAt) off += Date.now() - downAt;
      return off;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:110', e); return 0; }
  }
  function netFmtBytes(b) {
    if (b == null || !isFinite(b) || b < 0) return '—';
    if (b >= 1e9) return (b / 1e9).toFixed(2) + ' GB';
    if (b >= 1e6) return (b / 1e6).toFixed(b >= 1e8 ? 0 : 1) + ' MB';
    if (b >= 1e3) return Math.round(b / 1e3) + ' KB';
    return Math.round(b) + ' B';
  }
  function netFmtDur(ms) {
    if (ms == null || !isFinite(ms) || ms <= 0) return 'None';
    if (ms < 120000) return Math.round(ms / 1000) + ' s';
    if (ms < 3600000) return Math.round(ms / 60000) + ' min';
    return (ms / 3600000).toFixed(1) + ' h';
  }
  // X-axis ticks in the user's date/time settings (zone, locale, 12/24 h).
  // Short ranges get clock times; 1w–1mo get one mark per local midnight
  // (labelled per day); 3mo+ get one per month. Cached for a minute — the
  // hover repaints on every mouse move.
  const NET_TICK_PLANS = [
    [2 * 60000, 'clock', 15000, 'sec'], [10 * 60000, 'clock', 60000, 'min'],
    [30 * 60000, 'clock', 5 * 60000, 'min'], [90 * 60000, 'clock', 15 * 60000, 'min'],
    [4 * 3600000, 'clock', 30 * 60000, 'min'], [12 * 3600000, 'clock', 2 * 3600000, 'hour'],
    [24 * 3600000, 'clock', 4 * 3600000, 'hour'], [3 * 86400000, 'clock', 12 * 3600000, 'hour'],
    [35 * 86400000, 'day'], [Infinity, 'month']
  ];
  let netTickCache = null;
  function netDtPrefs() { try { return typeof deckDatePrefs === 'function' ? deckDatePrefs() : DeckDateTime.defaults; } catch (e) { return {}; } }
  function netFmtPat(t, pat, o) {
    try { return DeckDateTime.format(t, pat, o, 'time'); } catch (e) { return new Date(t).toLocaleString(); }
  }
  // Configured zone's UTC offset (ms) at an instant.
  function netZoneOff(t, o) {
    const m = /([+-])(\d\d):(\d\d)/.exec(netFmtPat(t, 'Z', o));
    return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) * 60000 : -new Date(t).getTimezoneOffset() * 60000;
  }
  function netH12(o) {
    const f = String(o.timeFormat || '');
    if (/^locale-/.test(f)) { try { return !!new Intl.DateTimeFormat(o.dateLocale || undefined, { hour: 'numeric', timeZone: o.dateTimeZone || undefined }).resolvedOptions().hour12; } catch (e) { return true; } }
    return !/H/.test(f.replace(/\[[^\]]*\]/g, ''));
  }
  // Local midnights (in the configured zone) from a to b, DST-safe.
  function netMidnights(a, b, o) {
    const D = 86400000, out = [];
    let day = Math.floor((a + netZoneOff(a, o)) / D);
    for (let guard = 0; guard < 2000; guard++, day++) {
      let t = day * D - netZoneOff(day * D, o);
      t = day * D - netZoneOff(t, o);
      if (t > b) break;
      if (t >= a) out.push(t);
    }
    return out;
  }
  function deckNetTicks(windowMs, now) {
    now = now || Date.now();
    const o = netDtPrefs();
    const key = windowMs + '|' + Math.floor(now / 60000) + '|' + JSON.stringify(o);
    if (netTickCache && netTickCache.key === key) return netTickCache.val;
    const cut = now - windowMs, h12 = netH12(o);
    const plan = NET_TICK_PLANS.find(p => windowMs <= p[0]);
    const ticks = [];
    if (plan[1] === 'clock') {
      const step = plan[2], off = netZoneOff(now, o);
      const pat = plan[3] === 'sec' ? (h12 ? 'h:mm:ss' : 'HH:mm:ss') : plan[3] === 'min' ? (h12 ? 'h:mm A' : 'HH:mm') : (h12 ? 'h A' : 'HH:mm');
      for (let t = Math.ceil((cut + off) / step) * step - off; t <= now; t += step) {
        // A midnight inside 12h/24h names the new day instead of 12 AM.
        const midnight = plan[3] === 'hour' && netFmtPat(t, 'HH:mm', o) === '00:00';
        ticks.push({ t, label: midnight ? netFmtPat(t, 'ddd D', o) : netFmtPat(t, pat, o), major: midnight });
      }
      netTickCache = { key, val: { mode: 'point', ticks } };
      return netTickCache.val;
    }
    const mids = netMidnights(cut, now, o);
    if (plan[1] === 'day') {
      mids.forEach(t => ticks.push({ t, label: netFmtPat(t, windowMs <= 8 * 86400000 ? 'ddd D' : 'D MMM', o), major: netFmtPat(t, 'D', o) === '1' }));
    } else {
      mids.forEach(t => { if (netFmtPat(t, 'D', o) === '1') ticks.push({ t, label: netFmtPat(t, netFmtPat(t, 'M', o) === '1' ? 'MMM yyyy' : 'MMM', o), major: true }); });
    }
    netTickCache = { key, val: { mode: 'span', unit: plan[1], ticks } };
    return netTickCache.val;
  }
  function deckNetSpark(canvas,windowMs,hoverX){
    const now=Date.now(),series=deckNetSeries(windowMs);return DeckCharts.draw(canvas,series.rows,{style:localStorage.getItem('deck_net_chart_style')||'area',x:r=>r.t,y:r=>r.bps,format:v=>v===0?'0':pfNetFmt(v),start:now-windowMs,end:now,ticks:deckNetTicks(windowMs).ticks,gap:Math.max(10*60000,windowMs/40),hover:hoverX,label:'Download speed',empty:'No samples in this range. Measure now to start.',refs:[{value:NET_NEED['720p'],color:'#48a87e'},{value:NET_NEED['1080p'],color:'#6b91d5'}]});
  }
  // Per-day speed summary over a window, days split in the configured zone.
  function deckNetDaily(windowMs) {
    const o = netDtPrefs(), days = new Map();
    deckNetRows(windowMs).forEach((s) => {
      const key = netFmtPat(s.t, 'yyyy-MM-dd', o);
      const d = days.get(key) || { date: key, label: netFmtPat(s.t, 'ddd D MMM yyyy', o), v: [] };
      d.v.push(s.bps); days.set(key, d);
    });
    return [...days.values()].map((d) => {
      const v = d.v.slice().sort((a, b) => a - b);
      return { date: d.date, label: d.label, samples: v.length, avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), min: v[0], max: v[v.length - 1], median: v[Math.round((v.length - 1) / 2)] };
    });
  }
  // The full report for one range as text / CSV / JSON. `tiles` and `agg`
  // come from the open modal so the export matches what's on screen.
  function deckNetReport(windowMs, tiles, agg) {
    const now = Date.now(), label = netRangeLabel(windowMs);
    const dt = (t) => { try { return deckDateTime(new Date(t)); } catch (e) { return new Date(t).toISOString(); } };
    const rows = deckNetRows(windowMs), daily = deckNetDaily(windowMs), stats = deckNetStats(windowMs);
    const series = deckNetSeries(windowMs);
    const log = deckNetLog().filter(x => x.t >= now - windowMs);
    const mbps = (b) => (b / 1e6).toFixed(2);
    const pad = (s, n) => String(s).padEnd(n);
    const filterLine = 'Outlier filter: ' + deckNetOutlierLabel(series.mode) +
      (isFinite(series.limit) ? ' — ' + series.hidden + ' of ' + series.all.length + ' samples hidden above ' + pfNetFmt(series.limit) : ' — every sample plotted');
    const txt = ['Deck network report', 'Generated: ' + dt(now), 'Range: last ' + label + ' (' + dt(now - windowMs) + ' → ' + dt(now) + ')', filterLine, '',
      tiles.map(t => t.label + ': ' + t.value + (t.detail ? ' (' + t.detail + ')' : '')).join('\n'), '', agg, '',
      'Per day:',
      daily.length ? [pad('Day', 18) + pad('Samples', 9) + pad('Avg', 12) + pad('Min', 12) + pad('Max', 12) + 'Median']
        .concat(daily.map(d => pad(d.label, 18) + pad(d.samples, 9) + pad(pfNetFmt(d.avg), 12) + pad(pfNetFmt(d.min), 12) + pad(pfNetFmt(d.max), 12) + pfNetFmt(d.median))).join('\n') : '(no samples)',
      '', 'Log:', log.length ? log.map(x => dt(x.t) + '  ' + x.kind + '  ' + (x.detail || '')).join('\n') : '(nothing recorded)'].join('\n');
    const cell = (x) => { let s = String(x == null ? '' : x); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const csv = '﻿' + [['time_utc', 'time_local', 'mbps', 'bps', 'rtt_ms', 'source']]
      .concat(rows.map(s => [new Date(s.t).toISOString(), dt(s.t), mbps(s.bps), s.bps, s.rtt == null ? '' : s.rtt, s.src || '']))
      .map(r => r.map(cell).join(',')).join('\r\n');
    const json = JSON.stringify({ exportedAt: new Date(now).toISOString(), range: { label, ms: windowMs, from: new Date(now - windowMs).toISOString(), to: new Date(now).toISOString() },
      outliers: { mode: series.mode, label: deckNetOutlierLabel(series.mode), limit: isFinite(series.limit) ? series.limit : null, hidden: series.hidden, plotted: series.rows.length, total: series.all.length },
      tiles, stats, daily, samples: rows, log }, null, 2);
    return { txt, csv, json };
  }
  const NET_KIND = { slow: ['Slow', 'warn'], offline: ['Offline', 'bad'], online: ['Back online', 'ok'], 'probe-fail': ['Probe failed', 'warn'] };
  function deckNetOpen() {
    try {
      let range = 12 * 3600000;
      try { const r = +localStorage.getItem('deck_net_range'); if (isFinite(r) && r >= NET_RANGE_MIN && r <= NET_RANGE_MAX) range = r; } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:182', e); }
      const isPreset = (ms) => NET_RANGES.some(x => x[1] === ms);
      const customPref = isPreset(range) ? netCustomLoad() : netRangeParts(range);
      const fmtT = (t) => { try { return deckTime(new Date(t)); } catch (e) { return ''; } };
      const fmtDT = (t) => { try { return deckDateTime(new Date(t)); } catch (e) { return ''; } };
      const bd = msModal('netModal',
        '<h2>Network health</h2>' +
        '<div class="net-tiles" id="netTiles"></div>' +
        '<div class="net-sec-h"><span class="menu-group-label">Download speed</span><span class="net-range" id="netRange">' +
        NET_RANGES.map(([k, v, label]) => '<button type="button" data-r="' + v + '" title="Last ' + label + '">' + k + '</button>').join('') +
        '<button type="button" class="net-custom-btn" id="netCustomBtn" title="Set a custom time interval">Custom</button></span></div>' +
        '<div class="net-custom-bar" id="netCustomBar" hidden>' +
        '<span>Last</span>' +
        '<input type="number" id="netCustomVal" min="1" max="3650" step="1" value="' + escHtml(String(customPref.val)) + '" aria-label="Custom interval value">' +
        '<select id="netCustomUnit" aria-label="Custom interval unit">' +
        NET_CUSTOM_UNITS.map(([u, , plural]) => '<option value="' + u + '"' + (u === customPref.unit ? ' selected' : '') + '>' + plural + '</option>').join('') +
        '</select>' +
        '<button type="button" class="primary" id="netCustomApply">Apply</button>' +
        '<span class="net-custom-hint" id="netCustomHint">10 seconds – 5 years</span>' +
        '</div>' +
        '<div class="net-graph"><canvas id="netSpark"></canvas><div class="net-hover" id="netHover" hidden></div></div>' +
        '<div class="deck-chart-legend"><span><i class="chart-speed"></i>Download speed</span><span><i class="chart-720"></i>720p reference</span><span><i class="chart-1080"></i>1080p reference</span><small>Gaps: no samples \u00b7 Arrow keys: inspect</small></div><div class="net-agg" id="netAgg"></div>' +
        '<div class="menu-group-label">Your streams</div><div class="net-streams" id="netStreams"></div>' +
        '<div class="menu-group-label">Breakage log</div><div class="net-log" id="netLog"></div>' +
        '<div class="actions"><button type="button" id="netMeasure">Measure now</button><button type="button" id="netCopy">Copy report</button><button type="button" id="netExport" title="Save this range as a CSV of samples, a JSON report or a text summary">Export…</button><button type="button" id="netClear">Clear history</button><button type="button" class="primary" id="netClose">Done</button></div>',
        'ms-modal net-modal');
      let hoverX = null;
      const paintChart=()=>{
          const hit = deckNetSpark(bd.querySelector('#netSpark'), range, hoverX);
          const hv = bd.querySelector('#netHover');hv.setAttribute('aria-live','polite');
          if (hit && hoverX != null) {
            hv.hidden = false;
            // Past today (or on multi-day ranges) the time alone is ambiguous.
            const when = range > 24 * 3600000 || new Date(hit.t).toDateString() !== new Date().toDateString() ? fmtDT(hit.t) : fmtT(hit.t);
            const readout = pfNetFmt(hit.bps) + (hit.rtt != null ? ' · ' + hit.rtt + ' ms' : '') + ' · ' + when + (hit.src ? ' · ' + (hit.src === 'rollup' ? (Date.now() - hit.t > 90 * 86400000 ? 'daily avg' : 'hourly avg') : hit.src) : '');
            if(hv.textContent!==readout)hv.textContent=readout;
            hv.style.left = Math.max(0, Math.min(hoverX - 60, (bd.querySelector('#netSpark').clientWidth || 300) - (hv.offsetWidth || 190) - 4)) + 'px';
          } else hv.hidden = true;
      };
      const paint = () => {
        try {
          const e2 = (typeof p4Est === 'function') ? p4Est() : null;
          const bps = e2 && e2.bps;
          const rtt = (P4 && P4.probe && P4.probe.rttMs != null) ? P4.probe.rttMs : null;
          const series = deckNetSeries(range);
          const rows = series.rows;
          const allRows = series.all;
          const stab = deckNetStability(rows);
          const up = deckNetUptime(rows, range);
          const n1080 = bps ? Math.floor(bps / NET_NEED['1080p']) : null;
          const n720 = bps ? Math.floor(bps / NET_NEED['720p']) : null;
          const tile = (label, val, sub, tone) => '<div class="net-tile' + (tone ? ' ' + tone : '') + '"><span class="net-tl">' + escHtml(label) + '</span><b>' + escHtml(val) + '</b><span class="net-ts">' + escHtml(sub || '') + '</span></div>';
          bd.querySelector('#netTiles').innerHTML =
            tile('Speed now', pfNetFmt(bps), deckNetConn() + ' · ' + ((e2 && e2.src) || '?'), !navigator.onLine ? 'bad' : (bps && bps < NET_NEED['720p'] ? 'warn' : '')) +
            tile('Latency', rtt != null ? rtt + ' ms' : '—', rtt == null ? 'measure to see' : rtt < 60 ? 'snappy' : rtt < 150 ? 'fine for live' : 'laggy — live delay grows', rtt == null ? '' : rtt < 150 ? 'ok' : 'warn') +
            tile('Stability', stab ? stab.label : '—', stab ? '±' + Math.round(stab.cv * 100) + '% swing' : 'needs a few samples', stab ? stab.tone : '') +
            tile('Uptime', up != null ? up + '%' : '—', 'of the time fast enough for 1080p', up == null ? '' : up >= 95 ? 'ok' : up >= 80 ? 'warn' : 'bad') +
            tile('Capacity', n1080 != null ? n1080 + (n1080 === 1 ? ' stream' : ' streams') : '—', n720 != null ? 'at 1080p · ' + n720 + ' at 720p' : '', n1080 == null ? '' : n1080 >= 1 ? 'ok' : 'warn') +
            (function () {
              // Extra tiles: dips, lost-connectivity time, data pulled over the
              // window, direction of the speed, and how fresh the last sample is.
              const slowRows = rows.filter(r => r.bps < NET_NEED['720p']);
              const slowShare = rows.length ? slowRows.length / rows.length * 100 : null;
              const offMs = deckNetOfflineMs(range);
              let bytes = 0;
              for (let k = 1; k < rows.length; k++) {
                const dt = Math.min(rows[k].t - rows[k - 1].t, 600000) / 1000; // seconds — a >10 min gap only counts 10 min of drawing
                if (dt > 0) bytes += rows[k - 1].bps * dt / 8;
              }
              let trend = null;
              if (rows.length >= 8) {
                const tailN = Math.max(4, Math.floor(rows.length / 4));
                const tail = rows.slice(-tailN);
                const head = rows.slice(0, rows.length - tail.length);
                const headAvg = head.reduce((a, r) => a + r.bps, 0) / head.length;
                const tailAvg = tail.reduce((a, r) => a + r.bps, 0) / tail.length;
                if (headAvg > 0) trend = { pct: Math.round((tailAvg - headAvg) / headAvg * 100), up: tailAvg >= headAvg };
              }
              const lastRow = allRows.length ? allRows[allRows.length - 1] : null;
              return tile('Trend', trend ? (trend.up ? '▲ ' : '▼ ') + Math.abs(trend.pct) + '%' : '—',
                'recent quarter vs older', trend && trend.pct <= -30 ? 'warn' : '') +
                tile('Slow dips', rows.length ? (slowRows.length ? slowRows.length + '×' : 'None') : '—',
                  'under 720p, 3 Mbps', rows.length ? (slowShare >= 30 ? 'warn' : (slowRows.length ? '' : 'ok')) : '') +
                tile('Offline', rows.length ? netFmtDur(offMs) : '—', 'lost connectivity in range', rows.length && offMs > 0 ? 'warn' : '') +
                tile('Data pulled', rows.length ? netFmtBytes(bytes) : '—', 'estimated this range', '') +
                tile('Measured', lastRow ? deckAgo(lastRow.t) : '—', lastRow ? 'last sample · ' + (lastRow.src || 'probe') : 'no samples yet',
                  lastRow && Date.now() - lastRow.t > 900000 ? 'warn' : '');
            })();
          bd.querySelectorAll('#netRange button[data-r]').forEach(b => b.classList.toggle('on', +b.dataset.r === range));
          const cBtn = bd.querySelector('#netCustomBtn');
          if (cBtn) {
            const customActive = !isPreset(range);
            cBtn.classList.toggle('on', customActive);
            cBtn.textContent = customActive ? netRangeShort(range) + ' \u270e' : 'Custom';
            cBtn.title = customActive ? 'Custom interval: last ' + netRangeLabel(range) + ' (click to edit)' : 'Set a custom time interval';
          }
          const s2 = deckNetStats(range);
          bd.querySelector('#netAgg').innerHTML=s2?[['Samples',String(s2.n)],['Average',pfNetFmt(s2.avg)],['Minimum',pfNetFmt(s2.min)],['Maximum',pfNetFmt(s2.max)],['Median',pfNetFmt(s2.median)],['95th percentile',pfNetFmt(s2.p95)]].map(([label,value])=>'<span><small>'+escHtml(label)+'</small><strong>'+escHtml(value)+'</strong></span>').join('')+
            (s2.hidden?'<span class="net-out-note" title="'+escHtml(deckNetOutlierLabel(s2.mode)+' hides speed spikes above '+pfNetFmt(s2.limit)+'. Raw samples stay in exports and the breakage log.')+'">'+escHtml(s2.hidden+' hidden above '+pfNetFmt(s2.limit))+'</span>':'')+'<span class="net-out-note net-out-total" title="Every sample, before filtering">'+escHtml(s2.rawN+' recorded \u00b7 peak '+pfNetFmt(s2.rawMax))+'</span>':'<span>No samples in this range.</span>';
          const loaded = [];
          for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && slots[i].url) loaded.push(i);
          // Local files use no bandwidth: list them, but leave them out of the need.
          const isLocal = (i) => /^file:/i.test(String(slots[i].url || ''));
          const netCount = loaded.filter(i => !isLocal(i)).length;
          const need = netCount * NET_NEED['1080p'];
          bd.querySelector('#netStreams').innerHTML = loaded.length
            ? loaded.map((i) => {
              const s = slots[i];
              let nm = s.label || '';
              try { nm = deckFriendlyLabel(s.url, s.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:226', e); }
              // Per-slot playback stats: quality, net estimate, buffer health
              // and dropped frames for native media; embeds keep 'embed'.
              const bits = [];
              try {
                const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video')) || null;
                if (v && v.tagName === 'VIDEO') {
                  if (v.videoHeight) bits.push(v.videoHeight + 'p');
                  // Audio-only media plays in a <video> element and reports no
                  // picture; say so rather than leaving just a buffer figure.
                  else if (v.readyState >= 1 && !v.videoWidth) bits.push('audio');
                  try {
                    const h = v._deckHls;
                    if (h && isFinite(h.bandwidthEstimate) && h.bandwidthEstimate > 0) bits.push('≈' + pfNetFmt(h.bandwidthEstimate));
                  } catch (e2) { if (typeof deckWarn === 'function') deckWarn('145-net-health:232', e2); }
                  try {
                    if (v.buffered && v.buffered.length && isFinite(v.currentTime)) {
                      for (let k = 0; k < v.buffered.length; k++) {
                        if (v.buffered.start(k) <= v.currentTime + 0.2 && v.buffered.end(k) >= v.currentTime) {
                          bits.push('+' + Math.round(v.buffered.end(k) - v.currentTime) + ' s buffer');
                          break;
                        }
                      }
                    }
                  } catch (e2) { if (typeof deckWarn === 'function') deckWarn('145-net-health:240', e2); }
                  try {
                    const fq = v.getVideoPlaybackQuality && v.getVideoPlaybackQuality();
                    if (fq && fq.droppedVideoFrames && fq.totalVideoFrames) bits.push(fq.droppedVideoFrames + (fq.droppedVideoFrames === 1 ? ' dropped frame' : ' dropped frames'));
                  } catch (e2) { if (typeof deckWarn === 'function') deckWarn('145-net-health:247', e2); }
                } else if (v && v.tagName === 'AUDIO') bits.push('audio');
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:228', e); }
              if (isLocal(i)) bits.unshift('local file');
              if (!bits.length) bits.push('embed');
              let platform = '';
              try { platform = (typeof deckPlatOf === 'function') ? deckPlatOf(s.url) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:plat', e); }
              const platformName = { youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', dgg: 'DGG', x: 'X', spotify: 'Spotify' }[platform] || 'Stream';
              let channelName = '';
              try { const ch = (typeof deckChannelOf === 'function') ? deckChannelOf(s.url) : null; channelName = (ch && ch.name) || (typeof deckVinfoGet === 'function' ? ((deckVinfoGet(s.url) || {}).channel || '') : ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:channel', e); }
              let thumb = '';
              try {
                if (isLocal(i) && typeof deckLocalThumbSrc === 'function') thumb = deckLocalThumbSrc(s.url) || '';
                else {
                  const p = parseUrl(s.url) || {};
                  if (p.kind === 'youtube' && p.id) thumb = 'https://i.ytimg.com/vi/' + encodeURIComponent(p.id) + '/mqdefault.jpg';
                  else if (typeof deckLiveThumb === 'function') thumb = deckLiveThumb(s.url) || '';
                  if (!thumb) thumb = (typeof deckVinfoGet === 'function' ? ((deckVinfoGet(s.url) || {}).thumb || '') : '') || (typeof slpThumb === 'function' ? slpThumb(s) : '') || '';
                }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:thumb', e); }
              let avatar = '';
              try { if (typeof deckAvatarTag === 'function') avatar = deckAvatarTag(s.url, 18); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:avatar', e); }
              if (avatar && avatar.indexOf('deck-av-ph') >= 0 && typeof deckIcon === 'function') {
                try { avatar = avatar.replace(/^(<span[^>]*>)/, '$1' + deckIcon('user')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:avatar-icon', e); }
              }
              return '<div class="net-srow" title="' + escHtml([channelName || nm, platformName].filter(Boolean).join(' · ')) + '">' +
                '<span class="net-sn">S' + (i + 1) + '</span>' +
                '<span class="net-sthumb" title="' + escHtml(nm) + '">' + ((typeof deckIcon === 'function' && deckIcon('film')) || '') + (thumb ? '<img alt="" src="' + escHtml(thumb) + '" loading="lazy" data-remove-on-error="1">' : '') + '</span>' +
                '<span class="net-sav" title="' + escHtml((channelName || 'Channel') + ' · ' + platformName) + '">' + (avatar || ((typeof deckIcon === 'function' && deckIcon('user')) || '')) + '</span>' +
                '<span class="net-st">' + escHtml(nm) + '</span><em>' + escHtml(bits.join(' · ')) + '</em></div>';
            }).join('') + '<div class="net-sneed ' + (bps && bps < need ? 'warn' : 'ok') + '">' + escHtml(!netCount ? 'Local files only — no network needed.' : netCount + ' stream' + (netCount === 1 ? '' : 's') + ' at 1080p need ~' + pfNetFmt(need) + (bps ? (bps >= need ? ' — you have headroom.' : ' — more than you have now; lower the quality or close a slot.') : '.')) + '</div>'
            : '<div class="ms-empty">Nothing playing.</div>';
          const lg = deckNetLog().slice().reverse().slice(0, 40);
          const paintLog = () => {
            bd.querySelector('#netLog').innerHTML = lg.length
              ? lg.map(x => { const k = NET_KIND[x.kind] || [x.kind, '']; return '<div class="net-lrow"><span class="net-lt" title="' + escHtml(deckDateTime(new Date(x.t))) + '">' + escHtml(fmtT(x.t)) + '<i>' + escHtml(deckAgo(x.t)) + '</i></span><span class="net-lk ' + k[1] + '">' + escHtml(k[0]) + '</span><span class="net-ld">' + escHtml(x.detail || '') + '</span></div>'; }).join('')
              : '<div class="ms-empty">No breakage recorded.</div>';
          };
          if (typeof deckKeepScroll === 'function') deckKeepScroll(bd, paintLog);
          else paintLog();
          paintChart();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:243', e); }
      };
      paint();
      const cv = bd.querySelector('#netSpark');
      const outlier=document.createElement('select');outlier.id='netOutlier';outlier.setAttribute('aria-label','Outlier filter');outlier.title='Hide high speed spikes so the typical range fills the chart. Raw samples stay in exports and the breakage log.';
      for(const [value,label]of NET_OUTLIER_MODES){const o=document.createElement('option');o.value=value;o.textContent=label;outlier.append(o);}
      outlier.value=deckNetOutlierMode();outlier.onchange=()=>{try{localStorage.setItem(NET_OUTLIER_KEY,outlier.value);}catch(e){if(typeof deckWarn==='function')deckWarn('145-net-health:outlier',e);}hoverX=null;paint();};bd.querySelector('.net-sec-h').append(outlier);
      const chartType=document.createElement('select');chartType.setAttribute('aria-label','Download speed chart style');
      for(const [value,label]of [['area','Area'],['line','Line'],['bars','Vertical bars'],['step','Step'],['scatter','Scatter']]){const o=document.createElement('option');o.value=value;o.textContent=label;chartType.append(o);}
      chartType.value=localStorage.getItem('deck_net_chart_style')||'area';if(!chartType.value)chartType.value='area';chartType.onchange=()=>{localStorage.setItem('deck_net_chart_style',chartType.value);paintChart();};bd.querySelector('.net-sec-h').append(chartType);
      deckChartExportButton(bd.querySelector('.net-sec-h'),bd.querySelector('#netSpark'),'network-speed','Download speed',[{label:'Download speed'},{label:'720p reference (3 Mbps)',color:'#48a87e'},{label:'1080p reference (6 Mbps)',color:'#6b91d5'}]);
      const chartStorage=e=>{if(e.key==='deck_net_chart_style'&&bd.isConnected){chartType.value=localStorage.getItem('deck_net_chart_style')||'area';if(!chartType.value)chartType.value='area';paintChart();}else if(e.key===NET_OUTLIER_KEY&&bd.isConnected){outlier.value=deckNetOutlierMode();paint();}};window.addEventListener('storage',chartStorage);
      cv.tabIndex=0;cv.setAttribute('aria-description','Use Left and Right arrows to inspect samples. Home and End jump to the first and latest sample.');
      let raf=0;const schedule=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(bd.isConnected)paintChart();});};
      cv.addEventListener('pointermove',e=>{hoverX=e.clientX-cv.getBoundingClientRect().left;schedule();});
      cv.addEventListener('pointerleave',()=>{if(!cv.matches(':focus-visible')){hoverX=null;schedule();}});
      cv.addEventListener('focus',()=>{if(cv.matches(':focus-visible')){hoverX=cv._deckChartLayout?.x.at(-1)??0;schedule();}});
      cv.addEventListener('blur',()=>{hoverX=null;schedule();});
      cv.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End','Escape'].includes(e.key))return;e.preventDefault();const xs=cv._deckChartLayout?.x||[];if(e.key==='Escape'){hoverX=null;cv.blur();}else if(xs.length){let index=xs.reduce((best,x,i)=>Math.abs(x-(hoverX??x))<Math.abs(xs[best]-(hoverX??x))?i:best,0);index=e.key==='Home'?0:e.key==='End'?xs.length-1:Math.max(0,Math.min(xs.length-1,index+(e.key==='ArrowRight'?1:-1)));hoverX=xs[index];}schedule();});
      const ro=new ResizeObserver(schedule);ro.observe(cv.parentElement);
      const theme=()=>schedule(),mo=new MutationObserver(theme);mo.observe(document.documentElement,{attributes:true,attributeFilter:['class','style','data-theme']});mo.observe(document.body,{attributes:true,attributeFilter:['class','style','data-theme']});
      const closed=new MutationObserver(()=>{if(!bd.isConnected){ro.disconnect();mo.disconnect();closed.disconnect();window.removeEventListener('storage',chartStorage);if(raf)cancelAnimationFrame(raf);}});closed.observe(document.body,{childList:true,subtree:true});
      const customBar = bd.querySelector('#netCustomBar');
      const customVal = bd.querySelector('#netCustomVal');
      const customUnit = bd.querySelector('#netCustomUnit');
      const customHint = bd.querySelector('#netCustomHint');
      const applyCustom = () => {
        const ms = netCustomToMs(customVal.value, customUnit.value);
        if (!ms) {
          if (customHint) customHint.textContent = 'Enter a positive number';
          return;
        }
        const norm = netRangeParts(ms);
        customVal.value = String(norm.val);
        customUnit.value = norm.unit;
        range = ms; hoverX = null;
        try {
          localStorage.setItem('deck_net_range', String(range));
          localStorage.setItem(NET_CUSTOM_KEY, JSON.stringify(norm));
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('145-net-health:custom-save', err); }
        if (customHint) customHint.textContent = 'Showing last ' + netRangeLabel(range);
        if (customBar) customBar.hidden = true;
        paint();
      };
      bd.querySelector('#netCustomApply').addEventListener('click', applyCustom);
      customVal.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCustom(); } });
      bd.querySelector('#netRange').addEventListener('click', (e) => {
        if (e.target.closest('#netCustomBtn')) {
          if (customBar) {
            customBar.hidden = !customBar.hidden;
            if (!customBar.hidden) {
              const p = isPreset(range) ? netCustomLoad() : netRangeParts(range);
              customVal.value = String(p.val);
              customUnit.value = p.unit;
              if (customHint) customHint.textContent = '10 seconds – 5 years';
              customVal.focus();
              customVal.select();
            }
          }
          return;
        }
        const b = e.target.closest('button[data-r]');
        if (!b) return;
        range = +b.dataset.r;hoverX=null;
        if (customBar) customBar.hidden = true;
        try { localStorage.setItem('deck_net_range', String(range)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('145-net-health:253', err); }
        paint();
      });
      const tick = setInterval(() => { if (!bd.isConnected) { clearInterval(tick); return; } if (hoverX == null) paint(); }, 15000);
      bd.querySelector('#netMeasure').addEventListener('click', async () => {
        const b = bd.querySelector('#netMeasure');
        try { b.disabled = true; b.textContent = 'Measuring…'; if (typeof p4ProbeRefresh === 'function') await p4ProbeRefresh(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:259', e); }
        try { b.disabled = false; b.textContent = 'Measure now'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('145-net-health:260', err); }
        paint();
      });
      const report = () => deckNetReport(range,
        Array.from(bd.querySelectorAll('.net-tile')).map(t => ({ label: t.querySelector('.net-tl').textContent, value: t.querySelector('b').textContent, detail: t.querySelector('.net-ts').textContent })),
        Array.from(bd.querySelectorAll('#netAgg > span')).map(el=>el.querySelector('small')?el.querySelector('small').textContent+': '+el.querySelector('strong').textContent:el.textContent).join(' · '));
      bd.querySelector('#netCopy').addEventListener('click', () => {
        try {
          navigator.clipboard.writeText(report().txt);
          errorLine.textContent = 'Network report copied.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:269', e); }
      });
      bd.querySelector('#netExport').addEventListener('click', async () => {
        const b = bd.querySelector('#netExport');
        try {
          b.disabled = true;
          const r = report();
          if (window.deck && window.deck.saveNetReport) {
            const res = await window.deck.saveNetReport({ csv: r.csv, json: r.json, txt: r.txt });
            errorLine.textContent = res && res.ok ? 'Network report saved: ' + res.file : res && res.cancelled ? 'Export cancelled.' : 'Export failed: ' + ((res && res.error) || 'could not save file');
          } else {
            const url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
            a.href = url; a.download = 'deck-network-' + new Date().toISOString().slice(0, 10) + '.csv';
            document.body.append(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
          }
        } catch (e) { errorLine.textContent = 'Export failed: ' + String((e && e.message) || e); }
        finally { b.disabled = false; }
      });
      bd.querySelector('#netClear').addEventListener('click', async () => {
        if (!(await deckConfirm('Clear network history?', 'Samples + breakage log are forgotten.', 'Clear'))) return;
        try { localStorage.removeItem(NETH_KEY); localStorage.removeItem(NETL_KEY); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:273', e); }
        paint();
      });
      bd.querySelector('#netClose').addEventListener('click', () => bd.remove());
      return bd;
    } catch (e) { return null; }
  }
  try {
    deckPaletteExtra.push({ label: 'Network health: speed, latency, log…', run: () => deckNetOpen(), hay: 'network speed bandwidth latency connectivity log history' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:282', e); }
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !menu.querySelector('#netHealthBtn')) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'netHealthBtn'; b.setAttribute('data-dm', '1');
      b.textContent = 'Network health…'; b.addEventListener('click', () => deckNetOpen()); menu.appendChild(b);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:289', e); }
  try {
    Object.assign(window.__deck25, {
      netOpen: () => { deckNetOpen(); return true; },
      netHist: () => deckNetHist(),
      netLog: () => deckNetLog(),
      netStats: (h) => deckNetStats((h || 2) * 3600000),
      netSeries: (ms) => { const s = deckNetSeries(ms); return { mode: s.mode, limit: s.limit, hidden: s.hidden, total: s.all.length, plotted: s.rows.length }; },
      netOutlierModes: () => NET_OUTLIER_MODES.map(m => ({ value: m[0], label: m[1] })),
      netOutlier: (mode) => { if (mode === undefined) return deckNetOutlierMode(); try { localStorage.setItem(NET_OUTLIER_KEY, mode); } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:outlier-set', e); } return deckNetOutlierMode(); },
      netRanges: () => NET_RANGES.map(([k, ms, label]) => ({ key: k, ms, label })),
      netTicks: (ms) => deckNetTicks(ms),
      netDaily: (ms) => deckNetDaily(ms),
      netSample: (bps, rtt, src) => { deckNetSample(bps, rtt, src); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('145-net-health:298', e); }
