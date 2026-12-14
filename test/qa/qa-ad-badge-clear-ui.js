'use strict';
// Verifies that when an ad ends on a loaded slot (even with _meta === null),
// both the slot-corner .pb-pill.ad and the favorite chip .ad-badge / adState
// clear immediately instead of staying stuck on screen.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ad-badge-clear');
const PROFILE = path.join(OUT, 'profile');
const URL_TW = 'https://www.twitch.tv/space';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.evaluate((u) => {
      localStorage.setItem('deck_favorites_v1', JSON.stringify([{ url: u, label: 'space', kind: 'twitch' }]));
    }, URL_TW);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deck25 && typeof window.__deck25.adPollNow === 'function', null, { timeout: 60000 });

    // Load the Twitch channel into Slot 0 and mark it live.
    const inp = page.locator('#urlInput, #url, input[placeholder*="Paste a video"]').first();
    await inp.fill(URL_TW);
    await inp.press('Enter');
    await page.waitForTimeout(800);

    // Mock deck-ad-poll in main process (real IPC path) to simulate an active ad with meta: null, then ad ending.
    await app.evaluate(({ ipcMain }) => {
      global.__qaAdOn = true;
      ipcMain.removeHandler('deck-ad-poll');
      ipcMain.handle('deck-ad-poll', async () => ({
        ok: true,
        frames: [{
          url: 'https://player.twitch.tv/?channel=space&parent=localhost',
          ad: !!global.__qaAdOn,
          since: global.__qaAdOn ? Date.now() - 2000 : 0,
          left: global.__qaAdOn ? 25 : null,
          meta: null,
          log: []
        }]
      }));
    });

    await page.evaluate(() => window.__deck25.adPollNow());
    await page.waitForFunction((u) => {
      const fr = document.querySelector('.screen-frame[data-slot="0"]');
      const pill = fr ? fr.querySelector('.pb-pill.ad') : null;
      const st = window.__deck25.adState(u);
      return !!(pill && st && st.ad === 1);
    }, URL_TW, { timeout: 6000 });

    const during = await page.evaluate((u) => {
      const fr = document.querySelector('.screen-frame[data-slot="0"]');
      const pill = fr ? fr.querySelector('.pb-pill.ad') : null;
      const st = window.__deck25.adState(u);
      return {
        pillText: pill ? pill.textContent.trim() : null,
        stAd: st ? st.ad : null,
      };
    }, URL_TW);
    assert.ok(during.pillText && during.pillText.startsWith('AD'), 'Expected slot AD pill during ad, got: ' + JSON.stringify(during));
    assert.equal(during.stAd, 1, 'Expected adState.ad === 1 during ad');
    await page.screenshot({ path: path.join(OUT, '1-during-ad.png'), clip: { x: 0, y: 0, width: 520, height: 220 } });

    // Ad ends (meta still null).
    await app.evaluate(() => { global.__qaAdOn = false; });
    await page.evaluate(() => window.__deck25.adPollNow());
    await page.waitForFunction((u) => {
      const fr = document.querySelector('.screen-frame[data-slot="0"]');
      const pill = fr ? fr.querySelector('.pb-pill.ad') : null;
      const st = window.__deck25.adState(u);
      return !pill && st && st.ad === 0;
    }, URL_TW, { timeout: 6000 });

    const after = await page.evaluate((u) => {
      const fr = document.querySelector('.screen-frame[data-slot="0"]');
      const pill = fr ? fr.querySelector('.pb-pill.ad') : null;
      const st = window.__deck25.adState(u);
      const chipBadge = document.querySelector('#favChips .chip[data-url="' + u + '"] .ad-badge');
      const chipVisible = !!(chipBadge && chipBadge.style.display !== 'none');
      return {
        pillText: pill ? pill.textContent.trim() : null,
        stAd: st ? st.ad : null,
        chipVisible,
      };
    }, URL_TW);
    assert.equal(after.pillText, null, 'Slot AD pill stayed stuck after ad ended: ' + JSON.stringify(after));
    assert.equal(after.stAd, 0, 'adState stayed stuck at ad=1 after ad ended: ' + JSON.stringify(after));
    assert.equal(after.chipVisible, false, 'Favorite chip AD badge stayed visible after ad ended');
    await page.screenshot({ path: path.join(OUT, '2-after-ad-ended.png'), clip: { x: 0, y: 0, width: 520, height: 220 } });

    assert.equal(errors.length, 0, 'Unexpected page errors: ' + errors.join('\n'));
    console.log('PASS slot AD pill and chip AD state both clear immediately when ad ends');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exit(1); });
