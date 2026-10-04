const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-mixq';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function onPageError(e) {
  const msg = String((e && e.message) || e);
  if (/getLayoutMap/.test(msg)) return;
  pageErrors++;
  console.log('PAGEERROR | ' + msg.slice(0, 200));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', onPageError);
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Queue tools popup.
  const toolsRow = await page.evaluate(() => !!document.querySelector('#queuePanel .q-tools'));
  check('q-tools row removed from flow', toolsRow === false);
  await page.click('#queueToolsBtn', { force: true });
  await page.waitForTimeout(600);
  const pop = await page.evaluate(() => {
    const p = document.querySelector('.queue-tools-pop');
    if (!p || p.style.display === 'none') return null;
    const r = p.getBoundingClientRect();
    return { n: p.querySelectorAll('button, select').length, fixed: getComputedStyle(p).position === 'fixed', w: Math.round(r.width) };
  });
  check('queue tools popup opens with actions', pop && pop.n >= 8 && pop.fixed, JSON.stringify(pop));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const closed = await page.evaluate(() => (document.querySelector('.queue-tools-pop') || { style: {} }).style.display === 'none');
  check('escape closes tools popup', closed === true);

  // Mixer popup: empty state, then loaded row with title.
  await page.click('#mixerToggle', { force: true });
  await page.waitForTimeout(600);
  let mx = await page.evaluate(() => {
    const p = document.getElementById('mixerPanel');
    const cs = getComputedStyle(p);
    return { vis: p.style.display !== 'none', fixed: cs.position === 'fixed', rows: document.querySelectorAll('#mixerList .mix-row').length, txt: (document.getElementById('mixerList') || {}).textContent.slice(0, 60) };
  });
  check('mixer popup opens with empty hint', mx.vis && mx.fixed && mx.rows === 1 && /No loaded/.test(mx.txt), JSON.stringify(mx));
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2500);
  await page.click('#mixerToggle', { force: true });
  await page.waitForTimeout(600);
  mx = await page.evaluate(() => ({
    rows: document.querySelectorAll('#mixerList .mix-row').length,
    label: (document.querySelector('#mixerList .mix-label') || {}).textContent || '',
    title: (document.querySelector('#mixerList .mix-label') || {}).title || '',
    stillOpen: document.getElementById('mixerPanel').style.display !== 'none'
  }));
  check('mixer shows only the loaded slot with title', mx.rows === 1 && /Big Buck Bunny/i.test(mx.label) && mx.stillOpen, JSON.stringify(mx));
  // Outside click (on header, not the event-swallowing iframe) closes.
  await page.mouse.click(80, 40);
  await page.waitForTimeout(500);
  const shut = await page.evaluate(() => document.getElementById('mixerPanel').style.display === 'none');
  check('outside click closes mixer', shut === true);

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-MIXQ: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
