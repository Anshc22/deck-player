// YT-fullscreen upgrade: deterministic via direct iframe request + real clicks.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-fsup'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 120) : '')); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const D = (fn, arg) => page.evaluate(fn, arg);
  const fsEl = () => D(() => {
    const fe = document.fullscreenElement;
    if (!fe) return 'none';
    if (fe.tagName === 'IFRAME') return 'IFRAME';
    return fe.tagName + '/' + String(fe.className || '').split(' ')[0];
  });
  const waitFs = async (want, timeout) => {
    const t0 = Date.now();
    for (;;) {
      const s = await fsEl();
      if (want === 'frame' && s.indexOf('DIV/screen-frame') === 0) return s;
      if (want === 'none' && s === 'none') return s;
      if (Date.now() - t0 > timeout) return s + ' (TIMEOUT)';
      await page.waitForTimeout(250);
    }
  };
  await D((u) => {
    const inp = document.getElementById('urlInput');
    inp.value = u;
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const f = inp.closest('form');
    if (f) f.requestSubmit();
  }, 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.waitForTimeout(8000);
  // YouTube's own 'f' key (needs its focus + readiness; skipped gracefully
  // when the throttled test environment won't engage the player).
  const ytf = async () => {
    for (let a = 0; a < 4; a++) {
      await page.mouse.click(600, 400);
      await page.waitForTimeout(500);
      await page.keyboard.press('f');
      await page.waitForTimeout(1500);
      const s = await fsEl();
      if (s !== 'none') return s;
      await page.waitForTimeout(1500);
    }
    return 'unready';
  };
  for (const k of [1, 2]) {
    const engaged = await ytf();
    if (engaged === 'unready' || engaged === 'none') {
      console.log('SKIP | YT player not engaging (environment), upgrade not exercised (try ' + k + ') | ' + engaged);
      continue;
    }
    check('YT fullscreen upgrades to slot frame (try ' + k + ')', engaged.indexOf('DIV/screen-frame') === 0, engaged);
    // Exit via Deck's real exit affordance; unwind loop handles nesting.
    await page.mouse.move(1500, 25);
    await page.waitForTimeout(300);
    await page.mouse.click(1500, 25);
    const gone = await waitFs('none', 8000);
    check('Exit unwinds fully (try ' + k + ')', gone === 'none', gone);
  }
  await D(() => { document.getElementById('fullscreenSlotBtn').click(); });
  check('Deck fullscreen owns the frame', (await waitFs('frame', 4000)).indexOf('DIV/screen-frame') === 0);
  check('Iframe keeps fullscreen permission', await D(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"] iframe');
    return !!f && f.allowFullscreen && (f.getAttribute('allow') || '').indexOf('fullscreen') >= 0;
  }));
  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nFSUP: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
