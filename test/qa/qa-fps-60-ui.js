'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/fps-audit');
const ASSERT_MODE = process.argv.includes('--assert');
const BIG_DATA = process.argv.includes('--big-data') || process.env.DECK_BIG_DATA === '1';
const MIN_FPS = Number(process.env.DECK_MIN_FPS || 58);

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups', 'deck-sync-state.json', 'deck-lan-peer.json']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

async function measureScenario(win, name, durationMs, actionFn, targetFps) {
  await win.evaluate(() => {
    const labelOf = (el) => {
      if (!el || el.nodeType !== 1) return '#non-el';
      let s = el.tagName.toLowerCase();
      if (el.id) s += '#' + el.id;
      else if (el.className && typeof el.className === 'string') {
        const cls = el.className.trim().split(/\s+/).slice(0, 2).join('.');
        if (cls) s += '.' + cls;
      }
      return s;
    };
    window.__fpsProbe = {
      running: true,
      frames: [],
      first: 0,
      last: 0,
      mutations: 0,
      attrMutations: 0,
      childMutations: 0,
      longFrames: 0,
      veryLongFrames: 0,
      topTargets: Object.create(null),
      bigChurns: [],
      domNodes: document.getElementsByTagName('*').length
    };
    const mo = new MutationObserver((list) => {
      const p = window.__fpsProbe;
      if (!p.running) return;
      p.mutations += list.length;
      for (const m of list) {
        const key = labelOf(m.target) + (m.type === 'attributes' ? '[' + m.attributeName + ']' : '(child)');
        p.topTargets[key] = (p.topTargets[key] || 0) + 1;
        if (m.type === 'attributes') p.attrMutations++;
        else {
          p.childMutations++;
          if (m.addedNodes.length >= 20 || m.removedNodes.length >= 20) {
            p.bigChurns.push({ target: labelOf(m.target), add: m.addedNodes.length, rem: m.removedNodes.length });
          }
        }
      }
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    window.__fpsProbe._mo = mo;
    const tick = (now) => {
      const p = window.__fpsProbe;
      if (!p.running) return;
      if (p.first === 0) {
        p.first = now;
        p.last = now;
      } else {
        const dt = now - p.last;
        if (dt > 0.5) {
          p.frames.push(dt);
          if (dt > 20) p.longFrames++;
          if (dt > 34) p.veryLongFrames++;
          p.last = now;
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  if (actionFn) {
    await actionFn();
  } else {
    await win.waitForTimeout(durationMs);
  }

  const res = await win.evaluate(() => {
    const p = window.__fpsProbe;
    p.running = false;
    try { p._mo.disconnect(); } catch (_) {}
    const f = p.frames.slice();
    const sorted = f.slice().sort((a, b) => a - b);
    const spanMs = p.last - p.first;
    const avgDt = f.length ? spanMs / f.length : 0;
    const fps = spanMs > 0 ? (f.length * 1000) / spanMs : 0;
    const p50 = sorted.length ? sorted[Math.floor(sorted.length * 0.5)] : 0;
    const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;
    const max = sorted.length ? sorted[sorted.length - 1] : 0;
    const top = Object.entries(p.topTargets).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return {
      frames: f.length,
      fps: Number(fps.toFixed(1)),
      avgDt: Number(avgDt.toFixed(2)),
      p50: Number(p50.toFixed(2)),
      p95: Number(p95.toFixed(2)),
      max: Number(max.toFixed(2)),
      longFrames: p.longFrames,
      veryLongFrames: p.veryLongFrames,
      mutations: p.mutations,
      attrMutations: p.attrMutations,
      childMutations: p.childMutations,
      topTargets: top,
      bigChurns: p.bigChurns.slice(0, 6),
      domNodes: p.domNodes
    };
  });

  const effMin = targetFps || MIN_FPS;
  const ok = res.fps >= effMin;
  console.log(`${ok ? 'PASS' : 'FAIL'} [${name}] fps=${res.fps} avg=${res.avgDt}ms p50=${res.p50}ms p95=${res.p95}ms max=${res.max}ms >20ms=${res.longFrames}/${res.frames} >34ms=${res.veryLongFrames} muts=${res.mutations} dom=${res.domNodes}`);
  if (res.mutations > 100 || !ok) {
    console.log('   topTargets:', JSON.stringify(res.topTargets));
    if (res.bigChurns.length) console.log('   bigChurns:', JSON.stringify(res.bigChurns));
  }
  return { name, ok, ...res };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-fps-audit-'));
  copyRealProfile(profile);

  const app = await electron.launch({
    args: ['.', '--mute-audio', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });

  const results = [];
  const pageErrors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', e => pageErrors.push(String(e)));
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; if (w) { w.show(); w.focus(); } }).catch(() => {});
    await win.setViewportSize({ width: 1600, height: 1000 });
    await win.waitForLoadState('domcontentloaded');
    await win.waitForTimeout(3500);
    await win.evaluate(() => { window.DeckStartup?.all?.(); });
    await win.waitForTimeout(5500);

    if (BIG_DATA) {
      const seeded = await win.evaluate(() => {
        const now = Date.now();
        // 1. Seed 520 Media Library items (mix of YouTube, Twitch, Kick, and 220 TV episodes across 11 shows)
        const q = [];
        for (let i = 0; i < 300; i++) {
          const plat = i % 3 === 0 ? 'yt' : (i % 3 === 1 ? 'tw' : 'kk');
          const url = plat === 'yt'
            ? `https://www.youtube.com/watch?v=bigVid${String(i).padStart(5, '0')}`
            : (plat === 'tw' ? `https://www.twitch.tv/videos/${2000000000 + i}` : `https://kick.com/channel${i % 40}/videos/vid-${i}`);
          q.push({ url, label: `Big Dataset Video #${i + 1} — Channel ${(i % 40) + 1}`, channel: `Channel ${(i % 40) + 1}`, dur: 1800 + (i % 60) * 60 });
        }
        const shows = ['Bosch', 'Cracker', 'Severance', 'Andor', 'Fargo', 'Shogun', 'Slow Horses', 'Silo', 'Fallout', 'True Detective', 'The Bear'];
        const resume = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}');
        for (let s = 0; s < shows.length; s++) {
          for (let ep = 1; ep <= 20; ep++) {
            const season = ep <= 10 ? 1 : 2;
            const num = ep <= 10 ? ep : ep - 10;
            const code = `S${String(season).padStart(2, '0')}E${String(num).padStart(2, '0')}`;
            const url = `file:///C:/Videos/${shows[s].replace(/\s+/g, '.')}/${shows[s].replace(/\s+/g, '.')}.${code}.1080p.WEB-DL.mkv`;
            q.push({ url, label: `${shows[s]} ${code}`, local: true, dur: 3200 });
            if (ep === 1) resume[url] = { u: url, t: 900 + s * 60, dur: 3200, label: `${shows[s]} ${code}`, at: now - s * 3600000 };
          }
        }
        localStorage.setItem('deck_yt_queue_v1', JSON.stringify({ items: q, index: 0, updatedAt: now }));
        localStorage.setItem('deck_resume_v1', JSON.stringify(resume));

        // 2. Seed 2,100 Watch History rows
        const hist = [];
        for (let i = 0; i < 2100; i++) {
          const ts = now - i * 2400000;
          hist.push({
            url: `https://www.youtube.com/watch?v=hist${String(i).padStart(6, '0')}`,
            label: `History Entry #${i + 1} — Documentary / VOD Stream ${(i % 50) + 1}`,
            channel: `Creator ${(i % 50) + 1}`,
            at: ts,
            watched: 600 + (i % 2400),
            dur: 3600
          });
        }
        localStorage.setItem('deck_watch_history_v1', JSON.stringify(hist));

        // 3. Seed 25 Playlists
        const pls = [];
        for (let p = 0; p < 25; p++) {
          pls.push({
            id: 'pl-big-' + p,
            name: `Big Playlist ${p + 1}`,
            items: q.slice(p * 10, p * 10 + 15).map(x => ({ url: x.url, label: x.label }))
          });
        }
        localStorage.setItem('deck_playlists_v1', JSON.stringify(pls));
        return { queue: q.length, hist: hist.length, playlists: pls.length, tvEps: shows.length * 20 };
      });
      console.log('BIG_DATA SEEDED:', JSON.stringify(seeded));
      await win.reload({ waitUntil: 'domcontentloaded' });
      await win.waitForTimeout(3500);
      await win.evaluate(() => { window.DeckStartup?.all?.(); });
      await win.waitForTimeout(5500);
    }

    const smoothScroll = (sel, totalPx, durMs) => win.evaluate(({ sel, totalPx, durMs }) => new Promise((resolve) => {
      const el = document.querySelector(sel);
      if (!el) { setTimeout(resolve, durMs); return; }
      const start = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - start) / durMs);
        el.scrollTop = Math.round(totalPx * (p < 0.5 ? p * 2 : (1 - p) * 2));
        if (p < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    }), { sel, totalPx, durMs });

    // Measure live host VSync ceiling (p50 of idle rAF) so 56-60Hz power-managed displays report accurate vsync saturation
    const vsync = await win.evaluate(() => new Promise(resolve => {
      const dts = []; let last = 0, first = 0;
      const tick = (now) => {
        if (!first) { first = last = now; }
        else { const dt = now - last; if (dt > 0.5) { dts.push(dt); last = now; } }
        if (dts.length >= 60) {
          dts.sort((a, b) => a - b);
          const p50 = dts[Math.floor(dts.length * 0.5)];
          resolve({ p50: +p50.toFixed(2), ceilingFps: +(1000 / p50).toFixed(1) });
        } else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    const targetFps = Math.min(MIN_FPS, Number((vsync.ceilingFps * 0.94).toFixed(1)));
    console.log(`VSYNC_BASELINE: p50=${vsync.p50}ms ceiling=${vsync.ceilingFps}fps target>=${targetFps}fps (configured MIN_FPS=${MIN_FPS})`);

    // 1. Idle Home
    results.push(await measureScenario(win, '1.idle-home', 2000, null, targetFps));
    await win.screenshot({ path: path.join(OUT, '01-home-60fps.png') });

    // 2. Home smooth scroll + hover
    results.push(await measureScenario(win, '2.home-scroll-hover', 1800, async () => {
      await win.mouse.move(620, 320);
      await smoothScroll('.dk-empty-home', 900, 1600);
    }, targetFps));

    // 3. Library smooth scroll + group toggles
    results.push(await measureScenario(win, '3.library-scroll-groups', 1800, async () => {
      await smoothScroll('#queueList', 600, 1200);
      await win.evaluate(() => {
        const h = document.querySelector('#queueList .lg-head');
        if (h) h.click();
      });
      await win.waitForTimeout(350);
      await win.evaluate(() => {
        const h = document.querySelector('#queueList .lg-head');
        if (h) h.click();
      });
      await win.waitForTimeout(300);
    }, targetFps));

    // 4. Saved & Collections drawer smooth scroll
    await win.evaluate(() => {
      const lib = document.getElementById('library');
      if (lib && lib.classList.contains('collapsed')) document.getElementById('libToggle')?.click();
    });
    await win.waitForTimeout(450);
    results.push(await measureScenario(win, '4.saved-drawer-scroll', 1600, async () => {
      await smoothScroll('#libraryBody', 700, 1500);
    }, targetFps));

    // 5. Command Palette + Universal Search typing
    await win.keyboard.press('Control+k');
    await win.waitForTimeout(550);
    results.push(await measureScenario(win, '5.palette-universal-search', 1800, async () => {
      await win.evaluate(async () => {
        const inp = document.getElementById('paletteInput');
        if (!inp) return;
        for (const q of ['f', 'fe', 'fer', 'fern']) {
          inp.value = q;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(r => setTimeout(r, 320));
        }
      });
    }, targetFps));
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);

    // 6. TV & Local Series Library smooth scroll
    await win.evaluate(() => { window.__deck25?.tvLibraryOpen?.(); });
    await win.waitForTimeout(600);
    results.push(await measureScenario(win, '6.tv-library-scroll', 1800, async () => {
      await smoothScroll('#tvLibBody', 800, 1600);
    }, targetFps));
    await win.screenshot({ path: path.join(OUT, '02-tv-library-60fps.png') });
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);

    // 7. VOD Browser smooth scroll + hover sweep over real .vb-content container
    await win.evaluate(() => { document.getElementById('vodBrowserBtn')?.click(); });
    await win.waitForTimeout(900);
    const vodGuards = await win.evaluate(() => {
      let badBodyHas = 0;
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules)) {
            const sel = rule.selectorText || '';
            if (/(^|[\s,>+~])body:has\(/i.test(sel)) badBodyHas++;
          }
        } catch (_) {}
      }
      return { badBodyHas, dkModalOpen: document.body.classList.contains('dk-modal-open') };
    });
    if (vodGuards.badBodyHas !== 0 || !vodGuards.dkModalOpen) {
      throw new Error('VOD modal perf guard failed: ' + JSON.stringify(vodGuards));
    }
    results.push(await measureScenario(win, '7.vod-browser-scroll', 1800, async () => {
      await win.mouse.move(700, 460);
      for (let i = 0; i < 16; i++) {
        await win.mouse.wheel(0, i < 8 ? 160 : -160);
        await win.mouse.move(500 + (i % 4) * 220, 380 + ((i >> 2) % 2) * 200);
        await win.waitForTimeout(95);
      }
    }, targetFps));
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);

    // 8. History & Stats smooth scroll
    await win.evaluate(() => { document.getElementById('historyBtn')?.click(); });
    await win.waitForTimeout(750);
    results.push(await measureScenario(win, '8.history-stats-scroll', 1800, async () => {
      await smoothScroll('#histStatsScroll', 1200, 1600);
    }, targetFps));
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);

    // 9. Settings tab switching + scroll
    await win.evaluate(() => { document.getElementById('settingsBtn')?.click(); });
    await win.waitForTimeout(500);
    results.push(await measureScenario(win, '9.settings-tabs-scroll', 1800, async () => {
      await win.evaluate(async () => {
        const navs = Array.from(document.querySelectorAll('#settingsModal .set-nav-item')).slice(0, 5);
        for (const n of navs) {
          n.click();
          await new Promise(r => setTimeout(r, 300));
        }
      });
    }, targetFps));
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);

    // 10. Now-Playing bar visible (always-on toggled + periodic ticks)
    await win.evaluate(() => {
      window.__deck25?.nowPlayingSetAlways?.(true);
      window.__deck25?.nowPlayingRefresh?.();
    });
    await win.waitForTimeout(250);
    results.push(await measureScenario(win, '10.now-playing-bar-active', 2000, null, targetFps));
    await win.screenshot({ path: path.join(OUT, '03-now-playing-60fps.png') });

    const resFile = BIG_DATA ? 'fps-results-big-data.json' : 'fps-results.json';
    fs.writeFileSync(path.join(OUT, resFile), JSON.stringify({ bigData: BIG_DATA, vsync, targetFps, results, pageErrors }, null, 2));
    const failed = results.filter(r => !r.ok);
    console.log(`\nSUMMARY${BIG_DATA ? ' (BIG DATA)' : ''}: ${results.length - failed.length}/${results.length} >= ${targetFps}fps (vsync ceiling ${vsync.ceilingFps}fps) | pageErrors=${pageErrors.length}`);
    if (ASSERT_MODE && (failed.length > 0 || pageErrors.length > 0)) {
      process.exitCode = 1;
    }
  } finally {
    await app.close().catch(() => {});
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
})();
