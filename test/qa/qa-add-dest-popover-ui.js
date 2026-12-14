'use strict';
// Verifies the "+" add button opens a two-option popover (Media library + Media queue)
// that stays open when clicking either option so both can be toggled without reopening.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/add-dest-popover');
const PROFILE = path.join(OUT, 'profile');
const URL1 = 'https://www.youtube.com/watch?v=96B_JkC3Fnc';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1400, height: 820 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deck25 && window.__deck25.qaQueueBtn && window.DeckPlayQueue, null, { timeout: 60000 });

    // Mount a card-like container with a bound "+" button and test click flow.
    await page.evaluate((u) => {
      window.DeckPlayQueue.clear();
      window.__deck25.qaQueueBtn(u);
      const b = document.querySelector('.qa-qbtn');
      Object.assign(b.style, { position: 'fixed', top: '120px', left: '260px', zIndex: '2000', width: '32px', height: '32px' });
    }, URL1);

    const btn = page.locator('.qa-qbtn');
    await btn.click();
    await page.waitForSelector('#deckAddMenu.open', { timeout: 4000 });

    // Verify both options exist and are initially unchecked.
    const init = await page.evaluate(() => ({
      open: !document.getElementById('deckAddMenu').hidden,
      libText: document.querySelector('#deckAddMenu [data-add-dest="library"]')?.textContent?.trim(),
      pqText: document.querySelector('#deckAddMenu [data-add-dest="queue"]')?.textContent?.trim(),
    }));
    assert.equal(init.open, true);
    assert.ok(init.libText.includes('Add to Media library'), init.libText);
    assert.ok(init.pqText.includes('Add to Media queue'), init.pqText);

    // Click "Add to Media library" -> popover MUST stay open!
    await page.locator('#deckAddMenu [data-add-dest="library"]').click();
    await page.waitForTimeout(150);
    const afterLib = await page.evaluate((u) => ({
      stillOpen: !document.getElementById('deckAddMenu').hidden && document.getElementById('deckAddMenu').classList.contains('open'),
      libPressed: document.querySelector('#deckAddMenu [data-add-dest="library"]')?.getAttribute('aria-pressed'),
      pqPressed: document.querySelector('#deckAddMenu [data-add-dest="queue"]')?.getAttribute('aria-pressed'),
      inPq: window.DeckPlayQueue.has(u),
      btnText: document.querySelector('.qa-qbtn')?.textContent?.trim(),
    }), URL1);
    assert.equal(afterLib.stillOpen, true, 'popover closed after clicking Add to Media library');
    assert.equal(afterLib.libPressed, 'true');
    assert.equal(afterLib.pqPressed, 'false');
    assert.equal(afterLib.inPq, false);
    assert.equal(afterLib.btnText, '✓');

    // Immediately click "Add to Media queue" -> popover MUST STILL stay open!
    await page.locator('#deckAddMenu [data-add-dest="queue"]').click();
    await page.waitForTimeout(150);
    const afterPq = await page.evaluate((u) => ({
      stillOpen: !document.getElementById('deckAddMenu').hidden && document.getElementById('deckAddMenu').classList.contains('open'),
      libPressed: document.querySelector('#deckAddMenu [data-add-dest="library"]')?.getAttribute('aria-pressed'),
      pqPressed: document.querySelector('#deckAddMenu [data-add-dest="queue"]')?.getAttribute('aria-pressed'),
      inPq: window.DeckPlayQueue.has(u),
    }), URL1);
    assert.equal(afterPq.stillOpen, true, 'popover closed after clicking Add to Media queue');
    assert.equal(afterPq.libPressed, 'true');
    assert.equal(afterPq.pqPressed, 'true');
    assert.equal(afterPq.inPq, true);

    await page.screenshot({ path: path.join(OUT, 'popover-both-checked.png'), clip: { x: 80, y: 100, width: 320, height: 180 } });

    // Click outside -> popover closes.
    await page.mouse.click(20, 20);
    await page.waitForTimeout(150);
    const closed = await page.evaluate(() => document.getElementById('deckAddMenu').hidden);
    assert.equal(closed, true, 'clicking outside did not close popover');

    // Test bulk two-option popover via Library Bulk bar (#15) and More video sources (#16) + Playlists (#2).
    const URL2 = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const URL3 = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

    // Surface #15: Library bulk-select toolbar offers both Media queue and Media library.
    const bulkLabels = await page.evaluate(() => {
      const bars = [...document.querySelectorAll('.deck-bulk-acts')];
      return bars.map(b => [...b.querySelectorAll('button')].map(x => x.textContent.trim()));
    });
    assert.ok(bulkLabels.some(btns => btns.includes('Media queue') && btns.includes('Media library')), 'Bulk bar missing Media queue / Media library: ' + JSON.stringify(bulkLabels));

    // Surface #16: More video sources modal -> "+ Add…" opens #deckAddMenu with both destinations.
    await page.evaluate((u) => {
      window.DeckPlayQueue.clear();
      window.__deck25.sourceHub();
      const inp = document.getElementById('sourceUrl');
      if (inp) inp.value = u;
    }, URL2);
    await page.locator('#sourceQueue').click();
    await page.waitForSelector('#deckAddMenu.open', { timeout: 4000 });
    await page.locator('#deckAddMenu [data-add-dest="queue"]').click();
    await page.waitForTimeout(150);
    const hubInPq = await page.evaluate((u) => window.DeckPlayQueue.has(u), URL2);
    assert.equal(hubInPq, true, 'More video sources did not add to Media queue');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    if (await page.locator('#sourceClose').isVisible()) await page.locator('#sourceClose').click();
    await page.waitForTimeout(150);

    // Surface #2: Playlists modal -> "Add all…" opens bulk popover (deckAddManyMenuOpen).
    await page.evaluate(([u2, u3]) => {
      window.DeckPlayQueue.clear();
      localStorage.setItem('deck_playlists_v1', JSON.stringify({
        'QA Mix': [{ url: u2, label: 'QA Video 2' }, { url: u3, label: 'QA Video 3' }]
      }));
    }, [URL2, URL3]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deck25 && window.DeckPlayQueue, null, { timeout: 60000 });
    await page.waitForSelector('.pl-card[data-pl-card="QA Mix"]', { timeout: 10000 });
    await page.locator('.pl-card[data-pl-card="QA Mix"]').click();
    await page.waitForSelector('.pl-w-queue', { timeout: 4000 });
    await page.locator('.pl-w-queue').click();
    await page.waitForSelector('#deckAddMenu.open', { timeout: 4000 });
    const bulkInit = await page.evaluate(() => ({
      lib: document.querySelector('#deckAddMenu [data-add-dest="library"]')?.textContent?.trim(),
      pq: document.querySelector('#deckAddMenu [data-add-dest="queue"]')?.textContent?.trim(),
    }));
    assert.ok(bulkInit.lib.includes('2') && bulkInit.lib.includes('Media library'), 'Bulk lib label: ' + bulkInit.lib);
    assert.ok(bulkInit.pq.includes('2') && bulkInit.pq.includes('Media queue'), 'Bulk pq label: ' + bulkInit.pq);
    await page.locator('#deckAddMenu [data-add-dest="library"]').click();
    await page.waitForTimeout(150);
    await page.locator('#deckAddMenu [data-add-dest="queue"]').click();
    await page.waitForTimeout(150);
    const bulkAfter = await page.evaluate(([u2, u3]) => ({
      stillOpen: !document.getElementById('deckAddMenu').hidden,
      libPressed: document.querySelector('#deckAddMenu [data-add-dest="library"]')?.getAttribute('aria-pressed'),
      pqPressed: document.querySelector('#deckAddMenu [data-add-dest="queue"]')?.getAttribute('aria-pressed'),
      pqHasBoth: window.DeckPlayQueue.has(u2) && window.DeckPlayQueue.has(u3),
    }), [URL2, URL3]);
    assert.equal(bulkAfter.stillOpen, true, 'Bulk popover closed prematurely');
    assert.equal(bulkAfter.libPressed, 'true');
    assert.equal(bulkAfter.pqPressed, 'true');
    assert.equal(bulkAfter.pqHasBoth, true, 'Bulk add to Media queue failed');
    await page.screenshot({ path: path.join(OUT, 'bulk-popover-both-checked.png') });

    assert.equal(errors.length, 0, 'Unexpected page errors: ' + errors.join('\n'));
    console.log('PASS single + bulk 2-option destination popovers & updated surfaces verified');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exit(1); });
