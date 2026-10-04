// v27 features, part A: VOD browser (channel search, tabs, time range,
// sort, NEW / only-new, hide watched, pages, queue by + and drag, Kick),
// Library settings, fullscreen, keep playing when minimized, More-menu
// search, icons, Ctrl+K palette.
// Usage: node test/qa/qa-v27-a.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-v27a'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 260) : '')); };
const VID = 'QZzdxnQe3Yw';   // WCL (Wild Rift) — uploads + past lives + shorts
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);

  // ——— Settings: new section + defaults ———
  const prefs = await page.evaluate(() => window.__deck25.libPrefs());
  check('Defaults: 95% threshold, hide watched on, Shorts off, remember on, keep playing when hidden', prefs.watchedPct === 95 && prefs.hideWatched && !prefs.showShorts && prefs.remember && prefs.bgMode === 'always', JSON.stringify(prefs));
  await page.click('#settingsBtn'); await page.waitForTimeout(500);
  const sec = await page.evaluate(() => ({ has: !!document.getElementById('setWatchedPct'), pct: document.getElementById('setWatchedPct').value, hide: document.getElementById('setHideWatched').checked, shorts: document.getElementById('setShowShorts').checked, icons: document.querySelectorAll('#settingsModal .settings-section .dk-ic').length, secs: document.querySelectorAll('#settingsModal .settings-section').length }));
  check('Settings: Library & recommendations fields filled', sec.has && sec.pct === '95' && sec.hide && !sec.shorts, JSON.stringify(sec));
  check('Settings sections have icons', sec.icons >= sec.secs - 1, sec.icons + '/' + sec.secs);
  await page.fill('#setWatchedPct', '90'); await page.dispatchEvent('#setWatchedPct', 'change');
  check('Changing the threshold applies at once', (await page.evaluate(() => window.__deck25.libPrefs().watchedPct)) === 90);
  await page.fill('#setWatchedPct', '95'); await page.dispatchEvent('#setWatchedPct', 'change');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.evaluate(() => { const m = document.getElementById('settingsModal'); if (m) m.classList.remove('open'); });

  // ——— More menu: icons + search ———
  await page.click('#moreBtn'); await page.waitForTimeout(300);
  const menu = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, icons: document.querySelectorAll('#moreMenu button .dk-ic').length, btns: document.querySelectorAll('#moreMenu .menu-section button').length }));
  check('More menu: search box focused on open', menu.focus === 'moreSearch', menu.focus);
  check('More menu: actions have icons', menu.icons >= 20, menu.icons + ' icons / ' + menu.btns + ' buttons');
  await page.keyboard.type('record');
  const vis = await page.evaluate(() => [...document.querySelectorAll('#moreMenu .menu-section')].filter(sec => sec.offsetParent && [...sec.querySelectorAll('button')].some(b => b.offsetParent)).map(sec => (sec.querySelector('.menu-group-label') || {}).textContent));
  const shown = await page.evaluate(() => [...document.querySelectorAll('#moreMenu .menu-section button')].filter(b => b.offsetParent).map(b => b.textContent.trim()));
  // matches button text, or a whole group whose name matches ("Recording & capture")
  check('More search "record": only the recording group / recording actions', vis.length === 1 && /Recording/.test(vis[0]) && shown.some(t => /^Record$/.test(t)), JSON.stringify({ groups: vis, shown }));
  await page.screenshot({ path: path.join(OUT, 'v27-more-search.png') }).catch(() => {});
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));

  // ——— Palette ———
  await page.keyboard.press('Control+k'); await page.waitForTimeout(300);
  const pal = async (q) => { await page.fill('#paletteInput', q).catch(async () => { await page.keyboard.press('Control+a'); await page.keyboard.type(q); }); await page.waitForTimeout(250); return page.evaluate(() => [...document.querySelectorAll('.palette-item')].map(x => x.textContent.trim())); };
  const hasPal = await page.$('#paletteInput');
  if (!hasPal) console.log('   (palette input id differs)');
  const pv = await pal('vod browser');
  check('Palette: VOD browser actions', pv.some(t => /VOD browser: channel in the active slot/.test(t)) && pv.some(t => /VOD browser: search/.test(t)), JSON.stringify(pv.slice(0, 5)));
  const ps = await pal('settings count');
  check('Palette: Settings fields ("Settings: …")', ps.some(t => /^Settings: Count a video as fully watched/.test(t)), JSON.stringify(ps.slice(0, 3)));
  const pt = await pal('theme paper');
  check('Palette: themes', pt.some(t => /Theme: Paper/.test(t)), JSON.stringify(pt.slice(0, 3)));
  const pr = await pal('screenshot');
  check('Palette: More-menu actions', pr.some(t => /Screenshot/i.test(t)), JSON.stringify(pr.slice(0, 3)));
  const pi = await page.evaluate(() => document.querySelectorAll('.palette-item .dk-ic').length);
  check('Palette items have icons', pi >= 1, pi);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);

  // ——— Keep playing when minimized ———
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=' + VID); await page.click('button.load'); await page.waitForTimeout(6000);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].minimize(); });
  await page.waitForTimeout(2500);
  const bg = await page.evaluate(() => window.__deck25.bgPaused());
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.restore(); w.focus(); });
  await page.waitForTimeout(800);
  check('Minimized: playing slot is not paused', bg[0] === false, JSON.stringify(bg));

  // ——— Fullscreen ———
  await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"]').requestFullscreen());
  await page.waitForTimeout(1500);
  const fsI = await page.evaluate(() => {
    const fr = document.querySelector('.screen-frame[data-slot="0"]'); const sc = fr.querySelector('.screen');
    const b = sc.getBoundingClientRect(); const cl = fr.querySelector(':scope > .close-slot'); const cs = cl && getComputedStyle(cl);
    return { fe: !!document.fullscreenElement, h: Math.round(b.height), vh: innerHeight, w: Math.round(b.width), vw: innerWidth, closeVisible: !!(cs && cs.opacity === '1' && cs.display !== 'none') };
  });
  check('Fullscreen: video fills the screen (no black band)', fsI.fe && fsI.h >= fsI.vh - 2 && fsI.w >= fsI.vw - 2, JSON.stringify(fsI));
  check('Fullscreen: Close slot button visible', fsI.closeVisible, JSON.stringify(fsI));
  await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] .slot-settings-btn').click());
  await page.waitForTimeout(600);
  const pop = await page.evaluate(() => { const p = document.querySelector('.slot-popup'); const fe = document.fullscreenElement; return { has: !!p, inside: !!(p && fe && fe.contains(p)), speed: !!(p && /Speed/.test(p.textContent)) }; });
  check('Fullscreen: slot settings (speed) opens inside fullscreen', pop.has && pop.inside && pop.speed, JSON.stringify(pop));
  await page.screenshot({ path: path.join(OUT, 'v27-fullscreen.png') }).catch(() => {});
  await page.evaluate(() => document.exitFullscreen()); await page.waitForTimeout(1000);
  const popAfter = await page.evaluate(() => { const p = document.querySelector('.slot-popup'); return p ? p.parentNode === document.body : 'gone'; });
  check('After fullscreen: popups return to the page', popAfter === true || popAfter === 'gone', String(popAfter));
  await page.mouse.click(5, 5);

  // ——— VOD browser ———
  await page.click('#moreBtn'); await page.click('#vodBrowserBtn');
  await page.waitForSelector('#vodBrowser.open', { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length > 0, null, { timeout: 60000 }).catch(() => {});
  let vb = await page.evaluate(() => { const el = document.getElementById('vodBrowser'); return { open: !!el && el.classList.contains('open'), chan: el && el.querySelector('.vb-chan').textContent, tabs: [...el.querySelectorAll('.vb-tab')].map(t => t.textContent), cards: el.querySelectorAll('.vb-card').length, status: el.querySelector('.vb-status').textContent, backdrop: !!document.querySelector('#fxModal.open') }; });
  check('VOD browser opens on the active slot channel (floating, no backdrop)', vb.open && /WCL/.test(vb.chan) && !vb.backdrop, JSON.stringify(vb));
  check('YouTube tabs: Uploads / Past lives (Shorts hidden by default)', vb.tabs.join('|') === 'Uploads|Past lives', vb.tabs.join('|'));
  await page.selectOption('#vodBrowser .vb-range', 'all'); await page.waitForTimeout(500);
  await page.waitForFunction(() => !/loading/.test(document.querySelector('#vodBrowser .vb-status').textContent), null, { timeout: 60000 }).catch(() => {});
  vb = await page.evaluate(() => { const el = document.getElementById('vodBrowser'); return { cards: el.querySelectorAll('.vb-card').length, pager: [...el.querySelectorAll('.vb-pg')].map(b => b.textContent), status: el.querySelector('.vb-status').textContent }; });
  check('All time: pages of 24 with a pager', vb.cards === 24 && vb.pager.length >= 4, JSON.stringify(vb));
  const views = async () => page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-card .vod-sub')].map(x => { const m = x.textContent.match(/([\d.]+)([KMB])? views/); return m ? parseFloat(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[2]] || 1) : null; }));
  await page.selectOption('#vodBrowser .vb-sort', 'views'); await page.waitForTimeout(500);
  await page.waitForFunction(() => !/loading/.test(document.querySelector('#vodBrowser .vb-status').textContent), null, { timeout: 60000 }).catch(() => {});
  const vs = await views();
  const sortedV = vs.filter(x => x != null);
  check('Sort "Most views" works (applies at once, descending)', sortedV.length >= 10 && sortedV.every((x, i) => i === 0 || sortedV[i - 1] >= x), JSON.stringify(sortedV.slice(0, 8)));
  await page.selectOption('#vodBrowser .vb-sort', 'duration'); await page.waitForTimeout(800);
  await page.waitForFunction(() => !/loading/.test(document.querySelector('#vodBrowser .vb-status').textContent), null, { timeout: 60000 }).catch(() => {});
  const durs = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-card .vb-dur')].map(x => { const p = x.textContent.split(':').map(Number); return p.reduce((s, v) => s * 60 + v, 0); }));
  check('Sort "Longest" works (descending)', durs.length >= 10 && durs.every((x, i) => i === 0 || durs[i - 1] >= x), JSON.stringify(durs.slice(0, 8)));
  await page.selectOption('#vodBrowser .vb-sort', 'date'); await page.waitForTimeout(500);
  // page 2
  await page.evaluate(() => { const b = [...document.querySelectorAll('#vodBrowser .vb-pg')].find(x => x.textContent.trim() === '2'); b && b.click(); });
  await page.waitForTimeout(800);
  const p2 = await page.evaluate(() => ({ on: (document.querySelector('#vodBrowser .vb-pg.on') || {}).textContent, cards: document.querySelectorAll('#vodBrowser .vb-card').length }));
  check('Pager: page 2 shows the next videos', /^2/.test(p2.on || '') && p2.cards > 0, JSON.stringify(p2));
  // range 7 days: fewer, all recent
  await page.selectOption('#vodBrowser .vb-range', '7d'); await page.waitForTimeout(800);
  const r7 = await page.evaluate(() => ({ status: document.querySelector('#vodBrowser .vb-status').textContent, subs: [...document.querySelectorAll('#vodBrowser .vb-card .vod-sub')].map(x => x.textContent) }));
  check('Range "Last 7 days" keeps only recent uploads', r7.subs.length >= 1 && r7.subs.every(s => /(\d+\s*(second|minute|hour|day)s?|[1-6] ?d(ay)?s?|\bh\b|\dh|\dm) ago|just now|1 week ago|7 days ago/i.test(s)), JSON.stringify(r7.subs.slice(0, 5)));
  // NEW highlight + only new (first visit → last 7 days count as new)
  const nw = await page.evaluate(() => ({ newCards: document.querySelectorAll('#vodBrowser .vb-card.is-new').length, badge: document.querySelectorAll('#vodBrowser .vb-new').length, status: document.querySelector('#vodBrowser .vb-status').textContent }));
  check('NEW badges on uploads since your last visit', nw.newCards >= 1 && nw.badge === nw.newCards && /new/.test(nw.status), JSON.stringify(nw));
  await page.check('#vodBrowser .vb-onlynew'); await page.waitForTimeout(400);
  const only = await page.evaluate(() => ({ all: document.querySelectorAll('#vodBrowser .vb-card').length, nn: document.querySelectorAll('#vodBrowser .vb-card:not(.is-new)').length }));
  check('"Only new" filters to new videos', only.all >= 1 && only.nn === 0, JSON.stringify(only));
  await page.uncheck('#vodBrowser .vb-onlynew'); await page.waitForTimeout(300);
  // Hide watched: mark the first card fully watched (96%)
  const firstUrl = await page.evaluate(() => document.querySelector('#vodBrowser .vb-card').dataset.tipUrl);
  await page.evaluate((u) => { const id = u.split('v=')[1]; const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}'); m['yt:' + id] = { first: Date.now() - 9e5, last: Date.now(), max: 960, dur: 1000 }; localStorage.setItem('deck_watched_v1', JSON.stringify(m)); }, firstUrl);
  await page.uncheck('#vodBrowser .vb-hidew'); await page.check('#vodBrowser .vb-hidew'); await page.waitForTimeout(400);
  const hid = await page.evaluate((u) => ![...document.querySelectorAll('#vodBrowser .vb-card')].some(c => c.dataset.tipUrl === u), firstUrl);
  check('Hide watched: a 96%-watched video (≥ 95%) is hidden', hid);
  // Past lives tab
  await page.evaluate(() => { const t = [...document.querySelectorAll('#vodBrowser .vb-tab')].find(x => /Past lives/.test(x.textContent)); t && t.click(); });
  await page.selectOption('#vodBrowser .vb-range', 'all'); await page.waitForTimeout(500);
  await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length > 0 || /no past/i.test(document.querySelector('#vodBrowser .vb-status').textContent), null, { timeout: 60000 }).catch(() => {});
  const pl = await page.evaluate(() => ({ cards: document.querySelectorAll('#vodBrowser .vb-card').length, tags: document.querySelectorAll('#vodBrowser .vb-card .rel-tag').length, sub: (document.querySelector('#vodBrowser .vb-card .vod-sub') || {}).textContent }));
  check('Past lives tab: finished streams tagged PAST LIVE', pl.cards >= 1 && pl.tags === pl.cards && /Streamed/.test(pl.sub || ''), JSON.stringify(pl));
  // queue: ＋ button and drag
  await page.evaluate(() => { const b = document.querySelector('#vodBrowser .vb-card .vb-add'); b.click(); });
  await page.waitForTimeout(400);
  const q1 = await page.evaluate(() => document.querySelectorAll('#queueList .queue-item').length);
  check('＋ on a card adds it to the Media queue', q1 === 1, q1 + ' | ' + await msg());
  const card2 = page.locator('#vodBrowser .vb-card').nth(1);
  await card2.dragTo(page.locator('#queueList')).catch(e => console.log('   dragTo:', e.message));
  await page.waitForTimeout(600);
  const q2 = await page.evaluate(() => document.querySelectorAll('#queueList .queue-item').length);
  check('Dragging a card onto the Media queue queues it', q2 === 2, q2 + ' | ' + await msg());
  await page.screenshot({ path: path.join(OUT, 'v27-vodbrowser.png') }).catch(() => {});
  // channel search
  await page.fill('#vodBrowser .vb-q', 'lofi girl'); await page.selectOption('#vodBrowser .vb-plat', 'youtube');
  await page.click('#vodBrowser .vb-go');
  await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-result').length > 0, null, { timeout: 30000 }).catch(() => {});
  const sr = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-result b')].map(b => b.textContent));
  check('Channel search (YouTube) lists channels', sr.some(t => /lofi girl/i.test(t)), JSON.stringify(sr.slice(0, 4)));
  // Kick channel by link
  await page.fill('#vodBrowser .vb-q', 'https://kick.com/destiny'); await page.click('#vodBrowser .vb-go');
  await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length > 0 || /error|not|did not/i.test(document.querySelector('#vodBrowser .vb-status').textContent), null, { timeout: 30000 }).catch(() => {});
  const kk = await page.evaluate(() => ({ tabs: [...document.querySelectorAll('#vodBrowser .vb-tab')].map(t => t.textContent), cards: document.querySelectorAll('#vodBrowser .vb-card').length, url: (document.querySelector('#vodBrowser .vb-card') || { dataset: {} }).dataset.tipUrl, status: document.querySelector('#vodBrowser .vb-status').textContent }));
  check('Kick channel: VODs with playable links', kk.tabs.join() === 'VODs' && kk.cards >= 1 && /kick\.com\/destiny\/videos\/[0-9a-f-]{36}$/.test(kk.url || ''), JSON.stringify(kk));
  // Shorts tab appears when enabled
  await page.evaluate(() => { localStorage.setItem('deck_show_shorts', '1'); document.dispatchEvent(new CustomEvent('deck-prefs')); });
  await page.fill('#vodBrowser .vb-q', 'https://www.youtube.com/@WCL_WildRift'); await page.click('#vodBrowser .vb-go'); await page.waitForTimeout(800);
  const st = await page.evaluate(() => [...document.querySelectorAll('#vodBrowser .vb-tab')].map(t => t.textContent));
  check('Shorts setting on: Shorts tab appears', st.includes('Shorts'), st.join('|'));
  await page.evaluate(() => { localStorage.setItem('deck_show_shorts', '0'); document.dispatchEvent(new CustomEvent('deck-prefs')); });
  check('No page errors', !errs.length, errs.slice(0, 3).join(' || '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
