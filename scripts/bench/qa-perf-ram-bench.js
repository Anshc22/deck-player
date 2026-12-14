'use strict';
// Reusable before/after performance & RAM benchmark in silent Electron.
// Usage: node --require ./test/qa/lib/silent-electron.js scripts/bench/qa-perf-ram-bench.js [--label=baseline|after]
require('../../test/qa/lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('../../test/qa/lib/audit-app');

const label = (process.argv.find(a => a.startsWith('--label=')) || '--label=baseline').split('=')[1];
const OUT = path.resolve('test/output/perf-ram-bench');
const PROFILE = path.join(OUT, 'profile-' + label);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const t0 = Date.now();
  const { app, page, errors } = await launch({ profile: PROFILE });
  try {
    await page.setViewportSize({ width: 1706, height: 720 });
    const tBoot = Date.now() - t0;
    await page.evaluate(() => window.DeckStartup.all());
    const tReady = Date.now() - t0;
    await page.waitForTimeout(800);

    // 1) Measure idle memory, JS heap, DOM count, and 4s idle activity (timers, localStorage reads, FPS, long tasks).
    const idle = await page.evaluate(async () => {
      const snap = window.deck?.memSnapshot ? await window.deck.memSnapshot() : null;
      const heap = performance.memory ? {
        usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2),
        totalMB: +(performance.memory.totalJSHeapSize / 1048576).toFixed(2)
      } : null;
      const domNodes = document.querySelectorAll('*').length;

      // Instrument localStorage.getItem + JSON.parse + rAF frame pacing over 4 seconds of idle.
      let lsReads = 0, jsonParses = 0, frames = 0;
      const frameDeltas = [];
      const origGet = Storage.prototype.getItem;
      const origParse = JSON.parse;
      Storage.prototype.getItem = function() { lsReads++; return origGet.apply(this, arguments); };
      JSON.parse = function() { jsonParses++; return origParse.apply(this, arguments); };
      const longTasks = [];
      let po = null;
      try {
        po = new PerformanceObserver(list => { for (const e of list.getEntries()) longTasks.push(+e.duration.toFixed(1)); });
        po.observe({ entryTypes: ['longtask'] });
      } catch (_) {}

      let last = performance.now(), running = true;
      const rafLoop = (now) => {
        if (!running) return;
        frameDeltas.push(now - last);
        last = now;
        frames++;
        requestAnimationFrame(rafLoop);
      };
      requestAnimationFrame(rafLoop);
      await new Promise(r => setTimeout(r, 4000));
      running = false;
      Storage.prototype.getItem = origGet;
      JSON.parse = origParse;
      if (po) po.disconnect();

      frameDeltas.sort((a, b) => a - b);
      const p95 = frameDeltas.length ? +frameDeltas[Math.min(frameDeltas.length - 1, Math.floor(frameDeltas.length * 0.95))].toFixed(2) : 0;
      const maxFrame = frameDeltas.length ? +frameDeltas[frameDeltas.length - 1].toFixed(2) : 0;

      const procs = (snap && snap.procs) ? snap.procs.map(p => ({ name: p.name || p.type, mb: +(p.mb || 0).toFixed(1) })) : [];
      return {
        totalMemMB: snap ? +(snap.total || 0).toFixed(1) : null,
        procs,
        heap,
        domNodes,
        idle4s: {
          lsReads,
          jsonParses,
          fps: +(frames / 4).toFixed(1),
          frameP95ms: p95,
          frameMaxMs: maxFrame,
          longTaskCount: longTasks.length,
          longTaskMaxMs: longTasks.length ? Math.max(...longTasks) : 0
        },
        startupStats: window.__deck25?.performanceState?.()?.startup || null
      };
    });

    // 2) Heavy library / favorites / queue render stress test (200 favorites + 200 library + 60 queue items).
    const stress = await page.evaluate(async () => {
      const favs = Array.from({ length: 200 }, (_, i) => ({
        url: `https://www.youtube.com/watch?v=vid${String(i).padStart(8, '0')}`,
        label: `Channel ${i % 25} - Episode ${i} Long Title For Layout Testing`,
        kind: 'youtube'
      }));
      const q = Array.from({ length: 200 }, (_, i) => ({
        url: `https://www.youtube.com/watch?v=que${String(i).padStart(8, '0')}`,
        label: `Queued Video ${i} - Stress Test Item`,
        kind: 'youtube'
      }));
      localStorage.setItem('deck_favorites', JSON.stringify(favs));
      localStorage.setItem('deck_yt_queue_v1', JSON.stringify(q));
      return true;
    });
    void stress;
    await page.reload({ waitUntil: 'domcontentloaded' });
    const tReloadStart = Date.now();
    await page.evaluate(() => window.DeckStartup.all());
    const tReloadReady = Date.now() - tReloadStart;
    await page.waitForTimeout(600);

    const heavy = await page.evaluate(async () => {
      // Populate 60 items in Media queue and open it.
      if (window.DeckPlayQueue) {
        const items = Array.from({ length: 60 }, (_, i) => ({
          url: `https://www.youtube.com/watch?v=mpq${String(i).padStart(8, '0')}`,
          label: `Play Queue Video ${i}`
        }));
        window.DeckPlayQueue.addMany(items);
        window.DeckPlayQueue.open();
      }
      await new Promise(r => setTimeout(r, 200));
      const tPq0 = performance.now();
      for (let i = 0; i < 10; i++) window.DeckPlayQueue?.render?.();
      const pqRenderMs = +((performance.now() - tPq0) / 10).toFixed(2);

      // Measure repeated Media library render (if queue panel is open).
      const qBtn = document.getElementById('queueOpenBtn') || document.querySelector('.q-rail');
      if (qBtn) qBtn.click();
      await new Promise(r => setTimeout(r, 200));

      const domNodesHeavy = document.querySelectorAll('*').length;
      const heapHeavy = performance.memory ? {
        usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2),
        totalMB: +(performance.memory.totalJSHeapSize / 1048576).toFixed(2)
      } : null;
      const snapHeavy = window.deck?.memSnapshot ? await window.deck.memSnapshot() : null;
      return {
        pqRenderMs,
        domNodesHeavy,
        heapHeavy,
        totalMemHeavyMB: snapHeavy ? +(snapHeavy.total || 0).toFixed(1) : null
      };
    });

    const result = {
      label,
      at: new Date().toISOString(),
      tBootMs: tBoot,
      tReadyMs: tReady,
      tReloadReadyMs: tReloadReady,
      idle,
      heavy,
      errors
    };
    const outFile = path.join(OUT, `${label}.json`);
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await app.close();
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})();
