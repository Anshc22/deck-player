const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-fs');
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
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2500);

  // Deck frame fullscreen: chrome must pin visible.
  await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    if (f && f.requestFullscreen) return f.requestFullscreen().catch(() => 'denied');
    return 'no-api';
  });
  await page.waitForTimeout(1500);
  const fs1 = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const fe = document.fullscreenElement;
    const cs = (el) => { try { return getComputedStyle(el).opacity; } catch (e) { return '?'; } };
    return {
      isFs: fe === f,
      pinned: f ? f.classList.contains('fs-pinned') : false,
      labelOp: f ? cs(f.querySelector('.slot-label')) : '?',
      controlsOp: f ? cs(f.querySelector('.slot-controls')) : '?'
    };
  });
  check('frame fullscreen pins chrome visible', fs1.isFs && fs1.pinned && fs1.labelOp === '1' && fs1.controlsOp === '1', JSON.stringify(fs1));
  await page.evaluate(() => { try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {} });
  await page.waitForTimeout(800);
  const fs2 = await page.evaluate(() => ({
    fs: !!document.fullscreenElement,
    pinned: document.querySelectorAll('.fs-pinned').length
  }));
  check('exit clears fullscreen + pins', fs2.fs === false && fs2.pinned === 0, JSON.stringify(fs2));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-FS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
