// YouTube comments: chat panel "Chat replay · Comments" for YouTube videos,
// Top / Newest, more on scroll, replies, chat-search filter, timestamps that
// seek, the Comments window from the right-click menu (Up Next row), the
// comment count on hover cards, Ctrl+K — once via YouTube's site (no API key)
// and once via the YouTube API key from the real settings (only
// deck-settings.json is copied — never sign-in tokens). Twitch VOD slots keep
// their plain chat replay. Skips while YouTube rate-limits this network.
// Usage: node test/qa/qa-yt-comments.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128 Safari/537.36' } }, (s) => { s.resume(); res({ status: s.statusCode, loc: s.headers.location || '' }); }).on('error', () => res({ status: 0 })));
const VID = 'dQw4w9WgXcQ';          // lots of comments, many with timestamps
const W = (id) => 'https://www.youtube.com/watch?v=' + id;

async function launch(profile, apiKey) {
  fs.rmSync(profile, { recursive: true, force: true }); fs.mkdirSync(profile, { recursive: true });
  if (apiKey) fs.writeFileSync(path.join(profile, 'deck-settings.json'), JSON.stringify({ youtubeApiKey: apiKey }));
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + profile] : ['--user-data-dir=' + profile, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1200);
  return { app, page };
}
const rows = (page, scope) => page.evaluate((scope) => document.querySelectorAll(scope + ' .ytc-list > .ytc-row').length, scope);
const waitRows = (page, scope, n) => page.waitForFunction(({ scope, n }) => document.querySelectorAll(scope + ' .ytc-list > .ytc-row').length >= n, { scope, n }, { timeout: 45000 }).catch(() => {});

