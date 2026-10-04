// Capture current views for the Opus redesign brief (all real UI).
// Run: node test/exe/probe-adshots.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-adshots-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const SHOTS = path.join(PROJECT, 'test', 'output', 'opus-brief');
try { fs.rmSync(SHOTS, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(SHOTS, { recursive: true });

const TW = 'https://www.twitch.tv/lirik';

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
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
    // 1. Fav chip hover -> dock paints.
    const chipH = await page.$('#favChips .chip');
    if (chipH) {
      try { await chipH.scrollIntoViewIfNeeded(); } catch (e) {}
      await page.waitForTimeout(300);
      const cbox = await chipH.boundingBox();
      if (cbox) await page.mouse.move(cbox.x + cbox.width / 2, cbox.y + cbox.height / 2, { steps: 5 });
      await page.waitForTimeout(2500);
    }
    try { await page.evaluate((u) => { window.__deck25.liveStatus(u, 'on'); }, TW); } catch (e) {}
    await page.waitForTimeout(1200);
    try { const r = await page.$('#favChips'); if (r) await r.screenshot({ path: path.join(SHOTS, '01-fav-grid.png') }); } catch (e) {}
    try { const d = await page.$('#favInspector'); if (d) await d.screenshot({ path: path.join(SHOTS, '02-inspector-dock.png') }); } catch (e) {}
    // 2. Slot pill (simulated remaining).
    try { await page.evaluate(() => { window.__deck25.adPillSim(0, 75); }); } catch (e) {}
    await page.waitForTimeout(500);
    try { const f = await page.$('.screen-frame[data-slot="0"]'); if (f) await f.screenshot({ path: path.join(SHOTS, '03-slot-pill.png') }); } catch (e) {}
    // 3. Dashboard row.
    try { await page.evaluate(() => { document.getElementById('liveDashBtn').click(); }); } catch (e) {}
    await page.waitForTimeout(1500);
    try { await page.evaluate((u) => { window.__deck25.liveStatus(u, 'on'); }, TW); } catch (e) {}
    await page.waitForTimeout(1200);
    try { const l = await page.$('#liveDash'); if (l) await l.screenshot({ path: path.join(SHOTS, '04-live-dash.png') }); } catch (e) {}
    // 4. VOD live card (isolated component shot with real painter output).
    try {
      await page.evaluate(() => {
        const card = document.createElement('div');
        card.id = 'opusSampleCard';
        card.className = 'vb-live-card';
        card.dataset.url = TW;
        card.innerHTML = '<div class="vb-live-thumb"><span class="dk-plat">[thumb]</span><span class="vb-live-tag">● LIVE · 68.7K watching</span></div><div class="vb-live-meta"><b>Twitch · lirik</b><em>Just Chatting</em></div><button type="button" class="vb-add">＋</button>';
        card.style.cssText = 'width:360px;margin:40px;';
        document.body.appendChild(card);
        window.__deck25.adPaint();
      });
    } catch (e) {}
    await page.waitForTimeout(800);
    try { const c = await page.$('#opusSampleCard'); if (c) await c.screenshot({ path: path.join(SHOTS, '05-vod-card.png') }); } catch (e) {}
    // 5. Pre-roll dialog (fresh sighting, empty slot 0 not needed—use slot 0).
    try { await page.evaluate((u) => { window.__deck25.liveStatus(u, 'on'); window.__deck25.adStPut(u, true, 40); }, TW); } catch (e) {}
    try { await page.evaluate((u) => { window.__deck25.loadUrlSlot(u, 0); }, TW); } catch (e) {}
    await page.waitForTimeout(2000);
    try { const m = await page.$('#adWarnModal .modal'); if (m) await m.screenshot({ path: path.join(SHOTS, '06-preroll-dialog.png') }); } catch (e) {}
    try { await page.evaluate(() => { const b = document.querySelector('#adWarnModal #adWarnCancel'); if (b) b.click(); }); } catch (e) {}
    // 6. Full window for context.
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, '00-full-window.png') });
    console.log('SHOTS-DONE');
  } catch (e) {
    console.log('FAIL | ' + String((e && e.stack) || e).slice(0, 200));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
