// Verify: sleep end-time display + removal at zero (minute + fade paths), menu dividers.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-sleepmenu';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push(!!ok);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + String(detail).slice(0, 220) : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- 1. Armed state shows end time ----
  await page.evaluate(() => { window.__deck25.sleepFadeSecs(1); window.__deck25.sleep(0.15); });
  await page.waitForTimeout(800);
  const armed = await page.evaluate(() => ({
    badgeOn: !!document.querySelector('#sleepBadge.on'),
    badgeText: (document.getElementById('sleepBadge') || {}).textContent || '',
    badgeTip: document.getElementById('sleepBadge') ? document.getElementById('sleepBadge').getAttribute('data-tip') : '',
    btnLabel: (document.getElementById('sleepBtn') || {}).textContent || '',
    err: (document.getElementById('errorLine') || {}).textContent || '',
    until: window.__deck25.sleepUntil()
  }));
  check('badge counts down while armed', armed.badgeOn && /⏱/.test(armed.badgeText), armed.badgeText);
  check('badge tooltip names end time', /ends \d/.test(armed.badgeTip), armed.badgeTip);
  check('menu item names end time', /ends \d/.test(armed.btnLabel), armed.btnLabel);
  check('arm message names end time', /ends \d/.test(armed.err), armed.err);
  check('timer armed', armed.until > Date.now(), String(armed.until));

  // ---- 2. Fade path fires (~9s): everything removed at zero ----
  await page.waitForTimeout(12000);
  const fired = await page.evaluate(() => ({
    badgeOn: !!document.querySelector('#sleepBadge.on'),
    badgeText: (document.getElementById('sleepBadge') || {}).textContent || '',
    btnLabel: (document.getElementById('sleepBtn') || {}).textContent || '',
    until: window.__deck25.sleepUntil(),
    err: (document.getElementById('errorLine') || {}).textContent || ''
  }));
  check('badge removed at zero (fade path)', !fired.badgeOn && !fired.badgeText, JSON.stringify(fired));
  check('menu label back to idle', /^Sleep timer…/.test(fired.btnLabel), fired.btnLabel);
  check('sleepUntil cleared', !fired.until, String(fired.until));

  // ---- 3. /sleep status names end time ----
  await page.evaluate(() => window.__deck25.sleep(0.2));
  await page.waitForTimeout(500);
  const status = await page.evaluate(() => window.__deck25.run('/sleep'));
  const statusMsg = await page.evaluate(() => document.getElementById('errorLine').textContent);
  check('/sleep status names end time', /left \(ends \d/.test(statusMsg), statusMsg);
  await page.evaluate(() => window.__deck25.sleep(0));

  // ---- 4. Menu section dividers (per column: first flush, rest lined) ----
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(600);
  const divs = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('#moreMenu .menu-col')).map(col =>
      Array.from(col.querySelectorAll(':scope > .menu-section')).map(s => getComputedStyle(s).borderTopWidth));
  });
  const flat = divs.flat();
  check('menu has sections', flat.length >= 3, 'sections=' + flat.length);
  check('each column starts flush, rest lined', divs.every(col => col.length && col[0] === '0px' && col.slice(1).every(w => w === '1px')), JSON.stringify(divs));
  await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'more-menu-dividers.png') }).catch(() => {});
  await page.keyboard.press('Escape');

  await app.close().catch(() => {});
  const failed = results.filter(r => !r);
  console.log('\n==== VERIFY-SLEEPMENU: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
