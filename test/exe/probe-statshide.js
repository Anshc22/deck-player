// Verifies .slot-stats (views pill) follows motion-reveal chrome:
// hidden idle, visible on cursor move, hidden again after idle timeout.
// Run: node test/exe/probe-statshide.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-statshide-profile');
for (const d of [PROFILE]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} fs.mkdirSync(d, { recursive: true }); }
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(1500);
    // Fake a populated views pill on slot 0 (same DOM deckSlotStatsPaint makes).
    await page.evaluate(() => {
      const fr = document.querySelector('.screen-frame[data-slot="0"]');
      let el = fr.querySelector('.slot-stats');
      if (!el) { el = document.createElement('span'); el.className = 'slot-stats'; fr.appendChild(el); }
      el.textContent = '24.8K views';
      el.classList.add('show');
    });
    const op = () => page.evaluate(() => {
      const el = document.querySelector('.screen-frame[data-slot="0"] .slot-stats');
      return el ? getComputedStyle(el).opacity : 'missing';
    });
    check('pill hidden when idle', (await op()) === '0', 'opacity=' + await op());
    const fr = await page.$('.screen-frame[data-slot="0"]');
    const box = await fr.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    check('pill visible while cursor moves', (await op()) === '1', 'opacity=' + await op());
    await page.waitForTimeout(1800);
    check('pill hides again after idle', (await op()) === '0', 'opacity=' + await op());
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
