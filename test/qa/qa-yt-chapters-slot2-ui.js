'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'test', 'output', 'yt-chapters-slot2');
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
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-yt-ch-s2-'));
  if (fs.existsSync(realProfile)) copyProfile(realProfile, tmpProfile);

  const { app, page, errors } = await launch({ profile: tmpProfile });
  try {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.evaluate(() => window.DeckStartup && window.DeckStartup.all && window.DeckStartup.all());
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 25000 });
    await page.waitForTimeout(800);

    // Switch to 2 streams (exact user layout)
    await page.evaluate(() => {
      const pin = document.querySelector('#pinnedBar [data-pin-for="layoutToggle"]');
      if (pin && pin.offsetParent) pin.click();
      else document.getElementById('layoutToggle')?.click();
    });
    await page.waitForSelector('.layout-popup button[data-n="2"]', { timeout: 5000 });
    await page.click('.layout-popup button[data-n="2"]');
    await page.waitForTimeout(300);

    // Load exact reported video HnjTPZRb344 into Slot 2 (index 1)
    await page.evaluate(() => {
      const sp = document.getElementById('slotPicker');
      if (sp) { sp.value = '1'; sp.dispatchEvent(new Event('change', { bubbles: true })); }
      const inp = document.getElementById('urlInput');
      if (inp) inp.value = 'https://www.youtube.com/watch?v=HnjTPZRb344';
      const form = document.getElementById('loadForm');
      if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    // Wait for .deck-chapters to appear on Slot 2 with all 5 chapters
    await page.waitForFunction(() => {
      const strip = document.querySelector('.screen-frame[data-slot="1"] .deck-chapters');
      return strip && strip.querySelectorAll('button[data-t]').length >= 5;
    }, null, { timeout: 20000 });
    await page.waitForTimeout(1000);

    const state = await page.evaluate(() => {
      const fr = document.querySelector('.screen-frame[data-slot="1"]');
      const strip = fr && fr.querySelector('.deck-chapters');
      const r = strip ? strip.getBoundingClientRect() : null;
      const frR = fr ? fr.getBoundingClientRect() : null;
      const btns = strip ? Array.from(strip.querySelectorAll('button[data-t]')).map(b => ({
        t: Number(b.dataset.t),
        title: b.dataset.chapterTitle || b.textContent.trim()
      })) : [];
      return {
        stripRect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
        frBottom: frR ? Math.round(frR.bottom) : 0,
        winH: window.innerHeight,
        count: btns.length,
        chapters: btns
      };
    });
    console.log('SLOT2_CHAPTERS:', JSON.stringify(state));
    assert.ok(state.count >= 5, 'Expected >= 5 chapters on Slot 2, got ' + state.count);
    assert.ok(state.stripRect && state.stripRect.h >= 24 && state.stripRect.w > 200, 'Chapter strip must have visible dimensions');
    assert.ok(state.stripRect.y + state.stripRect.h <= state.winH, 'Chapter strip must be inside viewport');

    await page.locator('.screen-frame[data-slot="1"]').screenshot({
      path: path.join(OUT_DIR, '01-slot2-chapters-visible.png'),
      animations: 'disabled'
    });

    // Click "Chapters" button to verify Chapter Browser also shows all 5 chapters
    await page.click('.screen-frame[data-slot="1"] .deck-chapters button.chap-open');
    await page.waitForSelector('#chaptersModal .cp-list li, #chaptersModal .cp-list button', { timeout: 10000 });
    await page.waitForTimeout(500);
    const modalCount = await page.evaluate(() => document.querySelectorAll('#chaptersModal .cp-list button').length);
    console.log('CHAPTER_BROWSER_ROWS:', modalCount);
    assert.ok(modalCount >= 5, 'Chapter browser must show >= 5 rows, got ' + modalCount);

    await page.locator('#chaptersModal .cp-modal').screenshot({
      path: path.join(OUT_DIR, '02-chapter-browser.png'),
      animations: 'disabled'
    });

    assert.equal(errors.length, 0, 'Expected zero console/page errors, got: ' + JSON.stringify(errors));
    console.log('YT_CHAPTERS_SLOT2_UI_PASS');
  } finally {
    try { await app.close(); } catch (_) {}
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('YT_CHAPTERS_SLOT2_UI_FAIL:', e);
  process.exit(1);
});
