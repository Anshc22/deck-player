// Verifies fav-chip avatars paint for Twitch + Kick through the REAL render
// path (deckAvatarImgSet), not the direct-src test hook.
// Run: node test/exe/probe-avfix.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-avfix-profile');
const SHOTS = path.join(PROJECT, 'test', 'output', 'shots-avfix');
for (const d of [PROFILE, SHOTS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} fs.mkdirSync(d, { recursive: true }); }

function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const pageErrors = [], conErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String((e && e.message) || e).slice(0, 250)); });
  page.on('console', (m) => { try { if (m.type() === 'error') conErrors.push(String(m.text()).slice(0, 250)); } catch (e) {} });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(2000);
    check('boots to main window', true);

    const seeded = await page.evaluate(() => {
      try {
        const d = window.__deck25;
        if (!d || typeof d.favAdd !== 'function') return { ok: false, err: 'no favAdd' };
        d.favAdd('https://www.twitch.tv/lirik', 'Twitch · lirik');
        d.favAdd('https://kick.com/destiny', 'Kick · Destiny');
        return { ok: true };
      } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 120) }; }
    });
    console.log('SEED | ' + JSON.stringify(seeded));
    // Poll up to 45s for avatars to resolve + paint via the real setter.
    let favs = [];
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(3000);
      favs = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('#favChips .chip')).map(c => {
          const av = c.querySelector('.avatar');
          const src = av ? (av.getAttribute('src') || '') : '';
          return {
            url: (c.dataset && c.dataset.url) || '',
            avShown: !!(av && av.style.display === 'block' && src),
            avScheme: src.slice(0, 12),
            avLen: src.length
          };
        });
      });
      const tw = favs.find(f => /twitch\.tv\/lirik/i.test(f.url));
      const kk = favs.find(f => /kick\.com\/destiny/i.test(f.url));
      if (tw && tw.avShown && kk && kk.avShown) break;
    }
    console.log('CHIPS | ' + JSON.stringify(favs).slice(0, 600));
    const tw = favs.find(f => /twitch\.tv\/lirik/i.test(f.url));
    const kk = favs.find(f => /kick\.com\/destiny/i.test(f.url));
    check('twitch chip paints avatar via real setter', !!(tw && tw.avShown), tw ? tw.avScheme + ' len=' + tw.avLen : 'no chip');
    check('kick chip paints avatar via real setter', !!(kk && kk.avShown), kk ? kk.avScheme + ' len=' + kk.avLen : 'no chip');
    await page.screenshot({ path: path.join(SHOTS, 'avfix-favorites.png') });
    const errs = pageErrors.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', errs.length === 0, errs.length + (errs[0] ? ' :: ' + errs[0] : ''));
    if (conErrors.length) console.log('CONSOLE-ERRORS | ' + JSON.stringify(conErrors.slice(0, 8)));
    else console.log('CONSOLE-ERRORS | none');
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 500));
    try { await page.screenshot({ path: path.join(SHOTS, 'avfix-99-exception.png') }); } catch (se) {}
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
