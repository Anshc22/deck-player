const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-relmix');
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
  await page.waitForTimeout(3000);
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(400);
  await page.click('#relatedBtn', { force: true });
  // Wait for all sources (channel feed, watch scrape, title search).
  let rel = null;
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(4000);
    rel = await page.evaluate(() => ({
      n: document.querySelectorAll('#relatedList .rel-item').length,
      subs: Array.from(document.querySelectorAll('#relatedList .rel-sub')).map(s => s.textContent).join(' || ').slice(0, 500),
      info: (document.getElementById('relatedList') || {}).textContent || ''
    }));
    if (rel.n >= 6) break;
  }
  console.log('REL | n=' + rel.n + ' subs=' + rel.subs.slice(0, 400));
  check('related panel fills 6+ mixed rows', rel.n >= 6, 'n=' + rel.n);
  if (rel.n > 0) {
    await page.hover('#relatedList .rel-item:first-child');
    await page.waitForTimeout(250);
    const preview = await page.evaluate(() => {
      const row = document.querySelector('#relatedList .rel-item');
      const title = row && row.querySelector('.rel-title-text');
      return {
        count: document.querySelectorAll('.rel-preview').length,
        duplicateTooltip: !!(row && row.hasAttribute('data-tip-img')),
        expected: !!(row && (row.querySelector('img') || (title && title.textContent.length > 24)))
      };
    });
    check('Up Next hover shows one non-duplicated preview', preview.count === (preview.expected ? 1 : 0) && !preview.duplicateTooltip, JSON.stringify(preview));
  }
  const kinds = await page.evaluate(() => ({
    same: (document.getElementById('relatedList').textContent.match(/Same channel/g) || []).length,
    lib: (document.getElementById('relatedList').textContent.match(/From your library/g) || []).length,
    other: document.querySelectorAll('#relatedList .rel-item').length
  }));
  console.log('KINDS | ' + JSON.stringify(kinds));
  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-RELMIX: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
