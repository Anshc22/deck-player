'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'test', 'output', 'library-sort');
fs.mkdirSync(OUT_DIR, { recursive: true });

function copyProfile(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  const skip = new Set([
    'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'GrShaderCache',
    'Service Worker', 'blob_storage', 'Session Storage', 'Crashpad',
    'deck-sync-state.json', 'deck-sync-state.json.bak', 'deck-sync-secrets.bin'
  ]);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip.has(ent.name) || ent.name.startsWith('deck-sync')) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    try {
      if (ent.isDirectory()) copyProfile(s, d);
      else fs.copyFileSync(s, d);
    } catch (_) {}
  }
}

(async () => {
  process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC = '1';
  const realProfile = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Deck');
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lib-sort-'));
  if (fs.existsSync(realProfile)) copyProfile(realProfile, tmpProfile);

  const { app, page, errors } = await launch({ profile: tmpProfile });
  try {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.evaluate(() => window.DeckStartup && window.DeckStartup.all && window.DeckStartup.all());
    await page.waitForSelector('#queuePanel', { timeout: 25000 });
    await page.waitForTimeout(1800);

    // Ensure Library panel is open and grouped by Platform -> Channel
    await page.evaluate(() => {
      const p = document.getElementById('queuePanel');
      if (p && p.classList.contains('collapsed')) {
        document.getElementById('queueToggleBtn')?.click();
      }
      if (window.__deck25?.listGroupMode) window.__deck25.listGroupMode('queue', 'platform');
    });
    await page.waitForTimeout(800);

    const sortInfo = await page.evaluate(() => {
      const bar = document.getElementById('queueSortBar');
      const sel = document.getElementById('queueInlineSort');
      const popSel = document.querySelector('.queue-tools-pop .lg-sort');
      const rect = bar ? bar.getBoundingClientRect() : null;
      return {
        hasBar: !!bar,
        visible: !!(rect && rect.width > 50 && rect.height > 15),
        options: sel ? Array.from(sel.options).map(o => [o.value, o.textContent]) : [],
        popOptions: popSel ? Array.from(popSel.options).map(o => [o.value, o.textContent]) : [],
        itemCount: document.querySelectorAll('#queueList > .queue-item').length
      };
    });
    console.log('SORT_INFO:', JSON.stringify(sortInfo));
    assert.equal(sortInfo.hasBar, true, 'Inline sort bar must exist');
    assert.equal(sortInfo.visible, true, 'Inline sort bar must be visible');
    assert.equal(sortInfo.options.length, 7, 'Inline sort must have 7 options');
    assert.equal(sortInfo.popOptions.length, 7, 'Popover sort must have 7 options');

    const readOrder = async () => page.evaluate(() => {
      const list = document.getElementById('queueList');
      const chans = Array.from(list.querySelectorAll(':scope > .lg-head.lg-chan'))
        .sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0))
        .map(h => h.querySelector('.lg-name')?.textContent?.trim() || '');
      const items = Array.from(list.querySelectorAll(':scope > .queue-item'))
        .sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0))
        .map(el => el.querySelector('.q-label')?.textContent?.trim() || '');
      return {
        sortVal: document.getElementById('queueInlineSort')?.value,
        popVal: document.querySelector('.queue-tools-pop .lg-sort')?.value,
        chans,
        firstItems: items.slice(0, 5)
      };
    });

    const shotPanel = async (name) => {
      await page.locator('#queuePanel').screenshot({ path: path.join(OUT_DIR, name), animations: 'disabled' });
    };

    // 1. Alpha A -> Z
    await page.selectOption('#queueInlineSort', 'alpha');
    await page.waitForTimeout(500);
    const alphaRes = await readOrder();
    console.log('ALPHA:', JSON.stringify(alphaRes));
    assert.equal(alphaRes.sortVal, 'alpha');
    assert.equal(alphaRes.popVal, 'alpha');
    const alphaSorted = alphaRes.chans.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
    assert.deepEqual(alphaRes.chans, alphaSorted, 'Channel groups must be sorted A -> Z');
    await shotPanel('01-library-sort-alpha-az.png');

    // 2. Alpha Z -> A
    await page.selectOption('#queueInlineSort', 'alpha-desc');
    await page.waitForTimeout(500);
    const alphaDescRes = await readOrder();
    console.log('ALPHA_DESC:', JSON.stringify(alphaDescRes));
    const alphaDescSorted = alphaRes.chans.slice().sort((a, b) => b.localeCompare(a, undefined, { sensitivity: 'base', numeric: true }));
    assert.deepEqual(alphaDescRes.chans, alphaDescSorted, 'Channel groups must be sorted Z -> A');

    // 3. Newest added vs Earliest added
    await page.selectOption('#queueInlineSort', 'added-newest');
    await page.waitForTimeout(500);
    const addedNewRes = await readOrder();
    console.log('ADDED_NEWEST:', JSON.stringify(addedNewRes));
    await shotPanel('02-library-sort-newest-added.png');

    await page.selectOption('#queueInlineSort', 'added-oldest');
    await page.waitForTimeout(500);
    const addedOldRes = await readOrder();
    console.log('ADDED_OLDEST:', JSON.stringify(addedOldRes));
    await shotPanel('03-library-sort-earliest-added.png');

    if (addedNewRes.chans.length >= 2) {
      assert.notDeepEqual(addedNewRes.chans, addedOldRes.chans, 'Newest added and Earliest added must reverse group order');
    }

    // 3b. Windowed-list regression check: expand a multi-item group after sorting, then switch sorts again
    const multiChanKey = await page.evaluate(() => {
      const heads = Array.from(document.querySelectorAll('#queueList > .lg-head.lg-chan'));
      const multi = heads.find(h => (+h.querySelector('.lg-count')?.textContent || 0) >= 3);
      return multi ? { key: multi.dataset.lgKey, name: multi.querySelector('.lg-name')?.textContent?.trim(), totalHeads: document.querySelectorAll('#queueList > .lg-head').length } : null;
    });
    if (multiChanKey) {
      await page.selectOption('#queueInlineSort', 'alpha');
      await page.waitForTimeout(400);
      await page.locator('#queueList > .lg-head.lg-chan[data-lg-key="' + multiChanKey.key.replace(/"/g, '\\"') + '"]').click();
      await page.waitForTimeout(500);
      const afterExpandAlpha = await page.evaluate((k) => {
        const list = document.getElementById('queueList');
        const domHeads = list.querySelectorAll(':scope > .lg-head').length;
        const rows = Array.from(list.querySelectorAll(':scope > .queue-item:not(.lg-hidden)'))
          .filter(el => el.dataset.lgParent === k)
          .sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0))
          .map(el => el.querySelector('.q-label')?.textContent?.trim() || '');
        const chans = Array.from(list.querySelectorAll(':scope > .lg-head.lg-chan'))
          .sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0))
          .map(h => h.querySelector('.lg-name')?.textContent?.trim() || '');
        return { domHeads, rows, chans };
      }, multiChanKey.key);
      console.log('EXPAND_ALPHA:', JSON.stringify({ name: multiChanKey.name, domHeads: afterExpandAlpha.domHeads, rowCount: afterExpandAlpha.rows.length, first3: afterExpandAlpha.rows.slice(0, 3) }));
      assert.equal(afterExpandAlpha.domHeads, multiChanKey.totalHeads, 'No duplicate/stale headers after sort + expand');
      assert.ok(afterExpandAlpha.rows.length >= 3, 'Expanded group must show its items');
      const rowsAlphaSorted = afterExpandAlpha.rows.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
      assert.deepEqual(afterExpandAlpha.rows, rowsAlphaSorted, 'Items inside expanded group must be sorted A -> Z');
      await shotPanel('04-library-sort-expanded-group-alpha.png');

      // Switch to added-oldest while group is expanded and verify no duplicate headers
      await page.selectOption('#queueInlineSort', 'added-oldest');
      await page.waitForTimeout(500);
      const afterSortWhileExpanded = await page.evaluate(() => document.querySelectorAll('#queueList > .lg-head').length);
      assert.equal(afterSortWhileExpanded, multiChanKey.totalHeads, 'No duplicate/stale headers when re-sorting while expanded');
    }

    // 3c. Hover preview pane sorting check on YouTube platform header
    await page.selectOption('#queueInlineSort', 'added-newest');
    await page.waitForTimeout(450);
    const ytHead = page.locator('#queueList > .lg-head[data-lg-key="plat:youtube"]');
    if (await ytHead.count()) {
      await ytHead.hover();
      await page.waitForSelector('#deckFloatTip.show.section-preview .section-preview-row', { timeout: 8000 });
      await page.waitForTimeout(500);
      const prevNewest = await page.evaluate(() => {
        const list = document.querySelector('#deckFloatTip .section-preview-items');
        const rows = list ? (window.DeckWindowedList ? window.DeckWindowedList.children(list) : Array.from(list.children)).filter(el => el.matches?.('.section-preview-row')) : [];
        return rows.map(r => r.querySelector('.section-preview-play')?.textContent?.trim() || '');
      });
      console.log('PREVIEW_NEWEST_TOP3:', JSON.stringify(prevNewest.slice(0, 3)), 'BOT1:', JSON.stringify(prevNewest.slice(-1)));
      assert.ok(prevNewest.length >= 2, 'Preview pane must list YouTube items');
      await page.locator('#deckFloatTip').screenshot({ path: path.join(OUT_DIR, '05-preview-pane-sorted-newest-added.png'), animations: 'disabled' });

      // Pin preview pane, switch sort to alpha, and verify live re-sort of preview pane items
      await page.locator('#deckFloatTip .deck-tip-pin').click().catch(() => {});
      await page.selectOption('#queueInlineSort', 'alpha');
      await page.waitForTimeout(500);
      // Re-hover if pin button wasn't present
      if (!(await page.locator('#deckFloatTip.show.section-preview').count())) {
        await ytHead.hover();
        await page.waitForSelector('#deckFloatTip.show.section-preview .section-preview-row', { timeout: 8000 });
        await page.waitForTimeout(400);
      }
      const prevAlpha = await page.evaluate(() => {
        const list = document.querySelector('#deckFloatTip .section-preview-items');
        const rows = list ? (window.DeckWindowedList ? window.DeckWindowedList.children(list) : Array.from(list.children)).filter(el => el.matches?.('.section-preview-row')) : [];
        return rows.map(r => r.querySelector('.section-preview-play')?.textContent?.trim() || '');
      });
      console.log('PREVIEW_ALPHA_TOP3:', JSON.stringify(prevAlpha.slice(0, 3)));
      const expectedAlpha = prevAlpha.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
      assert.deepEqual(prevAlpha, expectedAlpha, 'Preview pane items must be sorted A -> Z');

      // Switch to added-oldest and verify order reverses relative to added-newest
      await page.selectOption('#queueInlineSort', 'added-oldest');
      await page.waitForTimeout(500);
      const prevOldest = await page.evaluate(() => {
        const list = document.querySelector('#deckFloatTip .section-preview-items');
        const rows = list ? (window.DeckWindowedList ? window.DeckWindowedList.children(list) : Array.from(list.children)).filter(el => el.matches?.('.section-preview-row')) : [];
        return rows.map(r => r.querySelector('.section-preview-play')?.textContent?.trim() || '');
      });
      console.log('PREVIEW_OLDEST_TOP3:', JSON.stringify(prevOldest.slice(0, 3)));
      assert.notEqual(prevNewest[0], prevOldest[0], 'Newest added and Earliest added must put different items at top of preview pane');
      assert.equal(prevNewest[0], prevOldest[prevOldest.length - 1], 'Top of Newest added should be bottom of Earliest added in preview pane');
    }

    // 4. Reload persistence check
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 25000 });
    await page.waitForTimeout(1500);
    const afterReload = await page.evaluate(() => ({
      inlineVal: document.getElementById('queueInlineSort')?.value,
      popVal: document.querySelector('.queue-tools-pop .lg-sort')?.value
    }));
    console.log('AFTER_RELOAD:', JSON.stringify(afterReload));
    assert.equal(afterReload.inlineVal, 'added-oldest', 'Inline sort must persist after hard reload');
    assert.equal(afterReload.popVal, 'added-oldest', 'Popover sort must persist after hard reload');

    assert.deepEqual(errors, [], 'Zero page errors expected');
    console.log('LIBRARY_SORT_UI_PASS');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('LIBRARY_SORT_UI_FAIL:', e);
  process.exitCode = 1;
});
