const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-vodchat-kick';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function toSec(s) {
  const m = String(s || '').match(/(\d+):(\d\d)(?::(\d\d))?/);
  if (!m) return null;
  return m[3] !== undefined ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  await page.fill('#urlInput', 'https://kick.com/destiny/videos/01a0ca5c-bf18-7d4c-8996-99aa7809106b');
  await page.click('#loadForm button[type=submit]', { force: true });
  // Native player resolve can take a while (hidden-window resolve).
  await page.waitForSelector('.screen-frame[data-slot="0"] .nv-main', { timeout: 90000 });
  await page.click('.screen-frame[data-slot="0"] .screen', { force: true });
  // Wait until actually playing.
  let playing = false;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(2500);
    const t = await page.evaluate(() => { const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main'); return v ? v.currentTime : -1; });
    if (t > 5) { playing = true; break; }
  }
  check('kick vod playing', playing === true);
  // Wait for first chat rows.
  let snap1 = null;
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(5000);
    snap1 = await page.evaluate(() => ({
      status: (document.querySelector('.vod-chat-status') || {}).textContent || 'NONE',
      rows: document.querySelectorAll('.vod-chat-list .vc-row').length
    }));
    if (snap1.rows > 0) break;
  }
  check('kick vod chat backfill loads', snap1 && snap1.rows > 0, JSON.stringify(snap1));
  // The freeze test: header time must advance as the video plays.
  await page.waitForTimeout(25000);
  const snap2 = await page.evaluate(() => ({
    status: (document.querySelector('.vod-chat-status') || {}).textContent || 'NONE',
    rows: document.querySelectorAll('.vod-chat-list .vc-row').length
  }));
  const t1 = toSec(snap1.status), t2 = toSec(snap2.status);
  check('kick vod chat follows playback (header advances)', t1 != null && t2 != null && (t2 - t1) >= 10, JSON.stringify({ snap1, snap2 }));
  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-VODCHAT-KICK: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
