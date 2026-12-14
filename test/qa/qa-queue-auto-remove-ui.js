'use strict';
// Queue auto-remove ("Remove fully watched videos from the Media queue"):
// a finished video must leave as soon as its player has ended, instead of
// waiting for the 30-second safety tick. Also checks the autoplay handoff (the
// offered row is held while "Up next" counts down, then leaves once the next
// item starts) and that the removed queue change history leaves no trace.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/queue-auto-remove');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA = path.join(OUT, 'media');
// One clip per check and per folder: a fresh file has no watch/resume history,
// and the local player never steps to a sibling file after the end.
const CLIPS = [1, 2, 3, 4].map(n => path.join(MEDIA, 'clip' + n, 'Clip ' + n + '.mp4'));
const fileUrl = file => 'file:///' + file.replace(/\\/g, '/');

function fixture() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const file of CLIPS) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) continue;
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=24',
      '-t', '30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-an', file], { stdio: 'pipe' });
  }
}

(async () => {
  fixture();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const shot = async name => { try { await page.screenshot({ path: path.join(OUT, name + '.png'), animations: 'disabled' }); } catch (e) { /* optional */ } };
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const seed = (a, b) => page.evaluate(([a, b]) => {
    window.__deck25.queueClear();
    window.__deck25.queueAdd(a, 'Clip A');
    if (b) window.__deck25.queueAdd(b, 'Clip B');
  }, [fileUrl(a), b ? fileUrl(b) : null]);
  const playToEnd = async url => {
    await page.evaluate(async url => {
      window.__deck25.loadUrlSlot(url, 0);
      const want = decodeURIComponent(String(url).split('/').pop());
      await new Promise((resolve, reject) => {
        const t0 = Date.now();
        let el = null;
        const tick = () => {
          if (!el) {
            const v = document.querySelector('video.nv-main');
            if (v && decodeURIComponent(v.currentSrc || '').includes(want) && v.readyState >= 1 && v.duration > 0) {
              el = v;
              el.addEventListener('ended', () => resolve(true), { once: true });
              try { el.currentTime = Math.max(0, el.duration - 1.2); } catch (e) { /* not seekable yet */ }
              try { const p = el.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
            }
          } else if (el.ended) return resolve(true);
          if (Date.now() - t0 > 30000) return reject(new Error('clip did not end: ' + JSON.stringify(el && { t: el.currentTime, dur: el.duration, paused: el.paused, ready: el.readyState })));
          setTimeout(tick, 100);
        };
        tick();
      });
    }, url);
  };
  const waitGone = async (url, ms) => {
    const t0 = Date.now();
    try { await page.waitForFunction(url => !window.__deck25.queueUrls().includes(url), url, { timeout: ms }); } catch (e) { return Infinity; }
    return Date.now() - t0;
  };
  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => { window.DeckStartup.all(); window.__deck25.queueClear(); window.__deck25.closeSlot(0); });

    await check('a video that ends with queue autoplay off leaves the queue within two seconds', async () => {
      await page.evaluate(() => { window.__deck25.closeSlot(0); window.__deck25.qAutoRm(true); document.getElementById('queueAutoplay').checked = false; });
      await seed(CLIPS[0], CLIPS[1]);
      await page.waitForTimeout(1200);
      await playToEnd(fileUrl(CLIPS[0]));
      const ms = await waitGone(fileUrl(CLIPS[0]), 2500);
      console.log('  · finished row left after ' + ms + 'ms');
      assert.ok(ms < 2500, 'the finished row still waited ' + ms + 'ms');
      assert.deepEqual(await page.evaluate(() => window.__deck25.queueUrls()), [fileUrl(CLIPS[1])]);
      assert.equal(await page.evaluate(() => document.getElementById('errorLine').textContent), 'Removed 1 watched video from the Media queue.');
      await shot('removed-after-end');
    });

    await check('the playing row is held, then it leaves once the next DeckPlayQueue item starts', async () => {
      await page.evaluate(([a, b]) => {
        window.__deck25.closeSlot(0);
        window.__deck25.playQueueClear();
        window.__deck25.pqAutoRm(true);
        window.DeckPlayQueue.setAutoplay(true);
        window.__deck25.playQueueAdd(a, 'Clip A');
        window.__deck25.playQueueAdd(b, 'Clip B');
        window.__deck25.playQueuePlay(0);
      }, [fileUrl(CLIPS[1]), fileUrl(CLIPS[2])]);
      await playToEnd(fileUrl(CLIPS[1]));
      const t0 = Date.now();
      await page.waitForFunction(url => !window.__deck25.playQueueState().items.some(it => it.url === url), fileUrl(CLIPS[1]), { timeout: 6000 });
      const ms = Date.now() - t0;
      console.log('  · finished row left DeckPlayQueue after ' + ms + 'ms');
      assert.ok(ms < 6000, 'the finished row still waited ' + ms + 'ms after the next item started');
      const state = await page.evaluate(() => window.__deck25.playQueueState());
      assert.deepEqual(state.items.map(row => row.url), [fileUrl(CLIPS[2])], 'only the finished row may leave');
      assert.equal(state.index, 0, 'the queue pointer must stay on the playing item');
      await page.waitForFunction(() => { const v = document.querySelector('video.nv-main'); return !!v && v.readyState >= 1 && v.ended !== true; }, null, { timeout: 20000 });
      await page.evaluate(() => { window.DeckPlayQueue.setAutoplay(false); window.__deck25.playQueueClear(); });
      await shot('removed-after-handoff');
    });

    await check('a playing queue item is never removed before it ends', async () => {
      await page.evaluate(() => { window.__deck25.closeSlot(0); document.getElementById('queueAutoplay').checked = false; });
      await seed(CLIPS[3], null);
      await page.evaluate(url => window.__deck25.loadUrlSlot(url, 0), fileUrl(CLIPS[3]));
      await page.waitForFunction(() => { const v = document.querySelector('video.nv-main'); return !!v && v.readyState >= 1 && !v.ended; }, null, { timeout: 20000 });
      await page.evaluate(() => document.querySelector('video.nv-main').play());
      await page.waitForFunction(() => (document.querySelector('video.nv-main')?.currentTime || 0) > 1, null, { timeout: 20000 });
      assert.equal(await page.evaluate(() => window.__deck25.qAutoSweep()), 0, 'the playing row must stay queued');
      assert.deepEqual(await page.evaluate(() => window.__deck25.queueUrls()), [fileUrl(CLIPS[3])]);
    });

    await check('turning the setting off keeps the row, turning it back on removes it at once', async () => {
      await page.evaluate(() => { window.__deck25.closeSlot(0); window.__deck25.qAutoRm(false); document.getElementById('queueAutoplay').checked = false; });
      await seed(CLIPS[2], null);
      await playToEnd(fileUrl(CLIPS[2]));
      await page.waitForTimeout(1600);
      assert.deepEqual(await page.evaluate(() => window.__deck25.queueUrls()), [fileUrl(CLIPS[2])], 'the row must stay while the setting is off');
      await page.evaluate(() => { window.__deck25.qAutoRm(true); document.dispatchEvent(new CustomEvent('deck-prefs')); });
      const ms = await waitGone(fileUrl(CLIPS[2]), 2000);
      assert.ok(ms < 2000, 'enabling the setting did not sweep the finished row (' + ms + 'ms)');
      await shot('setting-reenabled');
    });

    await check('the queue change history is gone from the header, the palette and storage', async () => {
      const api = await page.evaluate(() => ({
        open: typeof window.__deck25.queueJournalOpen,
        undo: typeof window.__deck25.queueJournalUndo,
        global: typeof window.DeckQueueJournal,
        button: !!document.querySelector('#queuePanel .qj-open'),
        stored: localStorage.getItem('deck_queue_journal_v1')
      }));
      assert.equal(api.open, 'undefined'); assert.equal(api.undo, 'undefined'); assert.equal(api.global, 'undefined');
      assert.equal(api.button, false); assert.equal(api.stored, null);
      await page.locator('#deckQuickSearch').click();
      await page.locator('#paletteInput').fill('Queue change history');
      await page.waitForFunction(() => document.querySelector('#paletteList')?.getAttribute('aria-busy') === 'false' && document.querySelector('#paletteInput').value === 'Queue change history');
      const labels = await page.locator('#paletteList .palette-item').allInnerTexts();
      assert.ok(!labels.some(text => /queue change history/i.test(text)), 'still listed: ' + JSON.stringify(labels));
      await page.locator('#paletteInput').fill('Clear media queue');
      await page.waitForFunction(() => document.querySelector('#paletteList')?.getAttribute('aria-busy') === 'false' && document.querySelector('#paletteInput').value === 'Clear media queue');
      assert.ok((await page.locator('#paletteList .palette-item').count()) > 0, 'the queue commands must still be listed');
      await page.keyboard.press('Escape');
      await shot('palette-without-history');
    });

    await check('the Clear media queue preview lists the queue and clears it without the removed history', async () => {
      await page.evaluate(() => { window.__deck25.qAutoRm(false); window.__deck25.queueClear(); });
      await page.evaluate(([a, b]) => { window.__deck25.queueAdd(a, 'Clip A'); window.__deck25.queueAdd(b, 'Clip B'); }, [fileUrl(CLIPS[0]), fileUrl(CLIPS[1])]);
      await page.locator('#deckQuickSearch').click();
      await page.locator('#paletteInput').fill('Clear media queue');
      await page.waitForFunction(() => document.querySelector('#paletteList')?.getAttribute('aria-busy') === 'false' && document.querySelector('#paletteInput').value === 'Clear media queue');
      await page.locator('#paletteList .palette-item').filter({ hasText: 'Clear media queue' }).first().click();
      await page.waitForSelector('#commandEffectPreview');
      assert.match(await page.locator('#commandEffectPreview .fx-body').innerText(), /Affected queue items: 2/);
      const note = await page.locator('#commandEffectPreview .hint').innerText();
      assert.ok(!/change history/i.test(note), 'the note still points at the removed history: ' + note);
      await page.getByRole('button', { name: 'Run command', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('#queueList .queue-item').length === 0);
      await page.locator('#commandEffectPreview .actions button').filter({ hasText: /^Done$/ }).click();
      await page.evaluate(() => window.__deck25.qAutoRm(true));
      await shot('queue-clear-preview');
    });

    await check('the queue history key is dropped on the next boot', async () => {
      await page.evaluate(() => localStorage.setItem('deck_queue_journal_v1', '[]'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
      await page.evaluate(() => window.DeckStartup.all());
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_queue_journal_v1')), null);
    });

    await check('no page errors', async () => { assert.deepEqual(errors, []); });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
  } catch (error) {
    await shot('failure');
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });