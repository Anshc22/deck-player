// VOD browser "All channels": videos + VODs from every favorite channel in
// one mixed list — YouTube (uploads + past lives), Twitch (past broadcasts),
// Kick (VODs) — with the same range / sort (newest, most views, longest,
// random) / platform tabs / title filter / pages. Runs once with the Twitch
// Client-ID from the real settings (only deck-settings.json is copied, never
// sign-in tokens) and checks Twitch also works with no Twitch setup.
// Usage: node test/qa/qa-vb-all.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const FAVS = [
  { url: 'https://www.youtube.com/channel/UCupvZG-5ko_eiXAupbDfxWw', label: 'YouTube · CNN' },
  { url: 'https://www.twitch.tv/xqc', label: 'Twitch · xqc' },
  { url: 'https://kick.com/xqc', label: 'Kick · xqc' },
  { url: 'https://www.youtube.com/watch?v=QZzdxnQe3Yw', label: 'A single video (not a channel)' }
];

async function launch(profile, withCreds) {
  fs.rmSync(profile, { recursive: true, force: true }); fs.mkdirSync(profile, { recursive: true });
  if (withCreds) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'Deck', 'deck-settings.json'), 'utf8'));
      if (s.twitchClientId) fs.writeFileSync(path.join(profile, 'deck-settings.json'), JSON.stringify({ twitchClientId: s.twitchClientId, twitchClientSecret: s.twitchClientSecret || '' }));
    } catch (e) {}
  }
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + profile] : ['--user-data-dir=' + profile, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1000);
  await page.evaluate((f) => localStorage.setItem('deck_favorites_v1', JSON.stringify(f)), FAVS);
  await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(1500);
  await page.evaluate(() => document.getElementById('moreBtn').click()); await page.waitForTimeout(200);
  await page.evaluate(() => { const b = [...document.querySelectorAll('#moreMenu button')].find(b => /VOD browser/i.test(b.textContent)); b && b.click(); });
  await page.waitForSelector('#vodBrowser.open');
  return { app, page };
}
const loaded = (page) => page.waitForFunction(() => { const v = window.__deck25.vbVisible(); return v.platform === 'all' && !v.loading && v.items.length > 0; }, null, { timeout: 120000 }).catch(() => {});
const setSel = (page, sel, v) => page.evaluate(({ sel, v }) => { const s = document.querySelector(sel); s.value = v; s.dispatchEvent(new Event('change')); }, { sel, v });
const sortedDesc = (a, k) => a.every((x, i) => i === 0 || (a[i - 1][k] || 0) >= (x[k] || 0));

