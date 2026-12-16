'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/audit-2026-12-16');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-pq-popout-'));
  const app = await _electron.launch({
    args: [ROOT, '--user-data-dir=' + userData],
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' },
    timeout: 120000
  });
  const errs = [];
  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => errs.push('main:' + e.message));
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 120000 });
    await sleep(800);

    // Open Media queue modal and pop it out
    await page.evaluate(() => {
      if (window.DeckPlayQueue && typeof window.DeckPlayQueue.open === 'function') window.DeckPlayQueue.open();
      else {
        const b = document.getElementById('playQueueBtn') || document.querySelector('[data-pq-open], [title*="Media queue"]');
        if (b) b.click();
      }
    });
    await sleep(400);

    const [win] = await Promise.all([
      app.waitForEvent('window', { timeout: 15000 }),
      page.evaluate(() => {
        const b = document.getElementById('playQueuePopOut') || document.querySelector('#playQueueModal .pq-pop-out');
        if (!b) throw new Error('playQueuePopOut button not found');
        b.click();
      })
    ]);
    win.on('pageerror', e => errs.push('popout:' + e.message));
    win.on('console', m => { if (m.type() === 'error') errs.push('popout-console:' + m.text()); });
    await win.waitForLoadState('domcontentloaded', { timeout: 15000 });

    // Wait for initial state sync from main window
    await win.waitForFunction(() => {
      const meta = document.querySelector('.pq-meta')?.textContent || '';
      return meta && !meta.includes('Waiting for the player');
    }, null, { timeout: 10000 });

    // Add a test URL via the pop-out input to prove controls are live
    await win.fill('#playQueueAddInput', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await win.click('#playQueueAddBtn');
    await win.waitForFunction(() => document.querySelectorAll('.pq-list .pq-row').length >= 1, null, { timeout: 10000 });

    const state = await win.evaluate(() => ({
      meta: document.querySelector('.pq-meta')?.textContent || '',
      rows: document.querySelectorAll('.pq-list .pq-row').length,
      firstRow: document.querySelector('.pq-list .pq-row')?.innerText?.trim().slice(0, 120) || ''
    }));
    const shotPath = path.join(OUT, '09-playqueue-popout-fixed.png');
    await win.screenshot({ path: shotPath, animations: 'disabled' });

    assert.equal(errs.length, 0, 'Expected 0 errors, got: ' + errs.join('; '));
    assert.ok(!state.meta.includes('Waiting for the player'), 'Pop-out stuck on placeholder: ' + state.meta);
    assert.ok(state.rows >= 1, 'Expected at least 1 queued row after adding URL');
    console.log('PASS qa-play-queue-popout-ui:', JSON.stringify({ ...state, shotPath }));
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(userData, { recursive: true, force: true });
  }
})().catch(e => {
  console.error('FAIL qa-play-queue-popout-ui:', e);
  process.exit(1);
});
