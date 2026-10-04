// Refresh profiler: seeds the app, observes every DOM mutation for SECS seconds and reports
// elements that get rebuilt — especially no-op rebuilds (identical content re-rendered) and
// recreated <img> nodes (visible flicker).
// Usage: SECS=40 LOAD=url1,url2 PRE="..." node test/qa/qa-sweep-refresh.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-refresh'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1500, height: 920 }); await page.waitForTimeout(2500);
  const errs = []; page.on('pageerror', e => errs.push(String(e.stack || e.message).split('\n').slice(0, 2).join(' <- ')));
  await page.evaluate(() => {
    const d = window.__deck25;
    [['https://www.twitch.tv/xqc', 'Twitch · xQc'], ['https://kick.com/xqc', 'Kick · xqc'], ['https://www.youtube.com/@NASA', 'YouTube · NASA'], ['https://www.twitch.tv/caedrel', 'Twitch · Caedrel']].forEach(([u, l]) => { try { d.favAdd(u, l, []); } catch (e) {} });
    [['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Rick Astley - Never Gonna Give You Up'], ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Me at the zoo'], ['https://www.twitch.tv/caedrel', 'Caedrel'], ['https://kick.com/xqc', 'xqc']].forEach(([u, l]) => { try { d.queueAdd(u, l); } catch (e) {} });
    try { d.wlAdd('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'Big Buck Bunny 60fps 4K'); } catch (e) {}
  });
  if (process.env.LOAD) { for (const [i, u] of process.env.LOAD.split(',').entries()) { await page.evaluate(([u, i]) => window.__deck25.qaLoad(u, i), [u, i]); await page.waitForTimeout(1200); } }
  if (process.env.PRE) { await page.evaluate(new Function(process.env.PRE)); }
  await page.waitForTimeout(+process.env.SETTLE || 10000);
  await page.evaluate(() => {
    const desc = (n) => { const p = []; let e = n && n.nodeType === 1 ? n : n && n.parentElement; let k = 0;
      while (e && e !== document.body && k < 5) { let s = e.tagName.toLowerCase(); if (e.id) { s += '#' + e.id; p.unshift(s); break; } if (e.classList.length) s += '.' + [...e.classList].slice(0, 2).join('.'); p.unshift(s); e = e.parentElement; k++; }
      return p.join('>'); };
    const html = (list) => [...list].map(n => n.nodeType === 1 ? n.outerHTML : n.textContent).join('');
    const R = window.__refresh = { rows: {}, imgs: {}, painted: {} };
    const seen = new WeakSet(); document.querySelectorAll('img').forEach(i => seen.add(i));
    const frame = () => { document.querySelectorAll('img').forEach(i => { if (seen.has(i)) return; seen.add(i); const k = desc(i.parentElement); R.painted[k] = (R.painted[k] || 0) + 1; }); requestAnimationFrame(() => setTimeout(frame, 0)); };
    requestAnimationFrame(() => setTimeout(frame, 0));
    const bump = (key, f) => { const r = R.rows[key] || (R.rows[key] = { n: 0, noop: 0, kind: {} }); r.n++; if (f.noop) r.noop++; r.kind[f.kind] = (r.kind[f.kind] || 0) + 1; };
    new MutationObserver((muts) => {
      for (const m of muts) {
        const key = desc(m.target);
        if (m.type === 'childList') {
          if (!m.addedNodes.length && !m.removedNodes.length) continue;
          const noop = m.removedNodes.length > 0 && html(m.removedNodes) === html(m.addedNodes);
          bump(key, { noop, kind: 'child' });
          m.addedNodes.forEach(a => { if (a.nodeType !== 1) return; const imgs = a.tagName === 'IMG' ? [a] : a.querySelectorAll ? a.querySelectorAll('img') : []; if (imgs.length) R.imgs[key] = (R.imgs[key] || 0) + imgs.length; });
        } else if (m.type === 'attributes') {
          const nv = m.target.getAttribute(m.attributeName);
          bump(key + ' @' + m.attributeName, { noop: nv === m.oldValue, kind: 'attr' });
        } else if (m.type === 'characterData') {
          bump(key + ' #text', { noop: m.target.data === m.oldValue, kind: 'text' });
        }
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true });
  });
  if (process.env.ACT) { await page.evaluate(new Function(process.env.ACT)); }
  const secs = +process.env.SECS || 40;
  await page.waitForTimeout(secs * 1000);
  const out = await page.evaluate((secs) => {
    const R = window.__refresh; const rows = Object.entries(R.rows).map(([k, v]) => ({ k, n: v.n, noop: v.noop, per10s: +(v.n / secs * 10).toFixed(1) }));
    rows.sort((a, b) => b.noop - a.noop || b.n - a.n);
    const busy = rows.filter(r => r.noop < r.n).sort((a, b) => (b.n - b.noop) - (a.n - a.noop)).slice(0, 30);
    return { top: rows.filter(r => r.noop).slice(0, 45), busy, painted: Object.entries(R.painted).sort((a, b) => b[1] - a[1]).slice(0, 25), imgs: Object.entries(R.imgs).sort((a, b) => b[1] - a[1]).slice(0, 25) };
  }, secs);
  for (const r of out.top) console.log(String(r.n).padStart(5), String(r.noop).padStart(5), ' ', r.k);
  console.log('--- busiest real changes (n, noop) ---'); for (const r of out.busy) console.log(String(r.n).padStart(5), String(r.noop).padStart(5), ' ', r.k);
  console.log('--- recreated <img> by parent ---'); for (const [k, n] of out.imgs) console.log(String(n).padStart(5), ' ', k);
  console.log('--- NEW <img> actually painted, by parent ---'); for (const [k, n] of out.painted) console.log(String(n).padStart(5), ' ', k);
  if (errs.length) console.log('ERRS', errs.slice(0, 5));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