(async () => {
  const yt = await get(W(VID));
  if (yt.status !== 200 || /\/sorry\//.test(yt.loc)) { console.log('SKIP | YouTube is rate-limiting this network — run again later'); process.exit(0); }

  // ——— A. No API key: YouTube's site ———
  const PA = path.join(__dirname, '.tmp-ytc');
  let { app, page } = await launch(PA, null);
  // getLayoutMap: thrown inside embedded players; guestInstanceId: Electron tearing down
  // the YouTube page player (webview) when the slot switches — neither is Deck code.
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const baseH = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.fill('#urlInput', W(VID)); await page.click('button.load');
  await page.waitForSelector('#chatBody .ytc-tabs', { timeout: 30000 }).catch(() => {});
  const tabs = await page.evaluate(() => ({ labels: [...document.querySelectorAll('#chatBody .ytc-tabs button')].map(b => b.textContent.trim()), on: (document.querySelector('#chatBody .ytc-tabs button.on') || {}).textContent }));
  check('YouTube video: chat panel offers Chat replay · Comments (Comments first for an upload)', tabs.labels.join('|') === 'Chat replay|Comments' && /Comments/.test(tabs.on || ''), JSON.stringify(tabs));
  await waitRows(page, '#chatBody', 10);
  let c = await page.evaluate((u) => window.__deck25.comments(u), W(VID));
  const head = await page.evaluate(() => document.querySelector('#chatBody .ytc-count').textContent);
  check('Comments load (with the total count, via YouTube)', await rows(page, '#chatBody') >= 10 && c.total > 1000 && /comments/.test(head) && /via YouTube/.test(head), head + ' · ' + JSON.stringify(c.first[0]));
  await page.screenshot({ path: path.join(OUT, 'ytc-panel.png') });
  const lay = await page.evaluate(() => { const cb = document.getElementById('chatBody').getBoundingClientRect(), h = document.querySelector('#chatBody .ytc-host').getBoundingClientRect(), l = document.querySelector('#chatBody .ytc-list'); return { docH: document.documentElement.scrollHeight, winH: innerHeight, scrolled: scrollY, hostFits: h.bottom <= cb.bottom + 1 && h.top >= cb.top - 1, listScrolls: l.scrollHeight > l.clientHeight }; });
  // Same video, Chat replay tab: the page height must not change.
  await page.evaluate(() => [...document.querySelectorAll('#chatBody .ytc-tabs button')].find(b => /Chat replay/.test(b.textContent)).click());
  await page.waitForTimeout(300);
  const replayH = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.evaluate(() => [...document.querySelectorAll('#chatBody .ytc-tabs button')].find(b => /Comments/.test(b.textContent)).click());
  check('Comments scroll inside the chat panel (the page never grows)', lay.hostFits && lay.listScrolls && lay.scrolled === 0 && Math.abs(lay.docH - replayH) <= 2, JSON.stringify(Object.assign({ baseH, replayH }, lay)));
  // More on scroll
  const n1 = c.n;
  await page.evaluate(() => { const l = document.querySelector('#chatBody .ytc-list'); l.scrollTop = l.scrollHeight; l.dispatchEvent(new Event('scroll')); });
  await page.waitForFunction(({ u, n }) => { const s = window.__deck25.comments(u); return s && s.n > n; }, { u: W(VID), n: n1 }, { timeout: 30000 }).catch(() => {});
  c = await page.evaluate((u) => window.__deck25.comments(u), W(VID));
  check('Scrolling to the end loads more comments', c.n > n1, n1 + ' → ' + c.n);
  // Replies
  await page.evaluate(() => { const b = document.querySelector('#chatBody .ytc-rep-btn'); b && b.click(); });
  await page.waitForFunction(() => document.querySelectorAll('#chatBody .ytc-replies .ytc-row').length > 0, null, { timeout: 30000 }).catch(() => {});
  check('Replies open under a comment', await page.evaluate(() => document.querySelectorAll('#chatBody .ytc-replies .ytc-row').length) > 0);
  // Timestamp → seeks the slot (a comment with one is put on top)
  await page.evaluate((u) => window.__deck25.commentsInject(u, 'the best part is at 1:23 for sure'), W(VID));
  await page.waitForTimeout(300);
  await page.evaluate(() => { const b = document.querySelector('#chatBody .ytc-list .ytc-ts'); b && b.click(); });
  await page.waitForTimeout(2500);
  const seek = await page.evaluate(async () => { const s = document.querySelector('.screen-frame[data-slot="0"]'); const wv = s.querySelector('webview'); let t = null; try { if (wv) t = await wv.executeJavaScript('(document.querySelector("video")||{}).currentTime'); } catch (e) {} return { msg: document.getElementById('errorLine').textContent, t, player: wv ? 'page player' : 'embed' }; });
  check('A timestamp in a comment (1:23) seeks the video', /Slot 1 → 1:23/.test(seek.msg) && (seek.t == null || (seek.t >= 82 && seek.t < 95)), JSON.stringify(seek));
  // Newest
  await page.selectOption('#chatBody .ytc-sort', 'new');
  await page.waitForFunction((u) => { const s = window.__deck25.comments(u); return s && s.sort === 'new' && !s.loading && s.n > 0; }, W(VID), { timeout: 30000 }).catch(() => {});
  c = await page.evaluate((u) => window.__deck25.comments(u), W(VID));
  check('Sort "Newest" lists recent comments', c.sort === 'new' && c.first.some(x => /second|minute|hour|day/.test(String(x.when))), JSON.stringify(c.first.map(x => x.when)));
  // Chat search filters comments
  const word = await page.evaluate(() => { const t = document.querySelector('#chatBody .ytc-list .ytc-row .ytc-author'); return t ? t.textContent.replace(/^@/, '').slice(0, 6) : ''; });
  await page.fill('#chatSearch', word); await page.dispatchEvent('#chatSearch', 'input'); await page.waitForTimeout(500);
  const f = await page.evaluate((w) => { const r = [...document.querySelectorAll('#chatBody .ytc-list > .ytc-row')]; return { n: r.length, ok: r.every(x => x.textContent.toLowerCase().indexOf(w.toLowerCase()) >= 0) }; }, word);
  check('Chat search filters the comments', f.n >= 1 && f.ok, word + ' → ' + JSON.stringify(f));
  await page.fill('#chatSearch', ''); await page.dispatchEvent('#chatSearch', 'input');
  // Tab choice is remembered per video
  await page.evaluate(() => [...document.querySelectorAll('#chatBody .ytc-tabs button')].find(b => /Chat replay/.test(b.textContent)).click());
  const replayShown = await page.evaluate(() => { const h = document.querySelector('#chatBody .ytc-host'); return h.dataset.tab === 'replay' && !h.querySelector('.vod-chat').hidden && h.querySelector('.ytc-view').hidden; });
  await page.evaluate(() => refreshChats && 0).catch(() => {});
  check('Switching to Chat replay shows the replay panel', replayShown);
  await page.evaluate(() => [...document.querySelectorAll('#chatBody .ytc-tabs button')].find(b => /Comments/.test(b.textContent)).click());
  // Hover card shows the count
  await page.evaluate(() => { document.getElementById('moreBtn').click(); document.getElementById('relatedBtn').click(); });
  await page.waitForFunction(() => document.querySelectorAll('#relatedList .rel-item').length > 3, null, { timeout: 45000 }).catch(() => {});
  // Comments window from the right-click menu on an Up Next row
  const rel = await page.evaluate(() => { const r = [...document.querySelectorAll('#relatedList .rel-item')].find(x => /[?&]v=/.test(x.dataset.tipUrl || '')); if (!r) return null; r.scrollIntoView({ block: 'center' }); const b = r.getBoundingClientRect(); return { x: b.left + 40, y: b.top + b.height / 2, url: r.dataset.tipUrl }; });
  if (rel) {
    await page.mouse.click(rel.x, rel.y, { button: 'right' }); await page.waitForTimeout(300);
    const has = await page.evaluate(() => !!document.querySelector('.deck-ctx-menu .ctx-ytc'));
    check('Right-click a YouTube video ▸ "Comments…"', has);
    await page.click('.deck-ctx-menu .ctx-ytc').catch(() => {});
    await waitRows(page, '#ytcModal', 5);
    const m = await page.evaluate(() => ({ open: document.getElementById('ytcModal').classList.contains('open'), title: document.querySelector('#ytcModal .ytc-mtitle').textContent, rows: document.querySelectorAll('#ytcModal .ytc-list > .ytc-row').length }));
    check('The Comments window opens for that video (title + comments)', m.open && m.title.length > 3 && m.rows >= 5, JSON.stringify(m));
    await page.screenshot({ path: path.join(OUT, 'ytc-window.png') });
    const w2 = await page.evaluate(() => { const r = document.querySelector('#ytcModal .ytc-list .ytc-row .ytc-author'); return r ? r.textContent.replace(/^@/, '').slice(0, 5) : ''; });
    await page.fill('#ytcModal .ytc-q', w2); await page.waitForTimeout(300);
    check('The window has its own comment search', await page.evaluate((w) => { const r = [...document.querySelectorAll('#ytcModal .ytc-list > .ytc-row')]; return r.length >= 1 && r.every(x => x.textContent.toLowerCase().indexOf(w.toLowerCase()) >= 0); }, w2), w2);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    check('Escape closes the window (streams keep playing)', await page.evaluate(() => !document.getElementById('ytcModal').classList.contains('open') && !!window.__deck25.slotUrl(0)));
    // Hover card: comment count for the row just loaded
    const tip = await page.evaluate(async (u) => { const r = [...document.querySelectorAll('#relatedList .rel-item')].find(x => x.dataset.tipUrl === u); r.scrollIntoView({ block: 'center' }); const b = r.getBoundingClientRect(); return { x: b.left + 40, y: b.top + b.height / 2 }; }, rel.url);
    await page.mouse.move(3, 3); await page.mouse.move(tip.x, tip.y); await page.waitForTimeout(1500);
    check('Hover card shows the comment count', /comments · right-click/.test(await page.evaluate(() => document.getElementById('deckFloatTip').textContent)), await page.evaluate(() => document.getElementById('deckFloatTip').textContent.slice(-80)));
  } else check('Up Next rows to right-click', false, 'no Up Next rows');
  // Ctrl+K
  await page.mouse.move(3, 3);
  await page.keyboard.press('Control+k'); await page.fill('#paletteInput', 'comments'); await page.waitForTimeout(300);
  check('Ctrl+K: "Comments: S1 …"', await page.evaluate(() => [...document.querySelectorAll('#paletteList .palette-item')].some(r => /^Comments: S1 /.test(r.textContent.trim()))));
  await page.keyboard.press('Escape');
  // Twitch VOD slot: plain chat replay, no comments tabs
  await page.fill('#urlInput', 'https://www.twitch.tv/videos/2885783503'); await page.click('button.load'); await page.waitForTimeout(4000);
  check('Twitch VODs keep their plain chat replay (no comments tabs)', await page.evaluate(() => !document.querySelector('#chatBody .ytc-tabs') && !!document.querySelector('#chatBody .vod-chat')));
  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await app.close(); fs.rmSync(PA, { recursive: true, force: true });

  // ——— B. With your YouTube API key ———
  let key = '';
  try { key = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'Deck', 'deck-settings.json'), 'utf8')).youtubeApiKey || ''; } catch (e) {}
  if (!key) console.log('SKIP | API key path | no YouTube API key in the real settings');
  else {
    const PB = path.join(__dirname, '.tmp-ytc-api');
    ({ app, page } = await launch(PB, key));
    await page.evaluate((u) => window.__deck25.commentsOpen(u), W(VID));
    await waitRows(page, '#ytcModal', 10);
    const h2 = await page.evaluate(() => document.querySelector('#ytcModal .ytc-count').textContent);
    const c2 = await page.evaluate((u) => window.__deck25.comments(u), W(VID));
    check('With an API key: comments come from the YouTube API (exact dates)', /via YouTube API/.test(h2) && c2.n >= 10 && c2.first.every(x => /^\d{4}-/.test(String(x.when))), h2 + ' · ' + JSON.stringify(c2.first.map(x => x.when)));
    await page.selectOption('#ytcModal .ytc-sort', 'new');
    await page.waitForFunction((u) => { const s = window.__deck25.comments(u); return s && s.sort === 'new' && !s.loading && s.n > 0; }, W(VID), { timeout: 30000 }).catch(() => {});
    const c3 = await page.evaluate((u) => window.__deck25.comments(u), W(VID));
    check('API: Newest first', c3.first.length >= 2 && Date.parse(c3.first[1].when) > Date.now() - 7 * 86400000, JSON.stringify(c3.first.map(x => x.when)));
    await page.evaluate(() => { const b = document.querySelector('#ytcModal .ytc-rep-btn'); b && b.click(); });
    await page.waitForFunction(() => document.querySelectorAll('#ytcModal .ytc-replies .ytc-row').length > 0, null, { timeout: 30000 }).catch(() => {});
    check('API: replies', await page.evaluate(() => document.querySelectorAll('#ytcModal .ytc-replies .ytc-row').length) > 0);
    await app.close(); fs.rmSync(PB, { recursive: true, force: true });
  }
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
