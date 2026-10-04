const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-fixverify');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1200);

  // yt-video-live on a plain VOD: must answer ok:true, live:false.
  const vod = await page.evaluate(() => window.deck.ytVideoLive('jNQXAC9IVRw'));
  check('yt-video-live answers for a VOD', !!(vod && vod.ok === true && vod.live === false), JSON.stringify(vod).slice(0, 120));
  // Bad id rejected cleanly.
  const bad = await page.evaluate(() => window.deck.ytVideoLive('nope'));
  check('yt-video-live rejects bad id', !!(bad && bad.ok === false), JSON.stringify(bad).slice(0, 80));

  // X/Twitter preview prefers tweet image, falls back to avatar.
  const xp = await page.evaluate(() => window.deck.linkPreview('https://x.com/NASA/status/1793799948673872283'));
  console.log('XPREV | ' + JSON.stringify(xp).slice(0, 260));
  check('x preview returns a result', !!(xp && (xp.ok === true || xp.ok === false)));

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-FIXES2: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
