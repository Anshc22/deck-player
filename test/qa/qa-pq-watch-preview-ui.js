'use strict';
// Verifies watched % and metadata propagation across preview panes (section preview,
// single-item hover preview, inline Media Queue, and pop-out Media Queue window)
// when videos are opened/played via Media Queue or Media Library.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/pq-watch-preview');
const PROFILE = path.join(OUT, 'profile');
const URL1 = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const TITLE1 = 'JAZZ at LAKERS | FULL GAME HIGHLIGHTS | November 23, 2026';
const URL2 = 'https://www.youtube.com/watch?v=9bZkp7q19f0';
const TITLE2 = 'THUNDER at PACERS | FULL GAME HIGHLIGHTS';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const passed = [];
  const check = async (name, fn) => { await fn(); passed.push(name); console.log('PASS ' + name); };

  try {
    await page.setViewportSize({ width: 1500, height: 860 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deck25 && window.DeckPlayQueue && window.__deck25.vinfoRefresh, null, { timeout: 60000 });

    // Seed shared metadata (matching real YouTube durations: 213s & 252s) and add both items to Media Library and Media Queue.
    await page.evaluate(({ URL1, TITLE1, URL2, TITLE2 }) => {
      window.__deck25.qaVinfoSeed(URL1, { title: TITLE1, channel: 'NBA', durSec: 213, views: 140500, viewsAt: Date.now(), pubMs: Date.now() - 3 * 3600000, thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg' });
      window.__deck25.qaVinfoSeed(URL2, { title: TITLE2, channel: 'NBA', durSec: 252, views: 357973, viewsAt: Date.now(), pubMs: Date.now() - 5 * 3600000, thumb: 'https://i.ytimg.com/vi/9bZkp7q19f0/mqdefault.jpg' });
      window.__deck25.queueAdd(URL1, TITLE1);
      window.__deck25.queueAdd(URL2, TITLE2);
      window.__deck25.queueRender();
      window.DeckPlayQueue.clear();
      window.DeckPlayQueue.add(URL1, TITLE1, { silent: true });
      window.DeckPlayQueue.add(URL2, TITLE2, { silent: true });
      window.DeckPlayQueue.close();
    }, { URL1, TITLE1, URL2, TITLE2 });

    await check('vinfoRefresh.targets includes Media Queue items even while closed', async () => {
      const hasUrl1 = await page.evaluate((u) => {
        const t = window.__deck25.vinfoRefresh.targets();
        return t.some(x => x.includes('dQw4w9WgXcQ'));
      }, URL1);
      assert.equal(hasUrl1, true);
    });

    await check('Inline Media Queue formats duration (3:33) and compact views (140.5K views)', async () => {
      await page.evaluate(() => { window.DeckPlayQueue.open(); window.DeckPlayQueue.setCollapsed(false); });
      await page.waitForSelector('#playQueueModal.open .pq-row', { timeout: 5000 });
      const subs = await page.evaluate(() => [...document.querySelectorAll('#playQueueModal .pq-sub')].map(el => el.textContent));
      assert.ok(subs[0].includes('NBA'), 'missing channel: ' + subs[0]);
      assert.ok(subs[0].includes('3:33'), 'missing formatted duration: ' + subs[0]);
      assert.ok(subs[0].includes('140.5K views') || subs[0].includes('140.5k views'), 'raw or missing views: ' + subs[0]);
      assert.ok(!subs[0].includes('140500'), 'raw unformatted view count leaked: ' + subs[0]);
    });

    await check('Single-item hover preview live-updates watched % on deck-watch-changed', async () => {
      const row = page.locator('#playQueueModal .pq-row .pq-play').first();
      await row.hover();
      await page.waitForSelector('#deckFloatTip.show.media-tip', { timeout: 5000 });
      const before = await page.locator('#deckFloatTip').textContent();
      assert.ok(before.includes('Not watched yet'), 'expected Not watched yet, got: ' + before);

      // Play item 0 through Media Queue and record 42% watch progress (90 / 213s).
      await page.evaluate(({ URL1, TITLE1 }) => {
        window.DeckPlayQueue.play(0);
        window.__deck25.watchLog(URL1, 90, 213, TITLE1);
      }, { URL1, TITLE1 });
      await page.waitForTimeout(350);

      const after = await page.locator('#deckFloatTip').textContent();
      assert.ok(after.includes('Watched 42%'), 'hover preview did not live-update to 42%: ' + after);

      // Advance to 75% (160 / 213s) and verify inline Media Queue row + bar update live.
      await page.evaluate(({ URL1, TITLE1 }) => {
        window.__deck25.watchLog(URL1, 160, 213, TITLE1);
      }, { URL1, TITLE1 });
      await page.waitForTimeout(350);

      const pqRow = await page.evaluate(() => {
        const r = document.querySelector('#playQueueModal .pq-row');
        const bar = r && r.querySelector('.pq-row-bar > i');
        return { sub: r?.querySelector('.pq-sub')?.textContent || '', width: bar?.style.width || '' };
      });
      assert.ok(pqRow.sub.includes('75% watched'), 'inline PQ sub missing 75% watched: ' + pqRow.sub);
      assert.equal(pqRow.width, '75%', 'inline PQ progress bar width mismatch: ' + pqRow.width);
      await page.locator('#playQueueModal .pq-modal').screenshot({ path: path.join(OUT, '1-inline-pq-watched.png') });
    });

    await check('Section preview pane live-updates watched % without closing/re-hovering', async () => {
      // Close PQ modal, show Media Library sidebar, hover a group header to open section-preview.
      await page.evaluate(() => {
        window.DeckPlayQueue.close();
        document.body.classList.remove('queue-hidden', 'queue-rail');
        document.body.classList.add('queue-rail-open');
        window.__deck25.queueRender();
      });
      await page.waitForTimeout(300);
      const head = page.locator('#queueList .lg-head').first();
      if (await head.count()) {
        await head.hover();
        await page.waitForSelector('#deckFloatTip.show.section-preview .section-video-preview', { timeout: 5000 });
        // Hover the second item (URL2, currently Not watched yet).
        const secRow2 = page.locator('#deckFloatTip .section-preview-row[data-url*="9bZkp7q19f0"]').first();
        await secRow2.hover();
        await page.waitForTimeout(250);
        const beforeSec = await page.locator('#deckFloatTip .section-video-preview').textContent();
        assert.ok(beforeSec.includes('Not watched yet'), 'expected Not watched yet in section preview: ' + beforeSec);

        // Now play item 1 via Media Queue and log 50% watched (126 / 252s) while section preview stays open.
        await page.evaluate(({ URL2, TITLE2 }) => {
          window.DeckPlayQueue.play(1);
          window.__deck25.watchLog(URL2, 126, 252, TITLE2);
        }, { URL2, TITLE2 });
        await page.waitForTimeout(350);

        const afterSec = await page.locator('#deckFloatTip .section-video-preview').textContent();
        assert.ok(afterSec.includes('Watched 50%'), 'section preview did not live-update to 50%: ' + afterSec);
        await page.locator('#deckFloatTip').screenshot({ path: path.join(OUT, '2-section-preview-updated.png') });
      }
    });

    await check('Pop-out Media Queue window shows watched % + progress bar and live-updates preview', async () => {
      await page.evaluate(() => window.DeckPlayQueue.popOut());
      await page.waitForTimeout(900);
      const pqWin = app.windows().find(w => w !== page && /play-queue-window\.html/i.test(w.url()));
      assert.ok(pqWin, 'pop-out Media Queue window did not open');
      await pqWin.waitForSelector('.pq-row', { timeout: 5000 });
      await pqWin.locator('.pq-row').first().hover();
      await pqWin.waitForSelector('.pq-preview:not([hidden])', { timeout: 5000 });

      const previewBefore = await pqWin.evaluate(() => ({
        meta: document.querySelector('.pq-preview-meta')?.textContent || '',
        watch: document.querySelector('.pq-preview-watch')?.textContent || '',
        barWidth: document.querySelector('.pq-preview-bar > i')?.style.width || '',
        rowBarWidth: document.querySelector('.pq-row .pq-row-bar > i')?.style.width || ''
      }));
      assert.ok(previewBefore.meta.includes('3:33'), 'popout meta missing duration: ' + previewBefore.meta);
      assert.ok(previewBefore.watch.includes('Watched 75%'), 'popout preview missing Watched 75%: ' + previewBefore.watch);
      assert.equal(previewBefore.barWidth, '75%');
      assert.equal(previewBefore.rowBarWidth, '75%');

      // Keep finished item in queue for this assertion so we can verify its live preview updates to ✓ Watched.
      await page.evaluate(({ URL1, TITLE1 }) => {
        window.__deck25.pqAutoRm(false);
        window.__deck25.markDone(URL1, TITLE1);
      }, { URL1, TITLE1 });
      await page.waitForTimeout(450);
      const previewAfter = await pqWin.evaluate(() => ({
        watch: document.querySelector('.pq-preview-watch')?.textContent || '',
        barWidth: document.querySelector('.pq-preview-bar > i')?.style.width || ''
      }));
      assert.ok(previewAfter.watch.includes('✓ Watched'), 'popout preview did not live-update to Watched: ' + previewAfter.watch);
      assert.equal(previewAfter.barWidth, '100%');
      await pqWin.screenshot({ path: path.join(OUT, '3-popout-pq-watched.png') });
      await page.evaluate(() => { window.__deck25.pqAutoRm(true); window.DeckPlayQueue.close(); });
    });

    await check('Library -> Media Queue loadUrl sync keeps active index in sync', async () => {
      await page.evaluate((u) => {
        window.DeckPlayQueue.add(u, 'Sync Item', { silent: true });
        if (window.__deck25.loadUrl) window.__deck25.loadUrl(u, 0);
        else { const inp = document.getElementById('urlInput'); if (inp) { inp.value = u; document.getElementById('loadBtn')?.click(); } }
      }, URL2);
      await page.waitForTimeout(200);
      const idx = await page.evaluate(() => window.DeckPlayQueue.state().index);
      const items = await page.evaluate(() => window.DeckPlayQueue.state().items.map(x => x.url));
      assert.equal(items[idx], URL2, 'DeckPlayQueue index did not sync with loadUrl');
    });

    await check('Stream end / close never autoplays from Media Library (ytQueue), only Media Queue', async () => {
      const URL3 = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
      const URL4 = 'https://www.youtube.com/watch?v=M7lc1UVf-VE';
      const res = await page.evaluate(async ({ URL1, URL2, URL3, URL4 }) => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        // Ensure Media Library has a distinct next item (URL4), Media Queue is EMPTY, endAction = 'next'.
        localStorage.setItem('deck_end_action', 'next');
        localStorage.setItem('deck_stream_end_grace', '0');
        window.__deck25.queueAdd(URL4, 'Library Next Item');
        window.DeckPlayQueue.clear();
        window.__deck25.queuePlay(0);
        await wait(200);
        const beforeSrc = document.querySelector('.screen-frame[data-slot="0"] iframe')?.src || '';
        // Trigger endAction (both VOD end and live stream offline) -> must NOT load URL4 from Media Library.
        window.__deck25.endAction(0, false);
        await wait(150);
        const afterVodEnd = document.querySelector('.screen-frame[data-slot="0"] iframe')?.src || '';
        window.__deck25.endAction(0, true);
        await wait(150);
        const afterLiveEnd = document.querySelector('.screen-frame[data-slot="0"] iframe')?.src || '';

        // Trigger an autoplay offer then close the slot -> offer must be cancelled.
        window.__deck25.autoplayOffer(0, 'Should Cancel', URL2);
        const hadOffer = !!document.querySelector('.ap-next');
        window.__deck25.closeSlot(0);
        const offerAfterClose = !!document.querySelector('.ap-next');

        // Now add URL1 + URL3 to Media Queue, play URL1 into slot 0, and verify endAction('next') advances to URL3 (index 1).
        window.DeckPlayQueue.add(URL1, 'PQ Item 1', { silent: true });
        window.DeckPlayQueue.add(URL3, 'PQ Item 2', { silent: true });
        window.DeckPlayQueue.play(0, 0);
        await wait(250);
        const endRet = window.__deck25.endAction(0, false);
        await wait(250);
        const pqSt = window.DeckPlayQueue.state();
        const pqCurUrl = pqSt.index >= 0 ? (pqSt.items[pqSt.index]?.url || '') : '';
        const afterPqSrc = document.querySelector('.screen-frame[data-slot="0"] iframe')?.src || '';
        return { beforeSrc, afterVodEnd, afterLiveEnd, hadOffer, offerAfterClose, endRet, pqCurUrl, afterPqSrc };
      }, { URL1, URL2, URL3, URL4 });
      assert.ok(!res.afterVodEnd.includes('M7lc1UVf-VE'), 'VOD end autoplayed from Media Library: ' + res.afterVodEnd);
      assert.ok(!res.afterLiveEnd.includes('M7lc1UVf-VE'), 'Live end autoplayed from Media Library: ' + res.afterLiveEnd);
      assert.equal(res.afterVodEnd, res.beforeSrc, 'VOD end changed slot even with empty Media Queue');
      assert.equal(res.hadOffer, true, 'expected autoplay offer overlay');
      assert.equal(res.offerAfterClose, false, 'closeSlot did not cancel pending autoplay offer');
      assert.equal(res.endRet, true, 'endAction(next) returned false: ' + JSON.stringify(res));
      assert.equal(res.pqCurUrl, URL3, 'endAction(next) did not advance Media Queue to URL3: ' + JSON.stringify(res));
      assert.ok(res.afterPqSrc.includes('jNQXAC9IVRw'), 'endAction(next) did not load Media Queue item: ' + res.afterPqSrc);
    });

    assert.equal(errors.length, 0, 'Unexpected page errors: ' + errors.join('\n'));
    console.log(`\nALL ${passed.length} CHECKS PASSED`);
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
