// Up Next mix check: loads a YouTube video, opens the related sidebar and
// reports how many suggestions come from the same channel vs other channels.
// Usage: node test/qa/qa-upnext.js [videoUrl]
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-upnext'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const URL = process.argv[2] || 'https://www.youtube.com/watch?v=bhKKR5He_Fo';
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: process.env.DECK_EXE ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(1500);
  await page.fill('#urlInput', URL); await page.click('button.load'); await page.waitForTimeout(4000);
  await page.click('#moreBtn'); await page.click('#relatedBtn');
  await page.waitForFunction(() => document.querySelectorAll('#relatedList .rel-item').length > 0, null, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(3000);
  const r = await page.evaluate(() => [...document.querySelectorAll('#relatedList .rel-item')].map(x => x.querySelector('.rel-sub-text').textContent));
  const same = r.filter(t => /Same channel/.test(t)).length;
  const channels = new Set(r.filter(t => !/Same channel/.test(t)).map(t => t.replace(/^Upcoming · /, '')));
  console.log('rows', r.length, '| same channel', same, '| other channels', r.length - same, '(' + channels.size + ' distinct)');
  console.log('order:', r.slice(0, 12).map(t => /Same channel/.test(t) ? 'S' : 'O').join(''));
  await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'upnext.png') }).catch(() => {});
  await app.close(); process.exit(0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
