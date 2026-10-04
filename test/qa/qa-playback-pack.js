// Playback pack: channel / platform speed defaults + Shift+wheel, YouTube
// native (HLS-direct) player, A-B loop, frame step, skip silence,
// SponsorBlock, quality ladder, queue pre-buffer + gapless start, crossfade,
// stats overlay (Alt+I).
// Usage: node test/qa/qa-playback-pack.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-playback'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(path.join(PROFILE, 'deck-settings.json'), JSON.stringify({ speedYoutube: 1 }));
const OUT = path.join(PROJECT, 'test', 'output', 'playback-pack'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }).on('error', () => res('')));
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);

(async () => {
  let kv = [];
  try { kv = JSON.parse(await get('https://kick.com/api/v2/channels/xqc/videos')).filter(v => v.video && v.video.uuid).slice(0, 3).map(v => 'https://kick.com/xqc/videos/' + v.video.uuid); } catch (e) {}
  // A YouTube video that has a sponsor segment (SponsorBlock hash-prefix list).
  let sbVid = null, sbSeg = null;
  for (const pre of ['0a1b', '1234', 'abcd', 'ffee', '5555']) {
    try {
      const arr = JSON.parse(await get('https://sponsor.ajay.app/api/skipSegments/' + pre + '?categories=%5B%22sponsor%22%5D'));
      const hit = arr.find(v => v.segments && v.segments.some(g => g.category === 'sponsor' && g.segment[0] > 20 && g.segment[1] - g.segment[0] > 8));
      if (hit) { sbVid = hit.videoID; sbSeg = hit.segments.find(g => g.category === 'sponsor' && g.segment[0] > 20 && g.segment[1] - g.segment[0] > 8).segment; break; }
    } catch (e) {}
  }
  console.log('kick VODs:', kv.length, '· sponsor video:', sbVid, sbSeg);
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const play = async (u, wait) => { await page.fill('#urlInput', u); await page.click('button.load'); await page.waitForTimeout(wait || 5000); };
  const vidState = () => D(() => { const v = document.querySelector('#screen0 .nv-main, #screen0 video'); return v ? { t: v.currentTime, paused: v.paused, rate: v.playbackRate, dur: v.duration, ready: v.readyState, pre: !!v._pbPre, h: v.videoHeight } : null; });
  const waitPlaying = async (ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { const s = await vidState(); if (s && s.ready >= 3 && s.t > 0.2 && !s.paused) return s; await page.waitForTimeout(300); } return vidState(); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});

  check('Playback pack loaded (test hooks present)', await D(() => typeof window.__deck25.pbPos === 'function' && typeof window.__deck25.ytnState === 'function'));
  check('Shortcuts registered: I / O / Shift+O / Alt+I', await D(() => { const l = window.__deckShortcuts.list(); const c = (id) => (l.find(x => x.id === id) || {}).combo; return c('loop-in') === 'i' && c('loop-out') === 'o' && c('loop-clear') === 'shift+o' && c('stats-overlay') === 'alt+i'; }));

  // ——— Speed defaults (Kick VODs, native player) ———
  if (want('speed') && kv.length >= 2) {
    await play(kv[0], 3000);
    await waitPlaying();
    check('Kick VOD opens at 1× with no defaults', Math.abs((await vidState()).rate - 1) < 0.01, (await vidState()).rate);
    await D(() => { const s = window.__deck25; s.setSlotSpeed(0, 1.5); });
    check('Save 1.5× as the channel default (xqc)', await D(() => window.__deck25.pbSetChanSpeed(0, 1.5)));
    await play(kv[1], 3000);
    await waitPlaying();
    const d = await D(() => window.__deck25.pbSpeedDefault(0));
    check('Another xqc Kick VOD opens at the channel default 1.5×', d && d.src === 'channel' && Math.abs((await vidState()).rate - 1.5) < 0.01, JSON.stringify(d) + ' rate ' + (await vidState()).rate);
    await D(() => window.__deck25.pbSetChanSpeed(0, null));
    await D(() => window.__deck25.pbSetPlatSpeed(0, 1.25));
    await play(kv[2] || kv[0], 3000);
    await waitPlaying();
    const d2 = await D(() => window.__deck25.pbSpeedDefault(0));
    const mem0 = await D((u) => window.__deck25.itemMem(u), kv[2] || kv[0]);
    if (mem0 && mem0.speed) check('Per-video memory still wins over the platform default', Math.abs((await vidState()).rate - mem0.speed) < 0.01, JSON.stringify(mem0));
    else check('Kick platform default 1.25× applies', d2 && d2.src === 'platform' && Math.abs((await vidState()).rate - 1.25) < 0.01, JSON.stringify(d2) + ' rate ' + (await vidState()).rate);
    await D(() => window.__deck25.pbSetPlatSpeed(0, null));
    // Shift+wheel
    const before = await D(() => window.__deck25.slotSpeedOf(0));
    const box = await page.locator('#screen0').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, -100); await page.waitForTimeout(120);
    await page.mouse.wheel(0, -100); await page.waitForTimeout(120);
    await page.keyboard.up('Shift');
    const after = await D(() => window.__deck25.slotSpeedOf(0));
    check('Shift+wheel up over the slot: +0.05× per notch', Math.abs(after - before - 0.1) < 0.011, before + ' → ' + after);
    check('…applied to the player', Math.abs((await vidState()).rate - after) < 0.01, (await vidState()).rate);
    await D(() => window.__deck25.setSlotSpeed(0, 1));
  }

  // ——— A-B loop + frame step (native) ———
  if (want('ab') && kv.length) {
    await play(kv[0], 3000);
    await waitPlaying();
    await D(() => { const v = document.querySelector('#screen0 .nv-main'); v.currentTime = 120; });
    await page.waitForTimeout(1500);
    await page.click('#screen0', { position: { x: 5, y: 5 } }).catch(() => {});
    await page.locator('body').press('i');
    await page.waitForTimeout(2500);
    await page.locator('body').press('o');
    const ab = await D(() => window.__deck25.pbAb(0));
    check('I then O sets a loop (~2.5 s long)', ab && ab.on && ab.b - ab.a > 0.5 && ab.b - ab.a < 4.5, JSON.stringify(ab));
    let wrapped = false, maxT = 0;
    for (let k = 0; k < 30; k++) { const s = await vidState(); maxT = Math.max(maxT, s.t); if (s.t < ab.b - 1 && maxT >= ab.b - 0.3) wrapped = true; await page.waitForTimeout(200); }
    check('Playback loops between A and B', wrapped && maxT < ab.b + 0.6, 'max ' + maxT.toFixed(2) + ' b ' + ab.b.toFixed(2));
    await shot('ab-loop');
    await play(kv[1] || kv[0], 3000);
    await play(kv[0], 4000);
    const ab2 = await D(() => window.__deck25.pbAb(0));
    check('The loop comes back when the VOD reopens', ab2 && Math.abs(ab2.a - ab.a) < 0.01 && ab2.on, JSON.stringify(ab2));
    await page.locator('body').press('Shift+O');
    check('Shift+O clears it', !(await D(() => window.__deck25.pbAb(0))));
    // Frame step
    await waitPlaying();
    await page.locator('body').press('k');
    await page.waitForTimeout(600);
    const rate0 = (await vidState()).rate;
    const t0 = (await vidState()).t;
    await page.locator('body').press('.');
    await page.waitForTimeout(500);
    const t1 = (await vidState()).t;
    await page.locator('body').press(',');
    await page.locator('body').press(',');
    await page.waitForTimeout(500);
    const t2 = (await vidState()).t;
    const fps = await D(() => document.querySelector('#screen0 .nv-main')._pbFps || 30);
    check('Paused native: "." steps one frame forward', t1 - t0 > 0.5 / fps && t1 - t0 < 2.1 / fps, (t1 - t0).toFixed(4) + ' s @ ' + fps + ' fps');
    check('…"," steps back (two presses = two frames)', t1 - t2 > 1.5 / fps && t1 - t2 < 2.6 / fps, (t1 - t2).toFixed(4));
    check('…and speed was not changed by , / .', Math.abs((await vidState()).rate - rate0) < 0.01, rate0 + ' → ' + (await vidState()).rate);
    await page.locator('body').press('Shift+Period');
    await page.waitForTimeout(400);
    check('Shift+. steps a frame too', (await vidState()).t > t2 + 0.5 / fps, ((await vidState()).t - t2).toFixed(4));
    await page.locator('body').press('k');
    await page.waitForTimeout(800);
    const r0 = (await vidState()).rate;
    await page.locator('body').press('.');
    await page.waitForTimeout(300);
    check('Playing native: "." still changes speed', (await vidState()).rate > r0, r0 + ' → ' + (await vidState()).rate);
    await D(() => window.__deck25.setSlotSpeed(0, 1));
  }

  // ——— Stats overlay ———
  if (want('stats')) {
    await page.locator('body').press('Alt+i');
    await page.waitForTimeout(1300);
    const txt = await D(() => { const b = document.querySelector('.screen-frame[data-slot="0"] .pb-stats'); return b ? b.innerText : null; });
    check('Alt+I shows stats on the slot', !!txt && /Player/.test(txt) && /Buffered/.test(txt) && /Volume/.test(txt), txt && txt.replace(/\n/g, ' | '));
    if (kv.length) check('…native stats include dropped frames + resolution', /Dropped/.test(txt || '') && /\d+×\d+/.test(txt || ''), '');
    await shot('stats');
    await page.locator('body').press('Alt+i');
    await page.waitForTimeout(300);
    check('Alt+I again hides them', !(await D(() => document.querySelector('.pb-stats'))));
  }

  // ——— Skip silence ———
  if (want('silence') && kv.length) {
    await D(() => { localStorage.setItem('deck_skip_silence', '1'); localStorage.setItem('deck_silence_db', '-5'); localStorage.setItem('deck_silence_ms', '200'); });   // -5 dB: everything counts as quiet
    await page.waitForTimeout(1500);
    const st = await D(() => window.__deck25.pbSilence(0));
    const rate = (await vidState()).rate;
    check('Skip silence speeds through quiet audio (threshold forced high)', st && st.fast && rate >= 2.9, JSON.stringify(st) + ' rate ' + rate);
    await D(() => { localStorage.setItem('deck_silence_db', '-120'); });
    await page.waitForTimeout(600);
    check('…and returns to the normal speed when it is not quiet', Math.abs((await vidState()).rate - 1) < 0.01, (await vidState()).rate);
    await D(() => { localStorage.setItem('deck_skip_silence', '0'); localStorage.removeItem('deck_silence_db'); localStorage.removeItem('deck_silence_ms'); });
  }

  // ——— Quality ladder ———
  if (want('ladder') && kv.length) {
    await play(kv[0], 3000);
    await waitPlaying();
    await D(() => { const s = window.__deck25; const sl = document.querySelector('.screen-frame[data-slot="0"] .slot-settings-btn'); if (sl) sl.click(); });
    await page.waitForTimeout(400);
    const hasBtn = await D(() => !!document.querySelector('.slot-popup [data-pbq]'));
    check('Slot ⚙ has the 1080›720›480 ladder option', hasBtn);
    if (hasBtn) await page.click('.slot-popup [data-pbq]');
    await page.keyboard.press('Escape');
    check('Ladder on at 1080p', JSON.stringify(await D(() => window.__deck25.pbLadder(0))) === '{"on":true,"rung":0}', JSON.stringify(await D(() => window.__deck25.pbLadder(0))));
    await D(() => window.__deck25.pbDegrade(0, 'pool'));
    for (let k = 0; k < 20; k++) { await page.waitForTimeout(500); const c = await D(() => { const v = document.querySelector('#screen0 .nv-main'); const h = v && v._deckHls; const l = h && h.levels[h.currentLevel]; return l && l.height; }); if (c && c <= 720) break; }
    let lv = await D(() => { const v = document.querySelector('#screen0 .nv-main'); const h = v._deckHls; const l = h && h.levels[h.currentLevel]; return { rung: window.__deck25.pbLadder(0).rung, cap: l && l.height, badge: document.getElementById('health0').textContent }; });
    check('Bandwidth guard steps it to 720p (not straight to 480 / pause)', lv.rung === 1 && lv.cap <= 720 && /Q↓720/.test(lv.badge), JSON.stringify(lv));
    await D(() => window.__deck25.pbDegrade(0, 'pool'));
    await page.waitForTimeout(4000);
    lv = await D(() => { const v = document.querySelector('#screen0 .nv-main'); const h = v._deckHls; const l = h && h.levels[h.currentLevel]; return { rung: window.__deck25.pbLadder(0).rung, cap: l && l.height }; });
    check('…then 480p', lv.rung === 2 && lv.cap <= 480, JSON.stringify(lv));
    check('…and at the bottom rung it reports "can’t degrade" (guard pauses instead)', (await D(() => window.__deck25.pbDegrade(0, 'pool'))) === false);
    await D(() => { window.__deck25.pbLadderAge(0, 40000); window.__deck25.pbRecover(); });
    await page.waitForTimeout(3000);
    lv = await D(() => { const v = document.querySelector('#screen0 .nv-main'); const h = v._deckHls; const l = h && h.levels[h.currentLevel]; return { rung: window.__deck25.pbLadder(0).rung, cap: l && l.height }; });
    check('With room again it steps back up one rung (480 → 720)', lv.rung === 1 && lv.cap <= 720 && lv.cap > 480, JSON.stringify(lv));
  }

  // ——— SponsorBlock ———
  if (want('sb') && sbVid) {
    await play('https://www.youtube.com/watch?v=' + sbVid, 7000);
    let segs = null;
    for (let k = 0; k < 20 && !(segs && segs.length); k++) { segs = await D(() => window.__deck25.pbSponsor(0)); await page.waitForTimeout(500); }
    check('SponsorBlock segments load for the video', segs && segs.length > 0, JSON.stringify(segs));
    if (segs && segs.length) {
      const g = segs.find(x => x.cat === 'sponsor') || segs[0];
      await D((t) => { const f = document.querySelector('#screen0 iframe'); f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [t, true] }), '*'); f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*'); }, g.a - 3);
      let skipped = false, last = null;
      for (let k = 0; k < 40; k++) { last = await D(() => window.__deck25.pbPos(0)); if (last && last.t >= g.b - 0.2 && last.t < g.b + 6) { skipped = true; break; } await page.waitForTimeout(250); }
      const toast = await D(() => { const t = document.querySelector('.screen-frame[data-slot="0"] .pb-toast.show'); return t ? t.innerText : null; });
      check('Sponsor segment is skipped automatically', skipped, JSON.stringify(last) + ' seg ' + g.a + '–' + g.b);
      check('…with an Undo toast', !!toast && /Undo/i.test(toast), toast);
      await shot('sponsorblock');
    }
  } else if (want('sb')) console.log('SKIP | SponsorBlock (no sample video found)');

  // ——— YouTube native (HLS-direct) ———
  if (want('ytn')) {
    // A 24/7 live stream (YouTube offers HLS for live streams; uploads only
    // when it chooses to). YT_LIVE=<id> overrides.
    const YID = process.env.YT_LIVE || '4xDzrJKXOOY';
    const YT = 'https://www.youtube.com/watch?v=' + YID;
    await play(YT, 6000);
    const r = await D((id) => window.__deck25.ytnResolve(id), YID);
    if (r && r.hls) {
      await D(() => window.__deck25.ytnToggle(0));
      await page.waitForTimeout(1500);
      const s = await waitPlaying(25000);
      const st = await D(() => window.__deck25.ytnState(0));
      check('YouTube native player plays the HLS stream', st.native && s && s.t > 0.2 && s.ready >= 3, JSON.stringify(st) + ' ' + JSON.stringify(s));
      const lat = await D(() => (window.__deck25.pbStatsLines(0) || []).map(x => x.join(': ')).join(' | '));
      check('…stats show resolution + latency for the live stream', /Video: \d+×\d+/.test(lat) && /Latency/.test(lat), lat);
      check('…and through Deck’s mixer (EQ / volume graph)', await D(() => !!(document.querySelector('#screen0 .nv-main')._deckSrc)));
      await shot('yt-native');
      await D(() => window.__deck25.ytnToggle(0));
      await page.waitForTimeout(2500);
      check('Switching back gives the YouTube embed', await D(() => !!document.querySelector('#screen0 iframe[src*="youtube.com/embed"]') && !window.__deck25.ytnState(0).native));
    } else {
      console.log('INFO | YouTube offers no native stream here: ' + JSON.stringify(r) + ' — checking the embed fallback path');
      const st = await D(() => window.__deck25.ytnState(0));
      check('No native stream: the slot stays on the YouTube embed', !st.native && await D(() => !!document.querySelector('#screen0 iframe[src*="youtube.com/embed"]')));
    }
    // A regular upload for the embed checks below.
    await play('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 8000);
    // YouTube embed past its 2× cap
    if (await D(() => !!document.querySelector('#screen0 iframe[src*="youtube.com/embed"]'))) {
      await D(() => window.__deck25.setSlotSpeed(0, 2.5));
      let fr = null;
      for (let k = 0; k < 12; k++) { await page.waitForTimeout(700); const f = page.frames().find(x => /youtube\.com\/embed/.test(x.url())); fr = f ? await f.evaluate(() => { const v = document.querySelector('video'); return v ? v.playbackRate : null; }).catch(() => null) : null; if (fr && Math.abs(fr - 2.5) < 0.01) break; }
      check('YouTube embed plays at 2.5× (past YouTube’s own 2× cap)', fr && Math.abs(fr - 2.5) < 0.01, fr);
      await page.waitForTimeout(7000);
      const f2 = page.frames().find(x => /youtube\.com\/embed/.test(x.url()));
      const fr2 = f2 ? await f2.evaluate(() => document.querySelector('video').playbackRate).catch(() => null) : null;
      check('…and stays there', fr2 && Math.abs(fr2 - 2.5) < 0.01, fr2);
      await D(() => window.__deck25.setSlotSpeed(0, 1));
    }
    // YouTube embed frame step (Shift+,)
    await page.waitForTimeout(3000);
    const p0 = await D(() => window.__deck25.pbPos(0));
    await page.locator('body').press('Shift+Comma');
    await page.waitForTimeout(250);
    await page.locator('body').press('Shift+Comma');
    await page.waitForTimeout(1500);
    const p1 = await D(() => window.__deck25.pbPos(0));
    check('Embed frame step (Shift+,): pauses and seeks back ~2 frames', p0 && p1 && p1.paused && p1.t < p0.t + 0.5 && p0.t - p1.t < 1.5, JSON.stringify(p0) + ' → ' + JSON.stringify(p1));
  }

  // ——— Queue pre-buffer + gapless start + crossfade (Kick VODs) ———
  if (want('queue') && kv.length >= 2) {
    const runQ = async (xf) => {
      await D((a) => { localStorage.setItem('deck_xfade', String(a.xf)); localStorage.setItem('deck_preload_lead', '15'); localStorage.removeItem('deck_resume_v1'); localStorage.removeItem('deck_last_url'); const qa = document.getElementById('queueAutoplay'); if (qa) qa.checked = true; }, { xf });
      await D((urls) => { window.__deckQueueSet && window.__deckQueueSet(urls); }, kv.slice(0, 2));
      await D((urls) => { try { localStorage.setItem('deck_yt_queue_v1', JSON.stringify({ items: urls.map(u => ({ url: u, label: u.split('/').pop() })), index: 0 })); } catch (e) {} }, kv.slice(0, 2));
      await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(2500);
      await D(() => { const qa = document.getElementById('queueAutoplay'); if (qa) qa.checked = true; });
      await D(() => { const b = document.querySelector('#queueList .queue-item button'); if (b) b.click(); });
      const s0 = await waitPlaying(30000);
      check('Queue item 1 plays' + (xf ? ' (crossfade ' + xf + ' s)' : ' (gapless)'), s0 && s0.t > 0, JSON.stringify(s0));
      await D(() => { const v = document.querySelector('#screen0 .nv-main'); v.currentTime = Math.max(0, v.duration - 14); });
      let pre = null;
      for (let k = 0; k < 40; k++) { pre = await D(() => window.__deck25.pbPreload()); if (pre && pre.ready) break; await page.waitForTimeout(300); }
      check('…next item pre-buffers (muted, ready) before the end', pre && pre.ready && pre.url === kv[1], JSON.stringify(pre));
      const firstEl = await D(() => { const v = document.querySelector('#screen0 .nv-main'); window.__pbFirst = v; return !!v; });
      let sawXf = false, switchAt = 0, startedAt = 0;
      const t0 = Date.now();
      while (Date.now() - t0 < 30000) {
        const x = await D(() => ({ xf: window.__deck25.pbCrossfading(), same: document.querySelector('#screen0 .nv-main') === window.__pbFirst, url: (window.__deck25.pbPos(0) || {}).t, cur: (document.querySelector('#screen0 .nv-main') || {}).currentTime, pl: document.querySelector('#screen0 .nv-main') && !document.querySelector('#screen0 .nv-main').paused }));
        if (x.xf) sawXf = true;
        if (!x.same && !switchAt) switchAt = Date.now();
        if (switchAt && x.pl && x.cur > 0.05 && !startedAt) { startedAt = Date.now(); break; }
        await page.waitForTimeout(100);
      }
      check('…the next item starts ' + (xf ? 'with the crossfade' : 'instantly') + ' (< 1 s after the switch)', switchAt && startedAt && startedAt - switchAt < 1000, 'switch→playing ' + (startedAt - switchAt) + ' ms');
      if (xf) check('…a crossfade ran before the switch', sawXf);
      check('…queue moved to item 2', await D(() => { const q = JSON.parse(localStorage.getItem('deck_yt_queue_v1')); return q.index === 1; }));
    };
    await runQ(0);
    await runQ(2);
  }

  // ——— YouTube queue: the pre-buffered embed moves in without reloading ———
  if (want('queue-yt')) {
    const Q = ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'];
    for (const xf of [0, 2]) {
      await D((a) => { localStorage.setItem('deck_xfade', String(a.xf)); localStorage.setItem('deck_preload_lead', '15'); localStorage.setItem('deck_yt_queue_v1', JSON.stringify({ items: a.Q.map(u => ({ url: u, label: u.slice(-11), id: u.slice(-11) })), index: 0 })); localStorage.removeItem('deck_resume_v1'); }, { xf, Q });
      await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(2500);
      await D(() => { const qa = document.getElementById('queueAutoplay'); if (qa) qa.checked = true; const b = document.querySelector('#queueList .queue-item button'); if (b) b.click(); });
      let pre = null;
      for (let k = 0; k < 60; k++) { pre = await D(() => window.__deck25.pbPreload()); if (pre && pre.ready) break; await page.waitForTimeout(300); }
      check('YouTube queue' + (xf ? ' (crossfade 2 s)' : '') + ': next video pre-buffers in a hidden player', pre && pre.ready && pre.type === 'yt', JSON.stringify(pre));
      await D(() => { window.__pbPreEl = document.querySelector('#pbPreloadHolder iframe'); });
      let sw = null, sawXf = false;
      const t0 = Date.now();
      while (Date.now() - t0 < 40000) {
        const x = await D(() => ({ xf: window.__deck25.pbCrossfading(), moved: !!window.__pbPreEl && document.querySelector('#screen0 iframe') === window.__pbPreEl, url: (document.querySelector('#screen0 iframe') || {}).src || '' }));
        if (x.xf) sawXf = true;
        if (/aqz-KE-bpKQ/.test(x.url)) { sw = x; break; }
        await page.waitForTimeout(150);
      }
      check('…at the end the same (already loaded) player moves into the slot — no reload', sw && sw.moved, JSON.stringify(sw));
      let playing = null;
      const t1 = Date.now();
      for (let k = 0; k < 40; k++) { const p = await D(() => window.__deck25.pbPos(0)); if (p && !p.paused && p.t > 0) { playing = Date.now() - t1; break; } await page.waitForTimeout(100); }
      check('…and it is playing within 1 s', playing != null && playing < 1000, playing + ' ms');
      if (xf) check('…after a crossfade', sawXf);
      await page.waitForTimeout(1500);
      const fr = page.frames().find(x => /embed\/aqz-KE-bpKQ/.test(x.url()));
      const inside = fr ? await fr.evaluate(() => { const v = document.querySelector('video'); const p = document.getElementById('movie_player'); return { playing: v && !v.paused, muted: p && p.isMuted ? p.isMuted() : null, vol: p && p.getVolume ? p.getVolume() : null }; }).catch(e => String(e)) : null;
      check('…really playing inside the embed, unmuted at full volume', inside && inside.playing && inside.muted === false && inside.vol === 100, JSON.stringify(inside));
    }
    await D(() => localStorage.setItem('deck_xfade', '0'));
  }

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
