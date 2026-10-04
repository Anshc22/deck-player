// Checks: local files open by real path, resume + Continue watching survive a
// restart (local files in their own row, with a frame thumbnail), embedded
// MKV subtitles extract, OpenSubtitles download attaches + saves a sidecar
// (OpenSubtitles is faked in the main process — no key or network needed),
// and a missing file shows a clear card instead of an endless spinner.
// Needs ffmpeg / ffprobe on PATH (sample media is generated).
// Usage: node test/qa/qa-local-media.js   (DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-local-media'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-local-media-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const MP4 = path.join(MEDIA, 'Sample.Show.S01E01.1080p.x265-GRP[site].mp4');
const MKV = path.join(MEDIA, 'Sample.Show.S01E02.1080p.mkv');
const GONE = path.join(MEDIA, 'Gone.Movie.2020.mp4');
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 200) : '')); };

function makeMedia() {
  const ff = (args) => cp.execFileSync('ffmpeg', ['-v', 'error', '-y'].concat(args));
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '90', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', MP4]);
  const srt = path.join(MEDIA, 'embedded.srt');
  fs.writeFileSync(srt, '1\n00:00:01,000 --> 00:01:20,000\nEmbedded English line\n');
  ff(['-f', 'lavfi', '-i', 'smptehdbars=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=330', '-i', srt, '-t', '90',
    '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt', '-metadata:s:s:0', 'language=eng', MKV]);
  fs.unlinkSync(srt);
  fs.copyFileSync(MP4, GONE);
}

async function launch() {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const bin = exe || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const base = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: exe ? base : base.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(2500);
  return { app, page };
}

