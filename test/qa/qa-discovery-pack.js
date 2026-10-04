// Discovery pack: global search sections, live wall, category browse, VOD
// browser v3, related sidebar blocklist / remember, channel preview on hover.
// Usage: node test/qa/qa-discovery-pack.js   (network; ONLY=search,wall,cat,vb,related,preview)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-discovery'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'discovery-pack'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });

(async () => {
  let live = [];
  try { live = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{streams(first:4){edges{node{broadcaster{login}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.streams.edges.map(e => e.node.broadcaster.login); } catch (e) {}
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1700, height: 980 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});
  const secs = () => D(() => Array.from(document.querySelectorAll('#paletteList .pal-sec:not(.pal-wait)')).map(x => x.textContent));
  const rows = () => D(() => Array.from(document.querySelectorAll('#paletteList .palette-item')).map(x => x.textContent));

  if (want('search')) {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#paletteInput', { state: 'visible' });
    await page.fill('#paletteInput', 'lofi');
    for (let k = 0; k < 30; k++) { await page.waitForTimeout(600); if ((await secs()).some(s => /^Videos/.test(s))) break; }
    let s = await secs();
    check('Ctrl+K shows sections (Videos from YouTube search appear)', s.some(x => /^Videos/.test(x)), JSON.stringify(s));
    check('…with scope chips: All / Channels / Videos / VODs / Library / Settings / Commands', (await D(() => Array.from(document.querySelectorAll('#palScopes button')).map(b => b.firstChild.textContent).join('|'))) === 'All|Channels|Videos|VODs|Library|Settings|Commands');
    check('…video rows carry thumbnails', (await D(() => document.querySelectorAll('#paletteList .pal-th').length)) >= 3);
    await shot('search-all');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(400);
    s = await secs();
    check('Tab narrows to one section (Channels)', await D(() => document.querySelector('#palScopes button.on').textContent.startsWith('Channels')));
    await page.keyboard.press('Tab'); await page.waitForTimeout(300);
    s = await secs(); const r2 = await rows();
    check('Next Tab → Videos only', s.length === 1 && /^Videos/.test(s[0]) && r2.length >= 3, JSON.stringify(s));
    await page.keyboard.press('Enter');
    let played = false; for (let k = 0; k < 24; k++) { await page.waitForTimeout(500); played = await D(() => !!document.querySelector('#screen0 iframe[src*="youtube.com/embed"]')); if (played) break; }
    check('Enter plays the highlighted video in the active slot', await D(() => !!document.querySelector('#screen0 iframe[src*="youtube.com/embed"]')));
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#paletteInput', { state: 'visible' });
    await page.fill('#paletteInput', '> theme');
    await page.waitForTimeout(700);
    s = await secs(); const r3 = await rows();
    check('“> theme” lists commands only', s.length === 1 && /^Commands/.test(s[0]) && r3.length > 2, JSON.stringify(s));
    await page.fill('#paletteInput', '? speed');
    await page.waitForTimeout(700);
    s = await secs(); const r4 = await rows();
    check('“? speed” lists settings only', s.length === 1 && /^Settings/.test(s[0]) && r4.every(x => /^Settings: /.test(x)), JSON.stringify(s) + ' ' + JSON.stringify(r4.slice(0, 2)));
    await page.fill('#paletteInput', '@xqc');
    for (let k = 0; k < 25; k++) { await page.waitForTimeout(600); if ((await rows()).some(x => /Play channel:/i.test(x))) break; }
    check('“@xqc” finds channels', (await rows()).some(x => /Play channel: .*xqc/i.test(x)) && (await secs()).every(x => /^Channels/.test(x)), JSON.stringify((await rows()).slice(0, 3)));
    await page.fill('#paletteInput', 'xqc');
    for (let k = 0; k < 30; k++) { await page.waitForTimeout(700); if ((await secs()).some(x => /^VODs/.test(x))) break; }
    s = await secs();
    check('A channel name also lists its latest VODs', s.some(x => /^VODs/.test(x)) && s.some(x => /^Channels/.test(x)), JSON.stringify(s));
    await shot('search-channel');
    await page.keyboard.press('Escape');
  }

  if (want('wall')) {
    const chans = live.slice(0, 3);
    await D((c) => { c.forEach((l, i) => { window.__deck25.favAdd('https://www.twitch.tv/' + l, l, []); window.__deck25.liveMetaSet('https://www.twitch.tv/' + l, { viewers: 1000 * (i + 1) }); }); }, chans);
    await D(() => { window.__dcNoRefresh = true; });
    const n = await D(() => window.__deck25.liveWall(false));
    await page.waitForTimeout(3500);
    const st = await D(() => ({ layout: document.getElementById('layoutToggle').textContent, loaded: Array.from(document.querySelectorAll('.screen-frame')).filter(f => f.style.display !== 'none' && f.querySelector('iframe')).length }));
    check('Live wall tiles the live follows in one grid', n >= 2 && st.loaded >= 2, JSON.stringify(st) + ' n=' + n);
    check('…busiest channel first (slot 1)', await D((c) => (document.querySelector('#screen0 iframe') || {}).src.indexOf('channel=' + c) >= 0, chans[chans.length - 1]).catch(() => false), chans[chans.length - 1]);
    await shot('live-wall');
  }

  if (want('cat')) {
    await D(() => window.loadInto_ = 0);
    await D(() => window.__deck25.loadInto('/layout 1', 0));
    await D(() => window.__deck25.catOpen());
    await page.waitForSelector('#catModal .cat-game', { timeout: 12000 }).catch(() => {});
    const games = await D(() => document.querySelectorAll('#catModal .cat-game').length);
    check('Twitch categories load as a grid of box art', games >= 10, games);
    await shot('categories');
    await page.click('#catModal .cat-game:nth-child(1)');
    await page.waitForSelector('#catModal .cat-card', { timeout: 12000 }).catch(() => {});
    check('A category lists its live streams', (await D(() => document.querySelectorAll('#catModal .cat-card').length)) >= 5);
    await page.click('#catModal .cat-card:nth-child(1)');
    await page.click('#catModal .cat-card:nth-child(2)');
    await page.click('#catModal .cat-card:nth-child(3)');
    check('Click to multi-select (3)', (await D(() => document.querySelectorAll('#catModal .cat-card.on').length)) === 3 && /3 selected/.test(await D(() => document.getElementById('catSel').textContent)));
    await page.click('#catBack');
    await page.waitForSelector('#catModal .cat-game', { timeout: 8000 }).catch(() => {});
    check('The selection survives going back to categories', /3 selected/.test(await D(() => document.getElementById('catSel').textContent)));
    await page.click('#catOpenGrid');
    await page.waitForTimeout(8000);
    const loaded = await D(() => Array.from(document.querySelectorAll('.screen-frame')).filter(f => f.style.display !== 'none' && f.querySelector('iframe')).length);
    check('“Open selected in a grid” fills a 4-slot layout with them', loaded === 3 && /4 streams/.test(await D(() => document.getElementById('layoutToggle').textContent)), loaded);
    await D(() => window.__deck25.catOpen());
    await page.click('#catModal [data-t="youtube"]');
    await page.waitForSelector('#catModal .cat-card', { timeout: 15000 }).catch(() => {});
    check('YouTube topics: live streams for “Gaming” listed', (await D(() => document.querySelectorAll('#catModal .cat-card').length)) >= 5 && (await D(() => document.querySelectorAll('#catTopics [data-tp]').length)) >= 8);
    await shot('categories-youtube');
    await D(() => document.getElementById('catClose').click());
  }

  if (want('vb')) {
    await D(() => window.__deck25.vbOpen({ platform: 'youtube', channel: '@NASA' }));
    await page.waitForSelector('#vodBrowser .vb-card', { timeout: 20000 }).catch(() => {});
    check('VOD browser has the v3 tools (Unwatched <20 min, Select)', await D(() => !!document.querySelector('#vodBrowser .vb3-quick') && !!document.querySelector('#vodBrowser .vb3-mode')));
    const url0 = await D(() => document.querySelector('#vodBrowser .vb-card').dataset.tipUrl);
    await D((u) => window.__deck25.watchLog(u, 30, 100, 'test'), url0);
    await D(() => document.querySelector('#vodBrowser .vb-sort').dispatchEvent(new Event('change')));
    await page.waitForTimeout(600);
    const ring = await D((u) => { const c = Array.from(document.querySelectorAll('#vodBrowser .vb-card')).find(x => x.dataset.tipUrl === u); const r = c && c.querySelector('.vb-ring'); return r ? r.getAttribute('title') : null; }, url0);
    check('Watched part shows as a progress ring (30 %)', ring === '30% watched', ring);
    await shot('vod-browser-ring');
    // Hover preview: the thumbnail cycles through frames of the video.
    const card = page.locator('#vodBrowser .vb-card').nth(1);
    const src0 = await card.locator('img').first().getAttribute('src');
    await card.hover();
    let changed = null;
    for (let k = 0; k < 14; k++) { await page.waitForTimeout(300); const s = await card.locator('img').first().getAttribute('src'); if (s !== src0) { changed = s; break; } }
    check('Hovering a card previews frames (thumbnail changes)', /mq[123]\.jpg/.test(changed || ''), changed);
    await page.mouse.move(5, 5);
    // Batch select + queue.
    const q0 = await D(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}').items.length);
    await page.click('#vodBrowser .vb3-mode');
    await page.waitForTimeout(400);
    await page.locator('#vodBrowser .vb-card').nth(1).click();
    await page.locator('#vodBrowser .vb-card').nth(2).click();
    check('Select mode: cards toggle without playing', (await D(() => document.querySelectorAll('#vodBrowser .vb-card.vb3-on').length)) === 2 && (await D(() => document.querySelector('#vodBrowser .vb3-q b').textContent)) === '2');
    await page.click('#vodBrowser .vb3-q');
    await page.waitForTimeout(600);
    const q1 = await D(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}').items.length);
    check('“Queue selected” adds them to the Media queue', q1 === q0 + 2, q0 + ' → ' + q1);
    await page.click('#vodBrowser .vb3-mode');
    // Unwatched <20 min
    const before = await D(() => document.querySelectorAll('#vodBrowser .vb-card').length);
    await page.click('#vodBrowser .vb3-quick');
    await page.waitForTimeout(600);
    const durs = await D(() => Array.from(document.querySelectorAll('#vodBrowser .vb-card .vb-dur')).map(d => d.textContent));
    const secsOf = (t) => t.split(':').reduce((a, x) => a * 60 + +x, 0);
    check('“Unwatched <20 min” keeps only short unwatched videos', durs.every(d => secsOf(d) < 1200) && (await D(() => document.querySelectorAll('#vodBrowser .vb-card').length)) <= before, JSON.stringify(durs.slice(0, 6)));
    await D(() => document.querySelector('#vodBrowser .vb-close').click());
  }

  if (want('related')) {
    await D(() => window.__deck25.loadInto('https://www.youtube.com/watch?v=jNQXAC9IVRw', 0));
    await page.waitForTimeout(1500);
    await D(() => { const b = document.getElementById('relatedBtn'); const p = document.getElementById('relatedPanel'); if (p.style.display === 'none') b.click(); });
    await D(() => window.__deck25.relSet([
      { url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: 'Keep me', channel: 'Good Channel', sub: 'Good Channel', tag: 'video' },
      { url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', title: 'Hide me', channel: 'Spam Channel', sub: 'Spam Channel', tag: 'video' },
      { url: 'https://www.youtube.com/watch?v=ccccccccccc', title: 'Hide me too', channel: 'Spam Channel', sub: 'Spam Channel', tag: 'video' }
    ]));
    await page.waitForTimeout(400);
    check('Each suggestion has a ⊘ “never suggest this channel” button', (await D(() => document.querySelectorAll('#relatedList .rel-block').length)) === 3);
    await page.locator('#relatedList .rel-item').nth(1).hover();
    await page.locator('#relatedList .rel-item').nth(1).locator('.rel-block').click();
    await page.waitForTimeout(500);
    const left = await D(() => Array.from(document.querySelectorAll('#relatedList .rel-title-text')).map(x => x.textContent));
    check('Blocking hides every video of that channel', JSON.stringify(left) === '["Keep me"]', JSON.stringify(left));
    check('…and it is remembered (list + manager)', (await D(() => window.__deck25.relBlock())).length === 1 && /1/.test(await D(() => document.getElementById('relBlockMgr').textContent)));
    await D(() => document.getElementById('relBlockMgr').click());
    check('The ⊘ manager lists the blocked channel', await D(() => /Spam Channel/.test(document.getElementById('rbModal').innerText)));
    await D(() => document.querySelector('#rbList button').click());
    check('Allowing it again empties the list', (await D(() => window.__deck25.relBlock())).length === 0);
    await D(() => document.getElementById('rbClose').click());
    await D(() => document.getElementById('relFold').click());
    check('Fold hides the list and is remembered', await D(() => document.getElementById('relatedPanel').classList.contains('rel-folded') && localStorage.getItem('deck_related_fold') === '1'));
    check('Open state is remembered for the next launch', await D(() => localStorage.getItem('deck_related_open') === '1'));
    await D(() => document.getElementById('relFold').click());
  }

  if (want('preview')) {
    const T = live[0] || 'xqc';
    await D((t) => { window.__deck25.favAdd('https://www.twitch.tv/' + t, t, []); window.__deck25.favAdd('https://www.twitch.tv/xqc', 'xQc twitch', []); window.__deck25.favAdd('https://kick.com/xqc', 'xqc kick', []); window.__deck25.favAdd('https://www.youtube.com/@NASA', 'NASA', []); }, T);
    await page.waitForTimeout(600);
    // One merged hover card: hover each favorite chip, the media tip enriches
    // in place with banner, subscribers and latest uploads (no second pane).
    // Twitch uses the fixed xqc channel: the random live channel varies run
    // to run (no banner, GQL hiccups) and live walls cover live separately.
    for (const [name, url, sub, strict] of [['Twitch', 'https://www.twitch.tv/xqc', 'followers', true], ['Kick', 'https://kick.com/xqc', 'followers', true], ['YouTube', 'https://www.youtube.com/@NASA', 'subscribers', true]]) {
      const chip = page.locator('#favChips .chip[data-url="' + url + '"]').first();
      await chip.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      await page.mouse.move(5, 5); await page.waitForTimeout(200);
      await chip.hover();
      let info = null;
      for (let k = 0; k < 20; k++) {
        await page.waitForTimeout(500);
        info = await D(() => { const t = document.getElementById('deckFloatTip'); if (!t || !t.classList.contains('show') || !t.classList.contains('media-tip')) return null; return { text: t.textContent, banner: !!t.querySelector('.mt-ban'), latest: t.querySelectorAll('.mt-latest .mt-li').length }; });
        if (info && new RegExp(sub).test(info.text)) break;
      }
      // Banner depends on channel data (some live channels have none); the
      // stable channels assert it strictly.
      check(name + ' merged card: name, ' + sub + ' count, banner, latest uploads', info && new RegExp(sub).test(info.text) && (!strict || info.banner) && info.latest >= 2, JSON.stringify(info && { text: info.text.slice(0, 140), banner: info.banner, latest: info.latest }));
      if (name === 'Twitch') await shot('channel-preview');
      await page.mouse.move(5, 5);
      await page.waitForTimeout(700);
      check(name + ' card closes when the pointer leaves', !(await D(() => { const t = document.getElementById('deckFloatTip'); return t && t.classList.contains('show'); })));
    }
  }

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
