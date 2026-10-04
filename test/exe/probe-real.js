// Visual confirmation on a COPY of the user's real profile:
// real favorites + real avatar caches, packaged build.
// Screenshots: full window, favorites reel close-up, slot with video.
// Run: node test/exe/probe-real.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = process.env.DECK_EXE || path.join(PROJECT, 'dist-avfix', 'win-arm64-unpacked', 'Deck.exe');
const PROFILE = path.join(__dirname, '.tmp-realprofile');
const SHOTS = path.join(PROJECT, 'test', 'output', 'shots-real');
if (!fs.existsSync(PROFILE)) { console.log('FAIL | real profile copy missing'); process.exitCode = 1; return; }
try { fs.rmSync(SHOTS, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(SHOTS, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const pageErrors = [], conErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String((e && e.message) || e).slice(0, 250)); });
  page.on('console', (m) => { try { if (m.type() === 'error') conErrors.push(String(m.text()).slice(0, 250)); } catch (e) {} });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(4000);
    check('boots to main window (real profile)', true);
    const favs = await page.evaluate(() => {
      const chips = Array.from(document.querySelectorAll('#favChips .chip'));
      return { total: chips.length, info: chips.slice(0, 20).map(c => ({ url: (c.dataset && c.dataset.url) || '' })) };
    });
    console.log('FAVS | total=' + favs.total);
    // Give avatar resolution time (key-free lookups for every chip).
    let state = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(3000);
      state = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('#favChips .chip')).map(c => {
          const av = c.querySelector('.avatar');
          const src = av ? (av.getAttribute('src') || '') : '';
          return { url: (c.dataset && c.dataset.url) || '', shown: !!(av && av.style.display === 'block' && src), scheme: src.slice(0, 11), len: src.length };
        });
      });
      if (state.length && state.every(f => f.shown)) break;
    }
    const shown = state.filter(f => f.shown).length;
    const missing = state.filter(f => !f.shown).map(f => f.url);
    console.log('AVATARS | total=' + state.length + ' shown=' + shown + ' missing=' + JSON.stringify(missing).slice(0, 400));
    check('real-profile favorite avatars paint', state.length > 0 && missing.length === 0, shown + '/' + state.length);
    await page.screenshot({ path: path.join(SHOTS, 'real-01-full.png') });
    // Close-up of the favorites reel.
    try {
      const reel = await page.$('#favChips');
      if (reel) {
        await reel.scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);
        await reel.screenshot({ path: path.join(SHOTS, 'real-02-favorites.png') });
      }
    } catch (e) { console.log('reel shot: ' + String(e).slice(0, 120)); }
    const errs = pageErrors.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', errs.length === 0, errs.length + (errs[0] ? ' :: ' + errs[0] : ''));
    if (conErrors.length) console.log('CONSOLE-ERRORS | ' + JSON.stringify(conErrors.slice(0, 8)));
    else console.log('CONSOLE-ERRORS | none');
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 500));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
