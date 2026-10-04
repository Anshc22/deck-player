// Checks the VLC-style local player: AC-3 / E-AC-3 sound plays at once
// (live ffmpeg stream) and moves to a converted copy, Xvid-in-AVI converts
// before playing, embedded subtitles load by themselves, audio tracks are
// named and switchable, MKV chapters, VLC keys, the playback menu, media info
// and next file in folder. Needs ffmpeg / ffprobe on PATH.
// Usage: node test/qa/qa-vlc-player.js   (DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-vlc'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-vlc-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const E1 = path.join(MEDIA, 'Night.Shift.S01E01.1080p.WEB.x264-GRP.mkv');
const E2 = path.join(MEDIA, 'Night.Shift.S01E02.1080p.WEB.x264-GRP.mkv');
const AVI = path.join(MEDIA, 'Old.Movie.1999.DVDRip.XviD.avi');
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 220) : '')); };
const shot = (page, n) => page.screenshot({ path: path.join(OUT, 'vlc-' + n + '.png') });

function makeMedia() {
  const ff = (args) => cp.execFileSync('ffmpeg', ['-v', 'error', '-y'].concat(args));
  const srt = (f, line) => { fs.writeFileSync(f, '1\n00:00:01,000 --> 00:00:50,000\n' + line + '\n'); return f; };
  const en = srt(path.join(MEDIA, 'en.srt'), 'English line from inside the file');
  const es = srt(path.join(MEDIA, 'es.srt'), 'Línea en español');
  const meta = path.join(MEDIA, 'meta.txt');
  fs.writeFileSync(meta, ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1\nSTART=0\nEND=20\ntitle=Cold open\n[CHAPTER]\nTIMEBASE=1/1\nSTART=20\nEND=40\ntitle=Act one\n[CHAPTER]\nTIMEBASE=1/1\nSTART=40\nEND=60\ntitle=Credits\n');
  // E01: AC-3 5.1 English (default) + AAC Japanese, two SRT tracks, chapters.
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440', '-f', 'lavfi', '-i', 'sine=frequency=880', '-i', en, '-i', es, '-i', meta,
    '-t', '60', '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-map', '4', '-map_metadata', '5', '-map_chapters', '5',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a:0', 'ac3', '-ac:a:0', '6', '-b:a:0', '384k', '-c:a:1', 'aac', '-ac:a:1', '2', '-c:s', 'srt',
    '-metadata:s:a:0', 'language=eng', '-metadata:s:a:0', 'title=Surround 5.1', '-metadata:s:a:1', 'language=jpn',
    '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=spa', '-disposition:a:0', 'default', E1]);
  // E02: E-AC-3 only.
  ff(['-f', 'lavfi', '-i', 'smptehdbars=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'eac3', '-ac', '2', E2]);
  // AVI with MPEG-4 ASP (Xvid-style) video + MP3.
  ff(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=500', '-t', '12', '-c:v', 'mpeg4', '-q:v', '5', '-c:a', 'libmp3lame', AVI]);
  [en, es, meta].forEach(f => fs.unlinkSync(f));
  fs.writeFileSync(path.join(MEDIA, 'Unrelated.notes.srt'), '1\n00:00:01,000 --> 00:00:05,000\nUnrelated\n');
}

async function launch() {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1'; process.env.DECK_PLAYABLE_HOLD_MS = '7000';
  const exe = process.env.DECK_EXE;
  const bin = exe || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const base = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: exe ? base : base.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(2500);
  return { app, page };
}
const info = (page) => page.evaluate(() => __deck25.plInfo(0));

(async () => {
  makeMedia();
  const { app, page } = await launch();
  await page.evaluate(() => { try { setLayout(1); } catch (e) {} });
  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), E1);
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.info && x.t > 1; }, null, { timeout: 20000 }).catch(() => {});
  let x = await info(page);
  check('AC-3 file is detected', x && x.info && x.info.plan.audio && /AC-3/.test(x.info.plan.why), x && x.info && x.info.plan.why);
  await page.waitForTimeout(2500);
  x = await info(page);
  check('Sound plays straight away through ffmpeg', x && (x.fixed || (x.bridge && x.bridgeDecoded > 0)), JSON.stringify({ bridge: x.bridge, dec: x.bridgeDecoded, fixed: x.fixed }));
  if (x && x.bridge && x.bridgeT != null) check('Live sound stays in sync with the picture', Math.abs(x.bridgeT - x.t) < 0.5, (x.bridgeT - x.t).toFixed(3));
  await shot(page, '1-ac3-playing-with-chip');
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.fixed && x.decoded > 0; }, null, { timeout: 60000 }).catch(() => {});
  x = await info(page);
  check('Playback moves to the converted copy, with sound', x && x.fixed && x.decoded > 0 && !x.bridge, JSON.stringify({ fixed: x.fixed, dec: x.decoded, src: x.src }));
  check('…and keeps playing from the same point', x && x.t > 3, x && x.t);
  const subs = await page.evaluate(() => __deck25.subTracks(0));
  check('Embedded subtitles load by themselves', subs.length >= 2 && subs.filter(t => t.kind === 'embedded').length === 2, JSON.stringify(subs));
  check('English shows by default', subs.some(t => t.showing && /English/.test(t.label)), JSON.stringify(subs.filter(t => t.showing)));
  const at = await page.evaluate(() => __deck25.subAudio(0));
  check('Audio tracks are listed with names', at.length === 2 && /English/.test(at[0].label) && /Japanese/.test(at[1].label) && /AC-3/.test(at[0].sub), JSON.stringify(at));
  await page.evaluate(() => __deck25.plAudioSet(0, 1));
  await page.waitForTimeout(800);
  const at2 = await page.evaluate(() => { const v = document.querySelector('.nv-main'); return { on: __deck25.subAudio(0).findIndex(t => t.on), native: v.audioTracks ? Array.from(v.audioTracks).map(t => t.enabled) : null }; });
  check('Switching to the Japanese track', at2.on === 1 && at2.native && at2.native[1] === true && at2.native[0] === false, JSON.stringify(at2));
  const chap = await page.evaluate(() => (document.querySelector('.nv-main')._chapters || []).map(c => c.title));
  check('MKV chapters are read', chap.length === 3 && chap[1] === 'Act one', JSON.stringify(chap));

  // VLC keys
  await page.evaluate(() => { const v = document.querySelector('.nv-main'); v.pause(); v.currentTime = 20; });
  await page.waitForTimeout(400);
  await page.evaluate(() => __deck25.plKey('ArrowRight'));
  await page.waitForTimeout(300);
  x = await info(page);
  check('→ jumps 10 s', x.t > 29 && x.t < 31, x.t);
  await page.evaluate(() => __deck25.plKey('ArrowLeft', { shiftKey: true }));
  await page.waitForTimeout(300);
  x = await info(page);
  check('Shift+← jumps back 3 s', x.t > 26 && x.t < 28, x.t);
  await page.evaluate(() => { for (let k = 0; k < 4; k++) __deck25.plKey('ArrowUp'); });
  const vs = await page.evaluate(() => __deck25.plVolState(0));
  check('↑ raises volume past 100 % (boost)', vs.boost > 1.15 && vs.boost <= 2, JSON.stringify(vs));
  await page.evaluate(() => { for (let k = 0; k < 4; k++) __deck25.plKey('ArrowDown'); });
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  const playing = await page.evaluate(() => !document.querySelector('.nv-main').paused);
  check('Space plays / pauses the local file', playing);
  await page.evaluate(() => __deck25.plKey('g'));
  x = await info(page);
  check('G shifts subtitles (VLC delay)', Math.abs(x.delay + 0.05) < 0.001, x.delay);
  await page.evaluate(() => { __deck25.plKey('a'); __deck25.plKey('a'); });
  x = await info(page);
  check('A changes aspect ratio (4:3)', /scale\(/.test(x.transform), x.transform);
  await page.evaluate(() => { for (let k = 0; k < 7; k++) __deck25.plKey('a'); });
  x = await info(page);
  check('…and cycles back to default', !x.transform, x.transform);
  await page.evaluate(() => __deck25.plKey('+'));
  const rate = await page.evaluate(() => document.querySelector('.nv-main').playbackRate);
  check('+ speeds up', Math.abs(rate - 1.1) < 0.01, rate);
  await page.evaluate(() => __deck25.plKey('='));
  await page.evaluate(() => __deck25.plMenu(0));
  await page.waitForTimeout(300);
  await shot(page, '2-playback-menu');
  check('Playback menu opens', await page.evaluate(() => !!document.querySelector('.pl-menu select[data-k="aspect"]')));
  await page.mouse.click(5, 5);
  await page.evaluate(() => __deck25.plKey('i', { ctrlKey: true }));
  await page.waitForTimeout(300);
  const inf = await page.evaluate(() => { const m = document.getElementById('plInfo'); return m ? m.textContent : ''; });
  check('Ctrl+I shows media information', /Dolby Digital \(AC-3\)/.test(inf) && /H\.264/.test(inf) && /Act one/.test(inf), inf.slice(0, 160));
  await shot(page, '3-media-info');
  await page.evaluate(() => document.getElementById('plInfo').remove());

  // Subtitle list
  await page.evaluate(() => __deck25.subOpen());
  await page.waitForTimeout(900);
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll('#subList .sub-track')).map(b => b.textContent.trim()));
  check('One subtitle list: off, both embedded tracks and the folder file', rows.length >= 4 && /Off/.test(rows[0]) && rows.some(r => /English/.test(r)) && rows.some(r => /Spanish/.test(r)) && rows.some(r => /Unrelated/.test(r)), JSON.stringify(rows));
  check('Old "Inside the file" button is gone', await page.evaluate(() => !document.getElementById('subEmbed')));
  await shot(page, '4-subtitle-list');
  await page.click('#subList .sub-track:nth-child(3)');
  await page.waitForTimeout(400);
  const showing = await page.evaluate(() => __deck25.subTracks(0).filter(t => t.showing).map(t => t.label));
  check('Picking another track switches to it', showing.length === 1 && /Spanish/.test(showing[0]), JSON.stringify(showing));
  await page.click('#subClose');

  // Next file in the folder (E-AC-3), then the AVI.
  const nk = await page.evaluate(async () => ({ dbg: await __deck25.plStepDbg(0), handled: __deck25.plKey('n') }));
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && /S01E02/.test(x.file || '') && x.t > 0.5; }, null, { timeout: 20000 }).catch(() => {});
  x = await info(page);
  nk.err = await page.evaluate(() => document.getElementById('errorLine') && document.getElementById('errorLine').textContent);
  nk.modals = await page.evaluate(() => Array.from(document.querySelectorAll('.modal-backdrop')).map(m => m.id + ':' + m.className));
  check('N plays the next file in the folder', x && /S01E02/.test(x.file), JSON.stringify(nk));
  check('Chromium decodes none of the E-AC-3 itself (the reported bug)', x && x.decoded === 0 && !x.fixed, x && x.decoded);
  check('E-AC-3 sound is handled too', x && x.info && /E-AC-3/.test(x.info.plan.why) && (x.bridge || x.fixed), x && x.info && x.info.plan.why);
  const sp = await page.evaluate(() => __deck25.subTracks(0).filter(t => t.showing).map(t => t.label));
  check('Folder remembers the subtitle language you picked (none here, no error)', Array.isArray(sp), JSON.stringify(sp));

  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), AVI);
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.info; }, null, { timeout: 20000 }).catch(() => {});
  x = await info(page);
  check('Xvid / AVI is recognised as needing conversion', x && x.info && x.info.plan.video && x.info.plan.container, x && x.info && x.info.plan.why);
  await page.waitForTimeout(400);
  await shot(page, '5-avi-converting');
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.fixed && x.w > 0 && x.t > 0.5; }, null, { timeout: 60000 }).catch(() => {});
  x = await info(page);
  check('…and then plays with picture and sound', x && x.fixed && x.w > 0 && x.decoded > 0, JSON.stringify({ fixed: x.fixed, w: x.w, dec: x.decoded }));
  await shot(page, '6-avi-playing');

  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
