'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test', 'output', 'focus-and-input-border');
const LIVE_PROFILE = path.join(process.env.APPDATA || '', 'Deck');

function copyRealProfile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-prof-focus-'));
  const skip = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'Service Worker', 'blob_storage', 'Crashpad', 'IndexedDB']);
  if (fs.existsSync(LIVE_PROFILE)) {
    for (const ent of fs.readdirSync(LIVE_PROFILE, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      try { fs.cpSync(path.join(LIVE_PROFILE, ent.name), path.join(dir, ent.name), { recursive: true, force: true }); } catch (_) {}
    }
  }
  return dir;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = copyRealProfile();
  const errors = [];
  const app = await electron.launch({
    args: [ROOT, `--user-data-dir=${profile}`, '--mute-audio'],
    env: { ...process.env, DECK_SILENT_QA: '1' }
  });
  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => errors.push(String(e && e.message || e)));
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
    await page.setViewportSize({ width: 1600, height: 1000 });

    // 1. Open More menu via click -> #moreSearch must NOT be auto-focused
    await page.locator('#moreBtn').click();
    await page.waitForSelector('#moreMenu.open #moreSearch', { timeout: 10000 });
    await page.waitForTimeout(200);
    const moreOpen = await page.evaluate(() => ({
      activeId: document.activeElement?.id || '',
      searchFocused: document.activeElement?.id === 'moreSearch'
    }));
    console.log('MORE_OPEN', JSON.stringify(moreOpen));
    assert.equal(moreOpen.searchFocused, false, 'Opening More menu must not auto-focus #moreSearch');

    // 2. Click #moreSearch -> must have ZERO outline / double border
    await page.locator('#moreSearch').click();
    await page.waitForTimeout(100);
    const searchBoxStyle = await page.evaluate(() => {
      const el = document.getElementById('moreSearch');
      const cs = getComputedStyle(el);
      return {
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
        borderWidth: cs.borderTopWidth
      };
    });
    console.log('MORE_SEARCH_STYLE', JSON.stringify(searchBoxStyle));
    assert.equal(searchBoxStyle.outlineStyle, 'none', '#moreSearch must not have a second outline border');
    await page.locator('#moreMenu .more-search-row').screenshot({ path: path.join(OUT, '02-more-search-single-border.png') });
    await page.locator('#moreBtn').click();
    await page.waitForTimeout(150);

    // 3. Open History & stats -> top-left Period select must NOT be focused, and NO tooltip may pop up
    await page.evaluate(() => window.__deck25.historyStatsOpen());
    await page.waitForSelector('#fxModal.open select', { timeout: 15000 });
    await page.waitForTimeout(250);
    const histState = await page.evaluate(() => {
      const ae = document.activeElement;
      const tip = document.getElementById('deckFloatTip');
      return {
        activeTag: ae?.tagName || '',
        activeRole: ae?.getAttribute?.('role') || '',
        isInputOrSelect: !!(ae && ae.matches && ae.matches('input,select,textarea')),
        tipShown: !!(tip && tip.classList.contains('show')),
        modalOutline: ae ? getComputedStyle(ae).outlineStyle : ''
      };
    });
    console.log('HIST_OPEN', JSON.stringify(histState));
    assert.equal(histState.isInputOrSelect, false, 'Opening History & stats must not auto-focus a select/input');
    assert.equal(histState.tipShown, false, 'Opening History & stats must not pop up a tooltip');
    await page.locator('#fxModal.open > .modal').screenshot({ path: path.join(OUT, '01-history-stats-no-autofocus.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // 4. Verify Library search & URL input also have ZERO outline double border when focused
    await page.locator('#urlInput').focus();
    const urlStyle = await page.evaluate(() => {
      const cs = getComputedStyle(document.getElementById('urlInput'));
      return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
    });
    assert.equal(urlStyle.outlineStyle, 'none', '#urlInput must not have an outline double border');

    // 5. Hard reload check
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
    assert.deepEqual(errors, [], 'Zero renderer errors');
    console.log('PASS qa-focus-and-input-border-ui (0 errors)');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
