'use strict';
// Platform filters must filter the channel list too:
//   - VOD browser: the .vb-plat dropdown scopes the channel chips, the
//     "All channels" count/label, the "from N channels" status and the grid.
//   - Chat logs: #lgPlat scopes the #lgCh channel dropdown and its rows.
// Silent Electron only; real favorite channels + real fixture videos.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/platform-scope');
const PROFILE = path.join(OUT, 'profile');
const yt = require('../fixtures/youtube-playlists/videos.json').items[0];
const kick = require('../fixtures/live-preview/channels.json').kick.latest[0];
const FAVS = [
  { url: 'https://www.youtube.com/@A24', label: 'A24', kind: 'youtube-channel' },
  { url: 'https://www.youtube.com/@AppleTV', label: 'Apple TV', kind: 'youtube-channel' },
  { url: 'https://www.twitch.tv/ravshann', label: 'ravshann', kind: 'twitch' },
  { url: 'https://kick.com/xqc', label: 'xqc', kind: 'kick' }
];
const ITEMS = [
  { ...yt, plat: 'youtube', chId: '@A24', chName: 'A24' },
  { ...kick, plat: 'kick', chId: 'xqc', chName: 'xqc', kind: 'kick-vod' }
];
const localDay = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [], failures = [];
  const check = async (name, run) => {
    try { await run(); checks.push(name); console.log('PASS ' + name); }
    catch (error) { failures.push({ name, error: error.stack }); console.log('FAIL ' + name + ': ' + error.message); }
  };
  const chipKeys = () => page.locator('#vodBrowser .vb-pick:not(.vb-pick-all)').evaluateAll(ns => ns.map(n => n.dataset.rangeKey));
  const chipLabels = () => page.locator('#vodBrowser .vb-pick:not(.vb-pick-all) .vb-pick-name').evaluateAll(ns => ns.map(n => n.textContent.trim()));
  const allText = () => page.locator('#vodBrowser .vb-pick-all').innerText();
  const statusText = () => page.locator('#vodBrowser .vb-status').innerText();
  const cards = () => page.locator('#vodBrowser .vb-card').count();
  const waitChips = (n) => page.waitForFunction(count => document.querySelectorAll('#vodBrowser .vb-pick:not(.vb-pick-all)').length === count, n, { timeout: 20000 });
  const setScope = (value) => page.selectOption('#vodBrowser .vb-plat', value);
  try {
    await page.evaluate((favs) => localStorage.setItem('deck_favorites_v1', JSON.stringify(favs)), FAVS);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => { window.DeckStartup.all(); document.getElementById('vodBrowserBtn').click(); });
    await page.waitForSelector('#vodBrowser.open');
    // The channel chips live in the collapsible Channels picker; open it.
    await page.click('#vodBrowser .vb-channel-picker > summary');
    await page.waitForSelector('#vodBrowser .vb-pick-all', { timeout: 20000 });
    // Aggregate view: the platform scope is only meaningful there.
    await page.click('#vodBrowser .vb-pick-all');
    await page.waitForFunction(() => /from \d+ channel/.test(document.querySelector('#vodBrowser .vb-status')?.textContent || ''), null, { timeout: 20000 });

    await check('all platforms: four favorite channel chips', async () => {
      await waitChips(4);
      assert.equal(await page.locator('#vodBrowser .vb-plat').inputValue(), 'auto');
      const labels = await chipLabels();
      for (const label of ['A24', 'Apple TV', 'ravshann', 'xqc']) assert.ok(labels.includes(label), 'missing chip ' + label + ' in ' + JSON.stringify(labels));
      const keys = await chipKeys();
      assert.ok(keys.includes('kick:xqc'), 'kick chip key ' + JSON.stringify(keys));
      assert.ok(keys.some(k => k.indexOf('twitch:') === 0), 'twitch chip key ' + JSON.stringify(keys));
      assert.equal((await allText()).replace(/\s+/g, ' ').trim(), 'All channels 4');
      assert.match(await statusText(), /from 4 channels/);
    });

    await check('Kick scope filters the channel chips and count', async () => {
      await setScope('kick');
      await waitChips(1);
      assert.deepEqual(await chipKeys(), ['kick:xqc']);
      assert.deepEqual(await chipLabels(), ['xqc']);
      const all = (await allText()).replace(/\s+/g, ' ').trim();
      assert.equal(all, 'All Kick channels 1');
      assert.match(await statusText(), /from 1 Kick channel\b/);
      assert.match(await page.locator('#vodBrowser .vb-chan').innerText(), /All Kick channels/);
      // The scope is the single source of truth for the aggregate tab too.
      assert.equal((await page.evaluate(() => window.__deck25.vbDeckGet())).tab, 'kick');
    });
    await page.screenshot({ path: path.join(OUT, 'kick-scoped.png') });

    await check('All platforms restores every chip', async () => {
      await setScope('auto');
      await waitChips(4);
      assert.equal((await allText()).replace(/\s+/g, ' ').trim(), 'All channels 4');
      assert.match(await statusText(), /from 4 channels/);
      assert.match(await page.locator('#vodBrowser .vb-chan').innerText(), /All your channels/);
      assert.equal((await page.evaluate(() => window.__deck25.vbDeckGet())).tab, 'all');
    });

    await check('grid follows the platform scope', async () => {
      const inject = () => page.evaluate((items) => {
        window.__deck25.vbDeckSet({
          platform: 'all', channel: 'favorites', tab: 'all', range: 'all', sort: 'date', q: '',
          onlyNew: false, favOnly: false, durFilter: 'all', viewsMin: 0, hideWatched: false,
          items, done: true, loading: false, err: '', page: 0, gen: 900000001
        });
        window.__deck25.vbFilterRefresh();
      }, ITEMS);
      await inject();
      await page.waitForTimeout(1200);
      await inject();   // a late feed append must not leak past the scope
      await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length === 2, null, { timeout: 15000 });
      assert.equal(await cards(), 2);
      assert.match(await statusText(), /from 4 channels/);
      await setScope('kick');
      await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length === 1, null, { timeout: 15000 });
      assert.equal(await cards(), 1);
      assert.equal(await page.locator('#vodBrowser .vb-card .vod-title').innerText(), kick.title);
      assert.match(await statusText(), /from 1 Kick channel\b/);
      await setScope('auto');
      await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length === 2, null, { timeout: 15000 });
      assert.equal(await cards(), 2);
    });
    await page.screenshot({ path: path.join(OUT, 'all-platforms.png') });

    await check('single-channel view keeps the full channel switcher', async () => {
      await page.evaluate(() => document.querySelector('#vodBrowser .vb-pick[data-range-key="kick:xqc"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      await page.waitForFunction(() => window.__deck25.vbDeckGet().channel === 'xqc', null, { timeout: 20000 });
      await waitChips(4);
      await setScope('kick');
      await page.waitForFunction(() => document.querySelector('#vodBrowser .vb-plat').value === 'kick');
      await waitChips(4);
      const keys = await chipKeys();
      assert.ok(keys.includes('youtube:@a24'), 'single view must keep the YouTube chip: ' + JSON.stringify(keys));
      assert.equal((await allText()).replace(/\s+/g, ' ').trim(), 'All Kick channels 1');
    });

    // ——— Chat logs: the platform filter must filter the channel dropdown ———
    // Close the VOD panel first: its 420 z-index sits above the 100-z modals.
    await page.evaluate(() => document.querySelector('#vodBrowser .vb-close').click());
    await page.waitForFunction(() => !document.querySelector('#vodBrowser')?.classList.contains('open'));
    const dayInfo = await page.evaluate(() => window.deck.chatLogDays());
    assert.ok(dayInfo && dayInfo.dir, 'chatLogDays dir missing: ' + JSON.stringify(dayInfo));
    const day = localDay(), now = Date.now();
    const rows = [
      { t: now - 180000, p: 'youtube', c: 'A24', u: 'viewer_one', m: 'platform scope youtube row' },
      { t: now - 120000, p: 'kick', c: 'xqc', u: 'viewer_two', m: 'platform scope kick row' },
      { t: now - 60000, p: 'twitch', c: 'ravshann', u: 'viewer_three', m: 'platform scope twitch row' }
    ];
    fs.writeFileSync(path.join(dayInfo.dir, day + '.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    await page.evaluate(() => window.__deck25.logsOpen());
    await page.waitForSelector('#lgModal #lgPlat', { timeout: 15000 });
    const chValues = () => page.locator('#lgCh option').evaluateAll(ns => ns.map(n => n.value));
    const lgRows = () => page.locator('#lgRows .lg-row').count();

    await check('chat logs: platform filter lists every channel', async () => {
      await page.waitForFunction(() => document.querySelectorAll('#lgCh option').length === 4, null, { timeout: 15000 });
      assert.deepEqual((await chValues()).sort(), ['', 'A24', 'ravshann', 'xqc']);
      await page.waitForFunction(() => document.querySelectorAll('#lgRows .lg-row').length === 3, null, { timeout: 15000 });
      assert.equal(await lgRows(), 3);
    });
    await page.screenshot({ path: path.join(OUT, 'chatlogs-all.png') });

    await check('chat logs: Kick scope leaves only Kick channels and rows', async () => {
      await page.selectOption('#lgPlat', 'kick');
      await page.waitForFunction(() => document.querySelectorAll('#lgCh option').length === 2, null, { timeout: 15000 });
      assert.deepEqual((await chValues()).sort(), ['', 'xqc']);
      await page.waitForFunction(() => document.querySelectorAll('#lgRows .lg-row').length === 1, null, { timeout: 15000 });
      assert.equal(await lgRows(), 1);
      assert.equal(await page.locator('#lgRows .lg-row').getAttribute('data-p'), 'kick');
      assert.equal(await page.locator('#lgCh option[value="xqc"]').count(), 1);
      assert.equal(await page.locator('#lgCh option[value="A24"]').count(), 0);
    });
    await page.screenshot({ path: path.join(OUT, 'chatlogs-kick.png') });

    await check('chat logs: All platforms restores the full dropdown', async () => {
      await page.selectOption('#lgPlat', '');
      await page.waitForFunction(() => document.querySelectorAll('#lgCh option').length === 4, null, { timeout: 15000 });
      await page.waitForFunction(() => document.querySelectorAll('#lgRows .lg-row').length === 3, null, { timeout: 15000 });
      assert.equal(await lgRows(), 3);
      await page.click('#lgClose');
    });

    await check('no uncaught page errors', async () => {
      assert.deepEqual(errors, []);
    });
  } catch (error) {
    failures.push({ name: 'suite', error: error.stack });
    console.log('FAIL suite: ' + error.message);
  } finally {
    const result = { ok: !failures.length, checks: checks.length, passed: checks, failures, pageErrors: errors, at: new Date().toISOString() };
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify(result, null, 2));
    console.log(checks.length + ' passed, ' + failures.length + ' failed -> ' + path.join(OUT, 'verification.json'));
    await app.close();
    process.exitCode = failures.length ? 1 : 0;
  }
})();
