// Rich queue rows: thumbnail + views/likes meta; settings section icons.
// Run: node test/exe/probe-queue.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-queue-profile');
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
    // Seed queue through the real UI (play in slot, then Add current).
    const URLS = ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'];
    for (let k = 0; k < URLS.length; k++) {
      await page.evaluate(([u, slot]) => {
        try { window.__deck25.loadUrlSlot(u, slot); } catch (e) {}
      }, [URLS[k], k]);
      await page.waitForTimeout(2500);
      await page.evaluate(() => { try { document.getElementById('queueAddBtn').click(); } catch (e) {} });
      await page.waitForTimeout(500);
    }
    const rows0 = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('#queueList .queue-item')).map(r => ({
        thumb: !!(r.querySelector('.q-thumb') && r.querySelector('.q-thumb').src),
        meta: (r.querySelector('.q-meta') || { textContent: '' }).textContent
      }));
    });
    check('queue rows render thumbnails', rows0.length === 2 && rows0.every(r => r.thumb), JSON.stringify(rows0.map(r => r.thumb)));
    // Async meta fill (watch-page read + RYD). One row may need the retry
    // pass (~25s), so poll generously.
    let rows1 = rows0;
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(3000);
      rows1 = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('#queueList .queue-item')).map(r => ({ meta: (r.querySelector('.q-meta') || { textContent: '' }).textContent }));
      });
      if (rows1.every(r => /views/.test(r.meta))) break;
    }
    console.log('META | ' + JSON.stringify(rows1));
    check('queue rows fill views', rows1.every(r => /views/.test(r.meta)), '');
    const likes = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('#queueList .queue-item')).map(r => (r.querySelector('.q-meta') || { textContent: '' }).textContent);
    });
    check('queue rows fill likes/dislikes', likes.some(t => /▲/.test(t)), JSON.stringify(likes).slice(0, 200));
    const caches = await page.evaluate(() => {
      const out = {};
      try {
        const m = JSON.parse(localStorage.getItem('deck_vinfo_v1') || '{}');
        Object.keys(m).forEach(k => { const id = (k.match(/v=([A-Za-z0-9_-]{6,})/) || [])[1]; if (id) out[id] = { views: m[k].views ?? null, likes: m[k].likes ?? null, title: (m[k].title || '').slice(0, 18) }; });
      } catch (e) {}
      try {
        const r = JSON.parse(localStorage.getItem('deck_ryd_v1') || '{}');
        Object.keys(r).forEach(id => { out[id] = Object.assign(out[id] || {}, { rydL: r[id].likes, rydD: r[id].dislikes }); });
      } catch (e) {}
      return out;
    });
    console.log('CACHES | ' + JSON.stringify(caches));
    try {
      const shot = await page.$('#queuePanel');
      if (shot) await shot.screenshot({ path: path.join(PROJECT, 'test', 'output', 'queue-01-rich.png') });
    } catch (e) {}
    // Settings section icons.
    await page.evaluate(() => { try { document.getElementById('settingsBtn').click(); } catch (e) {} });
    await page.waitForTimeout(800);
    const icons = await page.evaluate(() => {
      const out = {};
      document.querySelectorAll('#settingsModal .settings-section').forEach(sec => {
        const t = sec.textContent.trim().toLowerCase();
        if (/^live/.test(t)) out.live = !!sec.querySelector('svg.dk-ic');
        if (/^ai/.test(t)) out.ai = !!sec.querySelector('svg.dk-ic');
        if (/^video filters/.test(t)) out.filters = !!sec.querySelector('svg.dk-ic');
      });
      return out;
    });
    check('settings sections have icons', icons.live && icons.ai && icons.filters, JSON.stringify(icons));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'settings-01-icons.png') });
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
