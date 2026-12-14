'use strict';
// Verifies hovering the stream-slot ("2 streams ▾") action never drops its ::after
// caret or changes button width (regression for [data-tip]::after !important flicker).
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/layout-toggle-hover');
const PROFILE = path.join(OUT, 'profile');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1706, height: 720 });
    await page.evaluate(() => {
      localStorage.setItem('deck_header_pin_limit', '30');
      localStorage.setItem('deck_pinned', JSON.stringify([
        { id: 'focusToggle' }, { id: 'chatToggle' }, { id: 'layoutToggle' },
        { id: 'settingsBtn' }, { id: 'netPill' }, { id: 'xFeedToggle' },
        { id: 'playQueueOpenBtn' }, { id: 'mixerToggle' }, { id: 'pinToggle' },
        { id: 'theaterBtn' }, { id: 'miniToggle' }, { id: 'gridHandlesBtn' },
        { id: 'netHealthBtn' }, { id: 'hdrCustomizeBtn' }, { id: 'setxHistoryBtn' }
      ]));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForSelector('#pinnedBar [data-pin-for="layoutToggle"]', { timeout: 30000 });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__deck25 && window.__deck25.hdrRender && window.__deck25.hdrRender());
    await page.waitForTimeout(250);

    const sel = '#pinnedBar [data-pin-for="layoutToggle"]';

    const before = await page.evaluate((s) => {
      const el = document.querySelector(s);
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el, '::after');
      const ovf = document.querySelectorAll('#pinnedBar .pin-ovf').length;
      return { width: r.width, left: r.left, right: r.right, y: r.top + r.height / 2, content: cs.content, display: cs.display, ovf };
    }, sel);

    assert.ok(before.content && before.content.includes('▾'), 'Expected ▾ caret before hover, got: ' + before.content);
    assert.notEqual(before.display, 'none', 'Expected ::after visible before hover');

    // Hover near the right edge of the button while simulating live netPill speed ticks.
    await page.mouse.move(before.right - 6, before.y);
    await page.waitForTimeout(250);

    const speeds = ['▲ 58 Mbps', '▲ 146 Mbps', '▲ 9 Mbps', '▲ 999 Mbps', '▲ 42 Mbps', '▲ 184 Mbps'];
    const samples = [];
    for (let k = 0; k < speeds.length; k++) {
      samples.push(await page.evaluate(({ s, spd }) => {
        const np = document.getElementById('netPill');
        if (np) {
          const txtNode = Array.from(np.childNodes).find(n => n.nodeType === 3 && n.textContent.trim());
          if (txtNode) txtNode.textContent = spd;
          else np.textContent = spd;
        }
        const el = document.querySelector(s);
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el, '::after');
        const ovf = document.querySelectorAll('#pinnedBar .pin-ovf').length;
        return { width: r.width, left: r.left, content: cs.content, display: cs.display, ovf };
      }, { s: sel, spd: speeds[k] }));
      await page.waitForTimeout(80);
    }

    await page.screenshot({ path: path.join(OUT, 'hovered-stable.png'), clip: { x: Math.max(0, Math.round(before.left - 80)), y: 0, width: 800, height: 110 } });

    for (const s of samples) {
      assert.ok(Math.abs(s.width - before.width) < 0.5, 'Button width shifted on hover: ' + before.width + ' -> ' + s.width);
      assert.ok(Math.abs(s.left - before.left) < 1.0, 'Button left shifted during hover/netPill ticks: ' + before.left + ' -> ' + s.left);
      assert.equal(s.ovf, before.ovf, 'Overflow count flickered during hover/netPill ticks: ' + before.ovf + ' -> ' + s.ovf);
      assert.ok(s.content && s.content.includes('▾'), 'Caret ::after disappeared on hover: ' + s.content);
      assert.notEqual(s.display, 'none', 'Caret ::after display became none on hover');
    }
    assert.equal(errors.length, 0, 'Page errors: ' + errors.join('; '));
    console.log('PASS layoutToggle + pinnedBar stable: width=' + before.width.toFixed(1) + 'px, left=' + before.left.toFixed(1) + 'px, ovf=' + before.ovf + ', caret=' + before.content + ' across ' + samples.length + ' netPill ticks');
  } finally {
    await app.close();
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})();
