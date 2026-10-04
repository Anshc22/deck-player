// Settings ▸ "Ask where to save": screenshots / recordings go through the
// Save dialog (stubbed here), bursts reuse the folder, sidecars follow the
// renamed file, cancel saves nothing, and turning it off saves directly.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-asksave'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-asksave-'));
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) pass++; else fail++; console.log((c ? 'PASS' : 'FAIL') + ' | ' + n + (c ? '' : ' | ' + (d || ''))); };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(2000);
  const stub = (ret) => app.evaluate(({ dialog }, ret) => { global.__dlgCalls = 0; dialog.showSaveDialog = async () => { global.__dlgCalls++; return ret; }; }, ret);
  const calls = () => app.evaluate(() => global.__dlgCalls);
  const save = (p) => page.evaluate((p) => window.deck.saveRecording(p), p);

  const def = await page.evaluate(() => { document.getElementById('settingsBtn').click(); const c = document.getElementById('setAskSave'); const r = c && c.checked; document.getElementById('settingsCancel').click(); return r; });
  check('Setting exists and is on by default', def === true, String(def));

  await stub({ canceled: false, filePath: path.join(OUT, 'picked', 'My shot.png') });
  let r = await save({ data: PNG, name: 'shot-a', ext: '.png' });
  check('Screenshot goes where the Save dialog says', r.ok && fs.existsSync(path.join(OUT, 'picked', 'My shot.png')) && (await calls()) === 1, JSON.stringify(r));
  r = await save({ data: PNG, name: 'shot-b', ext: '.png' });
  check('Burst frame right after reuses that folder (no second dialog)', r.ok && fs.existsSync(path.join(OUT, 'picked', 'shot-b.png')) && (await calls()) === 1, JSON.stringify(r) + ' calls=' + (await calls()));

  await page.waitForTimeout(4500);
  await stub({ canceled: false, filePath: path.join(OUT, 'rec', 'Final cut.webm') });
  r = await save({ data: Buffer.from('webmdata').toString('base64'), name: 'deck-rec-1', ext: '.webm' });
  const r2 = await save({ data: Buffer.from('{}').toString('base64'), name: 'deck-rec-1.markers', ext: '.json' });
  check('Recording asks; its markers sidecar follows the renamed file', r.ok && fs.existsSync(path.join(OUT, 'rec', 'Final cut.markers.json')), JSON.stringify(r2));

  await page.waitForTimeout(4500);
  await stub({ canceled: true, filePath: '' });
  r = await save({ data: PNG, name: 'shot-c', ext: '.png' });
  check('Cancel saves nothing and says so', !r.ok && r.cancelled === true, JSON.stringify(r));

  await page.evaluate((dir) => window.deck.setSettings ? window.deck.setSettings({ askSaveLocation: false, mediaSaveDir: dir }) : null, path.join(OUT, 'direct'));
  await stub({ canceled: false, filePath: path.join(OUT, 'never.png') });
  r = await save({ data: PNG, name: 'shot-d', ext: '.png' });
  check('Setting off: saves straight to the folder, no dialog', r.ok && fs.existsSync(path.join(OUT, 'direct', 'shot-d.png')) && (await calls()) === 0, JSON.stringify(r) + ' calls=' + (await calls()));

  console.log('==== ' + pass + '/' + (pass + fail) + ' passed ====');
  await app.close(); fs.rmSync(OUT, { recursive: true, force: true }); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
