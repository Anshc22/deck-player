const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-ytlive';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function onPageError(e) {
  const msg = String((e && e.message) || e);
  // Third-party noise from inside YouTube's own embed (Angular DI token),
  // not Deck code — same policy as the Twitch getLayoutMap ignore.
  if (/getLayoutMap|SHEET_CONTROLLER_TOKEN/.test(msg)) { console.log('PAGEERROR-IGNORED (youtube iframe) | ' + msg.slice(0, 120)); return; }
  pageErrors++;
  console.log('PAGEERROR | ' + msg.slice(0, 200));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', onPageError);
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  // Paste a channel URL exactly like the user does.
  await page.fill('#urlInput', 'https://www.youtube.com/@LofiGirl');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  // Wait for the slot live-check + chat rebuild.
  let chat = null;
  for (let i = 0; i < 14; i++) {
    await page.waitForTimeout(5000);
    chat = await page.evaluate(() => ({
      tabs: document.querySelectorAll('#chatTabs .chat-tab').length,
      liveIframe: !!document.querySelector('#chatBody iframe[src*="live_chat"]'),
      vodPanel: !!document.querySelector('#chatBody .vod-chat, #chatBody #vodMerged'),
      placeholder: !!(document.querySelector('#chatBody .chat-placeholder') || {}).textContent
    }));
    if (chat.tabs > 0 && (chat.liveIframe || chat.vodPanel)) break;
  }
  console.log('CHAT: ' + JSON.stringify(chat));
  check('channel slot gets a chat tab (no placeholder)', chat && chat.tabs > 0 && !chat.placeholder, JSON.stringify(chat));
  check('live chat iframe OR replay panel present', chat && (chat.liveIframe || chat.vodPanel), JSON.stringify(chat));
  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-YTLIVE: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
