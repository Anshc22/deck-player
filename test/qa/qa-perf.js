// Focused responsiveness probe: measures renderer round-trip latency and
// process CPU/RAM under a given scenario. Usage: node test/qa-perf.js <scenario>
//   idle | two | two-wall | two-record
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

const scenario = process.argv[2] || 'two';
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = process.env.PROF || path.join(__dirname, '.tmp-qa-perf-' + Date.now());
const KEEP = !!process.env.PROF;
if (!KEEP && fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });

function procStats(rootPid) {
  try {
    const ps = `Get-CimInstance Win32_Process -Filter "name='electron.exe'" | ? { $_.CommandLine -like '*tmp-qa-perf-*' } | % { $p = Get-Process -Id $_.ProcessId -EA SilentlyContinue; $t = if ($_.CommandLine -match '--type=([a-z-]+)') { $matches[1] } else { 'main' }; "$t,$([int]($p.WorkingSet64/1MB)),$($p.CPU)" }`;
    return execSync('powershell -NoProfile -Command "' + ps.replace(/"/g, '\\"') + '"', { encoding: 'utf8' }).trim().split(/\r?\n/);
  } catch (e) { return ['stats-failed']; }
}

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  await app.evaluate(({ ipcMain }) => {
    global.__ipc = {};
    const m = ipcMain._invokeHandlers;
    for (const [ch, fn] of m) m.set(ch, (...a) => { global.__ipc[ch] = (global.__ipc[ch] || 0) + 1; return fn(...a); });
    const origEmit = ipcMain.emit.bind(ipcMain);
    ipcMain.emit = (ch, ...a) => { global.__ipc["on:" + ch] = (global.__ipc["on:" + ch] || 0) + 1; return origEmit(ch, ...a); };
  });
  const page = await app.firstWindow({ timeout: 60000 });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(2000);
  const load = async (url, slot) => {
    await page.selectOption('#slotPicker', String(slot));
    await page.fill('#urlInput', url);
    await page.click('button.load');
  };
  if (scenario !== 'idle') {
    await page.click('#layoutToggle'); await page.click('.layout-popup button[data-n="2"]');
    if (process.env.YT !== 'none') await load(process.env.YT || 'https://www.youtube.com/watch?v=jNQXAC9IVRw', 0);
    await page.waitForTimeout(3000);
    if (process.env.TW !== 'none') await load(process.env.TW || 'https://www.twitch.tv/twitchgaming', 1);
  }
  if (scenario === 'two-wall') {
    await page.evaluate(() => window.deck.openDeckWindow({ mode: 'wall' }).catch(() => {}));
    await page.evaluate(() => document.getElementById('wallBtn') && document.getElementById('wallBtn').click());
  }
  if (scenario === 'two-record') {
    await page.evaluate(() => { document.getElementById('recordSlotBtn').click(); });
  }
  const t0 = Date.now();
  for (let i = 0; i < (+process.env.N || 12); i++) {
    await new Promise(r => setTimeout(r, 5000));
    const s = Date.now();
    const r = await Promise.race([
      page.evaluate(() => ({ heap: Math.round(performance.memory.usedJSHeapSize / 1048576), nodes: document.getElementsByTagName('*').length, err: document.getElementById('errorLine').textContent.slice(0, 80) })),
      new Promise(res => setTimeout(() => res('TIMEOUT>20s'), 20000))
    ]);
    const lat = Date.now() - s;
    console.log(`t=${Math.round((Date.now() - t0) / 1000)}s evalLatency=${lat}ms ${JSON.stringify(r)}`);
    const ipc = await Promise.race([app.evaluate(() => global.__ipc), new Promise(r => setTimeout(() => r('ipc-timeout'), 8000))]);
    console.log('   ipc: ' + JSON.stringify(ipc));
  }
  await app.close().catch(() => {});
})().catch(e => { console.error('HARNESS ERROR', e.message); process.exitCode = 2; });
