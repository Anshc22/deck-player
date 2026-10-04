// v28: Ctrl+K palette keyboard navigation; VOD browser Random order +
// Shuffle; YouTube / Twitch / Kick marks throughout the app; tooltips and
// preview panes aligned — for live streams, videos and VODs on all three
// platforms (YouTube video + live, Twitch live + VOD, Kick live + VOD).
// Live channels are picked at run time (whoever is live now).
// Twitch VODs need a Client-ID: only deck-settings.json is copied from the
// real profile (no sign-in tokens); account-changing IPC is blocked.
// Usage: node test/qa/qa-v28.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-v28'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const REAL = path.join(process.env.APPDATA || '', 'Deck', 'deck-settings.json');
let haveTwitchCreds = false;
try {
  const s = JSON.parse(fs.readFileSync(REAL, 'utf8'));
  const keep = { twitchClientId: s.twitchClientId || '', twitchClientSecret: s.twitchClientSecret || '' };
  haveTwitchCreds = !!(keep.twitchClientId && keep.twitchClientSecret);
  if (haveTwitchCreds) fs.writeFileSync(path.join(PROFILE, 'deck-settings.json'), JSON.stringify(keep));
} catch (e) {}
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }).on('error', () => res('')));
const gql = async (q) => { try { return JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: q }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data; } catch (e) { return null; } };

