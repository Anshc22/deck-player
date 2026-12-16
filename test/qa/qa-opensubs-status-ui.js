'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/opensubs-status');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-os-status-'));
  const app = await _electron.launch({
    args: [ROOT, '--user-data-dir=' + profile],
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' },
    timeout: 120000
  });
  const errs = [];
  try {
    await app.evaluate(({ ipcMain }) => {
      globalThis.__osDlCalls = [];
      const mockItems = [
        { id: '1', attributes: { release: 'fool.night.s01e01.1080p.web.h264-sugoiforced', language: 'en', download_count: 1556, from_trusted: true, fps: 23.976, files: [{ file_id: 9001, file_name: 'a.srt' }] } },
        { id: '2', attributes: { release: 'fool.night.s01e01.Japanese.1080p.web.h264-sugoi', language: 'en', download_count: 423, from_trusted: true, fps: 23.976, files: [{ file_id: 9002, file_name: 'b.srt' }] } },
        { id: '3', attributes: { release: 'Fool.Night.2026.S01E01.Red.Spider.Lily.WEB-DOLORES.en[sdh]', language: 'en', download_count: 4, from_trusted: true, hearing_impaired: true, files: [{ file_id: 9003, file_name: 'c.srt' }] } }
      ];
      ipcMain.removeHandler('subs-os-search');
      ipcMain.handle('subs-os-search', async () => ({
        ok: true, status: 200, data: { total_count: 3, total_pages: 1, data: mockItems }
      }));
      ipcMain.removeHandler('subs-os-download');
      ipcMain.handle('subs-os-download', async (_e, opts) => {
        globalThis.__osDlCalls.push(opts.fileId);
        return { ok: true, text: '1\n00:00:01,000 --> 00:00:04,000\nSample cue for ' + opts.fileId + '\n', remaining: 19 };
      });
    });

    const page = await app.firstWindow();
    page.on('pageerror', e => errs.push(e.message));
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 120000 });
    await sleep(600);

    await page.evaluate(() => {
      localStorage.setItem('deck_subs_v1', JSON.stringify({ auto: true, key: 'test-os-key', lang: 'en', saveSidecar: false, limit: 10 }));
      localStorage.removeItem('deck_os_downloaded_v1');
      const scr = document.querySelector('#players .frame .screen') || document.querySelector('.screen');
      if (!scr) throw new Error('Slot screen not found');
      scr.innerHTML = '';
      const v = document.createElement('video');
      v.className = 'nv-main';
      v._plFile = 'C:\\Videos\\Fool.Night.S01E01.1080p.mkv';
      scr.appendChild(v);
      window.__deck25.subOpen();
    });
    await sleep(300);

    await page.fill('#subQ', 'Fool Night');
    await page.click('#subSearchForm button[type="submit"]');
    await page.waitForSelector('#subResults .sub-row[data-k="2"]', { timeout: 10000 });

    // 1. Click row 0 -> downloads once -> becomes "Currently using"
    await page.click('#subResults .sub-row[data-k="0"] .sub-dl');
    await page.waitForFunction(() => document.querySelector('#subResults .sub-row[data-k="0"] .sub-dl')?.dataset.subState === 'using', null, { timeout: 10000 });

    // 2. Click row 1 -> downloads once -> row 1 is "Currently using", row 0 becomes "Downloaded"
    await page.click('#subResults .sub-row[data-k="1"] .sub-dl');
    await page.waitForFunction(() =>
      document.querySelector('#subResults .sub-row[data-k="1"] .sub-dl')?.dataset.subState === 'using' &&
      document.querySelector('#subResults .sub-row[data-k="0"] .sub-dl')?.dataset.subState === 'ready',
      null, { timeout: 10000 }
    );

    const dlCallsMid = await app.evaluate(() => globalThis.__osDlCalls.slice());
    const rowsMid = await page.evaluate(() => Array.from(document.querySelectorAll('#subResults .sub-row')).map(r => ({
      state: r.querySelector('.sub-dl')?.dataset.subState,
      text: r.querySelector('.sub-dl')?.textContent?.trim(),
      disabled: !!r.querySelector('.sub-dl')?.disabled
    })));
    await page.locator('#subResults').screenshot({ path: path.join(OUT, '01-opensubs-states.png'), animations: 'disabled' });

    assert.deepEqual(dlCallsMid, [9001, 9002]);
    assert.equal(rowsMid[0].state, 'ready');
    assert.equal(rowsMid[0].text, 'Downloaded');
    assert.equal(rowsMid[0].disabled, false);
    assert.equal(rowsMid[1].state, 'using');
    assert.equal(rowsMid[1].text, 'Currently using');
    assert.equal(rowsMid[1].disabled, true);
    assert.equal(rowsMid[2].state, 'download');
    assert.equal(rowsMid[2].text, 'Use');

    // 3. Click row 0 ("Downloaded") -> switches back WITHOUT calling subsOsDownload again!
    await page.click('#subResults .sub-row[data-k="0"] .sub-dl');
    await page.waitForFunction(() =>
      document.querySelector('#subResults .sub-row[data-k="0"] .sub-dl')?.dataset.subState === 'using' &&
      document.querySelector('#subResults .sub-row[data-k="1"] .sub-dl')?.dataset.subState === 'ready',
      null, { timeout: 10000 }
    );
    const dlCallsAfter = await app.evaluate(() => globalThis.__osDlCalls.slice());
    assert.deepEqual(dlCallsAfter, [9001, 9002], 'Switching to already-downloaded subtitle must not re-download');

    // 4. Turn subtitles Off -> both downloaded rows show "Downloaded" (not "Use")
    await page.click('#subList .sub-track[data-r="off"]');
    await page.waitForFunction(() =>
      document.querySelector('#subResults .sub-row[data-k="0"] .sub-dl')?.dataset.subState === 'ready' &&
      document.querySelector('#subResults .sub-row[data-k="1"] .sub-dl')?.dataset.subState === 'ready',
      null, { timeout: 10000 }
    );
    assert.equal(errs.length, 0, 'Expected 0 page errors, got: ' + errs.join('; '));
    console.log('PASS qa-opensubs-status-ui:', JSON.stringify({ dlCalls: dlCallsAfter, rowsMid }));
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => {
  console.error('FAIL qa-opensubs-status-ui:', e);
  process.exit(1);
});
