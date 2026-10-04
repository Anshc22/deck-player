// Screenshot crawl of every menu, dialog and settings section (UI audit aid).
// Usage: OUT=dir node test/qa/audit-crawl.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = process.env.OUT || path.join(PROJECT, 'test', 'output', 'audit'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-audit'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-audit-files'); fs.mkdirSync(MEDIA, { recursive: true });
(async () => {
  const f = path.join(MEDIA, 'Big.Buck.Bunny.2008.1080p.mp4');
  if (!fs.existsSync(f)) cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-f', 'lavfi', '-i', 'sine', '-t', '90', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f]);
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const bin = path.join(PROJECT, 'node_modules/electron/dist/electron');
  const app = await electron.launch({ executablePath: bin, args: ['--user-data-dir=' + PROFILE, '--no-sandbox', '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 900 }); await page.waitForTimeout(3000);
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  let n = 0; const shot = async (name) => { n++; await page.screenshot({ path: path.join(OUT, String(n).padStart(3, '0') + '-' + name.replace(/[^a-z0-9]+/gi, '_').slice(0, 50) + '.png') }); };
  const closeAll = async () => {
    for (let k = 0; k < 3; k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(120); }
    await page.evaluate(() => {
      document.querySelectorAll('.modal-backdrop, .fx-modal-bg, .fx-modal').forEach(e => { if (e.id !== 'settingsModal') e.remove(); });
      document.querySelectorAll('.more-menu.open, .pl-menu').forEach(e => e.classList.remove('open'));
    });
    await page.mouse.click(800, 30); await page.waitForTimeout(150);
  };
  await shot('main-empty');
  if (process.env.WITH_VIDEO !== '0') {
    await page.evaluate((p) => __deck25.openLocalPaths([p], 0), f);
    await page.waitForTimeout(3500);
    await shot('main-video');
  }
  // Header buttons
  const head = await page.evaluate(() => [...document.querySelectorAll('.header-actions > button, .header-actions > * > button')].filter(b => b.offsetParent && b.id && b.id !== 'moreBtn').map(b => b.id));
  for (const id of head) {
    try { await page.click('#' + id, { timeout: 2000 }); await page.waitForTimeout(700); await shot('head-' + id); } catch (e) { console.log('skip', id, e.message.slice(0, 80)); }
    await closeAll();
    // toggles: click again to restore
    if (/Toggle$/.test(id) && id !== 'settingsBtn') { try { await page.click('#' + id, { timeout: 1500 }); await page.waitForTimeout(300); await closeAll(); } catch (e) {} }
  }
  // More menu
  await page.click('#moreBtn'); await page.waitForTimeout(400); await shot('more-menu');
  const items = await page.evaluate(() => [...document.querySelectorAll('#moreMenu button')].map((b, i) => ({ i, id: b.id, t: b.textContent.trim().slice(0, 40) })));
  fs.writeFileSync(path.join(OUT, 'menu-items.json'), JSON.stringify(items, null, 1));
  await closeAll();
  const skip = /update|spotify|log in|log out|record|fullscreen|picture-in|detach|mini|quit|reload|restart|clip buffer|screenshot|sync|pin|snap|center|remember|watch later: add|theater/i;
  for (const it of items) {
    if (skip.test(it.t) || skip.test(it.id)) continue;
    await page.click('#moreBtn'); await page.waitForTimeout(250);
    try {
      await page.evaluate((i) => { const b = document.querySelectorAll('#moreMenu button')[i]; b.scrollIntoView({ block: 'nearest' }); b.click(); }, it.i);
      await page.waitForTimeout(900);
      await shot('more-' + (it.id || it.t));
    } catch (e) { console.log('fail', it.t, e.message.slice(0, 80)); }
    await closeAll();
  }
  // Settings sections
  await page.click('#settingsBtn'); await page.waitForTimeout(600);
  const secs = await page.evaluate(() => [...document.querySelectorAll('.set-nav-item')].map(e => e.textContent.trim()));
  for (let i = 0; i < secs.length; i++) {
    await page.evaluate((i) => document.querySelectorAll('.set-nav-item')[i].click(), i); await page.waitForTimeout(400);
    await shot('settings-' + secs[i]);
  }
  await closeAll();
  // Slot popup + player menus
  if (process.env.WITH_VIDEO !== '0') {
    const v = await page.evaluate(() => { const b = document.querySelector('.screen-frame[data-slot="0"] .nv-main').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    const show = async () => { await page.mouse.move(v.x - 30, v.y); await page.mouse.move(v.x, v.y + 5); await page.waitForTimeout(250); };
    const bar = await page.evaluate(() => [...document.querySelectorAll('.screen-frame[data-slot="0"] .nv-bar button')].filter(b => b.offsetParent).map((b, i) => ({ i, c: b.className, t: (b.title || b.textContent).slice(0, 30) })));
    for (const b of bar) {
      if (/play|prev|next|mute|full|pip|seek/i.test(b.c + b.t)) continue;
      await show();
      try { await page.evaluate((i) => [...document.querySelectorAll('.screen-frame[data-slot="0"] .nv-bar button')].filter(b => b.offsetParent)[i].click(), b.i); await page.waitForTimeout(500); await shot('bar-' + b.c.split(' ')[0] + '-' + b.t); } catch (e) {}
      await closeAll();
    }
    // slot top controls
    await show();
    const top = await page.evaluate(() => [...document.querySelectorAll('.screen-frame[data-slot="0"] .slot-controls button, .screen-frame[data-slot="0"] .slot-ctl button')].filter(b => b.offsetParent).map((b, i) => ({ i, c: b.className, t: (b.title || b.textContent).slice(0, 30) })));
    for (const b of top) {
      if (/close|remove|mute|✕/i.test(b.c + b.t)) continue;
      await show();
      try { await page.evaluate((i) => [...document.querySelectorAll('.screen-frame[data-slot="0"] .slot-controls button, .screen-frame[data-slot="0"] .slot-ctl button')].filter(b => b.offsetParent)[i].click(), b.i); await page.waitForTimeout(600); await shot('slot-' + b.t); } catch (e) {}
      await closeAll();
    }
    await page.mouse.click(v.x, v.y, { button: 'right' }); await page.waitForTimeout(500); await shot('context-video'); await closeAll();
  }
  // Palette
  await page.keyboard.press('Control+k'); await page.waitForTimeout(500); await shot('palette-ctrl-k'); await closeAll();
  await page.keyboard.press('?'); await page.waitForTimeout(500); await shot('help-question'); await closeAll();
  console.log('shots', n, 'errors', errs.length, errs.slice(0, 5).join(' | '));
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
