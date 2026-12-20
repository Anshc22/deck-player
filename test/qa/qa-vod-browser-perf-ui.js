'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/vod-browser-perf');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return false;
  const skip = new Set([
    'playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache',
    'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
    'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups'
  ]);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try {
      fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true });
    } catch (_) {}
  }
  return true;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-vod-perf-'));
  const hasReal = copyRealProfile(profile);
  assert.ok(hasReal, 'Real %APPDATA%\\Deck profile not found');

  const app = await _electron.launch({
    args: [ROOT, '--user-data-dir=' + profile],
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' },
    timeout: 120000
  });
  const errs = [];
  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => { errs.push(e.message); console.error('PAGEERROR:', e.message); });
    page.on('console', m => { if (m.type() === 'error') console.error('CONSOLE:', m.text()); });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
    await sleep(1500);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');

    // Open VOD browser (matching user's "All your channels" view)
    const openT0 = Date.now();
    await page.evaluate(() => {
      if (window.DeckStartup && typeof window.DeckStartup.all === 'function') window.DeckStartup.all();
      document.getElementById('vodBrowserBtn').click();
    });
    await page.waitForSelector('#vodBrowser.open', { timeout: 15000 });
    // Ensure we are on "All your channels" with "Last 7 days" and all channels selected (matching user screenshot)
    await page.evaluate(() => {
      if (typeof deckVodBrowserOpen === 'function') {
        const title = document.querySelector('#vodBrowser .vb-chan')?.textContent || '';
        if (!/all your channels/i.test(title)) {
          deckVodBrowserOpen({ platform: 'all', channel: 'favorites' });
        }
      }
      const allBtn = document.querySelector('#vodBrowser .vb-pick-all');
      if (allBtn && !allBtn.classList.contains('on')) allBtn.click();
      const rangeSel = document.querySelector('#vodBrowser .vb-range');
      if (rangeSel && rangeSel.value !== '7d') {
        rangeSel.value = '7d';
        rangeSel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    try {
      await page.waitForFunction(() => document.querySelectorAll('#vodBrowser .vb-card').length >= 24 && document.querySelectorAll('#vodBrowser .vb-pager button').length >= 4, null, { timeout: 30000 });
    } catch (e) {
      const diag = await page.evaluate(() => ({
        open: document.querySelector('#vodBrowser')?.classList.contains('open'),
        chan: document.querySelector('#vodBrowser .vb-chan')?.textContent || '',
        status: document.querySelector('#vodBrowser .vb-status')?.textContent || '',
        gridHtml: (document.querySelector('#vodBrowser .vb-grid')?.innerHTML || '').slice(0, 300),
        cards: document.querySelectorAll('#vodBrowser .vb-card').length
      }));
      console.error('TIMEOUT DIAG:', JSON.stringify(diag));
      throw e;
    }
    // Let initial feed settle briefly (user screenshot shows "101+ videos · the last 7 days · from 101 channels")
    await sleep(2500);
    const openMs = Date.now() - openT0;

    const state = await page.evaluate(() => {
      const vb = document.getElementById('vodBrowser');
      const pagerBtns = [...document.querySelectorAll('#vodBrowser .vb-pager button')].map(b => ({
        text: (b.textContent || '').trim(),
        disabled: b.disabled,
        active: b.classList.contains('on') || b.classList.contains('active') || b.getAttribute('aria-current') === 'page'
      }));
      return {
        status: document.querySelector('#vodBrowser .vb-status')?.textContent?.trim() || '',
        cards: document.querySelectorAll('#vodBrowser .vb-card').length,
        liveCards: document.querySelectorAll('#vodBrowser .vb-live .vb-card, #vodBrowser .vb-live-card').length,
        pagerBtns,
        totalDomNodes: document.getElementsByTagName('*').length,
        vbDomNodes: vb ? vb.getElementsByTagName('*').length : 0,
        viewport: { w: window.innerWidth, h: window.innerHeight }
      };
    });

    await page.screenshot({ path: path.join(OUT, '01-vod-browser-open.png') });

    // 1) Measure idle FPS with VOD browser open (2 seconds)
    const idle = await page.evaluate(() => new Promise(resolve => {
      const frames = [];
      const longTasks = [];
      let po;
      try {
        po = new PerformanceObserver(list => {
          for (const e of list.getEntries()) longTasks.push(Math.round(e.duration * 10) / 10);
        });
        po.observe({ entryTypes: ['longtask'] });
      } catch (_) {}
      let last = performance.now();
      const start = last;
      function tick(now) {
        frames.push(now - last);
        last = now;
        if (now - start >= 2000) {
          if (po) po.disconnect();
          const sorted = [...frames].sort((a, b) => a - b);
          const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
          resolve({
            frames: frames.length,
            fps: Math.round((1000 / avg) * 10) / 10,
            avgMs: Math.round(avg * 10) / 10,
            p50Ms: Math.round(sorted[Math.floor(sorted.length * 0.5)] * 10) / 10,
            p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
            maxMs: Math.round(sorted[sorted.length - 1] * 10) / 10,
            gt17: frames.filter(x => x > 17.5).length,
            gt33: frames.filter(x => x > 33.4).length,
            gt50: frames.filter(x => x > 50).length,
            longTasks
          });
          return;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }));

    // 2) Flip through pages (1 -> 2 -> 3 -> 4 -> 5 -> 4 -> 3 -> 2 -> 1 -> Next -> Next -> Prev)
    // Start a continuous rAF + longtask monitor during the entire flipping session
    await page.evaluate(() => {
      window.__vbPerf = { frames: [], longTasks: [], clicks: [], running: true, last: performance.now(), start: performance.now() };
      try {
        window.__vbPerf.po = new PerformanceObserver(list => {
          for (const e of list.getEntries()) window.__vbPerf.longTasks.push(Math.round(e.duration * 10) / 10);
        });
        window.__vbPerf.po.observe({ entryTypes: ['longtask'] });
      } catch (_) {}
      function tick(now) {
        if (!window.__vbPerf.running) return;
        window.__vbPerf.frames.push(now - window.__vbPerf.last);
        window.__vbPerf.last = now;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });

    const cdpBefore = await cdp.send('Performance.getMetrics');
    const flipSequence = ['2', '3', '4', '5', '4', '3', '2', '1', '2', '3', '4', '5', '1'];
    for (const label of flipSequence) {
      const res = await page.evaluate(lbl => new Promise(resolve => {
        const btns = [...document.querySelectorAll('#vodBrowser .vb-pager button')];
        const btn = btns.find(b => (b.textContent || '').trim().replace(/[^\w+]/g, '') === lbl && !b.disabled)
          || btns.find(b => /next/i.test(b.textContent || '') && !b.disabled);
        if (!btn) return resolve({ skipped: true, lbl });
        const t0 = performance.now();
        btn.click();
        const afterClick = performance.now() - t0;
        requestAnimationFrame(() => {
          const raf1 = performance.now() - t0;
          requestAnimationFrame(() => {
            const raf2 = performance.now() - t0;
            resolve({
              lbl,
              clicked: (btn.textContent || '').trim(),
              syncMs: Math.round(afterClick * 10) / 10,
              raf1Ms: Math.round(raf1 * 10) / 10,
              raf2Ms: Math.round(raf2 * 10) / 10,
              cards: document.querySelectorAll('#vodBrowser .vb-card').length
            });
          });
        });
      }), label);
      await page.evaluate(r => window.__vbPerf.clicks.push(r), res);
      await sleep(120);
    }

    const cdpAfter = await cdp.send('Performance.getMetrics');
    const flip = await page.evaluate(() => {
      window.__vbPerf.running = false;
      if (window.__vbPerf.po) window.__vbPerf.po.disconnect();
      const frames = window.__vbPerf.frames;
      const sorted = [...frames].sort((a, b) => a - b);
      const avg = frames.reduce((a, b) => a + b, 0) / Math.max(1, frames.length);
      const clicks = window.__vbPerf.clicks.filter(c => !c.skipped);
      const syncs = clicks.map(c => c.syncMs);
      const raf1s = clicks.map(c => c.raf1Ms);
      return {
        totalMs: Math.round(performance.now() - window.__vbPerf.start),
        frames: frames.length,
        fps: Math.round((1000 / avg) * 10) / 10,
        avgMs: Math.round(avg * 10) / 10,
        p50Ms: Math.round((sorted[Math.floor(sorted.length * 0.5)] || 0) * 10) / 10,
        p95Ms: Math.round((sorted[Math.floor(sorted.length * 0.95)] || 0) * 10) / 10,
        maxMs: Math.round((sorted[sorted.length - 1] || 0) * 10) / 10,
        gt17: frames.filter(x => x > 17.5).length,
        gt33: frames.filter(x => x > 33.4).length,
        gt50: frames.filter(x => x > 50).length,
        longTasks: window.__vbPerf.longTasks,
        clickCount: clicks.length,
        avgSyncMs: Math.round((syncs.reduce((a, b) => a + b, 0) / Math.max(1, syncs.length)) * 10) / 10,
        maxSyncMs: Math.round(Math.max(0, ...syncs) * 10) / 10,
        avgRaf1Ms: Math.round((raf1s.reduce((a, b) => a + b, 0) / Math.max(1, raf1s.length)) * 10) / 10,
        maxRaf1Ms: Math.round(Math.max(0, ...raf1s) * 10) / 10,
        clicks
      };
    });

    const mBefore = Object.fromEntries(cdpBefore.metrics.map(m => [m.name, m.value]));
    const mAfter = Object.fromEntries(cdpAfter.metrics.map(m => [m.name, m.value]));
    const cdpDelta = {};
    for (const k of ['LayoutCount', 'LayoutDuration', 'RecalcStyleCount', 'RecalcStyleDuration', 'ScriptDuration', 'TaskDuration', 'Nodes']) {
      if (k in mAfter) {
        cdpDelta[k] = k === 'Nodes'
          ? mAfter[k]
          : Math.round((mAfter[k] - (mBefore[k] || 0)) * 10000) / 10; // ms for durations, count*1000 if not duration
      }
    }
    // Fix count keys (not seconds)
    cdpDelta.LayoutCount = (mAfter.LayoutCount || 0) - (mBefore.LayoutCount || 0);
    cdpDelta.RecalcStyleCount = (mAfter.RecalcStyleCount || 0) - (mBefore.RecalcStyleCount || 0);

    const report = { openMs, state, idle, flip, cdpDelta, errs };
    fs.writeFileSync(path.join(OUT, 'baseline-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));

    assert.equal(errs.length, 0, 'Page errors: ' + errs.join('; '));
    assert.ok(flip.fps >= 58, `Expected >= 58 fps while flipping pages, got ${flip.fps} fps (avg ${flip.avgMs}ms, p95 ${flip.p95Ms}ms, max ${flip.maxMs}ms, sync avg ${flip.avgSyncMs}ms)`);
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
