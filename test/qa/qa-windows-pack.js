// Windows pack: per-slot rotate/flip, always-on-top PiP, multi-monitor memory
// (fit logic with mocked displays + a real restart that reopens windows).
// Usage: node test/qa/qa-windows-pack.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const http = require('http');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-windows'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };

(async () => {
  // ——— fit() with mocked displays ———
  const { create } = require(path.join(PROJECT, 'main-modules', 'window-places.js'));
  let displays = [
    { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } }
  ];
  const screen = { getAllDisplays: () => displays, getPrimaryDisplay: () => displays[0], getDisplayMatching: (b) => displays.find(d => b.x >= d.bounds.x && b.x < d.bounds.x + d.bounds.width) || displays[0] };
  const P = create({ app: { getPath: () => fs.mkdtempSync(path.join(require('os').tmpdir(), 'places-')), isQuitting: false }, screen, ipcMain: { handle() {} } });
  const rec = { b: { x: 2100, y: 100, width: 1200, height: 700 }, disp: { id: 2, bounds: displays[1].bounds } };
  let f = P.fit(rec);
  check('Monitor still there: window comes back exactly where it was', f && f.x === 2100 && f.y === 100 && f.width === 1200, JSON.stringify(f));
  displays = [displays[0]];
  f = P.fit(rec);
  check('Monitor unplugged: window lands on the primary display, centered', f && f.moved && f.x >= 0 && f.x + f.width <= 1920 && f.y >= 0, JSON.stringify(f));
  displays = [displays[0], { id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, workArea: { x: 1920, y: 0, width: 1920, height: 1040 } }];
  f = P.fit(rec);
  check('Monitor came back at another resolution: same relative spot on it', f && f.displayId === 2 && f.x >= 1920 && f.x + f.width <= 3840 && f.width <= 1200, JSON.stringify(f));
  check('Nothing saved → no forced position', P.fit(null) === null);

  // ——— The real app ———
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const launch = () => electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  let app = await launch();
  let page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const play = async (u, wait) => { await page.fill('#urlInput', u); await page.click('button.load'); await page.waitForTimeout(wait || 3000); };
  const OUT = path.join(PROJECT, 'test', 'output', 'windows-pack'); fs.mkdirSync(OUT, { recursive: true });

  // Rotate / flip on a Kick VOD-like native video: use a direct mp4.
  await play('https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', 4000);
  const tf = () => D(() => { const v = document.querySelector('#screen0 .nv-main'); return v ? v.style.transform : null; });
  await D(() => window.__deck25.rotate(0, 90));
  let t = await tf();
  check('Rotate 90° sets a fitted rotation transform', /rotate\(90deg\)/.test(t) && /scale\(0\.\d+/.test(t), t);
  await D(() => window.__deck25.rotate(0, 90));
  await D(() => window.__deck25.flip(0, 'h'));
  t = await tf();
  check('180° + horizontal flip compose (scale −1)', /rotate\(180deg\)/.test(t) && /scale\(-1, 1\)/.test(t), t);
  await page.locator('body').press('Alt+r');
  check('Alt+R rotates the active slot', /rotate\(270deg\)/.test(await tf()), await tf());
  await page.screenshot({ path: path.join(OUT, 'rotated.png') });
  await D(() => window.__deck25.rotate(0, 0)); await D(() => window.__deck25.flip(0, 'x'));
  check('Reset clears the transform', (await tf()) === '', await tf());
  await D(() => window.__deck25.rotate(0, 90));
  const saved = await D(() => { const m = window.__deck25.itemMem('https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'); return m && m.zoom; });
  check('Rotation is remembered with the video', saved && saved.rot === 90, JSON.stringify(saved));
  await D(() => window.__deck25.rotate(0, 0));
  // ——— PiP on top / restart restore ———
  await play('https://www.youtube.com/watch?v=jNQXAC9IVRw', 3000);
  const r1 = await D(() => window.__deck25.pipTop(0, false));
  check('PiP opens and can be taken off always-on-top', r1 && r1.ok && r1.onTop === false, JSON.stringify(r1));
  const r2 = await D(() => window.deck.windowTop('pip:0', true));
  check('…and pinned above other windows again', r2 && r2.ok && r2.onTop === true, JSON.stringify(r2));
  await D(() => window.deck.windowTop('pip:0', false));
  const info = await D(() => window.deck.placesInfo());
  const w = info.windows.find(x => x.key === 'pip:0');
  check('Windows registry lists the PiP with its display and on-top state', w && w.open && w.display >= 0 && w.top === false, JSON.stringify(w));
  check('…and the main window', info.windows.some(x => x.key === 'main' && x.open));
  await D(() => window.__deck25.windowsOpen());
  await page.waitForSelector('#wdModal .wd-row', { timeout: 8000 }).catch(() => {});
  const rows = await D(() => Array.from(document.querySelectorAll('#wdModal .wd-n')).map(x => x.textContent));
  check('Windows & displays dialog lists them', rows.includes('Main window') && rows.includes('PiP · slot 1'), JSON.stringify(rows));
  await page.screenshot({ path: path.join(OUT, 'windows-dialog.png') });
  await D(() => { const m = document.getElementById('wdModal'); if (m) m.remove(); });
  await page.waitForTimeout(1200);
  // Move the PiP somewhere recognisable, then quit and relaunch the same profile.
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => /[?&]pip=1/.test(x.webContents.getURL())); if (w) { w.setBounds({ x: 120, y: 90, width: 555, height: 333 }); } });
  await page.waitForTimeout(1500);
  await app.close();
  try { const st = JSON.parse(fs.readFileSync(path.join(PROFILE, 'deck-window-places.json'), 'utf8')); console.log('  saved pip:0 =', JSON.stringify({ open: st.wins['pip:0'].open, b: st.wins['pip:0'].b, top: st.wins['pip:0'].top })); } catch (e) { console.log('  no places file', e.message); }
  app = await launch();
  page = await app.firstWindow(); await page.waitForSelector('#pinToggle');
  let pip = null;
  for (let k = 0; k < 30; k++) {
    pip = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => /[?&]pip=1/.test(x.webContents.getURL())); return w ? { b: w.getBounds(), top: w.isAlwaysOnTop() } : null; });
    if (pip) break;
    await page.waitForTimeout(500);
  }
  for (let k = 0; k < 16 && pip && !(pip.b.x === 120); k++) { await page.waitForTimeout(500); pip = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => /[?&]pip=1/.test(x.webContents.getURL())); return w ? { b: w.getBounds(), top: w.isAlwaysOnTop() } : null; }); }
  check('After a restart the PiP reopens by itself', !!pip);
  check('…in the same place and size', pip && Math.abs(pip.b.width - 555) <= 3 && Math.abs(pip.b.height - 333) <= 4 && pip.b.x === 120, JSON.stringify(pip));
  check('…with its always-on-top choice (off) remembered', pip && pip.top === false, JSON.stringify(pip));
  await page.evaluate(() => window.deck.placesSet({ restore: false }));
  await app.close();
  app = await launch();
  page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(6000);
  const none = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(x => /[?&]pip=1/.test(x.webContents.getURL())).length);
  check('With “reopen at start” off, nothing is reopened', none === 0, none);
  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
