// Checks: Settings → Connect Spotify explains a wrong Client ID inside the
// dialog, uses the ID as typed (no separate Save), and opens the Spotify
// sign-in with that ID + the fixed loopback redirect. The browser is not
// opened: shell.openExternal is stubbed in main and the URL recorded.
// Usage: node test/qa/qa-spotify-connect.js   (DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-spconnect'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const GOOD = '0123456789abcdef0123456789abcdef';
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async (u) => { global.__opened.push(String(u)); }; });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(1200);
  await page.click('#settingsBtn'); await page.waitForTimeout(500);
  const status = () => page.evaluate(() => { const s = document.getElementById('spOAuthStatus'); return { text: s.textContent, color: s.style.color, visible: !!s.offsetParent }; });
  // 1. A Twitch-style ID (30 lowercase alnum) is caught with a clear message in the dialog
  await page.fill('#setSpotifyId', 'abcdefghijklmnopqrstuvwxyz0123');
  await page.locator('#btnSpConnect').scrollIntoViewIfNeeded(); await page.click('#btnSpConnect'); await page.waitForTimeout(500);
  let st = await status();
  check('Wrong ID: message shown next to the button (inside Settings)', st.visible && /not a Spotify Client ID.*Twitch/.test(st.text), JSON.stringify(st));
  check('Wrong ID: no browser sign-in opened', (await app.evaluate(() => global.__opened.length)) === 0);
  // 2. Typing shows the problem live; a valid ID clears it
  await page.fill('#setSpotifyId', 'xyz'); await page.dispatchEvent('#setSpotifyId', 'input');
  st = await status();
  check('Typing a bad ID flags it live', /does not look like a Spotify Client ID/.test(st.text), st.text);
  await page.fill('#setSpotifyId', GOOD); await page.dispatchEvent('#setSpotifyId', 'input');
  st = await status();
  check('Typing a valid ID clears the warning', !st.text, st.text);
  // 3. Connect with the typed (unsaved) ID → saved + sign-in URL uses it
  await page.click('#btnSpConnect'); await page.waitForTimeout(1200);
  const opened = await app.evaluate(() => global.__opened.slice());
  const u = opened[0] ? new URL(opened[0]) : null;
  check('Connect opens Spotify sign-in with the typed ID', u && u.hostname === 'accounts.spotify.com' && u.searchParams.get('client_id') === GOOD, opened[0]);
  check('Redirect is the fixed loopback address', u && /^http:\/\/127\.0\.0\.1:\d+\/oauth\/spotify\/callback$/.test(u.searchParams.get('redirect_uri') || ''), u && u.searchParams.get('redirect_uri'));
  st = await status();
  check('Dialog says the browser opened', /Browser opened/.test(st.text), st.text);
  const saved = await page.evaluate(() => window.deck.getSettings().then(s => s.spotifyClientId));
  check('Typed ID was saved without pressing Save', saved === GOOD, saved);
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
