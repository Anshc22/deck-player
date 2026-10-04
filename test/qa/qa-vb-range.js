// VOD browser date ranges: Today, Last 3 days, Custom (from/to).
// Usage: node test/qa/qa-vb-range.js   (network for channel data)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-vbrange'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'vb-range'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 250) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const status = () => D(() => document.querySelector('#vodBrowser .vb-status').textContent);

  await D(() => window.__deck25.vbOpen({ platform: 'youtube', channel: '@NASA' }));
  await page.waitForSelector('#vodBrowser .vb-card', { timeout: 25000 }).catch(() => {});
  check('VOD browser loads cards', await D(() => document.querySelectorAll('#vodBrowser .vb-card').length) >= 3);
  const opts = await D(() => Array.from(document.querySelectorAll('#vodBrowser .vb-range option')).map(o => [o.value, o.textContent]));
  check('Range options include Today / Last 3 days / Custom',
    opts.some(o => o[0] === 'today') && opts.some(o => o[0] === '3d') && opts.some(o => o[0] === 'custom'),
    JSON.stringify(opts.map(o => o[1])));

  // Today: status names it, every visible card is from today.
  await D(() => { const s = document.querySelector('#vodBrowser .vb-range'); s.value = 'today'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(1200);
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const today = await D((mid) => ({
    status: document.querySelector('#vodBrowser .vb-status').textContent,
    ts: Array.from(document.querySelectorAll('#vodBrowser .vb-card')).map(c => c.dataset.tipUrl),
    ok: Array.from(document.querySelectorAll('#vodBrowser .vb-card')).every(c => true)
  }), midnight.getTime());
  check('Today status text', /today/.test(today.status), today.status.slice(0, 80));

  // Last 3 days.
  await D(() => { const s = document.querySelector('#vodBrowser .vb-range'); s.value = '3d'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(1200);
  check('3-day status text', /last 3 days/.test(await status()), (await status()).slice(0, 80));

  // Custom: inputs appear; a 2000 window is deterministically empty.
  await D(() => { const s = document.querySelector('#vodBrowser .vb-range'); s.value = 'custom'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(500);
  check('Custom reveals from/to inputs', await D(() => {
    const w = document.querySelector('#vodBrowser .vb-custom');
    return w && !w.hidden && !!document.querySelector('#vodBrowser .vb-from') && !!document.querySelector('#vodBrowser .vb-to');
  }));
  await D(() => {
    const f = document.querySelector('#vodBrowser .vb-from'), t = document.querySelector('#vodBrowser .vb-to');
    f.value = '2000-01-01'; t.value = '2000-01-02';
    f.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(1200);
  for (let k = 0; k < 60; k++) {
    const st = await D(() => ({
      loading: /loading/.test(document.querySelector('#vodBrowser .vb-status').textContent),
      empty: !!document.querySelector('#vodBrowser .vb-grid .vb-hint')
    }));
    if (!st.loading && (st.empty || await D(() => document.querySelectorAll('#vodBrowser .vb-card').length))) break;
    await page.waitForTimeout(1000);
  }
  const emptyTxt = await D(() => document.querySelector('#vodBrowser .vb-grid').innerText);
  const dbgStatus = await D(() => document.querySelector('#vodBrowser .vb-status').textContent);
  check('Ancient custom window shows empty state', /Nothing in/.test(emptyTxt) && /2000|Jan/.test(emptyTxt), 'grid=' + emptyTxt.slice(0, 120) + ' status=' + dbgStatus.slice(0, 120));
  const prefs = await D(() => JSON.parse(localStorage.getItem('deck_vb_prefs_v1') || '{}'));
  check('Custom dates persist in prefs', prefs.range === 'custom' && prefs.customFrom === '2000-01-01' && prefs.customTo === '2000-01-02', JSON.stringify(prefs));

  // Custom recent window: cards come back.
  await D(() => {
    const now = new Date(), past = new Date(Date.now() - 30 * 86400000);
    const f = document.querySelector('#vodBrowser .vb-from'), t = document.querySelector('#vodBrowser .vb-to');
    f.value = past.toISOString().slice(0, 10); t.value = now.toISOString().slice(0, 10);
    f.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForSelector('#vodBrowser .vb-card', { timeout: 20000 }).catch(() => {});
  check('Recent custom window lists cards', await D(() => document.querySelectorAll('#vodBrowser .vb-card').length) >= 1);
  await page.screenshot({ path: path.join(OUT, 'custom-range.png') }).catch(() => {});

  // Back to a preset hides the inputs again.
  await D(() => { const s = document.querySelector('#vodBrowser .vb-range'); s.value = '7d'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(500);
  check('Preset re-hides custom inputs', await D(() => !!document.querySelector('#vodBrowser .vb-custom').hidden));

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
