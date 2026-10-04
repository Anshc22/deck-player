// Verify: chapter nav + copy, daily sleep, VOD catch-up wiring.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-feats';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push(!!ok);
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + String(detail).slice(0, 220) : ''));
}
const YT = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- 1. Chapter strip: 60 chapters + nav buttons (via paint seam) ----
  const strip = await page.evaluate(() => {
    const ch = Array.from({ length: 60 }, (_, k) => ({ t: k * 120, title: 'Chapter ' + (k + 1) }));
    const ok = window.__deck25.chapterStripPaint(0, ch, false, 'testvid');
    const st = document.querySelector('.screen-frame[data-slot="0"] .deck-chapters');
    if (!st) return 'no-strip';
    return { painted: ok, ch: st.querySelectorAll('button[data-t]').length, nav: st.querySelectorAll('button.chap-nav').length };
  });
  check('60 chapters painted', strip.painted === true && strip.ch === 60, JSON.stringify(strip));
  check('prev/next nav buttons present', strip.nav === 2, JSON.stringify(strip));

  // ---- 2. Chapter step via shortcut seam (single evaluate: no timer can interleave) ----
  const steps = await page.evaluate(() => {
    const out = {};
    window.__deck25.chapterTestTime(0, 300);
    out.runNext = window.__deckShortcuts.run('chapter-next');
    const btns = Array.from(document.querySelectorAll('.screen-frame[data-slot="0"] .deck-chapters button[data-t]'));
    out.onNext = btns.findIndex(function (b) { return b.classList.contains('on'); });
    out.runPrev = window.__deckShortcuts.run('chapter-prev');
    out.onPrev = btns.findIndex(function (b) { return b.classList.contains('on'); });
    out.err = document.getElementById('errorLine').textContent;
    return out;
  });
  check('chapter-next jumps (t=300 -> 360)', steps.runNext === true && steps.onNext === 3, JSON.stringify(steps));
  check('chapter-prev jumps back (-> 240)', steps.runPrev === true && steps.onPrev === 2, JSON.stringify(steps));
  const defs = await page.evaluate(() => window.__deckShortcuts.list().filter(d => /^chapter-/.test(d.id)));
  check('shortcuts registered with defaults', defs.length === 2 && defs.every(d => d.combo), JSON.stringify(defs));

  // ---- 3. Chapters modal has Copy ----
  const modal = await page.evaluate(() => {
    const ch = [{ t: 0, title: 'Intro' }, { t: 65, title: 'Main' }];
    window.__deck25.chaptersModal('Test chapters', ch, 0);
    const bd = document.getElementById('chaptersModal');
    if (!bd) return 'no-modal';
    const rows = bd.querySelectorAll('.recap-row').length;
    const copy = !!bd.querySelector('#chaptersCopy');
    bd.remove();
    return { rows, copy };
  });
  check('chapters modal lists rows + Copy', modal.rows === 2 && modal.copy === true, JSON.stringify(modal));

  // ---- 4. Daily sleep fires ----
  await page.evaluate(() => { window.__deck25.sleepFadeSecs(0); window.__deck25.sleepDaily('00:00'); });
  const got = await page.evaluate(() => window.__deck25.sleepDaily());
  check('daily sleep stored', got === '00:00', got);
  await page.evaluate(() => window.__deck25.sleepDailyCheck());
  await page.waitForTimeout(800);
  const fired = await page.evaluate(() => ({
    err: document.getElementById('errorLine').textContent,
    firedKey: (() => { try { return localStorage.getItem('deck_sleep_daily_fired'); } catch (e) { return '?'; } })()
  }));
  check('daily sleep fires past time', /bedtime/.test(fired.err), fired.err.slice(0, 100));
  const today = new Date();
  const ymd = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  check('fire recorded once per day', fired.firedKey === ymd, fired.firedKey);
  await page.evaluate(() => window.__deck25.sleepDaily(''));
  check('daily sleep cleared', (await page.evaluate(() => window.__deck25.sleepDaily())) === '');

  // ---- 5. VOD catch-up wiring (no network: empty browser) ----
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(400);
  await page.evaluate(() => { try { document.getElementById('vodBrowserBtn').click(); } catch (e) {} });
  await page.waitForSelector('#vodBrowser.open', { timeout: 15000 }).catch(() => {});
  const vb = await page.evaluate(() => {
    const btn = document.querySelector('#vodBrowser .vb-catchup');
    if (!btn) return 'no-btn';
    btn.click();
    return document.getElementById('errorLine').textContent;
  });
  check('catch-up button exists, empty list messaged', /Nothing here/.test(vb), vb.slice(0, 100));

  await app.close().catch(() => {});
  const failed = results.filter(r => !r);
  console.log('\n==== VERIFY-FEATS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
