// Library pro: tags v2 (auto tags, #tag search, colours, tag bar, manager) and
// library health (duplicates, dead links, prune, undo).
// Usage: node test/qa/qa-library-pro.js   (network for the dead-link scan)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-libpro'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'library-pro'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1700, height: 980 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});

  // ——— Tags v2 ———
  const A = (u, l, t) => D(([u, l, t]) => window.__deck25.favAdd(u, l, t), [u, l, t]);
  await A('https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Me at the zoo', ['funny']);
  await A('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'Lofi Beats to study to', ['chill', 'funny']);
  await A('https://www.twitch.tv/xqc', 'xQc', []);
  await A('https://kick.com/xqc', 'xqc on Kick', ['chill']);
  await page.waitForTimeout(600);
  let at = await D(() => window.__deck25.autoTags('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'Lofi Beats to study to'));
  check('Auto tags: platform, vod, unwatched, music', ['yt', 'vod', 'unwatched', 'music'].every(t => at.includes(t)), JSON.stringify(at));
  at = await D(() => window.__deck25.autoTags('https://www.twitch.tv/xqc', 'xQc'));
  check('A channel gets platform + channel', at.includes('twitch') && at.includes('channel') && !at.includes('vod'), JSON.stringify(at));
  const both = await D(() => window.__deck25.allTags('https://www.youtube.com/watch?v=aqz-KE-bpKQ'));
  check('Your tags come first, automatic ones after', both[0] === 'chill' && both.includes('music'), JSON.stringify(both));
  const sp = await D(() => window.__deck25.tagSplit('foo #music -#vod tag:live bar'));
  check('Search syntax: #tag, -#tag, tag:x + free text', JSON.stringify(sp) === JSON.stringify({ inc: ['music', 'live'], exc: ['vod'], rest: 'foo bar' }), JSON.stringify(sp));
  const chipsOf = () => D(() => Array.from(document.querySelectorAll('#favChips .chip')).filter(c => c.style.display !== 'none').map(c => c.dataset.url));
  const search = async (q) => { await page.fill('#librarySearch', q); await page.waitForTimeout(500); return chipsOf(); };
  let vis = await search('#music');
  check('#music finds the lofi video only', vis.length === 1 && /aqz-KE/.test(vis[0]), JSON.stringify(vis));
  vis = await search('#funny');
  check('Your own tag filters too (#funny → 2)', vis.length === 2, JSON.stringify(vis));
  vis = await search('#yt -#funny');
  check('#yt -#funny → none left', vis.length === 0, JSON.stringify(vis));
  vis = await search('#twitch');
  check('#twitch → xQc', vis.length === 1 && /twitch\.tv\/xqc/.test(vis[0]));
  vis = await search('lofi #chill');
  check('Free text and tags combine', vis.length === 1 && /aqz-KE/.test(vis[0]), JSON.stringify(vis));
  await page.fill('#librarySearch', ''); await page.waitForTimeout(400);
  const bar = await D(() => window.__deck25.tagBar());
  check('The tag bar lists tags with counts', bar.includes('chill') && bar.includes('music') && bar.includes('yt'), JSON.stringify(bar));
  await page.click('#tagBar [data-t="chill"]');
  await page.waitForTimeout(500);
  check('Clicking a tag chip filters (#chill in the search box)', (await D(() => document.getElementById('librarySearch').value)).trim() === '#chill' && (await chipsOf()).length === 2);
  await page.click('#tagBar [data-t="chill"]', { modifiers: ['Shift'] });
  await page.waitForTimeout(500);
  check('Shift+click excludes it (-#chill)', (await D(() => document.getElementById('librarySearch').value)).trim() === '-#chill' && (await chipsOf()).length === 2);
  await page.fill('#librarySearch', ''); await page.waitForTimeout(400);
  await page.click('#tagBar [data-t="chill"]', { button: 'right' });
  await page.waitForSelector('.tg-menu', { timeout: 3000 }).catch(() => {});
  await page.click('.tg-menu [data-c="#ff6ad5"]');
  await page.waitForTimeout(400);
  check('Right-click a tag → pick its colour (kept)', (await D(() => window.__deck25.tagColor('chill'))) === '#ff6ad5' && (await D(() => document.querySelector('#tagBar [data-t="chill"]').style.getPropertyValue('--tc'))) === '#ff6ad5');
  check('Favorite chips show their tag colours as dots', (await D(() => document.querySelectorAll('#favChips .chip .tag-dots i').length)) >= 3);
  await shot('tags');
  await D(() => window.__deck25.tagsOpen());
  const mgr = await D(() => Array.from(document.querySelectorAll('#tagModal .tg-row b')).map(b => b.textContent));
  check('Tag manager lists your tags and the automatic ones', mgr.includes('#chill') && mgr.includes('#funny') && mgr.includes('#music'), JSON.stringify(mgr));
  await D(() => { window.prompt = () => 'relaxed'; });
  await page.click('#tagModal .tg-row[data-t="chill"] [data-a="rename"]');
  await page.waitForTimeout(400);
  const favTags = await D(() => JSON.parse(localStorage.getItem('deck_favorites_v1')).map(f => f.tags));
  check('Renaming a tag rewrites every favorite (chill → relaxed)', JSON.stringify(favTags).includes('relaxed') && !JSON.stringify(favTags).includes('chill'), JSON.stringify(favTags));
  await D(() => document.getElementById('tgClose').click());

  // ——— Library health ———
  await D(() => {
    window.__deck25.favAdd('https://www.youtube.com/watch?v=zzzzzzzzzzz', 'Deleted video', []);
    window.__deck25.favAdd('https://youtu.be/jNQXAC9IVRw', 'Me at the zoo (again)', []);
    window.__deck25.favAdd('https://www.twitch.tv/zzzznotarealuser987', 'Vanished streamer', []);
    window.__deck25.wlAdd('https://www.youtube.com/watch?v=zzzzzzzzzzz', 'Deleted video');
    window.__deck25.wlAdd('https://www.twitch.tv/videos/1', 'Old VOD');
    window.__deck25.plAdd('Mix', [{ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', label: 'Zoo' }, { url: 'https://www.youtube.com/watch?v=zzzzzzzzzzz', label: 'Deleted video' }]);
    window.__deck25.queuePush('https://www.youtube.com/watch?v=zzzzzzzzzzz', 'Deleted video');
    window.__deck25.queuePush('https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Zoo');
  });
  const before = await D(() => window.__deck25.listsSummary());
  check('Duplicates are counted without a scan (favorites: same video as watch?v= and youtu.be)', (await D(() => window.__deck25.libDupes())) >= 1);
  await D(() => window.__deck25.healthOpen());
  await page.click('#hlScan');
  for (let k = 0; k < 90; k++) { const t = await D(() => document.getElementById('hlProg').textContent); if (/^Done/.test(t)) break; await page.waitForTimeout(1000); }
  const found = await D(() => Array.from(document.querySelectorAll('#hlModal .hl-row[data-c]')).map(r => r.innerText.replace(/\s+/g, ' ')));
  check('The scan finds the deleted video, the vanished streamer and the old VOD', found.length === 3 && found.some(x => /Deleted video/.test(x)) && found.some(x => /Vanished/.test(x)) && found.some(x => /Old VOD/.test(x)), JSON.stringify(found));
  check('…and shows where each is saved', found.some(x => /Favorites/.test(x) && /Watch Later/.test(x) && /Playlist Mix/.test(x) && /Queue/.test(x)), JSON.stringify(found[0]));
  check('Healthy links are left alone', !found.some(x => /Zoo|xQc|lofi/i.test(x) && !/Deleted/.test(x)));
  await shot('library-health');
  await page.click('#hlDupes');
  await page.waitForTimeout(500);
  const afterDup = await D(() => window.__deck25.listsSummary());
  check('“Remove duplicates” drops the second copy', afterDup.fav === before.fav - 1, JSON.stringify(before) + ' → ' + JSON.stringify(afterDup));
  // Prune is disabled until something is selected (offline, the scan finds nothing).
  if (!(await page.$eval('#hlSel', b => b.disabled))) await page.click('#hlSel');
  await page.waitForTimeout(600);
  const after = await D(() => window.__deck25.listsSummary());
  const urls = await D(() => window.__deck25.libCollect().map(e => e.url));
  check('Prune removes the dead links from every list', !urls.some(u => /zzzzzzzzzzz|zzzznotarealuser|videos\/1$/.test(u)), JSON.stringify(after));
  check('…and keeps the live ones (zoo, xQc, lofi)', urls.some(u => /jNQXAC9IVRw/.test(u)) && urls.some(u => /twitch\.tv\/xqc/.test(u)) && urls.some(u => /aqz-KE/.test(u)));
  await page.click('#hlUndo');
  await page.waitForTimeout(500);
  const urls2 = await D(() => window.__deck25.libCollect().map(e => e.url));
  check('Undo restores everything', urls2.some(u => /zzzzzzzzzzz/.test(u)) && urls2.some(u => /videos\/1$/.test(u)) && urls2.some(u => /zzzznotarealuser/.test(u)));
  await D(() => document.getElementById('hlClose').click());

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
