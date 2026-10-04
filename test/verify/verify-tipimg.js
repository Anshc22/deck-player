const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-tipimg');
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

  // Seed a queue item, then hover it and inspect the bubble.
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#queueAddBtn', { force: true });
  await page.waitForSelector('.queue-item', { timeout: 8000 });
  const attr = await page.evaluate(() => {
    const r = document.querySelector('.queue-item');
    return r ? r.getAttribute('data-tip-img') : null;
  });
  check('queue row carries thumbnail attr', !!attr && /i\.ytimg\.com\/vi\/jNQXAC9IVRw/.test(attr || ''), String(attr).slice(0, 70));
  await page.evaluate(() => {
    const r = document.querySelector('.queue-item');
    if (r) r.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(800);
  const tip = await page.evaluate(() => {
    const el = document.getElementById('deckFloatTip');
    if (!el || !el.classList.contains('show')) return null;
    const img = el.querySelector('img.tip-thumb');
    return { img: img ? img.src.slice(0, 70) : null, text: el.textContent.slice(0, 80) };
  });
  check('tooltip shows video thumbnail + text', !!(tip && tip.img && tip.text), JSON.stringify(tip));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-TIPIMG: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
