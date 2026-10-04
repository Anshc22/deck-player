const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-oauth');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Empty creds → guided errors, no browser opened.
  const sp0 = await page.evaluate(() => window.deck.startSpotifyOAuth());
  check('spotify empty id → settings guidance', !!(sp0 && sp0.ok === false && /Settings/i.test(sp0.error || '')), JSON.stringify(sp0).slice(0, 110));
  const tw0 = await page.evaluate(() => window.deck.startTwitchOAuth());
  check('twitch empty id → settings guidance', !!(tw0 && tw0.ok === false && /Settings|Client-ID/i.test((tw0 && (tw0.error || tw0.message)) || '')), JSON.stringify(tw0).slice(0, 110));
  const yt0 = await page.evaluate(() => window.deck.startYouTubeOAuth());
  check('youtube empty id → settings guidance', !!(yt0 && yt0.ok === false && /Settings|Client-ID/i.test((yt0 && (yt0.error || yt0.message)) || '')), JSON.stringify(yt0).slice(0, 110));

  // Malformed Spotify ID (the user's exact failure) → format error, no browser.
  await page.evaluate(() => window.deck.setSettings({ spotifyClientId: 'q29r53byelohwxyz' }));
  await page.waitForTimeout(400);
  const spBad = await page.evaluate(() => window.deck.startSpotifyOAuth());
  check('spotify malformed id → hex-format guidance', !!(spBad && spBad.ok === false && /hex/i.test(spBad.error || '')), JSON.stringify(spBad).slice(0, 130));
  await page.evaluate(() => window.deck.setSettings({ spotifyClientId: '' }));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-OAUTH: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
