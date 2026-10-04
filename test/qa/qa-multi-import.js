// Importing several local files: every one lands in the media queue (the
// playing one included), in name order, and the first plays.
// Usage: node test/qa/qa-multi-import.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-multi'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-multi-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 400) : '')); };
(async () => {
  const names = ['Show.S01E10.mkv', 'Show.S01E02.mkv', 'Show.S01E01.mkv', 'Show.S01E03.mp4'];
  const files = names.map(n => path.join(MEDIA, n));
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10', '-t', '5', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', files[0]]);
  files.slice(1).forEach(f => fs.copyFileSync(files[0], f));
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const bin = process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const args = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(2500);
  // Dialog order: E10 first, like Windows hands back the clicked file first.
  await page.evaluate((p) => __deck25.openLocalPaths(p, 0), files);
  await page.waitForTimeout(2500);
  const q = await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || 'null'); const items = Array.isArray(v) ? v : (v && v.items) || []; return { urls: items.map(x => decodeURIComponent(x.url).split('/').pop()), index: v && v.index, slot: (document.querySelector('.screen-frame[data-slot="0"] video') || {}).src || '' }; });
  check('All 4 files are in the queue, in name order', JSON.stringify(q.urls) === JSON.stringify(['Show.S01E01.mkv', 'Show.S01E02.mkv', 'Show.S01E03.mp4', 'Show.S01E10.mkv']), JSON.stringify(q));
  check('The first one plays and is the current queue item', /Show\.S01E01\.mkv/.test(decodeURIComponent(q.slot)) && q.index === 0, JSON.stringify(q));
  await page.evaluate((p) => __deck25.openLocalPaths(p, 0), files.slice(0, 2));
  await page.waitForTimeout(800);
  const q2 = await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || 'null'); return ((Array.isArray(v) ? v : v.items) || []).length; });
  check('Importing files already queued does not duplicate them', q2 === 4, q2);
  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
