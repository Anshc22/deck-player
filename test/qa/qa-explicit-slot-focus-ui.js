'use strict';

require('./lib/silent-electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'test', 'output', 'explicit-slot-focus');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-focus-qa-'));
  const { app, page, errors } = await launch({ profile: profDir });
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForFunction(() => !!document.getElementById('slotPicker'), { timeout: 20000 });

    async function runChecks(passLabel) {
      // Ensure 2-slot layout with slot 0 active
      await page.evaluate(() => {
        const lt = document.getElementById('layoutToggle');
        if (lt && !document.querySelector('.slot-popup')) lt.click();
      });
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        const b2 = document.querySelector('.slot-popup button[data-n="2"]');
        if (b2) b2.click();
        const sp = document.getElementById('slotPicker');
        if (sp) { sp.value = '0'; sp.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      await page.waitForTimeout(150);
      await page.waitForFunction(() => document.querySelectorAll('.screen-frame').length >= 2, { timeout: 10000 });

      const getActive = () => page.evaluate(() => {
        const sp = document.getElementById('slotPicker');
        const activeIdx = Array.from(document.querySelectorAll('.screen-frame')).findIndex((f) => f.classList.contains('active-slot'));
        return { picker: Number(sp?.value), activeIdx };
      });

      const start = await getActive();
      assert.strictEqual(start.activeIdx, 0, `${passLabel}: expected slot 0 active initially`);

      // 1. Single click inside slot 2 -> MUST immediately activate slot 2
      const s2Box = await page.locator('.screen-frame[data-slot="1"]').boundingBox();
      assert.ok(s2Box && s2Box.width > 50, `${passLabel}: slot 2 must be visible`);
      await page.mouse.click(s2Box.x + 24, s2Box.y + s2Box.height - 24);
      await page.waitForTimeout(120);
      const afterClick = await getActive();
      assert.strictEqual(afterClick.activeIdx, 1, `${passLabel}: single-clicking slot 2 must activate slot 2`);
      if (passLabel === 'initial') {
        await page.screenshot({ path: path.join(OUT, '01-single-click-slot2-activates.png') });
      }

      // Reset to slot 0 before testing iframe focus
      await page.evaluate(() => {
        const sp = document.getElementById('slotPicker');
        if (sp) { sp.value = '0'; sp.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      await page.waitForTimeout(100);

      // 2. Focus an iframe inside slot 2 + window blur -> MUST activate slot 2
      await page.evaluate(() => {
        const s2 = document.querySelector('.screen-frame[data-slot="1"] .screen');
        let ifr = s2.querySelector('#qaFocusIframe');
        if (!ifr) {
          ifr = document.createElement('iframe');
          ifr.id = 'qaFocusIframe';
          ifr.tabIndex = 0;
          ifr.srcdoc = '<!doctype html><body><button id="ib">play</button></body>';
          ifr.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;';
          s2.appendChild(ifr);
        }
        ifr.focus();
        ifr.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        window.dispatchEvent(new Event('blur'));
      });
      await page.waitForTimeout(120);
      const afterIframeFocus = await getActive();
      assert.strictEqual(afterIframeFocus.activeIdx, 1, `${passLabel}: single-clicking/focusing iframe in slot 2 must activate slot 2`);
      await page.evaluate(() => { document.getElementById('qaFocusIframe')?.remove(); });

      // 3. Explicit focus button on slot 2 -> MUST focus slot 2
      await page.evaluate(() => {
        const fb = document.querySelector('.screen-frame[data-slot="1"] .focus-btn');
        if (fb) fb.click();
      });
      await page.waitForTimeout(120);
      const afterFocusBtn = await getActive();
      assert.strictEqual(afterFocusBtn.activeIdx, 1, `${passLabel}: clicking slot 2 .focus-btn must focus slot 2`);
      if (passLabel === 'initial') {
        await page.screenshot({ path: path.join(OUT, '02-explicit-focus-btn-slot2.png') });
      }

      // Exit focus mode so both slots are visible again
      await page.evaluate(() => {
        const ft = document.getElementById('focusToggle');
        if (ft && ft.classList.contains('active')) ft.click();
      });
      await page.waitForTimeout(100);

      // 4. Explicit hotkey Alt+1 -> MUST switch active slot to 0
      await page.keyboard.press('Alt+1');
      await page.waitForTimeout(120);
      const afterHotkey = await getActive();
      assert.strictEqual(afterHotkey.activeIdx, 0, `${passLabel}: Alt+1 hotkey must focus slot 0`);

      // 5. Explicit slotPicker change -> MUST switch active slot to 1
      await page.evaluate(() => {
        const sp = document.getElementById('slotPicker');
        sp.value = '1';
        sp.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitForTimeout(100);
      const afterPicker = await getActive();
      assert.strictEqual(afterPicker.activeIdx, 1, `${passLabel}: slotPicker change must focus slot 1`);

      // 6. Clicking left border/boundary of slot 1 -> MUST switch active slot to 0
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      const s1Box = await page.locator('.screen-frame[data-slot="0"]').boundingBox();
      assert.ok(s1Box && s1Box.width > 50, `${passLabel}: slot 1 must be visible`);
      await page.mouse.click(s1Box.x + 24, s1Box.y + s1Box.height / 2);
      await page.waitForTimeout(120);
      const afterBorder1 = await getActive();
      assert.strictEqual(afterBorder1.activeIdx, 0, `${passLabel}: clicking slot 1 left border must activate slot 0`);

      // 7. Clicking top bar / boundary of slot 2 -> MUST switch active slot to 1
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      const s2Box2 = await page.locator('.screen-frame[data-slot="1"]').boundingBox();
      assert.ok(s2Box2 && s2Box2.width > 50, `${passLabel}: slot 2 must be visible`);
      await page.mouse.click(s2Box2.x + s2Box2.width / 2, s2Box2.y + 16);
      await page.waitForTimeout(120);
      const afterTopBar2 = await getActive();
      assert.strictEqual(afterTopBar2.activeIdx, 1, `${passLabel}: clicking slot 2 top border/bar must activate slot 1`);
      if (passLabel === 'initial') {
        await page.screenshot({ path: path.join(OUT, '03-border-click-activates-slot2.png') });
      }
    }

    await runChecks('initial');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.getElementById('slotPicker'), { timeout: 20000 });
    await runChecks('after-reload');

    assert.strictEqual(errors.length, 0, 'Page errors: ' + errors.join('; '));
    console.log('PASS qa-explicit-slot-focus-ui (14/14 checks, initial + reload, 0 errors)');
  } finally {
    await app.close();
    try { fs.rmSync(profDir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((err) => {
  console.error('FAIL qa-explicit-slot-focus-ui:', err);
  process.exit(1);
});
