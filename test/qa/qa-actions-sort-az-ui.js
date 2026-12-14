'use strict';

require('./lib/silent-electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'test', 'output', 'actions-sort-az');

function isSortedAz(list) {
  for (let i = 1; i < list.length; i++) {
    if (list[i - 1].localeCompare(list[i], undefined, { sensitivity: 'base' }) > 0) return false;
  }
  return true;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sort-az-qa-'));
  const { app, page, errors } = await launch({ profile: profDir });
  try {
    await page.waitForFunction(() => !!document.getElementById('moreBtn') && !!document.getElementById('moreMenu'), { timeout: 20000 });
    await page.evaluate(() => {
      if (window.DeckStartup && typeof window.DeckStartup.all === 'function') window.DeckStartup.all();
      localStorage.setItem('deck_actions_sort_az', '0');
    });
    await page.waitForTimeout(250);

    // 1. Open More menu, toggle A-Z, verify menu stays open and every section is sorted A-Z
    await page.locator('#moreBtn').click();
    await page.waitForSelector('#moreMenu.open');
    await page.waitForTimeout(150);

    const sortBtn = page.locator('#moreMenu .more-sort-btn');
    assert.strictEqual(await sortBtn.getAttribute('aria-pressed'), 'false', 'A-Z starts off');
    await sortBtn.click();
    await page.waitForTimeout(180);

    const moreOpenAfterToggle = await page.evaluate(() => document.getElementById('moreMenu').classList.contains('open'));
    assert.strictEqual(moreOpenAfterToggle, true, 'clicking A-Z toggle must keep More menu open');
    assert.strictEqual(await sortBtn.getAttribute('aria-pressed'), 'true', 'A-Z toggle must be active');

    const moreSections = await page.evaluate(() => {
      const labelOf = (el) => {
        if (el.id === 'netPill') return 'Measure speed now';
        return String(el.textContent || '').replace(/^[^A-Za-z0-9]+/, '').trim() || String(el.textContent || '').trim();
      };
      return Array.from(document.querySelectorAll('#moreMenu .menu-section:not(.menu-sec-extra):not(.menu-sec-empty)')).map((sec) => ({
        name: (sec.querySelector('.menu-group-label')?.textContent || '').trim(),
        items: Array.from(sec.querySelectorAll(':scope > button')).filter(b => b.style.display !== 'none' && !b.hidden).map(labelOf)
      })).filter(s => s.items.length >= 2);
    });
    assert.ok(moreSections.length >= 4, 'expected at least 4 populated More menu sections, got ' + moreSections.length);
    for (const sec of moreSections) {
      assert.ok(isSortedAz(sec.items), `More menu section "${sec.name}" not sorted A-Z: ${sec.items.join(' | ')}`);
    }
    await page.locator('#moreMenu').screenshot({ path: path.join(OUT, '01-more-menu-sorted-az.png'), animations: 'disabled' });

    // Close More menu
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);

    // 2. Hard reload: A-Z preference persists across reload
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.getElementById('moreBtn') && !!document.querySelector('#moreMenu .more-sort-btn'), { timeout: 20000 });
    await page.evaluate(() => { if (window.DeckStartup && typeof window.DeckStartup.all === 'function') window.DeckStartup.all(); });
    await page.waitForTimeout(250);
    assert.strictEqual(await page.locator('#moreMenu .more-sort-btn').getAttribute('aria-pressed'), 'true', 'A-Z must persist after hard reload');

    // 3. Command Palette (Ctrl+K): synced A-Z toggle and sorted within sections
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#palette.open');
    await page.waitForTimeout(200);
    assert.strictEqual(await page.locator('#paletteSortAz').getAttribute('aria-pressed'), 'true', 'Palette A-Z toggle synced');
    const palSections = await page.evaluate(() => {
      const out = [];
      let cur = null;
      for (const el of document.getElementById('paletteList').children) {
        if (el.classList.contains('pal-sec')) {
          cur = { name: el.textContent.trim(), items: [] };
          out.push(cur);
        } else if (el.classList.contains('palette-item') && cur) {
          cur.items.push(el.textContent.replace(/^[^A-Za-z0-9]+/, '').trim());
        }
      }
      return out.filter(s => s.items.length >= 2);
    });
    assert.ok(palSections.length >= 1, 'expected at least 1 populated Command Palette section');
    for (const sec of palSections) {
      assert.ok(isSortedAz(sec.items), `Palette section "${sec.name}" not sorted A-Z: ${sec.items.join(' | ')}`);
    }
    await page.locator('#palette .palette').screenshot({ path: path.join(OUT, '02-palette-sorted-az.png'), animations: 'disabled' });
    await page.locator('#paletteClose').click();
    await page.waitForTimeout(120);

    // 4. Settings -> Keyboard shortcuts: synced A-Z toggle and sorted within .sc-group sections
    await page.keyboard.press('Control+/');
    await page.waitForSelector('#settingsModal.open');
    await page.waitForFunction(() => document.querySelectorAll('#shortcutList .shortcut-row').length > 10, { timeout: 10000 });
    await page.waitForTimeout(150);
    assert.strictEqual(await page.locator('#shortcutsSortAz').getAttribute('aria-pressed'), 'true', 'Shortcuts A-Z toggle synced');
    const scGroups = await page.evaluate(() => {
      const out = [];
      let cur = null;
      for (const el of document.getElementById('shortcutList').children) {
        if (el.classList.contains('sc-group')) {
          cur = { name: el.textContent.trim(), items: [] };
          out.push(cur);
        } else if (el.classList.contains('shortcut-row') && cur) {
          cur.items.push((el.querySelector('.sc-label')?.textContent || '').trim());
        }
      }
      return out.filter(g => g.items.length >= 2);
    });
    assert.ok(scGroups.length >= 5, 'expected at least 5 shortcut groups');
    for (const g of scGroups) {
      assert.ok(isSortedAz(g.items), `Shortcut group "${g.name}" not sorted A-Z: ${g.items.join(' | ')}`);
    }
    await page.locator('#settingsModal .modal').screenshot({ path: path.join(OUT, '03-shortcuts-sorted-az.png'), animations: 'disabled' });

    // 4b. Settings sidebar nav, General rows, and Appearance theme optgroup sorted A-Z
    assert.strictEqual(await page.locator('#settingsSortAz').getAttribute('aria-pressed'), 'true', 'Settings A-Z toggle synced');
    const setCheck = await page.evaluate(() => {
      const navItems = Array.from(document.querySelectorAll('#settingsModal .set-nav-item span')).map(s => s.textContent.trim());
      const genBtn = Array.from(document.querySelectorAll('#settingsModal .set-nav-item')).find(b => b.textContent.trim() === 'General');
      if (genBtn) genBtn.click();
      const modal = document.querySelector('#settingsModal > .set-shell > .modal');
      const genRows = [];
      for (const el of modal.children) {
        if (!el.classList.contains('set-page-hidden') && el.classList.contains('row') && !el.classList.contains('set-info')) {
          const lab = el.querySelector('label');
          if (lab) {
            const c = lab.cloneNode(true);
            c.querySelectorAll('.set-hint, small, input, select, button').forEach(n => n.remove());
            genRows.push(c.textContent.replace(/\s+/g, ' ').trim());
          }
        }
      }
      const darkThemes = Array.from(document.querySelectorAll('#setTheme optgroup[label="Dark"] option')).map(o => o.textContent.trim());
      return { navItems, genRows, darkThemes };
    });
    await page.waitForTimeout(150);
    assert.ok(setCheck.navItems.length >= 10, 'expected >= 10 Settings nav items');
    assert.ok(isSortedAz(setCheck.navItems), 'Settings nav not sorted A-Z: ' + setCheck.navItems.join(' | '));
    assert.ok(setCheck.genRows.length >= 6, 'expected >= 6 General rows');
    assert.ok(isSortedAz(setCheck.genRows), 'Settings General rows not sorted A-Z: ' + setCheck.genRows.join(' | '));
    assert.ok(setCheck.darkThemes.length >= 10, 'expected >= 10 Dark themes');
    assert.ok(isSortedAz(setCheck.darkThemes), 'Dark themes not sorted A-Z: ' + setCheck.darkThemes.slice(0, 10).join(' | '));
    await page.locator('#settingsModal .set-shell').screenshot({ path: path.join(OUT, '04-settings-general-sorted-az.png'), animations: 'disabled' });
    // Jump back to Keyboard shortcuts so #cheatBtn is visible for step 5
    await page.evaluate(() => {
      const kb = Array.from(document.querySelectorAll('#settingsModal .set-nav-item')).find(b => b.textContent.trim() === 'Keyboard shortcuts');
      if (kb) kb.click();
    });
    await page.waitForTimeout(120);

    // 5. Keyboard cheat sheet: synced A-Z and toggling off propagates back to Settings + More menu
    await page.locator('#cheatBtn').click();
    await page.waitForSelector('#cheatModal.open');
    await page.waitForTimeout(150);
    assert.strictEqual(await page.locator('#cheatSortAz').getAttribute('aria-pressed'), 'true', 'Cheat sheet A-Z toggle synced');
    const cheatGroups = await page.evaluate(() => {
      const out = [];
      let cur = null;
      for (const el of document.getElementById('cheatBody').children) {
        if (el.classList.contains('settings-section')) {
          cur = { name: el.textContent.trim(), items: [] };
          out.push(cur);
        } else if (el.classList.contains('shortcut-row') && cur) {
          cur.items.push((el.querySelector('.sc-label')?.textContent || '').trim());
        }
      }
      return out.filter(g => g.items.length >= 2);
    });
    assert.ok(cheatGroups.length >= 5, 'expected at least 5 cheat sheet groups');
    for (const g of cheatGroups) {
      assert.ok(isSortedAz(g.items), `Cheat sheet group "${g.name}" not sorted A-Z: ${g.items.join(' | ')}`);
    }
    await page.locator('#cheatSortAz').click();
    await page.waitForTimeout(120);
    assert.strictEqual(await page.locator('#cheatSortAz').getAttribute('aria-pressed'), 'false', 'Cheat sheet A-Z toggled off');
    assert.strictEqual(await page.locator('#shortcutsSortAz').getAttribute('aria-pressed'), 'false', 'Shortcuts A-Z synced off');
    assert.strictEqual(await page.locator('#moreMenu .more-sort-btn').getAttribute('aria-pressed'), 'false', 'More menu A-Z synced off');

    assert.strictEqual(errors.length, 0, 'Page errors: ' + errors.join('; '));
    console.log(`PASS qa-actions-sort-az-ui (More: ${moreSections.length} sections, Palette: ${palSections.length} sections, Shortcuts: ${scGroups.length} groups, Cheat sheet: ${cheatGroups.length} groups, reload + sync, 0 errors)`);
  } finally {
    await app.close();
    try { fs.rmSync(profDir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((err) => {
  console.error('FAIL qa-actions-sort-az-ui:', err);
  process.exit(1);
});
