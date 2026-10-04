// Round 2 checks: local-file frame thumbnails show on every surface that shows
// a picture for a video (both watch-history modals, queue, favorites, recent,
// watch later, playlists, library table), the media queue has compact even
// rows, and Upcoming events show stream thumbnails / channel pictures (with an
// initial-letter fallback only when no picture exists). The network is faked
// in the main process (Twitch GQL, YouTube watch page, image proxy).
// Needs ffmpeg on PATH. Usage: xvfb-run -a node test/qa/qa-round2-thumbs.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-round2'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-round2-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const FILES = [
  ['Special.Ops.Lioness.S01E01.1080p.x265-ELiTE[EZTVx.to].mp4', 'testsrc2'],
  ['Special.Ops.Lioness.S01E02.1080p.x265-ELiTE[EZTVx.to].mp4', 'smptehdbars'],
  ['Special.Ops.Lioness.S01E03.1080p.x265-ELiTE[EZTVx.to].mp4', 'mandelbrot'],
  ['Some.Movie.2020.1080p.WEB.mp4', 'rgbtestsrc']
].map(([n, src]) => ({ p: path.join(MEDIA, n), src }));
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 240) : '')); };
const fileUrl = (p) => 'file://' + encodeURI(p.replace(/\\/g, '/')).replace(/\[/g, '%5B').replace(/\]/g, '%5D');

function makeMedia() {
  for (const f of FILES) cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', f.src + '=size=640x360:rate=24', '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f.p]);
  const png = path.join(MEDIA, 'avatar.png');
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x9146ff:size=96x96', '-frames:v', '1', png]);
  const th = path.join(MEDIA, 'thumb.png');
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180', '-frames:v', '1', th]);
  return { av: fs.readFileSync(png).toString('base64'), th: fs.readFileSync(th).toString('base64') };
}

async function launch() {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const bin = exe || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const base = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: exe ? base : base.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  return { app, page };
}

