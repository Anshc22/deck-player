// v27 features, part B: Up Next (channels you watch, hidden watched videos,
// Shorts / past-live tags), right-click menu + custom playlists, live
// streams in Continue watching, theme + accent on text / tooltips, live
// chat theming, follow / subscribe (status only — never changes an account).
// Usage: node test/qa/qa-v27-b.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-v27b'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 260) : '')); };
const VID = 'QZzdxnQe3Yw';                 // WCL
const LOFI = 'UCSJ4gkVC6NrvII8umztf0Ow';   // Lofi Girl (a "channel you watch")

// Watchdog: if the page stops answering, print where its main thread is.
async function stackOf(app) {
  return app.evaluate(async ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    try { wc.debugger.attach('1.3'); } catch (e) {}
    return await new Promise((resolve) => {
      wc.debugger.on('message', (_e, method, params) => { if (method === 'Debugger.paused') { resolve(params.callFrames.slice(0, 14).map(fr => (fr.functionName || '(anon)') + ' @' + fr.location.lineNumber + ':' + fr.location.columnNumber)); wc.debugger.sendCommand('Debugger.resume').catch(() => {}); } });
      wc.debugger.sendCommand('Debugger.enable').then(() => wc.debugger.sendCommand('Debugger.pause')).catch(e => resolve('err ' + e.message));
      setTimeout(() => resolve('no pause'), 8000);
    });
  });
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  // Never let a test change a real account.
  await app.evaluate(({ ipcMain }) => { ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe'].forEach(ch => { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked in test' })); } catch (e) {} }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1200);
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);
  let lastStep = 'start';
  const ping = async (label) => { const t = Date.now(); const r = await Promise.race([page.evaluate(() => 1), new Promise(res => setTimeout(() => res('HUNG'), 5000))]); if (r === 'HUNG') { console.log('   PAGE STOPPED ANSWERING after: ' + lastStep + ' → ' + label); await app.close().catch(() => {}); process.exit(3); } lastStep = label + ' (' + (Date.now() - t) + 'ms)'; };

  // ——— Up Next: a remembered channel + a watched video hidden ———
  await page.evaluate((cid) => { localStorage.setItem('deck_viewed_channels_v1', JSON.stringify({ ['yt:' + cid]: { platform: 'youtube', id: cid, name: 'Lofi Girl', secs: 900, last: Date.now() } })); }, LOFI);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=' + VID); await page.click('button.load'); await page.waitForTimeout(4000);
  await page.click('#moreBtn'); await page.click('#relatedBtn');
  await page.waitForFunction(() => { const r = window.__deck25.relItems(); return r && r.some(x => x.fromWatched); }, null, { timeout: 90000 }).catch(() => {});
  let rel = await page.evaluate(() => window.__deck25.relItems());
  const fromW = (rel || []).filter(x => x.fromWatched);
  check('Up Next mixes in "Channel you watch" videos (non-favorite channel)', fromW.length >= 1 && fromW.every(x => /Channel you watch · Lofi Girl/.test(x.sub)), JSON.stringify(fromW.slice(0, 2)));
  const idx = (rel || []).findIndex(x => x.fromWatched);
  check('…mixed in, not dumped at the end (first within the top 4)', idx >= 0 && idx <= 3, 'first at ' + idx);
  // mark one Up Next video 96% watched → gone after refresh, with a note
  const victim = (rel || []).find(x => x.url && !x.fromWatched && /watch\?v=/.test(x.url));
  await page.evaluate((u) => { const id = u.split('v=')[1]; const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}'); m['yt:' + id] = { first: Date.now() - 9e5, last: Date.now(), max: 960, dur: 1000 }; localStorage.setItem('deck_watched_v1', JSON.stringify(m)); }, victim.url);
  // Re-render the same list (a refetch may return different videos).
  await page.evaluate(() => window.__deck25.rerenderRelated());
  await page.waitForFunction((u) => { const r = window.__deck25.relItems(); return r && r.length > 3 && !r.some(x => x.url === u); }, victim.url, { timeout: 90000 }).catch(() => {});
  rel = await page.evaluate(() => window.__deck25.relItems());
  check('Fully watched (≥ 95%) video hidden from Up Next, with a note', !rel.some(x => x.url === victim.url) && rel.some(x => x.info && /hidden/.test(x.info)), JSON.stringify(rel.filter(x => x.info)));
  await page.screenshot({ path: path.join(OUT, 'v27-upnext.png') }).catch(() => {});

  // ——— Right-click menu + playlists ———
  const card = page.locator('#relatedList .rel-item').first();
  await card.click({ button: 'right' });
  await page.waitForSelector('.deck-ctx-menu', { timeout: 5000 }).catch(() => {});
  const menu = await page.evaluate(() => [...document.querySelectorAll('.deck-ctx-menu .ctx-item span')].map(s => s.textContent));
  check('Right-click menu: play / queue / playlist / watch later / follow / VODs / copy', ['Play in slot', 'Add to Media queue', 'Add to playlist', 'Watch later', 'Subscribe', 'Browse', 'Copy link'].every(k => menu.some(t => t.indexOf(k) >= 0)), JSON.stringify(menu));
  await page.screenshot({ path: path.join(OUT, 'v27-ctxmenu.png') }).catch(() => {});
  await page.hover('.deck-ctx-menu .ctx-sub'); await page.waitForTimeout(300);
  await ping("await page.hover('.deck-ctx-menu .ctx-sub'); await page.wait");
  await page.evaluate(() => { const b = [...document.querySelectorAll('.ctx-submenu .ctx-item')].find(x => /New playlist/.test(x.textContent)); b && b.click(); });
  await ping("await page.evaluate(() => { const b = [...document.querySele");
  await page.waitForTimeout(400);
  // askText modal
  await page.evaluate(() => { const inp = document.querySelector('.modal-backdrop.open input[type=text], .modal-backdrop.open input:not([type])'); if (inp) inp.value = 'Wild Rift picks'; });
  await ping("await page.evaluate(() => { const inp = document.querySelect");
  await page.evaluate(() => { const ok = [...document.querySelectorAll('.modal-backdrop.open button')].find(b => /ok|save|create/i.test(b.textContent)) || document.querySelector('.modal-backdrop.open button.primary'); ok && ok.click(); });
  await ping("await page.evaluate(() => { const ok = [...document.querySel");
  await page.waitForTimeout(600);
  let pls = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_playlists_v1') || '{}'));
  check('Add to playlist → New playlist… creates it with the item', pls['Wild Rift picks'] && pls['Wild Rift picks'].length === 1, JSON.stringify(Object.keys(pls)) + ' | ' + await msg());
  // add the slot's video and the Continue card via right-click → existing playlist
  await page.locator('.screen-frame[data-slot="0"]').click({ button: 'right', position: { x: 3, y: 3 } });
  await ping("await page.locator('.screen-frame[data-slot=\"0\"]').click({ b");
  await page.hover('.deck-ctx-menu .ctx-sub'); await page.waitForTimeout(300);
  await ping("await page.hover('.deck-ctx-menu .ctx-sub'); await page.wait");
  await page.evaluate(() => { const b = [...document.querySelectorAll('.ctx-submenu .ctx-item')].find(x => /Wild Rift picks/.test(x.textContent)); b && b.click(); });
  await ping("await page.evaluate(() => { const b = [...document.querySele");
  await page.waitForTimeout(400);
  pls = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_playlists_v1') || '{}'));
  check('Right-click a slot → add its video to an existing playlist', pls['Wild Rift picks'].length === 2 && pls['Wild Rift picks'].some(it => it.url.includes(VID)), JSON.stringify(pls['Wild Rift picks'].map(i => i.url)));
  const reel = await page.evaluate(() => ({ cards: [...document.querySelectorAll('#plList .pl-card .cc-label')].map(x => x.textContent), sub: (document.querySelector('#plList .pl-card .cc-sub') || {}).textContent }));
  check('Library "PLAYLISTS" row shows the playlist', reel.cards.includes('Wild Rift picks') && /2 items/.test(reel.sub || ''), JSON.stringify(reel));
  // drop onto the playlist card
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'); document.querySelector('#plList .pl-card').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); });
  await ping("await page.evaluate(() => { const dt = new DataTransfer(); d");
  await page.waitForTimeout(400);
  pls = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_playlists_v1') || '{}'));
  check('Dropping a link onto a playlist card adds it', pls['Wild Rift picks'].length === 3, pls['Wild Rift picks'].length);
  // open window, reorder, play all
  await page.click('#plList .pl-card .pl-open'); await page.waitForTimeout(500);
  await ping("await page.click('#plList .pl-card .pl-open'); await page.wa");
  const win = await page.evaluate(() => ({ open: !!document.querySelector('#fxModal.open .pl-items'), rows: document.querySelectorAll('#fxModal .pl-row').length, name: (document.querySelector('#fxModal .pl-name') || {}).value }));
  check('Playlist window lists items', win.open && win.rows === 3 && win.name === 'Wild Rift picks', JSON.stringify(win));
  const before = pls['Wild Rift picks'].map(i => i.url);
  await page.evaluate(() => document.querySelectorAll('#fxModal .pl-row .pl-r-down')[0].click()); await page.waitForTimeout(300);
  await ping("await page.evaluate(() => document.querySelectorAll('#fxModa");
  pls = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_playlists_v1') || '{}'));
  check('Reorder (↓) moves an item', pls['Wild Rift picks'][1].url === before[0] && pls['Wild Rift picks'][0].url === before[1]);
  await page.screenshot({ path: path.join(OUT, 'v27-playlist.png') }).catch(() => {});
  await page.click('#fxModal .pl-w-play'); await page.waitForTimeout(1500);
  await ping("await page.click('#fxModal .pl-w-play'); await page.waitForT");
  const q = await page.evaluate(() => [...document.querySelectorAll('#queueList .queue-item')].map(r => r.dataset.tipUrl));
  check('Play all: playlist becomes the Media queue and starts', q.length === 3 && q[0] === pls['Wild Rift picks'][0].url, JSON.stringify(q));
  console.log('   step: closing playlist window');
  const closed = await Promise.race([page.evaluate(() => { document.getElementById('fxModal').classList.remove('open'); return 'ok'; }), new Promise(r => setTimeout(() => r('TIMEOUT'), 6000))]);
  if (closed === 'TIMEOUT') { console.log('   PAGE HUNG — stack:', JSON.stringify(await stackOf(app), null, 1)); await app.close().catch(() => {}); process.exit(2); }

  // ——— Live stream in Continue watching; removed when offline ———
  const LIVE = 'https://www.twitch.tv/deckqa_live_test';
  await page.evaluate((u) => { localStorage.setItem('deck_live_cw_v1', JSON.stringify({ [u]: { url: u, platform: 'twitch', channel: 'deckqa_live_test', label: 'DeckQA live', since: Date.now() - 3600000, last: Date.now() } })); window.__deck25.liveStatus(u, 'on'); }, LIVE);
  await page.evaluate(() => window.__deck25.renderContinue()); await page.waitForTimeout(400);
  let live = await page.evaluate(() => [...document.querySelectorAll('#continueList .cc-live')].map(c => c.textContent));
  check('Live Twitch stream shows in Continue watching (LIVE)', live.length === 1 && /LIVE/.test(live[0]) && /DeckQA live/.test(live[0]), JSON.stringify(live));
  await page.evaluate((u) => window.__deck25.liveStatus(u, 'off'), LIVE);
  await page.evaluate(() => window.__deck25.renderContinue()); await page.waitForTimeout(400);
  live = await page.evaluate(() => [...document.querySelectorAll('#continueList .cc-live')].length);
  check('…and leaves when the channel is offline', live === 0, live);

  // ——— Theme + accent reach text, labels and tooltips ———
  await page.fill('#urlInput', '/theme paper'); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
  const th = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const tip = document.getElementById('deckFloatTip');
    const probe = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).color : null; };
    const toRgb = (c) => { const d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); const r = getComputedStyle(d).color; d.remove(); return r; };
    return { text: toRgb(cs.getPropertyValue('--text')), dim: toRgb(cs.getPropertyValue('--text-dim')), raised: toRgb(cs.getPropertyValue('--bg-raised')),
      tipColor: getComputedStyle(tip).color, tipBg: getComputedStyle(tip).backgroundColor, reelLabel: probe('.reel-label'), groupLabel: probe('.menu-group-label'), chip: probe('.chip .label') };
  });
  check('Paper theme: tooltip uses the theme surface + text', th.tipColor === th.text && th.tipBg === th.raised, JSON.stringify(th));
  check('Paper theme: labels use theme text tones', th.reelLabel === th.dim && th.groupLabel === th.dim, JSON.stringify({ reel: th.reelLabel, grp: th.groupLabel, dim: th.dim }));
  // accent colour
  await page.evaluate(() => { document.documentElement.style.setProperty('--focus', '#00a3ff'); });
  await page.click('#moreBtn'); await page.waitForTimeout(200);
  const acc = await page.evaluate(() => getComputedStyle(document.getElementById('moreSearch')).getPropertyValue('border-color'));
  await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  check('Accent reaches new UI (focused search border)', /0, 163, 255/.test(acc), acc);
  await page.screenshot({ path: path.join(OUT, 'v27-paper.png') }).catch(() => {});
  await page.fill('#urlInput', '/theme default'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  await page.evaluate(() => { document.documentElement.style.removeProperty('--focus'); });

  // ——— Live chat theming (injected stylesheet in the chat frame) ———
  // A YouTube stream that is live right now (Lofi Girl is sometimes offline).
  const liveId = await new Promise(res => require('https').get('https://www.youtube.com/results?search_query=live&sp=EgJAAQ%3D%3D', { headers: { 'User-Agent': 'Mozilla/5.0' } }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res((b.match(/"videoId":"([A-Za-z0-9_-]{11})"/) || [])[1] || 'jfKfPfyJRdk')); }).on('error', () => res('jfKfPfyJRdk')));
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=' + liveId); await page.click('button.load');
  await page.waitForTimeout(12000);
  const chatCss = await app.evaluate(async ({ webContents }) => {
    for (const wc of webContents.getAllWebContents()) for (const f of wc.mainFrame.framesInSubtree) {
      if (!/live_chat|twitch\.tv\/embed|kick\.com\/popout/.test(f.url)) continue;
      try { return await f.executeJavaScript("(() => { const s = document.getElementById('deck-theme'); return s ? { len: s.textContent.length, bg: getComputedStyle(document.body).backgroundColor } : null; })()"); } catch (e) { return 'err ' + e.message; }
    }
    return 'no chat frame';
  });
  const bgNow = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = getComputedStyle(document.documentElement).getPropertyValue('--bg'); document.body.appendChild(d); const r = getComputedStyle(d).color; d.remove(); return r; });
  check('YouTube live chat gets the theme stylesheet (background = theme)', chatCss && chatCss.len > 100 && chatCss.bg === bgNow, JSON.stringify(chatCss) + ' vs ' + bgNow);
  await page.screenshot({ path: path.join(OUT, 'v27-chat.png') }).catch(() => {});

  // ——— Follow: status check only (fresh profile → asks to sign in) ———
  const fol = await page.evaluate(() => window.deck.webFollow({ platform: 'twitch', channel: 'twitch', action: 'status' }));
  check('Twitch follow check: not signed in → asks to sign in (no account touched)', fol && fol.needLogin === true, JSON.stringify(fol));
  const extras = await page.evaluate(() => { const b = document.querySelector('.screen-frame[data-slot="0"] .slot-settings-btn'); b && b.click(); return new Promise(r => setTimeout(() => r([...document.querySelectorAll('.slot-popup [data-k="extras"] button')].map(x => x.textContent)), 400)); });
  check('Slot extras offer Subscribe ± for YouTube', extras.some(t => /Subscribe/.test(t)), JSON.stringify(extras));
  check('No page errors', !errs.length, errs.slice(0, 3).join(' || '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
