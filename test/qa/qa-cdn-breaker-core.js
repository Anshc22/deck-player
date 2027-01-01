'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBreaker, extractMediaHost } = require('../../main-modules/cdn-breaker');

test('extractMediaHost only matches *.googlevideo.com/videoplayback URLs', () => {
  assert.equal(extractMediaHost('https://rr1---sn-gwpa-a0ir.googlevideo.com/videoplayback?expire=1'), 'rr1---sn-gwpa-a0ir.googlevideo.com');
  assert.equal(extractMediaHost('https://www.youtube.com/watch?v=eosBLNT4N9M'), null);
  assert.equal(extractMediaHost('https://rr1---sn-gwpa-a0ir.googlevideo.com/generate_204'), null);
});

test('dead-CDN breaker cancels even request #1 on failed direct TCP probe and fast-fails subsequent requests synchronously', async () => {
  let t = 10000;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async (host) => ({ ok: !host.startsWith('rr1---'), code: host.startsWith('rr1---') ? 'TIMEOUT' : 'OK' })
  });
  const urlDead = 'https://rr1---sn-gwpa-a0ir.googlevideo.com/videoplayback?id=1';
  const urlOk = 'https://rr4---sn-ajcvh5-54.googlevideo.com/videoplayback?id=1';

  // Request #1 awaits deduped TCP probe -> cancels immediately when probe fails.
  assert.equal(await brk.checkRequest({ id: 1, url: urlDead }, async () => 'DIRECT'), true);
  // Request #2 to same dead host fast-fails synchronously in 0 ms.
  assert.equal(brk.checkRequest({ id: 2, url: urlDead }, async () => 'DIRECT'), true);
  // Healthy fallback node passes probe and becomes synchronous false on next request.
  assert.equal(await brk.checkRequest({ id: 3, url: urlOk }, async () => 'DIRECT'), false);
  brk.onResponseStarted({ id: 3, url: urlOk, statusCode: 200 });
  assert.equal(brk.checkRequest({ id: 4, url: urlOk }, async () => 'DIRECT'), false);
  assert.equal(brk.stats().fastFailed, 2);
  assert.equal(brk.stats().healthyCount, 1);
  assert.equal(brk.stats().deadHosts.length, 1);
});

test('dead-CDN breaker skips TCP probe when behind a proxy and stands down when offline', async () => {
  let t = 50000;
  let probed = 0;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async () => { probed++; return { ok: false, code: 'TIMEOUT' }; }
  });
  const u1 = 'https://rr1---sn-a.googlevideo.com/videoplayback?id=1';
  const u2 = 'https://rr2---sn-b.googlevideo.com/videoplayback?id=1';

  // Proxy configured -> TCP probe skipped
  assert.equal(await brk.checkRequest({ id: 10, url: u1 }, async () => 'PROXY 127.0.0.1:8080'), false);
  assert.equal(probed, 0);

  // Cold start: 2 dead hosts still fast-fail (ISP can have 2 bad GGC nodes);
  // 4 distinct dead hosts with zero healthy hosts -> offline stand-down stops cancelling.
  const u3 = 'https://rr3---sn-c.googlevideo.com/videoplayback?id=1';
  const u4 = 'https://rr4---sn-d.googlevideo.com/videoplayback?id=1';
  brk.onErrorOccurred({ id: 10, url: u1, error: 'net::ERR_CONNECTION_TIMED_OUT' });
  assert.equal(brk.checkRequest({ id: 11, url: u1 }, async () => 'PROXY 127.0.0.1:8080'), true);
  brk.onErrorOccurred({ id: 12, url: u2, error: 'net::ERR_CONNECTION_TIMED_OUT' });
  assert.equal(brk.checkRequest({ id: 120, url: u1 }, async () => 'PROXY 127.0.0.1:8080'), true);
  brk.onErrorOccurred({ id: 121, url: u3, error: 'net::ERR_CONNECTION_TIMED_OUT' });
  brk.onErrorOccurred({ id: 122, url: u4, error: 'net::ERR_CONNECTION_TIMED_OUT' });
  assert.equal(brk.checkRequest({ id: 13, url: u1 }, async () => 'PROXY 127.0.0.1:8080'), false);

  // Single 403 without prior inflight entry does not double-count across onResponseStarted + onCompleted
  const u5 = 'https://rr5---sn-e.googlevideo.com/videoplayback?id=single403';
  brk.onResponseStarted({ id: 500, url: u5, statusCode: 403 });
  brk.onCompleted({ id: 500, url: u5, statusCode: 403 });
  assert.equal(brk.stats().deadHosts.some(h => h.host === 'rr5---sn-e.googlevideo.com'), false);

  // Once a fallback host succeeds, breaker resumes fast-failing the dead host
  brk.onResponseStarted({ id: 14, url: 'https://rr4---sn-ok.googlevideo.com/videoplayback?id=1', statusCode: 200 });
  assert.equal(brk.checkRequest({ id: 15, url: u1 }, async () => 'PROXY 127.0.0.1:8080'), true);

  // TTL expiry automatically retries the dead host after 10 minutes
  t += 10 * 60 * 1000 + 1;
  assert.equal(await brk.checkRequest({ id: 16, url: u1 }, async () => 'PROXY 127.0.0.1:8080'), false);
});

