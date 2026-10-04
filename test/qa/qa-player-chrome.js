// Local file player chrome: the control bar stays inside the slot with chat
// shown or hidden (wide slots), and there is one progress line, not two.
// Usage: node test/qa/qa-player-chrome.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-chrome'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-chrome-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const FILE = path.join(MEDIA, 'Wide.Movie.mkv');
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 400) : '')); };
(async () => {
  // A scope (2.39:1) file like most films, with AC-3 sound.
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x800:rate=24', '-f', 'lavfi', '-i', 'sine', '-t', '120', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', FILE]);
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const bin = process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const args = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 2000, height: 900 }); await page.waitForTimeout(2500);
  if (process.env.HEAT) await page.evaluate(() => localStorage.setItem('deck_heat_strip', '1'));
  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), FILE);
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.t > 1; }, null, { timeout: 25000 }).catch(() => {});
  const measure = () => page.evaluate(() => {
    const v = document.querySelector('video.nv-main'); const w = v && v.closest('.nv-wrap'); const bar = w && w.querySelector('.nv-bar');
    const sc = w && w.closest('.screen-frame');
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), h: Math.round(b.height), w: Math.round(b.width) }; };
    // Thin horizontal strips in the slot (progress lines) other than the bar's own.
    const strips = sc ? Array.from(sc.querySelectorAll('*')).filter(e => { if (bar && bar.contains(e)) return false; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return !e.closest('.pl-fix') && e.tagName !== 'INPUT' && b.height > 0 && b.height <= 6 && b.width > 40 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0; }).map(e => e.className || e.id || e.tagName) : [];
    const chip = w && w.querySelector('.pl-fix'); const tb = sc && sc.querySelector('.slot-toolbar, .slot-tools, .slot-actions');
    return { wrap: r(w), bar: r(bar), screen: r(sc), strips, chip: r(chip) };
  });
  await page.evaluate(() => { const w = document.querySelector('.nv-wrap'); if (w) w.classList.add('controls-visible'); });
  const shown = await measure();
  check('Chat shown: control bar inside the slot', shown.bar && shown.screen && shown.bar.b <= shown.screen.b + 1, JSON.stringify(shown));
  await page.screenshot({ path: path.join(OUT, 'chrome-1-chat.png') });
  await page.evaluate(() => document.getElementById('chatToggle').click());
  await page.waitForTimeout(6000);   // replay heat paints every 2 s
  await page.evaluate(() => { const w = document.querySelector('.nv-wrap'); if (w) w.classList.add('controls-visible'); });
  const hidden = await measure();
  check('Chat hidden: control bar inside the slot', hidden.bar && hidden.screen && hidden.bar.b <= hidden.screen.b + 1 && hidden.wrap.h <= hidden.screen.h + 1, JSON.stringify(hidden));
  check('Conversion chip sits top-centre, clear of the slot buttons and subtitles', hidden.chip && hidden.chip.t < hidden.screen.t + 40 && Math.abs((hidden.chip.l + hidden.chip.w / 2) - (hidden.screen.l + hidden.screen.w / 2)) < 30, JSON.stringify(hidden.chip) + ' ' + JSON.stringify(hidden.screen));
  check('No extra progress line under the bar', hidden.strips.length === 0, JSON.stringify(hidden.strips));
  await page.screenshot({ path: path.join(OUT, 'chrome-2-nochat.png') });
  if (false) console.log('PROBE', await page.evaluate(() => { const b = document.querySelector('.nv-bar').getBoundingClientRect(); const out = []; for (let y = b.bottom; y < b.bottom + 14; y += 2) { let e = document.elementFromPoint(b.left + 20, y); const chain = []; while (e && chain.length < 4) { chain.push((e.tagName + '.' + String(e.className).replace(/ /g, '.') + '#' + e.id).slice(0, 80)); e = e.parentElement; } out.push(Math.round(y) + ': ' + chain.join(' < ')); } return out.join('\n'); }));
  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
