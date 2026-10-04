const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-ui2');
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

  // ---- Empty slots have no bars ----
  const bars = await page.evaluate(() => document.querySelectorAll('.screen-empty .bars').length);
  check('no EQ bars in empty slots', bars === 0, 'bars=' + bars);

  // ---- Load one slot for popup + chrome checks ----
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2500);

  // ---- Speed slider ----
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
  const slider = await page.evaluate(() => {
    const s = document.querySelector('#slotSpeedSlider');
    return s ? { min: s.min, max: s.max, step: s.step, val: s.value } : null;
  });
  check('speed is a 0–3x slider in 0.01 steps', !!(slider && slider.min === '0' && slider.max === '3' && slider.step === '0.01'), JSON.stringify(slider));
  // Drag to 2.5x and verify it applies.
  await page.evaluate(() => {
    const s = document.getElementById('slotSpeedSlider');
    if (s) { s.value = '2.5'; s.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  await page.waitForTimeout(600);
  const spd = await page.evaluate(() => document.getElementById('errorLine').textContent);
  check('slider applies 2.50x', /2\.50/.test(spd), spd.slice(0, 60));
  await page.keyboard.press('Escape');

  // ---- vol-row stays compact inside the slot ----
  const vol = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    if (f) f.classList.add('chrome-visible');
    const v = document.querySelector('.screen-frame[data-slot="0"] .vol-row');
    if (!v) return { missing: true };
    const fr = f.getBoundingClientRect(), r = v.getBoundingClientRect();
    const cs = getComputedStyle(v);
    return {
      w: Math.round(r.width), frameW: Math.round(fr.width),
      inside: r.left >= fr.left - 1 && r.right <= fr.right + 1,
      op: cs.opacity, right: cs.right, maxW: cs.maxWidth
    };
  });
  check('vol-row compact and inside slot', !vol.missing && vol.inside && vol.w <= 140, JSON.stringify(vol));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-UI2: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