(async () => {
  // ——— With the Twitch Client-ID ———
  const P1 = path.join(__dirname, '.tmp-vball');
  let { app, page } = await launch(P1, true);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap/.test(e.message)) errs.push(e.message); });
  const chip = await page.evaluate(() => { const b = document.querySelector('#vodBrowser .vb-pick-all'); return b ? b.textContent : null; });
  check('"All channels" chip counts your favorite channels (single videos left out)', chip && /All channels/.test(chip) && /3$/.test(chip.trim()), chip);
  await page.click('#vodBrowser .vb-pick-all');
  await setSel(page, '#vodBrowser .vb-range', '30d'); await setSel(page, '#vodBrowser .vb-sort', 'date');
  await loaded(page); await page.waitForTimeout(1500); await loaded(page);
  let v = await page.evaluate(() => window.__deck25.vbVisible());
  const plats = [...new Set(v.items.map(x => x.plat))];
  check('Mixed list: YouTube + Twitch + Kick videos / VODs together', ['youtube', 'twitch', 'kick'].every(p => plats.indexOf(p) >= 0), JSON.stringify(plats) + ' · ' + v.items.length + ' items');
  check('Each card names its channel with the platform mark', await page.evaluate(() => { const cs = [...document.querySelectorAll('#vodBrowser .vb-card')]; return cs.length > 0 && cs.every(c => c.querySelector('.vb-ch .dk-plat') && c.querySelector('.vb-ch span').textContent.trim()); }));
  check('Range "Last 30 days" applies to every channel', v.items.every(x => !x.ts || x.ts >= Date.now() - 31 * 86400000), v.items.filter(x => x.ts && x.ts < Date.now() - 31 * 86400000).length + ' too old');
  check('Sort "Newest" across channels', sortedDesc(v.items, 'ts'), JSON.stringify(v.items.slice(0, 4).map(x => x.plat + ' ' + new Date(x.ts).toISOString().slice(0, 10))));
  await page.screenshot({ path: path.join(OUT, 'vb-all.png') });
  await setSel(page, '#vodBrowser .vb-sort', 'views'); await loaded(page); await page.waitForTimeout(800);
  v = await page.evaluate(() => window.__deck25.vbVisible());
  check('Sort "Most views" across channels', v.items.length > 3 && sortedDesc(v.items, 'views'), JSON.stringify(v.items.slice(0, 4).map(x => x.plat + ' ' + x.views)));
  await setSel(page, '#vodBrowser .vb-sort', 'duration'); await loaded(page); await page.waitForTimeout(800);
  v = await page.evaluate(() => window.__deck25.vbVisible());
  check('Sort "Longest" across channels', v.items.length > 3 && sortedDesc(v.items, 'dur'), JSON.stringify(v.items.slice(0, 4).map(x => x.plat + ' ' + x.dur)));
  const newestOrder = JSON.stringify(v.items.map(x => x.url));
  await setSel(page, '#vodBrowser .vb-sort', 'random'); await loaded(page); await page.waitForTimeout(800);
  const r1 = await page.evaluate(() => window.__deck25.vbVisible().items.map(x => x.url));
  await page.click('#vodBrowser .vb-shuffle'); await page.waitForTimeout(400);
  const r2 = await page.evaluate(() => window.__deck25.vbVisible().items.map(x => x.url));
  check('Random + Shuffle across channels', JSON.stringify(r1) !== newestOrder && JSON.stringify(r1) !== JSON.stringify(r2) && r1.length === r2.length);
  await setSel(page, '#vodBrowser .vb-sort', 'date');
  // Platform tabs filter the mixed list
  for (const p of ['twitch', 'kick', 'youtube']) {
    await page.evaluate((p) => { const t = [...document.querySelectorAll('#vodBrowser .vb-tab')].find(b => b.textContent.toLowerCase() === p); t && t.click(); }, p);
    await page.waitForTimeout(500);
    v = await page.evaluate(() => window.__deck25.vbVisible());
    check('Tab "' + p + '": only ' + p + ' items', v.items.length > 0 && v.items.every(x => x.plat === p), v.items.length + ' items');
  }
  await page.evaluate(() => { const t = [...document.querySelectorAll('#vodBrowser .vb-tab')].find(b => /Everything/.test(b.textContent)); t && t.click(); });
  // Title filter also matches channel names
  await page.fill('#vodBrowser .vb-filter', 'cnn'); await page.waitForTimeout(700);
  v = await page.evaluate(() => window.__deck25.vbVisible());
  check('Title filter also matches the channel name', v.items.length > 0 && v.items.every(x => /cnn/i.test(x.title + ' ' + x.ch)), v.items.length + ' items');
  await page.fill('#vodBrowser .vb-filter', ''); await page.waitForTimeout(700);
  // Range 7 days
  await setSel(page, '#vodBrowser .vb-range', '7d'); await page.waitForTimeout(700);
  v = await page.evaluate(() => window.__deck25.vbVisible());
  check('Range "Last 7 days"', v.items.length > 0 && v.items.every(x => !x.ts || x.ts >= Date.now() - 7.1 * 86400000), v.items.length + ' items');
  await setSel(page, '#vodBrowser .vb-range', '30d'); await page.waitForTimeout(700);
  // Pages
  const p1 = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-card')].map(c => c.dataset.tipUrl));
  const has2 = await page.evaluate(() => { const b = [...document.querySelectorAll('#vodBrowser .vb-pg')].find(b => b.textContent.trim().replace('+', '') === '2'); if (b) b.click(); return !!b; });
  if (has2) {
    await loaded(page); await page.waitForTimeout(600);
    const p2 = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-card')].map(c => c.dataset.tipUrl));
    check('Page 2 continues the mixed list (no repeats)', p1.length === 24 && p2.length > 0 && p2.every(u => p1.indexOf(u) < 0), p1.length + ' / ' + p2.length);
  } else check('Page 2 continues the mixed list', false, 'no page 2 (only ' + p1.length + ' items)');
  // Live favorites show in the Live now strip
  await page.evaluate(() => { window.__deck25.liveStatus('https://kick.com/xqc', 'on'); });
  await page.evaluate(() => { const b = document.querySelector('#vodBrowser .vb-pick-all'); b.click(); });
  await page.waitForFunction(() => window.__deck25.vbLive().shown, null, { timeout: 15000 }).catch(() => {});
  const lv = await page.evaluate(() => window.__deck25.vbLive());
  check('Live now strip: favorites that are live', lv.shown && lv.items.some(x => x.url === 'https://kick.com/xqc'), JSON.stringify(lv.items));
  // A card's channel opens that channel
  await loaded(page);
  await page.evaluate(() => { const c = [...document.querySelectorAll('#vodBrowser .vb-card .vb-ch')].find(x => x.querySelector('.dk-plat-kick')); c && c.click(); });
  await page.waitForTimeout(1500);
  check('Clicking a card’s channel opens that channel', await page.evaluate(() => window.__deck25.vbVisible().platform) === 'kick');
  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await app.close(); fs.rmSync(P1, { recursive: true, force: true });

  // ——— No Twitch setup: Twitch VODs still come in ———
  const P2 = path.join(__dirname, '.tmp-vball-fresh');
  ({ app, page } = await launch(P2, false));
  await page.click('#vodBrowser .vb-pick-all');
  await setSel(page, '#vodBrowser .vb-range', '30d');
  await loaded(page); await page.waitForTimeout(1500); await loaded(page);
  v = await page.evaluate(() => window.__deck25.vbVisible());
  const tw = v.items.filter(x => x.plat === 'twitch');
  check('No Twitch Client-ID: Twitch VODs still listed (with length, views, date)', tw.length > 0 && tw.every(x => x.dur > 0 && x.ts > 0 && x.views != null), tw.length + ' Twitch items');
  await app.close(); fs.rmSync(P2, { recursive: true, force: true });

  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
