const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-shotloc');
const SHOTDIR = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\deck-shots';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
if (fs.existsSync(SHOTDIR)) fs.rmSync(SHOTDIR, { recursive: true, force: true });
fs.mkdirSync(SHOTDIR, { recursive: true });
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

  // Point media saves at a custom folder (no native dialog needed).
  await page.evaluate((dir) => window.deck.setSettings({ mediaSaveDir: dir }), SHOTDIR);
  await page.waitForTimeout(500);
  const dir = await page.evaluate(() => window.deck.getSettings().then(s => s.mediaSaveDir));
  check('custom save folder sticks', dir === SHOTDIR, dir);

  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(5000);
  // Screenshot via the real More-menu button.
  const probe = await page.evaluate(async () => {
    const box = document.querySelector('.screen-frame[data-slot="0"] .screen');
    const r = box ? box.getBoundingClientRect() : null;
    let res = null;
    try { res = await window.deck.captureSlot(r ? { x: r.left, y: r.top, width: r.width, height: r.height } : {}); }
    catch (e) { res = { threw: String(e && e.message) }; }
    return { rect: r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null, res: res ? { ok: res.ok, error: res.error, len: res.dataUrl ? res.dataUrl.length : 0 } : null };
  });
  console.log('PROBE | ' + JSON.stringify(probe));
  await page.evaluate(() => document.getElementById('screenshotBtn').click());
  await page.waitForTimeout(5000);
  const errLine = await page.evaluate(() => document.getElementById('errorLine').textContent);
  console.log('SHOTMSG | ' + errLine.slice(0, 160));
  const files = fs.readdirSync(SHOTDIR).filter(f => f.endsWith('.png'));
  check('screenshot lands in the custom folder', files.length >= 1, JSON.stringify(files).slice(0, 120));
  if (files.length) {
    const st = fs.statSync(path.join(SHOTDIR, files[0]));
    check('screenshot non-trivial size', st.size > 5000, st.size + ' bytes');
  }

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-SHOTLOC: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
