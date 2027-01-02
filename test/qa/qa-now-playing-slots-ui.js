'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'test', 'output', 'now-playing-slots');
fs.mkdirSync(OUT_DIR, { recursive: true });

function copyProfile(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  const skip = new Set([
    'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'GrShaderCache',
    'Service Worker', 'blob_storage', 'Session Storage', 'Crashpad',
    'deck-sync-state.json', 'deck-sync-state.json.bak', 'deck-sync-secrets.bin'
  ]);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip.has(ent.name) || ent.name.startsWith('deck-sync')) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    try {
      if (ent.isDirectory()) copyProfile(s, d);
      else fs.copyFileSync(s, d);
    } catch (_) {}
  }
}

(async () => {
  process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC = '1';
  const realProfile = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Deck');
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-np-slots-'));
  if (fs.existsSync(realProfile)) copyProfile(realProfile, tmpProfile);

  const { app, page, errors } = await launch({ profile: tmpProfile });
  try {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.evaluate(() => window.DeckStartup && window.DeckStartup.all && window.DeckStartup.all());
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 25000 });
    await page.waitForTimeout(1000);

    const pickLayout = async (n) => {
      await page.evaluate(() => {
        const pin = document.querySelector('#pinnedBar [data-pin-for="layoutToggle"]');
        if (pin && pin.offsetParent) pin.click();
        else document.getElementById('layoutToggle')?.click();
      });
      await page.waitForSelector('.layout-popup button[data-n="' + n + '"]', { timeout: 5000 });
      await page.click('.layout-popup button[data-n="' + n + '"]');
      await page.waitForTimeout(300);
    };

    // 1. Switch to 2 streams via the real layout menu and load both slots via #loadForm
    await pickLayout(2);

    const loadInto = async (slotIdx, url) => {
      await page.evaluate(({ slotIdx, url }) => {
        const sp = document.getElementById('slotPicker');
        if (sp) {
          sp.value = String(slotIdx);
          sp.dispatchEvent(new Event('change', { bubbles: true }));
        }
        const inp = document.getElementById('urlInput');
        if (inp) inp.value = url;
        const form = document.getElementById('loadForm');
        if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }, { slotIdx, url });
      await page.waitForTimeout(500);
    };

    await page.evaluate(() => window.__deck25.nowPlayingSetAlways(true));
    await loadInto(0, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await loadInto(1, 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
    await page.evaluate(() => window.__deck25.nowPlayingRefresh());
    await page.waitForFunction(() => {
      const el = document.getElementById('npSlots');
      return el && !el.hidden && el.querySelectorAll('.np-slot-pill').length === 2;
    }, null, { timeout: 15000 });
    await page.waitForTimeout(500);

    const twoState = await page.evaluate(() => {
      const el = document.getElementById('npSlots');
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        np: window.__deck25.nowPlayingBar(),
        display: cs.display,
        width: Math.round(r.width),
        pills: Array.from(el.querySelectorAll('.np-slot-pill')).map(b => ({
          text: b.textContent,
          on: b.classList.contains('on')
        })),
        layoutText: document.getElementById('layoutToggle')?.textContent?.trim() || ''
      };
    });
    console.log('TWO_SLOTS:', JSON.stringify(twoState));
    assert.equal(twoState.np.visible, true, 'Now Playing bar must be visible with 2 slots');
    assert.equal(twoState.np.slotsHidden, false, '#npSlots must be shown with 2 slots');
    assert.notEqual(twoState.display, 'none', '#npSlots must be rendered with 2 slots');
    assert.ok(twoState.width > 30, '#npSlots must have visible width with 2 slots');
    assert.deepEqual(twoState.pills.map(p => p.text), ['S1', 'S2']);
    assert.equal(twoState.pills[1].on, true, 'S2 pill should be active');

    await page.locator('#deckNowPlayingBar').screenshot({
      path: path.join(OUT_DIR, '01-two-slots.png'),
      animations: 'disabled'
    });

    // 2. Switch layout to 1 stream via the layout menu (exact user scenario)
    await pickLayout(1);

    const oneLayoutState = await page.evaluate(() => {
      const el = document.getElementById('npSlots');
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        np: window.__deck25.nowPlayingBar(),
        display: cs.display,
        width: Math.round(r.width),
        pillCount: el.querySelectorAll('.np-slot-pill').length,
        layoutText: document.getElementById('layoutToggle')?.textContent?.trim() || ''
      };
    });
    console.log('ONE_SLOT_LAYOUT:', JSON.stringify(oneLayoutState));
    assert.equal(oneLayoutState.layoutText, '1 stream', 'Top bar should show 1 stream');
    assert.equal(oneLayoutState.np.visible, true, 'Now Playing bar must stay visible');
    assert.equal(oneLayoutState.np.slotsHidden, true, '#npSlots must be hidden with 1 stream');
    assert.equal(oneLayoutState.display, 'none', '#npSlots computed display must be none (not overridden by inline-flex)');
    assert.equal(oneLayoutState.width, 0, '#npSlots must take 0px width when hidden');
    assert.equal(oneLayoutState.pillCount, 0, 'Stale S1/S2 pills must be cleared from DOM');

    await page.locator('#deckNowPlayingBar').screenshot({
      path: path.join(OUT_DIR, '02-one-slot-hidden-pills.png'),
      animations: 'disabled'
    });

    // 3. Re-expand to 2 streams and load Slot 2 -> pills return, then close Slot 2 -> pills hide again
    await pickLayout(2);
    await loadInto(1, 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
    await page.evaluate(() => window.__deck25.nowPlayingRefresh());
    await page.waitForFunction(() => {
      const el = document.getElementById('npSlots');
      return el && !el.hidden && el.querySelectorAll('.np-slot-pill').length === 2;
    }, null, { timeout: 10000 });

    const backToTwo = await page.evaluate(() => window.__deck25.nowPlayingBar());
    console.log('BACK_TO_TWO:', JSON.stringify(backToTwo));
    assert.equal(backToTwo.slotsHidden, false, '#npSlots must reappear when returning to 2 loaded slots');
    assert.deepEqual(backToTwo.slotPills, ['S1', 'S2']);

    await page.evaluate(() => {
      const closeBtn = document.querySelector('.screen-frame[data-slot="1"] .close-slot');
      if (closeBtn) closeBtn.click();
      window.__deck25.nowPlayingRefresh();
    });
    await page.waitForTimeout(300);

    const afterClear = await page.evaluate(() => {
      const el = document.getElementById('npSlots');
      return {
        np: window.__deck25.nowPlayingBar(),
        display: getComputedStyle(el).display,
        pillCount: el.querySelectorAll('.np-slot-pill').length
      };
    });
    console.log('AFTER_CLEAR_SLOT2:', JSON.stringify(afterClear));
    assert.equal(afterClear.np.slotsHidden, true, '#npSlots must hide after closing Slot 2');
    assert.equal(afterClear.display, 'none');
    assert.equal(afterClear.pillCount, 0);

    assert.equal(errors.length, 0, 'Expected zero console/page errors, got: ' + JSON.stringify(errors));
    console.log('NOW_PLAYING_SLOTS_UI_PASS');
  } finally {
    try { await app.close(); } catch (_) {}
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('NOW_PLAYING_SLOTS_UI_FAIL:', e);
  process.exit(1);
});
