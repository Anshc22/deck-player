// Packaged verification: dist-avfix Deck.exe boots, new B2 + toast work present.
// Run: node test/exe/probe-packaged.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-packaged-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const EXE = path.join(PROJECT, 'dist-avfix', 'win-arm64-unpacked', 'Deck.exe');
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], timeout: 90000, env: Object.assign({}, process.env, { DECK_SKIP_UPDATE: '1' }) });
  const page = await app.firstWindow({ timeout: 90000 });
  const errs = [];
  page.on('pageerror', (e) => { errs.push(String((e && e.message) || e).slice(0, 200)); });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(2500);
    const hooks = await page.evaluate(() => {
      try {
        const d = window.__deck25 || {};
        return {
          smartFav: typeof d.smartFavOpen, dupCanon: typeof d.dupCanonOpen,
          favHealth: typeof d.favHealthOpen, toast: typeof d.toast
        };
      } catch (e) { return {}; }
    });
    check('B2 + toast hooks present', hooks.smartFav === 'function' && hooks.dupCanon === 'function' && hooks.favHealth === 'function' && hooks.toast === 'function', JSON.stringify(hooks));
    const hidden = await page.evaluate(() => {
      try { const r = document.getElementById('errorLine').getBoundingClientRect(); return { w: r.width, h: r.height }; } catch (e) { return {}; }
    });
    check('errorLine hidden in packaged build', hidden.w <= 2 && hidden.h <= 2, JSON.stringify(hidden));
    await page.evaluate(() => { try { document.getElementById('errorLine').textContent = 'Packaged check ✓.'; } catch (e) {} });
    let toast = '';
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(400);
      toast = await page.evaluate(() => {
        try { return Array.from(document.querySelectorAll('#deckToasts .deck-toast .toast-tx')).map(e => e.textContent).join(' ~~ '); } catch (e) { return ''; }
      });
      if (/Packaged check/.test(toast)) break;
    }
    check('toast mirror works packaged', /Packaged check/.test(toast), toast.slice(0, 60));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'packaged-01-boot.png') });
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
