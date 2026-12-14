'use strict';
// The popped-out chapter window renders taller chapter cards (larger preview
// + min-height) while the inline compact panel keeps its denser rows.
// Silent Electron only; uses the real local chapter fixture.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { pathToFileURL } = require('node:url'), { launch } = require('./lib/audit-app'), { resolveTvFixture } = require('./lib/tv-fixture');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/chapter-row-height');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || 'test/output/media-workflows/profile');
const media = pathToFileURL(resolveTvFixture(path.join(process.env.USERPROFILE, 'Downloads', 'SampleShow.S01E01.mkv'))).href;
const chapters = [0, 100, 200, 300, 400, 500, 600, 700].map((t, i) => ({ t, title: 'Chapter ' + (i + 1) + ' — fixture row' }));
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let child = null;
  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => { window.DeckStartup.all(); localStorage.removeItem('deck_chapter_position_v1'); localStorage.removeItem('deck_chapter_row_height_v1'); });
    await page.evaluate(url => window.__deck25.loadUrlSlot(url, 0), media);
    await page.waitForFunction(() => document.querySelector('.nv-main')?.readyState >= 2, null, { timeout: 30000 });
    await page.evaluate(rows => { document.querySelector('.nv-main').pause(); window.__deck25.chapterBrowserSetNative(0, rows); window.__deck25.chapterBrowserOpen(0); }, chapters);
    await page.waitForSelector('#chaptersModal .cp-row');

    await check('inline panel keeps its compact row height', async () => {
      await page.mouse.move(2, 2);
      const row = await page.locator('#chaptersModal .cp-row').first().boundingBox();
      const preview = await page.locator('#chaptersModal .cp-preview').first().boundingBox();
      console.log('INLINE row=' + row.height.toFixed(1) + ' preview=' + preview.width.toFixed(1));
      assert.ok(row.height < 70, 'inline rows must stay compact, got ' + row.height);
      assert.ok(preview.width < 90, 'inline preview stays 76px, got ' + preview.width);
      await page.screenshot({ path: path.join(OUT, 'inline-compact.png'), animations: 'disabled' });
    });

    await check('popped-out window raises card height and preview size', async () => {
      const opened = app.waitForEvent('window');
      await page.locator('#chaptersPopOut').click();
      child = await opened;
      child.on('pageerror', error => errors.push(error.stack || error.message));
      await child.waitForSelector('.cp-row');
      assert.equal(await child.locator('body').evaluate(el => el.classList.contains('chapter-window')), true);
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('chapters-window.html'));
        win.setBounds({ x: 40, y: 40, width: 1100, height: 720 });
      });
      await child.waitForTimeout(400);
      const row = await child.locator('.cp-row').first().boundingBox();
      const preview = await child.locator('.cp-preview').first().boundingBox();
      const style = await child.locator('.cp-row').first().evaluate(el => {
        const s = getComputedStyle(el);
        return { minHeight: s.minHeight, padding: s.padding, columns: s.gridTemplateColumns, align: s.alignItems };
      });
      console.log('WINDOW default row=' + row.height.toFixed(1) + ' preview=' + preview.width.toFixed(1) + ' ' + JSON.stringify(style));
      assert.ok(row.height >= 124, 'default window cards must be at least 124px tall, got ' + row.height);
      assert.ok(preview.width >= 184, 'default window preview must be at least 184px wide, got ' + preview.width);
      assert.equal(style.minHeight, '128px');
      assert.equal(style.align, 'center');
      assert.equal(await child.locator('#chapterRowHeight').inputValue(), '128');
      assert.equal((await child.locator('#chapterRowHeightValue').innerText()).trim(), '128 px');
      assert.ok(await child.locator('.cp-row').count() >= 6);
    });

    await check('row-height slider resizes live and persists', async () => {
      await child.locator('#chapterRowHeight').evaluate(el => { el.value = '200'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await child.waitForFunction(() => document.querySelector('#chapterRowHeightValue').textContent === '200 px');
      const tall = await child.locator('.cp-row').first().boundingBox();
      const tallPreview = await child.locator('.cp-preview').first().boundingBox();
      console.log('SLIDER 200 row=' + tall.height.toFixed(1) + ' preview=' + tallPreview.width.toFixed(1));
      assert.ok(tall.height >= 196, 'slider must raise cards, got ' + tall.height);
      assert.ok(tallPreview.width >= 310, 'preview follows the slider, got ' + tallPreview.width);
      assert.equal(await child.evaluate(() => localStorage.getItem('deck_chapter_row_height_v1')), '200');
      await child.reload();
      await child.waitForSelector('.cp-row');
      await child.waitForTimeout(300);
      const restored = await child.locator('.cp-row').first().boundingBox();
      console.log('RELOAD row=' + restored.height.toFixed(1));
      assert.ok(Math.abs(restored.height - tall.height) < 3, 'saved height must survive a reload, got ' + restored.height);
      assert.equal(await child.locator('#chapterRowHeight').inputValue(), '200');
      await child.mouse.move(2, 2);
      await child.screenshot({ path: path.join(OUT, 'window-wide.png'), animations: 'disabled' });
    });

    await check('no uncaught page errors', async () => assert.deepEqual(errors, []));
  } catch (error) {
    console.log('FAIL ' + error.message);
    if (child && !child.isClosed()) await child.screenshot({ path: path.join(OUT, 'failure-native.png') }).catch(() => {});
    throw error;
  } finally {
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ ok: checks.length === 4, checks, errors, at: new Date().toISOString() }, null, 2));
    console.log(checks.length + ' checks passed -> ' + path.join(OUT, 'verification.json'));
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
