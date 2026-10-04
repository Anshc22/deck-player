// Right-click "Add to Media queue" (and queue management) from detached
// windows on the other screen must land in the MAIN window's queue.
// Covers: main ctx menu, library panel ctx, queue panel play/remove/clear,
// batch transport, wall-menu fallback, dup handling, no clobbering.
// Usage: node test/qa/qa-ctx-queue.js   (offline)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-ctxqueue'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'ctx-queue'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 250) : '')); };
const YT1 = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const YT2 = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const YT3 = 'https://www.youtube.com/watch?v=QZzdxnQe3Yw';

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const main = await app.firstWindow(); await main.waitForSelector('#pinToggle'); await main.setViewportSize({ width: 1600, height: 900 }); await main.waitForTimeout(1500);
  const errs = [];
  const watch = (w, tag) => w.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(tag + ': ' + e.message); });
  watch(main, 'MAIN');
  const D = (fn, arg) => main.evaluate(fn, arg);
  const ctxAdd = async (win, sel) => {
    const el = win.locator(sel).first();
    await el.scrollIntoViewIfNeeded(); await win.waitForTimeout(300);
    await el.click({ button: 'right' }); await win.waitForTimeout(500);
    const item = win.locator('.deck-ctx-menu .ctx-item', { hasText: 'Add to Media queue' });
    if (!await item.count()) return 'no-menu';
    await item.first().click(); await win.waitForTimeout(900);
    return 'clicked';
  };
  const panelWin = async (panel) => {
    await D((p) => window.__deck25.run('/popout ' + p), panel);
    await main.waitForTimeout(2200);
    const w = app.windows().find(x => x.url().includes('panel=' + panel));
    if (w) watch(w, panel.toUpperCase());
    return w;
  };

  await D((a) => { window.__deck25.favAdd(a[0], 'Zoo', []); window.__deck25.favAdd(a[1], 'Lofi', []); window.__deck25.favAdd(a[2], 'Third', []); }, [YT1, YT2, YT3]);
  await D((a) => window.__deck25.queuePush(a, 'Lofi'), YT2);
  await main.waitForTimeout(400);

  // 1. Baseline: main-window ctx menu.
  check('main ctx add works', await ctxAdd(main, '#favChips .chip[data-url*="jNQXAC9IVRw"]') === 'clicked' &&
    JSON.stringify(await D(() => window.__deck25.queueUrls())) === JSON.stringify([YT2, YT1]));
  // Dup from main: no duplicate.
  await ctxAdd(main, '#favChips .chip[data-url*="jNQXAC9IVRw"]');
  check('dup adds nothing', (await D(() => window.__deck25.queueUrls())).length === 2 &&
    /Already in the queue/.test(await D(() => document.getElementById('errorLine').textContent)));

  // 2. Library panel on the "other screen": a THIRD video. The menu is
  // opened via a dispatched contextmenu (deterministic; synthetic right-click
  // routing is covered by the main-window step above and the probe runs).
  const lib = await panelWin('library');
  check('library panel opened', !!lib);
  const r1 = await lib.evaluate(() => {
    const chip = document.querySelector('#favChips .chip[data-url*="QZzdxnQe3Yw"]');
    if (!chip) return 'no-chip';
    const r = chip.getBoundingClientRect();
    chip.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 }));
    return document.querySelector('.deck-ctx-menu .ctx-item') ? 'menu' : 'no-menu';
  });
  if (r1 === 'menu') {
    await lib.locator('.deck-ctx-menu .ctx-item', { hasText: 'Add to Media queue' }).first().click();
    await main.waitForTimeout(1200);
  }
  await main.waitForTimeout(1500);
  const mq1 = await D(() => window.__deck25.queueUrls());
  const diag1 = await lib.evaluate(() => ({ pb: (document.getElementById('pbStatus') || {}).textContent || null, store: (() => { try { return JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{}').items.map(x => x.url); } catch (e) { return 'ERR'; } })() }));
  const merr1 = await D(() => document.getElementById('errorLine').textContent);
  check('panel ctx add lands on main (no clobber)', r1 === 'menu' && JSON.stringify(mq1) === JSON.stringify([YT2, YT1, YT3]), 'r1=' + r1 + ' main=' + JSON.stringify(mq1) + ' panelStore=' + JSON.stringify(diag1.store) + ' pb=' + diag1.pb + ' merr=' + merr1.slice(0, 60));
  await lib.screenshot({ path: path.join(OUT, 'panel-add.png') }).catch(() => {});

  // 3. Queue panel: play + remove + clear.
  const qpanel = await panelWin('queue');
  check('queue panel opened', !!qpanel);
  await qpanel.waitForTimeout(1200);
  const rows = qpanel.locator('#queuePanel .queue-item, .queue-item');
  check('queue panel lists 3 rows', await rows.count() === 3, await rows.count());
  // Dispatched clicks: same handlers, immune to repaint races under Playwright.
  const rowClick = (w, idx, title) => w.evaluate(([i, t]) => {
    const row = document.querySelectorAll('#queuePanel .queue-item, .queue-panel .queue-item')[i]
      || document.querySelectorAll('.queue-item')[i];
    if (!row) return 'no-row';
    const b = Array.from(row.querySelectorAll('button')).find(x => (x.title || x.textContent).indexOf(t) >= 0);
    if (!b) return 'no-btn';
    b.click();
    return 'clicked';
  }, [idx, title]);
  check('row play click dispatches', await rowClick(qpanel, 1, 'Play') === 'clicked');
  await main.waitForTimeout(1500);
  const idxAfterPlay = await D(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{}').index);
  const mainErr = await D(() => document.getElementById('errorLine').textContent);
  check('queue-panel play drives main index', idxAfterPlay === 1, 'index=' + idxAfterPlay + ' err=' + mainErr.slice(0, 80));
  check('row remove click dispatches', await rowClick(qpanel, 2, 'Remove') === 'clicked');
  await main.waitForTimeout(1000);
  const mq2 = await D(() => window.__deck25.queueUrls());
  check('queue-panel remove hits main', JSON.stringify(mq2) === JSON.stringify([YT2, YT1]), JSON.stringify(mq2));
  await qpanel.locator('#queueClearBtn').click();
  await main.waitForTimeout(1000);
  check('queue-panel clear empties main', (await D(() => window.__deck25.queueUrls())).length === 0);

  // 4. Batch transport from the playlists panel.
  await D((a) => window.__deck25.plAdd('CtxT', [{ url: a[0], label: 'Zoo' }, { url: a[1], label: 'Lofi' }]), [YT1, YT2]);
  const pplay = await panelWin('playlists');
  check('playlists panel opened', !!pplay);
  await pplay.evaluate((a) => window.deck.sendRemoteCmd({ type: 'queue-add-many', items: [{ url: a[0], label: 'Zoo' }, { url: a[1], label: 'Lofi' }] }), [YT1, YT2]);
  await main.waitForTimeout(1200);
  const mq4 = await D(() => window.__deck25.queueUrls());
  check('playlist batch lands on main', JSON.stringify(mq4) === JSON.stringify([YT1, YT2]), JSON.stringify(mq4));

  // 5. Wall window: mirrored slot offers the menu via fallback, add forwards.
  await D((u) => window.__deck25.loadInto(u, 0), 'file:///C:/ctx-wall-probe.mp4');
  await main.waitForTimeout(800);
  await D(() => window.__deck25.secondWindow('wall'));
  await main.waitForTimeout(2500);
  const wall = app.windows().find(w => w.url().includes('deckwindow=wall'));
  check('wall opened', !!wall);
  let wallMenu = 'no-wall';
  if (wall) {
    watch(wall, 'WALL');
    await wall.waitForTimeout(4000);
    wallMenu = await wall.evaluate(() => {
      const fr = document.querySelector('.screen-frame');
      if (!fr) return 'no-frame';
      const r = fr.getBoundingClientRect();
      fr.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }));
      const m = document.querySelector('.deck-ctx-menu');
      return m ? m.innerText.slice(0, 600) : 'no-menu';
    });
  }
  check('wall slot offers the Deck menu (fallback)', /Add to Media queue/.test(wallMenu), wallMenu);
  if (wall && /Add to Media queue/.test(wallMenu)) {
    const before = (await D(() => window.__deck25.queueUrls())).length;
    await wall.locator('.deck-ctx-menu .ctx-item', { hasText: 'Add to Media queue' }).first().click();
    await main.waitForTimeout(1200);
    const after = await D(() => window.__deck25.queueUrls());
    check('wall add lands on main', after.length === before + 1, JSON.stringify(after));
    await wall.screenshot({ path: path.join(OUT, 'wall-menu.png') }).catch(() => {});
  }

  check('No page errors anywhere', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
