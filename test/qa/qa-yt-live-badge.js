// YouTube channels that are live must show LIVE even while YouTube rate-limits
// watch pages (the /live page alone proves it), and a blocked check must never
// turn a channel OFF. Usage: node test/qa/qa-yt-live-badge.js [@handle]
//   (network; needs a YouTube channel that is live now — default @hutch;
//    DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-ytlive'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const HANDLE = process.argv[2] || '@hutch';
const CH = 'https://www.youtube.com/' + HANDLE;
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ ipcMain }) => { ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'web-follow', 'web-login', 'twitch-send', 'youtube-send'].forEach(ch => { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked in test' })); } catch (e) {} }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  // Simulated rate limit in the main process: 'watch' = watch pages answer 429,
  // 'all' = every YouTube page does, '' = real network.
  const block = (mode) => app.evaluate((_, mode) => {
    if (!globalThis.__realFetch) globalThis.__realFetch = globalThis.fetch;
    globalThis.fetch = !mode ? globalThis.__realFetch : async (u, o) => {
      const s = String(u);
      if (/youtube\.com\/watch\?v=/.test(s) || (mode === 'all' && /youtube\.com\//.test(s))) {
        const r = new Response('<html>Our systems have detected unusual traffic <a href="https://www.google.com/sorry/index">sorry</a></html>', { status: 429 });
        return r;
      }
      return globalThis.__realFetch(u, o);
    };
  }, mode);

  const real = await page.evaluate((h) => window.deck.ytChannelLive(h), HANDLE);
  console.log('real: ' + JSON.stringify(real));
  if (!real || !real.live) { console.log('SKIP | ' + HANDLE + ' is not live right now (or YouTube blocks /live too) — pass a live @handle'); await app.close(); process.exit(0); }
  check(HANDLE + ' reads as live with its video + viewers', real.live && /^[\w-]{11}$/.test(real.videoId) && real.page, JSON.stringify(real));

  await block('watch');
  const w = await page.evaluate((h) => window.deck.ytChannelLive(h), HANDLE);
  check('Watch pages rate-limited: /live alone still proves live (the OFF bug)', w && w.live && w.videoId === real.videoId, JSON.stringify(w));

  await block('all');
  const a = await page.evaluate((h) => window.deck.ytChannelLive(h), HANDLE);
  check('All of YouTube rate-limited: "unknown" (limited, page:false), never offline', a && a.ok && !a.live && a.limited && a.page === false, JSON.stringify(a));

  // Favorite chip: LIVE badge under the watch-page rate limit.
  await block('watch');
  await page.evaluate((u) => { document.getElementById('urlInput').value = u; document.getElementById('favAddBtn').click(); }, CH);
  const favUrl = await page.evaluate(() => (document.querySelector('#favChips .chip') || {}).dataset.url);
  await page.evaluate(() => window.__deck25.run('/refresh') || true).catch(() => {});
  await page.waitForFunction((u) => window.__deck25.liveStatus(u) === 'on', favUrl, { timeout: 60000 }).catch(() => {});
  const st = await page.evaluate((u) => ({ st: window.__deck25.liveStatus(u), badge: ((document.querySelector('#favChips .chip[data-url="' + u + '"] .live-badge') || {}).textContent || '') }), favUrl);
  check('Favorite chip shows LIVE (not OFF) while watch pages are rate-limited', st.st === 'on' && /LIVE/.test(st.badge), favUrl + ' ' + JSON.stringify(st));

  // Fully blocked: a live channel must not flip to OFF.
  await block('all');
  await page.evaluate((u) => window.__deck25.liveStatus(u, 'on'), favUrl);
  await page.evaluate(() => { try { refreshLiveBadgesBatched(); } catch (e) {} }).catch(() => {});
  await page.evaluate(() => window.__deck25.lvTick && window.__deck25.lvTick());
  await page.waitForTimeout(8000);
  check('Everything blocked: the live channel is not turned OFF', await page.evaluate((u) => window.__deck25.liveStatus(u), favUrl) !== 'off', await page.evaluate((u) => window.__deck25.liveStatus(u), favUrl));
  await block('');
  check('No page errors', errs.length === 0, errs.join(' | '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
