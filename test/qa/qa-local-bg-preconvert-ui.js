'use strict';
// Verifies that adding local files with unsupported audio (E-AC-3 5.1) to
// Media queue or Media library immediately starts background ffmpeg conversion
// (prio: 1) without needing to load the file into a stream slot first, and
// subsequent slot playback uses the pre-converted copy instantly.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/local-bg-preconvert');
const PROFILE = path.join(OUT, 'profile');
const FIX_DIR = path.join(OUT, 'fixtures');

function makeEac3Mkv(filePath, freq) {
  cp.execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x180:rate=24',
    '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=2:sample_rate=48000`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'eac3', '-ac', '6', '-b:a', '384k',
    filePath
  ], { windowsHide: true });
}

(async () => {
  fs.mkdirSync(FIX_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const mkvQueue = path.join(FIX_DIR, 'Sample.Show.S01E01.EAC3.mkv');
  const mkvLib = path.join(FIX_DIR, 'Sample.Show.S01E02.EAC3.mkv');
  makeEac3Mkv(mkvQueue, 440);
  makeEac3Mkv(mkvLib, 520);
  const urlQueue = pathToFileURL(mkvQueue).href;
  const urlLib = pathToFileURL(mkvLib).href;

  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1706, height: 720 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForTimeout(350);

    // 1) Add E-AC-3 MKV #1 to Media queue ONLY (do NOT load into any slot).
    await page.evaluate((u) => {
      window.DeckPlayQueue.open();
      window.DeckPlayQueue.add(u, 'Sample Show S01E01 (E-AC-3)');
    }, urlQueue);

    // Wait for background conversion to finish in userData/playable without any slot loaded.
    await page.waitForFunction(() => {
      const jobs = window.__deck25?.playableBgJobs?.() || [];
      return jobs.some(j => /s01e01/i.test(j.key) && j.state === 'done' && j.pct === 100);
    }, { timeout: 30000 });

    const afterQueueAdd = await page.evaluate(() => ({
      jobs: window.__deck25.playableBgJobs(),
      hasSlot0: !!document.querySelector('#screen0 .nv-main'),
      status: document.getElementById('errorLine')?.textContent || ''
    }));
    assert.equal(afterQueueAdd.hasSlot0, false, 'Slot 1 must still be empty while background conversion ran');
    await page.screenshot({ path: path.join(OUT, '1-bg-ready-in-queue.png') });

    // 2) Add E-AC-3 MKV #2 to Media library ONLY (do NOT load into any slot).
    await page.evaluate((u) => {
      // Trigger through the real Media library add API (exposed via queue add / addMany).
      if (typeof window.__deck25?.preconvertLocal === 'function') {
        // Use the actual Media library add path via remote command handler or deckQueueAddItem.
        const btn = document.getElementById('queueOpenBtn');
        if (btn) btn.click();
      }
      window.deck && window.deck.sendDeckState; // no-op check
      // Dispatch via Deck's library add function through the drop/add path:
      if (typeof deckQueueAddItem === 'function') deckQueueAddItem(u, 'Sample Show S01E02 (E-AC-3)');
    }, urlLib);

    // Also test via real Media library add (ytQueue) if deckQueueAddItem is closure-scoped:
    // Drop/add via Media library's '+' or remote cmd 'queue-add' on main window.
    await app.evaluate(({ BrowserWindow }, u) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) win.webContents.send('deck-remote-cmd', { type: 'queue-add', url: u, title: 'Sample Show S01E02 (E-AC-3)' });
    }, urlLib);

    await page.waitForFunction(() => {
      const jobs = window.__deck25?.playableBgJobs?.() || [];
      return jobs.some(j => /s01e02/i.test(j.key) && j.state === 'done' && j.pct === 100);
    }, { timeout: 30000 });

    // 3) Now play MKV #1 from Media queue into Slot 1 -> must use cached copy immediately (fixed=true, bridge=false, no ffmpeg wait).
    await page.locator('.pq-play').first().click();
    await page.waitForFunction(() => {
      const info = window.__deck25?.plInfo?.(0);
      return info && info.fixed === true && info.w > 0;
    }, { timeout: 15000 });
    await page.waitForTimeout(300);

    const slotInfo = await page.evaluate(() => ({
      pl: window.__deck25.plInfo(0),
      hasFixChip: !!document.querySelector('#screen0 .pl-fix:not(.done)'),
      cacheFiles: fsListPlaceholder()
    })).catch(async () => ({
      pl: await page.evaluate(() => window.__deck25.plInfo(0)),
      hasFixChip: await page.evaluate(() => !!document.querySelector('#screen0 .pl-fix:not(.done)'))
    }));
    assert.equal(slotInfo.pl.fixed, true, 'Pre-converted MKV should play directly as fixed copy');
    assert.equal(slotInfo.pl.bridge, false, 'Pre-converted MKV should not need live ffmpeg audio bridge');
    assert.equal(slotInfo.hasFixChip, false, 'Pre-converted MKV should not show a running ffmpeg conversion chip');
    await page.screenshot({ path: path.join(OUT, '2-instant-slot-playback.png') });

    const playableFiles = fs.readdirSync(path.join(PROFILE, 'playable')).filter(f => f.endsWith('.mkv'));
    assert.ok(playableFiles.length >= 2, 'Expected >= 2 pre-converted .mkv files in userData/playable, got ' + playableFiles.length);
    assert.equal(errors.length, 0, 'Page errors: ' + errors.join('; '));
    console.log('PASS qa-local-bg-preconvert-ui: Media queue + Media library E-AC-3 MKVs converted in background (2 cached .mkv), instant playback fixed=true bridge=false, 0 errors');
  } finally {
    await app.close();
    fs.rmSync(PROFILE, { recursive: true, force: true });
    fs.rmSync(FIX_DIR, { recursive: true, force: true });
  }
})();
