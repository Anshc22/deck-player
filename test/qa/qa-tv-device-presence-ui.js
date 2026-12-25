'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/tv-device-presence');

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-tv-dev-'));
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-tv-media-'));
  copyRealProfile(profile);

  const realFile = path.join(mediaDir, 'LocalPresent.S01E01.1080p.mkv');
  fs.writeFileSync(realFile, Buffer.alloc(64));
  const realUrl = pathToFileURL(realFile).href;
  const missingUrl = 'file:///Z:/NonExistentLaptopDrive/RemoteOnly.S02E03.1080p.mkv';

  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });

  const pageErrors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', e => pageErrors.push(String(e)));
    await win.setViewportSize({ width: 1600, height: 1000 });
    await win.waitForLoadState('domcontentloaded');
    await win.waitForTimeout(3000);

    // Seed one real local file + one remote-only file played on "ANSH-3050-LAPTOP" into deck_resume_v1
    await win.evaluate(({ realUrl, missingUrl }) => {
      const res = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}');
      res[realUrl] = { u: realUrl, label: 'LocalPresent.S01E01.1080p.mkv', t: 120, dur: 2400, ts: Date.now() };
      res[missingUrl] = { u: missingUrl, label: 'RemoteOnly.S02E03.1080p.mkv', t: 300, dur: 2600, ts: Date.now() - 1000 };
      localStorage.setItem('deck_resume_v1', JSON.stringify(res));
      const dm = JSON.parse(localStorage.getItem('deck_local_device_map_v1') || '{}');
      dm[missingUrl.toLowerCase()] = {
        devices: ['ANSH-3050-LAPTOP'],
        lastDevice: 'ANSH-3050-LAPTOP',
        lastPlayedAt: Date.now() - 1000,
        lastSeenByDevice: { 'ANSH-3050-LAPTOP': Date.now() - 1000 }
      };
      localStorage.setItem('deck_local_device_map_v1', JSON.stringify(dm));
    }, { realUrl, missingUrl });

    // Also verify batch IPC directly
    const batch = await win.evaluate(async ({ realUrl, missingUrl }) => {
      return await window.deck.localExistsBatch([realUrl, missingUrl]);
    }, { realUrl, missingUrl });
    console.log('BATCH_IPC:', JSON.stringify(batch));
    assert.equal(batch.ok, true, 'localExistsBatch must succeed');
    assert.equal(batch.results[realUrl], true, 'real file must report exists=true');
    assert.equal(batch.results[missingUrl], false, 'missing file must report exists=false');
    assert.ok(batch.deviceName && batch.deviceName.length > 0, 'deviceName must be non-empty');

    // Open TV & Local Library and wait for presence check + render
    await win.evaluate(() => { window.__deck25.tvLibraryOpen(); });
    await win.waitForTimeout(800);

    const gridInfo = await win.evaluate(() => {
      const stats = document.getElementById('tvLibStats')?.textContent || '';
      const cards = Array.from(document.querySelectorAll('#tvLibraryModal .tv-show-card')).map(c => ({
        title: c.querySelector('.tv-card-meta strong')?.textContent?.trim() || '',
        missing: c.classList.contains('tv-missing-here'),
        badge: c.querySelector('.tv-card-dev')?.textContent?.trim() || ''
      }));
      return { stats, cards, deviceName: window.__deck25.tvDeviceName() };
    });
    console.log('GRID_ALL:', JSON.stringify(gridInfo));
    const remoteCard = gridInfo.cards.find(c => /RemoteOnly/i.test(c.title));
    const localCard = gridInfo.cards.find(c => /LocalPresent/i.test(c.title));
    assert.ok(remoteCard && remoteCard.missing && remoteCard.badge.includes('ANSH-3050-LAPTOP'), 'RemoteOnly card must be dimmed and badged On ANSH-3050-LAPTOP');
    assert.ok(localCard && !localCard.missing, 'LocalPresent card must be available on this device');
    assert.ok(gridInfo.stats.includes('on ' + gridInfo.deviceName), 'Header stats must show local device availability count');

    await win.screenshot({ path: path.join(OUT, '01-all-devices.png') });

    // Open RemoteOnly detail view and check missing episode row + toast on click
    await win.locator('#tvLibraryModal .tv-show-card', { hasText: 'RemoteOnly' }).click();
    await win.waitForTimeout(300);
    const epInfo = await win.evaluate(() => {
      const row = document.querySelector('#tvLibraryModal .tv-ep-row');
      return {
        missing: row?.classList.contains('tv-missing-here'),
        badge: row?.querySelector('.tv-dev-badge')?.textContent?.trim() || '',
        btnText: row?.querySelector('.tv-ep-play')?.textContent?.trim() || ''
      };
    });
    console.log('REMOTE_EP:', JSON.stringify(epInfo));
    assert.equal(epInfo.missing, true, 'Remote episode row must have tv-missing-here');
    assert.ok(epInfo.badge.includes('ANSH-3050-LAPTOP'), 'Episode badge must name remote device');
    assert.ok(epInfo.btnText.includes('ANSH-3050-LAPTOP'), 'Episode button must indicate remote device');

    await win.locator('#tvLibraryModal .tv-ep-play').first().click();
    await win.waitForTimeout(250);
    await win.screenshot({ path: path.join(OUT, '03-episode-device-badges.png') });

    // Go back and toggle "This device only"
    await win.locator('#tvLibraryModal .tv-back-btn').click();
    await win.waitForTimeout(250);
    await win.locator('#tvLibHereOnly').click();
    await win.waitForTimeout(300);

    const filteredCards = await win.evaluate(() =>
      Array.from(document.querySelectorAll('#tvLibraryModal .tv-show-card .tv-card-meta strong')).map(el => el.textContent.trim())
    );
    console.log('FILTERED_THIS_DEVICE:', JSON.stringify(filteredCards));
    assert.ok(filteredCards.some(t => /LocalPresent/i.test(t)), 'This device only must keep LocalPresent');
    assert.ok(!filteredCards.some(t => /RemoteOnly/i.test(t)), 'This device only must hide RemoteOnly');

    await win.screenshot({ path: path.join(OUT, '02-this-device-only.png') });

    assert.equal(pageErrors.length, 0, 'Zero page errors expected: ' + pageErrors.join('; '));
    console.log('ALL_PASS: TV & Local Library per-device presence checks passed.');
  } finally {
    await app.close().catch(() => {});
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(mediaDir, { recursive: true, force: true }); } catch (_) {}
  }
})();
