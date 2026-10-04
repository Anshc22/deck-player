// Regression: the bandwidth/quality badge must survive the healthy-player
// signal (wdClear used to reset Q↓ / ⏸ BW back to ● mid-session).
// Deliberately small: two slots for a few seconds, then exit.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-badge');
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
  await page.waitForTimeout(1200);

  await page.evaluate(() => window.deck.setSettings({ maxConcurrent: 1 }));
  await page.waitForTimeout(400);
  await page.click('#layoutToggle', { force: true });
  await page.waitForSelector('.layout-popup button[data-n="2"]', { timeout: 5000 });
  await page.evaluate(() => document.querySelector('.layout-popup button[data-n="2"]').click());
  await page.waitForFunction(() => document.getElementById('layoutToggle').textContent === '2 streams', { timeout: 5000 });
  await page.selectOption('#slotPicker', '0');
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 25000 });
  await page.selectOption('#slotPicker', '1');
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="1"] iframe', { timeout: 25000 });

  let qSeen = false;
  for (let i = 0; i < 8 && !qSeen; i++) {
    await page.waitForTimeout(1000);
    qSeen = await page.evaluate(() => (document.getElementById('health0') || {}).textContent === 'Q↓');
  }
  check('bandwidth pool tags the background slot (Q↓)', qSeen === true);

  // The player keeps talking (infoDelivery -> wdAlive -> wdClear) every few
  // seconds; the badge must not be reset by that.
  await page.waitForTimeout(14000);
  const after = await page.evaluate(() => ({
    txt: (document.getElementById('health0') || {}).textContent,
    cls: (document.getElementById('health0') || {}).className
  }));
  check('Q↓ badge survives 14s of healthy player signals', after.txt === 'Q↓' && /warn/.test(after.cls), JSON.stringify(after));

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-BADGE-PERSIST: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
