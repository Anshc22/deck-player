// Toasts + slot titles. Offline.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-toastslot'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(2000);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  // ——— Toasts ———
  check('Kind: failure → err', await D(() => window.__deck25.toastKind('AI failed: no transcript')) === 'err');
  check('Kind: saved → ok', await D(() => window.__deck25.toastKind('Playlist saved.')) === 'ok');
  check('Kind: plain → info', await D(() => window.__deck25.toastKind('Loading chapters…')) === 'info');
  await D(() => window.__deck25.toast('AI failed: no transcript'));
  await page.waitForTimeout(400);
  const t1 = await D(() => {
    const el = document.querySelector('#deckToasts .deck-toast');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { cls: el.className, right: Math.round(innerWidth - r.right), text: el.textContent.slice(0, 30) };
  });
  check('Toast slides in top-right, red', t1 && t1.cls.indexOf('err') >= 0 && t1.cls.indexOf('in') >= 0 && t1.right >= 0 && t1.right < 40, JSON.stringify(t1));
  await page.screenshot({ path: require('path').join(PROJECT, 'test', 'output', 'toast.png') }).catch(() => {});
  // errorLine write becomes a toast after settle.
  await D(() => { document.getElementById('errorLine').textContent = ''; });
  await page.waitForTimeout(900);
  await D(() => { document.querySelectorAll('#deckToasts .deck-toast').forEach(el => el.click()); });
  await page.waitForTimeout(500);
  await D(() => { document.getElementById('errorLine').textContent = 'Queue saved.'; });
  await page.waitForTimeout(1200);
  check('errorLine mirrors to toast', await D(() => {
    const els = Array.from(document.querySelectorAll('#deckToasts .deck-toast'));
    return els.some(el => el.textContent === 'Queue saved.' && el.className.indexOf('ok') >= 0);
  }));
  // Rapid writes collapse to the last.
  await D(() => { document.querySelectorAll('#deckToasts .deck-toast').forEach(el => el.remove()); });
  await D(() => { const e = document.getElementById('errorLine'); e.textContent = 'Step one…'; e.textContent = 'Step two…'; });
  await page.waitForTimeout(1200);
  check('Rapid writes collapse', await D(() => {
    const els = Array.from(document.querySelectorAll('#deckToasts .deck-toast')).map(el => el.textContent);
    return els.length === 1 && els[0] === 'Step two…';
  }));
  // Toasts are click-through and ghost out when the pointer comes near.
  check('Toasts never block clicks', await D(() => { const el = document.querySelector('#deckToasts .deck-toast'); return !!el && getComputedStyle(el).pointerEvents === 'none'; }));
  const tb = await D(() => { const r = document.getElementById('deckToasts').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(tb.x, tb.y); await page.waitForTimeout(250);
  check('Pointer near ghosts the stack', await D(() => document.getElementById('deckToasts').classList.contains('ghost')));
  await page.mouse.move(5, 5); await page.waitForTimeout(250);

  // ——— Slot titles ———
  await D(() => {
    window.__deck25.sleepTestSlot(0, { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', label: 'YouTube · aqz-KE-bpKQ' });
    window.__deck25.vinfoSet('https://www.youtube.com/watch?v=aqz-KE-bpKQ', { title: 'Big Buck Bunny' });
    window.__deck25.slotPickerPaint();
  });
  await page.waitForTimeout(300);
  const opt = await D(() => document.querySelector('#slotPicker').options[0].textContent);
  check('Picker shows title, not id', opt.indexOf('Big Buck Bunny') >= 0 && opt.indexOf('aqz-KE-bpKQ') < 0, opt);
  await D(() => {
    window.__deck25.sleepTestSlot(0, { url: 'https://www.youtube.com/watch?v=zzzzzzzzzzz', label: 'YouTube · zzzzzzzzzzz' });
  });
  await page.waitForTimeout(300);
  const bare = await D(() => window.__deck25.slotLabel(0));
  check('Bare id falls back, never shown raw', bare !== 'YouTube · zzzzzzzzzzz' && bare.indexOf('zzzzzzzzzzz') < 0, bare);
  await D(() => window.__deck25.sleepTestSlot(0, null));

  // ——— Palette registrations ———
  const labels = await D(() => window.__deck25.paletteLabels());
  check('Toast test entry registered', labels.some(l => l.indexOf('Notifications: test toast') >= 0));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nTOASTSLOT: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
