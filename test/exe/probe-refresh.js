// What reloads slot video/chat iframes when windows open/close/resize?
// Counts iframe 'load' events per slot + chat body across actions.
// Run: node test/exe/probe-refresh.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-refresh-profile');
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
    await page.evaluate(() => {
      try {
        window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=jNQXAC9IVRw', 0);
        window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=jNQXAC9IVRw', 1);
      } catch (e) {}
    });
    await page.waitForTimeout(10000);
    // Arm load counters AFTER initial loads settle.
    await page.evaluate(() => {
      window.__loadCounts = { slot: {}, chat: 0 };
      document.querySelectorAll('.screen-frame iframe').forEach((f) => {
        const sl = (f.closest('.screen-frame') || {}).dataset?.slot;
        f.addEventListener('load', () => { try { window.__loadCounts.slot[sl] = (window.__loadCounts.slot[sl] || 0) + 1; } catch (e) {} });
      });
      const cb = document.getElementById('chatBody');
      if (cb) cb.querySelectorAll('iframe').forEach((f) => {
        f.addEventListener('load', () => { try { window.__loadCounts.chat++; } catch (e) {} });
      });
    });
    const counts = () => page.evaluate(() => JSON.stringify(window.__loadCounts));
    console.log('BASE | ' + await counts());
    // A. Panel open + close (blur/focus cycle included).
    await page.evaluate(() => { try { window.__deck25.openPanel('vod', {}); } catch (e) {} });
    await page.waitForTimeout(4000);
    await page.evaluate(() => { try { window.deck.closePanelWindow('vod'); } catch (e) {} });
    await page.waitForTimeout(3000);
    console.log('AFTER-PANEL | ' + await counts());
    // B. Window resize + restore (same renderer path as display move).
    const b0 = await page.evaluate(() => ({ w: window.outerWidth, h: window.outerHeight }));
    await page.evaluate(() => { try { window.deck.setWindowBounds({ width: 1100, height: 750 }); } catch (e) {} });
    await page.waitForTimeout(3000);
    await page.evaluate(([w, h]) => { try { window.deck.setWindowBounds({ width: w, height: h }); } catch (e) {} }, [b0.w, b0.h]);
    await page.waitForTimeout(3000);
    console.log('AFTER-RESIZE | ' + await counts());
    // C. Spotify login window open + close (no credentials entered).
    await page.evaluate(() => { try { window.deck.openSpotifyLogin(); } catch (e) {} });
    await page.waitForTimeout(5000);
    let spotClosed = false;
    try {
      for (const w of app.windows()) {
        try {
          const u = w.url();
          if (/spotify\.com/i.test(u)) { await w.close(); spotClosed = true; }
        } catch (e) {}
      }
    } catch (e) {}
    await page.waitForTimeout(3000);
    console.log('SPOT-CLOSED | ' + spotClosed + ' | ' + await counts());
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
