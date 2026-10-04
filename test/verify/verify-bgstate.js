// Regression: an EXTERNAL window opening on top of Deck (e.g. the Spotify
// desktop app) must NOT pause playback. Only a real minimize/hide may.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-bgstate');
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
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 180)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Force the aggressive mode so any false "backgrounded" signal is visible.
  await page.evaluate(() => localStorage.setItem('deck_bg_mode', 'pause-all'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    window.__bg = [];
    if (window.deck && window.deck.onBgState) window.deck.onBgState((d) => window.__bg.push(d));
  });

  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(9000);

  const playingBefore = await page.evaluate(() => {
    const s = window.__deck25 && window.__deck25.slots ? window.__deck25.slots()[0] : null;
    return { loaded: !!s, muted: s ? !!s.muted : null };
  });
  check('slot loaded for the occlusion test', playingBefore.loaded === true, JSON.stringify(playingBefore));

  // --- Simulate an external app popping up on top of Deck ---
  await app.evaluate(({ BrowserWindow }) => {
    const w = new BrowserWindow({ width: 420, height: 300, title: 'External' });
    w.loadURL('data:text/html,<body style="background:%23222;color:%23fff">external app</body>');
    w.show();
    w.focus();
  });
  await page.waitForTimeout(6000);

  const afterExternal = await page.evaluate(() => ({
    events: (window.__bg || []).map((d) => ({ hidden: !!d.hidden, focused: !!d.focused })),
    slot: window.__deck25 && window.__deck25.slots ? window.__deck25.slots()[0] : null,
    bgPaused: !!(window.__deck25 && window.__deck25.bgPausedFlag)
  }));
  const sawVisible = afterExternal.events.some((e) => e.hidden === false);
  check('main process reports window visible while covered', sawVisible === true, JSON.stringify(afterExternal.events));
  check('slot is NOT muted/paused by the covering window', afterExternal.slot && afterExternal.slot.muted === false, JSON.stringify(afterExternal.slot));

  // Close the external window, bring Deck back.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().forEach((w) => { if (w.getTitle() === 'External') w.close(); });
  });
  await page.bringToFront().catch(() => {});
  await page.waitForTimeout(3000);

  // --- A real minimize SHOULD still pause ---
  await app.evaluate(({ BrowserWindow }) => {
    const m = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Deck') || BrowserWindow.getAllWindows()[0];
    if (m) m.minimize();
  });
  await page.waitForTimeout(4000);
  const minEvents = await page.evaluate(() => (window.__bg || []).map((d) => !!d.hidden));
  check('minimize reports hidden:true', minEvents.indexOf(true) >= 0, JSON.stringify(minEvents));
  await app.evaluate(({ BrowserWindow }) => {
    const m = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Deck') || BrowserWindow.getAllWindows()[0];
    if (m) m.restore();
  });
  await page.waitForTimeout(3000);
  const restored = await page.evaluate(() => {
    const evs = (window.__bg || []).map((d) => !!d.hidden);
    return { last: evs[evs.length - 1], events: evs.length };
  });
  check('restore reports hidden:false', restored.last === false, JSON.stringify(restored));

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-BGSTATE: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
