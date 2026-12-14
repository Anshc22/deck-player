'use strict';
// Verifies that when chat is toggled on, focusing a slot playing a local file
// automatically disables chat (without overwriting deck_chat_visible), and
// focusing back to a stream slot restores chat.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { launch } = require('./lib/audit-app');
const { resolveTvFixture } = require('./lib/tv-fixture');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/local-chat-autohide');
const PROFILE = path.join(OUT, 'profile');
const FIXTURE = resolveTvFixture();

(async () => {
  assert.ok(fs.existsSync(FIXTURE), 'Missing local fixture: ' + FIXTURE);
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.evaluate(() => {
      localStorage.setItem('deck_chat_visible', '1');
      localStorage.setItem('deck_layout', '2');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deck25 && typeof window.__deck25.chatVis === 'function', null, { timeout: 60000 });

    // Load a YouTube stream in Slot 0 -> chat must be ON.
    const inp = page.locator('#urlInput, #url, input[placeholder*="Paste a video"]').first();
    await inp.fill('https://www.youtube.com/watch?v=7TD5xkEPtMY');
    await inp.press('Enter');
    await page.waitForTimeout(800);
    const onStream = await page.evaluate(() => ({
      vis: window.__deck25.chatVis(),
      stored: localStorage.getItem('deck_chat_visible'),
      pressed: document.getElementById('chatToggle')?.getAttribute('aria-pressed'),
    }));
    assert.equal(onStream.vis, true, 'Expected chat ON on YouTube slot: ' + JSON.stringify(onStream));
    assert.equal(onStream.stored, '1');

    // Switch to Slot 2 via #slotPicker and load the real local .mkv file -> chat must turn OFF,
    // while deck_chat_visible stays '1'.
    await page.evaluate(() => {
      const sel = document.getElementById('slotPicker');
      if (sel) { sel.value = '1'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    await page.waitForTimeout(200);
    await inp.fill(pathToFileURL(FIXTURE).href);
    await inp.press('Enter');
    await page.waitForFunction(() => window.__deck25.chatVis() === false, null, { timeout: 8000 });
    const onLocal = await page.evaluate(() => ({
      vis: window.__deck25.chatVis(),
      stored: localStorage.getItem('deck_chat_visible'),
      pressed: document.getElementById('chatToggle')?.getAttribute('aria-pressed'),
      key: window.__deck25.chatKey(),
    }));
    assert.equal(onLocal.vis, false, 'Expected chat OFF on local file slot: ' + JSON.stringify(onLocal));
    assert.equal(onLocal.pressed, 'false');
    assert.equal(onLocal.stored, '1', 'Global deck_chat_visible should remain 1');
    assert.equal(onLocal.key, '__local__');
    await page.screenshot({ path: path.join(OUT, '1-local-focused-chat-off.png') });

    // Focus back on Slot 1 (YouTube) via #slotPicker -> chat must come back ON!
    await page.evaluate(() => {
      const sel = document.getElementById('slotPicker');
      if (sel) { sel.value = '0'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    await page.waitForFunction(() => window.__deck25.chatVis() === true, null, { timeout: 6000 });
    const backToStream = await page.evaluate(() => ({
      vis: window.__deck25.chatVis(),
      pressed: document.getElementById('chatToggle')?.getAttribute('aria-pressed'),
    }));
    assert.equal(backToStream.vis, true, 'Expected chat restored ON when refocusing stream slot');
    assert.equal(backToStream.pressed, 'true');
    await page.screenshot({ path: path.join(OUT, '2-stream-focused-chat-on.png') });

    // Focus Slot 2 (local file) again via #slotPicker -> chat disables again!
    await page.evaluate(() => {
      const sel = document.getElementById('slotPicker');
      if (sel) { sel.value = '1'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    await page.waitForFunction(() => window.__deck25.chatVis() === false, null, { timeout: 6000 });

    assert.equal(errors.length, 0, 'Unexpected page errors: ' + errors.join('\n'));
    console.log('PASS local file slot auto-disables chat on focus and restores on stream slot');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exit(1); });
