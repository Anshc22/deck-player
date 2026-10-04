// No gratuitous refreshes: chats survive avatar bursts; a quickly-closed
// Spotify login does not reload embeds.
// Run: node test/exe/probe-refresh2.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-refresh2-profile');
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
    // Twitch slot => chat iframe exists. Spotify slot => guest embed.
    await page.evaluate(() => {
      try {
        window.__deck25.loadUrlSlot('https://www.twitch.tv/lirik', 0);
        window.__deck25.loadUrlSlot('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQmA', 1);
      } catch (e) {}
    });
    await page.waitForTimeout(12000);
    await page.evaluate(() => {
      window.__rc = { chat: 0, spot: 0 };
      try {
        document.querySelectorAll('#chatBody iframe').forEach((f) => {
          f.addEventListener('load', () => { try { window.__rc.chat++; } catch (e) {} });
        });
      } catch (e) {}
      try {
        document.querySelectorAll('.screen-frame[data-slot="1"] webview, .screen-frame[data-slot="1"] iframe').forEach((f) => {
          f.addEventListener('load', () => { try { window.__rc.spot++; } catch (e) {} });
        });
      } catch (e) {}
    });
    const counts = () => page.evaluate(() => JSON.stringify(window.__rc));
    // Avatar burst: 6 twitch favorites resolve through the proxy.
    await page.evaluate(() => {
      try {
        const d = window.__deck25;
        ['lirik', 'sovietwomble', 'quin69', 'caedrel', 'hutch', 'space'].forEach(l => d.favAdd('https://www.twitch.tv/' + l, 'Twitch · ' + l));
      } catch (e) {}
    });
    await page.waitForTimeout(35000);
    const afterBurst = await counts();
    console.log('BURST | ' + afterBurst);
    check('chats not rebuilt by avatar arrivals', JSON.parse(afterBurst).chat === 0, afterBurst);
    // Spotify login: click the real button (starts dwell timer), close fast.
    const spotGuest = await page.evaluate(() => {
      try {
        const els = document.querySelectorAll('.screen-frame[data-slot="1"] webview, .screen-frame[data-slot="1"] iframe');
        return els.length;
      } catch (e) { return -1; }
    });
    console.log('SPOT-GUEST | embeds=' + spotGuest);
    await page.evaluate(() => { try { document.getElementById('spotifyLoginBtn').click(); } catch (e) {} });
    await page.waitForTimeout(3000);
    try {
      for (const w of app.windows()) {
        try { if (/spotify\.com/i.test(w.url())) await w.close(); } catch (e) {}
      }
    } catch (e) {}
    await page.waitForTimeout(3000);
    const afterSpot = await counts();
    console.log('SPOT | ' + afterSpot);
    const msg = await page.evaluate(() => (document.getElementById('errorLine') || {}).textContent || '');
    check('quick-closed login skips embed reload', JSON.parse(afterSpot).spot === 0, afterSpot + ' :: ' + msg.slice(0, 60));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
