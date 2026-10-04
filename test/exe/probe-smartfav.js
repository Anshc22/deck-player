// Smart favorites: suggested vs radar, add, dismiss, threshold.
// Run: node test/exe/probe-smartfav.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-smartfav-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const errs = [];
  page.on('pageerror', (e) => { errs.push(String((e && e.message) || e).slice(0, 200)); });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      try {
        localStorage.setItem('deck_viewed_channels_v1', JSON.stringify({
          'twitch:lirik': { platform: 'twitch', id: 'lirik', name: 'LIRIK', secs: 1500, last: Date.now() - 3600000, first: Date.now() - 86400000 },
          'kick:destiny': { platform: 'kick', id: 'destiny', name: 'Destiny', secs: 400, last: Date.now() - 7200000, first: Date.now() - 86400000 },
          'yt:UC1234567890123456789012': { platform: 'youtube', id: 'UC1234567890123456789012', name: 'TestTube', secs: 150, last: Date.now() - 3600000, first: Date.now() - 86400000 }
        }));
        localStorage.removeItem('deck_smartfav_v1');
        window.__deck25.favAdd('https://www.twitch.tv/shroud', 'Twitch · shroud');
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const cand = await page.evaluate(() => {
      try { return window.__deck25.smartFavCandidates(10); } catch (e) { return { err: String(e).slice(0, 100) }; }
    });
    console.log('CAND | ' + JSON.stringify(cand && { sug: (cand.suggested || []).map(x => x.key), rad: (cand.radar || []).map(x => x.key) }));
    check('25m twitch suggested, rest on radar', cand && cand.suggested.length === 1 && cand.suggested[0].key === 'twitch:lirik' && cand.radar.length === 2, '');
    await page.evaluate(() => { try { window.__deck25.smartFavOpen(); } catch (e) {} });
    await page.waitForTimeout(800);
    const modal = await page.evaluate(() => {
      try {
        return {
          sug: document.querySelectorAll('#smartFavList .nch-row').length,
          rad: document.querySelectorAll('#smartFavRadar .nch-row').length,
          th: (document.querySelector('#smartFavTh') || {}).value || ''
        };
      } catch (e) { return {}; }
    });
    check('modal splits suggested/radar', modal.sug === 1 && modal.rad === 2 && modal.th === '10', JSON.stringify(modal));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'smartfav-01-modal.png') });
    // Add the suggested channel.
    await page.evaluate(() => {
      try {
        const b = document.querySelector('#smartFavList .nch-row button.primary');
        if (b) b.click();
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const afterAdd = await page.evaluate(() => {
      try {
        return {
          sug: document.querySelectorAll('#smartFavList .nch-row').length,
          favs: window.__deck25.favList()
        };
      } catch (e) { return {}; }
    });
    check('add pins favorite + leaves list', afterAdd.sug === 0 && afterAdd.favs.some(u => /lirik/i.test(u)), JSON.stringify(afterAdd.favs));
    // Dismiss a radar row.
    await page.evaluate(() => {
      try {
        const rows = Array.from(document.querySelectorAll('#smartFavRadar .nch-row'));
        const b = rows[0] && Array.from(rows[0].querySelectorAll('button')).find(x => x.textContent === 'Dismiss');
        if (b) b.click();
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const afterDis = await page.evaluate(() => {
      try { return { rad: document.querySelectorAll('#smartFavRadar .nch-row').length }; } catch (e) { return {}; }
    });
    check('dismiss removes radar row', afterDis.rad === 1, JSON.stringify(afterDis));
    // Lower threshold to 2 min: remaining radar graduates.
    await page.evaluate(() => {
      try {
        const s = document.querySelector('#smartFavTh');
        s.value = '2'; s.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const afterTh = await page.evaluate(() => {
      try {
        return {
          sug: document.querySelectorAll('#smartFavList .nch-row').length,
          rad: document.querySelectorAll('#smartFavRadar .nch-row').length,
          th: window.__deck25.smartFavThreshold()
        };
      } catch (e) { return {}; }
    });
    check('lower threshold graduates radar', afterTh.sug === 1 && afterTh.rad === 0 && afterTh.th === 2, JSON.stringify(afterTh));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
