// Verify: slot engages on video press; Deck fullscreen works on FIRST click.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-fs1';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const YT1 = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const YT2 = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const results = [];
function check(name, ok, detail) {
  results.push(!!ok);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + String(detail).slice(0, 200) : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.evaluate(([a, b]) => { window.__deck25.run('/layout 2'); window.__deck25.loadSlot(a, 0); window.__deck25.loadSlot(b, 1); }, [YT1, YT2]);
  await page.waitForFunction(() => document.querySelectorAll('.screen-frame iframe').length >= 2, null, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2000);

  // 1. Engage slot 2 with a real video press.
  const box0 = await page.locator('.screen-frame[data-slot="0"]').boundingBox();
  await page.mouse.click(box0.x + 4, box0.y + 4);
  await page.waitForTimeout(500);
  const box1 = await page.locator('.screen-frame[data-slot="1"] .screen').boundingBox();
  await page.mouse.click(box1.x + box1.width / 2, box1.y + box1.height / 2);
  await page.waitForTimeout(800);
  const active = await page.evaluate(() => window.__deckUX.activeSlot());
  check('video press engages slot', active === 1, 'active=' + active);

  // 2. FIRST click on Deck fullscreen must take effect on the engaged slot.
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(500);
  await page.click('#fullscreenSlotBtn', { force: true });
  await page.waitForTimeout(1500);
  const fs = await page.evaluate(() => {
    const fe = document.fullscreenElement;
    return fe ? (fe.getAttribute ? fe.getAttribute('data-slot') : fe.tagName) : 'none';
  });
  check('first fullscreen click takes effect on engaged slot', fs === '1', 'slot=' + fs);
  const err = await page.evaluate(() => document.getElementById('errorLine').textContent);
  check('no error shown', !/empty|blocked|failed/i.test(err), err.slice(0, 100));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  const fsGone = await page.evaluate(() => !document.fullscreenElement);
  check('esc exits fullscreen', fsGone);

  await app.close().catch(() => {});
  const failed = results.filter(r => !r);
  console.log('\n==== VERIFY-ENGAGE-FS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
