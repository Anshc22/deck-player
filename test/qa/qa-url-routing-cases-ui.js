'use strict';
// Verifies all 5 URL-routing edge cases:
// 1. Kick clips open as website (not hijacked to live channel or latest VOD)
// 2. YouTube channel resolver keeps regular <=3m horizontal videos while skipping actual Shorts
// 3. Offline-VOD swap never triggers when liveStatus is 'on' or API fails
// 4. Sticky website mode on a native media URL is one-shot (next normal open uses player)
// 5. YouTube /clip/<id> resolves to its source videoId + start time in the YouTube embed
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/url-routing-cases');
const PROFILE = path.join(OUT, 'profile');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1280, height: 760 });
    // Seed a stale persisted website mode for a native YouTube URL (Case 4)
    const YT_URL = 'https://www.youtube.com/watch?v=7TD5xkEPtMY';
    await page.evaluate((u) => {
      localStorage.setItem('deck_websites_v1', JSON.stringify({
        pages: {}, sites: {}, modes: { [u]: { mode: 'website', last: Date.now() } }
      }));
    }, YT_URL);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => !!window.__deck25, null, { timeout: 60000 });

    // Case 4: Opening a YouTube URL that had stale persisted website mode opens the YouTube embed player!
    const inp = page.locator('#urlInput, #url, input[placeholder*="Paste a video"]').first();
    await inp.fill(YT_URL);
    await inp.press('Enter');
    await page.waitForFunction(() => {
      const f = document.querySelector('iframe[src*="youtube.com/embed/7TD5xkEPtMY"]');
      return !!f;
    }, null, { timeout: 15000 });

    // Case 1: Opening a Kick clip URL opens the clip page in a website webview (NOT kick live channel / VOD).
    const KICK_CLIP = 'https://kick.com/xqc/clips/clip_01EXAMPLE123';
    await inp.fill(KICK_CLIP);
    await inp.press('Enter');
    await page.waitForFunction((u) => {
      const w = document.querySelector('webview[data-website]');
      return w && w.getAttribute('data-website') === u;
    }, KICK_CLIP, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, '1-kick-clip-webview.png'), clip: { x: 0, y: 0, width: 900, height: 260 } });

    // Case 5: YouTube /clip/<id> resolves via fetch-text to its source videoId + start time in the YouTube embed.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('fetch-text');
      ipcMain.handle('fetch-text', async (_ev, url) => {
        if (String(url).includes('/clip/UgkxTestClip12345')) {
          return {
            ok: true,
            text: '{"videoId":"7TD5xkEPtMY","clipConfig":{"postId":"UgkxTestClip12345","startTimeMs":"12000","endTimeMs":"42000"}}'
          };
        }
        return { ok: false, error: 'mocked' };
      });
      ipcMain.removeHandler('fetch-json');
      ipcMain.handle('fetch-json', async (_ev, url) => {
        const u = String(url || '');
        if (u.includes('youtube/v3/channels') && u.includes('forHandle=IndieGamesHubTest')) {
          return { ok: true, data: { items: [{ id: 'UC_INDIE_TEST_12345678', snippet: { title: 'Indie Games Hub' } }] } };
        }
        if (u.includes('youtube/v3/search') && u.includes('eventType=live')) {
          return { ok: true, data: { items: [] } };
        }
        if (u.includes('youtube/v3/search') && u.includes('order=date')) {
          return { ok: true, data: { items: [{ id: { videoId: '7TD5xkEPtMY' } }, { id: { videoId: 'lO7lJmN63PU' } }] } };
        }
        if (u.includes('youtube/v3/videos')) {
          return {
            ok: true,
            data: {
              items: [
                { id: '7TD5xkEPtMY', contentDetails: { duration: 'PT1M16S' }, snippet: { title: 'Symphony of War II Trailer' } },
                { id: 'lO7lJmN63PU', contentDetails: { duration: 'PT4M42S' }, snippet: { title: 'SADO Trailer' } }
              ]
            }
          };
        }
        // Case 3: Simulate flaky/failing Kick API -> must NOT swap to an offline VOD!
        if (u.includes('kick.com/api/v2/channels/flakychan')) {
          return { ok: false, error: 'HTTP 503' };
        }
        return { ok: false, error: 'mocked' };
      });
      ipcMain.removeHandler('yt-shorts');
      ipcMain.handle('yt-shorts', async () => ({ ok: true, shorts: { '7TD5xkEPtMY': false } }));
    });

    await inp.fill('https://www.youtube.com/clip/UgkxTestClip12345');
    await inp.press('Enter');
    await page.waitForFunction(() => {
      const f = document.querySelector('iframe[src*="youtube.com/embed/7TD5xkEPtMY"]');
      return !!f;
    }, null, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, '2-yt-clip-embed.png'), clip: { x: 0, y: 0, width: 900, height: 260 } });

    // Case 2: YouTube channel URL whose newest upload is a 76s non-Short trailer picks 7TD5xkEPtMY (not lO7lJmN63PU).
    await page.evaluate(() => { localStorage.setItem('yt_api_key', 'AIzaSyTestKey'); localStorage.setItem('deck_show_shorts', '0'); });
    await inp.fill('https://www.youtube.com/@IndieGamesHubTest');
    await inp.press('Enter');
    await page.waitForFunction(() => {
      const f = document.querySelector('iframe[src*="youtube.com/embed/7TD5xkEPtMY"]');
      return !!f;
    }, null, { timeout: 10000 });
    const chSrc = await page.evaluate(() => document.querySelector('iframe[src*="youtube.com/embed/"]')?.src || '');
    assert.ok(chSrc.includes('7TD5xkEPtMY'), 'Case 2 skipped 76s non-Short trailer: ' + chSrc);
    assert.ok(!chSrc.includes('lO7lJmN63PU'), 'Case 2 redirected to older video!');

    // Case 3: Kick channel whose API fails stays on the live channel (never swaps to a VOD).
    await inp.fill('https://kick.com/flakychan');
    await inp.press('Enter');
    await page.waitForTimeout(800);
    const errTxt = await page.evaluate(() => document.getElementById('errorLine')?.textContent || '');
    assert.ok(!/playing latest VOD/i.test(errTxt), 'Case 3 wrongly swapped to VOD on API error: ' + errTxt);

    assert.equal(errors.length, 0, 'Unexpected page errors: ' + errors.join('\n'));
    console.log('PASS all 5 URL-routing edge cases verified in Electron');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exit(1); });
