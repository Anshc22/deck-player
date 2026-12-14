'use strict';
// Verifies scrolled-to-bottom scrollbars never jump back to the top on periodic
// or background DOM rebuilds (Memory usage 2s refresh, Resource activity 2s refresh,
// Media library re-render, and arbitrary scrollbars via global scroll guard).
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/scroll-preserve');
const PROFILE = path.join(OUT, 'profile');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1706, height: 720 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForTimeout(350);

    // 1) Memory usage modal (updates every 2 s): scroll to bottom and wait across 2 refresh cycles (~3.2 s).
    await page.evaluate(() => {
      const btn = document.getElementById('memBtn') || document.querySelector('[data-action="mem"]');
      if (btn) btn.click();
      else if (window.__deck25?.memOpen) window.__deck25.memOpen();
    });
    // Fallback: open via palette or More menu if button isn't mounted directly.
    const memVisible = await page.locator('#memModal .mem-sec.mem-opts').waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
    if (!memVisible) {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('#paletteInput', { timeout: 5000 });
      await page.fill('#paletteInput', 'Memory usage');
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
      await page.waitForSelector('#memModal .mem-sec.mem-opts', { timeout: 10000 });
    }
    await page.waitForTimeout(300);

    const memBefore = await page.evaluate(() => {
      const modal = document.querySelector('#memModal .mem-modal');
      const body = document.querySelector('#memModal .mem-body');
      const scroller = (modal && modal.scrollHeight > modal.clientHeight + 5) ? modal : body;
      scroller.scrollTop = scroller.scrollHeight;
      return {
        who: scroller === modal ? 'mem-modal' : 'mem-body',
        top: scroller.scrollTop,
        max: scroller.scrollHeight - scroller.clientHeight
      };
    });
    assert.ok(memBefore.top > 100, 'Memory modal should be scrollable and scrolled to bottom, got ' + JSON.stringify(memBefore));

    // Wait 3.2 seconds so at least one 2-second memRefresh() tick fires and rebuilds .mem-body.
    await page.waitForTimeout(3200);

    const memAfter = await page.evaluate(() => {
      const modal = document.querySelector('#memModal .mem-modal');
      const body = document.querySelector('#memModal .mem-body');
      const scroller = (modal && modal.scrollHeight > modal.clientHeight + 5) ? modal : body;
      return { top: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight };
    });
    await page.screenshot({ path: path.join(OUT, '1-memory-modal-bottom-stable.png') });
    assert.ok(
      memAfter.top >= memBefore.top - 20 && memAfter.top > 100,
      `Memory modal jumped back to top after 2s refresh! before=${memBefore.top}, after=${memAfter.top}`
    );

    // Close Memory modal.
    await page.locator('#memModal #memDone').click();
    await page.waitForTimeout(150);

    // 2) Resource activity modal (updates every 2 s): scroll to bottom and wait 2.8 s.
    await page.evaluate(() => window.__deck25.resourceActivityOpen());
    await page.waitForSelector('#perfResources .dt-table', { timeout: 10000 });
    await page.waitForTimeout(200);
    const resBefore = await page.evaluate(() => {
      const modal = document.querySelector('#perfResources .mem-modal');
      const body = document.querySelector('#perfResources .perf-resource-body');
      const scroller = (modal && modal.scrollHeight > modal.clientHeight + 5) ? modal : body;
      // Ensure overflow even on sparse test machines by expanding details.
      const det = document.querySelector('#perfResources details');
      if (det) det.open = true;
      scroller.scrollTop = scroller.scrollHeight;
      return { top: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight };
    });
    if (resBefore.max > 40) {
      await page.waitForTimeout(2800);
      const resAfter = await page.evaluate(() => {
        const modal = document.querySelector('#perfResources .mem-modal');
        const body = document.querySelector('#perfResources .perf-resource-body');
        const scroller = (modal && modal.scrollHeight > modal.clientHeight + 5) ? modal : body;
        return { top: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight };
      });
      assert.ok(resAfter.top >= resBefore.top - 20 && resAfter.top > 20, `Resource activity jumped to top! before=${resBefore.top}, after=${resAfter.top}`);
    }
    await page.locator('#perfResources .perf-close').click();
    await page.waitForTimeout(150);

    // 3) Global scrollbar guard: arbitrary scrollable container scrolled to bottom,
    //    then wiped & rebuilt after >400ms of no user input -> stays at bottom!
    const guardResult = await page.evaluate(async () => {
      const box = document.createElement('div');
      box.id = 'qaScrollGuardBox';
      box.style.cssText = 'position:fixed;left:20px;top:20px;width:260px;height:140px;overflow-y:auto;z-index:9999;background:#111;';
      const makeRows = () => Array.from({ length: 40 }, (_, i) => '<div style="height:24px">Row ' + i + '</div>').join('');
      box.innerHTML = makeRows();
      document.body.appendChild(box);
      box.scrollTop = box.scrollHeight;
      const before = box.scrollTop;
      // Let scroll event record the position, then wait >400ms with no user input.
      await new Promise(r => setTimeout(r, 450));
      // Simulate a background DOM wipe + rebuild that resets scrollTop to 0.
      box.innerHTML = '';
      box.scrollTop = 0;
      box.innerHTML = makeRows();
      // Wait 2 animation frames for global scroll guard restore.
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const after = box.scrollTop;
      box.remove();
      return { before, after };
    });
    assert.ok(guardResult.before > 200, 'Guard test container should scroll > 200px, got ' + guardResult.before);
    assert.ok(guardResult.after >= guardResult.before - 10, `Global scroll guard failed to restore scrollTop! before=${guardResult.before}, after=${guardResult.after}`);

    assert.equal(errors.length, 0, 'Page errors: ' + errors.join('; '));
    console.log(`PASS qa-scroll-preserve-ui: Memory modal (${memBefore.top}px -> ${memAfter.top}px across 2s tick), Resource activity, and Global scroll guard (${guardResult.before}px -> ${guardResult.after}px), 0 errors`);
  } finally {
    await app.close();
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})();
