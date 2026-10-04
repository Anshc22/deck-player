// Focused: slot peak-meter canvas paints for an audible YouTube embed and
// goes flat on mute. Single slot, closes only its own app instance.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-meter');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function greenPixels(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('.screen-frame[data-slot="0"] .slot-meter');
    if (!cv) return { present: false };
    try {
      const ctx = cv.getContext('2d');
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let g = 0;
      for (let i = 0; i < d.length; i += 4) {
        // meter green (#37c871) or hot red (#ff5a36)
        if ((d[i + 1] > 150 && d[i] < 120) || (d[i] > 200 && d[i + 1] < 120)) g++;
      }
      return { present: true, lit: g, w: cv.width, h: cv.height };
    } catch (e) { return { present: true, err: String(e).slice(0, 60) }; }
  });
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(4000);
  const on = await greenPixels(page);
  check('meter canvas paints while the embed is audible', on.present && (on.lit || 0) > 0, JSON.stringify(on));
  // Mute the slot -> meter must go flat (truthful about audibility).
  await page.evaluate(() => window.__deck25 && window.__deck25.run && window.__deck25.run('/mute 1'));
  await page.waitForTimeout(1500);
  const off = await greenPixels(page);
  check('meter goes dark when muted', off.present && (off.lit || 0) === 0, JSON.stringify(off));
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-METER: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
