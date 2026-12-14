'use strict';
// Clicking stream slots must not switch the grid shape. Per-channel chat
// visibility (91) toggles the chat panel on activation, which changes stage
// width; auto-shape must not re-deal the grid on panel-driven resizes
// (window resize / fullscreen / explicit layout picks still re-shape).
// Silent QA: no audio reaches the speakers.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/layout-stable');
const PROFILE = path.join(OUT, 'profile');
// Channel-page URLs: their per-channel chat keys (ytchan:<id>) resolve
// immediately and distinctly. Padded watch?v=0000000000N IDs never resolve a
// channel, so chatPvKey stays null and no per-channel memory can be seeded.
const CHAN = ['https://www.youtube.com/@CNN', 'https://www.youtube.com/@lofigirl'];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let failed = false;
  try {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.evaluate(() => {
      window.DeckStartup.all();
      localStorage.setItem('deck_layout_autofit', '0');
    });
    await page.evaluate(async (urls) => {
      await window.__deck25.loadUrlSlot(urls[0], 0);
      await window.__deck25.loadUrlSlot(urls[1], 1);
    }, CHAN);
    await page.waitForTimeout(2500);
    // Grow to exactly 3 streams via the layout popup quick-pick.
    await page.evaluate(() => { document.getElementById('layoutToggle')?.click(); });
    await page.waitForTimeout(250);
    await page.evaluate(() => { document.querySelector('.layout-popup button[data-n="3"], #layoutMenu button[data-n="3"]')?.click(); });
    await page.waitForTimeout(700);
    // Per-channel chat keys must resolve before seeding (channel URLs resolve
    // immediately; this guards against a slow load race).
    await page.waitForFunction(() => {
      const d = window.__deck25;
      return !!(d && d.chatKey && d.chatKey(0) && d.chatKey(1) && d.chatKey(0) !== d.chatKey(1));
    }, null, { timeout: 60000, polling: 500 });

    const clickSlot = (i) => page.evaluate((n) => {
      const f = document.querySelector('.screen-frame[data-slot="' + n + '"]');
      if (f) f.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
    }, i);
    const sig = () => page.evaluate(() => {
      const pel = document.querySelector('.players');
      const cs = getComputedStyle(pel);
      const cp = document.getElementById('chatPanel');
      return {
        cols: cs.getPropertyValue('--auto-cols').trim(), rows: cs.getPropertyValue('--auto-rows').trim(),
        stageW: pel.clientWidth, chatW: cp ? cp.offsetWidth : -1
      };
    });

    // Seed per-channel chat memory through the real toggle: hide on slot 1,
    // show on slot 2. Retry until slot-1 activation actually hides chat
    // (channel keys resolve asynchronously via vinfo).
    const chatWNow = () => page.evaluate(() => { const cp = document.getElementById('chatPanel'); return cp ? cp.offsetWidth : -1; });
    let seeded = false;
    for (let attempt = 0; attempt < 4 && !seeded; attempt++) {
      await clickSlot(0);
      await page.waitForTimeout(500);
      if ((await chatWNow()) > 0) await page.evaluate(() => document.getElementById('chatToggle')?.click()); // hide on slot 1
      await page.waitForTimeout(500);
      await clickSlot(1);
      await page.waitForTimeout(500);
      if ((await chatWNow()) === 0) await page.evaluate(() => document.getElementById('chatToggle')?.click()); // show on slot 2
      await page.waitForTimeout(500);
      await clickSlot(0);
      await page.waitForTimeout(800);
      seeded = (await chatWNow()) === 0;
    }
    assert.equal(seeded, true, 'per-channel chat memory seeded (slot 1 activation hides chat)');
    await clickSlot(1);
    await page.waitForTimeout(700);

    await check('Grid shape stays stable across slot clicks while chat toggles per channel', async () => {
      const base = await sig();
      const shapes = new Set([base.cols + 'x' + base.rows]);
      const chatWidths = new Set([base.chatW]);
      for (const slot of [0, 1, 0, 1]) {
        await clickSlot(slot);
        await page.waitForTimeout(900);
        const s = await sig();
        shapes.add(s.cols + 'x' + s.rows);
        chatWidths.add(s.chatW);
      }
      assert.equal(shapes.size, 1, 'layout shape must not switch on slot clicks, saw: ' + [...shapes].join(' '));
      assert.ok(chatWidths.has(0) && [...chatWidths].some(w => w > 0), 'per-channel chat toggling still works, saw widths: ' + [...chatWidths].join(','));
    });

    await check('No page errors', async () => assert.deepEqual(errors, []));

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('PASS ' + checks.length + ' layout stability checks');
  } catch (e) {
    failed = true;
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: e.stack, checks, errors }, null, 2));
    console.error(e);
  } finally {
    const closed = await Promise.race([
      app.close().then(() => true).catch(() => true),
      new Promise(r => setTimeout(() => r(false), 15000))
    ]);
    if (!closed) { try { app.process().kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(PROFILE, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
  }
})();
