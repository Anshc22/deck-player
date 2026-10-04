// Chapters strip follows playback (offline, synthetic frame).
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-chap'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const r = await page.evaluate(() => {
    const out = {};
    const fr = document.querySelector('.screen-frame[data-slot="0"]');
    if (!fr) return { noFrame: true };
    const strip = document.createElement('div');
    strip.className = 'deck-chapters';
    strip.id = 'qaChapStrip';
    [0, 60, 120].forEach((t, j) => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.t = String(t); b.textContent = 'C' + j;
      strip.appendChild(b);
    });
    fr.appendChild(strip);
    const prev = window.__deck25.chapterTestTime(0, 75);
    out.setter = prev;
    out.pos = window.__deck25.chapterPos(0);
    window.__deck25.chapterPaint(0);
    const btns = Array.from(fr.querySelectorAll('.deck-chapters button'));
    out.idx75 = btns.findIndex(b => b.classList.contains('on'));
    window.__deck25.chapterPaint(0, 130);
    out.idx130 = btns.findIndex(b => b.classList.contains('on'));
    window.__deck25.chapterTestTime(0, null);
    window.__deck25.chapterPaint(0);
    out.idxNeg = btns.filter(b => b.classList.contains('on')).length;
    if (prev != null) window.__deck25.chapterTestTime(0, prev);
    strip.remove();
    return out;
  });
  console.log(JSON.stringify(r));
  await page.waitForTimeout(2200);
  console.log('errors:', JSON.stringify(errs.slice(0, 4)));
  await app.close();
  const ok = r.pos === 75 && r.idx75 === 1 && r.idx130 === 2 && r.idxNeg === 0 && errs.length === 0;
  console.log(ok ? 'CHAPTERS OK' : 'CHAPTERS FAIL');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
