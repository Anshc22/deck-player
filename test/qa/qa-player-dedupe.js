// Player chrome round 5: the bar floats over the video and hides 2 s after
// the mouse stops (windowed and fullscreen), menus close on a second click of
// their icon or a click on the video (without pausing), and actions are not
// repeated between the slot's top toolbar and the player bar — on local
// files, direct links and embeds.
// Usage: node test/qa/qa-player-dedupe.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process'); const http = require('http');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-dedupe'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-dedupe-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const FILE = path.join(MEDIA, 'Wide.Movie.2021.mkv');
const SHOTS = process.env.SHOTS || OUT;
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 400) : '')); };
(async () => {
  const srt = path.join(MEDIA, 's.srt');
  fs.writeFileSync(srt, '1\n00:00:00,500 --> 00:02:00,000\nSubtitles step up while the bar shows\n');
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-f', 'lavfi', '-i', 'sine', '-i', srt, '-t', '120',
    '-map', '0', '-map', '1', '-map', '2', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'srt', '-metadata:s:s:0', 'language=eng', FILE]);
  fs.unlinkSync(srt);
  const MP4 = path.join(MEDIA, 'direct.mp4');
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'smptehdbars=size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine', '-t', '60', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', MP4]);
  const srv = http.createServer((req, res) => {
    const st = fs.statSync(MP4); const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : st.size - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, 'Access-Control-Allow-Origin': '*', ...(m ? { 'Content-Range': 'bytes ' + a + '-' + b + '/' + st.size } : {}) });
    fs.createReadStream(MP4, { start: a, end: b }).pipe(res);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const DIRECT = 'http://127.0.0.1:' + srv.address().port + '/direct.mp4';

  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const bin = process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const args = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 900 }); await page.waitForTimeout(2500);
  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), FILE);
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.t > 1; }, null, { timeout: 25000 }).catch(() => {});
  const box = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { t: b.top, b: b.bottom, l: b.left, r: b.right, h: b.height, w: b.width, x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  const barShown = () => page.evaluate(() => { const b = document.querySelector('.screen-frame[data-slot="0"] .nv-bar'); return b ? +getComputedStyle(b).opacity > 0.5 : null; });

  // 1. Bar floats over the video; the video keeps the full height.
  const vid = await box('.screen-frame[data-slot="0"] .nv-main');
  const wrap = await box('.screen-frame[data-slot="0"] .nv-wrap');
  await page.mouse.move(vid.x, vid.y); await page.mouse.move(vid.x + 30, vid.y + 10);
  await page.waitForTimeout(300);
  const bar = await box('.screen-frame[data-slot="0"] .nv-bar');
  check('Video fills the whole slot height (no strip for the bar)', Math.abs(vid.h - wrap.h) < 2 && Math.abs(vid.b - wrap.b) < 2, JSON.stringify({ vid, wrap }));
  check('Bar floats over the bottom of the video', bar && Math.abs(bar.b - wrap.b) < 2 && bar.t > vid.t + vid.h / 2, JSON.stringify(bar));
  check('Bar shows on a mouse move', await barShown());
  await page.screenshot({ path: path.join(SHOTS, '1-bar-over-video.png') });
  await page.waitForTimeout(2700);
  check('Bar hides 2 s after the mouse stops', (await barShown()) === false);
  // Chromium's "page changed under a still cursor" mousemove must not bring it back.
  await page.mouse.move(vid.x + 30, vid.y + 10);
  await page.waitForTimeout(200);
  check('A mousemove at the same spot does not bring it back', (await barShown()) === false);
  await page.screenshot({ path: path.join(SHOTS, '2-bar-hidden.png') });
  await page.mouse.move(vid.x + 60, vid.y + 20); await page.waitForTimeout(150);
  // Pointer resting on the bar keeps it.
  await page.mouse.move(bar.x, bar.b - 12); await page.waitForTimeout(2600);
  check('Bar stays while the pointer is on it', await barShown());

  // 2. Fullscreen: video fills the screen, bar hides with the cursor.
  await page.mouse.move(vid.x, vid.y);
  await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] .nv-wrap').requestFullscreen());
  await page.waitForTimeout(1500);
  const fsv = await box('.nv-main'); const vp = page.viewportSize();
  await page.mouse.move(200, 200); await page.mouse.move(220, 210); await page.waitForTimeout(300);
  check('Fullscreen: video uses the full screen height', fsv && fsv.h >= vp.height - 2, JSON.stringify(fsv) + ' ' + JSON.stringify(vp));
  check('Fullscreen: bar shows on a move', await barShown());
  await page.screenshot({ path: path.join(SHOTS, '3-fullscreen-bar.png') });
  await page.waitForTimeout(2700);
  const fsIdle = await page.evaluate(() => ({ cursor: document.body.classList.contains('px-cursor-idle') }));
  check('Fullscreen: bar and cursor hide after 2 s', (await barShown()) === false && fsIdle.cursor, JSON.stringify(fsIdle));
  await page.screenshot({ path: path.join(SHOTS, '4-fullscreen-idle.png') });
  await page.evaluate(() => document.exitFullscreen()); await page.waitForTimeout(1200);

  // 3. Menus toggle on their icon; a click on the video closes without pausing.
  const show = async () => { await page.mouse.move(vid.x - 40, vid.y); await page.mouse.move(vid.x - 20, vid.y + 5); await page.waitForTimeout(250); };
  const menuOpen = (sel) => page.evaluate((s) => !!document.querySelector(s), sel);
  await show();
  await page.click('.screen-frame[data-slot="0"] .pl-gear');
  check('⚙ opens the playback menu', await menuOpen('.pl-menu'));
  await page.screenshot({ path: path.join(SHOTS, '5-gear-menu.png') });
  await page.click('.screen-frame[data-slot="0"] .pl-gear');
  check('⚙ again closes it', !(await menuOpen('.pl-menu')));
  await show();
  await page.click('.screen-frame[data-slot="0"] .pl-gear');
  const paused0 = await page.evaluate(() => document.querySelector('.nv-main').paused);
  await page.mouse.click(vid.x - 200, vid.t + 80);
  await page.waitForTimeout(450);
  const paused1 = await page.evaluate(() => document.querySelector('.nv-main').paused);
  check('Clicking the video closes the menu and does not pause', !(await menuOpen('.pl-menu')) && paused0 === paused1, paused0 + ' → ' + paused1);
  await show();
  const audBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.screen-frame[data-slot="0"] .nv-bar button')].find(b => b.classList.contains('nv-aud')));
  await audBtn.click();
  check('AUD opens the audio menu', await menuOpen('.px-aud'));
  await audBtn.click();
  check('AUD again closes it', !(await menuOpen('.px-aud')));
  // Slot settings (top ⚙) and swap (⇄).
  const fr = await box('.screen-frame[data-slot="0"]');
  await page.mouse.move(fr.l + 60, fr.t + 30); await page.mouse.move(fr.l + 70, fr.t + 34);
  await page.click('.screen-frame[data-slot="0"] .slot-settings-btn');
  check('Slot ⚙ opens slot settings', await menuOpen('.slot-popup'));
  await page.screenshot({ path: path.join(SHOTS, '6-slot-settings-local.png') });
  const popRows = await page.evaluate(() => [...document.querySelectorAll('.slot-popup .slot-popup-row > span:first-child')].map(s => s.textContent));
  await page.click('.screen-frame[data-slot="0"] .slot-settings-btn');
  check('Slot ⚙ again closes it', !(await menuOpen('.slot-popup')));
  await page.click('.screen-frame[data-slot="0"] .slot-settings-btn');
  await page.mouse.click(vid.x - 200, vid.t + 80); await page.waitForTimeout(450);
  check('Clicking the video closes slot settings', !(await menuOpen('.slot-popup')));

  // 4. No repeats on a local file.
  const dd = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const vis = (e) => !!e && getComputedStyle(e).display !== 'none';
    return {
      topMute: vis(f.querySelector('.slot-controls .mute-slot')), vol: vis(f.querySelector('.vol-row')),
      barMute: !!f.querySelector('.nv-bar .nv-mute'), theater: (f.querySelector('.theater-slot-btn') || {}).textContent,
      bar: [...f.querySelectorAll('.nv-bar button')].map(b => b.textContent.trim() || b.className)
    };
  });
  check('Local file: top 🔊 and volume row step aside, 🔊 is on the bar', !dd.topMute && !dd.vol && dd.barMute, JSON.stringify(dd));
  check('Slot theater has its own icon (⛶ is fullscreen)', dd.theater === '▭', dd.theater);
  check('Slot settings drop Quality, Speed, Captions, Up-next, Zoom, Pan', !popRows.some(r => /^(Quality|Speed|Captions|Up-next|Zoom|Pan)$/.test(r)) && popRows.includes('Sleep'), JSON.stringify(popRows));
  await show();
  await page.click('.screen-frame[data-slot="0"] .nv-mute');
  const muted = await page.evaluate(() => __deck25.pcBarMuted(0));
  await page.click('.screen-frame[data-slot="0"] .nv-mute');
  check('Bar 🔊 mutes and unmutes', muted === true && (await page.evaluate(() => __deck25.pcBarMuted(0))) === false);
  await page.click('.screen-frame[data-slot="0"] .pl-gear');
  const gear = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.pl-menu .pl-m-r > span:first-child')].map(s => s.textContent), btns: [...document.querySelectorAll('.pl-menu .pl-m-btns button')].map(b => b.textContent) }));
  check('⚙ menu: no Speed, Audio delay, Subtitle delay or Subtitles button', !gear.rows.some(r => /Speed|Audio delay|Subtitle delay/.test(r)) && !gear.btns.some(b => /Subtitles/.test(b)) && gear.rows.includes('Aspect ratio'), JSON.stringify(gear));
  await page.click('.screen-frame[data-slot="0"] .pl-gear');
  await audBtn.click();
  const aud = await page.evaluate(() => [...document.querySelectorAll('.px-aud button')].map(b => b.textContent));
  check('AUD menu: no Mute or Subtitles buttons', !aud.some(b => /^(Mute|Unmute)$|Subtitles/.test(b)), JSON.stringify(aud));
  await page.screenshot({ path: path.join(SHOTS, '7-aud-menu.png') });
  await audBtn.click();
  await page.evaluate(() => __deck25.subOpen());
  await page.waitForTimeout(400);
  const cc = await page.evaluate(() => ({ h: document.querySelector('.sub-modal h2').textContent, aud: !!document.querySelector('#subAud') && !document.querySelector('#subAud').closest('.sub-sec').hidden, bg: !!document.querySelector('#subBg') && !document.querySelector('#subBg').closest('.sub-ctl').hidden }));
  check('CC dialog: audio tracks and Background live elsewhere', !cc.aud && !cc.bg && cc.h === 'Subtitles', JSON.stringify(cc));
  await page.click('#subX');

  // 5. Direct link (native bar without the local-file extras) in slot 2.
  await page.evaluate(() => __deck25.qaLayout(2));
  await page.evaluate((u) => __deck25.qaLoad(u, 1), DIRECT).catch((e) => console.log('load err', e.message));
  await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="1"] .nv-bar'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const dr = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="1"]');
    const vis = (e) => !!e && getComputedStyle(e).display !== 'none';
    return { bar: !!f.querySelector('.nv-bar'), barMute: !!f.querySelector('.nv-mute'), topMute: vis(f.querySelector('.mute-slot')), spd: !!f.querySelector('.nv-bar .pl-speed, .nv-bar .dm-spd, .nv-bar .pc-speed') };
  });
  const gear1 = async () => {
    await page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('main, .stage, body, html').forEach(e => { e.scrollTop = 0; }); document.querySelector('.screen-frame[data-slot="1"]').classList.add('chrome-visible'); });
    await page.click('.screen-frame[data-slot="1"] .slot-settings-btn', { force: true, timeout: 5000 }).catch((e) => console.log('click', e.message.split('\n')[0]));
    await page.waitForTimeout(200);
  };
  await gear1();
  const dRows = await page.evaluate(() => [...document.querySelectorAll('.slot-popup .slot-popup-row > span:first-child')].map(s => s.textContent));
  await page.keyboard.press('Escape');
  check('Direct link: 🔊 on the bar, not on top', dr.bar && dr.barMute && !dr.topMute, JSON.stringify(dr));
  check('Direct link: speed is on the bar, not in slot settings', dr.spd && !dRows.includes('Speed') && !dRows.includes('Captions') && dRows.includes('Sleep'), JSON.stringify(dRows) + ' spd=' + dr.spd);

  // 6. Embed (no bar) keeps its controls on top.
  await page.evaluate(() => __deck25.qaLoad('https://www.youtube.com/watch?v=jNQXAC9IVRw', 1)).catch(() => {});
  await page.waitForTimeout(1500);
  const em = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="1"]');
    return { bar: !!f.querySelector('.nv-bar'), topMute: getComputedStyle(f.querySelector('.mute-slot')).display !== 'none', has: f.classList.contains('has-nvbar') };
  });
  await gear1();
  const eRows = await page.evaluate(() => [...document.querySelectorAll('.slot-popup .slot-popup-row > span:first-child')].map(s => s.textContent));
  await page.screenshot({ path: path.join(SHOTS, '8-embed-slot-settings.png') });
  check('Embed: 🔊 stays on top, slot settings keep Quality, Speed, Captions', !em.bar && em.topMute && !em.has && ['Quality', 'Speed', 'Captions'].every(r => eRows.includes(r)), JSON.stringify(em) + ' ' + JSON.stringify(eRows));
  await gear1();
  check('Embed: slot ⚙ again closes it', !(await menuOpen('.slot-popup')));

  await app.close(); srv.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
