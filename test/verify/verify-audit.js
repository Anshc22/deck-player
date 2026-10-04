// Full-section audit: layouts, panels, popups, settings, palette — one video max.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-audit');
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
  let pageErrors = 0;
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- Layouts without media ----
  for (const n of [2, 4, 6, 9, 1]) {
    await page.click('#layoutToggle', { force: true });
    await page.waitForSelector('.layout-popup button[data-n="' + n + '"]', { timeout: 5000 });
    await page.evaluate((c) => document.querySelector('.layout-popup button[data-n="' + c + '"]').click(), n);
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({
      label: document.getElementById('layoutToggle').textContent,
      overflow: document.documentElement.scrollWidth - window.innerWidth
    }));
    check('layout ' + n + ' applies, no overflow', st.label.startsWith(String(n)) && st.overflow <= 1, JSON.stringify(st));
  }

  // ---- Panels open/close ----
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(400);
  const q0 = await page.evaluate(() => document.body.classList.contains('queue-hidden'));
  await page.click('#queueToggleBtn', { force: true });
  await page.waitForTimeout(400);
  const q1 = await page.evaluate(() => document.body.classList.contains('queue-hidden'));
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  check('queue panel toggles', q0 !== q1, 'before=' + q0 + ' after=' + q1);
  await page.click('#mixerToggle', { force: true });
  await page.waitForTimeout(600);
  const mx = await page.evaluate(() => {
    const p = document.getElementById('mixerPanel');
    return p && p.style.display !== 'none';
  });
  check('mixer popup opens', mx === true);
  await page.mouse.click(30, 300);
  await page.waitForTimeout(500);

  // ---- Settings modal: all new rows present ----
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.waitForTimeout(400);
  const srows = await page.evaluate(() => ({
    upnext: !!document.getElementById('setUpNextDef'),
    platforms: document.querySelectorAll('.upnext-plat').length,
    poll: !!document.getElementById('setLivePoll'),
    codec: !!document.getElementById('setRecCodec'),
    midi: !!document.getElementById('setMidi'),
    midiBase: !!document.getElementById('setMidiBase'),
    tag: !!document.getElementById('favTagFilter'),
    rows: document.querySelectorAll('#settingsModal .row').length
  }));
  check('settings has all new rows', srows.upnext && srows.platforms === 4 && srows.poll && srows.codec && srows.midi && srows.rows > 20, JSON.stringify({ rows: srows.rows, platforms: srows.platforms }));
  await page.click('#settingsCancel', { force: true });
  await page.waitForTimeout(400);

  // ---- Palette ----
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#palette.open', { timeout: 5000 });
  const pal = await page.evaluate(() => document.querySelectorAll('.palette-item').length);
  check('palette lists items', pal > 5, 'n=' + pal);
  await page.keyboard.press('Escape');

  // ---- One video: slot popup rows, chapters, related ----
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const r = f.getBoundingClientRect();
    window.__m = { x: r.left + 4, y: r.top + 4 };
  });
  const pt = await page.evaluate(() => window.__m);
  await page.mouse.move(pt.x, pt.y);
  await page.waitForFunction(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    return f && f.classList.contains('chrome-visible');
  }, { timeout: 8000 });
  await page.click('.screen-frame[data-slot="0"] .slot-settings-btn', { force: true });
  await page.waitForSelector('.slot-popup', { timeout: 5000 });
  const popup = await page.evaluate(() => ({
    speed: !!document.getElementById('slotSpeedSlider'),
    duck: document.querySelectorAll('.slot-popup-opts[data-k="duck"] button').length,
    note: !!document.getElementById('slotNoteInp'),
    tags: !!document.getElementById('slotTagsInp'),
    autoNext: Array.from(document.querySelectorAll('.slot-popup-opts[data-k="autoNext"] button')).map(b => b.textContent).join(',')
  }));
  check('slot popup has slider+duck+notes+tri-state', popup.speed && popup.duck === 5 && popup.note && popup.tags && popup.autoNext.startsWith('Auto,On,Off'), JSON.stringify({ duck: popup.duck, autoNext: popup.autoNext }));
  await page.keyboard.press('Escape');

  // ---- Live dashboard + VOD browser open ----
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(400);
  const dashBtn = await page.evaluate(() => !!document.getElementById('liveDashBtn'));
  check('live dashboard entry exists', dashBtn === true);
  await page.keyboard.press('Escape');

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-AUDIT: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
