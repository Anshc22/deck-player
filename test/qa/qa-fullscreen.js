// Fullscreen never stays blank. Reproduces the real bug — YouTube's own ⛶
// button (embed fullscreen upgraded to the slot frame left the iframe painted
// blank: every pixel the empty-slot colour #05060a) — and checks the guard
// recovers it in place: still fullscreen, video resumed near the same time.
// Also synthetic blanks (hidden / removed player), no false alarms on healthy
// fullscreens, Deck's own fullscreen on every player type, and exit.
// "Blank" = share of window pixels exactly #05060a (main-process capture).
// Usage: node test/qa/qa-fullscreen.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });
const ytStatus = () => new Promise(res => https.get('https://www.youtube.com/watch?v=QZzdxnQe3Yw', { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128 Safari/537.36' } }, (r) => { r.resume(); res(r.statusCode); }).on('error', () => res(0)));
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }).on('error', () => res('')));
const YT = 'https://www.youtube.com/watch?v=QZzdxnQe3Yw', YT_PAGE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

async function launch(tag) {
  const PROFILE = path.join(__dirname, '.tmp-fsq-' + tag); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1000);
  const blank = () => app.evaluate(async ({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; const img = await w.webContents.capturePage(); const { width, height } = img.getSize(); const b = img.toBitmap(); let n = 0, tot = 0; for (let y = 100; y < height - 60; y += 8) for (let x = 40; x < width - 40; x += 8) { const i = (y * width + x) * 4; tot++; if (b[i + 2] === 5 && b[i + 1] === 6 && b[i] === 10) n++; } return Math.round(n / tot * 100); });
  return { app, page, blank, dispose: async () => { await app.close(); fs.rmSync(PROFILE, { recursive: true, force: true }); } };
}
const isFs = (page) => page.evaluate(() => !!document.fullscreenElement);
const play = async (page, u, ms) => { await page.fill('#urlInput', u); await page.click('button.load'); await page.waitForTimeout(ms || 9000); };
const enterFs = (page, i) => page.evaluate((i) => window.__deck25.fullscreenFrame(i || 0, false), i);
const exitFs = (page) => page.evaluate(() => window.__deck25.fullscreenFrame(0, true));

