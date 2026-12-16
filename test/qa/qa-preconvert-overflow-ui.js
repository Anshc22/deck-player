'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-preconv-'));
  const app = await _electron.launch({
    args: [ROOT, '--user-data-dir=' + profile],
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' },
    timeout: 120000
  });
  try {
    await app.evaluate(({ ipcMain, BrowserWindow }) => {
      globalThis.__pcStarted = [];
      globalThis.__pcRunning = new Set();
      ipcMain.removeHandler('playable-start');
      ipcMain.handle('playable-start', async (_e, opts) => {
        const target = String(opts && opts.target || '');
        if (globalThis.__pcRunning.size >= 6) return { ok: true, state: 'deferred', pct: 0 };
        globalThis.__pcStarted.push(target);
        globalThis.__pcRunning.add(target);
        return { ok: true, state: 'queued', pct: 0 };
      });
      globalThis.__pcFinishNext = () => {
        const next = globalThis.__pcRunning.values().next().value;
        if (!next) return null;
        globalThis.__pcRunning.delete(next);
        for (const w of BrowserWindow.getAllWindows()) {
          if (!w.isDestroyed()) w.webContents.send('playable-progress', { file: next, state: 'done', pct: 100, url: 'http://127.0.0.1/done' });
        }
        return next;
      };
    });

    const page = await app.firstWindow();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 120000 });
    await sleep(400);

    const files = Array.from({ length: 9 }, (_, i) => `file:///C:/Videos/Episode_0${i + 1}.mkv`);
    const queued = await page.evaluate((list) => window.__deck25.preconvertLocal(list), files);
    assert.equal(queued, 9, 'All 9 files should be accepted into background preconvert');
    await sleep(250);

    // First 6 should be submitted immediately; 7..9 held in FIFO pending queue
    const wave1 = await app.evaluate(() => globalThis.__pcStarted.slice());
    assert.deepEqual(wave1, files.slice(0, 6), 'First 6 files should start immediately in FIFO order');

    // Finish 3 jobs -> files 7, 8, 9 must automatically feed in FIFO order without opening in a slot
    for (let k = 0; k < 3; k++) {
      await app.evaluate(() => globalThis.__pcFinishNext());
      await sleep(120);
    }
    const wave2 = await app.evaluate(() => globalThis.__pcStarted.slice());
    assert.deepEqual(wave2, files, 'Files 7-9 must automatically feed in exact FIFO order as earlier jobs complete');

    console.log('PASS qa-preconvert-overflow-ui:', JSON.stringify({ wave1Count: wave1.length, wave2Count: wave2.length }));
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => {
  console.error('FAIL qa-preconvert-overflow-ui:', e);
  process.exit(1);
});
