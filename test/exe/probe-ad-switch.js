// Ad banner must survive switching streams (same slot or another slot).
// Method: load a live Twitch favorite, inject an ad AT THE EXACT SEAM the
// production watcher reports through (frame dataset flags read by the main
// ad poll), confirm the favorite badge, then switch the slot to another
// stream and confirm the banner persists + background tracking enrolls.
// Run: node test/exe/probe-ad-switch.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-adswitch-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const EXE = process.env.DECK_EXE || path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DEV = EXE.endsWith('electron.exe');
const ARGS = DEV ? [PROJECT, '--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE];
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

const TW = 'https://www.twitch.tv/lirik';
const OTHER = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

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
    await page.evaluate((u) => {
      try {
        window.__deck25.favAdd(u, 'Twitch · lirik');
        window.__deck25.liveStatus(u, 'on');
        window.__deck25.loadUrlSlot(u, 0);
      } catch (e) {}
    }, TW);
    // Wait for the Twitch player frame.
    let pframe = null;
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(1000);
      try {
        const frs = page.frames();
        pframe = frs.find(f => /player\.twitch\.tv/.test(f.url()));
        if (pframe) break;
      } catch (e) {}
    }
    check('twitch player frame loads', !!pframe, pframe ? pframe.url().slice(0, 80) : 'no frame');
    if (!pframe) throw new Error('no player frame');
    // Inject a sustained ad at the reporting seam (freeze the in-frame
    // watcher first so it cannot clear the flags mid-test).
    for (let i = 0; i < 6; i++) {
      try {
        await pframe.evaluate(() => {
          try { clearInterval(window.__deckAdWatch); window.__deckAdWatch = 0; } catch (e) {}
          document.documentElement.dataset.deckAd = '1';
          window.__deckAdSince = window.__deckAdSince || Date.now();
        });
      } catch (e) {}
      await page.waitForTimeout(500);
    }
    const chipBadge = () => page.evaluate((u) => {
      try {
        const chip = Array.from(document.querySelectorAll('#favChips .chip'))
          .find(c => c.dataset && c.dataset.url === u);
        const b = chip ? chip.querySelector('.ad-badge') : null;
        return b ? { text: b.textContent, shown: b.style.display !== 'none' } : null;
      } catch (e) { return { err: 1 }; }
    }, TW);
    let badge = null;
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(1000);
      badge = await chipBadge();
      if (badge && badge.shown) break;
      // Live checks can flip status to 'unk' (no Client-ID here); the badge
      // gate needs 'on' — keep it pinned for the test.
      try { await page.evaluate((u) => { window.__deck25.liveStatus(u, 'on'); }, TW); } catch (e) {}
    }
    check('favorite shows AD banner during ad', !!(badge && badge.shown), JSON.stringify(badge));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'ad-02-badge-on.png') });
    // SWITCH the same slot to another stream.
    await page.evaluate((u) => { try { window.__deck25.loadUrlSlot(u, 0); } catch (e) {} }, OTHER);
    // Old code cleared the banner within one 2s tick; wait several ticks.
    // Keep live status pinned (live checks flip it without a Client-ID).
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(1000);
      try { await page.evaluate((u) => { window.__deck25.liveStatus(u, 'on'); }, TW); } catch (e) {}
    }
    const after = await chipBadge();
    check('banner persists after switching slot', !!(after && after.shown), JSON.stringify(after));
    const bg = await page.evaluate(() => { try { return window.__deck25.adBgTrack(); } catch (e) { return {}; } });
    check('channel enrolled in background tracking', !!(bg && bg[TW]), JSON.stringify(Object.keys(bg || {})));
    try {
      const reel = await page.$('#favChips');
      if (reel) await reel.screenshot({ path: path.join(PROJECT, 'test', 'output', 'ad-03-after-switch.png') });
    } catch (e) {}
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
