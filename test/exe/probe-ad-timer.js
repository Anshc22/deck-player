// Ad timer on every channel surface: VOD live cards, inspector dock,
// dashboard rows (row-level), badge titles.
// Run: node test/exe/probe-ad-timer.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-adtimer-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

const TW = 'https://www.twitch.tv/lirik';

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
    await page.evaluate((u) => {
      try {
        window.__deck25.favAdd(u, 'Twitch · lirik');
        window.__deck25.liveStatus(u, 'on');
        window.__deck25.adStPut(u, true, 93);
      } catch (e) {}
    }, TW);
    await page.waitForTimeout(1500);
    // 1. VOD live card (synthetic card, production painter): badge lives
    // inside the thumbnail corner, never over title/+.
    const vb = await page.evaluate((u) => {
      try {
        const card = document.createElement('div');
        card.className = 'vb-live-card';
        card.dataset.url = u;
        card.innerHTML = '<div class="vb-live-thumb"></div><div class="vb-live-meta"></div><button type="button" class="vb-add">+</button>';
        document.body.appendChild(card);
        window.__deck25.adPaint();
        const b = card.querySelector('.vb-live-thumb > .ad-badge');
        const out = b ? { text: b.textContent, title: b.title, shown: b.style.display !== 'none', role: b.getAttribute('role'), aria: b.getAttribute('aria-label') } : null;
        card.remove();
        return out;
      } catch (e) { return { err: String(e).slice(0, 80) }; }
    }, TW);
    check('vod live card shows countdown in thumb', !!vb && /^AD 1:3/.test(vb.text) && vb.shown && vb.role === 'img' && /ends in about/.test(vb.aria || ''), JSON.stringify(vb));
    // 2. Inspector dock ad chip (real hover path).
    const chipH = await page.$('#favChips .chip');
    if (chipH) {
      try { await chipH.scrollIntoViewIfNeeded(); } catch (e) {}
      await page.waitForTimeout(300);
      const cbox = await chipH.boundingBox();
      if (cbox) await page.mouse.move(cbox.x + cbox.width / 2, cbox.y + cbox.height / 2, { steps: 5 });
    }
    let dock = null;
    for (let i = 0; i < 8; i++) {
      try { await page.evaluate((u) => { window.__deck25.liveStatus(u, 'on'); }, TW); } catch (e) {}
      await page.waitForTimeout(1000);
      dock = await page.evaluate(() => {
        try {
          const c = document.querySelector('#favInspector .fi-ad');
          return c ? { text: c.textContent, title: c.title } : null;
        } catch (e) { return { err: 1 }; }
      });
      if (dock && /^AD /.test(dock.text)) break;
    }
    check('inspector dock shows countdown', !!dock && /^AD 1:3/.test(dock.text), JSON.stringify(dock));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'ad-04-dock.png') });
    // 3. Dashboard badge sits on the row BEFORE Play (stable right edge),
    // never inside the button (open via UI).
    await page.evaluate(() => { try { document.getElementById('liveDashBtn').click(); } catch (e) {} });
    await page.waitForTimeout(1500);
    try { await page.evaluate((u) => { window.__deck25.liveStatus(u, 'on'); }, TW); } catch (e) {}
    await page.waitForTimeout(1500);
    const dash = await page.evaluate(() => {
      try {
        const item = document.querySelector('#dashItems .item');
        if (!item) return { err: 'no item' };
        const b = item.querySelector(':scope > .ad-badge');
        const btn = item.querySelector('button.pin-btn');
        return {
          itemHasUrl: !!item.dataset.url,
          badgeOnRow: !!(b && b.style.display !== 'none'),
          text: b ? b.textContent : null,
          badgeInButton: !!(btn && btn.querySelector('.ad-badge')),
          beforePlay: !!(b && btn && b.nextElementSibling === btn)
        };
      } catch (e) { return { err: String(e).slice(0, 80) }; }
    });
    check('dash badge on row before Play', dash.itemHasUrl && dash.badgeOnRow && /^AD \d+:\d+/.test(dash.text || '') && dash.beforePlay, JSON.stringify(dash));
    check('no stray badge inside Play button', dash.badgeInButton === false, '');
    // 4. Chip badge: countdown kept, but NO hover title in the grid (the
    // grid's no-popup rule stays uniform; the dock carries the tip) and a
    // real accessible name instead. Paint synchronously right after pinning
    // live (no wait for the interval tick, so live checks can't flip status
    // mid-read in this Client-ID-less environment).
    let chip = null;
    for (let i = 0; i < 6; i++) {
      try {
        await page.evaluate((u) => {
          window.__deck25.liveStatus(u, 'on');
          window.__deck25.adPaint();
        }, TW);
      } catch (e) {}
      chip = await page.evaluate(() => {
        try {
          const b = document.querySelector('#favChips .chip .ad-badge');
          return b ? { text: b.textContent, title: b.getAttribute('title'), aria: b.getAttribute('aria-label'), role: b.getAttribute('role') } : null;
        } catch (e) { return null; }
      });
      if (chip && /^AD \d+:\d+/.test(chip.text || '') && !chip.title && /ends in about/.test(chip.aria || '')) break;
    }
    check('chip keeps countdown, no title, real name', !!chip && /^AD \d+:\d+/.test(chip.text || '') && !chip.title && /Ad break, ends in about/.test(chip.aria || ''), JSON.stringify(chip));
    // 5. Expired estimate falls back to plain AD (slot pill, left = 0).
    const zero = await page.evaluate(() => { try { return window.__deck25.adPillSim(0, 0); } catch (e) { return { err: 1 }; } });
    check('zero remaining shows plain AD', zero && zero.text === 'AD', JSON.stringify(zero));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
