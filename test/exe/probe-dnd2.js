// Queue -> slot drops: cursor feedback (dropEffect vs effectAllowed) +
// remote row drop plays in an empty slot (the reported scenario).
// Run: node test/exe/probe-dnd2.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-dnd2-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

const VID = 'aqz-KE-bpKQ';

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
    // 1. dropEffect agreement: record what the handlers ASSIGN (synthetic
    // readback stays 'none' in Chromium; assignment is what the browser
    // resolves into the real cursor on a human drag).
    const fx = await page.evaluate(() => {
      try {
        const assigned = [];
        const proto = DataTransfer.prototype;
        const orig = Object.getOwnPropertyDescriptor(proto, 'dropEffect');
        Object.defineProperty(proto, 'dropEffect', {
          configurable: true,
          get() { try { return orig.get.call(this); } catch (e) { return 'none'; } },
          set(v) { try { assigned.push(v); } catch (e) {} try { orig.set.call(this, v); } catch (e) {} }
        });
        const fr = document.querySelector('.screen-frame[data-slot="0"]');
        const mk = (types) => {
          assigned.length = 0;
          const dt = new DataTransfer();
          types.forEach(t => { try { dt.setData(t, 'x'); } catch (e) {} });
          const ev = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
          fr.dispatchEvent(ev);
          return { prevented: ev.defaultPrevented, assigned: assigned.slice() };
        };
        const out = {
          queue: mk(['application/x-deck-queue', 'text/plain']),
          fav: mk(['application/x-deck-fav', 'text/plain']),
          slot: mk(['application/x-deck-slot', 'text/plain'])
        };
        try { Object.defineProperty(proto, 'dropEffect', orig); } catch (e) {}
        return out;
      } catch (e) { return { err: String(e).slice(0, 100) }; }
    });
    console.log('FX | ' + JSON.stringify(fx));
    const last = (a) => (a && a.assigned && a.assigned[a.assigned.length - 1]) || null;
    check('queue drag offers copy (no ban cursor)', fx.queue && fx.queue.prevented && last(fx.queue) === 'copy', JSON.stringify(fx.queue));
    check('favorite drag offers copy', fx.fav && fx.fav.prevented && last(fx.fav) === 'copy', JSON.stringify(fx.fav));
    check('slot-swap drag still offers move', fx.slot && fx.slot.prevented && last(fx.slot) === 'move', JSON.stringify(fx.slot));
    // 2. Remote queue row dropped on an EMPTY slot plays it (user scenario).
    await page.evaluate(() => { try { document.getElementById('layoutToggle').click(); } catch (e) {} });
    await page.waitForTimeout(500);
    await page.evaluate(() => { try { const b = document.querySelector('.layout-popup [data-n="2"]'); if (b) b.click(); } catch (e) {} });
    await page.waitForTimeout(800);
    await page.evaluate(([vid]) => {
      try {
        window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=' + vid, 0);
      } catch (e) {}
    }, [VID]);
    await page.waitForTimeout(4000);
    await page.evaluate(() => { try { document.getElementById('queueAddBtn').click(); } catch (e) {} });
    await page.waitForTimeout(800);
    const nrows = await page.evaluate(() => document.querySelectorAll('#queueList .queue-item').length);
    check('queue seeded from slot', nrows >= 1, 'rows=' + nrows);
    const row = await page.$('#queueList .queue-item');
    const rbox = await row.boundingBox();
    const slot1 = await page.$('.screen-frame[data-slot="1"]');
    const sbox = await slot1.boundingBox();
    await page.mouse.move(rbox.x + rbox.width / 2, rbox.y + rbox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(5000);
    const played = await page.evaluate(([vid]) => {
      try {
        const fr = document.querySelector('.screen-frame[data-slot="1"]');
        const f = fr ? fr.querySelector('iframe') : null;
        return { src: f ? f.src.slice(0, 90) : null, empty: fr ? !!fr.querySelector('.screen-empty, .slot-empty') : null };
      } catch (e) { return { err: 1 }; }
    }, [VID]);
    check('dropped queue item plays in empty slot', !!(played.src && played.src.indexOf(VID) >= 0), JSON.stringify(played).slice(0, 120));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
