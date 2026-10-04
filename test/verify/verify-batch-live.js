// Verifies the latest batch: no LIVE bar, YT live detection, viewers,
// continue rail hardening. Single slot max, short-lived.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-batch-live');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 180)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- YT live detection (key-free, direct) ----
  const live = await page.evaluate(() => window.deck.ytChannelLive('@LofiGirl'));
  check('ytChannelLive answers', !!(live && (live.ok === true || live.ok === false)), JSON.stringify(live).slice(0, 160));
  if (live && live.ok) {
    console.log('LIVE-STATE | live=' + live.live + ' videoId=' + (live.videoId || 'none') + ' viewers=' + live.viewers + ' page=' + live.page);
  }

  // ---- Channel URLs with tab suffixes must probe the channel, not .../videos/live ----
  const liveBare = await page.evaluate(() => window.deck.ytChannelLive('@hutch'));
  const liveSuffixed = await page.evaluate(() => window.deck.ytChannelLive('https://www.youtube.com/@hutch/videos'));
  check('ytChannelLive normalizes @handle/videos URLs', !!(liveBare && liveSuffixed && liveBare.ok === true && liveSuffixed.ok === true && liveBare.live === liveSuffixed.live),
    JSON.stringify({ bare: liveBare && { ok: liveBare.ok, live: liveBare.live }, suffixed: liveSuffixed && { ok: liveSuffixed.ok, live: liveSuffixed.live } }).slice(0, 160));

  // ---- Poll loop covers favorites AND loaded non-favorite slots ----
  // A seeded favorite plus a loaded slot: one forced poll must re-check both.
  // (The preload bridge is frozen, so this asserts coverage via the
  // __deckLastPoll seam instead of stubbing verdicts.)
  const favUrl = 'https://www.youtube.com/@hutch/videos';
  const slotUrl = 'https://www.youtube.com/@LofiGirl/videos';
  await page.evaluate((u) => {
    localStorage.setItem('deck_favorites_v1', JSON.stringify([{ url: u, label: 'YouTube · @hutch', kind: 'youtube-channel' }]));
  }, favUrl);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.fill('#urlInput', slotUrl);
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 90000 });
  await page.evaluate(() => window.__deckUX.livePoll(true));
  const polled = await page.evaluate(() => ((window.__deckLastPoll && window.__deckLastPoll.urls) || []).slice());
  check('poll re-checks favorite channels', polled.indexOf(favUrl) >= 0, JSON.stringify(polled).slice(0, 200));
  // Note: loading a channel resolves the slot to its live video, so the slot
  // is re-checked under its resolved watch URL — any second URL proves the
  // non-favorite slot was included alongside the favorite.
  check('poll re-checks loaded non-favorite slot', polled.filter((u) => u !== favUrl).length >= 1, JSON.stringify(polled).slice(0, 200));

  // ---- Continue rail renders a seeded entry and survives a bad one ----
  await page.evaluate(() => {
    localStorage.setItem('deck_resume_v1', JSON.stringify({
      'yt:aqz-KE-bpKQ': { t: 65, ts: Date.now(), label: 'Seed check', dur: 600, u: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' },
      'broken-entry': { t: 'not-a-number', ts: Date.now() }
    }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(2500);
  const rail = await page.evaluate(() => ({
    cards: document.querySelectorAll('#continueList .continue-card').length,
    visible: (document.getElementById('continueReel') || {}).style.display !== 'none'
  }));
  check('continue rail renders the good entry despite a corrupt one', rail.cards >= 1 && rail.visible === true, JSON.stringify(rail));

  // ---- Health badge must stay a dot, never a LIVE bar ----
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(13000); // two latency ticks
  const health = await page.evaluate(() => {
    const el = document.getElementById('health0');
    return el ? { txt: el.textContent, cls: el.className, title: el.title || '' } : null;
  });
  check('health badge has no LIVE text', !!health && !/LIVE/.test(health.txt), JSON.stringify(health));

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-BATCH-LIVE: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
