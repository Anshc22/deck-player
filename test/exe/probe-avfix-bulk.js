// Scale check: seed the user's full Twitch list + Kick, verify every chip
// paints via the REAL setter in the packaged build.
// Run: $env:DECK_EXE='<path>'; node test/exe/probe-avfix-bulk.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = process.env.DECK_EXE || path.join(PROJECT, 'dist-avfix', 'win-arm64-unpacked', 'Deck.exe');
const PROFILE = path.join(__dirname, '.tmp-avbulk-profile');
const SHOTS = path.join(PROJECT, 'test', 'output', 'shots-avbulk');
for (const d of [PROFILE, SHOTS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} fs.mkdirSync(d, { recursive: true }); }

function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

const TW = ['andersonjph', 'caedrel', 'drututt', 'hutch', 'iwdominate', 'kragiee', 'lirik', 'necros', 'quin69', 'sovietwomble', 'space', 'valorant', 'yamatocannon', 'zackrawrr'];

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
    await page.waitForTimeout(2000);
    check('boots to main window', true);
    const seeded = await page.evaluate((logins) => {
      try {
        const d = window.__deck25;
        if (!d || typeof d.favAdd !== 'function') return { ok: false, err: 'no favAdd' };
        logins.forEach(l => d.favAdd('https://www.twitch.tv/' + l, 'Twitch · ' + l));
        d.favAdd('https://kick.com/destiny', 'Kick · Destiny');
        return { ok: true, n: logins.length + 1 };
      } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 120) }; }
    }, TW);
    console.log('SEED | ' + JSON.stringify(seeded));
    let favs = [];
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(3000);
      favs = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('#favChips .chip')).map(c => {
          const av = c.querySelector('.avatar');
          const src = av ? (av.getAttribute('src') || '') : '';
          return { url: (c.dataset && c.dataset.url) || '', shown: !!(av && av.style.display === 'block' && src), scheme: src.slice(0, 11) };
        });
      });
      if (favs.length && favs.every(f => f.shown)) break;
    }
    const missing = favs.filter(f => !f.shown).map(f => f.url);
    console.log('CHIPS | total=' + favs.length + ' shown=' + favs.filter(f => f.shown).length + ' missing=' + JSON.stringify(missing).slice(0, 300));
    check('all ' + favs.length + ' chips paint avatars', favs.length === 15 && missing.length === 0, missing.length ? 'missing: ' + missing.join(',') : 'schemes: ' + [...new Set(favs.map(f => f.scheme))].join(','));
    await page.screenshot({ path: path.join(SHOTS, 'avbulk-favorites.png') });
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
