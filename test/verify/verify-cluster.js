const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-cluster';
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
  // Third-party embed noise (Twitch/YouTube iframes calling blocked APIs).
  if (/getLayoutMap|isExternalMethodAvailable/.test(msg)) return;
  pageErrors++;
  console.log('PAGEERROR | ' + msg.slice(0, 200));
}
async function openMore(page) {
  const open = await page.evaluate(() => document.getElementById('moreMenu').classList.contains('open'));
  if (!open) {
    await page.click('#moreBtn', { force: true });
    await page.waitForTimeout(500);
  }
}
async function closeMore(page) {
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  await page.waitForTimeout(300);
}
async function errLine(page) {
  return page.evaluate(() => (document.getElementById('errorLine') || {}).textContent || '');
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', onPageError);
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Load one video so slot theater has content.
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2000);

  // Grid handles toggle (default ON in fresh profile: first click turns OFF).
  const h0 = await page.evaluate(() => document.documentElement.classList.contains('grid-show-handles'));
  await openMore(page);
  await page.click('#gridHandlesBtn', { force: true });
  await page.waitForTimeout(400);
  let t = await page.evaluate(() => document.documentElement.classList.contains('grid-show-handles'));
  check('grid handles toggle flips', t === !h0, 'was=' + h0 + ' now=' + t);
  // Grid reset.
  await openMore(page);
  await page.click('#gridResetBtn', { force: true });
  await page.waitForTimeout(400);
  t = await errLine(page);
  check('grid reset reports even splits', /even/i.test(t), t.slice(0, 90));
  // Slot theater on.
  await openMore(page);
  await page.click('#slotTheaterBtn', { force: true });
  await page.waitForTimeout(500);
  t = await page.evaluate(() => document.body.classList.contains('slot-theater'));
  check('slot theater engages on loaded slot', t === true);
  // Slot theater off (toggle again).
  await openMore(page);
  await page.click('#slotTheaterBtn', { force: true });
  await page.waitForTimeout(500);
  t = await page.evaluate(() => !document.body.classList.contains('slot-theater'));
  check('slot theater disengages', t === true);
  // Audio-only single toggle.
  await openMore(page);
  const before = await page.evaluate(() => document.body.classList.contains('audio-only'));
  await page.click('#audioOnlyToggle', { force: true });
  await page.waitForTimeout(500);
  const afterBtn = await page.evaluate(() => ({
    on: document.body.classList.contains('audio-only'),
    label: document.getElementById('audioOnlyToggle').textContent
  }));
  check('audio-only toggles exactly once', afterBtn.on === !before && /ON/.test(afterBtn.label), JSON.stringify(afterBtn));
  await openMore(page);
  await page.click('#audioOnlyToggle', { force: true });
  await page.waitForTimeout(400);
  // Snap left (moves window; temp profile only). Window is maximized from
  // the geometry normalization — snapping must un-maximize first (real fix).
  const b0 = await page.evaluate(() => window.__deck25.windowBounds());
  await openMore(page);
  await page.click('#snapLeftBtn', { force: true });
  await page.waitForTimeout(1200);
  const b1 = await page.evaluate(() => window.__deck25.windowBounds());
  const moved = b0 && b1 && (b0.x !== b1.x || b0.width !== b1.width);
  check('window snap left moves/resizes', moved === true, JSON.stringify({ b0, b1 }));
  // Sleep ask flow: opens prompt with remembered default.
  await openMore(page);
  await page.click('#sleepBtn', { force: true });
  await page.waitForTimeout(800);
  t = await page.evaluate(() => ({
    open: document.getElementById('askModal').classList.contains('open'),
    val: document.getElementById('askInput').value
  }));
  check('sleep asks minutes (default 30)', t.open && t.val === '30', JSON.stringify(t));
  await page.fill('#askInput', '0.05');
  await page.click('#askOk', { force: true });
  await page.waitForTimeout(600);
  t = await errLine(page);
  check('sleep arms with custom minutes', /sleep timer/i.test(t), t.slice(0, 90));
  await page.waitForTimeout(5000); // 0.05min = 3s -> fires
  t = await errLine(page);
  check('sleep fires (pause+mute)', /fired/i.test(t), t.slice(0, 90));

  // 4-slot layout via chooser: handles must exist and drag must split.
  // (menu closed: it floats over the grid and would eat the drag.)
  await closeMore(page);
  await page.click('#layoutToggle', { force: true });
  await page.waitForTimeout(500);
  await page.click('.layout-popup button[data-n="4"]', { force: true });
  await page.waitForTimeout(800);
  // Ensure handles visible.
  const hon = await page.evaluate(() => document.documentElement.classList.contains('grid-show-handles'));
  if (!hon) { await openMore(page); await page.click('#gridHandlesBtn', { force: true }); await page.waitForTimeout(400); }
  const nh = await page.evaluate(() => document.querySelectorAll('.grid-handle').length);
  check('handles exist in multi-slot grid', nh > 0, 'handles=' + nh);
  const g0 = await page.evaluate(() => window.__deck25.grid().current);
  const hb = await page.evaluate(() => {
    // Close every floating UI so nothing can cover the handle.
    ['moreMenu'].forEach(id => { const m = document.getElementById(id); if (m) m.classList.remove('open'); });
    document.querySelectorAll('.layout-popup, .queue-tools-pop').forEach(p => p.remove());
    try { if (document.getElementById('mixerPanel').style.display !== 'none') document.getElementById('mixerPanel').style.display = 'none'; } catch (e) {}
    const h = document.querySelector('.screen-frame[data-slot="0"] .grid-handle.v') || document.querySelector('.grid-handle.v');
    const r = h.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const wb0 = await page.evaluate(() => window.__deck25.windowBounds());
  await page.mouse.move(hb.x, hb.y);
  await page.mouse.down();
  await page.mouse.move(hb.x + 120, hb.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const wb1 = await page.evaluate(() => window.__deck25.windowBounds());
  console.log('DRAG-GEOM: handle=' + JSON.stringify(hb) + ' winBefore=' + JSON.stringify(wb0) + ' winAfter=' + JSON.stringify(wb1));
  const g1 = await page.evaluate(() => window.__deck25.grid().current);
  const splitChanged = JSON.stringify(g0) !== JSON.stringify(g1);
  check('drag resizes the split', splitChanged, JSON.stringify(g1).slice(0, 120));
  // Grid reset back to even.
  await page.evaluate(() => window.__deck25.run('/grid reset'));
  await page.waitForTimeout(500);
  // Snap center 80%.
  await openMore(page);
  await page.click('#snapCenterBtn', { force: true });
  await page.waitForTimeout(1200);
  const bc = await page.evaluate(() => window.__deck25.windowBounds());
  check('snap center applies', !!bc, JSON.stringify(bc));
  // Per-slot theater button (behind the ··· expander), DOM click.
  await page.evaluate(() => {
    const mm = document.getElementById('moreMenu');
    if (mm) mm.classList.remove('open');
    const bar = document.querySelector('.screen-frame[data-slot="0"] .slot-controls');
    if (bar) { bar.classList.add('expanded'); }
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    document.querySelector('.screen-frame[data-slot="0"] .theater-slot-btn').click();
  });
  await page.waitForTimeout(500);
  t = await page.evaluate(() => document.body.classList.contains('slot-theater'));
  check('per-slot theater button engages', t === true);
  await page.keyboard.press('Shift+t');
  await page.waitForTimeout(400);
  t = await page.evaluate(() => !document.body.classList.contains('slot-theater'));
  check('shift+t exits slot theater', t === true);

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-CLUSTER: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
