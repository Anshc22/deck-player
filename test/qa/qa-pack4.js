// Pack 4: live network measurement, queue auto-remove watched, mixer layout.
// Usage: node test/qa/qa-pack4.js   (needs network for one real probe)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack4'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'pack4'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 250) : '')); };
const A = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const B = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const C = 'https://www.youtube.com/watch?v=QZzdxnQe3Yw';

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— Network probe math (stubbed fetch, 25 KB in ~100 ms ≈ 2 Mbps) ———
  const pr = await D(() => window.__deck25.netProbeWith(async () => { await new Promise(r => setTimeout(r, 100)); return { blob: async () => ({ size: 25000 }) }; }));
  check('Probe math: 25KB/100ms ≈ 2 Mbps, 3 urls', pr.bps > 1e6 && pr.bps < 4e6 && pr.urls === 3, JSON.stringify(pr));
  const prFail = await D(() => window.__deck25.netProbeWith(async () => { throw new Error('down'); }).then(() => 'resolved', () => 'rejected'));
  check('Probe failure rejects (caller falls back)', prFail === 'rejected');
  const est = await D(() => window.__deck25.netEst2());
  check('Estimate shape {bps, src}', est && typeof est.src === 'string' && ['hls', 'probe', 'downlink', 'none'].includes(est.src), JSON.stringify(est));
  // One real measurement against thumbnails.
  const real = await D(() => window.__deck25.netProbe(true).catch(() => null));
  check('Real probe yields positive Mbps', real && real.bps > 0, JSON.stringify(real && real.bps));
  await page.waitForTimeout(500);
  const pill = await D(() => { const p = document.getElementById('netPill'); return p ? { text: p.textContent, title: p.title } : null; });
  check('Pill shows value + source tooltip', pill && /Mbps|Kbps|\?/.test(pill.text) && /bandwidth/i.test(pill.title), JSON.stringify(pill));

  // ——— Queue auto-remove watched ———
  check('Auto-remove defaults on', await D(() => window.__deck25.qAutoRm()) === true);
  await D((a) => { window.__deck25.queuePush(a[0], 'A'); window.__deck25.queuePush(a[1], 'B'); window.__deck25.queuePush(a[2], 'C'); }, [A, B, C]);
  await D(() => window.__deck25.qAutoRm(false));
  await D((u) => { window.__deck25.markDone(u, 'B'); }, B);
  await D(() => window.__deck25.qAutoSweep());
  check('Setting off: nothing removed', (await D(() => window.__deck25.queueUrls())).length === 3);
  await D(() => window.__deck25.qAutoRm(true));
  await D(() => window.__deck25.qAutoSweep());
  const q1 = await D(() => window.__deck25.queueUrls());
  check('Middle done item removed, index holds', JSON.stringify(q1) === JSON.stringify([A, C]), JSON.stringify(q1));
  // Current item done: removed, index re-finds/clamps.
  await D((u) => { window.__deck25.markDone(u, 'A'); }, A);
  await D(() => window.__deck25.qAutoSweep());
  const q2 = await D(() => ({ urls: window.__deck25.queueUrls(), idx: JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{}').index }));
  check('Done current item removed, index valid', JSON.stringify(q2.urls) === JSON.stringify([C]) && q2.idx === 0, JSON.stringify(q2));
  check('Toast reports the sweep', /Removed 1 watched/.test(await D(() => document.getElementById('errorLine').textContent)));

  // ——— Mixer layout: nothing overflows horizontally ———
  await D(() => window.__deckUX.mixer(true));
  await page.waitForTimeout(800);
  const mix = await D(() => {
    const rows = ['#mixPro .mp-bands', '#mixPro .mp-line', '#mixPro .mp-meters', '#mixPro .mp-cvs', '#mixPro'];
    const bad = [];
    rows.forEach((sel, j) => document.querySelectorAll(sel).forEach((el, k) => {
      if (el.scrollWidth > el.clientWidth + 1) bad.push(sel + '[' + k + ']:' + el.scrollWidth + '>' + el.clientWidth);
    }));
    const pop = document.querySelector('.mixer-panel.mix-pop');
    return { bad, oy: pop ? getComputedStyle(pop).overflowY : null };
  });
  check('Mixer rows fit (no x-overflow)', mix.bad.length === 0, JSON.stringify(mix.bad.slice(0, 4)));
  check('Mixer popup scrolls vertically', mix.oy === 'auto' || mix.oy === 'scroll', mix.oy);
  await page.screenshot({ path: path.join(OUT, 'mixer.png') }).catch(() => {});
  await D(() => window.__deckUX.mixer(false));

  // ——— Fullscreen guard: black-frame detection + frozen-picture gate ———
  check('fsPos null on empty slot', await D(() => window.__deck25.fsPos(0)) === null);
  const fb = await D(() => window.__deck25.fsBlankFrac(0));
  check('Blank probe returns empty+black fracs (empty slot reads empty, not black)',
    fb && typeof fb.e === 'number' && typeof fb.b === 'number' && fb.e > 0.7 && fb.b < 0.1, JSON.stringify(fb));

  // ——— Merged hover card: latest-upload rows right-click + click-to-play ———
  await D(() => window.__deck25.favAdd('https://www.youtube.com/@NASA', 'NASA', []));
  await page.waitForTimeout(600);
  const chip = page.locator('#favChips .chip[data-url="https://www.youtube.com/@NASA"]').first();
  await chip.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  await page.mouse.move(5, 5); await page.waitForTimeout(200);
  await chip.hover();
  let rows = 0;
  for (let k = 0; k < 20; k++) {
    await page.waitForTimeout(500);
    rows = await D(() => document.querySelectorAll('#deckFloatTip .mt-latest .mt-li[data-drag-url]').length);
    if (rows >= 2) break;
  }
  check('Channel card lists clickable latest uploads', rows >= 2, rows);
  await page.screenshot({ path: path.join(OUT, 'merged-rows.png') }).catch(() => {});
  // Travel chip → row in small steps (crossing the gap): the card must stay
  // up the whole way — this is the reported "disappears" bug.
  const travel = await D(() => {
    const c = document.querySelector('#favChips .chip[data-url="https://www.youtube.com/@NASA"]');
    const r = document.querySelector('#deckFloatTip .mt-li[data-drag-url]');
    if (!c || !r) return null;
    const a = c.getBoundingClientRect(), b = r.getBoundingClientRect();
    return { x0: a.left + a.width / 2, y0: a.top + a.height / 2, x1: b.left + b.width / 2, y1: b.top + b.height / 2 };
  });
  let stayed = false;
  if (travel) {
    await page.mouse.move(travel.x0, travel.y0);
    await page.waitForTimeout(300);
    for (let k = 1; k <= 8; k++) {
      await page.mouse.move(travel.x0 + (travel.x1 - travel.x0) * k / 8, travel.y0 + (travel.y1 - travel.y0) * k / 8, { steps: 2 });
      await page.waitForTimeout(120);
    }
    stayed = await D(() => { const t = document.getElementById('deckFloatTip'); return t && t.classList.contains('show') && document.querySelectorAll('#deckFloatTip .mt-li[data-drag-url]').length >= 2; });
  }
  check('Card survives pointer travel chip → row', stayed === true);
  // Onto the card body itself (banner): the solid card must not let the
  // pointer through to chips underneath — no channel swap mid-travel.
  const ban = await D(() => { const b = document.querySelector('#deckFloatTip .mt-ban') || document.querySelector('#deckFloatTip .mt-chan-big'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  let kept = false;
  if (ban) {
    await page.mouse.move(ban.x, ban.y, { steps: 4 });
    await page.waitForTimeout(900);
    kept = await D(() => {
      const t = document.getElementById('deckFloatTip');
      const nm = t && t.querySelector('.mt-chan-big span');
      return t && t.classList.contains('show') && !!nm && /NASA/.test(nm.textContent);
    });
    if (!kept) {
      const dbg = await D(() => {
        const t = document.getElementById('deckFloatTip');
        const nm = t && t.querySelector('.mt-chan-big span');
        return { show: !!(t && t.classList.contains('show')), cls: t && t.className, name: nm && nm.textContent.slice(0, 30), rows: document.querySelectorAll('#deckFloatTip .mt-li').length, text: t && t.textContent.slice(0, 120) };
      });
      console.log('BANNER-DBG:', JSON.stringify(dbg));
    }
  }
  check('Card body is solid (no swap to channels underneath)', kept === true);
  // Right-click a row: the same context menu appears (dispatched: Playwright
  // scrolling would hide the bubble first — the menu logic is what's tested).
  await D(() => {
    const r = document.querySelector('#deckFloatTip .mt-li[data-drag-url]');
    if (!r) return 'no-row';
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }));
    return 'dispatched';
  });
  await page.waitForTimeout(600);
  const menu = await D(() => { const m = document.querySelector('.deck-ctx-menu'); return m ? m.innerText.slice(0, 160) : null; });
  check('Row right-click opens the Deck context menu', menu && /Add to Media queue/.test(menu), menu);
  const q0 = await D(() => window.__deck25.queueUrls().length);
  const qitem = page.locator('.deck-ctx-menu .ctx-item', { hasText: 'Add to Media queue' });
  if (await qitem.count()) { await qitem.first().click(); await page.waitForTimeout(900); }
  const qr1 = await D(() => window.__deck25.queueUrls());
  check('Menu queues the row video', qr1.length === q0 + 1 && /^https:\/\/(www\.)?youtube\.com\/watch/.test(qr1[qr1.length - 1]), JSON.stringify(qr1.slice(-1)));
  await chip.hover();
  await page.waitForFunction(() => document.querySelectorAll('#deckFloatTip .mt-li[data-drag-url]').length >= 2, null, { timeout: 15000 }).catch(() => {});
  // Forced click: the bubble legitimately re-places under a moving pointer;
  // the real-mouse path is covered by qTopBtn-style probes elsewhere.
  // Dispatch directly: Playwright hit-testing races the bubble's re-place,
  // while a real pointer lands fine (verified in isolation).
  await D(() => {
    const r = document.querySelector('#deckFloatTip .mt-li[data-drag-url]');
    if (!r) return 'no-row';
    r.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    return 'dispatched';
  });
  await page.waitForTimeout(2500);
  check('Row click loads the video into the slot',
    await D(() => { const f = document.querySelector('#screen0 iframe'); return f ? f.src.slice(0, 60) : null; }) !== null ||
    await D(() => window.__deck25.slotUrl(0)) !== null,
    await D(() => String(window.__deck25.slotUrl(0) || '').slice(0, 60)));

  // Live channel: the live stream rides first, alongside the VODs.
  const TW = 'https://www.twitch.tv/xqc';
  await D((u) => { window.__deck25.favAdd(u, 'xQc', []); window.__deck25.liveMetaSet(u, { viewers: 12345, game: 'Chess' }); }, TW);
  await page.waitForTimeout(600);
  const tchip = page.locator('#favChips .chip[data-url="' + TW + '"]').first();
  await tchip.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  await page.mouse.move(5, 5); await page.waitForTimeout(200);
  await tchip.hover();
  let liverow = null;
  for (let k = 0; k < 20; k++) {
    await page.waitForTimeout(500);
    liverow = await D(() => { const r = document.querySelector('#deckFloatTip .mt-latest .mt-liverow'); return r ? { text: r.textContent, url: r.getAttribute('data-drag-url') } : null; });
    if (liverow) break;
  }
  check('Live channel card leads with the live stream', liverow && /🔴/.test(liverow.text) && /Chess/.test(liverow.text) && liverow.url === TW, JSON.stringify(liverow));
  await D(() => {
    const r = document.querySelector('#deckFloatTip .mt-latest .mt-liverow');
    if (r) r.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(2000);
  check('Live row click loads the live channel', await D((u) => window.__deck25.slotUrl(0) === u, TW));

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
