// Auto-queue boot gate: only videos published while running may queue.
// Run: node test/exe/probe-autoqueue.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-autoqueue-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const errs = [];
  page.on('pageerror', (e) => { errs.push(String((e && e.message) || e).slice(0, 200)); });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(1500);
    const res = await page.evaluate(() => {
      try {
        localStorage.setItem('deck_autoqueue_uploads', '1');
        const now = Date.now();
        const fresh = [
          { id: 'NEWVID001', title: 'Fresh upload', ts: now - 60000 },
          { id: 'OLDVID002', title: 'Pre-boot upload', ts: now - 2 * 86400000 },
          { id: 'NOTS003xx', title: 'Unknown time' }
        ];
        const added = window.__deck25.autoQueueOnce('https://www.youtube.com/channel/UCxxxx', fresh);
        const rows = document.querySelectorAll('#queueList .queue-item').length;
        const msg = (document.getElementById('errorLine') || {}).textContent || '';
        return { added, rows, msg: msg.slice(0, 60) };
      } catch (e) { return { err: String(e).slice(0, 100) }; }
    });
    console.log('AUTOQ | ' + JSON.stringify(res));
    check('only while-running uploads queue', res.added === 1 && res.rows === 1, JSON.stringify(res));
    // Setting off: nothing queues.
    const res2 = await page.evaluate(() => {
      try {
        localStorage.setItem('deck_autoqueue_uploads', '0');
        const added = window.__deck25.autoQueueOnce('https://www.youtube.com/channel/UCxxxx', [{ id: 'NEW2', title: 'x', ts: Date.now() }]);
        return { added, rows: document.querySelectorAll('#queueList .queue-item').length };
      } catch (e) { return { err: 1 }; }
    });
    check('setting off queues nothing', res2.added === 0 && res2.rows === 1, JSON.stringify(res2));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
