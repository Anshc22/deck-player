// Recon probe for the PACKAGED build (dist/win-arm64-unpacked/Deck.exe).
// Run: node test/exe/probe-exe.js   (isolated profile, no auto-update, screenshots to test/output/shots-exe/)
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'dist', 'win-arm64-unpacked', 'Deck.exe');
const PROFILE = path.join(__dirname, '.tmp-exe-profile');
const SHOTS = path.join(__dirname, '..', 'output', 'shots-exe');
const LOG = path.join(__dirname, '.probe-exe.log');

for (const d of [PROFILE, SHOTS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} fs.mkdirSync(d, { recursive: true }); }

const out = [];
function log(s) { out.push(s); console.log(s); }
function check(name, ok, detail) { log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  if (!fs.existsSync(EXE)) { log('FAIL | exe missing | ' + EXE); process.exitCode = 1; return; }
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  let app;
  try {
    app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], timeout: 90000 });
  } catch (e) { log('FAIL | launch | ' + String(e).slice(0, 300)); process.exitCode = 1; return; }
  let page;
  try {
    page = await app.firstWindow({ timeout: 90000 });
  } catch (e) { log('FAIL | firstWindow | ' + String(e).slice(0, 300)); try { await app.close(); } catch (ce) {} process.exitCode = 1; return; }
  const pageErrors = [], conErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String((e && e.message) || e).slice(0, 250)); });
  page.on('console', (m) => { try { if (m.type() === 'error') conErrors.push(String(m.text()).slice(0, 250)); } catch (e) {} });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(2500);
    check('boots to main window', true);
    await page.screenshot({ path: path.join(SHOTS, 'shot-01-boot.png') });

    const recon = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll('[id]')).slice(0, 300)
        .map((el) => el.tagName.toLowerCase() + '#' + el.id + ' :: ' + (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60));
      const btns = Array.from(document.querySelectorAll('button')).slice(0, 120)
        .map((b) => '#' + (b.id || b.className.toString().slice(0, 30) || '?') + ' :: ' + (b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) + ' :: tip=' + (b.getAttribute('data-tip') || ''));
      let prefs = null, d25keys = null;
      try { d25keys = (typeof window.__deck25 === 'object' && window.__deck25) ? Object.keys(window.__deck25).sort() : String(typeof window.__deck25); } catch (e) { d25keys = 'err'; }
      try { prefs = (window.__deck25 && window.__deck25.prefs) ? window.__deck25.prefs() : null; } catch (e) { prefs = 'err'; }
      const moreMenu = document.getElementById('moreMenu');
      return {
        title: document.title, url: location.href,
        deck25: d25keys, prefs: prefs,
        idCount: document.querySelectorAll('[id]').length, ids: ids,
        btnCount: document.querySelectorAll('button').length, btns: btns,
        slotCount: document.querySelectorAll('.screen-frame').length,
        moreMenuOpen: moreMenu ? moreMenu.className : 'no-moreMenu',
        moreMenuItems: moreMenu ? Array.from(moreMenu.querySelectorAll('button,[data-cmd],a')).slice(0, 60).map((b) => (b.id ? '#' + b.id : b.tagName) + ' :: ' + (b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50)) : []
      };
    });
    log('RECON | ' + JSON.stringify(recon).slice(0, 8000));

    await page.click('#moreBtn'); await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, 'shot-02-more-menu.png') });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);

    await page.evaluate(() => window.__deck25.run('/layout 4'));
    await page.waitForTimeout(600);
    const slots4 = await page.evaluate(() => document.querySelectorAll('.screen-frame').length);
    check('layout 4 shows 4 slots', slots4 === 4, 'got ' + slots4);
    await page.screenshot({ path: path.join(SHOTS, 'shot-03-layout4.png') });

    await page.evaluate(() => window.__deck25.run('/layout 9'));
    await page.waitForTimeout(600);
    const slots9 = await page.evaluate(() => document.querySelectorAll('.screen-frame').length);
    check('layout 9 shows 9 slots', slots9 === 9, 'got ' + slots9);
    await page.screenshot({ path: path.join(SHOTS, 'shot-04-layout9.png') });
    await page.evaluate(() => window.__deck25.run('/layout 1'));
    await page.waitForTimeout(500);

    const prefsBefore = await page.evaluate(() => { try { return window.__deck25.prefs(); } catch (e) { return {}; } });
    await page.evaluate(() => window.__deck25.setTheme('slate'));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, 'shot-05-theme-slate.png') });
    try { await page.evaluate((t) => window.__deck25.setTheme(t), prefsBefore.theme || 'default'); } catch (e) {}
    await page.waitForTimeout(300);

    await page.evaluate(() => window.__deck25.setDensity('compact'));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, 'shot-06-density-compact.png') });
    await page.evaluate(() => window.__deck25.setDensity('comfortable'));
    await page.waitForTimeout(300);

    check('pageerrors clean', pageErrors.length === 0, pageErrors.length + ' errors' + (pageErrors[0] ? ' :: ' + pageErrors[0] : ''));
    if (conErrors.length) log('CONSOLE-ERRORS | ' + JSON.stringify(conErrors.slice(0, 10)));
    else log('CONSOLE-ERRORS | none');
  } catch (e) {
    log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 500));
    try { await page.screenshot({ path: path.join(SHOTS, 'shot-99-exception.png') }); } catch (se) {}
    process.exitCode = 1;
  } finally {
    try { fs.writeFileSync(LOG, out.join('\n') + '\n'); } catch (e) {}
    try { await app.close(); } catch (e) {}
  }
})();
