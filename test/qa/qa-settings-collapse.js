// Collapsible Settings sections with memory. Offline.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-setcol'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const secRows = (name) => D((n) => {
    const secs = Array.from(document.querySelectorAll('#settingsModal .settings-section'));
    const sec = secs.find(s => (s.textContent || '').trim().indexOf(n) === 0);
    if (!sec) return null;
    const rows = [];
    let el = sec.nextElementSibling;
    while (el && !el.classList.contains('settings-section') && el.tagName !== 'HR' && !el.classList.contains('actions')) { rows.push(el.style.display); el = el.nextElementSibling; }
    return { collapsed: sec.classList.contains('collapsed'), rows, n: rows.length };
  }, name);

  await D(() => { document.getElementById('settingsBtn').click(); });
  await page.waitForTimeout(500);
  const nSecs = await D(() => document.querySelectorAll('#settingsModal .settings-section').length);
  check('Sections found', nSecs > 10, String(nSecs));

  await D(() => window.__deck25.setCollapse('General', true));
  const g1 = await secRows('General');
  check('Collapse hides General rows', g1 && g1.collapsed && g1.n > 0 && g1.rows.every(d => d === 'none'), JSON.stringify(g1 && { c: g1.collapsed, n: g1.n }));
  const ai1 = await secRows('AI (');
  check('Other sections stay open', ai1 && !ai1.collapsed && ai1.rows.some(d => d !== 'none'));

  await D(() => window.__deck25.setCollapse('General', false));
  const g2 = await secRows('General');
  check('Expand restores rows', g2 && !g2.collapsed && g2.rows.every(d => d !== 'none'));

  // Click toggles too.
  await D(() => {
    const secs = Array.from(document.querySelectorAll('#settingsModal .settings-section'));
    secs.find(s => (s.textContent || '').trim().indexOf('General') === 0).click();
  });
  await page.waitForTimeout(200);
  check('Header click collapses', (await secRows('General')).collapsed === true);
  await D(() => {
    const secs = Array.from(document.querySelectorAll('#settingsModal .settings-section'));
    secs.find(s => (s.textContent || '').trim().indexOf('General') === 0).click();
  });
  await page.waitForTimeout(200);

  // Persistence across reload.
  await D(() => window.__deck25.setCollapse('AI (recaps, mood, picks, quiz)', true));
  await page.reload();
  await page.waitForSelector('#pinToggle');
  await page.waitForTimeout(1200);
  await D(() => { document.getElementById('settingsBtn').click(); });
  await page.waitForTimeout(600);
  const ai2 = await secRows('AI (');
  check('Collapsed state survives reload', ai2 && ai2.collapsed && ai2.rows.every(d => d === 'none'));
  await D(() => window.__deck25.setCollapse('AI (recaps, mood, picks, quiz)', false));

  // Search wins while typing, collapse returns when cleared.
  await D(() => window.__deck25.setCollapse('General', true));
  await D(() => { const i = document.getElementById('settingsSearch'); i.value = 'slim rail'; i.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(400);
  const during = await D(() => Array.from(document.querySelectorAll('#settingsModal .modal .row')).filter(r => /slim rail/i.test(r.textContent || '')).map(r => r.style.display));
  check('Search shows matches despite collapse', during.length > 0 && during.every(d => d !== 'none'), JSON.stringify(during));
  await D(() => { const i = document.getElementById('settingsSearch'); i.value = ''; i.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(400);
  check('Clearing search re-applies collapse', (await secRows('General')).collapsed === true);
  await D(() => window.__deck25.setCollapse('General', false));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nSETCOL: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
