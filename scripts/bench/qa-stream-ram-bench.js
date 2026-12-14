'use strict';
// Multi-stream RAM benchmark: measures actual RAM across 0, 1, 2, 3, and 4 real playing videos.
// Usage: node --require ./test/qa/lib/silent-electron.js scripts/bench/qa-stream-ram-bench.js [--label=baseline|after]
require('../../test/qa/lib/silent-electron');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch } = require('../../test/qa/lib/audit-app');

const label = (process.argv.find(a => a.startsWith('--label=')) || '--label=baseline').split('=')[1];
const OUT = path.resolve('test/output/stream-ram-bench');
const PROFILE = path.join(OUT, 'profile-' + label);
const FIXTURE_DIR = process.env.DECK_FIXTURE_DIR || path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Deck', 'playable');

function pickFixtures(n) {
  const files = fs.readdirSync(FIXTURE_DIR)
    .filter(f => /\.(mkv|mp4)$/i.test(f))
    .map(f => ({ name: f, full: path.join(FIXTURE_DIR, f), size: fs.statSync(path.join(FIXTURE_DIR, f)).size }))
    .sort((a, b) => a.size - b.size);
  if (files.length < n) throw new Error('Need ' + n + ' video fixtures in ' + FIXTURE_DIR + ', found ' + files.length);
  return files.slice(0, n).map(f => pathToFileURL(f.full).href);
}

async function sampleMem(page) {
  return page.evaluate(async () => {
    const snap = await window.deck.memSnapshot();
    const heap = performance.memory ? {
      usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1),
      totalMB: +(performance.memory.totalJSHeapSize / 1048576).toFixed(1)
    } : null;
    const videos = Array.from(document.querySelectorAll('video.nv-main')).map(v => ({
      ready: v.readyState,
      paused: v.paused,
      t: +(v.currentTime || 0).toFixed(2),
      w: v.videoWidth || 0,
      h: v.videoHeight || 0
    }));
    const activePreviewDecoders = Array.from(document.querySelectorAll('video.nv-hidden-pv')).filter(v => v.readyState > 0 || !!v.getAttribute('src')).length;
    const budget = window.__deck25?.ramBudgetState ? window.__deck25.ramBudgetState() : null;
    return {
      totalMB: +(snap.total || 0).toFixed(1),
      procs: (snap.procs || []).map(p => ({ name: p.name || p.type, mb: Math.round(p.mb || 0) })),
      helpers: (snap.helpers || []).map(h => ({ name: h.name || 'helper', mb: Math.round(h.mb || 0) })),
      heap,
      videos,
      activePreviewDecoders,
      budget
    };
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const urls = pickFixtures(4);
  const { app, page, errors } = await launch({ profile: PROFILE });
  const results = { label, at: new Date().toISOString(), stages: {}, errors: [] };
  try {
    await page.setViewportSize({ width: 1706, height: 720 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForTimeout(800);

    results.stages.idle0 = await sampleMem(page);

    for (let count = 1; count <= 4; count++) {
      await app.evaluate(({ BrowserWindow }, { count, url }) => {
        const win = BrowserWindow.getAllWindows()[0];
        if (!win) return;
        win.webContents.send('deck-remote-cmd', { type: 'layout', n: count });
        win.webContents.send('deck-remote-cmd', { type: 'load', url, slot: count - 1 });
      }, { count, url: urls[count - 1] });
      // Wait for the video element in slot (count - 1) to mount and start decoding.
      await page.waitForFunction((n) => {
        const vids = Array.from(document.querySelectorAll('video.nv-main, .screen video'));
        return vids.length >= n && vids.slice(0, n).every(v => v.readyState >= 2);
      }, count, { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => {
        document.querySelectorAll('video.nv-main').forEach(v => { try { if (v.paused) v.play().catch(() => {}); } catch (_) {} });
      });
      // Let all videos actively decode and buffer for 4s.
      await page.waitForTimeout(4000);
      results.stages['playing' + count] = await sampleMem(page);
    }

    results.errors = errors;
    fs.writeFileSync(path.join(OUT, label + '.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await app.close();
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
