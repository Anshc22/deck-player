// History & stats: icons, thumbnails, clickable rows, platform labels.
// Run: node test/exe/probe-history.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-history-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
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
        const h = window.__deck26;
        h.histAdd('YouTube video', 'youtube', 3600000, 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
        h.histAdd('Twitch · lirik', 'twitch', 1800000, 'https://www.twitch.tv/lirik');
        h.histAdd('Legacy label only', 'youtube', 600000);
        document.getElementById('historyBtn').click();
      } catch (e) {}
    });
    await page.waitForTimeout(1200);
    const st = await page.evaluate(() => {
      try {
        const allrows = Array.from(document.querySelectorAll('.hist-stats .hist-bar-row'));
        const chan = allrows.slice(0, 3).map(r => ({
          media: (r.querySelector('.hb-media') || {}).innerHTML ? r.querySelector('.hb-media').innerHTML.slice(0, 120) : '',
          hasSvg: !!(r.querySelector('.hb-media svg')),
          hasImg: !!(r.querySelector('.hb-media img')),
          playable: r.classList.contains('playable'),
          url: r.getAttribute('data-url') || '',
          label: (r.querySelector('.hb-label') || {}).textContent || ''
        }));
        const heads = Array.from(document.querySelectorAll('.hist-stats .menu-group-label')).map(h => h.textContent);
        const rows = Array.from(document.querySelectorAll('.hist-stats .hist-bar-row'));
        const pHead = Array.from(document.querySelectorAll('.hist-stats .menu-group-label')).find(h => /PLATFORM/.test(h.textContent));
        let plats = [];
        if (pHead) {
          let el = pHead.nextElementSibling;
          while (el) {
            if (el.classList && el.classList.contains('menu-group-label')) break;
            if (el.classList && el.classList.contains('hist-bar-row')) {
              plats.push({
                label: (el.querySelector('.hb-label') || {}).textContent || '',
                hasSvg: !!(el.querySelector('.hb-media svg'))
              });
            }
            el = el.nextElementSibling;
          }
        }
        return { n: allrows.length, chan, plats };
      } catch (e) { return { err: 1 }; }
    });
    console.log('HIST | ' + JSON.stringify(st).slice(0, 900));
    check('channel rows have platform icons', st.chan.filter(r => r.hasSvg).length >= 2, '');
    check('video row has thumbnail', st.chan.some(r => r.hasImg), '');
    check('url rows clickable with data-url', st.chan.filter(r => r.playable && r.url).length >= 2, '');
    check('legacy row stays plain', st.chan.some(r => !r.playable && !r.url), '');
    check('platform rows labeled with icons', st.plats.every(r => r.hasSvg) && st.plats.some(r => /^[A-Z]/.test(r.label)), JSON.stringify(st.plats.map(r => r.label)));
    // Click first playable row -> plays in active slot, modal closes.
    await page.evaluate(() => {
      try {
        const r = document.querySelector('.hist-stats .hist-bar-row.playable');
        if (r) r.click();
      } catch (e) {}
    });
    await page.waitForTimeout(1500);
    const after = await page.evaluate(() => {
      try {
        return {
          input: (document.getElementById('urlInput') || {}).value || '',
          modalOpen: document.getElementById('fxModal') ? document.getElementById('fxModal').classList.contains('open') : null
        };
      } catch (e) { return {}; }
    });
    check('row click plays in active slot', /^https?:/.test(after.input), after.input.slice(0, 60));
    check('modal closes on play', after.modalOpen === false, String(after.modalOpen));
    await page.evaluate(() => { try { document.getElementById('historyBtn').click(); } catch (e) {} });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'history-01-modal.png') });
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
