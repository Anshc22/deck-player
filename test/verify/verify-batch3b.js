const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-batch3b');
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
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2000);

  // Limiter toggle flips persisted state + button.
  await page.click('#mixerToggle', { force: true });
  await page.waitForTimeout(800);
  const lim0 = await page.evaluate(() => ({
    on: document.getElementById('mixLimiter').classList.contains('on'),
    saved: localStorage.getItem('deck_master_limiter')
  }));
  await page.click('#mixLimiter', { force: true });
  await page.waitForTimeout(400);
  const lim1 = await page.evaluate(() => ({
    on: document.getElementById('mixLimiter').classList.contains('on'),
    saved: localStorage.getItem('deck_master_limiter')
  }));
  check('limiter toggles + persists', lim0.on !== lim1.on && lim1.saved === (lim1.on ? null : '0'), JSON.stringify({ lim0, lim1 }));
  await page.click('#mixLimiter', { force: true });
  await page.waitForTimeout(300);

  // NORM exists and is correctly disabled for embeds (no audio tap).
  const norm = await page.evaluate(() => {
    const b = document.querySelector('#mixerList .mix-norm');
    return b ? { disabled: !!b.disabled, label: b.textContent } : null;
  });
  check('NORM present, disabled for embeds', !!(norm && norm.disabled), JSON.stringify(norm));
  await page.click('#mixerToggle', { force: true });

  // Codec preference saves.
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.waitForTimeout(400);
  await page.selectOption('#setRecCodec', 'vp9');
  await page.click('#settingsSave', { force: true });
  await page.waitForTimeout(500);
  const codec = await page.evaluate(() => localStorage.getItem('deck_rec_codec'));
  check('codec preference persists', codec === 'vp9', codec);

  // Clip trim without a buffer must explain itself (wiring check).
  const trim = await page.evaluate(() => { window.__deck25.run('/cliptrim'); return document.getElementById('errorLine').textContent; });
  check('clip trim degrades gracefully with no buffer', /Clip buffer is off/i.test(trim), trim.slice(0, 70));

  // MIDI rows present (hardware itself can't be tested headless).
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.waitForTimeout(300);
  const midi = await page.evaluate(() => (!!document.getElementById('setMidi')) && (!!document.getElementById('setMidiBase')));
  check('MIDI settings present', midi === true);

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-BATCH3B: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
