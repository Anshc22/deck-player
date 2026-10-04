// Live viewer counts stay current everywhere: key-free counts for any Twitch
// / Kick stream (no Client-ID, not a favorite), one ticker that refreshes the
// slot pill, chat header + tabs, queue rows, favorite chips, VOD browser live
// strip in place, hides counts when a stream ends, and the Settings interval.
// Usage: node test/qa/qa-live-viewers.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-lv'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }).on('error', () => res('')));

(async () => {
  const tw = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{streams(first:3){edges{node{broadcaster{login}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.streams.edges.map(e => e.node.broadcaster.login);
  let kk = null;
  try { const kl = JSON.parse(await get('https://kick.com/stream/livestreams/en?page=1&limit=1&sort=desc')).data[0]; kk = (kl.channel && kl.channel.slug) || kl.slug; } catch (e) {}
  const T1 = 'https://www.twitch.tv/' + tw[0], T2 = 'https://www.twitch.tv/' + tw[1], K1 = kk ? 'https://kick.com/' + kk : null;
  console.log('live now: ' + [T1, T2, K1].join(' '));
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ ipcMain }) => { ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'web-follow', 'web-login', 'twitch-send', 'youtube-send'].forEach(ch => { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked in test' })); } catch (e) {} }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const pill = (i) => page.evaluate((i) => { const e = document.querySelector('.screen-frame[data-slot="' + i + '"] .slot-stats'); return e && e.classList.contains('show') ? e.textContent : ''; }, i);

  check('Default refresh: every 30 s', await page.evaluate(() => window.__deck25.lvEvery()) === 30000);
  // ——— Slots: no Client-ID, not favorites ———
  await page.evaluate(() => window.__deck25.run('/layout 2'));
  await page.evaluate((u) => window.__deck25.lvLoad(u, 0), T1); await page.waitForTimeout(1500);
  if (K1) { await page.evaluate((u) => window.__deck25.lvLoad(u, 1), K1); await page.waitForTimeout(1500); }
  const slotsNow = [await page.evaluate(() => window.__deck25.slotUrl(0)), await page.evaluate(() => window.__deck25.slotUrl(1))];
  console.log('slots: ' + JSON.stringify(slotsNow));
  await page.evaluate(() => window.__deck25.lvTick());
  await page.waitForFunction(() => /watching/.test((document.querySelector('.screen-frame[data-slot="0"] .slot-stats.show') || {}).textContent || ''), null, { timeout: 30000 }).catch(() => {});
  check('Twitch slot (no Client-ID, not a favorite) shows live viewers', /\d.* watching/.test(await pill(0)), await pill(0));
  if (K1 && slotsNow[1] === K1) {
    await page.waitForFunction(() => /watching/.test((document.querySelector('.screen-frame[data-slot="1"] .slot-stats.show') || {}).textContent || ''), null, { timeout: 30000 }).catch(() => {});
    check('Kick slot shows live viewers', /\d.* watching/.test(await pill(1)), await pill(1));
  } else console.log('SKIP | Kick slot (no live Kick channel found / loaded)');
  const chat = await page.evaluate(() => ({ head: (document.getElementById('chatViewerCount') || {}).textContent || '', tabs: [...document.querySelectorAll('#chatTabs .chat-tab .tab-viewers')].map(e => e.textContent) }));
  check('Chat header + chat tabs show the counts', /watching/.test(chat.head) && chat.tabs.length >= 1, JSON.stringify(chat));

  // ——— Injected change: every view updates in place ———
  await page.evaluate((u) => window.__deck25.queueAdd(u), T1);
  await page.evaluate((u) => { document.getElementById('urlInput').value = u; document.getElementById('favAddBtn').click(); }, T1);
  await page.waitForTimeout(800);
  await page.evaluate((u) => window.__deck25.lvSet(u, 12345), T1); await page.waitForTimeout(400);
  const snap = () => page.evaluate((u) => ({
    pill: (document.querySelector('.screen-frame[data-slot="0"] .slot-stats') || {}).textContent || '',
    head: ((document.querySelectorAll('#chatTabs .chat-tab .tab-viewers')[0]) || {}).textContent || '',
    queue: [...document.querySelectorAll('#queueList .q-viewers')].map(e => e.textContent),
    tagged: [...document.querySelectorAll('[data-vv-url="' + u + '"]')].filter(e => e.style.display !== 'none').map(e => e.textContent)
  }), T1);
  let s = await snap();
  check('Slot pill follows the new count', /12\.3K watching/.test(s.pill), s.pill);
  check('Chat tab follows the new count', /12.3K/.test(s.head), s.head);
  check('Queue row follows the new count', s.queue.some(t => /12\.3K/.test(t)), JSON.stringify(s.queue));
  await page.evaluate((u) => window.__deck25.lvSet(u, 45678), T1); await page.waitForTimeout(400);
  s = await snap();
  check('A second change repaints everything again (45.7K)', /45\.7K/.test(s.pill) && /45\.7K/.test(s.head) && s.queue.some(t => /45\.7K/.test(t)), JSON.stringify(s));
  // Favorite chip (the ★ button pins the active slot's stream)
  const FU = await page.evaluate(() => (document.querySelector('#favChips .chip') || {}).dataset.url);
  await page.evaluate((u) => window.__deck25.lvSet(u, 23456), FU); await page.waitForTimeout(600);
  const favTxt = () => page.evaluate((u) => [...document.querySelectorAll('#favChips [data-vv-url="' + u + '"]')].map(e => e.textContent), FU);
  check('Favorite chip carries the live count', (await favTxt()).some(t => /23\.5K/.test(t)), FU + ' ' + JSON.stringify(await favTxt()));
  const favEl = await page.evaluateHandle((u) => document.querySelector('#favChips [data-vv-url="' + u + '"]'), FU);
  await page.evaluate((u) => window.__deck25.lvSet(u, 34567), FU); await page.waitForTimeout(400);
  check('…and follows a change in place (same chip element, no re-render)', await page.evaluate((el) => !!(el && el.isConnected && /34\.6K/.test(el.textContent)), favEl));
  // ——— Real refresh replaces the fake number ———
  await page.evaluate(() => window.__deck25.lvTick());
  await page.waitForFunction(() => !/45\.7K/.test((document.querySelector('.screen-frame[data-slot="0"] .slot-stats') || {}).textContent || ''), null, { timeout: 30000 }).catch(() => {});
  s = await snap();
  check('A refresh brings back the real count everywhere', !/45\.7K/.test(s.pill + s.head + s.queue.join() + s.tagged.join()) && /watching/.test(s.pill), JSON.stringify(s));
  // ——— Stream ends: counts disappear ———
  await page.evaluate((u) => window.__deck25.lvSet(u, null), T1); await page.waitForTimeout(400);
  s = await snap();
  check('Stream ended: the counts are hidden (no stale number)', !/watching/.test(s.pill) && s.queue.length === 0 && s.tagged.length === 0, JSON.stringify(s));

  // ——— VOD browser live strip updates in place ———
  await page.evaluate(() => document.getElementById('moreBtn').click()); await page.waitForTimeout(200);
  await page.evaluate(() => { const b = [...document.querySelectorAll('#moreMenu button')].find(b => /VOD browser/i.test(b.textContent)); b && b.click(); });
  await page.waitForSelector('#vodBrowser.open');
  await page.fill('#vodBrowser .vb-q', T2); await page.click('#vodBrowser .vb-go');
  await page.waitForFunction(() => window.__deck25.vbLive().shown, null, { timeout: 45000 }).catch(() => {});
  await page.evaluate((u) => window.__deck25.lvSet(u, 77000), T2); await page.waitForTimeout(400);
  const vbTag = await page.evaluate(() => (document.querySelector('#vodBrowser .vb-live-tag') || {}).textContent || '');
  check('VOD browser "Live now" card follows the count', /77K watching/.test(vbTag), vbTag);
  check('Up Next / VOD browser / tips targets include on-screen streams', (await page.evaluate(() => window.__deck25.lvTargets())).indexOf(T2) >= 0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // ——— Settings interval + automatic cadence ———
  await page.evaluate(() => { const s = document.getElementById('setViewersEvery'); s.value = '15'; s.dispatchEvent(new Event('change')); });
  check('Settings: refresh every 15 s', await page.evaluate(() => window.__deck25.lvEvery()) === 15000 && await page.evaluate(() => localStorage.getItem('deck_viewers_s')) === '15');
  const n0 = await page.evaluate(() => window.__deck25.lvCount());
  await page.waitForTimeout(22000);
  const n1 = await page.evaluate(() => window.__deck25.lvCount());
  check('Counts refresh on their own (no clicks) at that interval', n1 > n0, n0 + ' → ' + n1);
  await page.evaluate(() => { const s = document.getElementById('setViewersEvery'); s.value = '0'; s.dispatchEvent(new Event('change')); });
  const n2 = await page.evaluate(() => window.__deck25.lvCount()); await page.waitForTimeout(17000);
  check('Off stops the ticker', await page.evaluate(() => window.__deck25.lvCount()) === n2);
  await page.screenshot({ path: path.join(OUT, 'live-viewers.png') }).catch(() => {});
  check('No page errors', errs.length === 0, errs.join(' | '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
