  // ═══ Pack 4: live network + queue auto-remove ═══
  // Network pill v2: hls.js estimates only exist while a native player runs.
  // Otherwise the pill measures for real: 3 small CORS-enabled thumbnails,
  // bytes over time, cached 30 s, refreshed in the background + on click.
  // Queue auto-remove: finished videos leave the Media queue (toggle,
  // default on), deferred so end-of-video advance runs first.
  const P4 = { probe: null, probing: null, warnedNet: false };
  const p4Get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const p4Put = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) {} };

  // ——— Active throughput probe ———
  function p4ProbeUrls() {
    const urls = [];
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        const id = s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') && s.parsed.id;
        if (id && urls.length < 2) urls.push('https://i.ytimg.com/vi/' + id + '/mqdefault.jpg');
      }
    } catch (e) {}
    while (urls.length < 3) urls.push('https://i.ytimg.com/vi/jNQXAC9IVRw/' + ['default.jpg', 'mqdefault.jpg', 'hqdefault.jpg'][urls.length % 3]);
    return urls.slice(0, 3);
  }
  // fetchFn(url) -> Promise<{bytes}> — injectable for tests.
  async function p4Probe(fetchFn) {
    const f = fetchFn || fetch;
    const urls = p4ProbeUrls();
    let bytes = 0;
    const t0 = performance.now();
    for (const u of urls) {
      const r = await f(u, { mode: 'cors', cache: 'no-store' });
      const b = await r.blob();
      bytes += (b && b.size) || 0;
      if (!bytes) throw new Error('empty');
    }
    const sec = Math.max(0.05, (performance.now() - t0) / 1000);
    return { bps: Math.round(bytes * 8 / sec), bytes, urls: urls.length };
  }
  async function p4ProbeRefresh(force, fetchFn) {
    if (P4.probing) return P4.probing;
    P4.probing = (async () => {
      try {
        const r = await p4Probe(fetchFn);
        P4.probe = { bps: r.bps, at: Date.now() };
        return P4.probe;
      } catch (e) {
        return P4.probe;
      } finally {
        P4.probing = null;
        try { pfNetPaint(); } catch (err) {}
      }
    })();
    if (force) return P4.probing;
    return P4.probing;
  }
  function p4Est() {
    // Live hls.js estimates win; then a fresh probe; then the static downlink.
    try {
      let best = null;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        const h = v && v._deckHls;
        if (h && isFinite(h.bandwidthEstimate)) best = Math.max(best || 0, h.bandwidthEstimate);
      }
      if (best != null) return { bps: best, src: 'hls' };
    } catch (e) {}
    if (P4.probe && Date.now() - P4.probe.at < 60000) return { bps: P4.probe.bps, src: 'probe', age: Math.round((Date.now() - P4.probe.at) / 1000) };
    try {
      const c = navigator.connection;
      if (c && isFinite(c.downlink)) return { bps: c.downlink * 1e6, src: 'downlink' };
    } catch (e) {}
    return { bps: null, src: 'none' };
  }
  // Replaces 66's estimator/paint with live sources (same pill element).
  try {
    pfNetEstimate = function() {
      const e = p4Est();
      try { PF.netEst = e.bps; } catch (err) {}
      return e.bps;
    };
  } catch (e) {}
  try {
    pfNetPaint = function() {
      try {
        let pill = document.getElementById('netPill');
        if (!pill) {
          const host = document.querySelector('.header-actions');
          if (!host) return;
          pill = document.createElement('button');
          pill.type = 'button';
          pill.id = 'netPill'; pill.className = 'pin-btn net-pill';
          // Below the pill: beside it there's no room and the bubble clips.
          pill.setAttribute('data-tip-pos', 'below');
          pill.title = 'Measured download bandwidth — click to measure now';
          pill.addEventListener('click', () => {
            p4ProbeRefresh(true).then(r => {
              errorLine.textContent = r ? ('Measured ~' + pfNetFmt(r.bps) + ' down.') : 'Measurement failed — playing video is the fallback signal.';
            }).catch(() => {});
          });
          host.appendChild(pill);
        }
        const e = p4Est();
        pill.textContent = (e.bps != null && e.bps < 2e6 ? '▼ ' : '▲ ') + pfNetFmt(e.bps);
        // Bandwidth only matters for network streams: hidden with none loaded,
        // amber (not the orange "on" state) only when it is actually low.
        let net = false;
        try { net = slots.some(s => s && s.url && !(typeof deckLocalReal === 'function' && deckLocalReal(s.url)) && !/^file:/i.test(s.url)); } catch (err) {}
        pill.hidden = !net;
        pill.classList.toggle('net-low', net && e.bps != null && e.bps < 2e6);
        pill.title = e.src === 'hls' ? 'Measured download bandwidth (hls.js estimate, live)'
          : e.src === 'probe' ? 'Measured download bandwidth (probed ' + e.age + 's ago — click to measure now)'
          : 'Measured download bandwidth (connection downlink — click to measure now)';
      } catch (err) {}
    };
  } catch (e) {}
  setInterval(() => { try { p4ProbeRefresh(false); } catch (e) {} }, 20000);
  setTimeout(() => { try { p4ProbeRefresh(false); } catch (e) {} }, 4000);
  // Repaint often so the pill tracks live hls.js estimates essentially live.
  setInterval(() => { try { pfNetPaint(); } catch (e) {} }, 3000);

  // ——— Queue auto-remove watched ———
  function qAutoRmOn() { return p4Get('deck_queue_autorm', '1') === '1'; }
  // Synchronous sweep (tested). Returns removed count. Keeps index valid by
  // re-finding the current item first (falls back to clamping).
  function qAutoSweep() {
    if (!qAutoRmOn()) return 0;
    let n = 0;
    try {
      if (!ytQueue.length) return 0;
      const cur = ytQueue[ytQueueIndex] && ytQueue[ytQueueIndex].url;
      const kept = ytQueue.filter(q => {
        let done = false;
        try { const w = deckWatchInfo(q.url); done = !!(w && w.done); } catch (e) {}
        if (done) n++;
        return !done;
      });
      if (!n) return 0;
      ytQueue = kept;
      const ni = cur ? ytQueue.findIndex(q => q.url === cur) : -1;
      ytQueueIndex = ni >= 0 ? ni : Math.max(0, Math.min(ytQueueIndex, ytQueue.length - 1));
      saveQueue(); renderQueue();
      errorLine.textContent = 'Removed ' + n + ' watched video' + (n === 1 ? '' : 's') + ' from the Media queue.';
    } catch (e) {}
    return n;
  }
  function qAutoSweepSoon() {
    try { clearTimeout(qAutoSweepSoon._t); } catch (e) {}
    qAutoSweepSoon._t = setTimeout(() => { try { qAutoSweep(); } catch (e) {} }, 1500);
  }
  try {
    const __markDoneQR = deckWatchMarkDone;
    deckWatchMarkDone = function(url, label) {
      const r = __markDoneQR.apply(this, arguments);
      try { qAutoSweepSoon(); } catch (e) {}
      return r;
    };
  } catch (e) {}
  setInterval(() => { try { qAutoSweep(); } catch (e) {} }, 30000);

  // ——— Settings wiring ———
  function qAutoSyncSettings() {
    try { const cb = document.getElementById('setQueueAutoRm'); if (cb) cb.checked = qAutoRmOn(); } catch (e) {}
  }
  function qAutoSaveSettings() {
    try { const cb = document.getElementById('setQueueAutoRm'); if (cb) p4Put('deck_queue_autorm', cb.checked ? '1' : '0'); } catch (e) {}
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(qAutoSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) ssave.addEventListener('click', () => setTimeout(qAutoSaveSettings, 0));
  } catch (e) {}
  try {
    Object.assign(window.__deck25, {
      netProbe: (force) => p4ProbeRefresh(!!force),
      netProbeWith: (fn) => p4Probe(fn),
      netEst2: () => p4Est(),
      qAutoRm: (v) => { if (v !== undefined) p4Put('deck_queue_autorm', v ? '1' : '0'); return qAutoRmOn(); },
      qAutoSweep: () => qAutoSweep()
    });
  } catch (e) {}
