'use strict';
// Self-healing dead-CDN circuit breaker for YouTube media hosts (*.googlevideo.com/videoplayback).
// Some ISP GGC cache nodes silently blackhole TCP 443 packets (dropping SYN without RST),
// causing Chromium to hang 15-21 s per request before YouTube fails over to a healthy node
// even on 100+ Mbps connections. Probing unseen hosts once (2 s TCP cap, ~30 ms for healthy
// nodes) and fast-failing proven-dead nodes lets YouTube switch to a healthy fallback node
// immediately instead of draining the playback buffer.
const net = require('node:net');

const DEAD_TTL_MS = 10 * 60 * 1000;
const HTTP_FAIL_DEAD_TTL_MS = 3 * 60 * 1000;
const STALL_DEAD_TTL_MS = 3 * 60 * 1000;
const HEALTHY_TTL_MS = 10 * 60 * 1000;
const PROBE_TIMEOUT_MS = 2000;
const HUNG_ABORT_MIN_MS = 1500;
const STALL_ABORT_SINGLE_MS = 8500;
const STALL_ABORT_STREAK_MS = 4500;
// Healthy 1080p YouTube SABR chunked (Content-Length: 0) responses routinely
// stay open 9.5-13 s while streaming a full segment batch; only demote truly
// stalled/congested chunked hosts (>=16.5 s single or 2x >=13.5 s).
const CHUNKED_SLOW_SINGLE_MS = 16500;
const CHUNKED_SLOW_STREAK_MS = 13500;
const CHUNKED_FAST_MIN_MS = 400;
const CHUNKED_FAST_MAX_MS = 3500;
const PENDING_SOFT_TTL_MS = 90000;
const PROBE_FAILOVER_TTL_MS = 15000;
const PROBE_FAILOVER_BUDGET = 2;
const PROBE_FAILOVER_COOLDOWN_MS = 60000;
const INFLIGHT_MAX_STALE_MS = 45000;
const SLOW_DRIP_SINGLE_MS = 12000;
const SLOW_DRIP_SINGLE_BYTES = 1500000;
const SLOW_DRIP_SINGLE_MAX_BPS = 7000000;
const LIVE_SLOW_SINGLE_MS = 10000;
const LIVE_SLOW_SINGLE_BYTES = 250000;
const LIVE_SLOW_SINGLE_MAX_BPS = 2500000;
const SLOW_DRIP_MIN_MS = 6000;
const SLOW_DRIP_MIN_BYTES = 1000000;
const SLOW_DRIP_MAX_BPS = 6000000;
const LIVE_SLOW_STREAK_MS = 5800;
const LIVE_SLOW_STREAK_BYTES = 250000;
const LIVE_SLOW_STREAK_MAX_BPS = 3000000;
const FAST_CHUNK_CLEAR_BYTES = 1000000;
const FAST_LIVE_CLEAR_BYTES = 250000;
const FAST_CHUNK_CLEAR_BPS = 8000000;
const MAX_DEAD_HOSTS = 12;
const OFFLINE_HEALTHY_WINDOW_MS = 5 * 60 * 1000;

function parseContentLength(headers) {
  if (!headers || typeof headers !== 'object') return 0;
  for (const k of Object.keys(headers)) {
    if (String(k).toLowerCase() === 'content-length') {
      const v = Array.isArray(headers[k]) ? headers[k][0] : headers[k];
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
  }
  return 0;
}

const DECOY_EXPIRE_HORIZON_SEC = 30 * 86400;

function extractMediaHost(url, nowMs) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (!host.endsWith('.googlevideo.com')) return null;
    if (!u.pathname.startsWith('/videoplayback')) return null;
    // Ignore YouTube synthetic/decoy probe URLs (which carry far-future expire
    // timestamps like year 2100-2300 and always return HTTP 403). Cancelling
    // them with ERR_BLOCKED_BY_CLIENT triggers SABR throttling or lockout.
    const exp = Number(u.searchParams.get('expire'));
    if (Number.isFinite(exp) && exp > 0) {
      const nowSec = Math.floor((Number.isFinite(nowMs) ? nowMs : Date.now()) / 1000);
      if (exp > nowSec + DECOY_EXPIRE_HORIZON_SEC) return null;
    }
    return host;
  } catch (_) {
    return null;
  }
}

