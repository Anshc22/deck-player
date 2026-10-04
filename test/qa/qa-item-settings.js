// Settings remembered per video / VOD / stream: default speed 1.5; one video
// set to 1.75 comes back at 1.75, others open at 1.5 (not the previous
// video's speed). YouTube (Deck's control and YouTube's own speed menu),
// Twitch VODs (speed set inside the Twitch player, and changed there), Kick
// VODs (native player), volume, a live channel, Forget, and the off switch.
// Usage: node test/qa/qa-item-settings.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-itemset'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(path.join(PROFILE, 'deck-settings.json'), JSON.stringify({ speedYoutube: 1.5 }));
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }).on('error', () => res('')));
const YA = 'https://www.youtube.com/watch?v=QZzdxnQe3Yw', YB = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

(async () => {
  const tw = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{user(login:"xqc"){videos(first:3,type:ARCHIVE){edges{node{id}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.user.videos.edges.map(e => 'https://www.twitch.tv/videos/' + e.node.id);
  const kv = JSON.parse(await get('https://kick.com/api/v2/channels/xqc/videos')).filter(v => v.video && v.video.uuid).slice(0, 2).map(v => 'https://kick.com/xqc/videos/' + v.video.uuid);
  const twl = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{streams(first:1){edges{node{broadcaster{login}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.streams.edges[0].node.broadcaster.login;
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1200);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const play = async (u, wait) => { await page.fill('#urlInput', u); await page.click('button.load'); await page.waitForTimeout(wait || 5000); };
  const speed = () => page.evaluate(() => window.__deck25.slotSpeedOf(0));
  const mem = (u) => page.evaluate((u) => window.__deck25.itemMem(u), u);
  const ytRate = async () => { const f = page.frames().find(x => /youtube\.com\/embed/.test(x.url())); if (!f) return null; try { return await f.evaluate(() => { const v = document.querySelector('video'); return v ? v.playbackRate : null; }); } catch (e) { return null; } };
  const waitYt = async (r) => { for (let k = 0; k < 20; k++) { const v = await ytRate(); if (v != null && Math.abs(v - r) < 0.01) return v; await page.waitForTimeout(500); } return ytRate(); };

  // ——— YouTube ———
  await play(YA);
  check('Default speed for a video: 1.5', await speed() === 1.5, await speed());
  check('…and the YouTube player plays at 1.5', Math.abs((await waitYt(1.5)) - 1.5) < 0.01, await ytRate());
  await page.evaluate(() => window.__deck25.setSlotSpeed(0, 1.75));
  check('Setting 1.75 on this video remembers it', ((await mem(YA)) || {}).speed === 1.75, JSON.stringify(await mem(YA)));
  await play(YB);
  check('Another video opens at the default 1.5 (not the previous 1.75)', await speed() === 1.5 && !(await mem(YB)), await speed());
  await play(YA);
  check('The first video comes back at 1.75', await speed() === 1.75, await speed());
  check('…the player really plays at 1.75', Math.abs((await waitYt(1.75)) - 1.75) < 0.01, await ytRate());
  check('…and Deck says it restored your settings', /your settings for this video — 1\.75×/.test(await page.evaluate(() => document.getElementById('errorLine').textContent)), await page.evaluate(() => document.getElementById('errorLine').textContent));
  // Changed in YouTube's own speed menu
  const f = page.frames().find(x => /youtube\.com\/embed/.test(x.url()));
  await f.evaluate(() => { const p = document.getElementById('movie_player'); if (p && p.setPlaybackRate) p.setPlaybackRate(1.25); });
  await page.waitForFunction((u) => { const m = window.__deck25.itemMem(u); return m && m.speed === 1.25; }, YA, { timeout: 15000 }).catch(() => {});
  check('Speed changed in YouTube’s own menu is remembered too', ((await mem(YA)) || {}).speed === 1.25, JSON.stringify(await mem(YA)));
  // Volume
  await page.evaluate(() => { const s = document.querySelector('.vol-slider[data-slot="0"]'); s.value = '35'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(2600);
  check('Volume is remembered with it', ((await mem(YA)) || {}).volume === 35, JSON.stringify(await mem(YA)));

  // ——— Twitch VODs (speed inside the Twitch player) ———
  await play(tw[0], 3000);
  await page.waitForFunction(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); return c && c._twReady; }, null, { timeout: 30000 }).catch(() => {});
  let fr = null;
  for (let k = 0; k < 20; k++) { fr = await page.evaluate(() => window.__deck25.frameRate(0)); if (fr != null && Math.abs(fr - 1.5) < 0.01) break; await page.waitForTimeout(700); }
  check('Twitch VOD plays at the default 1.5 (set inside the Twitch player)', fr != null && Math.abs(fr - 1.5) < 0.01, fr);
  await page.evaluate(() => window.__deck25.setSlotSpeed(0, 2));
  await page.waitForTimeout(1500);
  check('Twitch VOD set to 2× → the player plays at 2 and it is remembered', Math.abs((await page.evaluate(() => window.__deck25.frameRate(0))) - 2) < 0.01 && ((await mem(tw[0])) || {}).speed === 2, JSON.stringify(await mem(tw[0])));
  await play(tw[1], 3000);
  check('Another Twitch VOD opens at 1.5', await speed() === 1.5, await speed());
  await play(tw[0], 3000);
  await page.waitForFunction(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); return c && c._twReady; }, null, { timeout: 30000 }).catch(() => {});
  for (let k = 0; k < 20; k++) { fr = await page.evaluate(() => window.__deck25.frameRate(0)); if (fr != null && Math.abs(fr - 2) < 0.01) break; await page.waitForTimeout(700); }
  check('Back to the first Twitch VOD: 2× again, in the player', await speed() === 2 && fr != null && Math.abs(fr - 2) < 0.01, await speed() + ' / ' + fr);
  // Changed inside the Twitch player (after Deck's speed took hold)
  const tf = page.frames().find(x => /player.twitch.tv/.test(x.url()));
  await page.waitForTimeout(8000);   // past Deck's start-up hold
  await tf.evaluate(() => { document.querySelector('video').playbackRate = 1.25; });
  await page.waitForFunction((u) => { const m = window.__deck25.itemMem(u); return m && m.speed === 1.25; }, tw[0], { timeout: 15000 }).catch(() => {});
  check('Speed changed inside the Twitch player is remembered', ((await mem(tw[0])) || {}).speed === 1.25, JSON.stringify(await mem(tw[0])));

  // ——— Kick VODs (native player) ———
  await play(kv[0], 6000);
  check('Kick VOD opens at the default 1.5', await speed() === 1.5 && await page.evaluate(() => { const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main, .screen-frame[data-slot="0"] video'); return v ? Math.abs(v.playbackRate - 1.5) < 0.01 : 'no video'; }), await speed());
  await page.evaluate(() => window.__deck25.setSlotSpeed(0, 1.25));
  check('Kick VOD set to 1.25 is remembered', ((await mem(kv[0])) || {}).speed === 1.25, JSON.stringify(await mem(kv[0])));
  await play(kv[1], 5000);
  check('Another Kick VOD opens at 1.5', await speed() === 1.5, await speed());
  await play(kv[0], 6000);
  const kr = await page.evaluate(() => { const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main, .screen-frame[data-slot="0"] video'); return v ? v.playbackRate : null; });
  check('Back to the first Kick VOD: 1.25 again, in the player', await speed() === 1.25 && Math.abs(kr - 1.25) < 0.01, await speed() + ' / ' + kr);

  // ——— Live channel: volume per channel ———
  const L = 'https://www.twitch.tv/' + twl;
  await play(L, 4000);
  await page.evaluate(() => { const s = document.querySelector('.vol-slider[data-slot="0"]'); s.value = '22'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(2600);
  await play(YB, 3000);
  await play(L, 3000);
  check('A live channel gets its volume back when opened again', await page.evaluate(() => window.__deck25.slotVolume ? window.__deck25.slotVolume(0) : (document.querySelector('.vol-slider[data-slot="0"]') || {}).value) == 22, await page.evaluate(() => (document.querySelector('.vol-slider[data-slot="0"]') || {}).value));

  // ——— Forget + off switch ———
  await play(YA, 3000);
  const b = await page.evaluate(() => { const r = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect(); return { x: r.left + 10, y: r.top + 10 }; });
  await page.evaluate((u) => { const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }); const row = document.createElement('div'); row.dataset.tipUrl = u; row.style.cssText = 'position:fixed;left:0;top:0;width:20px;height:20px;z-index:99999'; row.id = 'deckTestRow'; document.body.appendChild(row); row.dispatchEvent(ev); }, YA);
  await page.waitForTimeout(300);
  const forget = await page.evaluate(() => { const b = document.querySelector('.deck-ctx-menu .ctx-imem'); const t = b && b.textContent; if (b) b.click(); const r = document.getElementById('deckTestRow'); if (r) r.remove(); return t; });
  check('Right-click ▸ "Forget saved settings (…)" clears it', /Forget saved settings \(1\.25×/.test(forget || '') && !(await mem(YA)), forget);
  await play(YB, 2000); await play(YA, 3000);
  check('…so it opens at the default again', await speed() === 1.5, await speed());
  const before = await mem(YA);
  await page.evaluate(() => localStorage.setItem('deck_item_mem', '0'));
  await page.evaluate(() => window.__deck25.setSlotSpeed(0, 1.1));
  await page.waitForTimeout(2500);
  check('Setting off: nothing is remembered', JSON.stringify(await mem(YA)) === JSON.stringify(before) && !((await mem(YA)) || {}).speed, 'before ' + JSON.stringify(before) + ' after ' + JSON.stringify(await mem(YA)));
  await page.evaluate(() => localStorage.setItem('deck_item_mem', '1'));
  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) {} process.exit(1); });
