// Visual check of the views pill on the real-profile copy with a real video:
// cursor over slot -> pill visible; idle -> pill hidden.
// Run: node test/exe/probe-realviews.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = process.env.DECK_EXE || path.join(PROJECT, 'dist-avfix', 'win-arm64-unpacked', 'Deck.exe');
const PROFILE = path.join(__dirname, '.tmp-realprofile');
const SHOTS = path.join(PROJECT, 'test', 'output', 'shots-realviews');
try { fs.rmSync(SHOTS, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(SHOTS, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    // Wait for a populated views pill (stats fetch can take a while).
    let pillText = '';
    for (let i = 0; i < 25; i++) {
      await page.waitForTimeout(3000);
      pillText = await page.evaluate(() => {
        const el = document.querySelector('.screen-frame[data-slot="0"] .slot-stats');
        return el && el.classList.contains('show') ? el.textContent : '';
      });
      if (pillText) break;
    }
    console.log('PILL | text=' + JSON.stringify(pillText));
    check('views pill populated on real video', !!pillText, pillText);
    const fr = await page.$('.screen-frame[data-slot="0"]');
    const box = await fr.boundingBox();
    const op = () => page.evaluate(() => {
      const el = document.querySelector('.screen-frame[data-slot="0"] .slot-stats');
      return el ? getComputedStyle(el).opacity : 'missing';
    });
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    await page.waitForTimeout(400);
    const opMove = await op();
    await fr.screenshot({ path: path.join(SHOTS, 'realviews-01-cursor.png') });
    check('pill visible while cursor moves', opMove === '1', 'opacity=' + opMove);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(2200);
    const opIdle = await op();
    await fr.screenshot({ path: path.join(SHOTS, 'realviews-02-idle.png') });
    check('pill hidden when idle', opIdle === '0', 'opacity=' + opIdle);
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
