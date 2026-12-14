'use strict';

require('./lib/silent-electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'test', 'output', 'tooltip-autohide');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-tip-qa-'));
  const { app, page, errors } = await launch({ profile: profDir });
  try {
    await page.waitForFunction(() => !!document.getElementById('deckFloatTip') && !!document.getElementById('settingsBtn'), { timeout: 20000 });
    await page.evaluate(() => {
      try { localStorage.removeItem('deck_tooltip_autohide'); localStorage.removeItem('deck_tooltip_delay'); } catch (_) {}
    });

    async function runChecks(passLabel) {
      // 1. Hover a plain tooltip button with the exact reported text
      const target = await page.evaluate(() => {
        let btn = document.getElementById('qaTooltipBtn');
        if (!btn) {
          btn = document.createElement('button');
          btn.id = 'qaTooltipBtn';
          btn.type = 'button';
          btn.textContent = 'Pop out ⧉';
          btn.title = 'Open in its own window (drag it to another screen)';
          btn.style.cssText = 'position:fixed;top:52px;left:140px;z-index:2000;padding:4px 10px;';
          document.body.appendChild(btn);
        }
        const r = btn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });

      await page.mouse.move(target.x, target.y);
      await page.waitForFunction(() => {
        const t = document.getElementById('deckFloatTip');
        return !!t && t.classList.contains('show') && /Open in its own window/i.test(t.textContent || '');
      }, { timeout: 3000 });
      if (passLabel === 'initial') {
        await page.screenshot({ path: path.join(OUT, '01-tooltip-visible.png') });
      }

      // 2. Move off -> must dismiss immediately (< 100 ms, not 380 ms)
      await page.mouse.move(10, 300);
      await page.waitForTimeout(80);
      const hiddenOnLeave = await page.evaluate(() => !document.getElementById('deckFloatTip').classList.contains('show'));
      assert.strictEqual(hiddenOnLeave, true, `${passLabel}: plain tooltip must hide immediately on mouseout`);
      if (passLabel === 'initial') {
        await page.screenshot({ path: path.join(OUT, '02-hidden-on-leave.png') });
      }

      // 3. Click button (mouse focus) then leave -> must NOT stay trapped via activeElement
      await page.mouse.move(target.x, target.y);
      await page.mouse.click(target.x, target.y);
      await page.mouse.move(10, 300);
      await page.waitForTimeout(100);
      const hiddenAfterClick = await page.evaluate(() => !document.getElementById('deckFloatTip').classList.contains('show'));
      assert.strictEqual(hiddenAfterClick, true, `${passLabel}: clicked/focused button must not trap tooltip`);

      // 4. Hover and leave cursor parked -> auto-hides at ~1.5s default
      await page.mouse.move(target.x, target.y);
      await page.waitForFunction(() => document.getElementById('deckFloatTip').classList.contains('show'), { timeout: 2000 });
      await page.waitForTimeout(1850);
      const hiddenByAutoHide = await page.evaluate(() => !document.getElementById('deckFloatTip').classList.contains('show'));
      assert.strictEqual(hiddenByAutoHide, true, `${passLabel}: plain tooltip must auto-hide within 1.5s default`);
      if (passLabel === 'initial') {
        await page.screenshot({ path: path.join(OUT, '03-hidden-by-autohide.png') });
      }

      // 5. Document mouseleave dismisses tooltip immediately
      await page.mouse.move(10, 300);
      await page.mouse.move(target.x, target.y);
      await page.waitForFunction(() => document.getElementById('deckFloatTip').classList.contains('show'), { timeout: 2000 });
      await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false })));
      await page.waitForTimeout(50);
      const hiddenOnDocLeave = await page.evaluate(() => !document.getElementById('deckFloatTip').classList.contains('show'));
      assert.strictEqual(hiddenOnDocLeave, true, `${passLabel}: document mouseleave must hide tooltip`);

      // 6. Helper window DeckTooltips (renderer/shared/tooltips.js)
      const hRect = await page.evaluate(async () => {
        const iframe = document.createElement('iframe');
        iframe.id = 'qaHelperFrame';
        iframe.srcdoc = '<!doctype html><html><body style="margin:0;background:#111"><button id="hbtn" title="Helper hover tip" style="margin:20px;padding:6px 12px;">Hi</button></body></html>';
        iframe.style.cssText = 'position:fixed;left:400px;top:60px;width:260px;height:100px;border:0;z-index:9999;background:#111;';
        document.body.appendChild(iframe);
        await new Promise((r) => iframe.addEventListener('load', r, { once: true }));
        const d = iframe.contentDocument;
        window.__qaHelperInst = window.DeckTooltips.install(d, { render: true });
        const fr = iframe.getBoundingClientRect();
        const br = d.getElementById('hbtn').getBoundingClientRect();
        return { x: fr.left + br.left + br.width / 2, y: fr.top + br.top + br.height / 2 };
      });
      await page.mouse.move(hRect.x, hRect.y);
      await page.waitForTimeout(100);
      const helperShown = await page.evaluate(() => {
        const d = document.getElementById('qaHelperFrame').contentDocument;
        const tip = d.getElementById('deckSimpleTooltip');
        return !!tip && !tip.hidden && /Helper hover tip/.test(tip.textContent || '');
      });
      assert.strictEqual(helperShown, true, `${passLabel}: helper tooltip should show on hover`);
      await page.mouse.click(hRect.x, hRect.y);
      await page.mouse.move(10, 300);
      await page.waitForTimeout(80);
      const helperHid = await page.evaluate(() => {
        const f = document.getElementById('qaHelperFrame');
        const tip = f.contentDocument.getElementById('deckSimpleTooltip');
        const hid = !!tip && tip.hidden;
        try { window.__qaHelperInst?.dispose(); } catch (_) {}
        f.remove();
        return hid;
      });
      assert.strictEqual(helperHid, true, `${passLabel}: helper tooltip should hide on leave even after mouse click`);
    }

    await runChecks('initial');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.getElementById('deckFloatTip') && !!document.getElementById('settingsBtn'), { timeout: 20000 });
    await runChecks('after-reload');

    assert.strictEqual(errors.length, 0, 'Page errors: ' + errors.join('; '));
    console.log('PASS qa-tooltip-autohide-ui (12/12 checks, initial + reload, 0 errors)');
  } finally {
    await app.close();
    try { fs.rmSync(profDir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((err) => {
  console.error('FAIL qa-tooltip-autohide-ui:', err);
  process.exit(1);
});