test('dead-CDN breaker trips after 2 hung no-header aborts and never trips a healthy host', async () => {
  let t = 100000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true }) });
  const u = 'https://rr1---sn-hung.googlevideo.com/videoplayback?id=1';

  assert.equal(await brk.checkRequest({ id: 1, url: u }), false);
  t += 2000;
  brk.onErrorOccurred({ id: 1, url: u, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 2, url: u }), false);
  t += 2000;
  brk.onErrorOccurred({ id: 2, url: u, error: 'net::ERR_ABORTED' });
  // Tripped after 2 hung no-header aborts
  assert.equal(brk.checkRequest({ id: 3, url: u }), true);

  // Healthy host ignores subsequent ERR_ABORTED (e.g. seek/quality switch)
  const uOk = 'https://rr4---sn-ok.googlevideo.com/videoplayback?id=1';
  assert.equal(await brk.checkRequest({ id: 4, url: uOk }), false);
  brk.onResponseStarted({ id: 4, url: uOk, statusCode: 200 });
  assert.equal(brk.checkRequest({ id: 5, url: uOk }), false);
  t += 3000;
  brk.onErrorOccurred({ id: 5, url: uOk, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 6, url: uOk }), false);
  t += 3000;
  brk.onErrorOccurred({ id: 6, url: uOk, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 7, url: uOk }), false);
});

test('dead-CDN breaker ignores 4xx responses for health and reset() clears all state', async () => {
  let t = 200000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true }) });
  const u403 = 'https://rr1---sn-403.googlevideo.com/videoplayback?id=1';
  const u206 = 'https://rr2---sn-206.googlevideo.com/videoplayback?id=1';

  assert.equal(await brk.checkRequest({ id: 1, url: u403 }), false);
  brk.onResponseStarted({ id: 1, url: u403, statusCode: 403 });
  brk.onCompleted({ id: 1, url: u403, statusCode: 404 });
  assert.equal(brk.stats().healthyCount, 0);

  assert.equal(await brk.checkRequest({ id: 2, url: u206 }), false);
  brk.onResponseStarted({ id: 2, url: u206, statusCode: 206 });
  assert.equal(brk.stats().healthyCount, 1);

  brk.markDead('rr9---sn-dead.googlevideo.com', 'timeout');
  assert.equal(brk.checkRequest({ id: 3, url: 'https://rr9---sn-dead.googlevideo.com/videoplayback?id=1' }), true);
  assert.ok(brk.stats().fastFailed > 0);
  assert.ok(brk.stats().trippedCount > 0);

  brk.reset();
  const s = brk.stats();
  assert.equal(s.healthyCount, 0);
  assert.equal(s.fastFailed, 0);
  assert.equal(s.trippedCount, 0);
  assert.equal(s.deadHosts.length, 0);
  assert.equal(s.probeCount, 0);
});

test('dead-CDN breaker measures probe latency and probes in background on high-RTT links when no node is dead', async () => {
  let t = 300000;
  let probes = 0;
  const brk = createBreaker({
    now: () => t,
    highRttAvgMs: 400,
    tcpProbe: async () => { probes++; t += 500; return { ok: true, code: 'OK' }; }
  });
  assert.equal(await brk.checkRequest({ id: 1, url: 'https://rr1---sn-hi.googlevideo.com/videoplayback?id=1' }), false);
  assert.equal(await brk.checkRequest({ id: 2, url: 'https://rr2---sn-hi.googlevideo.com/videoplayback?id=1' }), false);
  assert.equal(brk.stats().probeCount, 2);
  assert.equal(brk.stats().probeAvgMs, 500);
  // Third unseen host on high-RTT link with 0 tripped nodes returns synchronous false (non-blocking).
  const third = brk.checkRequest({ id: 3, url: 'https://rr3---sn-hi.googlevideo.com/videoplayback?id=1' });
  assert.equal(third, false);
  assert.equal(probes, 3);
});

test('sync-frames addBeforeRequestHook composes shield hook, sync-frame blocking, and CDN breaker on one session', () => {
  const syncFrames = require('../../main-modules/sync-frames');
  const cdnBreaker = require('../../main-modules/cdn-breaker');
  let registeredListener = null;
  let registeredFilter = null;
  const fakeSession = {
    webRequest: {
      onBeforeRequest(filter, fn) { registeredFilter = filter; registeredListener = fn; },
      onResponseStarted() {},
      onCompleted() {},
      onErrorOccurred() {}
    }
  };
  syncFrames.install(fakeSession);
  syncFrames.addBeforeRequestHook(fakeSession, (d) => d.url.includes('ad-script.example') ? { cancel: true } : null);
  assert.deepEqual(registeredFilter, { urls: ['*://*/*'] });
  const run = (details) => { let out = null; registeredListener(details, (r) => { out = r; }); return out; };
  // 1. Shield hook cancels ad script
  assert.deepEqual(run({ url: 'https://ad-script.example/a.js', resourceType: 'script' }), { cancel: true });
  // 2. Sync-frame blocker still cancels cookie-sync subFrame
  assert.deepEqual(run({ url: 'https://sync.doubleclick.net/pixel', resourceType: 'subFrame' }), { cancel: true });
  // 3. Dead-CDN breaker still fast-fails dead googlevideo host on same session
  cdnBreaker.shared.reset();
  cdnBreaker.shared.markDead('rr1---sn-compose.googlevideo.com', 'timeout');
  assert.deepEqual(run({ url: 'https://rr1---sn-compose.googlevideo.com/videoplayback?id=1', resourceType: 'xhr' }), { cancel: true });
  cdnBreaker.shared.reset();
});

