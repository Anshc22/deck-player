const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-chatlinks';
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
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // --- Layout chooser popup ---
  await page.click('#layoutToggle', { force: true });
  await page.waitForTimeout(800);
  const pop = await page.evaluate(() => {
    const p = document.querySelector('.layout-popup');
    return p ? Array.from(p.querySelectorAll('button[data-n]')).map(b => b.textContent + (b.classList.contains('on') ? '*' : '')) : null;
  });
  check('layout popup offers 1/2/4/6/9 with current marked', pop && pop.join(',') === '1*,2,4,6,9', JSON.stringify(pop));
  await page.click('.layout-popup button[data-n="4"]', { force: true });
  await page.waitForTimeout(1000);
  const lbl = await page.evaluate(() => document.getElementById('layoutToggle').textContent);
  const frames = await page.evaluate(() => Array.from(document.querySelectorAll('.screen-frame')).filter(f => f.style.display !== 'none').length);
  check('choosing 4 applies 4-slot layout', lbl === '4 streams' && frames >= 4, lbl + ' frames=' + frames);
  await page.click('#layoutToggle', { force: true });
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const gone = await page.evaluate(() => !document.querySelector('.layout-popup'));
  check('escape closes chooser', gone === true);
  // Back to 1 slot for the chat test.
  await page.click('#layoutToggle', { force: true });
  await page.waitForTimeout(600);
  await page.click('.layout-popup button[data-n="1"]', { force: true });
  await page.waitForTimeout(800);

  // --- Chat links: Kick VOD replay usually contains posted URLs ---
  await page.fill('#urlInput', 'https://kick.com/destiny/videos/01a0ca5c-bf18-7d4c-8996-99aa7809106b');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] .nv-main', { timeout: 90000 });
  await page.click('.screen-frame[data-slot="0"] .screen', { force: true });
  let links = 0;
  for (let i = 0; i < 36; i++) {
    await page.waitForTimeout(5000);
    links = await page.evaluate(() => document.querySelectorAll('a.chat-link').length);
    if (links > 0) break;
  }
  check('chat urls render as links', links > 0, 'links=' + links);
  if (links > 0) {
    const href = await page.evaluate(() => document.querySelector('a.chat-link').getAttribute('data-url'));
    check('link carries full https url', /^https?:\/\//.test(href || ''), href);
    // Hover -> preview card (poll: slow sites can take seconds).
    await page.hover('a.chat-link');
    let prev = null;
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(1500);
      // Re-hover: chat re-renders can drop hover state mid-flight.
      await page.hover('a.chat-link').catch(() => {});
      prev = await page.evaluate(() => {
        const el = document.getElementById('linkPreview');
        if (!el || el.style.display === 'none') return null;
        return { title: (el.querySelector('.lp-title') || {}).textContent || null, host: (el.querySelector('.lp-host') || {}).textContent || null, err: (el.querySelector('.lp-error') || {}).textContent || null };
      });
      if (prev && (prev.title || prev.err)) break;
    }
    check('hover shows page preview', !!prev && (!!prev.title || !!prev.err), JSON.stringify(prev));
    // Click -> stays in app (external open is OS-level; assert no in-app nav).
    const before = page.url();
    await page.click('a.chat-link', { force: true });
    await page.waitForTimeout(2000);
    const wins = app.windows().length;
    check('link click does not navigate deck', page.url() === before && wins === 1, 'urlSame=' + (page.url() === before) + ' windows=' + wins);
  }
  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-CHATLINKS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
