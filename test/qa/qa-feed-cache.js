// Feed cache: put/get/TTL/wrappers, all offline.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-feedcache'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  await D(() => window.__deck25.feedCacheClear());

  // ——— store semantics ———
  await D(() => window.__deck25.feedCachePut('a:youtube:ucx:videos', [{ url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', title: 'Cached One' }], 60000, true));
  const hit = await D(() => window.__deck25.feedCacheGet('a:youtube:ucx:videos'));
  check('Fresh hit returns items', hit && hit.fresh && hit.items.length === 1 && hit.items[0].title === 'Cached One', JSON.stringify(hit && { f: hit.fresh, n: hit.items.length }));
  await D(() => window.__deck25.feedCachePut('tmp:short', [{ url: 'u' }], 1, true));
  await page.waitForTimeout(50);
  check('Expired TTL misses', await D(() => window.__deck25.feedCacheGet('tmp:short')) === null);
  check('Expired readable as stale', await D(() => { const h = window.__deck25.feedCacheGet('tmp:short', true); return h && !h.fresh && h.items.length === 1; }));
  check('Missing key misses', await D(() => window.__deck25.feedCacheGet('nope') === null));
  await D(() => window.__deck25.feedCachePut('big:list', Array.from({ length: 200 }, (_, j) => ({ url: 'u' + j })), 60000, true));
  check('Entries capped at 60 items', await D(() => window.__deck25.feedCacheGet('big:list').items.length) === 60);
  const age = await D(() => [window.__deck25.feedCacheAge(Date.now() - 10000), window.__deck25.feedCacheAge(Date.now() - 90 * 60000), window.__deck25.feedCacheAge(Date.now() - 3 * 3600000)]);
  check('Age labels', JSON.stringify(age) === JSON.stringify(['just now', '2h ago', '3h ago']), JSON.stringify(age));
  const stat = await D(() => window.__deck25.feedCache());
  check('Stats report entries+bytes', stat.entries >= 2 && stat.bytes > 100, JSON.stringify({ e: stat.entries, b: stat.bytes }));

  // ——— all-view wrapper serves fresh cache with zero fetch ———
  const r1 = await D(() => window.__deck25.feedPageTest({ kind: 'yt', tab: 'videos', cont: null, c: { platform: 'youtube', channel: 'UCx', name: 'X' } }));
  check('Fresh cache short-circuits fetch', Array.isArray(r1) && r1.length === 1 && r1[0].title === 'Cached One' && r1[0].cachedAt != null, JSON.stringify(r1 && r1[0]));
  const doneFlag = await D(async () => {
    const fd = { kind: 'yt', tab: 'videos', cont: null, c: { platform: 'youtube', channel: 'UCx', name: 'X' } };
    await window.__deck25.feedPageTest(fd);
    return fd.done === true && !fd.err;
  });
  check('Cached feed marked done, no error/retry', doneFlag === true);

  // ——— single-view wrapper hydrates deckVB from cache ———
  const sv = await D(async () => {
    window.__deck25.feedCachePut('s:youtube:ucsingle:videos:date:all', [{ url: 'https://www.youtube.com/watch?v=BBBBBBBBBBB', title: 'Single Cached' }], 60000, true);
    const keep = await window.__deck25.vbDeckGet();
    await window.__deck25.vbDeckSet({ platform: 'youtube', channel: 'UCsingle', tab: 'videos', sort: 'date', range: 'all', items: [], cont: null, done: false, cacheNote: null });
    await window.__deck25.feedMoreTest();
    const out = await window.__deck25.vbDeckGet();
    await window.__deck25.vbDeckSet({ platform: keep.platform, channel: keep.channel, tab: keep.tab, sort: keep.sort, range: keep.range, items: [], cont: null, done: true, cacheNote: null });
    return out;
  });
  check('Single view hydrates from cache', sv.n === 1 && sv.done === true && sv.first === 'Single Cached' && /cache/.test(sv.note || ''), JSON.stringify(sv));

  await D(() => window.__deck25.feedCacheClear());
  check('Clear wipes store', await D(() => window.__deck25.feedCache().entries) === 0);

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nFEEDCACHE: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
