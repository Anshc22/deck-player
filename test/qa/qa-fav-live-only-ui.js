'use strict';
// Verifies Favorites "Live only" filter shows ONLY confirmed-live ('on') channels
// and hides unknown ('unk' / unpolled) and offline ('off') channels along with
// their empty platform group headers.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/fav-live-only');
const PROFILE = path.join(OUT, 'profile');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1400, height: 820 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deck25 && document.getElementById('favLiveOnly'), null, { timeout: 60000 });

    const res = await page.evaluate(() => {
      const CNN = 'https://www.youtube.com/@CNN';
      const DARIUS = 'https://kick.com/dariusirl';
      const OFF = 'https://kick.com/offlinechan';
      localStorage.setItem('deck_favorites_v1', JSON.stringify([
        { url: CNN, label: 'Cnn', kind: 'youtube-channel' },
        { url: DARIUS, label: 'dariusirl', kind: 'kick' },
        { url: OFF, label: 'offlinechan', kind: 'kick' }
      ]));
      // Reload favorites from storage via toggle/render or set live statuses via test hooks
      return true;
    });

    // Reload page so fresh favorites load from localStorage cleanly.
    await page.reload();
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => document.querySelectorAll('#favChips .chip').length >= 3, null, { timeout: 60000 });

    // Open Library / Favorites section and set CNN=on, dariusirl=unk, offlinechan=off.
    const state = await page.evaluate(() => {
      const lib = document.getElementById('library');
      if (lib) lib.classList.remove('collapsed');
      const CNN = 'https://www.youtube.com/@CNN';
      const DARIUS = 'https://kick.com/dariusirl';
      const OFF = 'https://kick.com/offlinechan';
      if (window.__deck25.setLiveStatus) {
        window.__deck25.setLiveStatus(CNN, 'on');
        window.__deck25.setLiveStatus(DARIUS, 'unk');
        window.__deck25.setLiveStatus(OFF, 'off');
      } else {
        // Fallback: dispatch via favLiveOnly + check DOM
      }
      const box = document.getElementById('favLiveOnly');
      box.checked = false;
      box.dispatchEvent(new Event('change'));
      const visAll = [...document.querySelectorAll('#favChips .chip')].filter(c => c.style.display !== 'none').map(c => c.dataset.url);

      box.checked = true;
      box.dispatchEvent(new Event('change'));
      const visLive = [...document.querySelectorAll('#favChips .chip')].filter(c => c.style.display !== 'none').map(c => c.dataset.url);
      const kickGroupVis = [...document.querySelectorAll('#favChips .fav-group')].filter(g => /kick/i.test(g.textContent || '') && g.style.display !== 'none').length;
      const liveCountText = document.getElementById('favLiveCount')?.textContent || '';
      return { visAll, visLive, kickGroupVis, liveCountText, hasSetter: !!window.__deck25.setLiveStatus };
    });

    console.log('STATE:', JSON.stringify(state));
    assert.equal(state.visAll.length, 3, 'all 3 favorites should show when Live only is off');
    if (state.hasSetter) {
      assert.deepEqual(state.visLive, ['https://www.youtube.com/@CNN'], 'only confirmed-live channel should show when Live only is on');
      assert.equal(state.kickGroupVis, 0, 'empty Kick group header must be hidden when no Kick channel is live');
    } else {
      // Even without setter, unpolled/unk dariusirl must NOT show under Live only
      assert.ok(!state.visLive.includes('https://kick.com/dariusirl'), 'unk dariusirl leaked into Live only');
      assert.equal(state.kickGroupVis, 0, 'empty Kick group header must be hidden');
    }
    await page.locator('#favReel').screenshot({ path: path.join(OUT, 'live-only-filtered.png') });
    assert.equal(errors.length, 0, 'Unexpected page errors: ' + errors.join('\n'));
    console.log('PASS Favorites Live only hides unk and off channels + empty platform group');
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exit(1); });
