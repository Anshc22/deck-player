// Right-click in the MIDDLE of a playing slot (inside the embedded player)
// must open Deck's slot menu.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-ctxin'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) pass++; else fail++; console.log((c ? 'PASS' : 'FAIL') + ' | ' + n + (c ? '' : ' | ' + (d || ''))); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1400, height: 900 }); await page.waitForTimeout(2500);
  const urls = (process.env.URLS || 'https://www.youtube.com/watch?v=jfKfPfyJRdk,https://www.twitch.tv/videos/2891086107,https://kick.com/xqc').split(',');
  await page.evaluate(() => window.__deck25.qaLayout(1));
  for (const u of urls) {
    await page.evaluate((u) => window.__deck25.qaLoad(u, 0), u);
    await page.waitForTimeout(9000);
    const pt = await page.evaluate(() => { const f = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect(); const x = f.left + f.width / 2, y = f.top + f.height * 0.4; return { x, y, el: document.elementFromPoint(x, y).tagName }; });
    await page.mouse.click(pt.x, pt.y, { button: 'right' });
    await page.waitForTimeout(1200);
    const m = await page.evaluate(() => { const m = document.querySelector('.deck-ctx-menu'); return m ? { items: [...m.querySelectorAll('.ctx-item span, .ctx-head')].map(x => x.textContent).slice(0, 4) } : null; });
    check('Right-click inside ' + u.split('/')[2] + ' slot (' + pt.el + ') opens the slot menu', !!m && m.items.some(t => /slot 1|Reload/i.test(t)), JSON.stringify(m));
    await page.keyboard.press('Escape'); await page.mouse.click(5, 5); await page.waitForTimeout(400);
  }
  console.log('==== ' + pass + '/' + (pass + fail) + ' passed ====');
  await app.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
