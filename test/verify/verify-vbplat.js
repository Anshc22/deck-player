// Verify: VOD browser platform dropdown re-runs the search on change.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-vbplat';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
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
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(600);
  await page.click('#vodBrowserBtn', { force: true });
  await page.waitForSelector('#vodBrowser.open', { timeout: 15000 });
  await page.waitForTimeout(500);
  // Change with a query present: must re-run the search (sync "Searching…" paint).
  const rerun = await page.evaluate(() => {
    const q = document.querySelector('#vodBrowser .vb-q');
    const sel = document.querySelector('#vodBrowser .vb-plat');
    const box = document.querySelector('#vodBrowser .vb-results');
    if (!q || !sel || !box) return 'missing-els';
    q.value = 'hutch';
    box.innerHTML = 'MARKER';
    sel.value = 'youtube';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return box.innerHTML;
  });
  check('plat change with query re-runs search', /Searching/.test(rerun), rerun.slice(0, 120));
  await page.waitForTimeout(1000);
  // Change with empty query: must stay a no-op (no crash, no stray search).
  const noop = await page.evaluate(() => {
    const q = document.querySelector('#vodBrowser .vb-q');
    const sel = document.querySelector('#vodBrowser .vb-plat');
    const box = document.querySelector('#vodBrowser .vb-results');
    q.value = '';
    box.innerHTML = 'MARKER2';
    sel.value = 'kick';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return box.innerHTML;
  });
  check('plat change with empty query is a no-op', noop === 'MARKER2', noop.slice(0, 120));
  await app.close().catch(() => {});
  const failed = results.filter(r => !r);
  console.log('\n==== VERIFY-VBPLAT: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
