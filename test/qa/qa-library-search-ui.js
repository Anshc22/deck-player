'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/library-search');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return false;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try {
      fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true });
    } catch (_) {}
  }
  return true;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lib-search-'));
  const hasReal = copyRealProfile(profile);
  const app = await _electron.launch({
    args: [ROOT, '--user-data-dir=' + profile],
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' },
    timeout: 120000
  });
  const errs = [];
  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => errs.push(e.message));
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 120000 });
    await sleep(1200);

    // Ensure Library panel is open
    await page.evaluate(() => {
      const panel = document.getElementById('queuePanel');
      if (panel && (panel.offsetParent === null || getComputedStyle(panel).display === 'none')) {
        const btn = document.getElementById('queueToggle') || document.querySelector('[data-panel-toggle="queue"], [title*="Library"]');
        if (btn) btn.click();
      }
      // If clean profile (no real profile), seed a few items
      if (!document.querySelectorAll('#queueList > .queue-item').length && typeof ytQueue !== 'undefined') {
        ytQueue.push(
          { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', label: 'Rick Astley — Never Gonna Give You Up' },
          { url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk', label: 'Lofi Girl — beats to relax/study to' },
          { url: 'https://www.twitch.tv/shroud', label: 'Shroud Gaming Stream' }
        );
        if (typeof renderQueue === 'function') renderQueue();
      }
    });
    await sleep(800);

    const panel = page.locator('#queuePanel');
    const search = page.locator('#queueSearch');
    await search.waitFor({ state: 'visible', timeout: 10000 });

    const before = await page.evaluate(() => ({
      total: document.querySelectorAll('#queueList > .queue-item').length,
      groups: document.querySelectorAll('#queueList > .lg-head').length,
      placeholder: document.getElementById('queueSearch')?.placeholder || ''
    }));
    await panel.screenshot({ path: path.join(OUT, '01-library-search-default.png'), animations: 'disabled' });

    // Pick a real term from an existing group or item
    const term = await page.evaluate(() => {
      const head = Array.from(document.querySelectorAll('#queueList > .lg-head .lg-name'))
        .map(el => (el.textContent || '').trim())
        .find(t => t && !/videos|not sorted/i.test(t) && t.length >= 4);
      if (head) return head.split(/\s+/)[0];
      const lbl = document.querySelector('#queueList > .queue-item .q-label')?.textContent || '';
      const word = lbl.replace(/^\d+\.\s*/, '').split(/\s+/).find(w => w.length >= 4);
      return word || 'video';
    });

    await search.fill(term);
    await sleep(300);

    const filtered = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#queueList > .queue-item'));
      const visRows = rows.filter(r => getComputedStyle(r).display !== 'none');
      const visGroups = Array.from(document.querySelectorAll('#queueList > .lg-head')).filter(h => getComputedStyle(h).display !== 'none');
      return {
        total: rows.length,
        visibleRows: visRows.length,
        visibleGroups: visGroups.length,
        countText: document.getElementById('queueSearchCount')?.textContent || '',
        clearVisible: !document.getElementById('queueSearchClear')?.hidden,
        activeClass: document.getElementById('queueList')?.classList.contains('q-search-active')
      };
    });
    await panel.screenshot({ path: path.join(OUT, '02-library-search-filtered.png'), animations: 'disabled' });

    assert.ok(filtered.activeClass, 'Expected .q-search-active on #queueList');
    assert.ok(filtered.visibleRows > 0 && filtered.visibleRows <= filtered.total, `Expected filtered rows >0 and <=total, got ${JSON.stringify(filtered)}`);
    assert.equal(filtered.clearVisible, true, 'Expected clear button visible while searching');

    // No-match state + Clear search button
    await search.fill('zzzznomatch99999');
    await sleep(250);
    const noMatch = await page.evaluate(() => ({
      emptyVisible: !!document.querySelector('#queueList > .q-search-empty'),
      countText: document.getElementById('queueSearchCount')?.textContent || '',
      visibleRows: Array.from(document.querySelectorAll('#queueList > .queue-item')).filter(r => getComputedStyle(r).display !== 'none').length
    }));
    assert.equal(noMatch.emptyVisible, true, 'Expected .q-search-empty when 0 items match');
    assert.equal(noMatch.visibleRows, 0, 'Expected 0 visible rows on no-match');

    await page.click('#queueList > .q-search-empty button');
    await sleep(250);
    const restored = await page.evaluate(() => ({
      val: document.getElementById('queueSearch')?.value || '',
      activeClass: document.getElementById('queueList')?.classList.contains('q-search-active'),
      countHidden: !!document.getElementById('queueSearchCount')?.hidden
    }));
    assert.equal(restored.val, '');
    assert.equal(restored.activeClass, false);
    assert.equal(restored.countHidden, true);

    // Stability check across DeckWindowedList + 5s lgCancelRecovery tick:
    // collapsed groups must NOT vanish after search clear + re-windowing + recovery tick.
    await sleep(6500);
    const afterTick = await page.evaluate(() => {
      const list = document.getElementById('queueList');
      const heads = Array.from(document.querySelectorAll('#queueList > .lg-head'));
      const visHeads = heads.filter(h => getComputedStyle(h).display !== 'none');
      return {
        windowed: list?.dataset.windowed || '',
        totalGroups: heads.length,
        visibleGroups: visHeads.length
      };
    });
    await panel.screenshot({ path: path.join(OUT, '03-library-after-recovery-tick.png'), animations: 'disabled' });
    if (before.groups > 0) {
      assert.ok(afterTick.totalGroups >= before.groups, `Expected at least ${before.groups} groups after 5s recovery tick, got ${JSON.stringify(afterTick)}`);
      assert.equal(afterTick.visibleGroups, afterTick.totalGroups, `Expected every group to remain visible after 5s recovery tick while windowed, got ${JSON.stringify(afterTick)}`);
    }

    // Hard reload check
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 120000 });
    await sleep(800);
    const afterReload = await page.evaluate(() => !!document.getElementById('queueSearch'));
    assert.equal(afterReload, true, 'Expected #queueSearch present after hard reload');
    assert.equal(errs.length, 0, 'Expected 0 page errors, got: ' + errs.join('; '));

    console.log('PASS qa-library-search-ui:', JSON.stringify({ hasReal, term, before, filtered, noMatch, restored, afterTick }));
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => {
  console.error('FAIL qa-library-search-ui:', e);
  process.exit(1);
});
