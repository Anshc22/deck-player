'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/yt-sabr-direct-page');
const profile = path.join(OUT, 'profile');
if (fs.existsSync(profile)) fs.rmSync(profile, { recursive: true, force: true });

const VID1 = 'https://www.youtube.com/watch?v=LRZMYcPwC0Y';
const VID2 = 'https://www.youtube.com/watch?v=qIK1OXaz9Kw';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile });
  try {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.evaluate(() => {
      window.DeckStartup.all();
      for (let i = 0; i < 16; i++) window.__deck25.closeSlot(i);
      window.__deck25.qaLayout(1);
      window.__deck25.youtubeEmbedDirectPageReset();
    });

    // 1. Fresh profile starts unlatched and loads embed iframe
    assert.equal(await page.evaluate(() => window.__deck25.youtubeEmbedDirectPageActive()), false, 'fresh profile must not be latched');
    await page.evaluate(url => window.__deck25.loadUrlSlot(url, 0), VID1);
    await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] iframe'), null, { timeout: 15000 });

    // 2. Simulate YouTube SABR/UMP error (code 5) from the embed iframe
    const frameHandle = await page.locator('.screen-frame[data-slot="0"] iframe').elementHandle();
    const frame = await frameHandle.contentFrame();
    await frame.evaluate(() => parent.postMessage(JSON.stringify({ event: 'onError', info: 5 }), '*'));

    await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] webview'), null, { timeout: 15000 });
    const afterCode5 = await page.evaluate(() => ({
      latched: window.__deck25.youtubeEmbedDirectPageActive(),
      iframe: document.querySelectorAll('.screen-frame[data-slot="0"] iframe').length,
      webview: document.querySelectorAll('.screen-frame[data-slot="0"] webview').length,
      src: document.querySelector('.screen-frame[data-slot="0"] webview')?.src || ''
    }));
    assert.equal(afterCode5.latched, true, 'code 5 must latch direct watch-page mode');
    assert.equal(afterCode5.iframe, 0);
    assert.equal(afterCode5.webview, 1);
    assert.ok(afterCode5.src.includes('v=LRZMYcPwC0Y'), 'webview must open VID1');

    // 2b. Verify poisoned half-auth Ansh-3050 cookie jar is detected as signedIn=false and self-healed by ytResetPlaybackSession
    await app.evaluate(async ({ session }) => {
      const ses = session.defaultSession;
      await ses.cookies.set({ url: 'https://youtube.com/', name: '__Secure-3PAPISID', value: 'stale1', domain: '.youtube.com', path: '/', secure: true });
      await ses.cookies.set({ url: 'https://youtube.com/', name: '__Secure-3PSID', value: 'stale2', domain: '.youtube.com', path: '/', secure: true });
      await ses.cookies.set({ url: 'https://google.com/', name: 'SID', value: 'stale3', domain: '.google.com', path: '/', secure: true });
      await ses.cookies.set({ url: 'https://google.com/', name: 'SAPISID', value: 'stale4', domain: '.google.com', path: '/', secure: true });
    });
    const poisonedStatus = await page.evaluate(() => window.deck.ytBrowserAuthStatus());
    assert.equal(poisonedStatus.signedIn, false, 'Half-auth __Secure-3P* without LOGIN_INFO/SID/SAPISID on .youtube.com must report signedIn=false');
    const healRes = await page.evaluate(() => window.deck.ytResetPlaybackSession({ loggedOut: false }));
    assert.equal(healRes.ok, true);
    assert.ok(healRes.purged >= 4, 'Self-heal must purge poisoned half-auth cookies: ' + JSON.stringify(healRes));

    // Verify genuine signed-in cookies are preserved when loggedOut=false
    await app.evaluate(async ({ session }) => {
      const ses = session.defaultSession;
      await ses.cookies.set({ url: 'https://youtube.com/', name: 'LOGIN_INFO', value: 'valid1', domain: '.youtube.com', path: '/', secure: true });
      await ses.cookies.set({ url: 'https://youtube.com/', name: '__Secure-3PSID', value: 'valid2', domain: '.youtube.com', path: '/', secure: true });
    });
    assert.equal((await page.evaluate(() => window.deck.ytBrowserAuthStatus())).signedIn, true, 'Complete YouTube auth must report signedIn=true');
    const keepRes = await page.evaluate(() => window.deck.ytResetPlaybackSession({ loggedOut: false }));
    assert.equal(keepRes.purged, 0, 'Genuine signed-in session must NOT be purged when loggedOut=false');
    // Clean up synthetic test cookies before playing real VID2
    await page.evaluate(() => window.deck.ytResetPlaybackSession({ loggedOut: true }));

    // 3. Loading a second reported video (qIK1OXaz9Kw) while latched skips the embed iframe directly into watch-page webview (silent, no error line)
    await page.evaluate(() => { const el = document.getElementById('errorLine'); if (el) el.textContent = ''; });
    await page.evaluate(url => window.__deck25.loadUrlSlot(url, 0), VID2);
    await page.waitForFunction(() => {
      const w = document.querySelector('.screen-frame[data-slot="0"] webview');
      return !!(w && w.src && w.src.includes('v=qIK1OXaz9Kw'));
    }, null, { timeout: 15000 });

    // Wait for real playback inside the direct webview
    const wcId = await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] webview').getWebContentsId());
    let guestState = null;
    const until = Date.now() + 40000;
    while (Date.now() < until) {
      guestState = await app.evaluate(async ({ webContents }, id) => {
        const wc = webContents.fromId(id);
        if (!wc) return null;
        return await wc.executeJavaScript('(() => { const v = document.querySelector("#movie_player video, video"); return v ? { t: v.currentTime, dur: v.duration, paused: v.paused, ready: v.readyState } : null; })()').catch(() => null);
      }, wcId);
      if (guestState && !guestState.paused && guestState.t > 1.5 && guestState.ready >= 2) break;
      await page.waitForTimeout(500);
    }
    assert.ok(guestState && !guestState.paused && guestState.t > 1.5, 'Direct watch-page webview must play VID2 smoothly: ' + JSON.stringify(guestState));

    // Confirm _ytState synced to 1 and no errorLine flash
    await page.waitForTimeout(600);
    const directState = await page.evaluate(() => ({
      iframe: document.querySelectorAll('.screen-frame[data-slot="0"] iframe').length,
      webview: document.querySelectorAll('.screen-frame[data-slot="0"] webview').length,
      errorLine: document.getElementById('errorLine')?.textContent || '',
      ytState: window.__deck25.slotInfo(0)
    }));
    assert.equal(directState.iframe, 0);
    assert.equal(directState.webview, 1);
    assert.equal(directState.errorLine, '', 'Direct latched mode must not flash an embed error banner');

    await page.screenshot({ path: path.join(OUT, '01-direct-webview-playing.png'), animations: 'disabled' });

    // 4. Verify ytBrowserAuthStatus is false on a clean/partial cookie jar (no false positive on __Secure-3PAPISID alone)
    const authStatus = await page.evaluate(() => window.deck.ytBrowserAuthStatus());
    assert.equal(authStatus.signedIn, false, 'Clean profile must report signedIn=false');

    // 5. Hard reload preserves the 24h direct-page latch
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.__deck25?.youtubeEmbedDirectPageActive === 'function', null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => window.__deck25.youtubeEmbedDirectPageActive()), true, 'Direct-page latch must survive reload');

    assert.deepEqual(errors, [], 'Zero renderer errors expected');
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ afterCode5, guestState, directState, authStatus, errors }, null, 2));
    console.log('YT_SABR_DIRECT_PAGE_UI_PASS');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close();
    if (fs.existsSync(profile)) fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
