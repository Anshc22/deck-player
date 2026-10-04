// Non-automated Google sign-in probe (Playwright marks pages navigator.webdriver,
// which Google rejects on its own). Uses Deck's google-signin module, types a
// throwaway address and prints Google's answer. MODE=raw skips the module.
const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const gs = require(path.join(__dirname, '..', '..', 'main-modules', 'google-signin.js'));
app.setPath('userData', path.join(__dirname, '.profile-' + Date.now()));
const RAW = process.env.MODE !== 'deck';
if (!RAW) gs.install(app);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 520, height: 760, show: !!process.env.SHOW, webPreferences: { sandbox: true, contextIsolation: true } });
  // MODE=deck: start disguised like Deck's old sign-in window; the module must undo it.
  if (!RAW) win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36');
  if (process.env.UA) win.webContents.setUserAgent(process.env.UA);
  await win.loadURL('https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F').catch(() => {});
  await sleep(4000);
  const ev = (js) => win.webContents.executeJavaScript(js).catch(e => 'ERR ' + e.message);
  console.log('UA:', await ev('JSON.stringify([navigator.userAgent, navigator.webdriver, navigator.userAgentData ? navigator.userAgentData.brands.map(b=>b.brand).join(",") : "none"])'));
  await ev('(document.querySelector("#identifierId")||document.querySelector("input[type=email]")).focus()');
  for (const ch of 'deck.signin.probe.' + Date.now() + '@gmail.com') { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(25); }
  await sleep(300);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  await sleep(8000);
  const t = String(await ev('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 260);
  console.log('ANSWER:', t);
  console.log(/may not be secure|Couldn.t sign you in/i.test(t) ? 'RESULT: BLOCKED' : 'RESULT: ACCEPTED');
  app.quit();
});
