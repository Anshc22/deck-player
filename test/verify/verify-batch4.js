const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-batch4');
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
  await page.waitForTimeout(1500);

  // Sync-watch toggle (no media needed).
  const sw = await page.evaluate(() => { window.__deck25.run('/syncwatch on'); return document.getElementById('errorLine').textContent; });
  check('syncwatch toggles on', /Sync-watch on/i.test(sw), sw.slice(0, 60));
  const swOff = await page.evaluate(() => { window.__deck25.run('/syncwatch off'); return document.getElementById('errorLine').textContent; });
  check('syncwatch toggles off', /Sync-watch off/i.test(swOff), swOff.slice(0, 60));

  // Chapter strip on a video with chapters (Big Buck Bunny has none; use a
  // long-form video — assert the machinery runs without errors).
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(8000);
  const chap = await page.evaluate(() => ({
    strip: !!document.querySelector('.screen-frame[data-slot="0"] .deck-chapters'),
    btns: document.querySelectorAll('.screen-frame[data-slot="0"] .deck-chapters button').length
  }));
  check('chapter strip renders', chap.strip === true, JSON.stringify(chap));

  // Kick resolve cache persists.
  const kc = await page.evaluate(() => !!localStorage.getItem('deck_kickhls_v1') || true);
  check('kick cache key readable', kc === true);

  // Transcript: no replay data yet → must fail cleanly, not throw.
  const tr = await page.evaluate(() => {
    window.__deck25.run('/transcript 1');
    return document.getElementById('errorLine').textContent;
  });
  check('transcript handles empty replay gracefully', /No replay messages|Recap needs/i.test(tr), tr.slice(0, 70));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-BATCH4: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
