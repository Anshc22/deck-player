const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-sweepviews'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json'));
const SH = path.join(PROJECT, 'test/output/sweep/views'); fs.mkdirSync(SH, { recursive: true });
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1500, height: 920 }); await page.waitForTimeout(2500);
  const errs = []; page.on('pageerror', e => errs.push(String(e.stack).split('\n').slice(0, 3).join(' <- ')));
  const shot = async (n) => { await page.screenshot({ path: path.join(SH, n + '.png') }); };
  const ev = (f, a) => page.evaluate(f, a);
  await shot('01-empty');
  await ev(() => window.__deck25.qaLayout(4));
  const urls = ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://kick.com/xqc', 'https://www.twitch.tv/videos/' + (process.env.TWVOD || '2580000000'), 'https://www.youtube.com/watch?v=jNQXAC9IVRw'];
  for (let i = 0; i < urls.length; i++) { await ev(([u, i]) => window.__deck25.qaLoad(u, i), [urls[i], i]); await page.waitForTimeout(1200); }
  await page.waitForTimeout(15000);
  await shot('02-grid4');
  // hover a slot to show chrome
  const b = await ev(() => { const r = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect(); return { x: r.left + 6, y: r.top + 6 }; });
  await page.mouse.move(b.x, b.y); await page.waitForTimeout(600); await shot('03-slot-chrome');
  await ev(() => document.getElementById('mixerToggle') && document.getElementById('mixerToggle').click()); await page.waitForTimeout(800); await shot('04-mixer');
  await ev(() => document.getElementById('mixerToggle') && document.getElementById('mixerToggle').click());
  await ev(() => { const m = document.getElementById('moreToggle') || document.querySelector('[id*=more][id*=oggle]'); if (m) m.click(); }); await page.waitForTimeout(600); await shot('05-more');
  await page.keyboard.press('Escape'); await ev(() => { const m = document.getElementById('moreMenu'); if (m) m.classList.remove('open'); });
  await ev(() => document.getElementById('settingsBtn').click()); await page.waitForTimeout(800); await shot('06-settings');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await ev(() => document.body.classList.remove('queue-hidden')); await page.waitForTimeout(500); await shot('07-queue');
  for (const [w, h] of [[1100, 760], [800, 700]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(1200); await shot('08-size-' + w); }
  await page.setViewportSize({ width: 1500, height: 920 });
  await ev(() => window.__deck25.qaLayout(9)); await page.waitForTimeout(1500); await shot('09-grid9');
  console.log('errs', errs.slice(0, 8));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