async function fakeNetwork(app, imgs) {
  await app.evaluate((_, imgs) => {
    const real = global.fetch;
    const png = Buffer.from(imgs.av, 'base64');
    const thumb = Buffer.from(imgs.th, 'base64');
    const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const t0 = Date.now();
    const soon = (h) => new Date(t0 + h * 3600000).toISOString();
    global.fetch = async (url, opts) => {
      const u = String(url);
      if (u === 'https://gql.twitch.tv/gql') {
        const q = String(opts && opts.body || '');
        if (/lirik/.test(q)) return J({ data: { user: { id: '1', displayName: 'LIRIK', profileImageURL: 'https://static-cdn.jtvnw.net/jtv_user_pictures/lirik-profile_image-150x150.png', stream: null, channel: { schedule: { nextSegment: { startAt: soon(4), endAt: null, title: 'LIRIK stream', categories: [{ name: 'Just Chatting' }] } } } } } });
        if (/nopicchan/.test(q)) return J({ data: { user: { id: '2', displayName: 'NoPicChan', profileImageURL: null, stream: null, channel: { schedule: { nextSegment: { startAt: soon(22), endAt: null, title: 'Unknown morning stream', categories: [] } } } } } });
        return J({ data: { user: null } });
      }
      if (/^https:\/\/www\.youtube\.com\/watch\?v=qaPremiere1/.test(u)) {
        const pr = { videoDetails: { title: 'QA Premiere', author: 'QA Channel', channelId: 'UCqaqaqaqaqaqaqaqaqaqaqa', isUpcoming: true }, playabilityStatus: { status: 'LIVE_STREAM_OFFLINE', liveStreamability: { liveStreamabilityRenderer: { offlineSlate: { liveStreamOfflineSlateRenderer: { scheduledStartTime: String(Math.floor(t0 / 1000) + 3600), mainText: { simpleText: 'Premieres soon' } } } } } } };
        const id = { contents: { x: { videoOwnerRenderer: { thumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/qa-avatar=s88' }] } } } } };
        return new Response('<script>var ytInitialPlayerResponse = ' + JSON.stringify(pr) + ';</script><script>var ytInitialData = ' + JSON.stringify(id) + ';</script>', { status: 200 });
      }
      if (/i\.ytimg\.com/.test(u)) return new Response(thumb, { status: 200, headers: { 'Content-Type': 'image/png' } });
      if (/static-cdn\.jtvnw\.net|yt3\.ggpht\.com/.test(u)) return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } });
      return real(url, opts);
    };
  }, imgs);
}

(async () => {
  const png = makeMedia();
  const urls = FILES.map(f => fileUrl(f.p));
  let { app, page } = await launch();
  await page.evaluate(({ urls }) => {
    const now = Date.now();
    const watched = {};
    urls.forEach((u, i) => { watched[u] = { first: now - (i + 1) * 600000, last: now - i * 600000, max: 60 + i * 30, dur: 2500, label: u.split('/').pop() }; });
    watched['yt:dQw4w9WgXcQ'] = { first: now - 9e6, last: now - 8e6, max: 100, dur: 212, label: 'A YouTube video' };
    localStorage.setItem('deck_watched_v1', JSON.stringify(watched));
    const d = new Date(); const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const byChan = {}, byChanUrl = {};
    urls.forEach((u, i) => { const k = 'Local ' + (i + 1); byChan[k] = 600000 * (i + 1); byChanUrl[k] = u; });
    localStorage.setItem('deck_history_v2', JSON.stringify({ days: { [day]: { ms: 6e6, byChan, byChanUrl, byPlat: { local: 6e6 } } } }));
    localStorage.setItem('deck_yt_queue_v1', JSON.stringify({ items: [
      { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', label: 'Jensen Huang Takes the Stand — a very long YouTube title that wraps', id: 'dQw4w9WgXcQ' },
      { url: 'https://www.twitch.tv/rank1rift', label: 'Rank1Rift' },
      { url: urls[0], label: 'Special.Ops.Lioness.S01E01.mp4' },
      { url: urls[1], label: 'Special.Ops.Lioness.S01E02.mp4' },
      { url: urls[3], label: 'Some.Movie.2020.mp4' }
    ], index: 3 }));
    localStorage.setItem('deck_recent_v1', JSON.stringify([{ url: urls[2], label: 'Lioness 3', kind: 'local' }, { url: urls[0], label: 'Lioness 1', kind: 'local' }]));
    localStorage.setItem('deck_favorites_v1', JSON.stringify([{ url: urls[3], label: 'Some Movie', kind: 'local' }, { url: 'https://www.twitch.tv/lirik', label: 'LIRIK', kind: 'twitch' }]));
    localStorage.setItem('deck_watchlater_v1', JSON.stringify([{ url: urls[2], label: 'Lioness 3', addedAt: now - 3600000 }]));
    localStorage.setItem('deck_playlists_v1', JSON.stringify({ 'Lioness': urls.slice(0, 3).map((u, i) => ({ url: u, label: 'Episode ' + (i + 1) })) }));
    localStorage.setItem('deck_events_v1', JSON.stringify({ pins: [{ platform: 'twitch', ref: 'lirik', auto: true }, { platform: 'twitch', ref: 'nopicchan', auto: false }, { platform: 'youtube', ref: 'qaPremiere1', auto: true }], handled: {} }));
  }, { urls });
  await app.close();
  ({ app, page } = await launch());
  await fakeNetwork(app, png);
  await page.evaluate(() => __deck25.r2.render());
  const allReady = () => page.waitForFunction((us) => us.every(u => __deck25.r2.ready(u)), urls, { timeout: 40000 }).catch(() => {});
  urls.forEach(u => page.evaluate((x) => __deck25.r2.thumbSrc(x), u));
  await allReady();
  check('ffmpeg frames generated for every file', await page.evaluate((us) => us.every(u => __deck25.r2.ready(u)), urls));
  await page.waitForTimeout(3200);   // repaint + sweep
  const closeAll = () => page.evaluate(() => { document.querySelectorAll('.modal-backdrop.open').forEach(b => b.classList.remove('open')); document.querySelectorAll('#evModal').forEach(b => b.remove()); });
  // Real frame = data URL ending "#lthumb" (placeholders end "#lthumb=<url>").
  const real = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map(i => ({ src: (i.getAttribute('src') || '').slice(0, 30) + '…' + (i.getAttribute('src') || '').slice(-8), ok: /^data:image\/(jpeg|png|webp)/.test(i.getAttribute('src') || '') && /#lthumb$/.test(i.getAttribute('src') || '') && i.naturalWidth > 0, w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height) })), sel);

  // 1. Watch history (search modal).
  await page.evaluate(() => __deck25.r2.histOpen());
  await page.waitForTimeout(1200);
  const hs = await real('#histSearchModal .hs-row img.hs-thumb[src*="#lthumb"], #histSearchModal img.hs-thumb[src*="#lthumb"]');
  const hsIcons = await page.evaluate(() => [...document.querySelectorAll('#histSearchModal .hs-noimg')].filter(i => /Special Ops|Some Movie/.test((i.parentElement || {}).textContent || '')).length);
  check('Watch history: every local row shows its frame (16:9)', hs.length >= 4 && hs.every(x => x.ok && Math.abs(x.w / x.h - 16 / 9) < 0.15), JSON.stringify(hs));
  check('Watch history: no film-icon placeholders for local files', hsIcons === 0, 'icons=' + hsIcons);
  await page.screenshot({ path: path.join(OUT, 'round2-history.png') });
  await closeAll();

  // 2. History & stats (BY CHANNEL rows).
  await page.evaluate(() => __deck25.r2.histStats());
  await page.waitForTimeout(800);
  const hb = await real('#fxModal .hist-bar-row img.hist-thumb');
  check('History & stats: local channel rows show frames', hb.length >= 4 && hb.every(x => x.ok), JSON.stringify(hb));
  await page.screenshot({ path: path.join(OUT, 'round2-history-stats.png') });
  await closeAll();

  // 3. Queue: local frames + compact, even rows.
  await page.evaluate(() => { document.body.classList.remove('queue-hidden'); __deck25.r2.render(); });
  await page.waitForTimeout(800);
  const q = await real('#queueList .queue-item img.q-thumb[src*="#lthumb"]');
  check('Queue: local items show frames', q.length === 3 && q.every(x => x.ok), JSON.stringify(q));
  const rows = await page.evaluate(() => [...document.querySelectorAll('#queueList .queue-item')].map(r => { const b = r.getBoundingClientRect(); const m = r.querySelector('.q-thumb, .dk-avp, .deck-av'); const mb = m && m.getBoundingClientRect(); return { h: Math.round(b.height), mw: mb ? Math.round(mb.width) : 0, mh: mb ? Math.round(mb.height) : 0, ml: mb ? Math.round(mb.left - b.left) : -1 }; }));
  const hs2 = rows.map(r => r.h);
  check('Queue: rows are compact and even', rows.length === 5 && Math.max(...hs2) <= 60 && Math.max(...hs2) - Math.min(...hs2) <= 4, JSON.stringify(rows));
  check('Queue: every picture is a 64x36 box in one column', rows.every(r => r.mw === 64 && r.mh === 36) && new Set(rows.map(r => r.ml)).size === 1, JSON.stringify(rows));
  const panel = await page.$('.stage > .queue-panel');
  if (panel) await panel.screenshot({ path: path.join(OUT, 'round2-queue.png') });

  // 4. Favorites chip, recent chips, watch later, playlists reel.
  await page.evaluate(() => __deck25.r2.render());
  await page.waitForTimeout(1500);
  const fav = await real('#favChips .chip img.avatar[src*="#lthumb"]');
  check('Favorites: local favorite shows its frame', fav.length === 1 && fav[0].ok, JSON.stringify(fav));
  const rc = await real('#chips img[src*="#lthumb"]');
  check('Recent chips: local entries show frames', rc.length >= 2 && rc.every(x => x.ok), JSON.stringify(rc));
  const wl = await real('#wlList .wl-card img.cc-thumb');
  check('Watch later: local card shows its frame', wl.length === 1 && wl[0].ok, JSON.stringify(wl));
  const pl = await real('#plList img[src*="#lthumb"]');
  check('Playlists reel: local items show frames', pl.length >= 1 && pl.every(x => x.ok), JSON.stringify(pl));
  await page.screenshot({ path: path.join(OUT, 'round2-library.png') });
  await page.evaluate(() => __deck25.r2.plOpen('Lioness'));
  await page.waitForTimeout(800);
  const plw = await real('#fxModal img[src*="#lthumb"]');
  check('Playlist window: local items show frames', plw.length >= 3 && plw.every(x => x.ok), JSON.stringify(plw));
  await page.screenshot({ path: path.join(OUT, 'round2-playlist.png') });
  await closeAll();

  // 5. Library table.
  await page.evaluate(() => __deck25.r2.libTable());
  await page.waitForTimeout(1000);
  const lt = await real('.modal-backdrop.open img[src*="#lthumb"]');
  check('Library table: local rows show frames', lt.length >= 1 && lt.every(x => x.ok), JSON.stringify(lt));
  await closeAll();

  // 6. Upcoming events.
  await page.evaluate(() => __deck25.r2.evOpen());
  await page.waitForFunction(() => document.querySelectorAll('#evList .ev-row').length >= 3, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const ev = await page.evaluate(() => [...document.querySelectorAll('#evList .ev-row')].map(r => ({
    t: r.querySelector('b').textContent,
    imgs: [...r.querySelectorAll('.ev-media img')].map(i => ({ cls: i.className, ok: i.complete && i.naturalWidth > 0 })),
    letter: (r.querySelector('.ev-letter') || {}).textContent || '', tv: /\bTV\b/.test((r.querySelector('.ev-media, .ev-ph') || {}).textContent || '')
  })));
  check('Upcoming: one row per event', ev.length === 3, ev.map(e => e.t).join(', '));
  const lirik = ev.find(e => /LIRIK/.test(e.t)), prem = ev.find(e => /QA Premiere/.test(e.t)), nopic = ev.find(e => /Unknown morning/.test(e.t));
  check('Upcoming: Twitch event shows the channel picture', lirik && lirik.imgs.some(i => /ev-av/.test(i.cls) && i.ok) && !lirik.tv, JSON.stringify(lirik));
  check('Upcoming: YouTube premiere shows thumbnail + channel picture', prem && prem.imgs.some(i => /ev-th/.test(i.cls) && i.ok) && prem.imgs.some(i => /ev-av/.test(i.cls) && i.ok), JSON.stringify(prem));
  check('Upcoming: no picture → initial letter, never "TV"', nopic && nopic.letter === 'N' && !nopic.tv && !ev.some(e => e.tv), JSON.stringify(nopic));
  const evm = await page.$('#evModal .modal');
  if (evm) await evm.screenshot({ path: path.join(OUT, 'round2-upcoming.png') });
  await closeAll();

  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
