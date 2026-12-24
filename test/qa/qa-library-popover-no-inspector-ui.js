'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test', 'output', 'library-popover-no-inspector');
const LIVE_PROFILE = path.join(process.env.APPDATA || '', 'Deck');

function copyRealProfile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-prof-noinsp-'));
  const skip = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'Service Worker', 'blob_storage', 'Crashpad', 'IndexedDB']);
  if (fs.existsSync(LIVE_PROFILE)) {
    for (const ent of fs.readdirSync(LIVE_PROFILE, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      try {
        fs.cpSync(path.join(LIVE_PROFILE, ent.name), path.join(dir, ent.name), { recursive: true, force: true });
      } catch (_) {}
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

    // Ensure Library panel is open and grouped by platform so YouTube group header is present
    await page.evaluate(() => {
      if (document.body.classList.contains('queue-hidden')) document.getElementById('queueToggleBtn')?.click();
      window.__deck25?.listGroupMode?.('queue', 'platform');
    });
    const head = page.locator('#queueList > .lg-head.lg-plat').filter({ hasText: 'YouTube' }).first();
    await head.waitFor({ state: 'visible', timeout: 15000 });
    await head.hover();
    const tip = page.locator('#deckFloatTip.show.section-preview');
    await tip.waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#deckFloatTip .deck-tip-pin').click();
    await page.waitForTimeout(250);

    // 1. Verify Inspector is completely gone
    const noInsp = await page.evaluate(() => ({
      hasGlobal: typeof window.DeckInspector !== 'undefined',
      hasNode: !!document.getElementById('deckInspector'),
      hasOpenBtn: !!document.querySelector('#deckFloatTip .di-open-inspector'),
      hasOpenText: (document.getElementById('deckFloatTip')?.innerText || '').includes('Open inspector')
    }));
    assert.deepEqual(noInsp, { hasGlobal: false, hasNode: false, hasOpenBtn: false, hasOpenText: false });

    await tip.screenshot({ path: path.join(OUT, '01-popover-default.png') });

    // 2. Toggle Select members ON, click All, verify layout & removed buttons
    await page.locator('#deckFloatTip .di-preview-select').click();
    await page.locator('#deckFloatTip [data-preview-action="all"]').click();
    await page.waitForTimeout(250);

    const bulk = await page.evaluate(() => {
      const t = document.getElementById('deckFloatTip');
      const tr = t.getBoundingClientRect();
      const topRow = t.querySelector('.di-preview-top');
      const actRow = t.querySelector('.di-preview-actions');
      const topBtns = [...topRow.querySelectorAll('button, .di-preview-count')].map(el => {
        const r = el.getBoundingClientRect();
        return {
          text: (el.textContent || '').trim(),
          compact: el.classList.contains('dk-compact-action'),
          fontSize: getComputedStyle(el).fontSize,
          top: Math.round(r.top),
          midY: Math.round(r.top + r.height / 2),
          left: Math.round(r.left),
          right: Math.round(r.right),
          height: Math.round(r.height)
        };
      });
      const actBtns = [...actRow.querySelectorAll('button')].filter(b => !b.hidden).map(el => {
        const r = el.getBoundingClientRect();
        return {
          action: el.dataset.previewAction,
          text: (el.textContent || '').trim(),
          compact: el.classList.contains('dk-compact-action'),
          fontSize: getComputedStyle(el).fontSize,
          top: Math.round(r.top),
          midY: Math.round(r.top + r.height / 2),
          left: Math.round(r.left),
          right: Math.round(r.right),
          height: Math.round(r.height)
        };
      });
      const innerRight = Math.round(tr.right - parseFloat(getComputedStyle(t).paddingRight || '0'));
      return {
        tipWidth: Math.round(tr.width),
        tipRight: Math.round(tr.right),
        innerRight,
        hasExport: !!t.querySelector('[data-preview-action="export"]'),
        hasCategory: !!t.querySelector('[data-preview-action="category"]'),
        hasOpenInspector: !!t.querySelector('.di-open-inspector'),
        topBtns,
        actBtns,
        topFits: topBtns.every(b => b.right <= innerRight + 1),
        actFits: actBtns.every(b => b.right <= innerRight + 1),
        topSingleRow: (Math.max(...topBtns.map(b => b.midY)) - Math.min(...topBtns.map(b => b.midY))) <= 2,
        actSingleRow: (Math.max(...actBtns.map(b => b.midY)) - Math.min(...actBtns.map(b => b.midY))) <= 2
      };
    });
    console.log('BULK_LAYOUT', JSON.stringify(bulk));
    assert.equal(bulk.hasExport, false, 'Export JSON must be removed');
    assert.equal(bulk.hasCategory, false, 'Categorize must be removed');
    assert.equal(bulk.hasOpenInspector, false, 'Open inspector must be removed');
    assert.deepEqual(bulk.actBtns.map(b => b.action), ['queue', 'playlist', 'remove']);
    assert.equal(bulk.topBtns.every(b => !b.compact), true, 'Top buttons must keep readable text (no trash icon on Clear)');
    assert.equal(bulk.actBtns.every(b => !b.compact), true, 'Action buttons must keep readable text');
    assert.equal(bulk.topFits, true, 'Top row must fit inside popover');
    assert.equal(bulk.actFits, true, 'Action row must fit inside popover');
    assert.equal(bulk.topSingleRow, true, 'Top row must stay on one single line');
    assert.equal(bulk.actSingleRow, true, 'Action row must stay on one single line');

    await tip.screenshot({ path: path.join(OUT, '02-popover-bulk-selected.png') });

    // 3. Click Queue action and verify it runs in-place without opening any inspector
    await page.locator('#deckFloatTip [data-preview-action="queue"]').click();
    await page.waitForTimeout(250);
    const afterQueue = await page.evaluate(() => ({
      hasInspector: !!document.getElementById('deckInspector'),
      tipStillOpen: !!document.querySelector('#deckFloatTip.show.section-preview')
    }));
    assert.deepEqual(afterQueue, { hasInspector: false, tipStillOpen: true });

    // 4. Hard reload check
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
    const afterReload = await page.evaluate(() => ({
      hasGlobal: typeof window.DeckInspector !== 'undefined',
      hasNode: !!document.getElementById('deckInspector')
    }));
    assert.deepEqual(afterReload, { hasGlobal: false, hasNode: false });
    assert.deepEqual(errors, [], 'Zero renderer errors');
    console.log('PASS qa-library-popover-no-inspector-ui (0 errors)');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
