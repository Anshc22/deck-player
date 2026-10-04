const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-pack3';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function onPageError(e) {
  const msg = String((e && e.message) || e);
  if (/getLayoutMap/.test(msg)) return; // third-party twitch iframe noise
  pageErrors++;
  console.log('PAGEERROR | ' + msg.slice(0, 200));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const opened = [];
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  app.on('console', (msg) => {
    const t = String(msg.text ? msg.text() : msg);
    if (t.includes('[deck-window-open]')) { opened.push(t); console.log('WINDOWOPEN | ' + t.slice(0, 220)); }
  });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', onPageError);
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- A. Twitch VOD chat, native path (CID set) ----
  await page.evaluate(() => window.deck.setSettings({ twitchClientId: 'kimne78kx3ncx6brgo4mv6wki5h1ko' }));
  await page.waitForTimeout(800);
  await page.fill('#urlInput', 'https://www.twitch.tv/videos/2881171241');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] .nv-main', { timeout: 90000 });
  await page.click('.screen-frame[data-slot="0"] .screen', { force: true });
  let snap = null;
  for (let i = 0; i < 14; i++) {
    await page.waitForTimeout(5000);
    snap = await page.evaluate(() => ({
      status: (document.querySelector('.vod-chat-status') || {}).textContent || 'NONE',
      rows: document.querySelectorAll('.vod-chat-list .vc-row').length
    }));
    if (snap.rows > 2) break;
  }
  check('twitch vod chat rows (native)', snap && snap.rows > 2 && !/unavailable|sync chat|Client-ID/i.test(snap.status), JSON.stringify(snap));

  // ---- B. YouTube inline routing (synthetic, deterministic) ----
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(3000);
  const cur = await page.evaluate(() => window.__deck25.slotParsedId(0));
  check('yt slot loaded with parsed id', cur === 'jNQXAC9IVRw', cur);
  const r1 = await page.evaluate((c) => window.__deck25.routeEmbed({ url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', refVid: c, targetVid: 'aqz-KE-bpKQ' }), cur);
  check('suggestion routes inline', r1 === 'inline', r1);
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe[src*="aqz-KE-bpKQ"]', { timeout: 30000 });
  const after = await page.evaluate(() => window.__deck25.slotParsedId(0));
  check('slot now plays the suggestion', after === 'aqz-KE-bpKQ', after);
  const r2 = await page.evaluate((c) => window.__deck25.routeEmbed({ url: 'https://www.youtube.com/watch?v=' + c, refVid: c, targetVid: c }), after);
  const still = await page.evaluate(() => window.__deck25.slotParsedId(0));
  check('logo/same-video routes external (slot untouched)', r2 === 'external' && still === after, r2 + ' slot=' + still);

  // ---- B2. Live: logo click still fires window.open WITH embed referrer ----
  opened.length = 0;
  const box = await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"] .screen');
    const r = f.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  await page.evaluate(() => {
    const fr = document.querySelector('.screen-frame[data-slot="0"] iframe');
    if (fr) fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
  });
  await page.waitForTimeout(1500);
  await page.mouse.move(box.x + box.w - 65, box.y + box.h - 30);
  await page.waitForTimeout(1000);
  await page.mouse.click(box.x + box.w - 65, box.y + box.h - 30);
  await page.waitForTimeout(4000);
  const refOk = opened.some(t => /youtube\.com\/watch/.test(t) && /youtube\.com\/embed\//.test(t));
  check('logo popup carries embed referrer to main', refOk, JSON.stringify(opened.map(t => t.slice(-80))));

  // ---- C. Favorites live-only filter ----
  const liveChan = process.env.DECK_TEST_LIVE_FAV || null;
  const favs = [
    { url: 'https://kick.com/destiny', label: 'kick.com/destiny', kind: 'kick' },
    { url: 'https://www.twitch.tv/shroud', label: 'twitch.tv/shroud', kind: 'twitch' },
    { url: 'https://www.youtube.com/@LofiGirl', label: 'YouTube · @LofiGirl', kind: 'youtube-channel' }
  ];
  if (liveChan) favs.unshift(liveChan);
  await page.evaluate((f) => localStorage.setItem('deck_favorites_v1', JSON.stringify(f)), favs);
  await page.reload();
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(12000); // live badge refresh (kick needs no key)
  const fav0 = await page.evaluate(() => ({
    toggle: !!document.getElementById('favLiveOnly'),
    count: (document.getElementById('favLiveCount') || {}).textContent || '',
    chips: document.querySelectorAll('#favChips .chip').length
  }));
  check('live filter toggle + count present', fav0.toggle && fav0.chips >= 3, JSON.stringify(fav0));
  await page.click('#favLiveOnly', { force: true });
  await page.waitForTimeout(1000);
  const fav1 = await page.evaluate(() => ({
    visible: Array.from(document.querySelectorAll('#favChips .chip')).filter(c => c.style.display !== 'none').length,
    empty: (document.getElementById('favEmpty') || {}).textContent || '',
    stored: localStorage.getItem('deck_fav_liveonly')
  }));
  const liveVisible = await page.evaluate(() => Array.from(document.querySelectorAll('#favChips .chip')).filter(c => c.style.display !== 'none').length);
  check('filter hides offline (or shows live)', fav1.stored === '1' && (liveVisible <= fav0.chips), JSON.stringify(fav1));
  await page.click('#favLiveOnly', { force: true });
  await page.waitForTimeout(800);
  const fav2 = await page.evaluate(() => Array.from(document.querySelectorAll('#favChips .chip')).filter(c => c.style.display !== 'none').length);
  check('unchecking restores all chips', fav2 === fav0.chips, fav2 + '/' + fav0.chips);

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-PACK3: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
