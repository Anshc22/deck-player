// Packaged-build smoke: launches the installed/unpacked Deck.exe with a temp
// profile, waits for boot, screenshots, exits nonzero on crash.
// Usage: node scripts/pkg-smoke.js [path-to-Deck.exe]
'use strict';
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..');
const EXE = process.argv[2] || path.join(PROJECT, 'dist', 'standard', 'win-unpacked', 'Deck-Standard-x64.exe');
const PROFILE = path.join(PROJECT, 'test', 'output', '.tmp-pkgsmoke');
const SHOT = path.join(PROJECT, 'test', 'output', 'pkg-smoke.png');
(async () => {
  if (!fs.existsSync(EXE)) { console.error('missing exe: ' + EXE); process.exit(2); }
  fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], cwd: PROJECT });
  const page = await app.firstWindow();
  await page.waitForSelector('#moreBtn', { timeout: 60000 });
  await page.waitForTimeout(3000);
  const state = await page.evaluate(() => ({ url: location.href, slots: typeof layoutCount !== 'undefined' ? layoutCount : null, deck: !!window.__deck25 }));
  console.log('BOOT | ' + JSON.stringify(state));
  await page.screenshot({ path: SHOT }).catch(() => {});
  console.log('SHOT | ' + SHOT);
  await app.close();
  if (!state.deck) { console.error('FAIL | renderer bridge missing'); process.exit(1); }
  console.log('PKG SMOKE PASSED');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(2); });
