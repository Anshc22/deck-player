'use strict';
// Verifies equal default slot sizing across Grid, Stack, and Sidebar,
// plus individual drag-handle resizing that persists across reloads and resets via Reset.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/layout-slot-sizes');
const PROFILE = path.join(OUT, 'profile');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1706, height: 720 });
    await page.evaluate(() => { localStorage.setItem('deck_chat_visible', '0'); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => !!window.__deck25, null, { timeout: 60000 });

    const setLayout = async (n, arr) => {
      await page.evaluate(() => { if (!document.querySelector('.slot-popup')) document.getElementById('layoutToggle').click(); });
      await page.waitForSelector('.slot-popup button[data-n="' + n + '"]', { timeout: 5000 });
      await page.locator('.slot-popup button[data-n="' + n + '"]').click();
      await page.waitForTimeout(100);
      await page.evaluate(() => { if (!document.querySelector('.slot-popup')) document.getElementById('layoutToggle').click(); });
      await page.waitForSelector('.slot-popup button[data-arr="' + arr + '"]', { timeout: 5000 });
      await page.locator('.slot-popup button[data-arr="' + arr + '"]').click();
      await page.waitForTimeout(150);
    };

    const closePopup = async () => {
      if (await page.locator('.slot-popup').isVisible()) await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
    };

    // 1. 2-stream Grid -> strictly equal 50/50
    await setLayout(2, 'grid');
    const g2 = await page.evaluate(() => {
      const r0 = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect();
      const r1 = document.querySelector('.screen-frame[data-slot="1"]').getBoundingClientRect();
      return { w0: Math.round(r0.width), w1: Math.round(r1.width) };
    });
    assert.ok(Math.abs(g2.w0 - g2.w1) <= 2, 'Grid 2 slots unequal: ' + JSON.stringify(g2));

    // 2. 2-stream Stack -> strictly equal 50/50
    await setLayout(2, 'stack');
    const st2 = await page.evaluate(() => {
      const r0 = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect();
      const r1 = document.querySelector('.screen-frame[data-slot="1"]').getBoundingClientRect();
      return { h0: Math.round(r0.height), h1: Math.round(r1.height) };
    });
    assert.ok(Math.abs(st2.h0 - st2.h1) <= 2, 'Stack 2 slots unequal: ' + JSON.stringify(st2));

    // 3. 2-stream Sidebar -> strictly equal 50/50 by default
    await setLayout(2, 'sidebar');
    await closePopup();
    const sb2 = await page.evaluate(() => {
      const r0 = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect();
      const r1 = document.querySelector('.screen-frame[data-slot="1"]').getBoundingClientRect();
      return { w0: Math.round(r0.width), w1: Math.round(r1.width) };
    });
    assert.ok(Math.abs(sb2.w0 - sb2.w1) <= 2, 'Sidebar 2 default slots unequal: ' + JSON.stringify(sb2));
    await page.screenshot({ path: path.join(OUT, '1-sidebar-equal-50-50.png') });

    // 4. Drag the vertical resize handle on Slot 0 right by +180px -> Slot 0 grows, Slot 1 shrinks, and persists!
    const handleBox = await page.locator('.screen-frame[data-slot="0"] .grid-handle.v').boundingBox();
    assert.ok(handleBox, 'Missing vertical resize handle on Slot 0');
    const cx = handleBox.x + handleBox.width / 2;
    const cy = handleBox.y + handleBox.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 180, cy, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(200);

    const resized = await page.evaluate(() => {
      const r0 = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect();
      const r1 = document.querySelector('.screen-frame[data-slot="1"]').getBoundingClientRect();
      return { w0: Math.round(r0.width), w1: Math.round(r1.width), splits: localStorage.getItem('deck_grid_splits_v1') };
    });
    assert.ok(resized.w0 > sb2.w0 + 140, 'Slot 0 did not grow on drag: ' + JSON.stringify(resized));
    assert.ok(resized.w1 < sb2.w1 - 140, 'Slot 1 did not shrink on drag: ' + JSON.stringify(resized));
    assert.ok(resized.splits && resized.splits.includes('sidebar-landscape-2'), 'Custom split not persisted: ' + resized.splits);
    await page.screenshot({ path: path.join(OUT, '2-sidebar-resized-persisted.png') });

    // 5. Reload app -> remembered custom size must survive restart!
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => !!window.__deck25, null, { timeout: 60000 });
    await setLayout(2, 'sidebar');
    await closePopup();
    const afterReload = await page.evaluate(() => {
      const r0 = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect();
      const r1 = document.querySelector('.screen-frame[data-slot="1"]').getBoundingClientRect();
      return { w0: Math.round(r0.width), w1: Math.round(r1.width) };
    });
    assert.ok(Math.abs(afterReload.w0 - resized.w0) <= 5, 'Remembered size lost after reload: ' + JSON.stringify({ resized, afterReload }));

    // 6. Click Reset in Arrangement popup -> back to exact equal 50/50
    await page.evaluate(() => document.getElementById('layoutToggle').click());
    await page.waitForSelector('.slot-popup button[data-arr-reset]', { timeout: 5000 });
    await page.locator('.slot-popup button[data-arr-reset]').click();
    await page.waitForTimeout(150);
    const afterReset = await page.evaluate(() => {
      const r0 = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect();
      const r1 = document.querySelector('.screen-frame[data-slot="1"]').getBoundingClientRect();
      return { w0: Math.round(r0.width), w1: Math.round(r1.width) };
    });
    assert.ok(Math.abs(afterReset.w0 - afterReset.w1) <= 2, 'Reset did not restore equal 50/50: ' + JSON.stringify(afterReset));

    assert.equal(errors.length, 0, 'Unexpected page errors: ' + errors.join('\n'));
    console.log('PASS equal defaults (Grid/Stack/Sidebar 50/50), drag-resize (' + resized.w0 + 'px vs ' + resized.w1 + 'px), reload persistence (' + afterReload.w0 + 'px vs ' + afterReload.w1 + 'px), and Reset (' + afterReset.w0 + 'px vs ' + afterReset.w1 + 'px)');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exit(1); });
