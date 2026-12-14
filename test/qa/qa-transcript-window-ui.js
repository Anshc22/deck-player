'use strict';
// Transcript window: the chapters card, auto-synced to the playhead. Checks the
// shared card markup, current-line accent + reveal, wheel pause and Show current,
// search filtering, click-to-seek, the sync switch, drag-and-remembered position,
// close/reopen, and the popped-out panel using the same card.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checks: assertLog } = require('./lib/assert-checks');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/transcript-window');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const VID = 'dQw4w9WgXcQ';
const URL = 'https://www.youtube.com/watch?v=' + VID;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  try {
    const result = await page.evaluate(async ({ vid, url }) => {
      window.DeckStartup.all();
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      localStorage.removeItem('deck_transcript_v1');
      localStorage.removeItem('deck_transcript_position_v1');
      localStorage.setItem('deck_transcript_sync_v1', '1');
      const segments = [];
      for (let k = 0; k < 120; k++) segments.push({ t: k * 10, d: 4, text: k === 42 ? 'needle in the haystack' : 'Transcript line ' + (k + 1) });
      localStorage.setItem('deck_transcripts_custom_v1', JSON.stringify({ [vid]: { segments, ts: Date.now(), lang: '' } }));
      // A slot built from a URL: no player is loaded, so the card has stable
      // synthetic captions and the seek wrapper can be observed.
      window.__deck25.transcriptSeedSlot(0, url, 'Transcript fixture');
      const opened = window.__deck25.transcriptShow({ i: 0, vid, label: 'Transcript fixture' }, segments, { duration: 1200, via: 'youtube' });
      for (let k = 0; k < 40 && !document.getElementById('transcriptPanel'); k++) await sleep(100);
      const panel = document.getElementById('transcriptPanel');
      const card = panel && panel.querySelector('.cp-modal');
      const list = panel.querySelector('.cp-list');
      const search = panel.querySelector('#trQ');
      const syncBtn = panel.querySelector('[data-tr-action="sync"]');
      const count = () => panel.querySelector('.cp-count').textContent;
      const at = () => ({ active: panel.dataset.trActive, time: panel.dataset.trTime, follow: panel.dataset.trFollow, sync: panel.dataset.trSync });
      const structure = {
        opened: !!opened, cls: panel.className, modal: !!card, chaptersCard: card ? card.classList.contains('cp-modal') : false,
        header: !!panel.querySelector('.cp-header'), title: panel.querySelector('.cp-header h2').textContent,
        video: panel.querySelector('.cp-video-title').textContent,
        meta: panel.querySelector('.cp-video-meta').textContent,
        count: count(), rows: panel.querySelectorAll('.cp-row').length,
        actions: Array.from(panel.querySelectorAll('[data-tr-action]')).map(b => b.dataset.trAction)
      };

      const at65 = window.__deck25.setTranscriptPos(65);
      await sleep(120);
      const row65 = panel.querySelector('[data-k="6"]');
      const sync65 = {
        ...at65,
        current: row65 ? row65.closest('.cp-item').classList.contains('on') : null,
        aria: row65 ? row65.closest('.cp-item').getAttribute('aria-current') : null,
        text: row65 ? row65.querySelector('.cp-name').textContent : '',
        button: syncBtn.textContent
      };

      const atEnd = window.__deck25.setTranscriptPos(1195);
      await sleep(250);
      const endScroll = list.scrollTop;

      // Hand scrolling takes the list off the playhead until Show current.
      list.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -120 }));
      await sleep(80);
      const afterWheel = at();
      const scrolledTop = list.scrollTop;
      const at305 = window.__deck25.setTranscriptPos(305);
      await sleep(120);
      const afterJump = { ...at(), scrollTop: list.scrollTop, at305 };
      const currentBtn = panel.querySelector('[data-tr-action="current"]');
      currentBtn.click();
      await sleep(160);
      const afterCurrent = { ...at(), status: panel.querySelector('.cp-status').textContent, scrollTop: list.scrollTop };

      // Thumbnails: a visible row carries the frame at its own timestamp, in a
      // 16:9 box, with the timestamp chip moved into the corner of the picture.
      let thumbs = {};
      try {
        for (let k = 0; k < 50; k++) {
          const ready = panel.querySelector('.cp-item.on .cp-preview[data-frame="ready"]');
          if (ready && Number(panel.dataset.trThumbs || 0) > 0) break;
          await sleep(150);
        }
        await sleep(250);
        const row = panel.querySelector('.cp-item.on .tr-row') || panel.querySelector('.tr-row');
        const box = row && row.querySelector('.cp-preview');
        const img = box && box.querySelector('img');
        const spot = box ? box.getBoundingClientRect() : null;
        const chip = box && box.querySelector('.cp-preview-time');
        const chipBox = chip ? chip.getBoundingClientRect() : null;
        thumbs = {
          n: Number(panel.dataset.trThumbs || 0), state: panel.dataset.trThumbState || '',
          img: !!img, loaded: !!(img && img.naturalWidth > 0), src: img ? img.getAttribute('src') : '',
          ratio: spot && spot.height ? Math.round(spot.width / spot.height * 1000) / 1000 : 0,
          hasFrame: !!(box && box.classList.contains('has-frame')),
          sprite: !!(img && img.className.indexOf('cp-sprite') >= 0),
          chip: chipBox && spot ? { left: Math.round(chipBox.left - spot.left), top: Math.round(chipBox.top - spot.top) } : null,
          tag: row ? row.tagName : ''
        };
      } catch (e) { thumbs = { error: String((e && e.message) || e) }; }

      // Search filters rows and stops following while a query is active.
      search.value = 'needle';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(300);
      const found = {
        count: count(),
        rows: panel.querySelectorAll('.cp-row').length,
        text: panel.querySelector('.cp-name') ? panel.querySelector('.cp-name').textContent : '',
        follow: at().follow
      };
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(300);
      const cleared = count();

      // Clicking a line attempts to seek that slot. No player is loaded here,
      // so the card reports that the seek could not run.
      window.__deck25.setTranscriptPos(305);
      await sleep(220);
      const row30 = panel.querySelector('[data-k="30"]');
      const hasRow = !!row30;
      if (row30) row30.click();
      await sleep(120);
      const seeked = { hasRow, status: panel.querySelector('.cp-status').textContent };

      // The sync switch owns the preference and the card's follow state.
      syncBtn.click();
      await sleep(100);
      const syncOff = { pref: localStorage.getItem('deck_transcript_sync_v1'), text: syncBtn.textContent, state: at() };
      syncBtn.click();
      await sleep(100);
      const syncOn = { pref: localStorage.getItem('deck_transcript_sync_v1'), text: syncBtn.textContent, state: at() };

      // Drag the header: position is remembered and restored on reopen.
      const header = panel.querySelector('.cp-header');
      const before = panel.getBoundingClientRect();
      const startX = before.left + 40, startY = before.top + 18;
      header.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 7, clientX: startX, clientY: startY }));
      header.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 7, clientX: startX + 150, clientY: startY + 90 }));
      header.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 7, clientX: startX + 150, clientY: startY + 90 }));
      await sleep(150);
      const moved = panel.getBoundingClientRect();
      const savedRaw = localStorage.getItem('deck_transcript_position_v1');
      const saved = savedRaw ? JSON.parse(savedRaw) : null;

      panel.querySelector('[data-tr-action="close"]').click();
      await sleep(150);
      const closed = !document.getElementById('transcriptPanel');
      window.__deck25.transcriptShow({ i: 0, vid, label: 'Transcript fixture' }, segments, { duration: 1200, via: 'youtube' });
      for (let k = 0; k < 40 && !document.getElementById('transcriptPanel'); k++) await sleep(100);
      const reopened = document.getElementById('transcriptPanel');
      const reopenedRect = reopened ? reopened.getBoundingClientRect() : null;
      const pop = reopened && reopened.querySelector('#transcriptPopOut');
      const popOut = pop ? { cls: pop.className, title: pop.title, inHeader: !!pop.closest('.cp-header') } : null;
      const reopen = { size: saved ? { x: saved.x, y: saved.y } : null, rect: reopenedRect ? { x: reopenedRect.left, y: reopenedRect.top } : null, popOut,
        sync: localStorage.getItem('deck_transcript_sync_v1') };

      return {
        structure, at65: sync65, atEnd, endScroll, afterWheel, scrolledTop, afterJump, afterCurrent, thumbs,
        found, cleared, seeked, syncOff, syncOn,
        drag: { before: { x: before.left, y: before.top }, moved: { x: moved.left, y: moved.top }, saved }, closed, reopen
      };
    }, { vid: VID, url: URL });

    await page.waitForFunction(() => {
      const panel = document.getElementById('transcriptPanel');
      return panel && Number(panel.dataset.trThumbs || 0) > 0;
    }, null, { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(600);
    await page.locator('#transcriptPanel').screenshot({ path: path.join(OUT, 'transcript-window.png'), animations: 'disabled' });

    assert.equal(errors.length, 0, errors.join('\n'));
    // Same card as the chapters window.
    assert.equal(result.structure.opened, true);
    assert.match(result.structure.cls, /chapter-panel/);
    assert.match(result.structure.cls, /\bopen\b/);
    assert.equal(result.structure.modal, true);
    assert.equal(result.structure.chaptersCard, true);
    assert.equal(result.structure.header, true);
    assert.equal(result.structure.title, 'Transcript');
    assert.equal(result.structure.video, 'Transcript fixture');
    assert.match(result.structure.meta, /120 lines/);
    assert.match(result.structure.meta, /20:00 total/);
    assert.equal(result.structure.count, '120 lines');
    assert.ok(result.structure.actions.includes('current'));
    assert.ok(result.structure.actions.includes('sync'));
    assert.ok(result.structure.actions.includes('copy'));
    assert.ok(result.structure.actions.includes('paste'));
    assert.ok(result.structure.actions.includes('close'));
    // Auto-sync accents the line being spoken and follows it.
    assert.equal(result.at65.active, 6);
    assert.equal(result.at65.time, '60');
    assert.equal(result.at65.follow, '1');
    assert.equal(result.at65.current, true);
    assert.equal(result.at65.aria, 'true');
    assert.match(result.at65.text, /Transcript line 7/);
    assert.equal(result.at65.button, 'Auto-sync: on');
    assert.equal(result.atEnd.active, 119);
    assert.equal(result.atEnd.follow, '1');
    assert.ok(result.endScroll > 0, 'following the last line scrolls the list, got ' + result.endScroll);
    // Wheel pauses following; Show current resumes it.
    assert.equal(result.afterWheel.follow, '0');
    assert.equal(result.afterJump.active, '30');
    assert.equal(result.afterJump.follow, '0');
    assert.ok(Math.abs(result.afterJump.scrollTop - result.scrolledTop) < 3, 'the list must stay where the reader put it');
    assert.equal(result.afterCurrent.follow, '1');
    assert.match(result.afterCurrent.status, /^Following 5:00\.$/);
    // Thumbnails: a storyboard frame at the line's own timestamp, in a 16:9 box.
    assert.ok(result.thumbs.n > 0, 'visible transcript rows must load a frame, got ' + JSON.stringify(result.thumbs));
    assert.equal(result.thumbs.img, true);
    assert.equal(result.thumbs.loaded, true);
    assert.match(result.thumbs.src, /i\.ytimg\.com\/sb\//);
    assert.equal(result.thumbs.sprite, true);
    assert.ok(Math.abs(result.thumbs.ratio - 16 / 9) < 0.06, 'the preview must be 16:9, got ' + result.thumbs.ratio);
    assert.equal(result.thumbs.hasFrame, true);
    assert.ok(result.thumbs.chip && result.thumbs.chip.left < 12 && result.thumbs.chip.top < 12, 'the time chip moves into the top-left corner over a frame, got ' + JSON.stringify(result.thumbs.chip));
    // Search filters and suppresses following until cleared.
    assert.equal(result.found.count, '1 of 120 lines');
    assert.equal(result.found.rows, 1);
    assert.match(result.found.text, /needle in the haystack/);
    assert.equal(result.found.follow, '0');
    assert.equal(result.cleared, '120 lines');
    // Clicking a row routes to the slot's seek path.
    assert.equal(result.seeked.hasRow, true, 'the row under the playhead must be mounted');
    assert.match(result.seeked.status, /not ready to seek|Jumped to 5:00/);
    // Sync switch persists.
    assert.equal(result.syncOff.pref, '0');
    assert.equal(result.syncOff.text, 'Auto-sync: off');
    assert.equal(result.syncOff.state.sync, '0');
    assert.equal(result.syncOff.state.follow, '0');
    assert.equal(result.syncOn.pref, '1');
    assert.equal(result.syncOn.text, 'Auto-sync: on');
    assert.equal(result.syncOn.state.follow, '1');
    // Drag saves the new top-left and reopening restores it.
    assert.ok(result.drag.saved, 'a dragged transcript must remember its position');
    assert.ok(result.drag.moved.x !== result.drag.before.x || result.drag.moved.y !== result.drag.before.y);
    assert.ok(Math.abs(result.drag.saved.x - result.drag.moved.x) <= 1);
    assert.ok(Math.abs(result.drag.saved.y - result.drag.moved.y) <= 1);
    assert.equal(result.closed, true);
    assert.ok(result.reopen.rect, 'the card must reopen');
    assert.ok(Math.abs(result.reopen.rect.x - result.reopen.size.x) <= 1, 'x restored');
    assert.ok(Math.abs(result.reopen.rect.y - result.reopen.size.y) <= 1, 'y restored');
    assert.ok(result.reopen.popOut, 'the pop-out control must sit in the header');
    assert.match(result.reopen.popOut.cls, /cp-pop-out/);
    assert.equal(result.reopen.popOut.inHeader, true);
    assert.equal(result.reopen.sync, '1');

    // Pop out: the panel window uses the same card and the remembered captions.
    const wait = app.waitForEvent('window');
    await page.click('#transcriptPopOut');
    const child = await wait;
    await child.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
    await child.evaluate(() => window.DeckStartup.all());
    await child.waitForSelector('#panelDoc .chapter-panel.panel-fill .cp-modal', { timeout: 30000 });
    const popped = await child.evaluate(() => {
      const panel = document.querySelector('#panelDoc > .chapter-panel.panel-fill');
      const bar = document.getElementById('panelBar');
      const actions = panel && panel.querySelector('.cp-modal > .actions');
      const rect = (el) => el ? (() => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null;
      return {
        card: !!panel && !!panel.querySelector('.cp-modal'),
        title: panel.querySelector('.cp-header h2').textContent,
        count: panel.querySelector('.cp-count').textContent,
        fill: panel.classList.contains('panel-fill'),
        actions: panel.querySelector('[data-tr-action="current"]') ? true : false,
        cardRect: rect(panel), modalRect: rect(panel.querySelector('.cp-modal')), actionsRect: rect(actions), barRect: rect(bar),
        docRect: rect(document.getElementById('panelDoc')), bodyRect: rect(document.body),
        atTop: (() => { const el = document.elementFromPoint(20, 10); return el ? (el.id || el.className || el.tagName) : ''; })(),
        at30: (() => { const el = document.elementFromPoint(20, 30); return el ? (el.id || el.className || el.tagName) : ''; })(),
        barStyle: bar ? getComputedStyle(bar).flexWrap + ' / ' + getComputedStyle(bar).height : '',
        fillStyle: panel ? getComputedStyle(panel).height : ''
      };
    });
    await child.locator('#panelDoc > .chapter-panel').screenshot({ path: path.join(OUT, 'transcript-panel.png'), animations: 'disabled' }).catch(() => {});
    await child.close();

    assert.equal(popped.card, true);
    assert.equal(popped.title, 'Transcript');
    assert.equal(popped.count, '120 lines');
    assert.equal(popped.fill, true);
    assert.equal(popped.actions, true);
    assert.ok(popped.cardRect.y + popped.cardRect.h <= popped.barRect.y + 1, 'the card must end above the panel bar');
    assert.ok(popped.actionsRect.y + popped.actionsRect.h <= popped.barRect.y + 1, 'the action row must not hide behind the panel bar');

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: 49, assertLog, ...result, popped }, null, 2));
    passed = true;
    console.log('PASS 49 transcript-window checks');
  } finally {
    await app.close();
    if (passed) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(error => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
