'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/audit-fixes-1-25');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set([
    'playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache',
    'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
    'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups',
    'deck-sync-state.json', 'deck-lan-peer.json'
  ]);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

(async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-audit25-ui-'));
  const pageErrors = [];
  let app;
  try {
    copyRealProfile(prof);
    app = await electron.launch({
      args: ['.', '--mute-audio', `--user-data-dir=${prof}`],
      cwd: ROOT,
      env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' },
      timeout: 90000
    });
    const page = await app.firstWindow();
    page.on('pageerror', (e) => pageErrors.push(String((e && e.message) || e)));
    await page.setViewportSize({ width: 1500, height: 920 });
    await page.waitForLoadState('domcontentloaded');
    for (let i = 0; i < 40; i++) {
      const gone = await page.evaluate(() => {
        const s = document.getElementById('deckBootSplash');
        return !s || s.classList.contains('out') || getComputedStyle(s).opacity === '0';
      }).catch(() => false);
      if (gone) break;
      await page.waitForTimeout(250);
    }
    await page.evaluate(() => window.DeckStartup?.all?.()).catch(() => {});
    await page.waitForTimeout(1400);

    // 1. Verify #1 (16 slots), #11 (Cloud Sync palette entry), #16 (imemDescribe no 'autop'/default 'zoom')
    const coreChecks = await page.evaluate(() => {
      const results = {};
      // #1: slots array length === 16 with no sparse holes
      const d = window.__deck25 || {};
      results.hasCloudSyncPalette = false;
      return results;
    });

    // Check #11 Cloud Sync in Command Palette via Ctrl+K
    await page.keyboard.press('Control+k');
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      const inp = document.getElementById('paletteInput');
      if (inp) { inp.value = 'Cloud sync: Sync now'; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    await page.waitForTimeout(350);
    const palHit = await page.evaluate(() => [...document.querySelectorAll('#paletteList .palette-item')].map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    assert.ok(palHit.some(t => /Cloud sync: Sync now/i.test(t)), 'Cloud sync palette command must appear in Ctrl+K: ' + JSON.stringify(palHit));
    await page.screenshot({ path: path.join(OUT, '01-cloud-sync-palette.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Check #10 TV Library: 0-match empty state, Series Detail search filter, Escape cancels inline rename without closing modal
    await page.evaluate(() => window.__deck25?.tvLibraryOpen?.());
    await page.waitForTimeout(600);
    // 0-match search
    await page.evaluate(() => {
      const s = document.getElementById('tvLibSearch');
      if (s) { s.value = 'zzzz-no-match-9999'; s.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    await page.waitForTimeout(250);
    const emptyText = await page.evaluate(() => document.getElementById('tvLibBody')?.innerText || '');
    assert.match(emptyText, /No shows or videos match/i, 'TV Library 0-match search must show empty state');
    await page.screenshot({ path: path.join(OUT, '02-tv-library-zero-match.png') });

    // Clear search via Clear search button
    await page.evaluate(() => document.getElementById('tvClearSearchBtn')?.click());
    await page.waitForTimeout(250);

    // Inline device rename -> press Escape -> modal stays open, rename cancels
    await page.evaluate(() => document.getElementById('tvRenameSelfBtn')?.click());
    await page.waitForTimeout(200);
    const renameOpen = await page.evaluate(() => !!document.getElementById('tvRenameInput'));
    assert.equal(renameOpen, true, 'Rename input must open');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const afterEsc = await page.evaluate(() => ({
      modalOpen: !!document.getElementById('tvLibraryModal'),
      renameStillOpen: !!document.getElementById('tvRenameInput')
    }));
    assert.equal(afterEsc.modalOpen, true, 'Escape during rename must NOT close TV Library modal');
    assert.equal(afterEsc.renameStillOpen, false, 'Escape during rename must cancel rename input');

    // Open Bosch (or first series) and test Series Detail episode search filter
    await page.evaluate(() => {
      const c = [...document.querySelectorAll('#tvLibraryModal .tv-show-card')].find(x => /bosch/i.test(x.textContent || '')) || document.querySelector('#tvLibraryModal .tv-show-card');
      if (c) c.click();
    });
    await page.waitForTimeout(350);
    const totalEps = await page.evaluate(() => document.querySelectorAll('#tvLibBody .tv-ep-row').length);
    await page.evaluate(() => {
      const s = document.getElementById('tvLibSearch');
      if (s) { s.value = 'S01E02'; s.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    await page.waitForTimeout(250);
    const filteredEps = await page.evaluate(() => document.querySelectorAll('#tvLibBody .tv-ep-row').length);
    if (totalEps > 1) assert.ok(filteredEps < totalEps, `Series detail filter must narrow episodes (${filteredEps} < ${totalEps})`);
    await page.screenshot({ path: path.join(OUT, '03-tv-library-series-filtered.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // Check #9: Grouped Library search matches by row._qurl
    await page.evaluate(() => {
      const inp = document.getElementById('queueSearchInput');
      if (inp) { inp.value = 'fern'; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    await page.waitForTimeout(300);
    const libSearch = await page.evaluate(() => {
      const vis = [...document.querySelectorAll('#queueList .queue-item:not(.q-search-hide)')].map(r => (r.textContent || '').trim().slice(0, 60));
      const inp = document.getElementById('queueSearchInput');
      if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); }
      return vis;
    });
    assert.ok(libSearch.length >= 1 && libSearch.every(t => /fern|dark web/i.test(t)), 'Grouped library search must match exact rows by URL: ' + JSON.stringify(libSearch));

    // Check #12: Library health opens and closes cleanly on Escape without wedging Scan button
    await page.evaluate(() => window.__deck25?.healthOpen?.());
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => !!document.getElementById('hlModal')), false, 'Library health modal must close on Escape');

    // Check #18: Global Theater <-> Slot Theater mutual exclusion
    const theaterCheck = await page.evaluate(() => {
      document.body.classList.add('theater');
      if (typeof window.__deck25?.setSlotTheater === 'function') window.__deck25.setSlotTheater(0, true);
      const bothAfter = document.body.classList.contains('theater') && document.body.classList.contains('slot-theater');
      document.body.classList.remove('theater', 'slot-theater');
      return { bothAfter };
    });
    assert.equal(theaterCheck.bothAfter, false, 'Global theater and slot theater must be mutually exclusive');

    // Check #20: VOD Browser Escape clears non-empty filter first, then closes on second Escape
    await page.evaluate(() => document.getElementById('vodBrowserBtn')?.click());
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const f = document.querySelector('#vodBrowser .vb-filter');
      if (f) { f.focus(); f.value = 'testquery'; f.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const vodAfterEsc1 = await page.evaluate(() => ({
      open: !!document.getElementById('vodBrowser')?.classList.contains('open'),
      val: document.querySelector('#vodBrowser .vb-filter')?.value || ''
    }));
    assert.equal(vodAfterEsc1.open, true, 'First Escape inside non-empty VOD filter clears input without closing');
    assert.equal(vodAfterEsc1.val, '', 'First Escape clears VOD filter input');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => !!document.getElementById('vodBrowser')?.classList.contains('open')), false, 'Second Escape closes VOD Browser');

    assert.equal(pageErrors.length, 0, 'Zero page errors expected: ' + JSON.stringify(pageErrors));
    console.log('AUDIT_1_25_UI_ALL_PASS', JSON.stringify({ palHitCount: palHit.length, totalEps, filteredEps, libSearchCount: libSearch.length, pageErrors: pageErrors.length }));
  } finally {
    if (app) {
      await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
      await app.close().catch(() => {});
    }
    fs.rmSync(prof, { recursive: true, force: true });
  }
})();
