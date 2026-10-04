// Checks: view counts / live viewers across the app — Up Next rows, hover
// cards, LIVE badges on favorite chips, the live dashboard.
// Usage: node test/qa/qa-views.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-views'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const VID = 'QZzdxnQe3Yw';
const LIVE_CH = 'https://www.youtube.com/@LofiGirl';   // live around the clock
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  // Seed: a live channel favorite (checked at startup)
  const launch = () => electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const app = await launch();
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle');
  await page.evaluate((u) => { localStorage.setItem('deck_favorites_v1', JSON.stringify([{ url: u, label: 'YouTube · Lofi Girl' }])); }, LIVE_CH);
  await page.reload(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);

  // 1. Up Next rows carry views
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=' + VID); await page.click('button.load'); await page.waitForTimeout(4000);
  await page.click('#moreBtn'); await page.click('#relatedBtn');
  await page.waitForFunction(() => document.querySelectorAll('#relatedList .rel-item').length > 5, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const subs = await page.evaluate(() => [...document.querySelectorAll('#relatedList .rel-item .rel-sub-text')].map(x => x.textContent));
  const withViews = subs.filter(t => /\d(\.\d)?[KMB]? (views|watching)$/.test(t));
  check('Up Next rows show views (most rows)', subs.length >= 10 && withViews.length >= subs.length * 0.6, withViews.length + '/' + subs.length + ' e.g. ' + JSON.stringify(withViews.slice(0, 3)));

  // 2. Hover card of the playing video shows views
  await page.keyboard.press('Escape').catch(() => {});
  const chip = page.locator('#chips .chip[data-url*="' + VID + '"]');
  await page.mouse.move(5, 5); await chip.hover();
  await page.waitForFunction(() => / views/.test((document.getElementById('deckFloatTip') || {}).textContent || ''), null, { timeout: 30000 }).catch(() => {});
  const tip = await page.evaluate(() => [...document.querySelectorAll('#deckFloatTip .mt-line')].map(x => x.textContent));
  check('Hover card shows the view count', tip.some(l => /· \d+(\.\d)?[KMB]? views/.test(l)), JSON.stringify(tip));
  await page.mouse.move(5, 5);

  // 3. Live channel favorite: viewers inside the LIVE badge, and in the live dashboard
  await page.waitForFunction(() => !!document.querySelector('#favChips .chip .fav-viewers'), null, { timeout: 90000 }).catch(() => {});
  const badge = await page.evaluate(() => { const c = document.querySelector('#favChips .chip'); const b = c && c.querySelector('.live-badge'), v = c && c.querySelector('.fav-viewers'); return c ? (b ? b.textContent : '') + ' | ' + (v ? v.textContent : '') : null; });
  check('Live favorite chip: LIVE + compact viewers', /^LIVE \| \d+(\.\d)?[KM]? 👁$/.test(badge || ''), badge);
  await page.screenshot({ path: path.join(OUT, 'views-chip.png') }).catch(() => {});
  await page.mouse.move(5, 5);
  await page.locator('#favChips .chip').first().hover(); await page.waitForTimeout(700);
  const ctip = await page.evaluate(() => document.getElementById('deckFloatTip').textContent);
  check('Live channel card: exact viewers', /● LIVE · [\d,]+ watching/.test(ctip), ctip.slice(0, 160));
  await page.mouse.move(5, 5);
  await page.click('#moreBtn'); await page.click('#liveDashBtn'); await page.waitForTimeout(1500);
  const dash = await page.evaluate(() => [...document.querySelectorAll('#dashItems .dash-viewers')].map(x => x.textContent));
  check('Live dashboard: compact viewers', dash.some(t => /^\d+(\.\d)?[KM]? watching$/.test(t)), JSON.stringify(dash));

  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