test('dead-CDN breaker ignores HTTP 403 on YouTube SABR and trips on HTTP 5xx (2 unverified / 3 healthy)', async () => {
  let t = 500000;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async () => ({ ok: true, code: 'OK' })
  });
  const goodUrl = 'https://rr3---sn-gwpa.googlevideo.com/videoplayback?id=1';
  const sabr403Url = 'https://rr1---sn-q4flrnes.googlevideo.com/videoplayback?id=1';
  const bad5xxUrl = 'https://rr2---sn-5xx.googlevideo.com/videoplayback?id=1';
  // Establish one healthy host so offline stand-down does not trigger.
  assert.equal(await brk.checkRequest({ id: 1, url: goodUrl }), false);
  brk.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  brk.onCompleted({ id: 1, url: goodUrl, statusCode: 200 });

  // HTTP 403 on SABR /videoplayback must NEVER trip ERR_BLOCKED_BY_CLIENT.
  for (let i = 0; i < 4; i++) {
    assert.equal(await brk.checkRequest({ id: 2 + i, url: sabr403Url }), false);
    brk.onResponseStarted({ id: 2 + i, url: sabr403Url, statusCode: 403 });
    brk.onCompleted({ id: 2 + i, url: sabr403Url, statusCode: 403 });
  }
  assert.equal(brk.checkRequest({ id: 9, url: sabr403Url }), false);
  assert.equal(brk.stats().trippedCount, 0);

  // Unverified host passes TCP probe, then returns 503 twice -> trips breaker.
  assert.equal(await brk.checkRequest({ id: 20, url: bad5xxUrl }), false);
  brk.onResponseStarted({ id: 20, url: bad5xxUrl, statusCode: 503 });
  brk.onCompleted({ id: 20, url: bad5xxUrl, statusCode: 503 });
  assert.equal(await brk.checkRequest({ id: 21, url: bad5xxUrl }), false);
  brk.onResponseStarted({ id: 21, url: bad5xxUrl, statusCode: 503 });
  brk.onCompleted({ id: 21, url: bad5xxUrl, statusCode: 503 });
  assert.equal(brk.checkRequest({ id: 22, url: bad5xxUrl }), true);
  assert.equal(brk.stats().trippedCount, 1);
  assert.equal(brk.stats().deadHosts[0].reason, 'http-503:2');

  // Previously healthy host demotes after 3 consecutive 503s.
  for (let i = 0; i < 3; i++) {
    assert.equal(brk.checkRequest({ id: 30 + i, url: goodUrl }), false);
    brk.onResponseStarted({ id: 30 + i, url: goodUrl, statusCode: 503 });
    brk.onCompleted({ id: 30 + i, url: goodUrl, statusCode: 503 });
  }
  assert.equal(brk.checkRequest({ id: 40, url: goodUrl }), true);
});

test('dead-CDN breaker ignores YouTube synthetic/decoy probe URLs with far-future expire timestamps', async () => {
  const now = 1796115000000;
  const brk = createBreaker({
    now: () => now,
    tcpProbe: async () => ({ ok: true, code: 'OK' })
  });
  const decoyUrl = 'https://rr2---sn-q4flrney.googlevideo.com/videoplayback?expire=9467121086&ei=Edz2Dlpc&ip=65.8.81.44&id=o-AFZSLY';
  const realUrl = 'https://rr6---sn-gwpa-a0ik.googlevideo.com/videoplayback?expire=' + (Math.floor(now / 1000) + 21600) + '&id=o-REAL';
  assert.equal(extractMediaHost(decoyUrl, now), null, 'far-future expire decoy must be ignored');
  assert.equal(extractMediaHost(realUrl, now), 'rr6---sn-gwpa-a0ik.googlevideo.com', 'real ~6h expire URL must be tracked');
  // Even repeated 403s on decoy URLs must never trip the breaker or fast-fail with ERR_BLOCKED_BY_CLIENT.
  for (let i = 1; i <= 5; i++) {
    assert.equal(await brk.checkRequest({ id: i, url: decoyUrl }), false);
    brk.onResponseStarted({ id: i, url: decoyUrl, statusCode: 403 });
    brk.onCompleted({ id: i, url: decoyUrl, statusCode: 403 });
  }
  assert.equal(brk.stats().trippedCount, 0);
  assert.equal(brk.stats().fastFailed, 0);
  assert.equal(brk.stats().deadHosts.length, 0);
});

test('dead-CDN breaker demotes a previously healthy host on a mid-body stall abort (>=8s) without tripping on quick user seeks', async () => {
  let t = 600000;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async () => ({ ok: true, code: 'OK' })
  });
  const goodUrl = 'https://rr3---sn-gwpa-qxaek.googlevideo.com/videoplayback?id=1';
  const stallUrl = 'https://rr4---sn-gwpa-a0iz.googlevideo.com/videoplayback?id=1';

  // Establish one healthy alternative host so offline stand-down does not trigger.
  assert.equal(await brk.checkRequest({ id: 1, url: goodUrl }), false);
  brk.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  t += 400;
  brk.onCompleted({ id: 1, url: goodUrl, statusCode: 200, responseHeaders: { 'content-length': ['8000000'] } });

  // stallUrl succeeds on rn=1 and becomes healthy.
  assert.equal(await brk.checkRequest({ id: 2, url: stallUrl }), false);
  brk.onResponseStarted({ id: 2, url: stallUrl, statusCode: 200 });
  t += 500;
  brk.onCompleted({ id: 2, url: stallUrl, statusCode: 200, responseHeaders: { 'content-length': ['9000000'] } });

  // Quick user seek abort (800 ms) must NOT demote the healthy host.
  assert.equal(brk.checkRequest({ id: 3, url: stallUrl }), false);
  brk.onResponseStarted({ id: 3, url: stallUrl, statusCode: 200 });
  t += 800;
  brk.onErrorOccurred({ id: 3, url: stallUrl, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 4, url: stallUrl }), false);

  // Mid-body stall (HTTP 200 headers arrived, then stalls 11,071 ms until YouTube aborts) MUST demote host.
  brk.onResponseStarted({ id: 4, url: stallUrl, statusCode: 200 });
  t += 11071;
  brk.onErrorOccurred({ id: 4, url: stallUrl, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 5, url: stallUrl }), true, 'next request to stalling host must fast-fail');
  assert.match(brk.stats().deadHosts[0].reason, /mid-body-stall/);
});

test('dead-CDN breaker demotes a host after 2 consecutive slow-drip completions (<3 Mbps over >=6s)', async () => {
  let t = 700000;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async () => ({ ok: true, code: 'OK' })
  });
  const fastUrl = 'https://rr3---sn-gwpa-qxaek.googlevideo.com/videoplayback?id=1';
  const slowUrl = 'https://rr4---sn-gwpa-slow.googlevideo.com/videoplayback?id=1';

  // One fast host establishes healthy network baseline.
  assert.equal(await brk.checkRequest({ id: 1, url: fastUrl }), false);
  brk.onResponseStarted({ id: 1, url: fastUrl, statusCode: 200, responseHeaders: { 'content-length': ['8000000'] } });
  t += 400;
  brk.onCompleted({ id: 1, url: fastUrl, statusCode: 200, responseHeaders: { 'content-length': ['8000000'] } });

  // Two slow-drip 2 MB chunks taking 8 s each (~2 Mbps) -> demote slowUrl.
  assert.equal(await brk.checkRequest({ id: 2, url: slowUrl }), false);
  brk.onResponseStarted({ id: 2, url: slowUrl, statusCode: 200, responseHeaders: { 'content-length': ['2000000'] } });
  t += 8000;
  brk.onCompleted({ id: 2, url: slowUrl, statusCode: 200, responseHeaders: { 'content-length': ['2000000'] } });
  assert.equal(brk.checkRequest({ id: 3, url: slowUrl }), false, '1 slow chunk alone should not trip');

  brk.onResponseStarted({ id: 3, url: slowUrl, statusCode: 200, responseHeaders: { 'content-length': ['2000000'] } });
  t += 8000;
  brk.onCompleted({ id: 3, url: slowUrl, statusCode: 200, responseHeaders: { 'content-length': ['2000000'] } });
  assert.equal(brk.checkRequest({ id: 4, url: slowUrl }), true, '2 consecutive slow-drip chunks must demote host');
  assert.match(brk.stats().deadHosts[0].reason, /slow-drip/);

  // A stray in-flight completion on the just-demoted host must NOT un-ban it before cooldown expires.
  brk.onCompleted({ id: 99, url: slowUrl, statusCode: 200, responseHeaders: { 'content-length': ['4000'] } });
  assert.equal(brk.checkRequest({ id: 5, url: slowUrl }), true, 'stray completion must not un-ban active cooldown');
});

test('dead-CDN breaker immediately demotes a host on a single >=12s <7Mbps catastrophic slow chunk', async () => {
  let t = 800000;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async () => ({ ok: true, code: 'OK' })
  });
  const goodUrl = 'https://rr1---sn-2ocvhc-5u.googlevideo.com/videoplayback?id=1';
  const badUrl = 'https://rr4---sn-gwpa-a0iz.googlevideo.com/videoplayback?id=1';
  assert.equal(await brk.checkRequest({ id: 1, url: goodUrl }), false);
  brk.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  t += 400;
  brk.onCompleted({ id: 1, url: goodUrl, statusCode: 200, responseHeaders: { 'content-length': ['9000000'] } });

  assert.equal(await brk.checkRequest({ id: 2, url: badUrl }), false);
  brk.onResponseStarted({ id: 2, url: badUrl, statusCode: 200 });
  t += 18150;
  brk.onCompleted({ id: 2, url: badUrl, statusCode: 200, responseHeaders: { 'content-length': ['9327531'] } });
  assert.equal(brk.checkRequest({ id: 3, url: badUrl }), true, '18.1s 4.1Mbps chunk must demote host immediately');
});

test('dead-CDN breaker never soft-demotes the last working fallback host when primary is TCP-dead (no self-DoS)', async () => {
  let t = 900000;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async (host) => host.includes('gwpa-a0ir') ? { ok: false, code: 'TIMEOUT' } : { ok: true, code: 'OK' }
  });
  const primaryDead = 'https://rr6---sn-gwpa-a0ir.googlevideo.com/videoplayback?id=1';
  const onlyFallback = 'https://rr5---sn-cvh7kn66.googlevideo.com/videoplayback?id=1';

  // Primary GGC node blackholes TCP 443 -> marked hard dead.
  assert.equal(await brk.checkRequest({ id: 1, url: primaryDead }), true);
  assert.equal(brk.stats().deadHosts.length, 1);

  // Fallback node connects and returns 200 headers, then YouTube aborts at 7.6 s (quality switch) or 15 s.
  assert.equal(await brk.checkRequest({ id: 2, url: onlyFallback }), false);
  brk.onResponseStarted({ id: 2, url: onlyFallback, statusCode: 200 });
  t += 7631;
  brk.onErrorOccurred({ id: 2, url: onlyFallback, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 3, url: onlyFallback }), false, 'only working fallback must not be banned on 7.6s abort');

  brk.onResponseStarted({ id: 3, url: onlyFallback, statusCode: 200 });
  t += 15000;
  brk.onErrorOccurred({ id: 3, url: onlyFallback, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 4, url: onlyFallback }), false, 'only working fallback must never be soft-demoted when no healthy alternative exists');
  assert.equal(brk.checkRequest({ id: 5, url: primaryDead }), true, 'TCP-dead primary must still fast-fail');
});

test('dead-CDN breaker stands down soft stall ban when no healthy alternative remains, and ignores single 7.6s quality-switch abort', async () => {
  let t = 950000;
  const brk = createBreaker({
    now: () => t,
    tcpProbe: async () => ({ ok: true, code: 'OK' })
  });
  const goodUrl = 'https://rr3---sn-good.googlevideo.com/videoplayback?id=1';
  const altUrl = 'https://rr5---sn-alt.googlevideo.com/videoplayback?id=1';

  // Establish healthy host.
  assert.equal(await brk.checkRequest({ id: 1, url: goodUrl }), false);
  brk.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  t += 300;
  brk.onCompleted({ id: 1, url: goodUrl, statusCode: 200, responseHeaders: { 'content-length': ['8000000'] } });

  // Single 7.6 s abort after 200 headers (normal SABR quality switch) must NOT single-shot ban altUrl.
  assert.equal(await brk.checkRequest({ id: 2, url: altUrl }), false);
  brk.onResponseStarted({ id: 2, url: altUrl, statusCode: 200 });
  t += 7600;
  brk.onErrorOccurred({ id: 2, url: altUrl, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 3, url: altUrl }), false, 'single 7.6s abort should not immediately ban');

  // Second consecutive >=6.5s abort DOES soft-demote altUrl while goodUrl is healthy.
  brk.onResponseStarted({ id: 3, url: altUrl, statusCode: 200 });
  t += 7600;
  brk.onErrorOccurred({ id: 3, url: altUrl, error: 'net::ERR_ABORTED' });
  assert.equal(brk.checkRequest({ id: 4, url: altUrl }), true, '2 consecutive >=6.5s aborts should soft-demote while goodUrl is healthy');

  // If goodUrl later dies (ERR_TIMED_OUT), leaving 0 healthy hosts, soft-demoted altUrl MUST stand down!
  assert.equal(brk.checkRequest({ id: 5, url: goodUrl }), false);
  brk.onErrorOccurred({ id: 5, url: goodUrl, error: 'net::ERR_TIMED_OUT' });
  assert.equal(brk.checkRequest({ id: 6, url: goodUrl }), true, 'hard-dead goodUrl still fast-fails');
  assert.equal(brk.checkRequest({ id: 7, url: altUrl }), false, 'soft-demoted altUrl must stand down when zero healthy alternatives remain');
});

test('dead-CDN breaker demotes host on mid-body net::ERR_FAILED stalls even with 48ms cl=0 SABR pings in between', async () => {
  let t = 1000000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const badUrl = 'https://rr5---sn-gwpa-a0i6.googlevideo.com/videoplayback?id=1';
  const goodUrl = 'https://rr8---sn-gwpa-qxak.googlevideo.com/videoplayback?id=1';

  // Establish healthy fallback (rr8) and primary (rr5) on chunked SABR (no Content-Length).
  assert.equal(await brk.checkRequest({ id: 1, url: goodUrl }), false);
  brk.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  t += 2200;
  brk.onCompleted({ id: 1, url: goodUrl, statusCode: 200 });

  assert.equal(await brk.checkRequest({ id: 2, url: badUrl }), false);
  brk.onResponseStarted({ id: 2, url: badUrl, statusCode: 200 });
  t += 2500;
  brk.onCompleted({ id: 2, url: badUrl, statusCode: 200 });

  // Short ERR_FAILED (<4.5s, e.g. quality switch/seek) must NOT trip or build streak.
  assert.equal(brk.checkRequest({ id: 3, url: badUrl }), false);
  brk.onResponseStarted({ id: 3, url: badUrl, statusCode: 200 });
  t += 985;
  brk.onErrorOccurred({ id: 3, url: badUrl, error: 'net::ERR_FAILED' });
  assert.equal(brk.checkRequest({ id: 4, url: badUrl }), false);

  // First real stall: 5062 ms ERR_FAILED (rn=4)
  brk.onResponseStarted({ id: 4, url: badUrl, statusCode: 200 });
  t += 5062;
  brk.onErrorOccurred({ id: 4, url: badUrl, error: 'net::ERR_FAILED' });
  assert.equal(brk.checkRequest({ id: 5, url: badUrl }), false, 'single 5s ERR_FAILED alone should not trip yet');

  // Tiny 48 ms cl=0 SABR control ping (671 B, rn=6) must NOT clear the stall streak!
  brk.onResponseStarted({ id: 5, url: badUrl, statusCode: 200 });
  t += 48;
  brk.onCompleted({ id: 5, url: badUrl, statusCode: 200 });

  // Second stall: 7022 ms ERR_FAILED (rn=7) MUST soft-demote rr5 while rr8 is healthy.
  assert.equal(brk.checkRequest({ id: 6, url: badUrl }), false);
  brk.onResponseStarted({ id: 6, url: badUrl, statusCode: 200 });
  t += 7022;
  brk.onErrorOccurred({ id: 6, url: badUrl, error: 'net::ERR_FAILED' });
  assert.equal(brk.checkRequest({ id: 7, url: badUrl }), true, '2x >=4.5s ERR_FAILED stalls must soft-demote rr5');
});

test('dead-CDN breaker demotes host on mid-body net::ERR_CONNECTION_RESET without self-DoS on sole host', async () => {
  let t = 1100000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const badUrl = 'https://rr5---sn-gwpa-a0i6.googlevideo.com/videoplayback?id=1';
  const goodUrl = 'https://rr8---sn-gwpa-qxak.googlevideo.com/videoplayback?id=1';

  assert.equal(await brk.checkRequest({ id: 1, url: goodUrl }), false);
  brk.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  t += 1500;
  brk.onCompleted({ id: 1, url: goodUrl, statusCode: 200 });

  assert.equal(await brk.checkRequest({ id: 2, url: badUrl }), false);
  brk.onResponseStarted({ id: 2, url: badUrl, statusCode: 200 });
  t += 8566;
  brk.onErrorOccurred({ id: 2, url: badUrl, error: 'net::ERR_CONNECTION_RESET' });
  assert.equal(brk.checkRequest({ id: 3, url: badUrl }), true, '8.5s mid-body ERR_CONNECTION_RESET must soft-demote host when healthy alternative exists');
});

test('dead-CDN breaker demotes chunked SABR (Content-Length: 0) slow-drip host (>=12s single or 2x >=7s)', async () => {
  let t = 1200000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const badUrl = 'https://rr5---sn-gwpa-a0i6.googlevideo.com/videoplayback?id=1';
  const goodUrl = 'https://rr8---sn-gwpa-qxak.googlevideo.com/videoplayback?id=1';

  assert.equal(await brk.checkRequest({ id: 1, url: goodUrl }), false);
  brk.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  t += 1200;
  brk.onCompleted({ id: 1, url: goodUrl, statusCode: 200 });

  // Single 22.6s chunked SABR slow-drip (no Content-Length header, rn=13) MUST soft-demote rr5.
  assert.equal(await brk.checkRequest({ id: 2, url: badUrl }), false);
  brk.onResponseStarted({ id: 2, url: badUrl, statusCode: 200 });
  t += 22622;
  brk.onCompleted({ id: 2, url: badUrl, statusCode: 200 });
  assert.equal(brk.checkRequest({ id: 3, url: badUrl }), true, '22.6s chunked SABR slow-drip must soft-demote host');
  assert.match(brk.stats().deadHosts[0].reason, /chunked-slow/);
});

test('dead-CDN breaker defers soft-demotion on cold-start primary stall until a healthy fallback appears', async () => {
  let t = 1300000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const badUrl = 'https://rr5---sn-gwpa-a0i6.googlevideo.com/videoplayback?id=1';
  const goodUrl = 'https://rr8---sn-gwpa-qxak.googlevideo.com/videoplayback?id=1';

  // Cold start: rr5 is the only host seen so far and hangs 9221 ms before ERR_FAILED.
  assert.equal(await brk.checkRequest({ id: 1, url: badUrl }), false);
  brk.onResponseStarted({ id: 1, url: badUrl, statusCode: 200 });
  t += 9221;
  brk.onErrorOccurred({ id: 1, url: badUrl, error: 'net::ERR_FAILED' });
  // Must NOT ban rr5 yet while no healthy alternative exists (no self-DoS!).
  assert.equal(brk.checkRequest({ id: 2, url: badUrl }), false, 'must not ban sole host before fallback succeeds');

  // 2.8 s later, fallback rr8 succeeds cleanly -> pending soft-demotion promotes rr5!
  assert.equal(await brk.checkRequest({ id: 3, url: goodUrl }), false);
  brk.onResponseStarted({ id: 3, url: goodUrl, statusCode: 200 });
  t += 2861;
  brk.onCompleted({ id: 3, url: goodUrl, statusCode: 200 });
  assert.equal(brk.checkRequest({ id: 4, url: badUrl }), true, 'rr5 must be soft-demoted once rr8 proves healthy');
  assert.equal(brk.checkRequest({ id: 5, url: goodUrl }), false, 'rr8 stays healthy');
});

