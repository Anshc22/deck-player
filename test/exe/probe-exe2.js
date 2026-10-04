// Deep functional probe for the PACKAGED build (dist/win-arm64-unpacked/Deck.exe).
// Run: node test/exe/probe-exe2.js   (isolated profile, no auto-update, screenshots to test/output/shots-exe2/)
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'dist', 'win-arm64-unpacked', 'Deck.exe');
const PROFILE = path.join(__dirname, '.tmp-exe2-profile');
const TMP = path.join(__dirname, '.tmp-exe2');
const SHOTS = path.join(__dirname, '..', 'output', 'shots-exe2');
const LOG = path.join(__dirname, '.probe-exe2.log');

for (const d of [PROFILE, TMP, SHOTS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} fs.mkdirSync(d, { recursive: true }); }

// Tiny valid WAV so native slots can be built without network.
const WAV = path.join(TMP, 'deck-tone.wav');
(function makeWav() {
  const rate = 8000, seconds = 3, n = rate * seconds;
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 12000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(WAV, Buffer.concat([h, data]));
})();

const YT_NOISE = /isExternalMethodAvailable|getLayoutMap/;
const out = [];
function log(s) { out.push(s); console.log(s); }
function check(name, ok, detail) { log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const pageErrors = [], conErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String(((e && e.stack) || (e && e.message) || e))).slice(0, 400); });
  page.on('console', (m) => { try { if (m.type() === 'error') conErrors.push(String(m.text()).slice(0, 250)); } catch (e) {} });
  const newAppErrors = (mark) => pageErrors.slice(mark).filter((m) => !YT_NOISE.test(m));
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(2500);
    check('boots to main window', true);
    await page.screenshot({ path: path.join(SHOTS, 'exe2-01-boot.png') });
    const vis = () => page.evaluate(() => Array.from(document.querySelectorAll('.screen-frame')).filter((f) => {
      const cs = getComputedStyle(f); if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      const r = f.getBoundingClientRect(); return r.width > 10 && r.height > 10;
    }).length);

    // ---- Layout picker popup path (manual choice).
    let m = pageErrors.length;
    await page.click('#layoutToggle');
    await page.waitForSelector('.layout-popup', { timeout: 5000 });
    await page.click('.layout-popup button[data-n="4"]');
    await page.waitForTimeout(600);
    check('layout picker -> 4 visible slots', (await vis()) === 4, 'got ' + (await vis()));
    check('layout picker header label', (await page.evaluate(() => document.getElementById('layoutToggle').textContent)) === '4 streams');
    await page.screenshot({ path: path.join(SHOTS, 'exe2-02-layout4-picker.png') });

    // ---- /layout command path (must stick after the auto-fit fix).
    await page.evaluate(() => window.__deck25.run('/layout 9'));
    await page.waitForTimeout(600);
    check('/layout 9 sticks (9 visible)', (await vis()) === 9, 'got ' + (await vis()));
    await page.screenshot({ path: path.join(SHOTS, 'exe2-03-layout9-cmd.png') });
    await page.evaluate(() => window.__deck25.run('/layout 2'));
    await page.waitForTimeout(600);
    check('/layout 2 sticks (2 visible)', (await vis()) === 2, 'got ' + (await vis()));
    check('no app errors from layout commands', newAppErrors(m).length === 0, JSON.stringify(newAppErrors(m).slice(0, 2)));

    // ---- Native slots: load the tone file into slots 0 and 1.
    m = pageErrors.length;
    await page.selectOption('#slotPicker', '0');
    await page.setInputFiles('#fileInput', WAV);
    await page.waitForTimeout(2500);
    const g0 = await page.evaluate(() => { try { return !!window.__deckUX && window.__deckUX.hasGraph(0); } catch (e) { return 'err'; } });
    check('slot 0 loads local file (audio graph)', g0 === true, JSON.stringify(g0));
    await page.selectOption('#slotPicker', '1');
    await page.setInputFiles('#fileInput', WAV);
    await page.waitForTimeout(2500);
    const g1 = await page.evaluate(() => { try { return !!window.__deckUX && window.__deckUX.hasGraph(1); } catch (e) { return 'err'; } });
    check('slot 1 loads local file (audio graph)', g1 === true, JSON.stringify(g1));
    await page.screenshot({ path: path.join(SHOTS, 'exe2-04-two-native.png') });
    const chipIcon = await page.evaluate(() => {
      const wav = Array.from(document.querySelectorAll('#chips .chip')).find((c) => /deck-tone\.wav/.test(c.textContent || ''));
      const ico = wav && wav.querySelector('.platform-ico');
      return ico ? ico.src : 'no-ico';
    });
    check('local file recent chip uses local icon', /^data:image\/svg/.test(chipIcon), String(chipIcon).slice(0, 60));

    // ---- /swap and /move on loaded slots (capture stacks on throw).
    const runCmd = (cmd) => page.evaluate((c) => {
      try { const r = window.__deck25.run(c); return { ok: true, msg: document.getElementById('errorLine').textContent }; }
      catch (e) { return { ok: false, stack: String((e && e.stack) || e).slice(0, 600) }; }
    }, cmd);
    let r = await runCmd('/swap 1 2');
    check('/swap 1 2 runs clean', r.ok && newAppErrors(m).length === 0, r.ok ? r.msg : r.stack);
    m = pageErrors.length;
    r = await runCmd('/move 1 2');
    check('/move 1 2 runs clean', r.ok && newAppErrors(m).length === 0, r.ok ? r.msg : r.stack);
    await page.screenshot({ path: path.join(SHOTS, 'exe2-05-after-move.png') });

    // ---- Mixer + EQ strip.
    await page.click('#mixerToggle');
    await page.waitForTimeout(500);
    const mixRow = await page.evaluate(() => !!document.querySelector('#mixerList .mix-row[data-slot="0"]'));
    check('mixer shows native slot row', mixRow);
    await page.evaluate(() => { const t = document.querySelector('#mixerList .mix-row[data-slot="0"] .mix-eq-toggle'); if (t) t.click(); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, 'exe2-06-mixer-eq.png') });
    await page.click('#mixerClose');
    await page.waitForTimeout(300);

    // ---- Settings open / save round-trip.
    m = pageErrors.length;
    await page.click('#settingsBtn');
    await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, 'exe2-07-settings.png') });
    await page.click('#settingsSave');
    await page.waitForTimeout(500);
    const savedPrefs = await page.evaluate(() => { try { return window.__deck25.prefs(); } catch (e) { return null; } });
    check('settings save persists + no app errors', !!savedPrefs && newAppErrors(m).length === 0, JSON.stringify(newAppErrors(m).slice(0, 2)));

    // ---- Export backup runs end-to-end (blob download plumbing is Chromium-side;
    // Playwright-Electron does not reliably surface its download event, so assert
    // the handler's success message + zero app errors instead).
    m = pageErrors.length;
    await page.click('#settingsBtn'); // Save closes the modal; reopen for Export.
    await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
    await page.click('#backupExportBtn');
    await page.waitForTimeout(800);
    const expMsg = await page.evaluate(() => document.getElementById('errorLine').textContent);
    check('export backup runs clean', /Backup exported/.test(expMsg) && newAppErrors(m).length === 0, expMsg.slice(0, 80));
    try { await page.keyboard.press('Escape'); } catch (e) {}

    // ---- Command palette.
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(500);
    const palOpen = await page.evaluate(() => { const p = document.getElementById('palette'); return p ? p.className + ' :: ' + getComputedStyle(p).display : 'no-palette'; });
    check('palette opens on Ctrl+K', !/none/.test(String(palOpen).split(' :: ')[1] || ''), palOpen.slice(0, 80));
    await page.screenshot({ path: path.join(SHOTS, 'exe2-08-palette.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // ---- YouTube playback (needs network; YT iframe noise is classified, not failed).
    m = pageErrors.length;
    await page.evaluate(() => window.__deck25.run('/layout 1'));
    await page.selectOption('#slotPicker', '0');
    await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await page.click('#loadForm button[type=submit]');
    let ytFrame = false;
    try { await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 }); ytFrame = true; } catch (e) {}
    check('YouTube embeds an iframe in slot 0', ytFrame);
    await page.waitForTimeout(9000);
    await page.screenshot({ path: path.join(SHOTS, 'exe2-09-youtube.png') });
    const ytNoise = pageErrors.slice(m).filter((x) => YT_NOISE.test(x));
    const ytReal = pageErrors.slice(m).filter((x) => !YT_NOISE.test(x));
    log('YT-CLASS | iframe-noise=' + ytNoise.length + ' app-errors=' + ytReal.length + (ytReal[0] ? ' :: ' + ytReal[0].slice(0, 200) : ''));

    const appErrs = pageErrors.filter((x) => !YT_NOISE.test(x));
    check('zero app pageerrors overall', appErrs.length === 0, appErrs.length + (appErrs[0] ? ' :: ' + appErrs[0].slice(0, 200) : ''));
    if (conErrors.length) log('CONSOLE-ERRORS | ' + JSON.stringify(conErrors.slice(0, 8)));
    else log('CONSOLE-ERRORS | none');
  } catch (e) {
    log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 500));
    try { await page.screenshot({ path: path.join(SHOTS, 'exe2-99-exception.png') }); } catch (se) {}
    process.exitCode = 1;
  } finally {
    try { fs.writeFileSync(LOG, out.join('\n') + '\n'); } catch (e) {}
    try { await app.close(); } catch (e) {}
  }
})();
