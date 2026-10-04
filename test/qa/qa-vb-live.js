// VOD browser "Live now": a channel's current live stream(s) above its
// videos — YouTube, Twitch and Kick channels that are live right now (picked
// at run time), and none for an offline channel. Click plays it, ＋ queues it.
// Twitch uses the Client-ID from the real settings when present (only
// deck-settings.json is copied — never sign-in tokens).
// Usage: node test/qa/qa-vb-live.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-vblive'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try {
  const s = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'Deck', 'deck-settings.json'), 'utf8'));
  if (s.twitchClientId) fs.writeFileSync(path.join(PROFILE, 'deck-settings.json'), JSON.stringify({ twitchClientId: s.twitchClientId, twitchClientSecret: s.twitchClientSecret || '' }));
} catch (e) {}
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const skip = (n, why) => console.log('SKIP | ' + n + ' | ' + why);
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128 Safari/537.36', Accept: 'application/json,text/html' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res({ status: s.statusCode, loc: s.headers.location || '', body: b })); }).on('error', () => res({ status: 0, body: '' })));

(async () => {
  const tw = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{streams(first:1){edges{node{broadcaster{login}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.streams.edges[0].node.broadcaster.login;
  const kl = JSON.parse((await get('https://kick.com/stream/livestreams/en?page=1&limit=1&sort=desc')).body).data[0];
  const kk = (kl.channel && kl.channel.slug) || kl.slug;
  const ys = await get('https://www.youtube.com/results?search_query=live&sp=EgJAAQ%3D%3D');
  const YT_OK = ys.status === 200;
  const ytLive = YT_OK ? (ys.body.match(/"videoId":"([A-Za-z0-9_-]{11})"/) || [])[1] : null;
  console.log('live now: twitch=' + tw + ' kick=' + kk + ' youtube video=' + ytLive);

  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ ipcMain }) => { ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'web-follow', 'web-login'].forEach(ch => { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked in test' })); } catch (e) {} }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1200);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap/.test(e.message)) errs.push(e.message); });
  await page.evaluate(() => document.getElementById('moreBtn').click()); await page.waitForTimeout(200);
  await page.evaluate(() => { const b = [...document.querySelectorAll('#moreMenu button')].find(b => /VOD browser/i.test(b.textContent)); b && b.click(); });
  await page.waitForSelector('#vodBrowser.open');
  const openCh = async (url) => { await page.fill('#vodBrowser .vb-q', url); await page.click('#vodBrowser .vb-go'); };
  const waitLive = () => page.waitForFunction(() => window.__deck25.vbLive().shown, null, { timeout: 45000 }).then(() => true).catch(() => false);
  const cards = () => page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-live-card')].map(c => ({ url: c.dataset.tipUrl, title: c.querySelector('b').textContent, tag: c.querySelector('.vb-live-tag').textContent, meta: c.querySelector('em').textContent, img: !!c.querySelector('img') })));

  // Twitch
  await openCh('https://www.twitch.tv/' + tw);
  await waitLive();
  let c = await cards();
  check('Twitch channel live now: shown above its VODs', c.length === 1 && c[0].url === 'https://www.twitch.tv/' + tw && /LIVE/.test(c[0].tag) && /watching/.test(c[0].tag), JSON.stringify(c));
  const order = await page.evaluate(() => { const l = document.querySelector('#vodBrowser .vb-live'), g = document.querySelector('#vodBrowser .vb-grid'); return !!(l && g && (l.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING)); });
  check('Live strip sits above the video grid', order);
  await page.screenshot({ path: path.join(OUT, 'vb-live-twitch.png') });
  // Kick
  await openCh('https://kick.com/' + kk);
  await waitLive();
  c = await cards();
  check('Kick channel live now: title, viewers, game', c.length === 1 && c[0].url === 'https://kick.com/' + kk && /watching/.test(c[0].tag) && c[0].title.length > 0, JSON.stringify(c));
  // Click plays; ＋ queues
  await page.click('#vodBrowser .vb-live-card .vb-add'); await page.waitForTimeout(400);
  const q = await page.evaluate(() => window.__deck25.queueUrls());
  check('＋ adds the live stream to the Media queue', q.indexOf('https://kick.com/' + kk) >= 0, JSON.stringify(q));
  await page.click('#vodBrowser .vb-live-card .vb-live-meta'); await page.waitForTimeout(2000);
  check('Clicking it plays the stream', await page.evaluate(() => window.__deck25.slotUrl(0)) === 'https://kick.com/' + kk);
  // YouTube (via a live video's channel)
  if (ytLive) {
    await openCh('https://www.youtube.com/watch?v=' + ytLive);
    await waitLive();
    c = await cards();
    check('YouTube channel live now (from one of its live videos)', c.length >= 1 && c.some(x => x.url.indexOf(ytLive) >= 0), JSON.stringify(c));
    await page.screenshot({ path: path.join(OUT, 'vb-live-youtube.png') });
  } else skip('YouTube channel live now', 'YouTube search unavailable (rate-limited)');
  // Offline channel: no strip
  await openCh('https://kick.com/xqcisoffline');
  await page.waitForFunction(() => window.__deck25.vbLive().channel === 'xqcisoffline' && !window.__deck25.vbLive().shown, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(4000);
  const off = await page.evaluate(() => window.__deck25.vbLive());
  check('Offline channel: no live strip', !off.shown && off.items.length === 0, JSON.stringify(off));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) {} process.exit(1); });