(async () => {
  makeMedia();
  let { app, page } = await launch();
  // 1. File picker (input) with real files → file:// route, not a blob.
  await page.setInputFiles('#fileInput', [MP4, MKV]);
  await page.waitForFunction(() => { const t = __deck25.slotTime(0); return t && t.ready >= 2; }, null, { timeout: 15000 }).catch(() => {});
  const info = await page.evaluate(() => __deck25.slotInfo(0));
  check('File picker opens by real path', info && /^file:\/\//.test(info.url) && !info.blob && !!info.file, JSON.stringify(info));
  const q = await page.evaluate(() => [...document.querySelectorAll('#queueList .queue-item')].map(r => r.title));
  check('Second picked file is queued by path', q.length === 1 && /S01E02/.test(q[0]), JSON.stringify(q));
  await page.evaluate(() => { const v = document.querySelector('.nv-main'); v.currentTime = 40; v.play(); });
  await page.waitForTimeout(5000);
  const rm = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_resume_v1') || '{}'));
  const key = Object.keys(rm).find(k => /S01E01/.test(k));
  check('Resume entry keeps a loadable file URL', key && rm[key].u === key && rm[key].t >= 38, JSON.stringify(rm));
  await app.close();

  // 2. Restart: Continue watching shows the file in its own row with a thumbnail; click resumes.
  ({ app, page } = await launch());
  await page.waitForSelector('#continueLocalList .continue-card', { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => !!document.querySelector('#continueLocalList .continue-card img.cc-thumb'), null, { timeout: 20000 }).catch(() => {});
  const cw = await page.evaluate(() => ({
    online: document.querySelectorAll('#continueList .continue-card:not(.cc-live)').length,
    local: [...document.querySelectorAll('#continueLocalList .continue-card')].map(c => ({ label: c.querySelector('.cc-label').textContent, img: !!c.querySelector('img.cc-thumb'), reveal: !!c.querySelector('.cc-reveal') }))
  }));
  check('Local file is in its own Continue watching row', cw.local.length === 1 && cw.online === 0, JSON.stringify(cw));
  check('Local card has a frame thumbnail + Show in folder', cw.local[0] && cw.local[0].img && cw.local[0].reveal, JSON.stringify(cw.local));
  check('Local card shows a clean name', cw.local[0] && cw.local[0].label === 'Sample Show · S01E01', cw.local[0] && cw.local[0].label);
  const qi = await page.evaluate(() => [...document.querySelectorAll('#queueList .queue-item')].map(r => !!r.querySelector('img.q-thumb')));
  check('Queued local file keeps working after restart (thumbnail)', qi.length === 1 && qi[0], JSON.stringify(qi));
  await page.click('#continueLocalList .continue-card');
  await page.waitForFunction(() => { const t = __deck25.slotTime(0); return t && t.t > 30; }, null, { timeout: 15000 }).catch(() => {});
  const t = await page.evaluate(() => __deck25.slotTime(0));
  check('Clicking the card resumes where it stopped', t && t.t > 30, JSON.stringify(t));
  check('Native bar has Show in folder', await page.evaluate(() => !!document.querySelector('.nv-bar .nv-reveal')));

  // 3. Embedded subtitles from the MKV.
  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), MKV);
  await page.waitForFunction(() => { const t = __deck25.slotTime(0); return t && t.ready >= 2; }, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => __deck25.subCfgSet({ key: '' }));
  await page.evaluate(() => __deck25.subOpen());
  await page.click('#subEmbed');
  await page.waitForFunction(() => __deck25.subTracks(0).length > 0, null, { timeout: 20000 }).catch(() => {});
  const tr = await page.evaluate(() => __deck25.subTracks(0));
  check('Extract embedded attaches the MKV track', tr.length === 1 && /Embedded/.test(tr[0].label) && tr[0].showing, JSON.stringify(tr));
  await page.click('#subClose');

  // 4. OpenSubtitles search + download (faked in main).
  await app.evaluate(() => {
    const real = global.fetch;
    const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    global.fetch = async (url, opts) => {
      const u = String(url);
      if (u.startsWith('https://api.opensubtitles.com/api/v1/subtitles')) { global.__qaSearch = u; return J({ data: [{ id: '1', attributes: { release: 'Sample.Show.S01E02.WEB', language: 'en', download_count: 5, files: [{ file_id: 4242, file_name: 'a.srt' }] } }] }); }
      if (u.endsWith('/download')) { global.__qaDl = opts && opts.body; return J({ link: 'https://dl.example.test/a.srt', file_name: 'a.srt', remaining: 9 }); }
      if (u === 'https://dl.example.test/a.srt') return new Response('1\n00:00:00,500 --> 00:01:00,000\nDownloaded line\n', { status: 200 });
      return real(url, opts);
    };
  });
  await page.evaluate(() => __deck25.subCfgSet({ key: 'qa-key' }));
  await page.evaluate(() => __deck25.subOpen());
  await page.click('#subSearch');   // (opens without auto-search: a track is already attached)
  await page.waitForSelector('#subResults .sub-dl', { timeout: 10000 }).catch(() => {});
  const surl = await app.evaluate(() => global.__qaSearch || '');
  check('Search uses the cleaned title + season / episode', /query=sample%20show/.test(surl) && /season_number=1/.test(surl) && /episode_number=2/.test(surl), surl);
  await page.click('#subResults .sub-dl');
  await page.waitForFunction(() => /Subtitles on/.test(document.getElementById('subStatus').textContent), null, { timeout: 10000 }).catch(() => {});
  const st = await page.evaluate(() => document.getElementById('subStatus').textContent);
  const dl = await app.evaluate(() => global.__qaDl || '');
  check('Download attaches the subtitle', /Subtitles on/.test(st) && /4242/.test(dl), st);
  const side = path.join(MEDIA, 'Sample.Show.S01E02.1080p.en.srt');
  check('Downloaded subtitle saved next to the video', fs.existsSync(side) && /Downloaded line/.test(fs.readFileSync(side, 'utf8')), side);
  await page.screenshot({ path: path.join(OUT, 'qa-local-media-subs.png') });
  await page.click('#subClose');

  // 5. Missing file → clear card, no endless spinner.
  fs.unlinkSync(GONE);
  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), GONE);
  await page.waitForFunction(() => document.querySelector('.screen-frame[data-slot="0"]').classList.contains('offline'), null, { timeout: 10000 }).catch(() => {});
  const card = await page.evaluate(() => { const f = document.querySelector('.screen-frame[data-slot="0"]'); const o = f.querySelector('.slot-offline'); return { off: f.classList.contains('offline'), title: o && o.querySelector('.so-title').textContent, msg: o && o.querySelector('.so-msg').textContent, reveal: o && !o.querySelector('.so-reveal').hidden }; });
  check('Missing file shows a clear card', card.off && /Can.t play this file/.test(card.title) && /moved, renamed or deleted/.test(card.msg) && card.reveal, JSON.stringify(card));
  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
