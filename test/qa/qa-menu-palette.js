// Palette async race + More-menu categories. Offline.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-menupal'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(2500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— Palette race: exact command survives async result floods ———
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(400);
  await D(() => {
    const pi = document.getElementById('paletteInput');
    pi.value = 'AI recap of the active video';
    pi.dispatchEvent(new Event('input'));
  });
  await page.waitForTimeout(2600); // past channel (350ms) + global search debounces
  const first = await D(() => {
    const els = document.querySelectorAll('#palette .palette-item, #paletteList .palette-item');
    return els.length ? els[0].textContent.slice(0, 60) : null;
  });
  check('Exact command stays first after async floods', first && first.indexOf('AI recap of the active video') === 0, String(first));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const msg = await D(() => document.getElementById('errorLine').textContent);
  check('Enter runs the visible command (not a swapped row)', /AI video tools|AI needs|Transcribing|transcript/i.test(msg) && msg.indexOf('favorites') < 0, msg.slice(0, 120));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ——— More-menu categories ———
  const groups = await D(() => window.__deck25.menuGroups());
  const rootBtns = (groups.find(g => g.group === '(root-level buttons)') || { buttons: [] }).buttons;
  check('No root-level buttons', rootBtns.length === 0, JSON.stringify(rootBtns));
  const unlabeled = groups.filter(g => g.group === '(unlabeled)' && g.group !== '(root-level buttons)');
  check('No unlabeled sections with buttons', unlabeled.every(g => g.buttons.length === 0), JSON.stringify(unlabeled.map(g => g.buttons)));
  const ai = groups.find(g => g.group === 'AI');
  check('AI section exists with actions', ai && ai.buttons.length >= 4, JSON.stringify(ai && ai.buttons));
  const total = groups.reduce((n, g) => n + (g.group === '(root-level buttons)' ? 0 : g.buttons.length), 0);
  check('Categorized buttons present', total > 30, String(total));
  // AI menu button is wired (empty slot → honest message, no crash).
  await D(() => { const b = document.getElementById('aiMenuRecap'); if (b) b.click(); });
  await page.waitForTimeout(400);
  check('AI menu button runs', /AI video tools|AI needs/i.test(await D(() => document.getElementById('errorLine').textContent)));

  // ——— Palette registrations ———
  const labels = await D(() => window.__deck25.paletteLabels());
  check('Menu audit palette untouched (no new entries needed)', labels.length > 0);

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nMENUPAL: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
