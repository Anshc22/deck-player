'use strict';
// Embed-restricted YouTube videos (error 101/150/152) must continue in Deck's
// in-app YouTube page player instead of dead-ending on the retry card.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/youtube-page-fallback');
const profile = path.join(OUT, 'profile');
if (fs.existsSync(profile)) fs.rmSync(profile, { recursive: true, force: true });
const blockedUrl = process.env.DECK_BLOCKED_URL || 'https://www.youtube.com/watch?v=1aNrzlqRhaY';
const controlUrl = 'https://www.youtube.com/watch?v=rfscVS0vtbw';

const playerExpr = '(() => { const v = document.querySelector("#movie_player video"); return { title: document.title, href: location.href, hasVideo: !!v, t: v && v.currentTime, paused: v && v.paused, ready: v && v.readyState }; })()';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile });
  const checks = [];
  const guest = async id => app.evaluate(async ({ webContents }, args) => {
    const wc = webContents.fromId(args.id);
    if (!wc) return { missing: true };
    try {
      return await Promise.race([
        wc.executeJavaScript(args.expr),
        new Promise(resolve => setTimeout(() => resolve({ timeout: true }), 8000))
      ]);
    } catch (error) { return { error: String(error.message || error) }; }
  }, { id, expr: playerExpr });
  const guestReady = async id => {
    const until = Date.now() + 45000;
    while (Date.now() < until) {
      const s = await guest(id);
      if (s && s.hasVideo && !s.paused && s.t > 1) return s;
      await page.waitForTimeout(500);
    }
    return guest(id);
  };
  const check = async (name, run) => {
    await run();
    checks.push(name);
    console.log('PASS ' + name);
  };
  let blockedGuest = 0;
  try {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.evaluate(() => {
      window.DeckStartup.all();
      for (let i = 0; i < 16; i++) window.__deck25.closeSlot(i);
      window.__deck25.qaLayout(1);
    });
    await check('an embed-restricted video switches itself to the in-app page player', async () => {
      await page.evaluate(url => window.__deck25.loadUrlSlot(url, 0), blockedUrl);
      await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] webview'), null, { timeout: 45000 });
      const state = await page.evaluate(() => ({
        webview: !!document.querySelector('.screen-frame[data-slot="0"] webview'),
        iframe: !!document.querySelector('.screen-frame[data-slot="0"] iframe'),
        src: document.querySelector('.screen-frame[data-slot="0"] webview')?.src,
        offline: document.querySelector('.screen-frame[data-slot="0"]')?.classList.contains('offline'),
        retry: window.__deck25.youtubeRetryState(0),
        url: window.__deck25.slotInfo(0).url
      }));
      assert.equal(state.webview, true);
      assert.equal(state.iframe, false);
      assert.equal(state.offline, false);
      assert.equal(state.retry, null);
      assert.equal(state.url, blockedUrl);
      assert.ok(state.src.includes('/watch?v=1aNrzlqRhaY'), 'Page player must open the reported video');
      blockedGuest = await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] webview').getWebContentsId());
    });
    await check('the page player starts playing without a manual click', async () => {
      const state = await guestReady(blockedGuest);
      assert.equal(state.hasVideo, true, 'Real YouTube player required: ' + JSON.stringify(state));
      assert.equal(state.paused, false, 'Page player must autoplay: ' + JSON.stringify(state));
      assert.ok(state.t > 1, 'Playback must advance: ' + JSON.stringify(state));
      await page.screenshot({ path: path.join(OUT, 'playing.png'), animations: 'disabled' });
    });
    await check('Deck pause and resume still drive the page player', async () => {
      const before = await guest(blockedGuest);
      await page.evaluate(() => window.__deck25.dkSlotPlay(0, false));
      await page.waitForTimeout(1000);
      const paused = await guest(blockedGuest);
      const pausedAt = paused.t;
      await page.waitForTimeout(1200);
      const held = await guest(blockedGuest);
      assert.equal(paused.paused, true, 'Pause must reach the guest video: ' + JSON.stringify(paused));
      assert.ok(Math.abs(held.t - pausedAt) < 0.5, 'Paused position must not advance');
      await page.evaluate(() => window.__deck25.dkSlotPlay(0, true));
      await page.waitForTimeout(2200);
      const resumed = await guest(blockedGuest);
      assert.equal(resumed.paused, false, 'Resume must reach the guest video: ' + JSON.stringify(resumed));
      assert.ok(resumed.t > before.t, 'Resumed playback must advance');
    });
    await check('ordinary embeddable videos still use the embedded Deck player', async () => {
      await page.evaluate(url => window.__deck25.loadUrlSlot(url, 0), controlUrl);
      await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] iframe'), null, { timeout: 30000 });
      const handle = await page.locator('.screen-frame[data-slot="0"] iframe').elementHandle();
      const frame = await handle.contentFrame();
      await frame.waitForFunction(() => document.querySelector('#movie_player video')?.readyState >= 2 && document.querySelector('#movie_player')?.getPlayerState?.() === 1, null, { timeout: 30000 });
      assert.equal(await page.locator('.screen-frame[data-slot="0"] webview').count(), 0);
      await page.screenshot({ path: path.join(OUT, 'control-embed.png'), animations: 'disabled' });
    });
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('PASS ' + checks.length + ' YouTube page-fallback checks');
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png'), animations: 'disabled' }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
