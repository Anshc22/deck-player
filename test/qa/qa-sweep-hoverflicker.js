// Hover a favorites chip / queue row and count tooltip show→hide transitions
// while periodic refreshes run underneath. Zero (or one) = no flicker.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-hover'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1500, height: 920 }); await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const d = window.__deck25;
    [['https://www.twitch.tv/xqc', 'Twitch · xQc'], ['https://kick.com/xqc', 'Kick · xqc'], ['https://www.youtube.com/@NASA', 'YouTube · NASA']].forEach(([u, l]) => { try { d.favAdd(u, l, []); } catch (e) {} });
    [['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Rick Astley'], ['https://www.twitch.tv/caedrel', 'Caedrel'], ['https://kick.com/xqc', 'xqc']].forEach(([u, l]) => { try { d.queueAdd(u, l); } catch (e) {} });
  });
  await page.evaluate(() => { const q = document.getElementById('queuePanel'); if (!q || !q.offsetParent) document.getElementById('queueToggleBtn').click(); });
  await page.waitForTimeout(12000);
  const watch = async (sel, secs) => {
    await page.mouse.move(5, 5); await page.waitForTimeout(400);
    const box = await page.locator(sel).first().boundingBox();
    if (!box) return sel + ': not found';
    await page.mouse.move(box.x + Math.min(30, box.width / 2), box.y + box.height / 2, { steps: 4 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const t = document.getElementById('deckFloatTip'); window.__tf = { hides: 0, shows: 0, swaps: 0 }; let on = t.classList.contains('show');
      new MutationObserver(() => { const n = t.classList.contains('show'); if (n !== on) { n ? window.__tf.shows++ : window.__tf.hides++; on = n; } }).observe(t, { attributes: true, attributeFilter: ['class'] });
      const host = document.elementFromPoint(window.__x || 0, window.__y || 0);
    });
    await page.evaluate((s) => { const el = document.querySelector(s); window.__hov = el; const mo = new MutationObserver(() => { if (!window.__hov.isConnected) { window.__tf.swaps++; window.__hov = document.querySelector(s); } }); mo.observe(document.body, { childList: true, subtree: true }); }, sel);
    await page.evaluate(() => { window.__qm = {}; const ql = document.getElementById('queueList'); const d = (n) => (n.className || n.nodeName) + ''; new MutationObserver((ms) => ms.forEach(m => { const k = m.type + ' ' + d(m.target) + (m.attributeName ? ' @' + m.attributeName : '') + (m.addedNodes && m.addedNodes.length ? ' +' + [...m.addedNodes].map(d).join(',').slice(0, 60) : ''); window.__qm[k] = (window.__qm[k] || 0) + 1; })).observe(ql, { subtree: true, childList: true, attributes: true }); const T = document.getElementById('deckFloatTip'); new MutationObserver(() => { if (!T.classList.contains('show')) { const k = 'HIDE at ' + Date.now() % 100000; window.__qm[k] = (window.__qm[k] || 0) + 1; } }).observe(T, { attributes: true, attributeFilter: ['class'] }); });
    // Force the refreshes that normally happen on timers.
    for (let k = 0; k < secs / 5; k++) {
      await page.waitForTimeout(5000);
      await page.evaluate(() => { try { window.__deck25.qaRender && window.__deck25.qaRender(); } catch (e) {} });
    }
    const r = await page.evaluate(() => window.__tf);
    if (process.env.ONLYQ) console.log(await page.evaluate(() => JSON.stringify(window.__qm)));
    return sel + ': ' + JSON.stringify(r);
  };
  if (!process.env.ONLYQ) console.log(await watch('#favChips .chip', +process.env.SECS || 60));
  console.log(await watch('#queueList .queue-item', +process.env.SECS || 60));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
