'use strict';
// Video details refresh: views / likes stay usable for the configured window
// (30 minutes by default, Settings ▸ Live & channels) and one sweep refreshes
// every surface that reads the shared deckVinfo cache. Runs the source app
// silently against real YouTube data with a throwaway profile.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const { checks: assertLog } = require('./lib/assert-checks');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/video-details-refresh');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const TITLE = 'Rick Astley - Never Gonna Give You Up (Official Video)';
const SECOND = 'https://www.youtube.com/watch?v=9bZkp7q19f0';
const OLD = 3 * 60 * 60 * 1000;      // stale by every offered window
const TWENTY = 20 * 60 * 1000;       // fresh at 30 minutes, stale at 15

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const queueRow = (url) => page.evaluate(url => {
    const row = [...document.querySelectorAll('#queueList .queue-item')].find(r => r._qurl === url);
    return row ? { text: (row.querySelector('.q-meta') || {}).textContent || '', connected: row.isConnected } : null;
  }, url);
  const openSettings = async () => {
    await page.evaluate(() => { window.DeckStartup.all(); document.getElementById('settingsBtn').click(); });
    await page.waitForTimeout(500);
    await page.locator('.set-nav-item').filter({ hasText: 'Live & channels' }).click();
    await page.waitForTimeout(200);
  };
  const saveSettings = async () => {
    await page.locator('#settingsSave').click();
    // Save keeps Settings open (since 2026-12-10): completion = button re-enabled.
    await page.waitForFunction(() => { const s = document.getElementById('settingsSave'); return s && !s.disabled; }, null, { timeout: 15000 });
    await page.waitForTimeout(300);
  };

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deck25 && window.__deck25.vinfoRefresh, null, { timeout: 60000 });

    await check('Settings places one Refresh video details row under Refresh live viewer counts', async () => {
      const row = await page.evaluate(() => {
        const el = document.getElementById('setVinfoRefresh');
        const own = el && el.closest('.row');
        const prev = own && own.previousElementSibling;
        return { found: !!el, underViewers: !!prev && !!prev.querySelector('#setViewersEvery'), value: el ? el.value : '', options: el ? [...el.querySelectorAll('option')].map(o => o.value) : [] };
      });
      assert.equal(row.found, true);
      assert.equal(row.underViewers, true);
      assert.equal(row.value, '30');
      assert.deepEqual(row.options, ['15', '30', '60', '180', '0']);
    });
    await check('A brand-new profile refreshes video details every 30 minutes', async () => {
      const cadence = await page.evaluate(() => ({ mins: window.__deck25.vinfoRefresh.mins(), fresh: window.__deck25.vinfoRefresh.freshMs(), stored: localStorage.getItem('deck_vinfo_refresh_mins') }));
      assert.equal(cadence.mins, 30);
      assert.equal(cadence.fresh, 30 * 60000);
      assert.equal(cadence.stored, null);
    });
    await openSettings();
    await page.screenshot({ path: path.join(OUT, 'settings-video-details.png'), animations: 'disabled' });
    await page.locator('#setVinfoRefresh').locator('..').screenshot({ path: path.join(OUT, 'settings-row.png'), animations: 'disabled' });
    await check('The row is visible on the Live & channels page', async () => assert.equal(await page.locator('#setVinfoRefresh').isVisible(), true));
    await page.locator('#settingsCancel').click();
    await page.waitForSelector('#settingsModal.open', { state: 'hidden' });

    const seeded = await page.evaluate(({ url, title, old }) => {
      window.__deck25.closeSlot(0);
      const viewsAt = Date.now() - old;
      window.__deck25.qaVinfoSeed(url, { title, channel: 'Rick Astley', channelId: 'UCuAXFkgsw1L7xaCfnd5JJOw', views: 1, viewsAt, likes: 12, durSec: 213, pubMs: Date.now() - 6 * 365 * 86400000 });
      window.__deck25.qaVinfoSeed('https://www.youtube.com/watch?v=9bZkp7q19f0', { title: 'PSY - GANGNAM STYLE(강남스타일) M/V', channel: 'officialpsy', channelId: 'UCrDkAvwZum-UTjHmzDI2iIw', views: 55, viewsAt: Date.now() - 20 * 60000, likes: 2, durSec: 252 });
      window.__deck25.queueAdd(url, title);
      document.body.classList.remove('queue-hidden', 'queue-rail');
      window.__deck25.queueRender();
      window.__qaRefreshHeard = [];
      window.addEventListener('deck-media-info', e => {
        const urls = (e.detail && e.detail.urls) || [];
        if (urls.some(u => String(u).indexOf('dQw4w9WgXcQ') >= 0)) window.__qaRefreshHeard.push(Date.now());
      });
      return { viewsAt, secondDue: window.__deck25.vinfoRefresh.due('https://www.youtube.com/watch?v=9bZkp7q19f0') };
    }, { url: URL, title: TITLE, old: OLD });
    assert.equal(seeded.secondDue, false);

    await check('A queued video paints the cached count before the sweep', async () => {
      await page.waitForFunction(url => [...document.querySelectorAll('#queueList .queue-item')].some(r => r._qurl === url), URL, { timeout: 20000 });
      const row = await queueRow(URL);
      assert.ok(row, 'queue row missing');
      assert.match(row.text, /^1 view/);
    });
    await check('A 20-minute-old count stays under the 30-minute default', async () => assert.equal(await page.evaluate(second => window.__deck25.vinfoRefresh.due(second), SECOND), false));
    await check('The sweep refreshes the queued video and fires the repaint event', async () => {
      const asked = await page.evaluate(() => window.__deck25.vinfoRefresh.tick(true));
      assert.ok(asked >= 1, 'sweep asked ' + asked + ' URLs');
      const handle = await page.waitForFunction(url => {
        const v = window.__deck25.vinfoRefresh.get(url);
        if (!(v.views > 1) || !(v.viewsAt > 0)) return null;
        const row = [...document.querySelectorAll('#queueList .queue-item')].find(r => r._qurl === url);
        if (!row) return null;
        return { views: v.views, viewsAt: v.viewsAt, text: (row.querySelector('.q-meta') || {}).textContent || '', compact: window.__deck25.vinfoRefresh.compact(v.views), heard: (window.__qaRefreshHeard || []).length };
      }, URL, { timeout: 90000, polling: 250 });
      const after = await handle.jsonValue();
      assert.equal(after.heard >= 1, true, 'deck-media-info never named the refreshed URL');
      assert.ok(after.viewsAt > seeded.viewsAt, 'viewsAt did not advance');
      assert.ok(after.text.includes(after.compact + ' views'), 'row still shows “' + after.text + '”, expected ' + after.compact + ' views');
      assert.equal(/^1 view\b/.test(after.text), false);
    });
    await check('A second tick inside the same window makes no request', async () => assert.equal(await page.evaluate(() => window.__deck25.vinfoRefresh.tick(true)), 0));
    await page.mouse.move(2, 2);
    await page.evaluate(() => document.dispatchEvent(new Event('deck-hide-tooltip')));
    await page.locator('#queuePanel').screenshot({ path: path.join(OUT, 'queue-refreshed.png'), animations: 'disabled' }).catch(() => {});
    await page.screenshot({ path: path.join(OUT, 'app-refreshed.png'), animations: 'disabled' });

    await openSettings();
    await check('Choosing 15 minutes makes a 20-minute-old count due everywhere', async () => {
      await page.locator('#setVinfoRefresh').selectOption('15');
      await saveSettings();
      const state = await page.evaluate(() => ({ stored: localStorage.getItem('deck_vinfo_refresh_mins'), mins: window.__deck25.vinfoRefresh.mins(), fresh: window.__deck25.vinfoRefresh.freshMs(), due: window.__deck25.vinfoRefresh.due('https://www.youtube.com/watch?v=9bZkp7q19f0') }));
      assert.equal(state.stored, '15');
      assert.equal(state.mins, 15);
      assert.equal(state.fresh, 15 * 60000);
      assert.equal(state.due, true);
    });
    await check('The chosen window survives a hard reload', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
      const state = await page.evaluate(() => ({ mins: window.__deck25.vinfoRefresh.mins(), fresh: window.__deck25.vinfoRefresh.freshMs(), due: window.__deck25.vinfoRefresh.due('https://www.youtube.com/watch?v=9bZkp7q19f0') }));
      assert.equal(state.mins, 15);
      assert.equal(state.fresh, 15 * 60000);
      assert.equal(state.due, true);
    });
    await openSettings();
    await check('Off stops the sweep and treats every count as current', async () => {
      await page.locator('#setVinfoRefresh').selectOption('0');
      await saveSettings();
      const state = await page.evaluate(() => {
        const fresh = window.__deck25.vinfoRefresh.freshMs();
        return { stored: localStorage.getItem('deck_vinfo_refresh_mins'), infinite: !isFinite(fresh), tick: window.__deck25.vinfoRefresh.tick(true), due: window.__deck25.vinfoRefresh.due('https://www.youtube.com/watch?v=9bZkp7q19f0') };
      });
      assert.equal(state.stored, '0');
      assert.equal(state.infinite, true);
      assert.equal(state.tick, 0);
      assert.equal(state.due, false);
    });

    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, assertLog, errors }, null, 2));
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => app.isQuitting = true).catch(() => {});
    await app.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
