// Duplicate favorites (URL variants): grouping, modal, remove/keep.
// Run: node test/exe/probe-dupes.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-dupes-profile');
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
    const groups = await page.evaluate(() => {
      try {
        const d = window.__deck25;
        d.favAdd('https://www.twitch.tv/LIRIK', 'Twitch · lirik');
        d.favAdd('https://www.twitch.tv/lirik', 'Twitch · lirik');
        d.favAdd('https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Me at the zoo');
        d.favAdd('https://youtu.be/jNQXAC9IVRw', 'Me at the zoo');
        d.favAdd('https://kick.com/destiny', 'Kick · Destiny');
        return d.dupCanonGroups();
      } catch (e) { return { err: String(e).slice(0, 100) }; }
    });
    console.log('GROUPS | ' + JSON.stringify(groups));
    check('twitch case + youtu.be variants grouped', Array.isArray(groups) && groups.length === 2, 'groups=' + (groups && groups.length));
    await page.evaluate(() => { try { window.__deck25.dupCanonOpen(); } catch (e) {} });
    await page.waitForTimeout(800);
    const modal = await page.evaluate(() => {
      try {
        const bd = document.getElementById('dupCanonModal');
        return bd ? { groups: bd.querySelectorAll('.dup-group').length, newest: bd.querySelectorAll('.live-badge.vid').length } : null;
      } catch (e) { return null; }
    });
    check('modal shows groups with newest tags', modal && modal.groups === 2 && modal.newest === 2, JSON.stringify(modal));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'dupes-01-modal.png') });
    // Remove one dupe via its row button.
    await page.evaluate(() => {
      try {
        const btn = document.querySelector('#dupCanonList .dup-group .nch-row button:not([disabled])');
        if (btn) btn.click();
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => {
      try {
        return {
          groups: document.querySelectorAll('#dupCanonModal .dup-group').length,
          rows: document.querySelectorAll('#dupCanonModal .nch-row').length
        };
      } catch (e) { return {}; }
    });
    check('remove collapses its group to single', after.rows === 2 && after.groups === 1, JSON.stringify(after));
    // Keep newest on the remaining pair removes the older entry.
    await page.evaluate(() => {
      try {
        const keep = document.querySelector('#dupCanonModal .dup-ghead .pin-btn');
        if (keep) keep.click();
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const fin = await page.evaluate(() => {
      try {
        return {
          groups: document.querySelectorAll('#dupCanonModal .dup-group').length,
          empty: !!document.querySelector('#dupCanonModal .ms-empty')
        };
      } catch (e) { return {}; }
    });
    check('keep-newest empties the list', fin.groups === 0 && fin.empty === true, JSON.stringify(fin));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
