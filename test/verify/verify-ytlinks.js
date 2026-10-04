const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-ytlinks';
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
  let opened = [];
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  app.on('console', (msg) => {
    const t = String(msg.text ? msg.text() : msg);
    if (t.includes('[deck-window-open]')) { opened.push(t); console.log('WINDOWOPEN | ' + t.slice(0, 130)); }
  });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  // Probe player state; wait until actually playing before pausing (load is slow/flaky).
  await page.evaluate(() => {
    window.__deckProbe = [];
    window.addEventListener('message', (ev) => {
      try {
        let d = ev.data;
        if (typeof d === 'string') d = JSON.parse(d);
        // Mirror the renderer's own reader: current players deliver state via
        // infoDelivery (info.playerState), not bare onStateChange events.
        if (!d || d.info === undefined) return;
        const st = (d.info && d.info.playerState !== undefined) ? d.info.playerState : d.info;
        if (typeof st === 'number') window.__deckProbe.push(st);
      } catch (e) {}
    });
  });
  let playing = false;
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(2500);
    const st = await page.evaluate(() => window.__deckProbe.slice(-1)[0]);
    if (st === 1 || st === 3) { playing = true; break; }
  }
  check('player reached playing state', playing === true);
  const box = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"] .screen');
    const r = f.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const allow = await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] iframe').allow || '');
  check('youtube iframe allows clipboard-write (share copy)', /clipboard-write/.test(allow), allow);

  // Pause -> title bar visible; click the video title link.
  await page.evaluate(() => {
    const fr = document.querySelector('.screen-frame[data-slot="0"] iframe');
    if (fr) fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
  });
  await page.waitForTimeout(1200);
  await page.mouse.move(box.x + 150, box.y + 27);
  await page.waitForTimeout(800);
  opened = [];
  await page.mouse.click(box.x + 150, box.y + 27);
  await page.waitForTimeout(3500);
  check('title link reaches window-open handler (youtube url)', opened.some(t => /youtube\.com\/watch/.test(t)), JSON.stringify(opened.map(t => t.slice(-60))));

  // Hover bottom-right -> YouTube logo; click it.
  await page.mouse.move(box.x + box.w - 65, box.y + box.h - 30);
  await page.waitForTimeout(1200);
  opened = [];
  await page.mouse.click(box.x + box.w - 65, box.y + box.h - 30);
  await page.waitForTimeout(3500);
  const wins = app.windows().length;
  check('logo click reaches window-open handler (no swallowed popup window)', opened.length > 0 && wins === 1, 'popups=' + opened.length + ' windows=' + wins);
  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-YTLINKS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
