// Mojibake repair verification + screenshot.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-moji'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'moji'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  await D(() => { document.getElementById('settingsBtn'); });
  // Open palette via keyboard.
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(600);
  const palOpen = await D(() => { const p = document.getElementById('palette'); return !!(p && p.classList.contains('open')); });
  check('Palette opens', palOpen);
  const bad = await D(() => {
    const t = document.body.innerText || '';
    const hits = [];
    ['Â·', 'â€¢', 'â€"', 'â€¦', 'Ã—'].forEach(s => { if (t.indexOf(s) >= 0) hits.push(s); });
    return hits;
  });
  check('No mojibake in visible text', bad.length === 0, JSON.stringify(bad));
  const scopeBar = await D(() => { const el = document.querySelector('#palette .pal-hint'); return el ? el.innerText : null; });
  check('Scope hint renders dots, no mojibake', !!scopeBar && /·/.test(scopeBar) && scopeBar.indexOf('Â') < 0, String(scopeBar));
  await page.screenshot({ path: path.join(OUT, 'palette.png') });
  // Palette rows carry the repaired em dashes.
  const rows = await D(() => Array.from(document.querySelectorAll('#palette .palette-item')).slice(0, 6).map(el => el.textContent));
  check('Command rows use real em dashes', rows.length > 0 && rows.some(t => /—/.test(t)) && !rows.some(t => /Â/.test(t)), JSON.stringify(rows.slice(0, 2)));
  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nMOJI: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
