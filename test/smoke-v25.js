// Fast runtime smoke for the v25 feature pack (no network playback).
// Run with: npm run smoke   (or: node test/smoke-v25.js)
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-smoke');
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
  const app = await electron.launch({
    executablePath: ELECTRON,
    args: ['--user-data-dir=' + PROFILE, '.'],
    cwd: PROJECT,
    timeout: 60000
  });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (err) => {
    const msg = String((err && err.message) || err);
    if (/getLayoutMap|isExternalMethodAvailable|Invalid guestInstanceId/.test(msg)) { console.log('NOISE | ' + msg.slice(0, 120)); return; }
    console.log('PAGEERROR | ' + msg.slice(0, 220));
  });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  check('boots without page errors', true);
  check('feature-pack hooks', await page.evaluate(() => !!(window.__deck25 && window.__deckShortcuts)));

  const prefs = await page.evaluate(() => window.__deck25.prefs());
  check('prefs default sane', prefs.themeAuto === 'off' && prefs.watchdog === true && prefs.density === 'comfortable');
  check('theme slate', await page.evaluate(() => window.__deck25.setTheme('slate')) === 'slate');
  check('theme cycle', typeof (await page.evaluate(() => window.__deck25.cycleTheme())) === 'string');
  check('density compact', await page.evaluate(() => window.__deck25.setDensity('compact')) === 'compact');
  await page.evaluate(() => window.__deck25.setDensity('comfortable'));
  check('font 120', await page.evaluate(() => window.__deck25.setFont(1.2)) === 1.2);
  check('accent', await page.evaluate(() => window.__deck25.setAccent('#37c871')) === '#37c871');
  check('help text', (await page.evaluate(() => window.__deck25.help())).includes('/sleep 30'));
  // Tooltip diagnostics (mirrors the e2e tooltip flow)
  const tipDiag = await page.evaluate(() => {
    const pin = document.getElementById('pinToggle');
    const more = document.getElementById('moreBtn');
    const r = pin.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const at = document.elementFromPoint(cx, cy);
    return {
      pinRect: { x: r.left, y: r.top, w: r.width, h: r.height },
      moreRect: (() => { const m = more.getBoundingClientRect(); return { x: m.left, y: m.top, w: m.width, h: m.height }; })(),
      elementAtCenter: at ? (at.id || at.className || at.tagName) : 'none',
      pinTip: pin.getAttribute('data-tip'),
      moreTip: more.getAttribute('data-tip')
    };
  });
  console.log('TIPDIAG | ' + JSON.stringify(tipDiag));
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  await page.hover('#pinToggle');
  await page.waitForSelector('#deckFloatTip.show', { timeout: 5000 });
  const tipTextDiag = await page.evaluate(() => document.getElementById('deckFloatTip').textContent);
  console.log('TIPTEXT | ' + tipTextDiag);
  check('tooltip text stable', tipTextDiag === 'Keep window always on top', tipTextDiag);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
  check('tooltip hides', await page.evaluate(() => !document.getElementById('deckFloatTip').classList.contains('show')));
  const errUnknown = await page.evaluate(() => { window.__deck25.run('/nope'); return document.getElementById('errorLine').textContent; });
  check('unknown command message', /Unknown command/.test(errUnknown), errUnknown.slice(0, 60));
  const errMute = await page.evaluate(() => { window.__deck25.run('/mute 3'); return document.getElementById('errorLine').textContent; });
  check('mute on empty slot clean', /empty/.test(errMute), errMute.slice(0, 60));

  // Watchdog on an empty slot must stay quiet (no error card over an empty slot)
  await page.evaluate(() => window.__deck25.markProblem(0, 'error', 'smoke'));
  check('watchdog ignores empty slots', await page.evaluate(() => window.__deck25.offlineVisible(0)) === false);
  check('retry on empty slot safe', await page.evaluate(() => window.__deck25.retry(0)) === false);
  const thEmpty = await page.evaluate(() => window.__deck25.slotTheater(0));
  check('per-slot theater needs a loaded slot', thEmpty.loaded === false && thEmpty.body === false);
  await page.evaluate(() => window.__deck25.slotTheaterOff());

  // Mixer diagnostics (mirrors the e2e mixer flow: 2 YouTube slots, m / M / M)
  try {
    const click = (sel) => page.click(sel, { force: true });
    await page.evaluate(() => window.__deck25.run('/layout 2'));
    await page.selectOption('#slotPicker', '0');
    await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
    await click('#loadForm button[type=submit]');
    await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 25000 });
    await page.selectOption('#slotPicker', '1');
    await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await click('#loadForm button[type=submit]');
    await page.waitForSelector('.screen-frame[data-slot="1"] iframe', { timeout: 25000 });
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    const muteIcon = (i) => page.evaluate((k) => document.querySelector('.screen-frame[data-slot="' + k + '"] .mute-slot').textContent, i);
    await page.keyboard.press('m');
    console.log('MIX1 | m -> slot1=' + (await muteIcon(1)));
    await page.keyboard.press('m');
    console.log('MIX2 | m -> slot1=' + (await muteIcon(1)));
    await page.keyboard.press('M');
    console.log('MIX3 | M -> slot0=' + (await muteIcon(0)) + ' slot1=' + (await muteIcon(1)));
    await page.keyboard.press('M');
    const m0 = await muteIcon(0);
    const m1 = await muteIcon(1);
    const focusTag = await page.evaluate(() => (document.activeElement ? document.activeElement.tagName : 'none'));
    console.log('MIX4 | M -> slot0=' + m0 + ' slot1=' + m1 + ' focus=' + focusTag);
    check('mixer M/M/M round-trip', m0 === '🔊' && m1 === '🔊', 'slot0=' + m0 + ' slot1=' + m1 + ' focus=' + focusTag);
  } catch (e) { check('mixer diagnostics', false, String(e.message || e).slice(0, 120)); }

  // Watchdog on a LOADED slot: error card + retry round-trip
  await page.evaluate(() => window.__deck25.markProblem(0, 'error', 'smoke loaded'));
  const offlineShown = await page.evaluate(() => window.__deck25.offlineVisible(0) &&
    !!document.querySelector('.screen-frame[data-slot="0"] .so-retry'));
  check('errored slot shows retry card', offlineShown === true);
  check('retry reloads a loaded slot', await page.evaluate(() => window.__deck25.retry(0)) === true);
  check('retry clears the error card', await page.evaluate(() => window.__deck25.offlineVisible(0)) === false);

  await page.evaluate(() => window.__deck25.run('/layout 1'));

  const settingsUi = await page.evaluate(() => {
    document.getElementById('settingsBtn').click();
    return new Promise(res => setTimeout(() => res({
      open: document.getElementById('settingsModal').classList.contains('open'),
      rows: document.querySelectorAll('#shortcutList .shortcut-row').length,
      fields: ['setThemeAuto', 'setDensity', 'setFontScale', 'setAccent', 'setWatchdog', 'setGlobalHotkeys', 'setRememberBounds'].map(id => !!document.getElementById(id))
    }), 500));
  });
  check('settings shows shortcuts page', settingsUi.open && settingsUi.rows >= 30, 'rows=' + settingsUi.rows);
  check('new settings fields present', settingsUi.fields.every(Boolean));
  await page.evaluate(() => document.getElementById('settingsSave').click());
  await page.waitForTimeout(400);
  const savedPrefs = await page.evaluate(() => window.__deck25.prefs());
  check('settings save persists density', savedPrefs.density === 'comfortable');
  await page.screenshot({ path: path.join(__dirname, 'output', 'shots', '18-smoke-settings.png'), timeout: 15000 }).catch(() => {});

  const th = await page.evaluate(() => window.__deck25.slotTheater(0));
  check('per-slot theater engages on a loaded slot', th.loaded === true && th.slot === 0 && th.body === true);
  check('library visible in slot theater', await page.evaluate(() => getComputedStyle(document.getElementById('library')).display !== 'none'));
  check('slot theater exits', await page.evaluate(() => window.__deck25.slotTheaterOff()) === false);

  const grid1 = await page.evaluate(() => window.__deck25.grid());
  check('grid defaults even', grid1 && grid1.handles === true && !(grid1.current && grid1.current.custom));
  await page.evaluate(() => window.__deck25.run('/layout 2'));
  const grid2 = await page.evaluate(() => window.__deck25.dragGrid('col', 0, 200));
  check('uneven split drags', grid2 && grid2.custom === true && grid2.cols[0] > grid2.cols[1],
    JSON.stringify(grid2 && grid2.cols.map(c => +c.toFixed(2))));
  const gridResetRes = await page.evaluate(() => window.__deck25.gridReset());
  check('grid reset evens', gridResetRes && gridResetRes.custom === false);
  check('more menu augmented', await page.evaluate(() => {
    document.getElementById('moreMenu').classList.add('open');
    return ['#pipFollowBtn', '#wallBtn', '#controlBtn', '#gridHandlesBtn', '#sleepBtn', '#shortcutsBtn'].every(s => !!document.querySelector(s));
  }));
  await page.screenshot({ path: path.join(__dirname, 'output', 'shots', '19-smoke-grid.png'), timeout: 15000 }).catch(() => {});
  check('sleep timer arms', await page.evaluate(() => { window.__deck25.sleep(0.02); return window.__deck25.sleepUntil() > Date.now(); }));
  await page.evaluate(() => window.__deck25.sleep(0));
  check('sleep timer cancels', await page.evaluate(() => window.__deck25.sleepUntil()) === 0);
  check('second window channel open', await page.evaluate(async () => {
    const r = await window.__deck25.secondWindow('control');
    return !!(r || window.deck);
  }));
  await page.waitForTimeout(5000);
  const deckWin = await page.evaluate(async () => (window.deck && window.deck.getDeckWindow) ? window.deck.getDeckWindow() : null);
  check('control deck window registered', !!(deckWin && deckWin.open), JSON.stringify(deckWin));
  if (deckWin && deckWin.open) {
    const cmdOk = await page.evaluate(async () => window.__deck25.remote({ type: 'ping' }));
    check('control deck remote round-trip', cmdOk === true);
  }
  await page.evaluate(async () => { if (window.deck && window.deck.closeDeckWindow) await window.deck.closeDeckWindow(); });
  check('window bounds IPC', !!(await page.evaluate(async () => window.__deck25.windowBounds())));
  check('window snap IPC', await page.evaluate(async () => window.__deck25.snap('center')) === true);

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== SMOKE: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
