const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-ytdur';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function resume(page) {
  return page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('deck_resume_v1') || '{}'); } catch (e) { return {}; }
  });
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Load a ~10min YouTube VOD and play it.
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2500);
  await page.click('.screen-frame[data-slot="0"] .screen', { force: true }); // play
  // Poll resume map for t > 10 (saver runs every 5s).
  let entry = null;
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(3000);
    const m = await resume(page);
    const k = Object.keys(m).find(u => u.includes('aqz-KE-bpKQ'));
    if (k && m[k].t > 10) { entry = m[k]; break; }
  }
  check('youtube vod resume saved (t>10)', !!entry, JSON.stringify(entry));
  check('youtube vod resume has duration', !!(entry && entry.dur && entry.dur > 500), JSON.stringify(entry && entry.dur));
  // Rail renders % watched (save path schedules render; wait a beat).
  // Pause via the player API so t stays inside the visible window.
  await page.evaluate(() => {
    const fr = document.querySelector('.screen-frame[data-slot="0"] iframe');
    if (fr) fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
  });
  await page.waitForTimeout(9000); // 5s saver + scheduled render
  const subs = await page.evaluate(() => Array.from(document.querySelectorAll('#continueReel .cc-sub, #continueList .cc-sub')).map(el => el.textContent));
  check('rail shows % watched for youtube vod', subs.some(s => /% watched/.test(s)), JSON.stringify(subs));

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-YTDUR: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
