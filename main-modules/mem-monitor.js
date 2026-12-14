// Memory panel data: every process Deck runs (Electron's own, the page and
// iframe renderers, windows, hidden helper pages, ffmpeg helpers) with its
// memory, plus who owns it, and a way to close the closable ones.
'use strict';
const fs = require('fs');
const cp = require('child_process');
const telemetry = require('../renderer/shared/resource-telemetry');

let ctx = { getWin: () => null, children: () => [], killChild: () => false };

// { noSpare } — switches Chromium only reads at launch.
function prefsPath(app) { return require('path').join(app.getPath('userData'), 'deck-mem-prefs.json'); }
function readPrefs(app) {
  try { const p = JSON.parse(fs.readFileSync(prefsPath(app), 'utf8')); return { noSpare: !!p.noSpare }; } catch (_) { return { noSpare: false }; }
}
let launchPrefs = null;

// Memory of plain child processes (ffmpeg) — Electron only reports its own.
function childMemMB(pids) {
  const out = {};
  if (!pids.length) return Promise.resolve(out);
  if (process.platform === 'linux') {
    pids.forEach((pid) => {
      try { const m = /VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8')); if (m) out[pid] = Math.round(+m[1] / 1024); } catch (_) {}
    });
    return Promise.resolve(out);
  }
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      cp.execFile('tasklist', ['/FO', 'CSV', '/NH', '/FI', 'IMAGENAME eq ffmpeg.exe'], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
        if (!err) String(stdout || '').split(/\r?\n/).forEach((ln) => {
          const c = ln.match(/"([^"]*)"/g);
          if (!c || c.length < 5) return;
          const pid = +c[1].replace(/"/g, '');
          const kb = +c[4].replace(/[^\d]/g, '');
          if (pids.indexOf(pid) >= 0 && Number.isFinite(kb)) out[pid] = kb / 1024;
        });
        resolve(out);
      });
    });
  }
  return new Promise((resolve) => {
    cp.execFile('ps', ['-o', 'pid=,rss=', '-p', pids.join(',')], { timeout: 4000 }, (err, stdout) => {
      if (!err) String(stdout || '').trim().split('\n').forEach((ln) => { const p = ln.trim().split(/\s+/); if (p.length === 2) out[+p[0]] = Math.round(+p[1] / 1024); });
      resolve(out);
    });
  });
}

async function snapshot(electron) {
  const { app, webContents, BrowserWindow } = electron;
  const main = ctx.getWin();
  const mainWc = main && !main.isDestroyed() ? main.webContents : null;
  const metrics = app.getAppMetrics();
  const owners = {};   // pid -> [owner]
  const add = (pid, o) => { if (!pid) return; (owners[pid] = owners[pid] || []).push(o); };
  webContents.getAllWebContents().forEach((w) => {
    try {
      if (w.isDestroyed()) return;
      const win = BrowserWindow.fromWebContents(w);
      const host = w.hostWebContents || null;
      const o = {
        kind: w === mainWc ? 'main' : (w.getType() === 'webview' ? 'webview' : (win ? (win.isVisible() ? 'window' : 'hidden') : 'other')),
        wcId: w.id, winId: win ? win.id : null, visible: win ? win.isVisible() : false, hostId: host ? host.id : null,
        url: String(w.getURL() || '').slice(0, 300), title: String(w.getTitle() || '').slice(0, 120)
      };
      add(w.getOSProcessId(), o);
      // Out-of-process iframes (YouTube / Twitch embeds in slots) run in
      // their own renderer; attribute them to the iframe's URL.
      try {
        const pid0 = w.getOSProcessId();
        (w.mainFrame.framesInSubtree || []).forEach((f) => {
          if (f === w.mainFrame || !f.osProcessId || f.osProcessId === pid0) return;
          add(f.osProcessId, { kind: 'frame', wcId: w.id, url: String(f.url || '').slice(0, 300), origin: String(f.origin || ''), inMain: w === mainWc });
        });
      } catch (_) {}
    } catch (_) {}
  });
  const procs = metrics.map((p) => {
    const mem = p.memory || {};
    const measurement = telemetry.memory(mem);
    return {
      pid: p.pid, creationTime: p.creationTime, type: p.type, name: p.name || p.serviceName || '', mb: measurement.mb == null ? 0 : Math.round(measurement.mb), memory: measurement,
      ws: Math.round((mem.workingSetSize || 0) / 1024), cpu: Number.isFinite(p.cpu?.percentCPUUsage) ? Math.round(p.cpu.percentCPUUsage * 10) / 10 : 0, cpuAvailable: Number.isFinite(p.cpu?.percentCPUUsage),
      owners: owners[p.pid] || []
    };
  });
  const kids = ctx.children();
  const km = await childMemMB(kids.map(k => k.pid));
  const helpers = kids.map(k => Object.assign({}, k, { mb: km[k.pid] || 0, memory: { mb: km[k.pid] ?? null, kind: km[k.pid] == null ? 'unavailable' : 'working-set', source: process.platform === 'win32' ? 'Windows tasklist working set' : 'OS resident set' } }));
  const totals = telemetry.summary(procs, helpers);
  return { ok: true, at: Date.now(), total: totals.memoryMB ?? 0, totals, procs, helpers, platform: process.platform };
}

