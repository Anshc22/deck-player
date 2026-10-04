// VOD browser auto-retry: transient feed failures (rate limits, network)
// retry themselves with backoff — no manual reload needed.
// Usage: node test/qa/qa-vb-retry.js   (mostly offline; one live check at end)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-vbretry'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 250) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— Unit: transient classification ———
  const cls = await D(() => { const t = window.__deck25.vbRetry().transient; return [
    t('YouTube is rate-limiting this network right now (too many requests) — try again in a few minutes.'),
    t('HTTP 429'), t('fetch failed'), t('Network timeout'), t('HTTP 503'),
    t('Channel not found.'), t('Twitch VODs need a Twitch Client-ID in Settings.'),
    t('This channel has no past live streams.'), t('YouTube did not answer.')
  ]; });
  check('Transient: rate-limit/429/network/5xx retry; gone/config do not',
    JSON.stringify(cls) === JSON.stringify([true, true, true, true, true, false, false, false, true]), JSON.stringify(cls));

  // ——— Unit: backoff progression on a fake feed ———
  const bo = await D(() => {
    const fail = window.__deck25.vbRetry().fail;
    const fd = { err: 'HTTP 429' };
    const ats = [];
    for (let k = 0; k < 7; k++) { fail(fd); ats.push(fd.retryAt || 0); if (fd.done) break; }
    return { retries: fd.retries, done: !!fd.done, gaps: ats.slice(0, 6).map((t, i, a) => i ? Math.round((t - a[0]) / 1000) : 0) };
  });
  check('Backoff 30s→5min then gives up (6 tries)', bo.retries === 6 && bo.done === true, JSON.stringify(bo));
  const perm = await D(() => { const fd = { err: 'Channel not found.' }; window.__deck25.vbRetry().fail(fd); return { done: !!fd.done, retries: fd.retries | 0 }; });
  check('Permanent failure finishes at once', perm.done === true && perm.retries === 0, JSON.stringify(perm));

  // ——— Integration: fail a live feed, watch it recover by itself ———
  await D((u) => window.__deck25.favAdd(u, 'Retry Channel', []), 'https://www.youtube.com/@NASA');
  await D(() => window.__deck25.vbOpen({ platform: 'all', channel: 'favorites' }));
  // Wait until at least one feed is actually fetching (not instantly done).
  let ready = false;
  for (let k = 0; k < 30; k++) {
    await page.waitForTimeout(1000);
    const f = await D(() => window.__deck25.vbRetry().feeds());
    if (f.length && f.some(x => !x.done)) { ready = true; break; }
    if (f.length && f.every(x => x.done)) break;
  }
  check('All-view has a live feed to fail', ready === true);
  const forced = await D(() => window.__deck25.vbRetry().forceFail(30 * 1000));
  check('Forced 429 schedules a retry (not done)', forced && forced.retries >= 1, JSON.stringify(forced));
  await page.waitForTimeout(1500);
  const feeds1 = await D(() => window.__deck25.vbRetry().feeds());
  const failed = feeds1.find(f => f.retries >= 1);
  check('Failed feed waits (not done, error kept)', failed && failed.done === false && /rate-limiting/i.test(failed.err), JSON.stringify(failed));
  const status1 = await D(() => document.querySelector('#vodBrowser .vb-status').textContent);
  check('Status says retrying', /retrying/.test(status1), status1.slice(0, 140));
  // Shorten the wait, then let the real timer + real fetch recover it.
  await D(() => window.__deck25.vbRetry().forceFail(1500));
  let recovered = null;
  for (let k = 0; k < 40; k++) {
    await page.waitForTimeout(1000);
    recovered = await D(() => ({
      feeds: window.__deck25.vbRetry().feeds(),
      cards: document.querySelectorAll('#vodBrowser .vb-card').length,
      status: document.querySelector('#vodBrowser .vb-status').textContent
    }));
    if (recovered.feeds.every(f => !f.err) && recovered.cards > 0) break;
  }
  check('Feed recovers by itself (cards appear, error clears)', recovered.feeds.every(f => !f.err) && recovered.cards > 0 && !/did not load/.test(recovered.status),
    'cards=' + recovered.cards + ' status=' + recovered.status.slice(0, 120));

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
