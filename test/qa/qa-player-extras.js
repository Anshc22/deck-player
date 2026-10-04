// Player extras: AUD opens an audio menu (one AC-3 track played through
// ffmpeg: volume to 200 %, delay), subtitle style (fonts, colour, bold,
// edge, background, position) reaches the cues, and in fullscreen the
// cursor hides when the mouse is still and returns when it moves.
// Usage: node test/qa/qa-player-extras.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-extras'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-extras-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const FILE = path.join(MEDIA, 'Film.2024.1080p.mkv');
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
(async () => {
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x536:rate=24', '-f', 'lavfi', '-i', 'sine', '-t', '120', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', '-ac', '6', FILE]);
  fs.writeFileSync(path.join(MEDIA, 'Film.2024.1080p.en.srt'), '1\n00:00:00,000 --> 00:10:00,000\nHave a seat.\n');
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const bin = process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const args = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1500, height: 900 }); await page.waitForTimeout(2500);
  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), FILE);
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.bridge && x.t > 1; }, null, { timeout: 25000 }).catch(() => {});

  // 1. AUD → audio menu.
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('.nv-bar button')).find(x => x.classList.contains('nv-aud')); b.click(); });
  await page.waitForTimeout(400);
  const aud = await page.evaluate(() => { const m = document.querySelector('.px-aud'); return m ? { tracks: Array.from(m.querySelectorAll('.px-trk')).map(b => b.textContent), note: (m.querySelector('.px-note') || {}).textContent || '' } : null; });
  check('AUD opens the audio menu (one AC-3 track, says why ffmpeg)', aud && aud.tracks.length === 1 && /AC-3/.test(aud.tracks[0]) && /ffmpeg/.test(aud.note), JSON.stringify(aud));
  await page.screenshot({ path: path.join(OUT, 'px-1-aud.png') });
  await page.evaluate(() => { const r = document.querySelector('.px-aud [data-px="vol"]'); r.value = 150; r.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.px-aud [data-ad="50"]').click(); document.querySelector('.px-aud [data-ad="50"]').click(); });
  const vs = await page.evaluate(() => ({ v: __deck25.plVolState(0), d: document.querySelector('.px-aud .pl-m-step b').textContent }));
  check('Menu volume goes past 100 % and audio delay steps', Math.abs(vs.v.boost - 1.5) < 0.01 && /100 ms/.test(vs.d), JSON.stringify(vs));
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('.nv-bar button')).find(x => x.classList.contains('nv-aud')); b.click(); });
  check('AUD again closes the menu', await page.evaluate(() => !document.querySelector('.px-aud')));

  // 2. Subtitle style.
  await page.waitForFunction(() => __deck25.subTracks(0).some(t => t.showing), null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => __deck25.subOpen());
  await page.waitForSelector('.px-style select[data-pxs="subFont"] optgroup option', { timeout: 8000 }).catch(() => {});
  const fonts = await page.evaluate(() => Array.from(document.querySelectorAll('.px-style select[data-pxs="subFont"] option')).map(o => o.value));
  check('Font list has this PC\'s fonts', fonts.length >= 8 && fonts.includes('DejaVu Serif'), fonts.length + ': ' + fonts.join(', '));
  await page.click('.px-style select[data-pxs="subFont"]');
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  const all = await page.evaluate(() => document.querySelectorAll('.px-style select[data-pxs="subFont"] optgroup option').length);
  check('Opening the list loads every installed font', all > fonts.length - 5, all + ' vs ' + (fonts.length - 5));
  await page.selectOption('.px-style select[data-pxs="subFont"]', 'DejaVu Serif');
  await page.click('.px-style [data-col="#ffff00"]');
  await page.click('.px-style [data-tg="subBold"]');
  await page.selectOption('.px-style select[data-pxs="subEdge"]', 'outline');
  await page.selectOption('.px-style select[data-pxs="subBg"]', '0');
  await page.evaluate(() => { const r = document.querySelector('.px-style [data-pxs="subScale"]'); r.value = 140; r.dispatchEvent(new Event('input', { bubbles: true })); const u = document.querySelector('.px-style [data-pxs="subUp"]'); u.value = 2; u.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300);
  const cue = await page.evaluate(() => ({ css: document.getElementById('plCueStyle').textContent, line: (function() { const v = document.querySelector('.nv-main'); for (const t of v.textTracks) if (t.mode === 'showing' && t.cues && t.cues[0]) return t.cues[0].line; return null; })(), prev: getComputedStyle(document.querySelector('.px-prev span')).fontFamily }));
  check('Style reaches the subtitles (font, colour, bold, outline, no box, size, position)', /DejaVu Serif/.test(cue.css) && /rgba\(255,255,0,1\.00\)/.test(cue.css) && /font-weight:700/.test(cue.css) && /text-shadow:-1px -1px 0/.test(cue.css) && /background:transparent/.test(cue.css) && /font-size:140%/.test(cue.css) && cue.line === -3 && /DejaVu Serif/.test(cue.prev), JSON.stringify(cue));
  await page.evaluate(() => document.querySelector('.px-style').scrollIntoView());
  await page.screenshot({ path: path.join(OUT, 'px-2-style.png') });
  await page.click('#subClose');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'px-3-styled-subs.png') });

  // 3. Fullscreen: cursor hides when idle, returns on movement.
  await page.mouse.move(700, 400);
  await page.evaluate(() => __deck25.plKey('f'));
  await page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 5000 }).catch(() => {});
  await page.mouse.move(720, 420);
  await page.waitForTimeout(2600);
  const idle = await page.evaluate(() => ({ fs: !!document.fullscreenElement, idle: __deck25.pxIdle(), cur: getComputedStyle(document.querySelector('.nv-main')).cursor }));
  check('Fullscreen: cursor hides after 2 s still', idle.fs && idle.idle && idle.cur === 'none', JSON.stringify(idle));
  await page.mouse.move(760, 460);
  await page.waitForTimeout(150);
  const back = await page.evaluate(() => ({ idle: __deck25.pxIdle(), cur: getComputedStyle(document.querySelector('.nv-main')).cursor }));
  check('Moving the mouse brings the cursor back', !back.idle && back.cur !== 'none', JSON.stringify(back));
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForTimeout(500);
  check('Leaving fullscreen keeps the cursor', await page.evaluate(() => !__deck25.pxIdle()));

  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
