'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/vod-cache-remember');

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-vodcache-qa-'));
  copyRealProfile(profile);
  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(2500);

  const pageErrors = [];
  win.on('pageerror', e => pageErrors.push(String(e)));

  try {
    // 1. Verify remembered VOD choices win over the active stream slot on normal open
    await win.evaluate(() => {
      window.DeckStartup?.all?.();
      // Save remembered VOD browser choices: All channels, Last 3 days, Hide watched, Newest
      const prefs = JSON.parse(localStorage.getItem('deck_vb_prefs_v1') || '{}');
      Object.assign(prefs, {
        platform: 'all',
        channel: 'favorites',
        tab: 'all',
        searchPlatform: 'auto',
        range: '3d',
        sort: 'date',
        hideWatched: true,
        selChans: [
          { platform: 'youtube', channel: 'UC_TEST_CACHE_A', name: 'Test Cache Alpha' },
          { platform: 'youtube', channel: 'UC_TEST_CACHE_B', name: 'Test Cache Beta' }
        ]
      });
      localStorage.setItem('deck_vb_prefs_v1', JSON.stringify(prefs));
      // Seed persistent feed cache:
      // - Alpha videos: fresh, complete=false (like real >30 video YT channels!)
      // - Alpha streams: fresh, missingTab=true
      // - Beta videos: fresh, complete=false
      // - Beta streams: stale (2h old), complete=false -> should paint immediately AND revalidate!
      const now = Date.now();
      const cache = {};
      cache['a:youtube:uc_test_cache_a:videos'] = {
        ts: now - 60000,
        ttl: 45 * 60000,
        complete: false,
        oldest: now - 2 * 86400000,
        items: [
          { id: 'vidAlpha001', url: 'https://www.youtube.com/watch?v=vidAlpha001', title: 'Alpha Cached Video 1', ts: now - 3600000, ago: '1h ago', dur: 615, views: 54000, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg', plat: 'youtube', chName: 'Test Cache Alpha', chId: 'UC_TEST_CACHE_A' },
          { id: 'vidAlpha002', url: 'https://www.youtube.com/watch?v=vidAlpha002', title: 'Alpha Cached Video 2', ts: now - 7200000, ago: '2h ago', dur: 920, views: 31000, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg', plat: 'youtube', chName: 'Test Cache Alpha', chId: 'UC_TEST_CACHE_A' }
        ]
      };
      cache['a:youtube:uc_test_cache_a:streams'] = {
        ts: now - 60000,
        ttl: 24 * 60 * 60000,
        complete: true,
        missingTab: true,
        items: []
      };
      cache['a:youtube:uc_test_cache_b:videos'] = {
        ts: now - 60000,
        ttl: 45 * 60000,
        complete: false,
        oldest: now - 86400000,
        items: [
          { id: 'vidBeta0001', url: 'https://www.youtube.com/watch?v=vidBeta0001', title: 'Beta Cached Video 1', ts: now - 5400000, ago: '1h ago', dur: 480, views: 12000, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg', plat: 'youtube', chName: 'Test Cache Beta', chId: 'UC_TEST_CACHE_B' }
        ]
      };
      cache['a:youtube:uc_test_cache_b:streams'] = {
        ts: now - 2 * 60 * 60000,
        ttl: 45 * 60000,
        complete: false,
        oldest: now - 10800000,
        items: [
          { id: 'vidBetaSt01', url: 'https://www.youtube.com/watch?v=vidBetaSt01', title: 'Beta Stale Stream (old views)', ts: now - 10800000, ago: '3h ago', dur: 7200, views: 1000, pastLive: true, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg', plat: 'youtube', chName: 'Test Cache Beta', chId: 'UC_TEST_CACHE_B' }
        ]
      };
      localStorage.setItem('deck_vbfeed_v1', JSON.stringify(cache));
    });

    // Hard reload so renderer boots fresh with the persisted prefs & cache
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForTimeout(2200);

    // Intercept yt-channel-tab in main process (window.deck is frozen by contextBridge)
    await app.evaluate(({ ipcMain }) => {
      global.__qaYtCalls = [];
      ipcMain.removeHandler('yt-channel-tab');
      ipcMain.handle('yt-channel-tab', async (_e, opts) => {
        global.__qaYtCalls.push({ target: opts?.target, tab: opts?.tab, cont: opts?.continuation || null, at: Date.now() });
        const now = Date.now();
        if (opts?.continuation) {
          return { ok: true, channel: { id: opts?.target, title: opts?.target }, continuation: null, items: [] };
        }
        if (opts?.target === 'UC_TEST_CACHE_B' && opts?.tab === 'streams') {
          await new Promise(r => setTimeout(r, 120));
          return {
            ok: true,
            channel: { id: 'UC_TEST_CACHE_B', title: 'Test Cache Beta' },
            continuation: 'fake-cont-token',
            items: [
              { id: 'vidBetaSt01', url: 'https://www.youtube.com/watch?v=vidBetaSt01', title: 'Beta Fresh Stream (revalidated)', ts: now - 10800000, ago: '3h ago', dur: 7200, views: 9999, pastLive: true, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' },
              { id: 'vidBetaOld1', url: 'https://www.youtube.com/watch?v=vidBetaOld1', title: 'Beta Older Stream', ts: now - 5 * 86400000, ago: '5 days ago', dur: 3600, views: 2000, pastLive: true, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' }
            ]
          };
        }
        return {
          ok: true,
          channel: { id: opts?.target, title: opts?.target },
          continuation: 'fake-cont',
          items: [
            { id: 'vidLiveRef1_' + String(opts?.target || '') + '_' + String(opts?.tab || ''), url: 'https://www.youtube.com/watch?v=' + ('live' + Math.random().toString(36).slice(2, 9)).slice(0, 11), title: 'Fresh Live Refetch ' + opts?.target + ' ' + opts?.tab, ts: now - 120000, ago: '2m ago', dur: 300, views: 500, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' },
            { id: 'vidLiveOld1_' + String(opts?.target || '') + '_' + String(opts?.tab || ''), url: 'https://www.youtube.com/watch?v=' + ('oldv' + Math.random().toString(36).slice(2, 9)).slice(0, 11), title: 'Older Item ' + opts?.target, ts: now - 5 * 86400000, ago: '5 days ago', dur: 300, views: 500, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' }
          ]
        };
      });
    });

    // Put a DIFFERENT channel in the active stream slot and open VOD browser normally
    const openResult = await win.evaluate(async () => {
      window.DeckStartup?.all?.();
      if (Array.isArray(window.slots) && window.slots[window.activeSlot || 0]) {
        window.slots[window.activeSlot || 0].url = 'https://www.twitch.tv/some_active_slot_streamer';
      }
      const t0 = performance.now();
      document.getElementById('vodBrowserBtn').click();
      // Measure immediate first-frame paint before the 120ms network stub resolves
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const dtImmediate = Math.round(performance.now() - t0);
      const immediateCards = document.querySelectorAll('#vodBrowser .vb-card').length;
      const immediateTitles = Array.from(document.querySelectorAll('#vodBrowser .vb-card .vod-title')).map(el => el.textContent);
      const state = window.__deck25.vbDeckGet();
      // Wait for stale revalidation to finish
      await new Promise(r => setTimeout(r, 450));
      const afterTitles = Array.from(document.querySelectorAll('#vodBrowser .vb-card .vod-title')).map(el => el.textContent);
      const refBtn = document.querySelector('#vodBrowser .vb-refresh');
      const refRect = refBtn?.getBoundingClientRect();
      const headRect = document.querySelector('#vodBrowser .vb-head')?.getBoundingClientRect();
      return {
        dtImmediate,
        immediateCards,
        immediateTitles,
        afterTitles,
        state,
        refBtnVisible: !!(refRect && refRect.width >= 20 && refRect.height >= 20),
        refInsideHead: !!(refRect && headRect && refRect.right <= headRect.right + 1 && refRect.top >= headRect.top - 1)
      };
    });

    openResult.callsAfterOpen = await app.evaluate(() => {
      const c = (global.__qaYtCalls || []).slice();
      global.__qaYtCalls = [];
      return c;
    });

    // Click manual Refresh button -> must bypass cache and refetch all 4 feeds
    await win.evaluate(async () => {
      document.querySelector('#vodBrowser .vb-refresh').click();
      await new Promise(r => setTimeout(r, 500));
    });

    openResult.callsAfterRefresh = await app.evaluate(() => (global.__qaYtCalls || []).slice());

    console.log('VOD_CACHE_REMEMBER:', JSON.stringify(openResult, null, 2));

    // Assert remembered choices won over active slot
    assert.equal(openResult.state.platform, 'all', 'must restore remembered platform=all instead of active slot Twitch channel');
    assert.equal(openResult.state.range, '3d', 'must restore remembered range=3d');
    assert.equal(openResult.state.sort, 'date', 'must restore remembered sort=date');

    // Assert instant hydration from cache (including complete:false feeds AND stale feed)
    assert.equal(openResult.immediateCards, 4, 'all 4 cached videos (3 fresh + 1 stale) must render immediately');
    assert.ok(openResult.immediateTitles.includes('Alpha Cached Video 1'), 'fresh non-complete YT feed must hit cache');
    assert.ok(openResult.immediateTitles.includes('Beta Stale Stream (old views)'), 'stale feed must paint immediately before revalidation');

    // Assert ZERO network calls for fresh feeds AND missingTab feed, and 1 background revalidation for the stale feed
    assert.equal(openResult.callsAfterOpen.length, 1, 'only the 1 stale feed should hit the network');
    assert.equal(openResult.callsAfterOpen[0].target, 'UC_TEST_CACHE_B');
    assert.equal(openResult.callsAfterOpen[0].tab, 'streams');
    assert.ok(openResult.afterTitles.includes('Beta Fresh Stream (revalidated)'), 'stale item must update in-place after background revalidation');

    // Assert manual Refresh button is visible, inside header, and bypasses cache for all 4 feeds
    assert.equal(openResult.refBtnVisible, true, '.vb-refresh button must be visible');
    assert.equal(openResult.refInsideHead, true, '.vb-refresh button must fit cleanly inside .vb-head');
    assert.equal(openResult.callsAfterRefresh.length, 4, 'clicking .vb-refresh must bypass cache and refetch all 4 feeds');

    await win.screenshot({ path: path.join(OUT, '01-vod-cache-and-refresh.png') });
    assert.equal(pageErrors.length, 0, 'expected 0 page errors, got: ' + pageErrors.join('; '));
    console.log('PASS: qa-vod-cache-remember-ui');
  } finally {
    await app.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});
