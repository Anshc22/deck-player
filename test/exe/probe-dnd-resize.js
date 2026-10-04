// Queue rows (incl. local files) drop onto slots; grid resize tracks the
// pointer across video iframes via capture.
// Run: node test/exe/probe-dnd-resize.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-dnd-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }
const mp4b64 = fs.readFileSync(path.join(PROJECT, 'test', 'exe', '.tmp-sample.mp4')).toString('base64');

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: [PROJECT, '--user-data-dir=' + PROFILE], timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const errs = [];
  page.on('pageerror', (e) => { errs.push(String((e && e.message) || e).slice(0, 200)); });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(1500);
    // Two videos playing (iframes present), layout 2.
    await page.evaluate(() => {
      try { document.getElementById('layoutToggle').click(); } catch (e) {}
    });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      try {
        const b = document.querySelector('.layout-popup [data-n="2"]');
        if (b) b.click();
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      try {
        window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=jNQXAC9IVRw', 0);
        window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 1);
      } catch (e) {}
    });
    await page.waitForTimeout(8000);
    // Queue a local file (2nd of two drops => queued).
    await page.evaluate((b64) => {
      try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const inp = document.getElementById('fileInput');
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'q1.mp4', { type: 'video/mp4' }));
        dt.items.add(new File([bytes], 'q2.mp4', { type: 'video/mp4' }));
        inp.files = dt.files;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {}
    }, mp4b64);
    await page.waitForTimeout(2500);
    // Drag the queued LOCAL row onto slot 1 (index 1).
    const row = await page.$('#queueList .queue-item');
    const rbox = row ? await row.boundingBox() : null;
    const slot1 = await page.$('.screen-frame[data-slot="1"]');
    const sbox = slot1 ? await slot1.boundingBox() : null;
    let dropped = 'no-targets';
    if (rbox && sbox) {
      await page.mouse.move(rbox.x + rbox.width / 2, rbox.y + rbox.height / 2);
      await page.mouse.down();
      await page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(2500);
      dropped = await page.evaluate(() => {
        try {
          const s = document.querySelector('.screen-frame[data-slot="1"]');
          const hasPlayer = !!(s && s.querySelector('.nv-wrap'));
          return { player: hasPlayer };
        } catch (e) { return { err: 1 }; }
      });
      dropped = JSON.stringify(dropped);
    }
    check('local queue row drops onto slot and plays', /"player":true/.test(dropped), dropped);
    // Grid resize: drag the column seam across the video iframe.
    const track = await page.evaluate(() => {
      try {
        const h = document.querySelector('.grid-handle.v');
        if (!h) return { err: 'no handle' };
        const r = h.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      } catch (e) { return { err: 1 }; }
    });
    let cap = 'no-handle';
    if (!track.err) {
      await page.evaluate(() => {
        window.__capTargets = [];
        document.querySelectorAll('.grid-handle.v').forEach(h => {
          h.addEventListener('pointermove', (e) => {
            try { window.__capTargets.push(e.target === h ? 1 : 0); } catch (err) {}
          });
        });
      });
      await page.mouse.move(track.x, track.y);
      await page.mouse.down();
      // Sweep right across the video, then back left: the live split must
      // move on (nearly) every step — stalls mean iframe event loss.
      const liveSplit = () => page.evaluate(() => {
        try {
          const p = document.getElementById('players') || document.querySelector('.players');
          return p ? (getComputedStyle(p).getPropertyValue('--grid-cols') || 'even') : 'no-players';
        } catch (e) { return 'err'; }
      });
      const seen = [];
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(track.x + i * 30, track.y, { steps: 1 });
        await page.waitForTimeout(60);
        seen.push(await liveSplit());
      }
      for (let i = 9; i >= 0; i--) {
        await page.mouse.move(track.x + i * 30, track.y, { steps: 1 });
        await page.waitForTimeout(60);
      }
      await page.mouse.up();
      await page.waitForTimeout(600);
      // Harness note: back-to-back synthetic drags sometimes lose the raw
      // mouseup; the app also finishes on pointerup/blur. Deliver one
      // synthetically if the drag is still open, then assert persistence.
      const stuck = await page.evaluate(() => { try { return document.body.classList.contains('grid-resizing'); } catch (e) { return false; } });
      if (stuck) {
        await page.evaluate(() => { try { window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); } catch (e) {} });
        await page.waitForTimeout(400);
      }
      const uniq = [...new Set(seen.filter(Boolean))].length;
      const targets = await page.evaluate(() => {
        try {
          const t = window.__capTargets || [];
          return { n: t.length, onHandle: t.filter(x => x === 1).length };
        } catch (e) { return {}; }
      });
      cap = JSON.stringify({ steps: uniq, targets });
      check('resize tracks across iframe without stalls', uniq >= 6 && targets.onHandle === targets.n && targets.n > 0, cap);
      const persisted = await page.evaluate(() => {
        try {
          const keys = [];
          for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/grid/i.test(k)) keys.push(k + '=' + (localStorage.getItem(k) || '').slice(0, 60)); }
          return { keys, err: (document.getElementById('errorLine') || {}).textContent || '' };
        } catch (e) { return { err: 1 }; }
      });
      check('custom split persists', persisted.keys.length > 0, JSON.stringify(persisted).slice(0, 160));
      const cls = await page.evaluate(() => { try { return document.body.classList.contains('grid-resizing'); } catch (e) { return 'err'; } });
      console.log('DRAG-CLASS | grid-resizing=' + cls);
    } else {
      check('grid handle present', false, JSON.stringify(track));
    }
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
