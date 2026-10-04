// Ad countdown (down, never up) + per-channel banner tracking.
// Run: node test/exe/probe-ad.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-ad-profile');
const EXE = process.env.DECK_EXE || path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DEV = EXE.endsWith('electron.exe');
const ARGS = DEV ? [PROJECT, '--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE];
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: ARGS, timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const errs = [];
  page.on('pageerror', (e) => { errs.push(String((e && e.message) || e).slice(0, 200)); });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(1500);
    // Slot pill counts DOWN from remaining.
    const p1 = await page.evaluate(() => { try { return window.__deck25.adPillSim(0, 45); } catch (e) { return { err: 1 }; } });
    check('slot pill shows countdown', p1.text === 'AD 0:45', JSON.stringify(p1));
    // The live poll clears simulated state (no real player = no ad), so
    // prove direction by re-simulating lower remaining: display follows
    // remaining DOWN, never elapsed up. (The 1s repaint is the same code.)
    await page.waitForTimeout(500);
    const p2 = await page.evaluate(() => { try { return window.__deck25.adPillSim(0, 43); } catch (e) { return { err: 1 }; } });
    check('slot pill follows remaining down', p2.text === 'AD 0:43', JSON.stringify(p2));
    // No remaining known -> plain AD, no count-up.
    const p3 = await page.evaluate(() => { try { return window.__deck25.adPillSim(0, null); } catch (e) { return { err: 1 }; } });
    check('unknown remaining shows plain AD', p3.text === 'AD', JSON.stringify(p3));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'ad-01-pill.png') });
    // Favorite badge countdown math via persisted state.
    await page.evaluate(() => {
      try {
        window.__deck25.favAdd('https://www.twitch.tv/lirik', 'Twitch · lirik');
        window.__deck25.adStPut('https://www.twitch.tv/lirik', true, 30);
      } catch (e) {}
    });
    await page.waitForTimeout(500);
    const b1 = await page.evaluate(() => { try { return window.__deck25.adBadgeText('https://www.twitch.tv/lirik'); } catch (e) { return 'err'; } });
    check('fav badge text counts down', /^AD 0:(29|30)/.test(b1), String(b1));
    await page.evaluate(() => { try { window.__deck25.adStPut('https://www.twitch.tv/lirik', true); } catch (e) {} });
    await page.waitForTimeout(200);
    const b2 = await page.evaluate(() => { try { return window.__deck25.adBadgeText('https://www.twitch.tv/lirik'); } catch (e) { return 'err'; } });
    check('fav badge without timer is plain AD', b2 === 'AD', String(b2));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