function register(ipcMain, electron, opts) {
  ctx = Object.assign(ctx, opts || {});
  const { app } = electron;
  if (!launchPrefs) launchPrefs = readPrefs(app);
  let topologyTimer;
  const notifyTopology = () => {
    clearTimeout(topologyTimer);
    topologyTimer = setTimeout(() => { try { const win = ctx.getWin(); if (win && !win.isDestroyed()) win.webContents.send('memory-topology-changed'); } catch (_) {} }, 150);
    topologyTimer.unref();
  };
  app.on('browser-window-created', (_event, win) => {
    notifyTopology();
    for (const event of ['show', 'hide', 'closed']) win.on(event, notifyTopology);
  });
  app.once('will-quit', () => clearTimeout(topologyTimer));
  ipcMain.handle('mem-prefs', (_e, set) => {
    let cur = readPrefs(app);
    if (set && typeof set === 'object') {
      cur = Object.assign(cur, { noSpare: !!set.noSpare });
      try { fs.writeFileSync(prefsPath(app), JSON.stringify(cur)); } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 120) }; }
    }
    return { ok: true, prefs: cur, launch: launchPrefs };
  });
  ipcMain.handle('mem-restart', () => { try { app.relaunch(); app.quit(); return { ok: true }; } catch (e) { return { ok: false }; } });
  ipcMain.handle('mem-snapshot', async () => {
    try { return await snapshot(electron); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) }; }
  });
  // { kind: 'window' | 'webcontents' | 'helper', id }
  ipcMain.handle('mem-close', (_e, p) => {
    p = p || {};
    try {
      const { BrowserWindow, webContents } = electron;
      const main = ctx.getWin();
      if (p.kind === 'window') {
        const w = BrowserWindow.fromId(+p.id);
        if (!w || w.isDestroyed() || w === main) return { ok: false, error: 'not closable' };
        w.close();
        return { ok: true };
      }
      if (p.kind === 'webcontents') {
        const wc = webContents.fromId(+p.id);
        if (!wc || wc.isDestroyed() || (main && wc === main.webContents)) return { ok: false, error: 'not closable' };
        const w = BrowserWindow.fromWebContents(wc);
        if (w && w !== main) { w.destroy(); return { ok: true }; }
        if (wc.getType() !== 'webview') { try { wc.close(); } catch (_) { wc.destroy && wc.destroy(); } return { ok: true }; }
        return { ok: false, error: 'webview' };
      }
      if (p.kind === 'helper') return { ok: !!ctx.killChild(+p.id) };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    return { ok: false, error: 'unknown' };
  });
}

module.exports = { register, snapshot, readPrefs };
