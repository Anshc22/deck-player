const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-vodchat';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // --- YouTube VOD replay at a mid-video point (paused) ---
  // cnU8ocJmRVA = past livestream WITH chat replay enabled (49 min).
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=cnU8ocJmRVA');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(6000);
  // Seek to ~120s and pause (mirrors the user's paused-at-3:05 case).
  await page.evaluate(() => {
    const fr = document.querySelector('.screen-frame[data-slot="0"] iframe');
    if (fr) {
      fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [120, true] }), '*');
      setTimeout(() => fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'), 2500);
    }
  });
  // Wait for initial fetch + fast-forward catch-up.
  let yt = null;
  for (let i = 0; i < 14; i++) {
    await page.waitForTimeout(5000);
    yt = await page.evaluate(() => ({
      status: (document.querySelector('.vod-chat-status') || {}).textContent || 'NONE',
      rows: document.querySelectorAll('.vod-chat-list .vc-row').length,
      lastT: (() => {
        const els = document.querySelectorAll('.vod-chat-list .vc-row');
        return els.length;
      })()
    }));
    if (yt.rows > 5 && !/Play the video/.test(yt.status)) break;
  }
  check('youtube vod replay loads while paused (no "play to sync")', yt && yt.rows > 5 && !/Play the video/.test(yt.status), JSON.stringify(yt));
  // Rows should be near the 2:00 playhead, not stuck at 0.
  const times = await page.evaluate(() => {
    return document.querySelector('.vod-chat-status').textContent;
  });
  check('youtube replay header shows ~2:00 position', /2:0\d/.test(times), times);

  // Scroll preservation: scroll up, wait a tick, must stay.
  await page.evaluate(() => { const l = document.querySelector('.vod-chat-list'); if (l) l.scrollTop = 0; });
  await page.waitForTimeout(7000);
  const sc = await page.evaluate(() => { const l = document.querySelector('.vod-chat-list'); return l ? l.scrollTop : -1; });
  check('panel preserves reading scroll (no yank to bottom)', sc === 0, 'scrollTop=' + sc);
  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-VODCHAT-YT: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
