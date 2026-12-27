  // ═══ Pack 4: live network + queue auto-remove ═══
  // Network pill v2: hls.js estimates only exist while a native player runs.
  // Otherwise the pill measures for real: one small warmup fetch (also yields
  // RTT) plus 3 parallel ~1 MB bulk downloads, wall-clock over the batch,
  // cached 60 s, refreshed in the background + on click.
  // Queue auto-remove: finished videos leave the Media queue (toggle,
  // default on), deferred so end-of-video advance runs first.
  const P4 = { probe: null, probing: null, warnedNet: false };
  const p4Get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const p4Put = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:10', e); } };

  // ——— Active throughput probe ———
  // Old tiny-sequential thumbnails measured round-trip latency, not bulk
  // throughput (TCP never left slow-start), reading ~10x under Task Manager.
  // Bulk parallel megabytes saturate the link like real video traffic does.
  const P4_BULK = 'https://speed.cloudflare.com/__down?bytes=1000000';
  function p4ProbeUrls() {
    const urls = [];
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        const id = s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') && s.parsed.id;
        if (id && urls.length < 2) urls.push('https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:25', e); }
    while (urls.length < 3) urls.push('https://i.ytimg.com/vi/jNQXAC9IVRw/' + ['hqdefault.jpg', 'mqdefault.jpg', 'default.jpg'][urls.length % 3]);
    return urls.slice(0, 3);
  }
  // Time-to-first-byte of one small fetch ≈ RTT + server think time.
  async function p4RttMs(f, url) {
    try {
      const t0 = performance.now();
      const r = await f(url, { mode: 'cors', cache: 'no-store' });
      if (r && r.body && typeof r.body.getReader === 'function') {
        try {
          const rd = r.body.getReader();
          await rd.read();
          try { rd.cancel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:38', e); }
        } catch (e) { if (r.blob) await r.blob().catch(() => {}); }
      } else if (r && r.blob) {
        await r.blob().catch(() => {});
      } else if (!r || r.ok === false) {
        return null;
      }
      return Math.max(1, Math.round(performance.now() - t0));
    } catch (e) { return null; }
  }
  // fetchFn(url, init) -> Promise<Response-ish with .blob()> — injectable for tests.
  async function p4Probe(fetchFn) {
    const f = fetchFn || fetch;
    // Warmup first (connection setup excluded from the bulk timing) + RTT.
    const warm = p4ProbeUrls()[0];
    const rttMs = await p4RttMs(f, warm);
    // Bulk batch: parallel downloads, wall-clock over the whole batch.
    // Cloudflare's speed endpoint is CORS-open and sized for this; the slot
    // thumbnails are the fallback if it ever refuses.
    let urls = [P4_BULK, P4_BULK, P4_BULK];
    const t0 = performance.now();
    let batch = await Promise.all(urls.map(u =>
      f(u, { mode: 'cors', cache: 'no-store' }).then(async (r) => {
        if (!r || r.ok === false) return 0;
        const b = await r.blob().catch(() => null);
        return (b && b.size) || 0;
      }).catch(() => 0)
    ));
    let bytes = batch.reduce((a, b) => a + b, 0);
    if (!bytes) {
      urls = p4ProbeUrls();
      batch = await Promise.all(urls.map(u =>
        f(u, { mode: 'cors', cache: 'no-store' }).then(async (r) => {
          if (!r || r.ok === false) return 0;
          const b = await r.blob().catch(() => null);
          return (b && b.size) || 0;
        }).catch(() => 0)
      ));
      bytes = batch.reduce((a, b) => a + b, 0);
    }
    if (!bytes) throw new Error('empty');
    const sec = Math.max(0.05, (performance.now() - t0) / 1000);
    return { bps: Math.round(bytes * 8 / sec), bytes, urls: 3, rttMs };
  }
  async function p4ProbeRefresh(force, fetchFn) {
    if (P4.probing) return P4.probing;
    // Metered links: background auto-probes stay quiet; manual clicks still run.
    try {
      const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (!force && c && (c.saveData || c.type === 'cellular')) return P4.probe;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:88', e); }
    P4.probing = (async () => {
      try {
        const r = await p4Probe(fetchFn);
        P4.probe = { bps: r.bps, rttMs: r.rttMs != null ? r.rttMs : null, at: Date.now() };
        try { if (typeof deckNetSample === 'function') deckNetSample(P4.probe.bps, P4.probe.rttMs, 'probe'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('74-pack4:93', err); }
        return P4.probe;
      } catch (e) {
        try { if (typeof deckNetSample === 'function') deckNetSample(null, null, 'probe-fail'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('74-pack4:96', err); }
        return P4.probe;
      } finally {
        P4.probing = null;
        try { pfNetPaint(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('74-pack4:100', err); }
      }
    })();
    if (force) return P4.probing;
    return P4.probing;
  }
  function p4Est() {
    // Active bulk throughput probe wins: hls.js bandwidthEstimate on live or
    // paced streams reflects segment trickle rate (e.g. 1.5–3.5 Mbps), not link
    // capacity. Fall back to hls.js only when no recent probe exists (e.g.
    // metered/cellular links or before the first probe finishes), then downlink.
    if (P4.probe && isFinite(P4.probe.bps) && P4.probe.bps > 0 && Date.now() - P4.probe.at < 120000) {
      return { bps: P4.probe.bps, src: 'probe', age: Math.round((Date.now() - P4.probe.at) / 1000) };
    }
    try {
      let best = null;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        const h = v && v._deckHls;
        if (h && isFinite(h.bandwidthEstimate) && h.bandwidthEstimate > 0) best = Math.max(best || 0, h.bandwidthEstimate);
      }
      if (best != null) return { bps: best, src: 'hls' };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:116', e); }
    try {
      const c = navigator.connection;
      if (c && isFinite(c.downlink)) return { bps: c.downlink * 1e6, src: 'downlink' };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:121', e); }
    return { bps: null, src: 'none' };
  }
  // Replaces 66's estimator/paint with live sources (same pill element).
  try {
    pfNetEstimate = function() {
      const e = p4Est();
      try { PF.netEst = e.bps; } catch (err) { if (typeof deckWarn === 'function') deckWarn('74-pack4:128', err); }
      return e.bps;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:131', e); }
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
          pill.title = 'Measured download bandwidth — click for details';
          pill.addEventListener('click', () => {
            p4ProbeRefresh(true).then(r => {
              if (typeof deckNetOpen === 'function') { try { deckNetOpen(); return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:147', e); } }
              errorLine.textContent = r ? ('Measured ~' + pfNetFmt(r.bps) + ' down.') : 'Measurement failed — playing video is the fallback signal.';
            }).catch(() => {});
          });
          host.appendChild(pill);
        }
        const e = p4Est();
        // Text node only, and nothing written unless it changed: each write
        // re-syncs the pinned copy (see pfNetSetText).
        pfNetSetText(pill, (e.bps != null && e.bps < 2e6 ? '▼ ' : '▲ ') + pfNetFmt(e.bps));
        // Bandwidth only matters for network streams: hidden with none loaded,
        // amber (not the orange "on" state) only when it is actually low.
        let net = false;
        try { net = slots.some(s => s && s.url && !(typeof deckLocalReal === 'function' && deckLocalReal(s.url)) && !/^file:/i.test(s.url)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('74-pack4:160', err); }
        if (pill.hidden !== !net) pill.hidden = !net;
        pill.classList.toggle('net-low', net && e.bps != null && e.bps < 2e6);
        const tip = e.src === 'hls' ? 'Measured download bandwidth (hls.js estimate, live)'
          : e.src === 'probe' ? 'Measured download bandwidth (probed ' + e.age + 's ago — click to measure now)'
          : 'Measured download bandwidth (connection downlink — click to measure now)';
        if (pill.title !== tip) pill.title = tip;
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('74-pack4:167', err); }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:169', e); }
  setInterval(() => { try { p4ProbeRefresh(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:170', e); } }, 20000);
  setTimeout(() => { try { p4ProbeRefresh(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:171', e); } }, 4000);
  // Repaint often so the pill tracks live hls.js estimates essentially live
  // (skipped while hidden — nobody sees the pill there).
  deckEvery(3000, () => { try { if (!document.hidden) pfNetPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:174', e); } });

  // ——— Queue auto-remove watched ———
  function qAutoRmOn() { return p4Get('deck_queue_autorm', '1') === '1'; }
  // A slot keeps its queue row only while that row could still play: a slot
  // set to Repeat one, a queued "Up next" offer (the offer captured that row's
  // position), or media that has not reported its end yet. The end marker is
  // recorded per slot by the players themselves and dropped on the next load,
  // so a row that just started loading never inherits the previous end.
  function qAutoEnded(i) {
    try { const s = slots[i]; if (s && s.url) { s._deckEndedUrl = s.url; qAutoSweepSoon(250); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-ended', e); }
  }
  try { window.__deckQAutoEnded = qAutoEnded; } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-ended-global', e); }
  // One capture listener covers every native player (video and audio): the
  // Queue's own sweep must know that slot finished, whatever end action ran.
  try {
    document.addEventListener('ended', e => {
      const el = e.target;
      if (!el || !/^(?:VIDEO|AUDIO)$/.test(String(el.tagName || ''))) return;
      const fr = el.closest && el.closest('.screen-frame');
      const si = fr && Number(fr.dataset.slot);
      if (Number.isFinite(si)) qAutoEnded(si);
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-ended-listener', e); }
  function qAutoSlotHeld(si) {
    const s = slots[si];
    if (!s || !s.url) return false;
    try { if ((s.loopMode || 'off') === 'one') return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-loop', e); }
    try { if (typeof deckAutoplayPending === 'function' && deckAutoplayPending(si)) return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-offer', e); }
    try { return !(s._deckEndedUrl && deckCanonUrl(s._deckEndedUrl) === deckCanonUrl(s.url)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-held', e); return true; }
  }
  // Synchronous sweep (tested). Returns removed count. Keeps index valid by
  // re-finding the current item first (falls back to the item that follows it).
  function qAutoSweep() {
    if (!qAutoRmOn() || qAutoSweep._busy) return 0;
    let n = 0;
    try {
      if (!ytQueue.length) return 0;
      qAutoSweep._busy = true;
      const current = ytQueue[ytQueueIndex], snapshot = deckWatchSnapshot(), held = new Set();
      for (let si = 0; si < slots.length; si++) {
        if (!qAutoSlotHeld(si)) continue;
        try { held.add(deckCanonUrl(slots[si].url)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-canon', e); }
      }
      const kept = ytQueue.filter(q => {
        // The playing item crosses "watched" before it ends: removing it then
        // left the index on the next item, so autoplay skipped that one. It
        // goes on a later sweep, once playback has moved past it.
        try { if (held.has(deckCanonUrl(q.url))) return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:194', e); }
        let done = false;
        try { done = deckIsWatched(q.url, snapshot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:194', e); }
        if (done && q && q.keepWatchedAt) {
          let lastWatched = 0;
          try {
            const w = typeof deckWatchInfo === 'function' ? deckWatchInfo(q.url, snapshot) : null;
            const r = typeof getResume === 'function' ? getResume(q.url, snapshot) : null;
            lastWatched = Math.max((w && w.last) || 0, (r && r.ts) || 0);
          } catch (_e) {}
          if (lastWatched <= q.keepWatchedAt) return true;
        }
        if (done) n++;
        return !done;
      });
      if (!n) return 0;
      const removedBefore = ytQueue.slice(0, ytQueueIndex).filter(q => !kept.includes(q)).length;
      ytQueue = kept;
      // The current row may be the one that just ended: the item that follows
      // it now sits where it was, so keep the pointer there instead of
      // rewinding (that used to replay an earlier row).
      const ni = current ? ytQueue.indexOf(current) : -1;
      ytQueueIndex = ni >= 0 ? ni : (ytQueue.length ? Math.max(0, Math.min(ytQueueIndex - removedBefore, ytQueue.length - 1)) : -1);
      saveQueue(); renderQueue();
      errorLine.textContent = 'Removed ' + n + ' watched video' + (n === 1 ? '' : 's') + ' from the Media library.';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:204', e); }
    finally { qAutoSweep._busy = false; }
    return n;
  }
  // Sweeps are cheap and idempotent, so they run on the events that can make a
  // row finished instead of on a slow timer: a watcher marks the video done,
  // the queue repaints (autoplay moved the slot on), or the settings change.
  function qAutoSweepSoon(ms) {
    try { clearTimeout(qAutoSweepSoon._t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:208', e); }
    qAutoSweepSoon._t = setTimeout(() => {
      try { qAutoSweep(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:209', e); }
      try { if (window.DeckPlayQueue && typeof window.DeckPlayQueue.sweepWatched === 'function') window.DeckPlayQueue.sweepWatched(); } catch (_e) { deckDebugCatch('74-pack4', _e); }
    }, ms == null ? 250 : ms);
  }
  try {
    const __markDoneQR = deckWatchMarkDone;
    deckWatchMarkDone = function(url, label) {
      const r = __markDoneQR.apply(this, arguments);
      try { qAutoSweepSoon(250); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:215', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:218', e); }
  try { deckHookAfter('renderQueue', 'queue-auto-remove', () => { try { qAutoSweepSoon(120); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-render', e); } }, { order: 900 }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-hook', e); }
  // A new load clears the previous media's end marker on that slot, including
  // a replay of the same URL; a different URL also means the finished row is
  // no longer loaded anywhere, so it can leave right away.
  try {
    deckHookAfter('loadUrl', 'queue-auto-remove', (r, args) => {
      try {
        const i = Number.isFinite(args[1]) ? args[1] : activeSlot, s = slots[i];
        if (s) {
          const next = String(args[0] || ''), moved = !s._deckEndedUrl || deckCanonUrl(s._deckEndedUrl) !== deckCanonUrl(next);
          delete s._deckEndedUrl;
          if (moved) qAutoSweepSoon(0);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-load', e); }
      return r;
    }, { order: 900 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:qar-load-hook', e); }
  setInterval(() => { try { qAutoSweep(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:219', e); } }, 5000);

  // ——— Settings wiring ———
  function qAutoSyncSettings() {
    try { const cb = document.getElementById('setQueueAutoRm'); if (cb) cb.checked = qAutoRmOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:223', e); }
  }
  function qAutoSaveSettings() {
    try { const cb = document.getElementById('setQueueAutoRm'); if (cb) { p4Put('deck_queue_autorm', cb.checked ? '1' : '0'); if(cb.checked)qAutoSweepSoon(0); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:226', e); }
  }
  try {
    document.addEventListener('deck-prefs', () => { try { qAutoSweepSoon(0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:prefs', e); } });
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(qAutoSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, qAutoSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:233', e); }
  try {
    Object.assign(window.__deck25, {
      netProbe: (force) => p4ProbeRefresh(!!force),
      netProbeWith: (fn) => p4Probe(fn),
      netEst2: () => p4Est(),
      qAutoRm: (v) => { if (v !== undefined) p4Put('deck_queue_autorm', v ? '1' : '0'); return qAutoRmOn(); },
      qAutoSweep: () => qAutoSweep(),
      qAutoSweepSoon: (ms) => { qAutoSweepSoon(ms); return true; },
      qAutoSlotHeld: (i) => qAutoSlotHeld(i)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('74-pack4:242', e); }
