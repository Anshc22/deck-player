const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-twapi';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => {
    const msg = String((e && e.message) || e);
    // Twitch's own embed iframe calls keyboard APIs blocked by permissions
    // policy — third-party noise, not Deck code.
    if (/getLayoutMap/.test(msg)) { console.log('PAGEERROR-IGNORED (twitch iframe) | ' + msg.slice(0, 120)); return; }
    pageErrors++;
    console.log('PAGEERROR | ' + msg.slice(0, 200));
  });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.fill('#urlInput', 'https://www.twitch.tv/shroud');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForFunction(() => {
    const frame = document.querySelector('#chatBody iframe');
    return !!(frame && frame.src.includes('/embed/shroud/chat'));
  }, undefined, { timeout: 20000 });
  const liveChatRoute = await page.evaluate(() => {
    const frame = document.querySelector('#chatBody iframe');
    return { src: frame ? frame.src : '', vodReplay: !!document.querySelector('#chatBody .vod-chat') };
  });
  check('Twitch live chat uses the live embed route', /\/embed\/shroud\/chat/.test(liveChatRoute.src) && !liveChatRoute.vodReplay, JSON.stringify(liveChatRoute));
  // No Client-ID: forces the Embed-API path (native HLS cannot resolve).
  await page.fill('#urlInput', 'https://www.twitch.tv/videos/2881171241');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] .twapi-wrap', { timeout: 30000 });
  check('embed-api container built (no native without CID)', true);
  let st = null;
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(5000);
    st = await page.evaluate(() => ({
      ready: !!(document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap') || {})._twReady,
      apiIframe: !!document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap iframe'),
      status: (document.querySelector('.vod-chat-status') || {}).textContent || 'NONE',
      pos: (() => {
        try {
          const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap');
          return (c && c._twPlayer && c._twReady) ? Math.round(c._twPlayer.getCurrentTime()) : null;
        } catch (e) { return 'ERR'; }
      })()
    }));
    if (st.ready && st.pos != null && st.pos > 0) break;
  }
  console.log('STATE: ' + JSON.stringify(st));
  check('api player ready with advancing position', !!(st && st.ready && st.pos > 0), JSON.stringify(st));
  check('status names the real blocker (Client-ID)', st && /Client-ID/.test(st.status), st && st.status);
  // Mute through the API player: no crash, player reports muted.
  await page.evaluate(() => { const f = document.querySelector('.screen-frame[data-slot="0"]'); });
  await page.keyboard.press('m');
  await page.waitForTimeout(2000);
  const muted = await page.evaluate(() => {
    try { return document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap')._twPlayer.getMuted(); }
    catch (e) { return 'ERR'; }
  });
  check('mute flows through api player without reload', muted === true, 'getMuted=' + muted);
  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-TWAPI: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
