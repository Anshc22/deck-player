const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-pack5';
const SAVEDIR = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\deck-saves';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
if (fs.existsSync(SAVEDIR)) fs.rmSync(SAVEDIR, { recursive: true, force: true });
fs.mkdirSync(SAVEDIR, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function onPageError(e) {
  const msg = String((e && e.message) || e);
  if (/getLayoutMap|isExternalMethodAvailable/.test(msg)) return;
  pageErrors++;
  console.log('PAGEERROR | ' + msg.slice(0, 200));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', onPageError);
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // 1. saveRecording honors mediaSaveDir.
  await page.evaluate((d) => window.deck.setSettings({ mediaSaveDir: d }), SAVEDIR);
  await page.waitForTimeout(500);
  const b64 = Buffer.from('deck-probe').toString('base64');
  const tiny = await page.evaluate((b) => window.deck.saveRecording({ data: b, name: 'probe-file', ext: '.bin' }), b64);
  const landed = tiny && tiny.ok && fs.existsSync(tiny.file) && tiny.file.startsWith(SAVEDIR);
  check('save-recording honors chosen folder', landed, JSON.stringify(tiny));
  await page.evaluate(() => window.deck.setSettings({ mediaSaveDir: '' }));

  // 2. Recording start/stop produces a file (crop path exercised, no crash).
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.getElementById('moreMenu').classList.add('open'));
  await page.waitForTimeout(400);
  await page.click('#recordSlotBtn', { force: true });
  await page.waitForTimeout(7000);
  await page.evaluate(() => document.getElementById('moreMenu').classList.add('open'));
  await page.waitForTimeout(400);
  await page.click('#recordSlotBtn', { force: true });
  await page.waitForTimeout(4000);
  const rec = await page.evaluate(() => document.getElementById('errorLine').textContent);
  check('record start/stop saves a file', /saved/i.test(rec), rec.slice(0, 120));

  // 3. Related panel populates deep for Kick (no key needed).
  // (Live channels stay native-live; offline ones swap to latest VOD.)
  const kickUrl = 'https://kick.com/destiny';
  async function loadKick() {
    await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
    await page.waitForTimeout(300);
    await page.fill('#urlInput', kickUrl);
    await page.click('#loadForm button[type=submit]', { force: true });
    try {
      await page.waitForFunction(() => {
        const f = document.querySelector('.screen-frame[data-slot="0"] iframe');
        if (f && f.src.includes('kick')) return true;
        return !!document.querySelector('.screen-frame[data-slot="0"] .nv-main');
      }, { timeout: 60000 });
      return true;
    } catch (e) { return false; }
  }
  let kickOk = await loadKick();
  if (!kickOk) {
    console.log('RETRYING kick load once (resolve is flaky)');
    kickOk = await loadKick();
  }
  if (!kickOk) {
    console.log('SKIP related checks: kick resolve failed twice');
    check('related populates deep (>8) + button colored', false, 'kick slot never resolved');
  } else {
    await page.waitForTimeout(2000);
    await page.evaluate(() => document.getElementById('moreMenu').classList.add('open'));
    await page.waitForTimeout(400);
    await page.click('#relatedBtn', { force: true });
    let rel = null;
    for (let i = 0; i < 10; i++) {
      await page.waitForTimeout(3000);
    rel = await page.evaluate(() => ({
      n: document.querySelectorAll('#relatedList .rel-item').length,
      active: document.getElementById('relatedBtn').classList.contains('active'),
      panel: (document.getElementById('relatedPanel') || { style: {} }).style.display,
      text: (document.getElementById('relatedList') || {}).textContent.slice(0, 160)
    }));
      if (rel.n > 8) break;
    }
    check('related populates deep (>8) + button colored', rel && rel.n > 8 && rel.active, JSON.stringify(rel));
  }

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-PACK5: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
