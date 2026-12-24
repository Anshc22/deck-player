'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test', 'output', 'group-toggle-no-ghosting');
const LIVE_PROFILE = path.join(process.env.APPDATA || '', 'Deck');

function copyRealProfile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-prof-noghost-'));
  const skip = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'Service Worker', 'blob_storage', 'Crashpad', 'IndexedDB']);
  if (fs.existsSync(LIVE_PROFILE)) {
    for (const ent of fs.readdirSync(LIVE_PROFILE, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      try { fs.cpSync(path.join(LIVE_PROFILE, ent.name), path.join(dir, ent.name), { recursive: true, force: true }); } catch (_) {}
    }
  }
  return dir;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = copyRealProfile();
  const errors = [];
  const app = await electron.launch({
    args: [ROOT, `--user-data-dir=${profile}`, '--mute-audio'],
    env: { ...process.env, DECK_SILENT_QA: '1' }
  });
  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => errors.push(String(e && e.message || e)));
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
    await page.setViewportSize({ width: 1600, height: 1000 });

    await page.evaluate(() => {
      if (document.body.classList.contains('queue-hidden')) document.getElementById('queueToggleBtn')?.click();
      window.__deck25?.listGroupMode?.('queue', 'platform');
    });
    const ytHead = page.locator('#queueList > .lg-head.lg-plat').filter({ hasText: 'YouTube' }).first();
    await ytHead.waitFor({ state: 'visible', timeout: 15000 });
    // Ensure YouTube platform group is expanded
    const ytClosed = await ytHead.evaluate(el => el.classList.contains('lg-closed'));
    if (ytClosed) await ytHead.click();
    await page.waitForTimeout(150);

    const chanHeads = page.locator('#queueList > .lg-head.lg-chan:not(.lg-hidden)');
    const chanCount = await chanHeads.count();
    assert.ok(chanCount >= 2, `Need at least 2 channel groups, found ${chanCount}`);

    // Open the 2nd channel group so there is an open .queue-item below the 1st channel group
    const secondClosed = await chanHeads.nth(1).evaluate(el => el.classList.contains('lg-closed'));
    if (secondClosed) await chanHeads.nth(1).click();
    // Ensure 1st channel group starts closed
    const firstClosed = await chanHeads.nth(0).evaluate(el => el.classList.contains('lg-closed'));
    if (!firstClosed) await chanHeads.nth(0).click();
    await page.waitForTimeout(150);

    await page.locator('#queuePanel').screenshot({ path: path.join(OUT, '01-group-closed.png') });

    // Record exact .lg-head node references and initial motion stats
    const before = await page.evaluate(() => {
      const box = document.getElementById('queueList');
      window.__qaHeads = [...box.querySelectorAll(':scope > .lg-head')];
      window.__qaHeadMutations = 0;
      window.__qaObs = new MutationObserver(muts => {
        for (const m of muts) {
          for (const n of [...m.addedNodes, ...m.removedNodes]) {
            if (n.nodeType === 1 && n.classList.contains('lg-head')) window.__qaHeadMutations++;
          }
        }
      });
      window.__qaObs.observe(box, { childList: true });
      return window.__deck25.listMotionStats().queue;
    });

    // Click 1st channel group to OPEN it and immediately sample transforms/animations/overlaps
    await chanHeads.nth(0).click();
    const onOpen = await page.evaluate(() => {
      const box = document.getElementById('queueList');
      const heads = [...box.querySelectorAll(':scope > .lg-head')];
      const sameNodes = heads.length === window.__qaHeads.length && heads.every((h, i) => h === window.__qaHeads[i]);
      const visItems = [...box.querySelectorAll(':scope > .queue-item:not(.lg-hidden)')];
      const transformed = visItems.filter(el => {
        const t = getComputedStyle(el).transform;
        return t && t !== 'none';
      }).length;
      const anims = visItems.reduce((n, el) => n + el.getAnimations().filter(a => a.id?.startsWith('deck-list-')).length, 0);
      const visHeads = heads.filter(h => !h.classList.contains('lg-hidden'));
      let overlaps = 0;
      for (const it of visItems) {
        const ir = it.getBoundingClientRect();
        if (!ir.height) continue;
        for (const h of visHeads) {
          const hr = h.getBoundingClientRect();
          if (!hr.height) continue;
          if (ir.top < hr.bottom - 1 && ir.bottom > hr.top + 1) overlaps++;
        }
      }
      return {
        sameNodes,
        headMutations: window.__qaHeadMutations,
        transformed,
        anims,
        overlaps,
        visItemCount: visItems.length,
        motion: window.__deck25.listMotionStats().queue
      };
    });

    await page.locator('#queuePanel').screenshot({ path: path.join(OUT, '02-group-opened.png') });

    // Click 1st channel group again to CLOSE it and check again
    await chanHeads.nth(0).click();
    const onClose = await page.evaluate(() => {
      const box = document.getElementById('queueList');
      const heads = [...box.querySelectorAll(':scope > .lg-head')];
      const sameNodes = heads.length === window.__qaHeads.length && heads.every((h, i) => h === window.__qaHeads[i]);
      const visItems = [...box.querySelectorAll(':scope > .queue-item:not(.lg-hidden)')];
      const transformed = visItems.filter(el => {
        const t = getComputedStyle(el).transform;
        return t && t !== 'none';
      }).length;
      const anims = visItems.reduce((n, el) => n + el.getAnimations().filter(a => a.id?.startsWith('deck-list-')).length, 0);
      window.__qaObs?.disconnect();
      return {
        sameNodes,
        headMutations: window.__qaHeadMutations,
        transformed,
        anims,
        motion: window.__deck25.listMotionStats().queue
      };
    });

    console.log('OPEN_CHECK', JSON.stringify(onOpen));
    console.log('CLOSE_CHECK', JSON.stringify(onClose));
    assert.equal(onOpen.sameNodes, true, 'Opening group must reuse existing .lg-head nodes without recreating them');
    assert.equal(onOpen.headMutations, 0, 'Opening group must cause 0 .lg-head DOM removals/additions');
    assert.equal(onOpen.transformed, 0, 'Opening group must not FLIP-transform .queue-item rows');
    assert.equal(onOpen.anims, 0, 'Opening group must not start deck-list-* animations');
    assert.equal(onOpen.overlaps, 0, 'No visible .queue-item may overlap a .lg-head');
    assert.equal(onOpen.motion.moved, before.moved, 'listMotion moved count must not increase on group open');
    assert.equal(onOpen.motion.ghosts, 0, 'Zero motion ghosts on group open');
    assert.equal(onClose.sameNodes, true, 'Closing group must reuse existing .lg-head nodes');
    assert.equal(onClose.headMutations, 0, 'Closing group must cause 0 .lg-head DOM removals/additions');
    assert.equal(onClose.transformed, 0, 'Closing group must not FLIP-transform .queue-item rows');
    assert.equal(onClose.anims, 0, 'Closing group must not start deck-list-* animations');
    assert.equal(onClose.motion.moved, before.moved, 'listMotion moved count must not increase on group close');

    // Hard reload check
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });
    assert.deepEqual(errors, [], 'Zero renderer errors');
    console.log('PASS qa-group-toggle-no-ghosting-ui (0 errors)');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
