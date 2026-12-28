'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'test', 'output', 'dgg-bigscreen');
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
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-dgg-bigscreen-'));
  if (fs.existsSync(realProfile)) copyProfile(realProfile, tmpProfile);

  const { app, page, errors } = await launch({ profile: tmpProfile });
  try {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.evaluate(() => window.DeckStartup && window.DeckStartup.all && window.DeckStartup.all());
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 25000 });
    await page.waitForTimeout(1500);

    // Open DGG bigscreen modal via its real button
    await page.evaluate(() => {
      const b = document.getElementById('dggBsBtn');
      if (b) b.click();
      else if (window.__deck25?.dggStreams) window.__deck25.dggStreams();
    });
    await page.waitForSelector('#dggStreamsModal', { timeout: 15000 });
    // Wait for rows to load (or fallback to checking after fetch)
    await page.waitForFunction(() => document.querySelectorAll('#dggStList tbody tr.dgg-stream').length > 0, null, { timeout: 20000 });
    // Give artwork a moment to resolve and paint
    await page.waitForTimeout(2500);

    const info = await page.evaluate(() => {
      const ths = Array.from(document.querySelectorAll('#dggStList thead th')).map(th => th.textContent.replace(/[↑↓]/g, '').trim());
      const rows = Array.from(document.querySelectorAll('#dggStList tbody tr.dgg-stream'));
      const combos = rows.map(tr => {
        const combo = tr.querySelector('.dgg-avatar-combo');
        const av = tr.querySelector('.dgg-stream-avatar');
        const badge = combo ? combo.querySelector('.dk-plat-badge') : null;
        const br = badge ? badge.getBoundingClientRect() : null;
        return {
          name: tr.querySelector('.lp-m')?.textContent?.trim() || '',
          title: combo?.getAttribute('title') || '',
          hasCombo: !!combo,
          hasAvatar: !!av,
          hasBadge: !!badge,
          badgeW: br ? Math.round(br.width) : 0,
          badgeH: br ? Math.round(br.height) : 0
        };
      });
      const platFilter = document.querySelector('#dggStList .dt-toolbar select, #dggStList select[aria-label*="platform" i]');
      const filterOpts = platFilter ? Array.from(platFilter.options).map(o => o.value) : [];
      return { ths, rowCount: rows.length, sample: combos.slice(0, 6), filterOpts };
    });

    console.log('DGG_INFO:', JSON.stringify(info));
    assert.ok(!info.ths.some(h => /^platform$/i.test(h)), 'Platform column must be removed; got headers: ' + JSON.stringify(info.ths));
    assert.ok(info.rowCount > 0, 'Expected live DGG bigscreen rows');
    assert.ok(info.sample.every(r => r.hasCombo && r.hasAvatar && r.hasBadge && r.badgeW >= 12 && r.badgeH >= 12), 'Every row must render platform+channel combo icon: ' + JSON.stringify(info.sample));
    assert.ok(info.filterOpts.length >= 2, 'Platform filter dropdown must remain functional');

    await page.locator('#dggStreamsModal .ms-modal').screenshot({ path: path.join(OUT_DIR, 'dgg-bigscreen-combo-icon.png'), animations: 'disabled' });

    // Verify All platform filter still works
    const filterVal = info.filterOpts.find(v => v && v !== '');
    if (filterVal) {
      await page.selectOption('#dggStList .dt-toolbar select, #dggStList select[aria-label*="platform" i]', filterVal);
      await page.waitForTimeout(300);
      const filteredCount = await page.locator('#dggStList tbody tr.dgg-stream').count();
      console.log('FILTERED_COUNT:', filterVal, filteredCount);
      assert.ok(filteredCount > 0 && filteredCount <= info.rowCount, 'Platform filter must still filter rows cleanly');
    }

    assert.deepEqual(errors, [], 'Zero page errors expected');
    console.log('DGG_BIGSCREEN_UI_PASS');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('DGG_BIGSCREEN_UI_FAIL:', e);
  process.exitCode = 1;
});