test('dead-CDN breaker probes failover on cold-start primary severe slow-drip and promotes ban once fallback succeeds', async () => {
  let t = 1400000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const badUrl = 'https://rr2---sn-gwpa-pmj6.googlevideo.com/videoplayback?id=1';
  const goodUrl = 'https://rr2---sn-ajcvh5-5a.googlevideo.com/videoplayback?id=1';

  // Cold start: rr2---sn-gwpa-pmj6 stalls for 17.97s on chunked SABR (cl=0) while healthyCount === 1.
  assert.equal(await brk.checkRequest({ id: 1, url: badUrl }), false);
  brk.onResponseStarted({ id: 1, url: badUrl, statusCode: 200 });
  t += 17974;
  brk.onCompleted({ id: 1, url: badUrl, statusCode: 200 });

  // Bounded failover probe fast-fails the next request on rr2---sn-gwpa-pmj6 so YouTube tries a backup GGC.
  assert.equal(brk.checkRequest({ id: 2, url: badUrl }), true, 'severe cold-start slow-drip must trigger bounded failover probe');

  // YouTube switches to rr2---sn-ajcvh5-5a and downloads fast (924 ms) -> promotes badUrl to full soft ban.
  assert.equal(await brk.checkRequest({ id: 3, url: goodUrl }), false);
  brk.onResponseStarted({ id: 3, url: goodUrl, statusCode: 200 });
  t += 924;
  brk.onCompleted({ id: 3, url: goodUrl, statusCode: 200 });
  assert.equal(brk.checkRequest({ id: 4, url: badUrl }), true, 'bad primary must stay soft-banned after fallback succeeds');
  assert.equal(brk.checkRequest({ id: 5, url: badUrl }), true, 'soft ban persists past probe budget once fallback is healthy');
  assert.equal(brk.checkRequest({ id: 6, url: goodUrl }), false, 'healthy fallback stays allowed');
});

test('dead-CDN breaker failover probe stands down automatically if no fallback exists (zero self-DoS)', async () => {
  let t = 1500000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const soleUrl = 'https://rr2---sn-only.googlevideo.com/videoplayback?id=1';

  assert.equal(await brk.checkRequest({ id: 1, url: soleUrl }), false);
  brk.onResponseStarted({ id: 1, url: soleUrl, statusCode: 200 });
  t += 18000;
  brk.onCompleted({ id: 1, url: soleUrl, statusCode: 200 });

  // Bounded probe fast-fails at most 2 requests, then stands down and lets soleUrl serve again.
  assert.equal(brk.checkRequest({ id: 2, url: soleUrl }), true, 'probe #1');
  assert.equal(brk.checkRequest({ id: 3, url: soleUrl }), true, 'probe #2');
  assert.equal(brk.checkRequest({ id: 4, url: soleUrl }), false, 'probe budget exhausted -> must stand down instead of self-DoS');
  assert.equal(brk.checkRequest({ id: 5, url: soleUrl }), false, 'cooldown prevents repeated probing');
});

test('dead-CDN breaker detects live/small-segment slow-drips (<1 MB) on both single 13.7s stall and 3x slow streak', async () => {
  // Case A: single 13.7s 865 KB (0.51 Mbps) live segment stall
  let t = 1600000;
  const brkA = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const liveBad = 'https://rr4---sn-gwpa-a0iz.googlevideo.com/videoplayback?id=live1';
  const liveGood = 'https://rr3---sn-cvh7knzr.googlevideo.com/videoplayback?id=live1';

  assert.equal(await brkA.checkRequest({ id: 1, url: liveGood }), false);
  brkA.onResponseStarted({ id: 1, url: liveGood, statusCode: 200, responseHeaders: { 'content-length': ['870000'] } });
  t += 420;
  brkA.onCompleted({ id: 1, url: liveGood, statusCode: 200, responseHeaders: { 'content-length': ['870000'] } });

  assert.equal(await brkA.checkRequest({ id: 2, url: liveBad }), false);
  brkA.onResponseStarted({ id: 2, url: liveBad, statusCode: 200, responseHeaders: { 'content-length': ['865454'] } });
  t += 13707;
  brkA.onCompleted({ id: 2, url: liveBad, statusCode: 200, responseHeaders: { 'content-length': ['865454'] } });
  assert.equal(brkA.checkRequest({ id: 3, url: liveBad }), true, '13.7s 865 KB (0.51 Mbps) live segment stall must demote host');

  // Case B: 3 consecutive genuinely congested small live segments (>5.8s, <3 Mbps) -> arms failover probe
  t = 1700000;
  const brkB = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const segs = [
    { len: '480000', ms: 6200 },
    { len: '795734', ms: 6400 },
    { len: '731645', ms: 6100 }
  ];
  for (let i = 0; i < segs.length; i++) {
    assert.equal(await brkB.checkRequest({ id: 10 + i, url: liveBad }), false);
    brkB.onResponseStarted({ id: 10 + i, url: liveBad, statusCode: 200, responseHeaders: { 'content-length': [segs[i].len] } });
    t += segs[i].ms;
    brkB.onCompleted({ id: 10 + i, url: liveBad, statusCode: 200, responseHeaders: { 'content-length': [segs[i].len] } });
  }
  assert.equal(brkB.checkRequest({ id: 20, url: liveBad }), true, '3 consecutive >5.8s <3 Mbps live segments must trigger failover probe');

  // Case C: normal real-time 5s live chunks (cl=0, ~4.9s) must NOT false-trip, while 2x >=13.5s cl=0 slow-drips DO
  t = 1750000;
  const brkC = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  for (let i = 0; i < 3; i++) {
    assert.equal(await brkC.checkRequest({ id: 30 + i, url: liveBad }), false);
    brkC.onResponseStarted({ id: 30 + i, url: liveBad, statusCode: 200 });
    t += 4950;
    brkC.onCompleted({ id: 30 + i, url: liveBad, statusCode: 200 });
  }
  assert.equal(brkC.checkRequest({ id: 35, url: liveBad }), false, 'real-time ~5s live chunks must not false-trip');
  brkC.onResponseStarted({ id: 35, url: liveBad, statusCode: 200 });
  t += 14000;
  brkC.onCompleted({ id: 35, url: liveBad, statusCode: 200 });
  assert.equal(brkC.checkRequest({ id: 36, url: liveBad }), false, 'single 14s cl=0 chunk alone does not trip');
  brkC.onResponseStarted({ id: 36, url: liveBad, statusCode: 200 });
  t += 14200;
  brkC.onCompleted({ id: 36, url: liveBad, statusCode: 200 });
  assert.equal(brkC.checkRequest({ id: 37, url: liveBad }), true, '2x >=13.5s cl=0 SABR slow-drips must trigger failover probe');
});