function defaultTcpProbe(host, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok, code) => {
      if (settled) return;
      settled = true;
      try { if (sock) sock.destroy(); } catch (_) {}
      resolve({ ok, code: code || '' });
    };
    let sock = null;
    try {
      sock = net.connect({
        host,
        port: 443,
        autoSelectFamily: true,
        autoSelectFamilyAttemptTimeout: Math.min(250, Math.floor(timeoutMs / 4)),
        timeout: timeoutMs
      });
    } catch (e) {
      return resolve({ ok: false, code: (e && e.code) || 'CONNECT_ERR' });
    }
    const timer = setTimeout(() => done(false, 'TIMEOUT'), timeoutMs);
    if (timer.unref) timer.unref();
    sock.on('connect', () => { clearTimeout(timer); done(true, 'OK'); });
    sock.on('timeout', () => { clearTimeout(timer); done(false, 'TIMEOUT'); });
    sock.on('error', (e) => { clearTimeout(timer); done(false, (e && e.code) || 'ERR'); });
  });
}

function createBreaker(opts = {}) {
  const nowFn = opts.now || (() => Date.now());
  const probeFn = opts.tcpProbe || defaultTcpProbe;
  const deadTTL = opts.deadTtlMs || DEAD_TTL_MS;
  const stallDeadTTL = opts.stallDeadTtlMs || STALL_DEAD_TTL_MS;
  const healthyTTL = opts.healthyTtlMs || HEALTHY_TTL_MS;
  const probeTimeout = opts.probeTimeoutMs || PROBE_TIMEOUT_MS;
  const stallAbortSingleMs = opts.stallAbortSingleMs || STALL_ABORT_SINGLE_MS;
  const stallAbortStreakMs = opts.stallAbortStreakMs || STALL_ABORT_STREAK_MS;
  const chunkedSlowSingleMs = opts.chunkedSlowSingleMs || CHUNKED_SLOW_SINGLE_MS;
  const chunkedSlowStreakMs = opts.chunkedSlowStreakMs || CHUNKED_SLOW_STREAK_MS;
  const slowDripSingleMs = opts.slowDripSingleMs || SLOW_DRIP_SINGLE_MS;
  const slowDripSingleBytes = opts.slowDripSingleBytes || SLOW_DRIP_SINGLE_BYTES;
  const slowDripSingleMaxBps = opts.slowDripSingleMaxBps || SLOW_DRIP_SINGLE_MAX_BPS;
  const slowDripMinMs = opts.slowDripMinMs || SLOW_DRIP_MIN_MS;
  const slowDripMinBytes = opts.slowDripMinBytes || SLOW_DRIP_MIN_BYTES;
  const slowDripMaxBps = opts.slowDripMaxBps || SLOW_DRIP_MAX_BPS;

  const dead = new Map();          // host -> { exp, reason, at }
  const healthy = new Map();       // host -> exp
  const probePassed = new Map();   // host -> exp (TCP connected, awaiting HTTP response)
  const probePromises = new Map(); // host -> Promise<boolean> (true = dead)
  const abortStreaks = new Map();  // host -> count
  const stallStreaks = new Map();  // host -> count (mid-body >=4.5s aborts)
  const slowStreaks = new Map();   // host -> count (slow-drip completions)
  const liveSlowStreaks = new Map(); // host -> count (small/live segment slow-drips)
  const fastClearStreaks = new Map(); // host -> consecutive fast chunks needed to clear streaks
  const pendingSoft = new Map();   // host -> { exp, reason } (deferred soft demotion until fallback proves healthy)
  const probeFailover = new Map(); // host -> { exp, budget, used, reason } (bounded cold-start failover probe)
  const probeCooldown = new Map(); // host -> exp (cooldown after exhausted failover probe, prevents self-DoS)
  const httpFailStreaks = new Map(); // host -> { count, streams: Set }
  const inflight = new Map();      // reqId -> { host, at, gotHeaders, contentLength }
  const HIGH_RTT_AVG_MS = opts.highRttAvgMs || 450;
  let lastHealthyAt = 0;
  let fastFailed = 0;
  let trippedCount = 0;
  let probeCount = 0;
  let probeTotalMs = 0;
  let probeMaxMs = 0;
  let gen = 0;
  function streamSig(url) {
    try {
      const u = new URL(url);
      return u.searchParams.get('id') || u.searchParams.get('ei') || '';
    } catch (_) { return ''; }
  }
  function capMap(m, max) { while (m.size > max) m.delete(m.keys().next().value); }

  function isHealthyStatus(details) {
    const code = details && details.statusCode;
    return typeof code === 'number' ? (code >= 200 && code < 400) : true;
  }

  function pruneExpired(t) {
    for (const [h, rec] of dead) if (rec.exp <= t) dead.delete(h);
    for (const [h, exp] of healthy) if (exp <= t) healthy.delete(h);
    for (const [h, exp] of probePassed) if (exp <= t) probePassed.delete(h);
    for (const [h, rec] of pendingSoft) if (rec.exp <= t) pendingSoft.delete(h);
    for (const [h, rec] of probeFailover) if (rec.exp <= t) probeFailover.delete(h);
    for (const [h, exp] of probeCooldown) if (exp <= t) probeCooldown.delete(h);
    for (const [id, r] of inflight) if (t - r.at > INFLIGHT_MAX_STALE_MS) inflight.delete(id);
  }

  function promotePendingSoft(healthyHost, t) {
    if (!pendingSoft.size || isOfflineStandDown(t)) return;
    for (const [h, rec] of [...pendingSoft.entries()]) {
      if (h === healthyHost) continue;
      pendingSoft.delete(h);
      probeFailover.delete(h);
      if (rec.exp > t) {
        markDead(h, rec.reason, { force: true, soft: true, ttlMs: stallDeadTTL });
      }
    }
  }

  function trySoftDemote(host, reason, t, demoteOpts) {
    fastClearStreaks.delete(host);
    if (canDemoteForStall(host, t)) {
      pendingSoft.delete(host);
      probeFailover.delete(host);
      return markDead(host, reason, { force: true, soft: true, ttlMs: stallDeadTTL });
    }
    if (!isOfflineStandDown(t)) {
      pendingSoft.set(host, { exp: t + PENDING_SOFT_TTL_MS, reason: String(reason || 'stall') });
      capMap(pendingSoft, 50);
      // Break the single-host Catch-22 on cold start (dead.size === 0):
      // fast-fail at most PROBE_FAILOVER_BUDGET (2) requests so YouTube probes
      // its backup GGC host, then automatically stand down if no fallback exists.
      if (demoteOpts && demoteOpts.allowProbe && dead.size === 0 && (probeCooldown.get(host) || 0) <= t && !probeFailover.has(host)) {
        probeFailover.set(host, {
          exp: t + PROBE_FAILOVER_TTL_MS,
          budget: PROBE_FAILOVER_BUDGET,
          used: 0,
          reason: String(reason || 'stall')
        });
        capMap(probeFailover, 20);
      }
    }
    return false;
  }

  function markHealthy(host, opts) {
    if (!host) return;
    const t = nowFn();
    // Never let a stray in-flight completion un-ban an actively demoted host
    // before its cooldown expires (unless explicitly forced).
    const existingDead = dead.get(host);
    if (existingDead && existingDead.exp > t && !(opts && opts.forceUnban)) return;
    dead.delete(host);
    abortStreaks.delete(host);
    if (!(opts && opts.keepSlowStreaks)) {
      const hasSuspicion = pendingSoft.has(host) || (slowStreaks.get(host) || 0) > 0 || (liveSlowStreaks.get(host) || 0) > 0 || (stallStreaks.get(host) || 0) > 0;
      if (hasSuspicion) {
        // Require 2 consecutive fast video chunks to rehabilitate a flapping GGC node
        // so one lucky burst does not wipe pendingSoft / stall streaks.
        const fc = (fastClearStreaks.get(host) || 0) + 1;
        if (fc >= 2) {
          fastClearStreaks.delete(host);
          stallStreaks.delete(host);
          slowStreaks.delete(host);
          liveSlowStreaks.delete(host);
          pendingSoft.delete(host);
          probeFailover.delete(host);
        } else {
          fastClearStreaks.set(host, fc);
          capMap(fastClearStreaks, 200);
        }
      } else {
        fastClearStreaks.delete(host);
        stallStreaks.delete(host);
        slowStreaks.delete(host);
        liveSlowStreaks.delete(host);
        pendingSoft.delete(host);
        probeFailover.delete(host);
      }
    }
    httpFailStreaks.delete(host);
    probePassed.delete(host);
    healthy.set(host, t + healthyTTL);
    lastHealthyAt = t;
    if (opts && opts.promotePending) promotePendingSoft(host, t);
  }

  function markDead(host, reason, opts) {
    if (!host) return false;
    const t = nowFn();
    pruneExpired(t);
    const force = !!(opts && opts.force);
    if (healthy.has(host)) {
      if (!force) return false;
      healthy.delete(host);
    }
    probePassed.delete(host);
    httpFailStreaks.delete(host);
    abortStreaks.delete(host);
    stallStreaks.delete(host);
    slowStreaks.delete(host);
    liveSlowStreaks.delete(host);
    fastClearStreaks.delete(host);
    pendingSoft.delete(host);
    probeFailover.delete(host);
    // Once any host is dead, cancel any cold-start single-host failover probes
    // on other hosts so we never probe away from the only working fallback.
    if (!opts || !opts.soft) probeFailover.clear();
    const ttl = (opts && Number.isFinite(opts.ttlMs)) ? opts.ttlMs : deadTTL;
    const soft = !!(opts && opts.soft);
    if (dead.has(host)) {
      const prev = dead.get(host);
      dead.delete(host);
      dead.set(host, Object.assign({}, prev, { exp: t + ttl, reason: String(reason || prev.reason || 'timeout'), at: t, soft: prev.soft ? soft : false }));
      return false;
    }
    if (dead.size >= MAX_DEAD_HOSTS) {
      const oldest = dead.keys().next().value;
      if (oldest) dead.delete(oldest);
    }
    dead.set(host, { exp: t + ttl, reason: String(reason || 'timeout'), at: t, soft });
    trippedCount++;
    return true;
  }

  function isOfflineStandDown(t) {
    // If 4+ distinct hosts failed at cold start (or 2+ after a stale healthy window)
    // with no healthy CDN host seen recently, assume the connection is down.
    const threshold = lastHealthyAt ? 2 : 4;
    return dead.size >= threshold && (!lastHealthyAt || (t - lastHealthyAt) > OFFLINE_HEALTHY_WINDOW_MS);
  }

  function ensureProbe(host, resolveProxy) {
    if (probePromises.has(host)) return probePromises.get(host);
    const myGen = gen;
    const p = (async () => {
      try {
        if (typeof resolveProxy === 'function') {
          const px = await Promise.race([
            resolveProxy('https://' + host + '/').catch(() => 'DIRECT'),
            new Promise(r => setTimeout(() => r('DIRECT'), 1000))
          ]);
          if (myGen !== gen) return false;
          if (px && !/^\s*DIRECT\b/i.test(String(px))) {
            probePassed.set(host, nowFn() + healthyTTL);
            return false;
          }
        }
        const t0 = nowFn();
        const res = await probeFn(host, probeTimeout);
        if (myGen !== gen) return false;
        const dt = Math.max(0, nowFn() - t0);
        if (healthy.has(host)) return false;
        if (!res.ok) {
          markDead(host, 'tcp-probe:' + (res.code || 'TIMEOUT'));
          return true;
        }
        probeCount++;
        probeTotalMs += dt;
        if (dt > probeMaxMs) probeMaxMs = dt;
        probePassed.set(host, nowFn() + healthyTTL);
        return false;
      } catch (_) {
        return false;
      } finally {
        if (probePromises.get(host) === p) probePromises.delete(host);
      }
    })();
    probePromises.set(host, p);
    return p;
  }

  function trackInflight(details, host, t) {
    if (details && details.id != null) {
      inflight.set(details.id, { host, at: t, gotHeaders: false });
      if (inflight.size > 400) inflight.delete(inflight.keys().next().value);
    }
  }

  // Returns synchronous boolean when host state is cached, or Promise<boolean>
  // (true = cancel request) on the first unseen host while the deduped 2 s TCP probe runs.
  function checkRequest(details, resolveProxy) {
    const t = nowFn();
    const host = extractMediaHost(details && details.url, t);
    if (!host) return false;
    pruneExpired(t);
    const pf = probeFailover.get(host);
    if (pf && pf.exp > t && !isOfflineStandDown(t)) {
      if (pf.used < pf.budget) {
        pf.used++;
        fastFailed++;
        return true;
      }
      // Probe budget exhausted without an alternate host proving healthy:
      // stand down immediately so we never self-DoS a sole working host.
      probeFailover.delete(host);
      probeCooldown.set(host, t + PROBE_FAILOVER_COOLDOWN_MS);
      capMap(probeCooldown, 50);
    }
    if (healthy.has(host) || probePassed.has(host)) {
      trackInflight(details, host, t);
      return false;
    }
    const rec = dead.get(host);
    if (rec && rec.exp > t) {
      if (isOfflineStandDown(t)) {
        trackInflight(details, host, t);
        return false;
      }
      // Never block a soft-demoted (slow/stall) host when no healthy alternative
      // remains: serving slower bytes beats cancelling every request for 2 min.
      if (rec.soft && !hasOtherHealthy(host)) {
        dead.delete(host);
        trackInflight(details, host, t);
        return false;
      }
      fastFailed++;
      return true;
    }
    // On genuinely high-RTT links where no dead CDN node has tripped yet,
    // probe in the background so unseen hosts don't pay a double-RTT stall.
    if (trippedCount === 0 && probeCount >= 2 && (probeTotalMs / probeCount) >= HIGH_RTT_AVG_MS) {
      ensureProbe(host, resolveProxy).catch(() => {});
      trackInflight(details, host, t);
      return false;
    }
    return ensureProbe(host, resolveProxy).then((isDead) => {
      const tNow = nowFn();
      if (isDead && dead.has(host) && !isOfflineStandDown(tNow)) {
        fastFailed++;
        return true;
      }
      trackInflight(details, host, tNow);
      return false;
    });
  }

  function recordHttpStatus(host, details, opts) {
    if (!host) return;
    if (isHealthyStatus(details)) {
      markHealthy(host, opts);
      return;
    }
    const code = details && details.statusCode;
    if (code === 403 || code >= 500) {
      probePassed.delete(host);
      const cur = httpFailStreaks.get(host) || { count: 0, streams: new Set() };
      cur.count++;
      const sig = streamSig(details && details.url);
      if (sig) cur.streams.add(sig);
      httpFailStreaks.set(host, cur);
      capMap(httpFailStreaks, 200);
      const wasHealthy = healthy.has(host);
      const threshold = wasHealthy ? 3 : 2;
      if (cur.count >= threshold) {
        // Avoid blacklisting a known-healthy host globally on a single stream's 403
        // (expired signature / age-gate) or when no other healthy host exists.
        if (wasHealthy && code === 403 && (cur.streams.size === 1 || !hasOtherHealthy(host))) return;
        markDead(host, 'http-' + code + ':' + cur.count, { force: true, soft: code === 403, ttlMs: opts.httpFailDeadTtlMs || HTTP_FAIL_DEAD_TTL_MS });
      }
    }
  }

  function hasOtherHealthy(host) {
    for (const h of healthy.keys()) {
      if (h !== host) return true;
    }
    return false;
  }

  function canDemoteForStall(host, t) {
    pruneExpired(t);
    if (isOfflineStandDown(t)) return false;
    // Soft stall/slow-drip demotion MUST require another proven-healthy host so
    // we never ban the last working fallback when the primary GGC is TCP-dead.
    return hasOtherHealthy(host);
  }

  function onResponseStarted(details) {
    const t = nowFn();
    let rec = details && details.id != null ? inflight.get(details.id) : null;
    const host = (rec && rec.host) || extractMediaHost(details && details.url, t);
    const cl = parseContentLength(details && details.responseHeaders);
    if (rec) {
      rec.gotHeaders = true;
      if (cl > 0) rec.contentLength = cl;
    } else if (details && details.id != null && host) {
      inflight.set(details.id, { host, at: t, gotHeaders: true, contentLength: cl });
      if (inflight.size > 400) inflight.delete(inflight.keys().next().value);
    }
    // Mark healthy on 2xx/3xx headers (keeping slow/stall streaks intact until
    // onCompleted confirms fast body delivery); record 403/5xx right away.
    recordHttpStatus(host, details, { keepSlowStreaks: true });
  }

  function onCompleted(details) {
    const t = nowFn();
    const rec = details && details.id != null ? inflight.get(details.id) : null;
    if (details && details.id != null) inflight.delete(details.id);
    const host = (rec && rec.host) || extractMediaHost(details && details.url, t);
    if (!host) return;
    if (isHealthyStatus(details)) {
      const elapsed = rec ? (t - rec.at) : 0;
      const bytes = parseContentLength(details && details.responseHeaders) || (rec && rec.contentLength) || 0;
      const bps = elapsed > 0 && bytes > 0 ? (bytes * 8000) / elapsed : Infinity;
      if ((elapsed >= slowDripSingleMs && bytes >= slowDripSingleBytes && bps < slowDripSingleMaxBps) ||
          (elapsed >= LIVE_SLOW_SINGLE_MS && bytes >= LIVE_SLOW_SINGLE_BYTES && bytes < slowDripMinBytes && bps < LIVE_SLOW_SINGLE_MAX_BPS)) {
        trySoftDemote(host, 'slow-drip:' + (bps / 1e6).toFixed(1) + 'mbps/' + elapsed + 'ms', t, { allowProbe: true });
        return;
      }
      if (elapsed >= slowDripMinMs && bytes >= slowDripMinBytes && bps < slowDripMaxBps) {
        fastClearStreaks.delete(host);
        const n = (slowStreaks.get(host) || 0) + 1;
        slowStreaks.set(host, n);
        capMap(slowStreaks, 200);
        if (n >= 2) trySoftDemote(host, 'slow-drip:' + (bps / 1e6).toFixed(1) + 'mbps', t, { allowProbe: true });
        return;
      }
      // Small/live YouTube segments (250 KB - 1 MB) dripping at <4 Mbps across
      // 3 consecutive fetches indicate a congested GGC before it stalls dry.
      if (elapsed >= LIVE_SLOW_STREAK_MS && bytes >= LIVE_SLOW_STREAK_BYTES && bytes < slowDripMinBytes && bps < LIVE_SLOW_STREAK_MAX_BPS) {
        fastClearStreaks.delete(host);
        const n = (liveSlowStreaks.get(host) || 0) + 1;
        liveSlowStreaks.set(host, n);
        capMap(liveSlowStreaks, 200);
        if (n >= 3) trySoftDemote(host, 'live-slow-drip:' + (bps / 1e6).toFixed(1) + 'mbps/' + n, t, { allowProbe: true });
        return;
      }
      // Chunked YouTube SABR responses omit Content-Length (bytes === 0), so
      // detect sustained wall-clock slow-drips (>=9.5 s single or 2x >=5.5 s).
      if (bytes === 0 && rec) {
        if (elapsed >= chunkedSlowSingleMs) {
          trySoftDemote(host, 'chunked-slow:' + elapsed + 'ms', t, { allowProbe: true });
          return;
        }
        if (elapsed >= chunkedSlowStreakMs) {
          fastClearStreaks.delete(host);
          const n = (slowStreaks.get(host) || 0) + 1;
          slowStreaks.set(host, n);
          capMap(slowStreaks, 200);
          if (n >= 2) trySoftDemote(host, 'chunked-slow-streak:' + n, t, { allowProbe: true });
          return;
        }
      }
      // Only clear stall/slow streaks or promote pending failover on a genuinely
      // fast video/live chunk so tiny 671 B SABR control pings never mask stalls.
      const isFastVideoChunk = bytes > 0
        ? (bytes >= FAST_LIVE_CLEAR_BYTES && bps >= FAST_CHUNK_CLEAR_BPS)
        : (rec != null && elapsed >= CHUNKED_FAST_MIN_MS && elapsed <= CHUNKED_FAST_MAX_MS);
      const isFastClearChunk = bytes > 0
        ? (bytes >= FAST_CHUNK_CLEAR_BYTES && bps >= FAST_CHUNK_CLEAR_BPS)
        : isFastVideoChunk;
      markHealthy(host, { keepSlowStreaks: !isFastClearChunk, promotePending: isFastVideoChunk });
      return;
    }
    if (!(rec && rec.gotHeaders)) {
      recordHttpStatus(host, details);
    }
  }

  function onErrorOccurred(details) {
    const t = nowFn();
    const rec = details && details.id != null ? inflight.get(details.id) : null;
    if (details && details.id != null) inflight.delete(details.id);
    const host = (rec && rec.host) || extractMediaHost(details && details.url, t);
    if (!host) return;
    const err = String((details && details.error) || '');
    const elapsed = rec ? (t - rec.at) : 0;
    if (/TIMED_OUT|CONNECTION_REFUSED|ADDRESS_UNREACHABLE|QUIC_PROTOCOL_ERROR/i.test(err)) {
      markDead(host, err, { force: true });
      return;
    }
    if (/CONNECTION_RESET|CONNECTION_CLOSED|INCOMPLETE_CHUNKED_ENCODING|HTTP2_PROTOCOL_ERROR/i.test(err) && rec) {
      fastClearStreaks.delete(host);
      const n = (stallStreaks.get(host) || 0) + 1;
      stallStreaks.set(host, n);
      capMap(stallStreaks, 200);
      if (elapsed >= 6500 || n >= 2) {
        trySoftDemote(host, 'conn-reset:' + elapsed + 'ms', t, { allowProbe: n >= 2 });
      }
      return;
    }
    // Electron webRequest often maps mid-body aborted chunked SABR streams to
    // net::ERR_FAILED while CDP sees net::ERR_ABORTED; treat both identically.
    if ((err === 'net::ERR_ABORTED' || err === 'net::ERR_FAILED') && rec) {
      if (elapsed >= stallAbortSingleMs) {
        fastClearStreaks.delete(host);
        const n = (stallStreaks.get(host) || 0) + 1;
        stallStreaks.set(host, n);
        capMap(stallStreaks, 200);
        trySoftDemote(host, 'mid-body-stall:' + elapsed + 'ms', t, { allowProbe: n >= 2 });
        return;
      }
      if (!rec.gotHeaders && elapsed >= HUNG_ABORT_MIN_MS && !healthy.has(host)) {
        const n = (abortStreaks.get(host) || 0) + 1;
        abortStreaks.set(host, n);
        capMap(abortStreaks, 200);
        if (n >= 2) markDead(host, 'hung-aborts:' + n);
        return;
      }
      if (elapsed >= stallAbortStreakMs) {
        fastClearStreaks.delete(host);
        const n = (stallStreaks.get(host) || 0) + 1;
        stallStreaks.set(host, n);
        capMap(stallStreaks, 200);
        if (n >= 2) {
          trySoftDemote(host, 'mid-body-stalls:' + n, t, { allowProbe: true });
        }
      }
    }
  }

  function reset() {
    gen++;
    dead.clear();
    healthy.clear();
    probePassed.clear();
    probePromises.clear();
    abortStreaks.clear();
    stallStreaks.clear();
    slowStreaks.clear();
    liveSlowStreaks.clear();
    fastClearStreaks.clear();
    pendingSoft.clear();
    probeFailover.clear();
    probeCooldown.clear();
    httpFailStreaks.clear();
    inflight.clear();
    lastHealthyAt = 0;
    fastFailed = 0;
    trippedCount = 0;
    probeCount = 0;
    probeTotalMs = 0;
    probeMaxMs = 0;
  }

  function stats() {
    pruneExpired(nowFn());
    return {
      fastFailed,
      trippedCount,
      deadHosts: [...dead.entries()].map(([host, r]) => ({ host, reason: r.reason, ttlSec: Math.max(0, Math.round((r.exp - nowFn()) / 1000)) })),
      healthyCount: healthy.size,
      probeCount,
      probeAvgMs: probeCount ? Math.round(probeTotalMs / probeCount) : 0,
      probeMaxMs: Math.round(probeMaxMs)
    };
  }

  return {
    extractMediaHost,
    checkRequest,
    onResponseStarted,
    onCompleted,
    onErrorOccurred,
    markHealthy,
    markDead,
    reset,
    stats
  };
}

const shared = createBreaker();
const installedSessions = new WeakSet();

function installResponseHooks(ses) {
  try {
    if (!ses || installedSessions.has(ses)) return;
    installedSessions.add(ses);
    const filter = { urls: ['*://*.googlevideo.com/*'] };
    ses.webRequest.onResponseStarted(filter, (d) => { try { shared.onResponseStarted(d); } catch (_) {} });
    ses.webRequest.onCompleted(filter, (d) => { try { shared.onCompleted(d); } catch (_) {} });
    ses.webRequest.onErrorOccurred(filter, (d) => { try { shared.onErrorOccurred(d); } catch (_) {} });
  } catch (e) {
    console.warn('cdn-breaker installResponseHooks:', e && e.message);
  }
}

function registerIpc(ipcMain) {
  try { ipcMain.handle('cdn-breaker-stats', () => shared.stats()); } catch (_) {}
}

module.exports = {
  createBreaker,
  shared,
  installResponseHooks,
  registerIpc,
  extractMediaHost
};
