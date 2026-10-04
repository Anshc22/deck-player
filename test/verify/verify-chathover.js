// Single-slot check: hover-pause must freeze the replay list (no scroll yank,
// rows/links stay in the DOM) instead of fighting the reader.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-chathover-lite');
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
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 180)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=cnU8ocJmRVA');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  let rows = 0;
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(4000);
    rows = await page.evaluate(() => document.querySelectorAll('.vod-chat-list .vc-row').length);
    if (rows > 5) break;
  }
  check('youtube vod replay rows load', rows > 5, 'rows=' + rows);

  if (rows > 5) {
    const base = await page.evaluate(() => {
      const l = document.querySelector('.vod-chat-list');
      l.scrollTop = 0;
      const row = document.querySelector('.vod-chat-list .vc-row');
      if (row) row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
      return { scrollTop: l.scrollTop };
    });
    // Re-assert the hover each tick: the 4s re-render replaces the row nodes,
    // which can drop the app's hover state between checks.
    let paused = false, st = null;
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(1500);
      st = await page.evaluate(() => {
        const l = document.querySelector('.vod-chat-list');
        const row = document.querySelector('.vod-chat-list .vc-row');
        if (row) row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
        return { scrollTop: l ? l.scrollTop : -1, rows: document.querySelectorAll('.vod-chat-list .vc-row').length, paused: !!document.querySelector('.vod-chat-paused') };
      });
      if (st.paused) { paused = true; break; }
    }
    check('hover-pause notice appears while reading', paused === true, JSON.stringify(st));
    await page.waitForTimeout(6000); // 2+ rerender ticks while hovering
    const st2 = await page.evaluate(() => {
      const l = document.querySelector('.vod-chat-list');
      return { scrollTop: l ? l.scrollTop : -1, rows: document.querySelectorAll('.vod-chat-list .vc-row').length };
    });
    check('scroll not yanked while hover-paused', st2.scrollTop === 0, 'scrollTop=' + st2.scrollTop);
    check('rows survive hover-pause rerenders', st2.rows > 0, 'rows=' + st2.rows);

    // Release hover -> normal follow behaviour returns (notice gone).
    await page.evaluate(() => {
      const cb = document.getElementById('chatBody');
      if (cb) cb.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
    });
    await page.waitForTimeout(1200);
    const released = await page.evaluate(() => !!document.querySelector('.vod-chat-paused'));
    check('notice clears when the pointer leaves', released === false);
  }

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-CHATHOVER-LITE: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
