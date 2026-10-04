// Pack 8: library table, resurrection digest, watch-next ranker. Offline.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack8'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 220) : '')); };
const VA = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const VB = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const VC = 'https://www.twitch.tv/necros';

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const NOW = Date.now(), DAY = 86400000;

  await D(([a, b, c]) => {
    window.__deck25.favAdd(a, 'Big Buck Bunny', []);
    window.__deck25.favAdd(b, 'Me at the zoo', []);
    window.__deck25.favAdd(c, 'necros', []);
    // A: fresh, long, high-affinity channel. B: old, no affinity.
    window.__deck25.vinfoSet(a, { title: 'Big Buck Bunny', channel: 'Blender', channelId: 'UCblender', durSec: 600, views: 5000, pubMs: Date.now() - 86400000 });
    window.__deck25.vinfoSet(b, { title: 'Me at the zoo', channel: 'Zoo', channelId: 'UCzoo', durSec: 20, views: 100, pubMs: Date.now() - 100 * 86400000 });
    const m = JSON.parse(localStorage.getItem('deck_viewed_channels_v1') || '{}');
    m['youtube:UCblender'] = { platform: 'youtube', id: 'UCblender', name: 'Blender', secs: 3600, last: Date.now() };
    localStorage.setItem('deck_viewed_channels_v1', JSON.stringify(m));
    // A added recently (stamped now by wrapper); C untouched long ago:
    const w = {};
    const oldEntry = { first: Date.now() - 200 * 86400000, last: Date.now() - 200 * 86400000, max: 100, dur: 0 };
    w['twitch:necros'] = oldEntry;
    w['https://www.twitch.tv/necros'] = oldEntry;
    w['yt:jNQXAC9IVRw'] = { first: Date.now() - 200 * 86400000, last: Date.now() - 200 * 86400000, max: 20, dur: 20, done: true };
    localStorage.setItem('deck_watched_v1', JSON.stringify(w));
  }, [VA, VB, VC]);

  // ——— Table ———
  const rows = await D(() => window.__deck25.libRows());
  check('Pool covers favorites', rows.length === 3, String(rows.length));
  const rowA = rows.find(r => r.url === VA);
  check('Enrichment: dur/views/channel/affinity', rowA && rowA.dur === 600 && rowA.views === 5000 && rowA.channel === 'Blender', JSON.stringify(rowA && { d: rowA.dur, v: rowA.views, c: rowA.channel }));
  await D(() => window.__deck25.libOpen());
  await page.waitForTimeout(400);
  const tCount = await D(() => document.querySelectorAll('#libTableModal #libTBody tr').length);
  check('Table modal renders rows', tCount === 3, String(tCount));
  // Sort by duration: single click = desc → BBB (600s) first.
  await D(() => {
    const th = document.querySelector('#libTableModal th[data-k="dur"]');
    th.click(); // desc
  });
  await page.waitForTimeout(200);
  const firstDur = await D(() => {
    const tr = document.querySelector('#libTableModal #libTBody tr');
    return tr ? tr.querySelectorAll('td')[2].textContent : null;
  });
  check('Duration sort desc puts 10:00 first', firstDur && firstDur.indexOf('10:00') === 0, String(firstDur));
  await D(() => { const b = document.querySelector('#libTableModal #libTClose'); if (b) b.click(); });

  // ——— Ranker ———
  const rank = await D(() => window.__deck25.rankList());
  check('Ranker orders affinity+recency first', rank.length >= 2 && rank[0].url === VA, JSON.stringify(rank.map(x => x.url)));
  check('Rank reasons present', rank[0] && rank[0].why.length > 0, JSON.stringify(rank[0] && rank[0].why));

  // ——— Resurrection ———
  const res = await D(() => window.__deck25.resRows());
  check('Stale channel flagged (200d idle)', res.stale === 1, JSON.stringify(res));
  check('Finished long ago flagged', res.finished === 1, JSON.stringify(res));
  const before = await D(() => JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').length);
  const pr = await D((u) => window.__deck25.resPrune([u]), VC);
  const after = await D(() => JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').length);
  check('Prune removes + snapshots', pr.n === 1 && pr.snap && after === before - 1, before + '->' + after);

  // ——— Refresh adopts auto labels only ———
  await D(() => window.__deck25.vinfoSet('https://www.youtube.com/watch?v=aqz-KE-bpKQ', { title: 'BBB Fresh Title' }));
  await D(() => window.__deck25.libRefresh(['https://www.youtube.com/watch?v=aqz-KE-bpKQ']));
  const kept = await D(() => JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').find(f => f.url === 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'));
  check('Custom label kept on refresh', kept && kept.label === 'Big Buck Bunny', JSON.stringify(kept && kept.label));

  // ——— Palette registrations ———
  const labels = await D(() => window.__deck25.paletteLabels());
  const need = ['Library table', 'Resurrection review', 'Play this (ranked'];
  const missing = need.filter(n => !labels.some(l => l.indexOf(n) >= 0));
  check('All pack8 palette entries registered', missing.length === 0, JSON.stringify(missing));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nPACK8: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
