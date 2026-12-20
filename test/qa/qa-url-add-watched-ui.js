'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/url-add-fix');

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-url-add-qa-'));
  copyRealProfile(profile);
  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(2500);

  const pageErrors = [];
  win.on('pageerror', e => pageErrors.push(String(e)));

  const watchedUrl = 'https://www.youtube.com/watch?v=sKrPbRl0YPg';
  // Enable both auto-remove-watched flags and mark sKrPbRl0YPg as already watched in the past
  await win.evaluate((u) => {
    localStorage.setItem('deck_queue_autorm', '1');
    localStorage.setItem('deck_play_queue_autorm', '1');
    // Remove from library & queue if present
    const raw = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}');
    if (Array.isArray(raw.items)) {
      raw.items = raw.items.filter(x => !x || !String(x.url || '').includes('sKrPbRl0YPg'));
      localStorage.setItem('deck_yt_queue_v1', JSON.stringify(raw));
    }
    if (window.DeckPlayQueue && window.DeckPlayQueue.has(u)) window.DeckPlayQueue.remove(u, { silent: true });
    // Mark watched with a past timestamp
    const wm = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}');
    wm['yt:sKrPbRl0YPg'] = { first: Date.now() - 60000, last: Date.now() - 30000, done: true, max: 2000, dur: 2000 };
    localStorage.setItem('deck_watched_v1', JSON.stringify(wm));
  }, watchedUrl);

  // Trigger clipboard bar for sKrPbRl0YPg
  await app.evaluate(({ clipboard }, u) => clipboard.writeText(u), watchedUrl);
  await win.evaluate(() => window.dispatchEvent(new Event('focus')));
  await win.waitForTimeout(700);

  const hasClip = await win.locator('.dk-clip-queue').isVisible();
  assert.equal(hasClip, true, 'clipboard bar Add… button should be visible');

  // Open #deckAddMenu and click BOTH Add to Media library and Add to Media queue
  await win.click('.dk-clip-queue');
  await win.waitForTimeout(250);
  await win.click('#deckAddMenu [data-add-dest="library"]');
  await win.waitForTimeout(450); // past 120ms qAutoSweepSoon
  await win.click('#deckAddMenu [data-add-dest="queue"]');
  await win.waitForTimeout(450);

  // Force both watched sweeps explicitly
  const afterSweep = await win.evaluate((u) => {
    const libSwept = window.__deck25 && window.__deck25.qAutoSweep ? window.__deck25.qAutoSweep() : -1;
    const pqSwept  = window.__deck25 && window.__deck25.pqAutoSweep ? window.__deck25.pqAutoSweep() : -1;
    const lib = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}');
    const inLib = (lib.items || []).some(x => x && String(x.url || '').includes('sKrPbRl0YPg'));
    const inPq = !!(window.DeckPlayQueue && window.DeckPlayQueue.has(u));
    const libBtn = document.querySelector('#deckAddMenu [data-add-dest="library"]');
    const pqBtn  = document.querySelector('#deckAddMenu [data-add-dest="queue"]');
    return {
      libSwept, pqSwept, inLib, inPq,
      libPressed: libBtn?.getAttribute('aria-pressed'),
      pqPressed: pqBtn?.getAttribute('aria-pressed'),
      libText: libBtn?.textContent,
      pqText: pqBtn?.textContent,
      errLine: document.getElementById('errorLine')?.textContent || ''
    };
  }, watchedUrl);
  console.log('AFTER_SWEEP:', JSON.stringify(afterSweep));
  await win.screenshot({ path: path.join(OUT, '01-watched-added-both.png') });

  assert.equal(afterSweep.inLib, true, 'already-watched video must stay in Media library after qAutoSweep');
  assert.equal(afterSweep.inPq, true, 'already-watched video must stay in Media queue after pqAutoSweep');
  assert.equal(afterSweep.libPressed, 'true', 'library menu button must stay checked');
  assert.equal(afterSweep.pqPressed, 'true', 'queue menu button must stay checked');
  assert.match(afterSweep.errLine, /Added to Media queue:/, 'errorLine must confirm Media queue add');

  // Also test #queueAddBtn ("Add current") when Slot 1 is empty and #urlInput has a URL
  const url2 = 'https://www.youtube.com/watch?v=9bZkp7q19f0';
  await win.evaluate((u) => {
    const inp = document.getElementById('urlInput');
    if (inp) inp.value = u;
  }, url2);
  await win.click('#queueAddBtn');
  await win.waitForTimeout(300);
  const afterUrlBtn = await win.evaluate(() => {
    const lib = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}');
    return {
      hasUrl2: (lib.items || []).some(x => x && String(x.url || '').includes('9bZkp7q19f0')),
      errLine: document.getElementById('errorLine')?.textContent || ''
    };
  });
  console.log('AFTER_URL_BTN:', JSON.stringify(afterUrlBtn));
  assert.equal(afterUrlBtn.hasUrl2, true, '#queueAddBtn should add #urlInput URL when focused slot is empty');

  assert.equal(pageErrors.length, 0, 'pageErrors: ' + pageErrors.join('; '));
  console.log('URL_ADD_FIX_QA: PASS');
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });