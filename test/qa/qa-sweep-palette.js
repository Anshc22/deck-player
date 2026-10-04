const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-sweep'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
if (process.env.REAL_SETTINGS) fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json'));
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(2500);
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  for (const q of (process.env.QS || 'xqc,adinross,@xqc').split(',')) {
    await page.keyboard.press('Control+k'); await page.waitForTimeout(300);
    await page.fill('#paletteInput', q);
    await page.waitForTimeout(6000);
    const rows = await page.evaluate(() => Array.from(document.querySelectorAll('#paletteList > *')).map(e => (e.classList.contains('pal-sec') ? '## ' : '  ') + e.textContent.slice(0, 90)));
    const cache = await page.evaluate((q) => window.__deck25 && window.__deck25.channelSearch ? window.__deck25.channelSearch(q.replace(/^@/, '')).then(l => l.map(c => c.platform + ':' + c.channel)) : 'n/a', q);
    console.log('=== ' + q + '\n' + rows.join('\n') + '\nCACHE: ' + JSON.stringify(cache));
    await page.screenshot({ path: path.join(PROJECT, 'test/output/sweep/pal-' + q.replace(/\W/g, '_') + '.png') });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  }
  console.log('ERRS', errs.slice(0, 10));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