(async () => {
  const tw = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{streams(first:1){edges{node{broadcaster{login}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.streams.edges[0].node.broadcaster.login;
  const twv = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{user(login:"xqc"){videos(first:1,type:ARCHIVE){edges{node{id}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.user.videos.edges[0].node.id;
  const kl = JSON.parse(await get('https://kick.com/stream/livestreams/en?page=1&limit=1&sort=desc')).data[0]; const kk = (kl.channel && kl.channel.slug) || kl.slug;
  const kv = JSON.parse(await get('https://kick.com/api/v2/channels/xqc/videos')).find(v => v.video && v.video.uuid).video.uuid;
  const YT_OK = (await ytStatus()) === 200;
  if (!YT_OK) console.log('NOTE | YouTube is rate-limiting this network: YouTube cases are skipped');
  // ——— 1. The real bug: YouTube's own ⛶ ———
  let app, page, blank, dispose;
  const errs = [];
  if (YT_OK) {
  ({ app, page, blank, dispose } = await launch('yt'));
  page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  await page.evaluate(() => window.__deck25.run('/layout 1'));
  await play(page, YT, 10000);
  let reproduced = 0, recovered = 0, resumed = 0, stayedFs = 0, detail = [];
  for (let k = 0; k < 4; k++) {
    const r = await page.evaluate(() => { const b = document.querySelector('.screen-frame[data-slot="0"] iframe').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
    await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2); await page.waitForTimeout(700);
    await page.mouse.move(r.x + r.w - 65, r.y + r.h - 105); await page.waitForTimeout(300);
    const oldSrc = await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] iframe').src);
    const rep0 = await page.evaluate(() => window.__deck25.fsGuard().repairs);
    await page.mouse.click(r.x + r.w - 65, r.y + r.h - 105); await page.waitForTimeout(1000);
    if (await isFs(page)) {
      const b0 = await blank();   // before the guard's first repair (about 1.8 s)
      await page.waitForTimeout(8000);   // the guard's rounds
      const rep1 = await page.evaluate(() => window.__deck25.fsGuard().repairs);
      const hit = b0 > 90 || rep1 > rep0;
      if (hit) reproduced++;
      const b1 = await blank(); const fs1 = await isFs(page);
      const src = await page.evaluate(() => { const f = document.querySelector('.screen-frame[data-slot="0"] iframe'); return f ? f.src : ''; });
      detail.push({ k, before: b0, repairs: rep1 - rep0, after: b1, fs: fs1, start: (src.match(/start=(\d+)/) || [])[1] || null });
      if (hit && b1 < 30) recovered++;
      if (hit && fs1) stayedFs++;
      if (hit && /start=\d+/.test(src) && src !== oldSrc) resumed++;
      if (b1 > 30) await page.screenshot({ path: path.join(OUT, 'fsq-still-blank-' + k + '.png') });
    }
    await page.keyboard.press('Escape'); await page.waitForTimeout(1200);
    if (await isFs(page)) { await exitFs(page); await page.waitForTimeout(600); }
  }
  console.log('   ⛶ presses:', JSON.stringify(detail));
  if (reproduced === 0) console.log('SKIP | could not reproduce the blank fullscreen with ⛶ this run (Chromium timing) — synthetic checks below still run');
  else {
    check('The blank fullscreen from YouTube’s own ⛶ is recovered (' + reproduced + ' reproduced)', recovered === reproduced, JSON.stringify(detail));
    check('…still fullscreen (not dropped out)', stayedFs === reproduced);
    check('…and the video resumed near where it was (start= in the new player)', resumed === reproduced, JSON.stringify(detail.map(d => d.start)));
  }
  await dispose();
  }

  // ——— 2. Synthetic blanks (any iframe player) ———
  const SYN = YT_OK ? YT : 'https://www.twitch.tv/' + tw;
  ({ app, page, blank, dispose } = await launch('syn'));
  page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  await page.evaluate(() => window.__deck25.run('/layout 1'));
  await play(page, SYN, 10000);
  await enterFs(page); await page.waitForTimeout(9000);
  const oldEl = await page.evaluate(() => { const f = document.querySelector('.screen-frame[data-slot="0"] iframe'); f.dataset.marker = 'old'; return !!f; });
  check('A healthy fullscreen is left alone (player not rebuilt)', await page.evaluate(() => { const f = document.querySelector('.screen-frame[data-slot="0"] iframe'); return !!f && f.dataset.marker === 'old'; }) && await blank() < 30, 'blank ' + await blank());
  // hide the player: only the empty background remains
  await page.evaluate(() => { document.querySelector('.screen-frame[data-slot="0"] iframe').style.visibility = 'hidden'; });
  await page.waitForTimeout(400);
  const hiddenBlank = await blank();
  await page.evaluate(() => window.__deck25.fsCheckNow(0));
  await page.waitForFunction(() => { const f = document.querySelector('.screen-frame[data-slot="0"] iframe'); return f && f.dataset.marker !== 'old'; }, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(3500);
  const st = await page.evaluate(() => ({ repairs: window.__deck25.fsGuard().repairs, fs: !!document.fullscreenElement, msg: document.getElementById('errorLine').textContent, replaced: !!document.querySelector('.screen-frame[data-slot="0"] iframe') && document.querySelector('.screen-frame[data-slot="0"] iframe').dataset.marker !== 'old' }));
  check('A player that draws nothing in fullscreen is rebuilt (blank ' + hiddenBlank + '% → ' + await blank() + '%)', hiddenBlank > 90 && st.replaced && st.fs && await blank() < 30, JSON.stringify(st));
  check('…and Deck says what it did', /fullscreen picture was blank/.test(st.msg), st.msg);
  // player removed entirely
  await page.evaluate(() => { const s = document.querySelector('.screen-frame[data-slot="0"] .screen'); s.innerHTML = ''; });
  await page.evaluate(() => window.__deck25.fsCheckNow(0));
  await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] .screen iframe, .screen-frame[data-slot="0"] .screen webview'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(5000);
  check('A slot whose player vanished in fullscreen gets a new one', await page.evaluate(() => !!document.querySelector('.screen-frame[data-slot="0"] .screen iframe, .screen-frame[data-slot="0"] .screen webview')) && await isFs(page), 'blank ' + await blank());
  await exitFs(page); await page.waitForTimeout(2500);
  check('Leaving fullscreen: the slot is not blank', await blank() < 50, await blank() + '%');
  await dispose();

  // ——— 3. Deck's own fullscreen on every player type ———
  ({ app, page, blank, dispose } = await launch('all'));
  page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  await page.evaluate(() => window.__deck25.run('/layout 4'));
  for (const [name, url] of [...(YT_OK ? [['YouTube', YT], ['YouTube page player', YT_PAGE]] : []), ['Twitch live', 'https://www.twitch.tv/' + tw], ['Twitch VOD', 'https://www.twitch.tv/videos/' + twv], ['Kick live', 'https://kick.com/' + kk], ['Kick VOD', 'https://kick.com/xqc/videos/' + kv]]) {
    await page.evaluate(() => window.__deck25.run('/clear')); await page.waitForTimeout(500);
    await page.evaluate(() => { const s = document.getElementById('slotPicker'); s.value = '0'; s.dispatchEvent(new Event('change')); });
    await play(page, url, 10000);
    let worst = 0;
    for (let k = 0; k < 3; k++) {
      await enterFs(page); await page.waitForTimeout(8500);
      const b = await blank(); worst = Math.max(worst, b);
      const filled = await page.evaluate(() => { const fe = document.fullscreenElement; const m = fe && fe.querySelector('.screen iframe, .screen webview, .screen video, .screen .twapi-wrap'); if (!m) return false; const r = m.getBoundingClientRect(); return r.width >= innerWidth * 0.97 && r.height >= innerHeight * 0.9; });
      if (b > 30 || !filled) await page.screenshot({ path: path.join(OUT, 'fsq-' + name.replace(/\W+/g, '_') + '-' + k + '.png') });
      worst = filled ? worst : 100;
      await exitFs(page); await page.waitForTimeout(1500);
    }
    check('Fullscreen ×3 on ' + name + ': always painted and filling the screen', worst < 30, 'worst blank ' + worst + '%');
  }
  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await dispose();
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