(async () => {
  // ——— Pick live channels + VODs right now ———
  const tl = await gql('{streams(first:5){edges{node{broadcaster{login}}}}}');
  const TW = tl.streams.edges[0].node.broadcaster.login;
  const tv = await gql('{user(login:"xqc"){videos(first:1,type:ARCHIVE){edges{node{id}}}}}');
  const TWVOD = tv.user.videos.edges[0].node.id;
  const kl = JSON.parse(await get('https://kick.com/stream/livestreams/en?page=1&limit=5&sort=desc'));
  const KK = (kl.data[0].channel && kl.data[0].channel.slug) || kl.data[0].slug;
  const kv = JSON.parse(await get('https://kick.com/api/v2/channels/xqc/videos'));
  const KVOD = (kv.find(v => v.video && v.video.uuid) || {}).video.uuid;
  // A YouTube stream that is live right now (YouTube search, Live filter).
  const ytl = (await get('https://www.youtube.com/results?search_query=live&sp=EgJAAQ%3D%3D')).match(/"videoId":"([A-Za-z0-9_-]{11})"/);
  const YTLIVE = ytl ? ytl[1] : 'jfKfPfyJRdk';
  const M = {
    ytVideo: { url: 'https://www.youtube.com/watch?v=QZzdxnQe3Yw', plat: 'youtube' },
    ytLive: { url: 'https://www.youtube.com/watch?v=' + YTLIVE, plat: 'youtube' },
    twLive: { url: 'https://www.twitch.tv/' + TW, plat: 'twitch' },
    twVod: { url: 'https://www.twitch.tv/videos/' + TWVOD, plat: 'twitch' },
    kickLive: { url: 'https://kick.com/' + KK, plat: 'kick' },
    kickVod: { url: 'https://kick.com/xqc/videos/' + KVOD, plat: 'kick' }
  };
  console.log('media:', Object.keys(M).map(k => k + '=' + M[k].url.replace(/^https:\/\/(www\.)?/, '')).join('  '));

  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  // Never let a test change a real account.
  await app.evaluate(({ ipcMain }) => { ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'web-follow', 'web-login'].forEach(ch => { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked in test' })); } catch (e) {} }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1200);
  // (getLayoutMap is thrown inside the embedded Twitch / Kick players, not by Deck.)
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap/.test(e.message)) errs.push(e.message); });
  const setSlot = (i) => page.evaluate((i) => { const s = document.getElementById('slotPicker'); s.value = String(i); s.dispatchEvent(new Event('change')); }, i);
  const play = async (i, url, wait) => { await setSlot(i); await page.fill('#urlInput', url); await page.click('button.load'); await page.waitForTimeout(wait || 3000); };

  // ——— 1. Ctrl+K palette: keyboard navigation ———
  await page.keyboard.press('Control+k'); await page.waitForTimeout(400);
  const pal = () => page.evaluate(() => { const rows = [...document.querySelectorAll('#paletteList .palette-item')]; const a = rows.findIndex(r => r.classList.contains('active')); const list = document.getElementById('paletteList'); const ar = rows[a] && rows[a].getBoundingClientRect(), lr = list.getBoundingClientRect(); return { n: rows.length, active: a, activeCount: rows.filter(r => r.classList.contains('active')).length, label: rows[a] ? rows[a].textContent : '', visible: ar ? ar.top >= lr.top - 1 && ar.bottom <= lr.bottom + 1 : false }; });
  let p0 = await pal();
  check('Palette lists more than 14 entries (everything reachable)', p0.n > 14, p0.n + ' rows');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  let p1 = await pal();
  check('↓ ×3 moves the highlight to row 4 (one highlighted row)', p1.active === 3 && p1.activeCount === 1, JSON.stringify(p1));
  await page.keyboard.press('ArrowUp');
  let p2 = await pal();
  check('↑ moves it back up', p2.active === 2, JSON.stringify(p2));
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  let p3 = await pal();
  check('↑ at the top wraps to the last entry, scrolled into view', p3.active === p3.n - 1 && p3.visible, JSON.stringify(p3));
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown');
  let p4 = await pal();
  check('Long ↓ runs keep the highlighted row in view', p4.visible && p4.active === 19, JSON.stringify(p4));
  await page.keyboard.press('PageUp'); await page.keyboard.press('PageUp'); await page.keyboard.press('PageUp');
  let p5 = await pal();
  check('PgUp jumps up (clamped at the top)', p5.active === 0, JSON.stringify(p5));
  // Typing keeps working, and Enter runs the highlighted entry (not the first).
  await page.keyboard.type('theme:', { delay: 20 }); await page.waitForTimeout(300);
  const themes = await page.evaluate(() => [...document.querySelectorAll('#paletteList .palette-item')].map(r => r.textContent.trim()));
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  const pick = (await pal()).label.trim();
  const before = await page.evaluate(() => window.__deck25.theme());
  await page.keyboard.press('Enter'); await page.waitForTimeout(500);
  const after = await page.evaluate(() => ({ theme: window.__deck25.theme(), open: document.querySelector('.palette-backdrop').classList.contains('open') }));
  check('Typing filters; ↓↓ + Enter runs the 3rd match (a theme) and closes', themes.length >= 3 && /^Theme: /.test(pick) && after.theme !== before && !after.open && pick.toLowerCase().indexOf(after.theme.toLowerCase().slice(0, 4)) >= 0, JSON.stringify({ pick, before, after, n: themes.length }));
  await page.evaluate(() => window.__deck25.setTheme('dark'));
  // Mouse hover moves the highlight too; Enter then runs that row.
  await page.keyboard.press('Control+k'); await page.waitForTimeout(300);
  const r5 = (await page.$$('#paletteList .palette-item'))[5]; const b5 = await r5.boundingBox();
  await page.mouse.move(b5.x + 40, b5.y + b5.height / 2); await page.waitForTimeout(150);
  check('Hovering a row highlights it', (await pal()).active === 5);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);

  // ——— 2. Load every kind: YouTube video / live, Twitch live / VOD, Kick live / VOD ———
  await page.evaluate(() => window.__deck25.run('/layout 6')); await page.waitForTimeout(500);
  const order = ['ytVideo', 'twLive', 'kickLive', 'ytLive', 'twVod', 'kickVod'];
  for (let i = 0; i < order.length; i++) await play(i, M[order[i]].url, 2500);
  await page.waitForTimeout(9000);
  // Chat tabs: each slot's profile picture carries its platform badge.
  const tabs = await page.evaluate(() => [...document.querySelectorAll('#chatTabs .chat-tab[data-slot]')].map(t => ({ slot: +t.dataset.slot, plat: (t.querySelector('.dk-avp') || {}).dataset ? t.querySelector('.dk-avp') && t.querySelector('.dk-avp').dataset.plat : null, badge: !!t.querySelector('.dk-avp .dk-plat-badge') })));
  const want = order.map(k => M[k].plat);
  check('Chat tabs: platform badge per slot (YT, Twitch, Kick; live + VOD)', tabs.length >= 6 && tabs.every(t => t.plat === want[t.slot] && t.badge), JSON.stringify(tabs));
  // Mixer rows
  await page.click('#mixerToggle'); await page.waitForTimeout(600);
  const mix = await page.evaluate(() => [...document.querySelectorAll('.mix-row[data-slot]')].map(r => ({ slot: +r.dataset.slot, plat: (r.querySelector('.mix-label .dk-plat-inline') || { getAttribute: () => null }).getAttribute('data-plat') })));
  check('Mixer rows: platform mark per slot', mix.length >= 6 && mix.every(m => m.plat === want[m.slot]), JSON.stringify(mix));
  await page.click('#mixerToggle').catch(() => {}); await page.waitForTimeout(300);
  // Palette slot rows
  const palSlots = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Control+k'); await page.waitForTimeout(200);
    await page.fill('#paletteInput', 'S' + (i + 1) + ' '); await page.waitForTimeout(250);
    palSlots.push(await page.evaluate((t) => { const r = [...document.querySelectorAll('#paletteList .palette-item')].find(x => x.textContent.trim().indexOf(t) === 0); return r ? ((r.querySelector('.dk-pal-plat') || { getAttribute: () => '' }).getAttribute('class') || '').replace(/.*dk-plat-(\w+).*/, '$1') : 'no row'; }, 'S' + (i + 1) + ' '));
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  }
  check('Palette slot entries show their platform mark', palSlots.join() === want.join(), JSON.stringify(palSlots));

  // ——— 3. Media queue: add all six, badges + tooltips ———
  const addMsgs = [];
  for (let i = 0; i < order.length; i++) { await setSlot(i); await page.fill('#urlInput', ''); await page.click('#queueAddBtn'); await page.waitForTimeout(300); addMsgs.push(await page.evaluate(() => document.getElementById('errorLine').textContent.slice(0, 60))); }
  await page.waitForTimeout(800);
  const q = await page.evaluate(() => [...document.querySelectorAll('#queueList .queue-item')].map(r => ({ url: r.dataset.tipUrl || r.title, plat: r.querySelector('.dk-avp') && r.querySelector('.dk-avp').dataset.plat })));
  check('Queue: all six added, each with its platform badge', q.length === 6 && q.map(r => r.plat).join() === want.join(), JSON.stringify(q) + ' ' + JSON.stringify(addMsgs));

  // Tooltip geometry: inside the window, not over the hovered element, the
  // platform label on one line, facts never split, title in the UI font.
  // Rows are looked up fresh (lists re-render as avatars / live status arrive).
  async function tipOf(sel, idx) {
    await page.mouse.move(3, 3); await page.waitForTimeout(150);
    const b = await page.evaluate(({ sel, idx }) => { const el = document.querySelectorAll(sel)[idx]; if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }, { sel, idx });
    if (!b) return { missing: sel + '[' + idx + ']' };
    await page.mouse.move(b.x + Math.min(40, b.width / 2), b.y + b.height / 2, { steps: 2 });
    await page.waitForFunction(() => { const t = document.getElementById('deckFloatTip'); return t && t.classList.contains('show') && getComputedStyle(t).opacity === '1'; }, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1300);   // details / thumbnail arrive, bubble re-places
    return page.evaluate(({ b, sel, idx }) => {
      const t = document.getElementById('deckFloatTip'); const r = t.getBoundingClientRect();
      const now = document.querySelectorAll(sel)[idx]; if (now) { const nr = now.getBoundingClientRect(); b = { x: nr.left, y: nr.top, width: nr.width, height: nr.height }; }
      const inter = Math.max(0, Math.min(r.right, b.x + b.width) - Math.max(r.left, b.x)) * Math.max(0, Math.min(r.bottom, b.y + b.height) - Math.max(r.top, b.y));
      const em = t.querySelector('.mt-chan > em'); const title = t.querySelector('.mt-title, .mt-chan-big > span');
      const facts = [...t.querySelectorAll('.mt-facts > span')];
      return {
        show: t.classList.contains('show'), media: t.classList.contains('media-tip'),
        inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        overlap: Math.round(inter), plat: em && em.querySelector('.dk-plat') ? em.querySelector('.dk-plat').getAttribute('class').replace(/.*dk-plat-(\w+).*/, '$1') : null,
        emOneLine: !em || em.getBoundingClientRect().height < 20, factsOneLine: facts.every(f => f.getBoundingClientRect().height < 19),
        titleFont: title ? getComputedStyle(title).fontFamily : '', noHScroll: t.scrollWidth <= t.clientWidth + 1, text: t.textContent.slice(0, 80),
        tipBox: [r.left, r.top, r.width, r.height].map(Math.round), elBox: [b.x, b.y, b.width, b.height].map(Math.round)
      };
    }, { b, sel, idx });
  }
  const nRows = await page.evaluate(() => document.querySelectorAll('#queueList .queue-item').length);
  for (let i = 0; i < nRows; i++) {
    const tip = await tipOf('#queueList .queue-item', i);
    const k = order[i];
    check('Queue tooltip (' + k + '): aligned, platform ' + M[k].plat + ', no overlap / split lines', tip.show && tip.media && tip.inView && tip.overlap === 0 && tip.plat === M[k].plat && tip.emOneLine && tip.factsOneLine && !/Mono/.test(tip.titleFont) && tip.noHScroll, JSON.stringify(tip));
  }
  await page.mouse.move(3, 3);

  // ——— 4. Favorites (live channels), live dashboard, Continue watching ———
  await page.evaluate((M) => {
    localStorage.setItem('deck_favorites_v1', JSON.stringify([{ url: M.twLive.url, label: 'Twitch · ' + M.twLive.url.split('/').pop() }, { url: M.kickLive.url, label: 'Kick · ' + M.kickLive.url.split('/').pop() }, { url: 'https://www.youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow', label: 'YouTube · Lofi Girl' }]));
    const cw = {}; [M.twLive.url, M.kickLive.url].forEach((u, i) => { cw[u] = { url: u, platform: i ? 'kick' : 'twitch', channel: u.split('/').pop(), label: u.split('/').pop(), since: Date.now() - 3600000, last: Date.now() }; });
    localStorage.setItem('deck_live_cw_v1', JSON.stringify(cw));
  }, M);
  await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(2500);
  // A reload empties the slots: play the six again.
  await page.evaluate(() => window.__deck25.run('/layout 6')); await page.waitForTimeout(400);
  for (let i = 0; i < order.length; i++) await play(i, M[order[i]].url, 2000);
  await page.waitForTimeout(5000);
  await page.evaluate((M) => { window.__deck25.liveStatus(M.twLive.url, 'on'); window.__deck25.liveStatus(M.kickLive.url, 'on'); window.__deck25.renderContinue(); }, M);
  await page.waitForTimeout(800);
  const chips = await page.evaluate(() => [...document.querySelectorAll('#favChips .chip')].map(c => { const i = c.querySelector('.platform-ico'); return { url: c.dataset.url, ico: i ? i.src.slice(0, 26) : null, brand: i ? /FF0033|9146FF|53FC18/i.test(decodeURIComponent(i.src)) : false }; }));
  check('Favorite chips: inline brand icons (no network favicon)', chips.length === 3 && chips.every(c => c.ico && c.ico.indexOf('data:image/svg+xml') === 0 && c.brand), JSON.stringify(chips));
  const live = await page.evaluate(() => [...document.querySelectorAll('#continueList .cc-live')].map(c => (c.querySelector('.dk-avp') || {}).dataset ? c.querySelector('.dk-avp').dataset.plat : null));
  check('Continue watching live cards: Twitch + Kick badges', live.length === 2 && live.indexOf('twitch') >= 0 && live.indexOf('kick') >= 0, JSON.stringify(live));
  const cwRows = await page.evaluate(() => [...document.querySelectorAll('#continueList .continue-card:not(.cc-live)')].map(c => c.querySelector('.dk-avp') && c.querySelector('.dk-avp').dataset.plat));
  check('Continue watching videos / VODs carry their platform badge', cwRows.length >= 1 && cwRows.every(Boolean), JSON.stringify(cwRows));
  // Hover each favorite chip: channel cards (Twitch live, Kick live, YouTube channel)
  for (const [u, plat] of [[M.twLive.url, 'twitch'], [M.kickLive.url, 'kick'], ['https://www.youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow', 'youtube']]) {
    const tip = await tipOf('#favChips .chip[data-url="' + u + '"]', 0);
    const nameOk = plat !== 'youtube' || /Lofi Girl/.test(tip.text);
    check('Channel tooltip (' + (plat === 'youtube' ? 'YouTube channel' : plat + ' live') + '): aligned, platform mark, real name', tip.show && tip.inView && tip.overlap === 0 && tip.plat === plat && tip.emOneLine && nameOk && tip.noHScroll, JSON.stringify(tip));
  }
  await page.mouse.move(3, 3);
  // Live dashboard rows
  const dash = await page.evaluate(() => { const b = document.getElementById('liveDashBtn') || [...document.querySelectorAll('#moreMenu button')].find(x => /live dashboard/i.test(x.textContent)); if (b) b.click(); return new Promise(r => setTimeout(() => r([...document.querySelectorAll('.live-dash .item .dk-avp')].map(a => a.dataset.plat)), 900)); });
  check('Live dashboard rows: platform badges', dash.length >= 3 && ['twitch', 'kick', 'youtube'].every(p => dash.indexOf(p) >= 0), JSON.stringify(dash));

  // ——— 5. Up Next per platform (YouTube video, Twitch live, Kick live) ———
  await page.evaluate(() => { document.getElementById('moreBtn').click(); document.getElementById('relatedBtn').click(); });
  const upnext = {};
  for (const [slot, plat] of [[0, 'youtube'], [1, 'twitch'], [2, 'kick']]) {
    await setSlot(slot); await page.waitForTimeout(300);
    for (let attempt = 0; attempt < 2; attempt++) {   // YouTube can be slow with six players running: one retry
      await page.evaluate(() => { const b = document.getElementById('relatedRefresh'); if (b) b.click(); });
      const ok = await page.waitForFunction(({ n, plat }) => { const rows = [...document.querySelectorAll('#relatedList .rel-item')]; return rows.length && (rows[0].dataset.tipHint || '').indexOf('slot ' + n + ' ') >= 0 && rows.some(r => window.__deck25.platOf(r.dataset.tipUrl) === plat); }, { n: slot + 1, plat }, { timeout: 60000 }).then(() => true).catch(() => false);
      if (ok) break;
    }
    await page.waitForTimeout(1500);
    upnext[plat] = await page.evaluate(() => [...document.querySelectorAll('#relatedList .rel-item')].map(r => { const i = r.querySelector('.rel-sub .dk-plat-inline'); return { got: i ? i.getAttribute('data-plat') : null, want: window.__deck25.platOf(r.dataset.tipUrl), slot: (r.dataset.tipHint || '').replace(/.*slot (\d+).*/, '$1') }; }));
  }
  // Rows from "channels you watch" can be another platform: each row must
  // carry the mark of its own link.
  const unOk = (a, slot, plat) => a.length >= 1 && a.every(x => x.got && x.got === x.want && x.slot === String(slot)) && a.some(x => x.got === plat);
  check('Up Next (YouTube video): each row marked with its platform', unOk(upnext.youtube, 1, 'youtube') && upnext.youtube.filter(x => x.got === 'youtube').length >= 5, JSON.stringify(upnext.youtube.reduce((m, x) => (m[x.got] = (m[x.got] || 0) + 1, m), {})) + ' ' + JSON.stringify(upnext.youtube.slice(0, 3)));
  check('Up Next (Twitch live): each row marked with its platform', unOk(upnext.twitch, 2, 'twitch'), JSON.stringify(upnext.twitch.slice(0, 5)));
  check('Up Next (Kick live): each row marked with its platform', unOk(upnext.kick, 3, 'kick'), JSON.stringify(upnext.kick.slice(0, 5)));
  // Up Next tooltip
  await setSlot(0); await page.evaluate(() => document.getElementById('relatedRefresh').click());
  await page.waitForFunction(() => { const r = document.querySelectorAll('#relatedList .rel-item'); return r.length > 3 && (r[0].dataset.tipHint || '').indexOf('slot 1 ') >= 0; }, null, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const relIdx = await page.evaluate(() => [...document.querySelectorAll('#relatedList .rel-item')].findIndex((r, i) => i >= 2 && window.__deck25.platOf(r.dataset.tipUrl) === 'youtube'));
  const relTip = await tipOf('#relatedList .rel-item', relIdx);
  check('Up Next tooltip: aligned, YouTube mark, not over the row', relTip.show && relTip.inView && relTip.overlap === 0 && relTip.plat === 'youtube' && relTip.factsOneLine && relTip.noHScroll, JSON.stringify(relTip));
  await page.mouse.move(3, 3);
  await page.screenshot({ path: path.join(OUT, 'v28-overview.png') });

  // ——— 6. Right-click menu header ———
  const qRow = (await page.$$('#queueList .queue-item'))[2];
  // Right-click the row's label (its left edge holds a selection checkbox).
  if (qRow) { const lb = await (await qRow.$('.q-label')).boundingBox(); await page.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2, { button: 'right' }); await page.waitForTimeout(300); }
  const ctx = await page.evaluate(() => { const h = document.querySelector('.deck-ctx-menu .ctx-head'); return h ? { plat: (h.querySelector('.dk-plat') || { getAttribute: () => '' }).getAttribute('class'), one: h.getBoundingClientRect().height < 30 } : null; });
  check('Right-click menu names the platform (Kick live)', ctx && /dk-plat-kick/.test(ctx.plat) && ctx.one, JSON.stringify(ctx));
  await page.keyboard.press('Escape'); await page.mouse.click(3, 3);

  // ——— 7. VOD browser: YouTube / Twitch / Kick, Random + Shuffle ———
  const vbOpen = async (url) => { await page.evaluate(() => document.getElementById('moreBtn').click()); await page.waitForTimeout(200); await page.evaluate(() => { const b = [...document.querySelectorAll('#moreMenu button')].find(b => /VOD browser/i.test(b.textContent)); b && b.click(); }); await page.waitForSelector('#vodBrowser.open'); if (url) { await page.fill('#vodBrowser .vb-q', url); await page.click('#vodBrowser .vb-go'); } };
  const vbWait = () => page.waitForFunction(() => { const s = document.querySelector('#vodBrowser .vb-status'); return s && !/loading/.test(s.textContent) && (document.querySelectorAll('#vodBrowser .vb-card').length || /err|Nothing|no /i.test(s.textContent + document.querySelector('#vodBrowser .vb-grid').textContent)); }, null, { timeout: 120000 }).catch(() => {});
  const vbState = () => page.evaluate(() => ({ cards: [...document.querySelectorAll('#vodBrowser .vb-card')].map(c => c.dataset.tipUrl), status: document.querySelector('#vodBrowser .vb-status').textContent, chanPlat: ((document.querySelector('#vodBrowser .vb-chan .dk-plat') || { getAttribute: () => '' }).getAttribute('class') || '').replace(/.*dk-plat-(\w+).*/, '$1'), shuffle: !document.querySelector('#vodBrowser .vb-shuffle').hidden, metaOk: [...document.querySelectorAll('#vodBrowser .vb-card')].slice(0, 8).every(c => { const m = c.querySelector('.vod-meta').getBoundingClientRect(); const cr = c.getBoundingClientRect(); return m.height > 20 && m.bottom <= cr.bottom + 1; }) }));
  const setSort = (v) => page.evaluate((v) => { const s = document.querySelector('#vodBrowser .vb-sort'); s.value = v; s.dispatchEvent(new Event('change')); }, v);
  const setRange = (v) => page.evaluate((v) => { const s = document.querySelector('#vodBrowser .vb-range'); s.value = v; s.dispatchEvent(new Event('change')); }, v);
  const vbPlats = [['youtube', 'https://www.youtube.com/channel/UCupvZG-5ko_eiXAupbDfxWw', '30d'], ['twitch', 'https://www.twitch.tv/xqc', '30d'], ['kick', 'https://kick.com/xqc', 'all']];
  await vbOpen();
  for (const [plat, url, range] of vbPlats) {
    if (plat === 'twitch' && !haveTwitchCreds) { console.log('SKIP | Twitch VOD browser (no Twitch Client-ID/secret in the real settings)'); continue; }
    await setSort('date'); await setRange(range);
    await page.fill('#vodBrowser .vb-q', url); await page.click('#vodBrowser .vb-go');
    await page.waitForTimeout(1500); await vbWait();
    const newest = await vbState();
    check('VOD browser (' + plat + '): cards with visible titles, platform mark', newest.cards.length >= 3 && newest.metaOk && newest.chanPlat === plat && !newest.shuffle, JSON.stringify({ n: newest.cards.length, status: newest.status, chanPlat: newest.chanPlat, metaOk: newest.metaOk }));
    await setSort('random'); await page.waitForTimeout(500); await vbWait();
    const r1 = await vbState();
    const sameSet = r1.cards.length >= Math.min(3, newest.cards.length);
    check('VOD browser (' + plat + ') Random: different order, Shuffle button shown', r1.shuffle && sameSet && r1.cards.join() !== newest.cards.join() && /random order/.test(r1.status), JSON.stringify({ n: r1.cards.length, status: r1.status }));
    await page.click('#vodBrowser .vb-shuffle'); await page.waitForTimeout(400);
    const r2 = await vbState();
    check('VOD browser (' + plat + ') Shuffle: new random picks', r2.cards.length === r1.cards.length && r2.cards.join() !== r1.cards.join(), r1.cards.length + ' cards');
    // Page 2 (when there is one) never repeats page 1.
    const hasP2 = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-pg')].some(b => b.textContent.trim() === '2'));
    if (hasP2) {
      await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-pg')].find(b => b.textContent.trim() === '2').click()); await page.waitForTimeout(500);
      const pg2 = await vbState();
      check('VOD browser (' + plat + ') Random page 2: no repeats from page 1', pg2.cards.length > 0 && pg2.cards.every(u => r2.cards.indexOf(u) < 0), pg2.cards.length + ' cards');
    }
    // Card tooltip
    { const tip = await tipOf('#vodBrowser .vb-card', 1); check('VOD card tooltip (' + plat + '): aligned, platform mark', tip.show && tip.inView && tip.overlap === 0 && tip.plat === plat && tip.factsOneLine && tip.noHScroll, JSON.stringify(tip)); await page.mouse.move(3, 3); }
  }
  // Channel chips and search results carry platform marks.
  const picks = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-pick:not(.vb-pick-all)')].map(b => ((b.querySelector('.dk-plat') || { getAttribute: () => '' }).getAttribute('class') || '').replace(/.*dk-plat-(\w+).*/, '$1')));
  check('VOD browser channel chips: platform marks', picks.length >= 3 && picks.every(p => /^(youtube|twitch|kick)$/.test(p)), JSON.stringify(picks));
  await page.selectOption('#vodBrowser .vb-plat', 'kick'); await page.fill('#vodBrowser .vb-q', 'xqc'); await page.click('#vodBrowser .vb-go');
  await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-result').length > 0, null, { timeout: 30000 }).catch(() => {});
  const res = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-result .vb-r-plat .dk-plat')].map(s => s.getAttribute('class')));
  check('VOD browser search results: platform mark', res.length >= 1 && res.every(c => /dk-plat-kick/.test(c)), JSON.stringify(res.slice(0, 3)));
  await page.screenshot({ path: path.join(OUT, 'v28-vod-browser.png') });
  const tabsBefore = await page.evaluate(() => document.querySelectorAll('#chatTabs .chat-tab[data-slot]').length);
  await page.click('#vodBrowser .vb-title'); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const esc = await page.evaluate(() => ({ open: document.getElementById('vodBrowser').classList.contains('open'), tabs: document.querySelectorAll('#chatTabs .chat-tab[data-slot]').length }));
  check('Escape closes the VOD browser and keeps the streams playing', !esc.open && esc.tabs === tabsBefore && tabsBefore >= 6, JSON.stringify({ tabsBefore, esc }));
  // Random is remembered.
  await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(1500);
  await vbOpen(); await page.waitForTimeout(500);
  const kept = await page.evaluate(() => ({ sort: document.querySelector('#vodBrowser .vb-sort').value, shuffle: !document.querySelector('#vodBrowser .vb-shuffle').hidden }));
  check('Sort choice (Random) is remembered after a restart', kept.sort === 'random' && kept.shuffle, JSON.stringify(kept));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) {} process.exit(1); });
