// Verify: 60-chapter strip overflows with a usable horizontal scrollbar (real app CSS).
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-chapstrip';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(() => {
    const fr = document.querySelector('.screen-frame[data-slot="0"]');
    const scr = fr.querySelector('.screen');
    const strip = document.createElement('div');
    strip.className = 'deck-chapters';
    strip.id = 'dbgStrip';
    let h = '<span class="ai-tag">AI</span>';
    for (let k = 0; k < 60; k++) h += '<button type="button" data-t="' + (k * 120) + '">Chapter ' + (k + 1) + ' with a long title</button>';
    strip.innerHTML = h;
    fr.insertBefore(strip, scr.nextSibling);
    const cs = getComputedStyle(strip);
    return {
      n: strip.querySelectorAll('button').length,
      scrollW: strip.scrollWidth, clientW: strip.clientWidth,
      overflowX: cs.overflowX,
      canScroll: strip.scrollWidth > strip.clientWidth + 4
    };
  });
  console.log('strip60:', JSON.stringify(r));
  console.log(r && r.canScroll && r.n === 60 ? 'PASS | 60-chapter strip overflows (scrollbar active)' : 'FAIL | no overflow');
  // Scroll to the end: last chapter reachable.
  const end = await page.evaluate(() => {
    const strip = document.getElementById('dbgStrip');
    strip.scrollLeft = strip.scrollWidth;
    const last = strip.querySelectorAll('button')[59];
    const lr = last.getBoundingClientRect(), sr = strip.getBoundingClientRect();
    return { scrolled: strip.scrollLeft > 0, lastVisible: lr.right <= sr.right + 2 };
  });
  console.log('end:', JSON.stringify(end));
  console.log(end.scrolled && end.lastVisible ? 'PASS | last chapter reachable by scroll' : 'FAIL | cannot reach end');
  await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'chap-strip60.png') }).catch(() => {});
  await app.close().catch(() => {});
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
