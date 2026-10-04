// errorLine is visually hidden; every status message surfaces only as a toast.
// Run: node test/exe/probe-errline-toast.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-errline-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const errs = [];
  page.on('pageerror', (e) => { errs.push(String((e && e.message) || e).slice(0, 200)); });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(2500); // past toastWatch start
    const hidden = await page.evaluate(() => {
      try {
        const el = document.getElementById('errorLine');
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height, pos: getComputedStyle(el).position };
      } catch (e) { return {}; }
    });
    check('errorLine visually hidden', hidden.w <= 2 && hidden.h <= 2, JSON.stringify(hidden));
    // Real path from the report: Settings -> watched %.
    await page.click('#settingsBtn');
    await page.waitForSelector('#settingsModal.open', { timeout: 8000 });
    await page.fill('#setWatchedPct', '90');
    await page.evaluate(() => {
      try { document.getElementById('setWatchedPct').dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    });
    await page.keyboard.press('Escape');
    let toastText = '';
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(400);
      toastText = await page.evaluate(() => {
        try { return Array.from(document.querySelectorAll('#deckToasts .deck-toast .toast-tx')).map(e => e.textContent).join(' ~~ '); } catch (e) { return ''; }
      });
      if (/fully watched/.test(toastText)) break;
    }
    const chanText = await page.evaluate(() => {
      try { return document.getElementById('errorLine').textContent; } catch (e) { return ''; }
    });
    check('settings confirm still written to channel', /fully watched at 90%/.test(chanText), chanText.slice(0, 60));
    check('settings confirm pops a toast', /fully watched at 90%/.test(toastText), toastText.slice(0, 80));
    const toastVis = await page.evaluate(() => {
      try {
        const ts = Array.from(document.querySelectorAll('#deckToasts .deck-toast'));
        const t = ts.find(e => /fully watched/.test(e.textContent));
        if (!t) return { found: false };
        const r = t.getBoundingClientRect();
        return { found: true, w: Math.round(r.width), in: t.classList.contains('in') };
      } catch (e) { return {}; }
    });
    check('toast actually visible', toastVis.found && toastVis.w > 50 && toastVis.in, JSON.stringify(toastVis));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'errline-01-toast.png') });
    // Screenshot-case path: a Queued status write.
    await page.evaluate(() => { try { document.getElementById('errorLine').textContent = 'Queued "Kayn Jungle Is Completely INSANE (S TIER?) | Wild".'; } catch (e) {} });
    let qToast = '';
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(400);
      qToast = await page.evaluate(() => {
        try { return Array.from(document.querySelectorAll('#deckToasts .deck-toast .toast-tx')).map(e => e.textContent).join(' ~~ '); } catch (e) { return ''; }
      });
      if (/Kayn Jungle/.test(qToast)) break;
    }
    check('queued status pops a toast', /Kayn Jungle/.test(qToast), qToast.slice(0, 80));
    const stillHidden = await page.evaluate(() => {
      try { const r = document.getElementById('errorLine').getBoundingClientRect(); return { w: r.width, h: r.height }; } catch (e) { return {}; }
    });
    check('no inline strip after writes', stillHidden.w <= 2 && stillHidden.h <= 2, JSON.stringify(stillHidden));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
