'use strict';
// Verifies the unified link action dialog opens beside links (not offset to bottom-right)
// and "Open in new slot" creates a new slot across chat links, integrated browser links,
// and X tab links.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/link-menu-new-slot');
const PROFILE = path.join(OUT, 'profile');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  let failed = false;
  try {
    await page.setViewportSize({ width: 1706, height: 720 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForTimeout(300);

    // 1) Start with 1 occupied slot (website) and a visible chat panel containing a chat link.
    await page.evaluate(() => {
      window.__deck25.websiteOpen('https://example.com/', 0);
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const chatPanel = document.getElementById('chatPanel');
      if (chatPanel && chatPanel.offsetWidth === 0) {
        const ct = document.getElementById('chatToggle');
        if (ct) ct.click();
      }
      const stageEl = document.querySelector('.stage');
      if (stageEl) stageEl.classList.remove('no-chat', 'chat-hidden');
      if (chatPanel) { chatPanel.hidden = false; chatPanel.classList.remove('hidden', 'du-chat-empty'); chatPanel.style.display = 'flex'; }
      const body = document.getElementById('chatBody');
      if (body) {
        body.innerHTML = '<div class="kchat active" style="display:flex!important;flex-direction:column;height:100%"><div class="kchat-list" style="padding:10px;display:block!important"><div class="vc-row"><span class="vc-u">tester</span><span class="vc-m">: check <a class="chat-link" href="https://github.com/Shubhamsaboo/awesome-llm-apps" data-url="https://github.com/Shubhamsaboo/awesome-llm-apps">github.com/Shubhamsaboo/a...</a></span></div></div></div>';
      }
    });
    await page.waitForTimeout(200);

    const chatLinkBox = await page.locator('#chatBody a.chat-link').boundingBox();
    if (!chatLinkBox) {
      const dbg = await page.evaluate(() => {
        const cp = document.getElementById('chatPanel');
        const cb = document.getElementById('chatBody');
        const a = document.querySelector('#chatBody a.chat-link');
        return {
          cp: cp ? { cls: cp.className, disp: getComputedStyle(cp).display, w: cp.offsetWidth, h: cp.offsetHeight } : null,
          cb: cb ? { disp: getComputedStyle(cb).display, w: cb.offsetWidth, h: cb.offsetHeight } : null,
          a: a ? a.getBoundingClientRect().toJSON() : null,
          stageCls: document.querySelector('.stage')?.className,
          bodyCls: document.body.className
        };
      });
      throw new Error('Chat link not visible: ' + JSON.stringify(dbg));
    }
    assert.ok(chatLinkBox && chatLinkBox.width > 20, 'Chat link should be visible');

    // Click the chat link -> menu opens beside it with "Open in new slot".
    await page.locator('#chatBody a.chat-link').click();
    await page.waitForSelector('.deck-link-menu', { timeout: 5000 });
    await page.waitForTimeout(150);

    const chatMenu = await page.evaluate(() => {
      const m = document.querySelector('.deck-link-menu');
      const r = m.getBoundingClientRect();
      const labels = Array.from(m.querySelectorAll('.ctx-item span')).map(s => s.textContent.trim());
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, labels };
    });
    assert.ok(chatMenu.labels.includes('Open in new slot'), 'Chat link menu missing "Open in new slot": ' + chatMenu.labels.join(', '));
    assert.ok(chatMenu.labels.includes('Read website in Deck'), 'Chat link menu missing "Read website in Deck"');
    assert.ok(chatMenu.labels.includes('Open in browser'), 'Chat link menu missing "Open in browser"');
    assert.ok(chatMenu.labels.includes('Copy link'), 'Chat link menu missing "Copy link"');
    // Menu must be positioned beside the chat link (horizontally adjacent, vertically near link top).
    assert.ok(Math.abs(chatMenu.top - chatLinkBox.y) < 120, `Chat menu top (${chatMenu.top}) should be near link y (${chatLinkBox.y})`);
    assert.ok(
      Math.abs(chatMenu.right - chatLinkBox.x) < 40 || Math.abs(chatMenu.left - (chatLinkBox.x + chatLinkBox.width)) < 40,
      `Chat menu should open beside link: menu=[${chatMenu.left},${chatMenu.right}], link=[${chatLinkBox.x},${chatLinkBox.x + chatLinkBox.width}]`
    );
    await page.screenshot({ path: path.join(OUT, '1-chat-link-menu.png') });

    // Click "Open in new slot" -> creates slot 2 (layoutCount 1 -> 2).
    await page.locator('.deck-link-menu .ctx-item', { hasText: 'Open in new slot' }).click();
    await page.waitForTimeout(450);

    const afterChatNewSlot = await page.evaluate(() => ({
      visibleFrames: Array.from(document.querySelectorAll('.screen-frame')).filter(f => getComputedStyle(f).display !== 'none').length,
      slot2Webview: document.querySelector('#screen1 webview[data-website]')?.dataset.website || ''
    }));
    assert.equal(afterChatNewSlot.visibleFrames, 2, 'Opening chat link in new slot should create slot 2');
    assert.ok(afterChatNewSlot.slot2Webview.includes('github.com/Shubhamsaboo/awesome-llm-apps'), 'Slot 2 should load the chat link');
    await page.screenshot({ path: path.join(OUT, '2-new-slot-created.png') });

    // 2) Integrated browser link right-click (link-ctx with absolute coords) + manual layout mode (layoutAutoFit=false).
    await page.evaluate(() => {
      localStorage.setItem('deck_layout_autofit', '0');
    });
    const wbRect = await page.evaluate(() => {
      const wv = document.querySelector('#screen1 webview[data-website]');
      const r = wv.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    const clickX = Math.round(wbRect.left + 120);
    const clickY = Math.round(wbRect.top + 140);
    await page.evaluate(({ x, y }) => {
      const wv = document.querySelector('#screen1 webview[data-website]');
      wv._wbAction({
        action: 'link-ctx',
        url: 'https://developer.mozilla.org/en-US/',
        linkText: 'MDN Web Docs',
        x, y,
        absolute: true
      });
    }, { x: clickX, y: clickY });
    await page.waitForSelector('.deck-link-menu', { timeout: 5000 });
    await page.waitForTimeout(150);

    const browserMenu = await page.evaluate(() => {
      const m = document.querySelector('.deck-link-menu');
      const r = m.getBoundingClientRect();
      const labels = Array.from(m.querySelectorAll('.ctx-item span')).map(s => s.textContent.trim());
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, labels };
    });
    assert.ok(browserMenu.labels.includes('Open link here'), 'Browser link menu missing "Open link here"');
    assert.ok(browserMenu.labels.includes('Open in new slot'), 'Browser link menu missing "Open in new slot"');
    assert.ok(Math.abs(browserMenu.top - clickY) < 40, `Browser menu top (${browserMenu.top}) should be beside clickY (${clickY})`);
    assert.ok(
      Math.abs(browserMenu.left - clickX) < 40 || Math.abs(browserMenu.right - clickX) < 40,
      `Browser menu should be beside clickX (${clickX}), got [${browserMenu.left},${browserMenu.right}]`
    );
    await page.screenshot({ path: path.join(OUT, '3-browser-link-menu.png') });

    // Click "Open in new slot" -> creates slot 3 (visibleFrames >= 3).
    await page.locator('.deck-link-menu .ctx-item', { hasText: 'Open in new slot' }).click();
    await page.waitForTimeout(450);

    const afterBrowserNewSlot = await page.evaluate(() => ({
      visibleFrames: Array.from(document.querySelectorAll('.screen-frame')).filter(f => getComputedStyle(f).display !== 'none').length,
      slot3Webview: document.querySelector('#screen2 webview[data-website]')?.dataset.website || ''
    }));
    assert.ok(afterBrowserNewSlot.visibleFrames >= 3, 'Opening browser link in new slot should create slot 3, got ' + afterBrowserNewSlot.visibleFrames);
    assert.ok(afterBrowserNewSlot.slot3Webview.includes('developer.mozilla.org'), 'Slot 3 should load the browser link');

    // 3) X tab link right-click (real x-ctx IPC with absolute coords inside X panel).
    await page.evaluate(() => {
      const btn = document.getElementById('xFeedToggle');
      if (btn) btn.click();
    });
    await page.waitForSelector('#xFeedHost:not([hidden]) webview[data-xfeed="panel"]', { timeout: 10000 });
    await page.waitForTimeout(500);

    const xInfo = await page.evaluate(() => {
      const wv = document.querySelector('#xFeedHost webview[data-xfeed="panel"]');
      const r = wv.getBoundingClientRect();
      let guestId = -1;
      try { guestId = wv.getWebContentsId(); } catch (_) {}
      return { guestId, left: r.left, top: r.top, width: r.width, height: r.height };
    });
    assert.ok(xInfo.guestId > 0, 'X feed webview should have a valid guestId');

    const xLinkX = Math.round(xInfo.left + 85);
    const xLinkY = Math.round(xInfo.top + 180);
    await app.evaluate(({ BrowserWindow }, payload) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) win.webContents.send('x-ctx', payload);
    }, {
      guestId: xInfo.guestId,
      x: xLinkX,
      y: xLinkY,
      absolute: true,
      link: 'https://github.com/Shubhamsaboo/awesome-llm-apps',
      linkText: 'github.com/Shubhamsaboo/a...',
      src: '',
      media: 'none',
      page: 'https://x.com/Saboo_Shubham_',
      selection: ''
    });

    await page.waitForSelector('.deck-link-menu', { timeout: 5000 });
    await page.waitForTimeout(150);

    const xMenu = await page.evaluate(() => {
      const m = document.querySelector('.deck-link-menu');
      const r = m.getBoundingClientRect();
      const labels = Array.from(m.querySelectorAll('.ctx-item span')).map(s => s.textContent.trim());
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, labels };
    });
    assert.ok(xMenu.labels.includes('Open in empty slot (Slot 4)'), 'X link menu missing "Open in empty slot (Slot 4)": ' + xMenu.labels.join(', '));
    assert.ok(xMenu.labels.includes('Open in new slot'), 'X link menu missing "Open in new slot": ' + xMenu.labels.join(', '));
    assert.ok(xMenu.labels.includes('Read website in Deck'), 'X link menu missing "Read website in Deck"');
    assert.ok(xMenu.labels.includes('Open in browser'), 'X link menu missing "Open in browser"');
    assert.ok(xMenu.labels.includes('Copy link'), 'X link menu missing "Copy link"');
    // Crucial: must be beside (xLinkX, xLinkY), NOT pushed to bottom-right!
    assert.ok(Math.abs(xMenu.top - xLinkY) < 40, `X menu top (${xMenu.top}) should be beside link y (${xLinkY}), not bottom-right`);
    assert.ok(
      Math.abs(xMenu.left - xLinkX) < 40 || Math.abs(xMenu.right - xLinkX) < 40,
      `X menu should be beside link x (${xLinkX}), got [${xMenu.left},${xMenu.right}]`
    );
    await page.screenshot({ path: path.join(OUT, '4-x-tab-link-menu.png') });

    // Click "Open in empty slot (Slot 4)" from X tab -> fills empty slot 4 without expanding layout.
    await page.locator('.deck-link-menu .ctx-item', { hasText: 'Open in empty slot (Slot 4)' }).click();
    await page.waitForTimeout(450);

    const afterXEmptySlot = await page.evaluate(() => ({
      visibleFrames: Array.from(document.querySelectorAll('.screen-frame')).filter(f => getComputedStyle(f).display !== 'none').length,
      slot4Webview: document.querySelector('#screen3 webview[data-website]')?.dataset.website || ''
    }));
    assert.equal(afterXEmptySlot.visibleFrames, 4, 'Opening X link in empty slot 4 should keep 4-slot layout, got ' + afterXEmptySlot.visibleFrames);
    assert.ok(afterXEmptySlot.slot4Webview.includes('github.com/Shubhamsaboo/awesome-llm-apps'), 'Slot 4 should load the X link');

    // 4) Video right-click context menu across the app:
    //    (a) When NO slots are available (all visible slots busy) -> shows BOTH "Play in slot…" (replace a busy slot) and "Open in new slot".
    //    (b) When an open slot IS available -> shows "Play in slot…" submenu only.
    await page.evaluate(() => {
      window.__deck25.qaCtxOpen({ url: 'https://www.youtube.com/watch?v=96B_JkC3Fnc', title: 'Test Video (all slots busy)' });
    });
    await page.waitForSelector('.deck-ctx-menu:not(.deck-link-menu)', { timeout: 5000 });
    await page.waitForTimeout(150);
    const busyVideoMenu = await page.evaluate(() => {
      const m = document.querySelector('.deck-ctx-menu:not(.deck-link-menu)');
      const labels = Array.from(m.querySelectorAll(':scope > .ctx-item span')).map(s => s.textContent.trim());
      return { labels };
    });
    assert.ok(busyVideoMenu.labels.includes('Open in new slot'), 'When all slots are busy, video context menu should show "Open in new slot": ' + busyVideoMenu.labels.join(', '));
    assert.ok(busyVideoMenu.labels.includes('Play in slot…'), 'When all slots are busy, video context menu should still show "Play in slot…" (replace a busy slot): ' + busyVideoMenu.labels.join(', '));
    await page.screenshot({ path: path.join(OUT, '5-video-ctx-open-in-new-slot.png') });

    // Click "Open in new slot" -> creates slot 5 (visibleFrames >= 5).
    await page.locator('.deck-ctx-menu:not(.deck-link-menu) > .ctx-item', { hasText: 'Open in new slot' }).click();
    await page.waitForTimeout(450);
    const afterVideoNewSlot = await page.evaluate(() => ({
      visibleFrames: Array.from(document.querySelectorAll('.screen-frame')).filter(f => getComputedStyle(f).display !== 'none').length
    }));
    assert.ok(afterVideoNewSlot.visibleFrames >= 5, 'Clicking "Open in new slot" on video should create slot 5, got ' + afterVideoNewSlot.visibleFrames);

    // Close slot 5 so an open slot IS available in the current layout, then re-open video context menu -> shows "Play in slot…" submenu.
    await page.evaluate(() => {
      const closeBtn = document.querySelector('.screen-frame[data-slot="4"] .slot-close');
      if (closeBtn) closeBtn.click();
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      window.__deck25.qaCtxOpen({ url: 'https://www.youtube.com/watch?v=96B_JkC3Fnc', title: 'Test Video (open slot exists)' });
    });
    await page.waitForSelector('.deck-ctx-menu:not(.deck-link-menu)', { timeout: 5000 });
    await page.waitForTimeout(150);
    const openSlotVideoMenu = await page.evaluate(() => {
      const m = document.querySelector('.deck-ctx-menu:not(.deck-link-menu)');
      const labels = Array.from(m.querySelectorAll(':scope > .ctx-item span')).map(s => s.textContent.trim());
      return { labels };
    });
    assert.ok(openSlotVideoMenu.labels.includes('Play in slot…'), 'When an open slot exists, video context menu should show "Play in slot…": ' + openSlotVideoMenu.labels.join(', '));
    assert.ok(!openSlotVideoMenu.labels.includes('Open in new slot'), 'When an open slot exists, video context menu should show "Play in slot…" instead of "Open in new slot"');
    await page.locator('.deck-ctx-menu:not(.deck-link-menu) > .ctx-item', { hasText: 'Play in slot…' }).hover();
    await page.waitForSelector('.deck-ctx-menu .ctx-submenu .ctx-item', { timeout: 5000 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, '6-video-ctx-play-in-slot-sub.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // 4b) Bottom-left slot picker "adds a slot" must expand the layout even in manual mode (layoutAutoFit = false).
    await page.evaluate(() => {
      for (let i = 1; i < 6; i++) {
        try { window.__deck25.closeSlot(i); } catch (_) {}
      }
      document.getElementById('layoutToggle')?.click();
    });
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      document.querySelector('#layoutMenu button[data-n="1"]')?.click();
    });
    await page.waitForTimeout(250);
    const beforeSpAdd = await page.evaluate(() => ({
      visibleFrames: Array.from(document.querySelectorAll('.screen-frame')).filter(f => getComputedStyle(f).display !== 'none').length,
      toggle: document.getElementById('layoutToggle')?.textContent?.trim() || ''
    }));
    assert.equal(beforeSpAdd.visibleFrames, 1, 'Manual 1 stream mode should show 1 visible frame');
    await page.click('.sp-face');
    await page.waitForTimeout(150);
    await page.click('.sp-opt[data-i="1"]');
    await page.waitForTimeout(250);
    const afterSpAdd = await page.evaluate(() => ({
      visibleFrames: Array.from(document.querySelectorAll('.screen-frame')).filter(f => getComputedStyle(f).display !== 'none').length,
      toggle: document.getElementById('layoutToggle')?.textContent?.trim() || ''
    }));
    assert.equal(afterSpAdd.visibleFrames, 2, 'Clicking slot 2 "adds a slot" in manual 1-stream mode must expand to 2 visible frames, got ' + afterSpAdd.visibleFrames);
    assert.ok(/2\s*streams/i.test(afterSpAdd.toggle), 'Layout toggle should update to 2 streams, got ' + afterSpAdd.toggle);

    // 5) Hard-refresh check.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    const afterReload = await page.evaluate(() => ({
      hasOpenNewSlot: typeof window.__deck25?.openInNewSlot === 'function',
      hasLinkMenu: typeof window.__deck25?.linkMenuOpen === 'function'
    }));
    assert.ok(afterReload.hasOpenNewSlot && afterReload.hasLinkMenu, 'Link menu helpers should remain available after hard reload');

    assert.equal(errors.length, 0, 'Page errors: ' + errors.join('; '));
    console.log('PASS qa-link-menu-new-slot-ui: chat/browser/X link menus + video context menu (busy->Play in slot… + Open in new slot, open->Play in slot… only), 0 errors');
  } catch (e) { failed = true; throw e; } finally {
    // app.close() can hang indefinitely after PASS (observed 2026-12-09: gate
    // timeout-killed at 360s twice and standalone hung past 420s). Race it, kill
    // the Electron child on timeout, exit explicitly with the real result code
    // so teardown never consumes the gate's per-test budget.
    const closed = await Promise.race([
      app.close().then(() => true).catch(() => true),
      new Promise(r => setTimeout(() => r(false), 15000))
    ]);
    if (!closed) { try { app.process().kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(PROFILE, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
  }
})();
