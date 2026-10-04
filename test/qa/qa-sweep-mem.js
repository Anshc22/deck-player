const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-sweepmem'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json'));
const metrics = (app) => app.evaluate(({ app, webContents }) => {
  const m = app.getAppMetrics();
  const wcs = webContents.getAllWebContents().map(w => ({ id: w.id, pid: w.getOSProcessId(), type: w.getType(), url: w.getURL().slice(0, 90) }));
  return { procs: m.map(p => ({ pid: p.pid, type: p.type, mb: Math.round(p.memory.workingSetSize / 1024), priv: Math.round((p.memory.privateBytes || 0) / 1024), name: p.name || p.serviceName || '' })), wcs };
});
const show = (label, r) => { const tot = r.procs.reduce((a, p) => a + p.mb, 0); const priv = r.procs.reduce((a, p) => a + p.priv, 0); console.log('--- ' + label + ' total WS ' + tot + ' MB, private ' + priv + ' MB'); r.procs.forEach(p => { const w = r.wcs.filter(x => x.pid === p.pid).map(x => x.type + ':' + x.url).join(' | '); console.log('  ' + p.type.padEnd(8) + String(p.mb).padStart(5) + ' ' + String(p.priv).padStart(5) + ' ' + p.name + ' ' + w); }); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 });
  await page.waitForTimeout(12000);
  show('idle', await metrics(app));
  const heap = await page.evaluate(() => ({ used: Math.round(performance.memory.usedJSHeapSize / 1048576), total: Math.round(performance.memory.totalJSHeapSize / 1048576), nodes: document.getElementsByTagName('*').length, timers: 0 }));
  console.log('renderer heap', heap); console.log(await page.evaluate(() => (window.__mdlog||[]).join(String.fromCharCode(10))));
  if (process.env.PROBE) { await page.evaluate(() => navigator.mediaDevices.enumerateDevices()); await page.waitForTimeout(3000); show('after enum +3s', await metrics(app)); await page.waitForTimeout(25000); show('after enum +28s', await metrics(app)); await page.evaluate(() => navigator.mediaDevices.addEventListener('devicechange', () => {})); await page.waitForTimeout(3000); show('listener +3s', await metrics(app)); await page.waitForTimeout(25000); show('listener +28s', await metrics(app)); }
  if (process.env.URLS) {
    const urls = process.env.URLS.split(',');
    await page.evaluate((n) => window.__deck25.qaLayout(n), urls.length);
    for (let i = 0; i < urls.length; i++) { await page.evaluate(([u, i]) => window.__deck25.qaLoad(u, i), [urls[i], i]); await page.waitForTimeout(1500); }
    await page.waitForTimeout(25000);
    show('with ' + urls.length + ' streams', await metrics(app));
    await page.screenshot({ path: require('path').join(PROJECT, 'test/output/sweep/streams.png') });
    if (process.env.CLEAR) { await page.evaluate(() => { const b = document.getElementById('stopAllBtn') || document.querySelector('[id*=stopAll]'); if (b) b.click(); }); await page.waitForTimeout(15000); show('after stop all', await metrics(app)); }
  }
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
