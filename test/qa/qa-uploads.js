// Checks: Up Next has no YouTube Shorts; YouTube channel favorites show a
// "N new" badge: uploads from the last 7 days, under 5% watched, Shorts
// excluded; clicking it plays the newest; opening the channel clears it.
// Usage: node test/qa/qa-uploads.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-uploads'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
// A channel that posts both long videos and Shorts.
const CH = 'UCX6OQ3DkcsbYNE6H8uQQuVA';
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const get1 = (u) => new Promise((res) => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => { let b = ''; r.on('data', (d) => b += d); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', () => res({ status: 0, body: '' })));
// YouTube's feed endpoint flaps (404/500): retry feeds a few times.
const get = async (u) => { let r; for (let i = 0; i < 6; i++) { r = await get1(u); if (r.status === 200 && (u.indexOf('/feeds/videos') < 0 || /<entry>/.test(r.body))) return r; await new Promise(z => setTimeout(z, 1500)); } return r; };
(async () => {
  const feed = (await get('https://www.youtube.com/feeds/videos.xml?channel_id=' + CH)).body;
  const entries = [...feed.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m => ({ id: (m[1].match(/<yt:videoId>([^<]+)/) || [])[1], short: /\/shorts\//.test(m[1]), ts: Date.parse((m[1].match(/<published>([^<]+)/) || [])[1]) }));
  const longVid = entries.find(e => !e.short);
  const longs = entries.filter(e => !e.short).sort((a, b) => b.ts - a.ts);
  console.log('feed:', entries.length, 'entries,', entries.filter(e => e.short).length, 'shorts');

  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);

  // 1. Up Next: no Shorts (every row checked against youtube.com/shorts/<id>: 200 = Short, 303 = normal video)
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=' + longVid.id); await page.click('button.load'); await page.waitForTimeout(4000);
  await page.click('#moreBtn'); await page.click('#relatedBtn');
  await page.waitForFunction(() => document.querySelectorAll('#relatedList .rel-item').length > 5, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(3000);
  const ids = await page.evaluate(() => [...document.querySelectorAll('#relatedList .rel-item img')].map(i => (i.src.match(/\/vi\/([A-Za-z0-9_-]{11})\//) || [])[1]).filter(Boolean));
  const shorts = [];
  for (const id of ids) { const r = await get('https://www.youtube.com/shorts/' + id); if (r.status === 200) shorts.push(id); }
  check('Up Next has rows and no Shorts', ids.length >= 10 && !shorts.length, ids.length + ' rows; shorts: ' + JSON.stringify(shorts));

  // 2. New-uploads badge (CNN: daily uploads, Shorts mixed in). Caught up just
  //    before its 2nd-newest full video → 2 new; Shorts in between don't count.
  const CH2 = 'UCupvZG-5ko_eiXAupbDfxWw';
  const feed2 = (await get('https://www.youtube.com/feeds/videos.xml?channel_id=' + CH2)).body;
  const longs2 = [...feed2.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m => ({ id: (m[1].match(/<yt:videoId>([^<]+)/) || [])[1], short: /\/shorts\//.test(m[1]), ts: Date.parse((m[1].match(/<published>([^<]+)/) || [])[1]) }))
    .filter(e => !e.short && e.ts > Date.now() - 6 * 86400000).sort((a, b) => b.ts - a.ts);
  const favUrl = 'https://www.youtube.com/channel/' + CH2;
  const FAKE = 'https://www.youtube.com/channel/UCdeckfakechannel0000000';   // feed lookup fails → seeded list stays
  const since = longs2[1].ts - 1000;   // just before the 2nd-newest → the 2 newest are new
  await page.evaluate(({ favUrl, FAKE, since }) => {
    const favs = JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]');
    favs.push({ url: favUrl, label: 'YouTube · CNN' }, { url: FAKE, label: 'YouTube · Fake' });
    localStorage.setItem('deck_favorites_v1', JSON.stringify(favs));
    const day = 86400000;
    localStorage.setItem('deck_uploads_v1', JSON.stringify({
      [favUrl]: { since, seen: {}, notified: {} },
      [FAKE]: { since: 0, seen: {}, notified: {}, videos: [{ id: 'aaaaaaaaaaa', title: 'Two days old', ts: Date.now() - 2 * day }, { id: 'bbbbbbbbbbb', title: 'Nine days old', ts: Date.now() - 9 * day }] }
    }));
  }, { favUrl, FAKE, since });
  const p2 = page, app2 = app;
  await p2.reload(); await p2.waitForSelector('#pinToggle');
  const badgeOf = (u) => p2.evaluate((u) => { const b = document.querySelector('#favChips .chip[data-url="' + u + '"] .new-uploads'); return b ? b.textContent : ''; }, u);
  check('Channel favorite chip is shown', await p2.evaluate((u) => !!document.querySelector('#favChips .chip[data-url="' + u + '"]'), favUrl));
  check('7-day window: a 9-day-old upload is not new, a 2-day-old one is', await badgeOf(FAKE) === '1 new', await badgeOf(FAKE));
  await p2.waitForFunction((u) => { const c = document.querySelector('#favChips .chip[data-url="' + u + '"] .new-uploads'); return c && /new/.test(c.textContent); }, favUrl, { timeout: 60000 }).catch(() => {});
  const badge = await p2.evaluate((u) => { const b = document.querySelector('#favChips .chip[data-url="' + u + '"] .new-uploads'); const c = document.getElementById('favLiveCount'); return b ? { text: b.textContent, tip: b.title, head: c && c.textContent } : null; }, favUrl);
  // A live channel can publish during the run (and dates can be approximate
  // when YouTube's feed is down): expect at least the 2 caught-up videos.
  const n0 = badge ? parseInt(badge.text, 10) : 0;
  check('Badge counts the new uploads (Shorts not counted)', badge && n0 >= 2 && n0 <= 4 && !/#shorts/i.test(badge.tip), JSON.stringify(badge));
  check('Badge tooltip explains the rule and lists titles + when', badge && /last 7 days, less than 5% watched/.test(badge.tip) && /• .+\((\d+[mhd] ago|just now)/.test(badge.tip) && new RegExp((n0 + 1) + ' new videos').test(badge.head || ''), JSON.stringify(badge));
  await p2.screenshot({ path: path.join(OUT, 'uploads-badge.png') }).catch(() => {});
  // Click → plays the newest; merely starting it does not clear it
  await p2.click('#favChips .chip[data-url="' + favUrl + '"] .new-uploads');
  await p2.waitForTimeout(2500);
  const after = await p2.evaluate((u) => ({ src: ((document.querySelector('#screen0 iframe, #screen0 webview') || {}).src || ''), badge: (document.querySelector('#favChips .chip[data-url="' + u + '"] .new-uploads') || {}).textContent || '' }), favUrl);
  check('Clicking the badge plays the newest; just starting it keeps "2 new"', after.src.includes(longs2[0].id) && after.badge === n0 + ' new', JSON.stringify(after));
  // 3% watched → still new; 10% watched → not new
  const watch = (id, max) => p2.evaluate(({ id, max }) => { const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}'); m['yt:' + id] = { first: Date.now() - 60000, last: Date.now(), max, dur: 1000, label: 't' }; localStorage.setItem('deck_watched_v1', JSON.stringify(m)); }, { id, max });
  await watch(longs2[1].id, 30);    // 3% of 1000s (not playing: its length stays 1000)
  await watch(longs2[0].id, 5000);   // playing: the player sets the real length, so use a time past 5% of any length
  await p2.waitForTimeout(16000);   // badges refresh every 15s
  check('10% watched → no longer new; 3% watched → still new (count drops by exactly 1)', await badgeOf(favUrl) === (n0 - 1) + ' new', await badgeOf(favUrl) + ' (was ' + n0 + ')');
  // Opening the channel clears it
  await p2.fill('#urlInput', favUrl); await p2.click('button.load'); await p2.waitForTimeout(2500);
  check('Opening the channel clears the badge', !(await badgeOf(favUrl)));
  await app2.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
