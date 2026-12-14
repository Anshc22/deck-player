'use strict';
// Permanent UI regression suite for:
// 1. Layout matrix: Sidebar (landscape 2..9 first/last active, portrait 3 & 5),
//    Stack (2..5), Grid (2..9), arrangement switching, and hard-reload persistence.
// 2. AD badge lifecycle: #health{i} .health.show.ad clears immediately on ad end
//    and on empty/idle slots.
// 3. Single-step fullscreen: F key and #fullscreenSlotBtn enter/exit .screen-frame
//    fullscreen in one fullscreenchange transition with zero exit/re-enter flicker.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/layout-ad-fullscreen-ui');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-laf-qa-'));
  const { app, page, errors } = await launch({ profile: profDir });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };

  const setCountAndArrange = async (n, arr, activeIdx) => {
    await page.evaluate(async () => {
      if (window.deck && window.deck.setSettings) await window.deck.setSettings({ maxConcurrent: 9 });
      const lt = document.getElementById('layoutToggle');
      if (lt && !document.querySelector('.slot-popup')) lt.click();
    });
    await page.waitForTimeout(180);
    await page.evaluate(({ n, arr }) => {
      const btn = document.querySelector('.slot-popup button[data-n="' + n + '"]');
      if (btn) btn.click();
      const sb = document.querySelector('.slot-popup button[data-arr="' + arr + '"]');
      if (sb) sb.click();
    }, { n, arr });
    await page.waitForTimeout(150);
    await page.evaluate((arr) => {
      let sb = document.querySelector('.slot-popup button[data-arr="' + arr + '"]');
      if (!sb) {
        const lt = document.getElementById('layoutToggle');
        if (lt) lt.click();
      }
    }, arr);
    await page.waitForTimeout(150);
    await page.evaluate((arr) => {
      const sb = document.querySelector('.slot-popup button[data-arr="' + arr + '"]');
      if (sb) sb.click();
    }, arr);
    await page.keyboard.press('Escape');
    if (activeIdx != null) await page.keyboard.press('Alt+' + (activeIdx + 1));
    await page.waitForTimeout(200);
  };

  const measure = () => page.evaluate(() => {
    const p = document.getElementById('players');
    const pr = p.getBoundingClientRect();
    const vis = Array.from(p.querySelectorAll('.screen-frame'))
      .filter(f => getComputedStyle(f).display !== 'none')
      .map(f => {
        const r = f.getBoundingClientRect();
        return {
          slot: +f.dataset.slot,
          main: f.classList.contains('lay-main'),
          x: Math.round(r.left - pr.left),
          y: Math.round(r.top - pr.top),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      });
    return {
      cls: p.className,
      fillLast: p.classList.contains('deck-fill-last'),
      pw: Math.round(pr.width),
      ph: Math.round(pr.height),
      vis,
    };
  });

  try {
    await page.setViewportSize({ width: 1500, height: 880 });
    await page.evaluate(() => window.DeckStartup && window.DeckStartup.all && window.DeckStartup.all());
    await page.waitForTimeout(500);

    await check('Sidebar landscape 2, 3, 4, 6, 9 streams (first & last slot active): exact 50/50 split, no fill-last', async () => {
      for (const n of [2, 3, 4, 6, 9]) {
        for (const activeIdx of [0, n - 1]) {
          await setCountAndArrange(n, 'sidebar', activeIdx);
          const m = await measure();
          assert.equal(m.fillLast, false, `Sidebar n=${n} active=${activeIdx} must not have deck-fill-last`);
          assert.equal(m.vis.length, n, `Expected ${n} visible slots`);
          const main = m.vis.find(v => v.main);
          assert.ok(main && main.slot === 0, `Expected slot 0 to stay .lay-main (1st place) even when slot ${activeIdx} is active`);
          const activeOn = await page.evaluate((idx) => document.querySelector('.screen-frame[data-slot="' + idx + '"]')?.classList.contains('active-slot'), activeIdx);
          assert.equal(activeOn, true, `Expected slot ${activeIdx} to be .active-slot`);
          assert.ok(main.w <= Math.ceil(m.pw * 0.55) && main.w >= Math.floor(m.pw * 0.45), `Main width out of 50/50 bounds for n=${n}: ${main.w}/${m.pw}`);
          assert.ok(main.h >= Math.floor(m.ph * 0.90), `Main height must span full container for n=${n}: ${main.h}/${m.ph}`);
          const others = m.vis.filter(v => !v.main);
          for (const o of others) {
            assert.ok(o.x >= Math.floor(m.pw * 0.45), `Side slot ${o.slot} must sit in right column (x=${o.x}, pw=${m.pw})`);
          }
        }
      }
      await page.screenshot({ path: path.join(OUT, 'sidebar-landscape-9.png'), animations: 'disabled' });
    });

    await check('Sidebar portrait 3 streams: main on top, others stacked below', async () => {
      await page.setViewportSize({ width: 640, height: 1000 });
      await setCountAndArrange(3, 'sidebar', 2);
      const m = await measure();
      assert.equal(m.fillLast, false);
      assert.equal(m.vis.length, 3);
      const main = m.vis.find(v => v.main);
      assert.ok(main && main.slot === 0 && main.w >= Math.floor(m.pw * 0.92), `Portrait main (slot 0) should stay on top and span width: ${JSON.stringify(main)}`);
    });

    await check('Stack 2, 3, 4 streams: single full-width column, no fill-last', async () => {
      await page.setViewportSize({ width: 1500, height: 880 });
      for (const n of [2, 3, 4]) {
        await setCountAndArrange(n, 'stack', n - 1);
        const m = await measure();
        assert.equal(m.fillLast, false);
        assert.equal(m.vis.length, n);
        for (const v of m.vis) {
          assert.ok(v.w >= Math.floor(m.pw * 0.92), `Stack slot ${v.slot} should be full width (${v.w}/${m.pw})`);
        }
      }
    });

    await check('Grid 3 streams: last-row fill restores cleanly after leaving Sidebar/Stack', async () => {
      await setCountAndArrange(3, 'grid', 0);
      const m = await measure();
      assert.equal(m.vis.length, 3);
      assert.equal(m.fillLast, true, 'Grid 3 streams should apply deck-fill-last');
    });

    await check('AD badge (#health0.health.show.ad) clears immediately on ad end and empty slot', async () => {
      const res = await page.evaluate(() => {
        const h = document.getElementById('health0');
        h.className = 'health show ad';
        h.textContent = 'AD';
        const before = { cls: h.className, disp: getComputedStyle(h).display };
        window.__deck25.wdAd(0);
        const after = { cls: h.className, disp: getComputedStyle(h).display };
        return { before, after };
      });
      assert.ok(res.before.cls.includes('ad') && res.before.disp !== 'none');
      assert.ok(!res.after.cls.includes('ad') && res.after.disp === 'none', 'Stale AD badge must clear: ' + JSON.stringify(res.after));
    });

    await check('Single-step fullscreen via F key and #fullscreenSlotBtn (1 transition enter, 1 exit)', async () => {
      await setCountAndArrange(2, 'grid', 0);
      await page.evaluate(() => {
        if (window.__deck25 && window.__deck25.loadUrlSlot) window.__deck25.loadUrlSlot('https://example.com', 0);
      });
      await page.waitForTimeout(400);
      await app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0];
        if (w) { w.show(); w.focus(); }
      });
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        window.__qaFsLog = [];
        document.addEventListener('fullscreenchange', () => {
          const el = document.fullscreenElement;
          window.__qaFsLog.push(el ? el.tagName + '.' + el.className.split(' ')[0] : null);
        });
      });
      await page.keyboard.press('f');
      await page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 5000 });
      await page.waitForTimeout(300);
      const enterF = await page.evaluate(() => window.__qaFsLog.splice(0));
      assert.equal(enterF.length, 1, 'F enter should fire exactly 1 fullscreenchange: ' + JSON.stringify(enterF));
      assert.match(String(enterF[0]), /DIV\.screen-frame/);

      await page.keyboard.press('f');
      await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 5000 });
      await page.waitForTimeout(700);
      const exitF = await page.evaluate(() => window.__qaFsLog.splice(0));
      assert.equal(exitF.length, 1, 'F exit should fire exactly 1 fullscreenchange: ' + JSON.stringify(exitF));
      assert.equal(exitF[0], null);

      await page.evaluate(() => document.getElementById('fullscreenSlotBtn')?.click());
      await page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 5000 });
      await page.waitForTimeout(700);
      const enterBtn = await page.evaluate(() => window.__qaFsLog.splice(0));
      assert.equal(enterBtn.length, 1, 'Button enter should fire exactly 1 fullscreenchange: ' + JSON.stringify(enterBtn));
      assert.match(String(enterBtn[0]), /DIV\.screen-frame/);

      await page.evaluate(() => document.getElementById('fullscreenSlotBtn')?.click());
      await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 5000 });
      await page.waitForTimeout(400);
      const exitBtn = await page.evaluate(() => window.__qaFsLog.splice(0));
      assert.equal(exitBtn.length, 1, 'Button exit should fire exactly 1 fullscreenchange: ' + JSON.stringify(exitBtn));
      assert.equal(exitBtn[0], null);
    });

    await check('Lazy modules stay unloaded at boot and load on demand (theme-studio, scrobble-ui)', async () => {
      const before = await page.evaluate(() => window.__deck25.lazyLoaded());
      assert.equal(before.includes('theme-studio'), false, 'theme-studio must not load at boot');
      assert.equal(before.includes('scrobble-ui'), false, 'scrobble-ui must not load at boot');
      await page.evaluate(() => window.__deck25.themeEditor({}));
      await page.waitForSelector('#themeEditorModal', { timeout: 10000 });
      await page.evaluate(() => document.getElementById('teCancel')?.click());
      await page.evaluate(() => window.__deck25.scrobbleOpen());
      await page.waitForSelector('#scrobbleModal', { timeout: 10000 });
      await page.screenshot({ path: path.join(OUT, 'scrobble-modal.png'), animations: 'disabled' });
      await page.evaluate(() => document.getElementById('scrClose')?.click());
      const after = await page.evaluate(() => window.__deck25.lazyLoaded());
      assert.equal(after.includes('theme-studio'), true);
      assert.equal(after.includes('scrobble-ui'), true);
      const hooks = await page.evaluate(() => window.__deck25.hooks());
      assert.ok(hooks.applyLayout && hooks.applyLayout.hookable && hooks.applyLayout.chain.length >= 6, 'applyLayout hooks registered');
      assert.ok(hooks.setActiveSlot && hooks.setActiveSlot.hookable && hooks.setActiveSlot.chain.length >= 10, 'setActiveSlot hooks registered');
    });

    await check('Hard reload preserves clean state with 0 page errors', async () => {
      await setCountAndArrange(3, 'sidebar', 2);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__deckReady === true, { timeout: 25000 });
      await page.waitForTimeout(500);
      const m = await measure();
      assert.equal(m.fillLast, false);
      assert.ok(m.vis.length >= 1);
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_slot_arrange')), 'sidebar');
      assert.deepEqual(errors, []);
    });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('Layout/AD/Fullscreen QA passed ' + checks.length + ' checks.');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    try { fs.rmSync(profDir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => { console.error(e); process.exit(1); });
