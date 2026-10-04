// Favorites health: cached paint, live sweep, remove/retarget/retry.
// Run: node test/exe/probe-favhealth.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-favhealth-profile');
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
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      try {
        const d = window.__deck25;
        d.favAdd('https://www.twitch.tv/lirik', 'Twitch · lirik');
        d.favAdd('https://www.twitch.tv/thischanneldoesnotexistxyz123', 'Twitch · ghost');
        d.favAdd('https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Me at the zoo');
      } catch (e) {}
    });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { try { window.__deck25.favHealthOpen(); } catch (e) {} });
    // Wait for sweep to finish (header stops saying Checking).
    let summary = '';
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(2000);
      summary = await page.evaluate(() => {
        try { return (document.querySelector('#favHealthSum') || {}).textContent || ''; } catch (e) { return ''; }
      });
      if (summary && !/^Checking/.test(summary)) break;
    }
    console.log('SUMMARY | ' + summary.slice(0, 120));
    const st = await page.evaluate(() => {
      try {
        const rows = Array.from(document.querySelectorAll('#favHealthList .nch-row')).map(r => ({
          label: (r.querySelector('.lp-m') || {}).textContent || '',
          pill: (r.querySelector('.live-badge') || {}).textContent || '',
          media: !!(r.querySelector('.hb-media img, .hb-media svg')),
          btns: Array.from(r.querySelectorAll(':scope > button')).map(b => b.textContent)
        }));
        return { rows };
      } catch (e) { return {}; }
    });
    console.log('ROWS | ' + JSON.stringify(st.rows).slice(0, 600));
    const ghost = st.rows.find(r => /thischanneldoesnotexistxyz123/i.test(r.label));
    check('ghost channel flagged with actions', !!(ghost && ghost.pill !== '' && ghost.btns.includes('Retarget') && ghost.btns.includes('Remove')), JSON.stringify(ghost));
    check('row has media icon + open', !!(ghost && ghost.media && ghost.btns.includes('Open')), '');
    check('healthy rows hidden by default', st.rows.length === 1, 'rows=' + st.rows.length);
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'favhealth-01-modal.png') });
    // Remove the ghost via its row button.
    await page.evaluate(() => {
      try {
        const rows = Array.from(document.querySelectorAll('#favHealthList .nch-row'));
        const g = rows.find(r => /thischanneldoesnotexistxyz123/i.test(r.textContent));
        const b = g && Array.from(g.querySelectorAll('button')).find(x => x.textContent === 'Remove');
        if (b) b.click();
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => {
      try {
        return {
          rows: document.querySelectorAll('#favHealthList .nch-row').length,
          favs: JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').length
        };
      } catch (e) { return {}; }
    });
    check('remove updates list + store', after.favs === 2, JSON.stringify(after));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