test('dead-CDN breaker does not wipe pendingSoft on a single lucky burst and ignores orphaned inflight entries', async () => {
  let t = 1800000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const flapUrl = 'https://rr2---sn-flap.googlevideo.com/videoplayback?id=1';
  const goodUrl = 'https://rr2---sn-good.googlevideo.com/videoplayback?id=1';

  // Cold start single 9.2s ERR_FAILED sets pendingSoft
  assert.equal(await brk.checkRequest({ id: 1, url: flapUrl }), false);
  brk.onResponseStarted({ id: 1, url: flapUrl, statusCode: 200 });
  t += 9200;
  brk.onErrorOccurred({ id: 1, url: flapUrl, error: 'net::ERR_FAILED' });

  // One lucky fast chunk (829 ms) must NOT wipe pendingSoft on the flapping host
  assert.equal(brk.checkRequest({ id: 2, url: flapUrl }), false);
  brk.onResponseStarted({ id: 2, url: flapUrl, statusCode: 200 });
  t += 829;
  brk.onCompleted({ id: 2, url: flapUrl, statusCode: 200 });

  // When alternate host succeeds, pendingSoft must STILL promote flapUrl to soft ban
  assert.equal(await brk.checkRequest({ id: 3, url: goodUrl }), false);
  brk.onResponseStarted({ id: 3, url: goodUrl, statusCode: 200 });
  t += 900;
  brk.onCompleted({ id: 3, url: goodUrl, statusCode: 200 });
  assert.equal(brk.checkRequest({ id: 4, url: flapUrl }), true, 'single fast burst must not clear pendingSoft before fallback promotes it');

  // Orphaned inflight entry (never gets onCompleted/onErrorOccurred) must NEVER falsely ban a healthy host
  t = 1900000;
  const brk2 = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  assert.equal(await brk2.checkRequest({ id: 1, url: goodUrl }), false);
  brk2.onResponseStarted({ id: 1, url: goodUrl, statusCode: 200 });
  t += 800;
  brk2.onCompleted({ id: 1, url: goodUrl, statusCode: 200 });

  assert.equal(await brk2.checkRequest({ id: 2, url: flapUrl }), false);
  // id=2 never receives onCompleted/onErrorOccurred; 9 s later id=3 must NOT falsely ban flapUrl
  t += 9000;
  assert.equal(brk2.checkRequest({ id: 3, url: flapUrl }), false, 'orphaned inflight entry must never falsely ban a healthy host');
});

test('dead-CDN breaker does not false-positive on healthy 10-12.6s chunked SABR streams', async () => {
  let t = 2000000;
  const brk = createBreaker({ now: () => t, tcpProbe: async () => ({ ok: true, code: 'OK' }) });
  const altUrl = 'https://rr2---sn-gwpa-a0ik.googlevideo.com/videoplayback?id=1';
  const mainUrl = 'https://rr8---sn-gwpa-25uy.googlevideo.com/videoplayback?id=1';

  // Another healthy host is already present (e.g. second slot or previous video)
  assert.equal(await brk.checkRequest({ id: 1, url: altUrl }), false);
  brk.onResponseStarted({ id: 1, url: altUrl, statusCode: 200 });
  t += 1200;
  brk.onCompleted({ id: 1, url: altUrl, statusCode: 200 });

  // Healthy 1080p SABR chunked responses (Content-Length: 0) stay open 9.7-12.6s
  for (const [idx, dur] of [[2, 9700], [3, 11600], [4, 12550], [5, 11130]]) {
    assert.equal(await brk.checkRequest({ id: idx, url: mainUrl }), false, `healthy SABR chunk ${idx} must not be cancelled`);
    brk.onResponseStarted({ id: idx, url: mainUrl, statusCode: 200 });
    t += dur;
    brk.onCompleted({ id: idx, url: mainUrl, statusCode: 200 });
  }
  assert.equal(brk.checkRequest({ id: 6, url: mainUrl }), false, 'healthy SABR host must remain unbanned after 9.7-12.6s chunks');
  assert.equal(brk.stats().deadHosts.length, 0);
});
