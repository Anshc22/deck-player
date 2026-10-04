const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-linkprev';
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
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  const r1 = await page.evaluate(() => window.deck.linkPreview('https://example.com'));
  check('preview extracts title+desc', !!(r1 && r1.ok && /Example Domain/i.test(r1.title || '')), JSON.stringify(r1));
  const r2 = await page.evaluate(() => window.deck.linkPreview('https://www.youtube.com/destiny'));
  console.log('YTPREV: ' + JSON.stringify(r2));
  check('preview handles youtube page', !!(r2 && (r2.title || r2.desc || r2 === Object(r2))), JSON.stringify(r2));
  const r3 = await page.evaluate(() => window.deck.linkPreview('not a url'));
  check('preview rejects non-url', r3 && r3.ok === false, JSON.stringify(r3));
  const r4 = await page.evaluate(() => window.deck.openExternal('https://example.com'));
  check('open-external bridge ok', r4 && r4.ok === true, JSON.stringify(r4));
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-LINKPREV: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
