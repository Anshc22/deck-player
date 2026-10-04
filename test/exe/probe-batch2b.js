// Batch-2b: bulk local files, chapter-strip clearing, continue split,
// native fullscreen bar auto-hide.
// Run: node test/exe/probe-batch2b.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-batch2b-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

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
    // Bulk: 1 mp4 plays, 1 mp4 + 1 mp3 queue (DataTransfer files).
    const bulk = await page.evaluate(() => {
      try {
        const inp = document.getElementById('fileInput');
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(256)], 'a.mp4', { type: 'video/mp4' }));
        dt.items.add(new File([new Uint8Array(256)], 'b.mp4', { type: 'video/mp4' }));
        dt.items.add(new File([new Uint8Array(256)], 'c.mp3', { type: 'audio/mpeg' }));
        inp.files = dt.files;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true };
      } catch (e) { return { err: String(e).slice(0, 100) }; }
    });
    await page.waitForTimeout(2500);
    const st = await page.evaluate(() => {
      try {
        const fr = document.querySelector('.screen-frame[data-slot="0"]');
        const rows = document.querySelectorAll('#queueList .queue-item').length;
        return {
          wrap: !!(fr && fr.querySelector('.nv-wrap')),
          bar: !!(fr && fr.querySelector('.nv-bar')),
          rows, msg: (document.getElementById('errorLine') || {}).textContent || ''
        };
      } catch (e) { return { err: 1 }; }
    });
    check('first file plays in unified player, rest queue', st.wrap && st.bar && st.rows === 2, JSON.stringify(st).slice(0, 160));
    // Chapters: YT strip first, then local file clears it.
    await page.evaluate(() => { try { window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=jNQXAC9IVRw', 0); } catch (e) {} });
    await page.waitForTimeout(10000);
    const ytStrip = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return {}; } });
    console.log('YT-STRIP | ' + JSON.stringify(ytStrip));
    await page.evaluate(() => {
      try {
        const inp = document.getElementById('fileInput');
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(256)], 'local.mp4', { type: 'video/mp4' }));
        inp.files = dt.files;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {}
    });
    await page.waitForTimeout(2500);
    const afterLocal = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return {}; } });
    check('local file clears stale chapters', !!afterLocal.none, JSON.stringify(afterLocal));
    // Native fullscreen bar (pre-reload: file flow needs a fresh boot).
    // Real mp4 bytes (garbage files trip the
    // watchdog offline UI, which is correct behavior, not the player).
    const mp4b64 = fs.readFileSync(path.join(PROJECT, 'test', 'exe', '.tmp-sample.mp4')).toString('base64');
    await page.evaluate((b64) => {
      try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const inp = document.getElementById('fileInput');
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'fs.mp4', { type: 'video/mp4' }));
        inp.files = dt.files;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {}
    }, mp4b64);
    await page.waitForTimeout(2500);
    const fsGo = await page.evaluate(async () => {
      try {
        const fr = document.querySelector('.screen-frame[data-slot="0"]');
        if (!fr || !fr.querySelector('.nv-wrap')) return { err: 'no native wrap' };
        await fr.requestFullscreen();
        return { ok: true };
      } catch (e) { return { err: String(e).slice(0, 80) }; }
    });
    const barOp = () => page.evaluate(() => {
      try {
        const bar = document.querySelector('.screen-frame[data-slot="0"] .nv-bar');
        return bar ? getComputedStyle(bar).opacity : 'missing';
      } catch (e) { return 'err'; }
    });
    if (fsGo.ok) {
      const fr = await page.$('.screen-frame[data-slot="0"]');
      const box = await fr.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(400);
      const opMove = await barOp();
      await page.waitForTimeout(2000);
      const opIdle = await barOp();
      await page.evaluate(() => { try { document.exitFullscreen(); } catch (e) {} });
      const shot = await page.evaluate(() => {
        const bar = document.querySelector('.screen-frame[data-slot="0"] .nv-bar');
        return !!bar;
      });
      check('native bar shows on motion, hides on idle', opMove === '1' && opIdle === '0', 'move=' + opMove + ' idle=' + opIdle);
      console.log('NV-BAR | present=' + shot);
    } else {
      check('native fullscreen enters', false, JSON.stringify(fsGo));
    }
    // Continue: seed remote + local resume entries, reload, check grouping.
    await page.evaluate(() => {
      try {
        const now = Date.now();
        localStorage.setItem('deck_resume_v1', JSON.stringify({
          'yt:AAAA1111111': { t: 100, dur: 500, ts: now, label: 'Remote vid' },
          'https://example.com/pod/ep1.mp3': { t: 60, dur: 600, ts: now - 1000, label: 'Local ep' }
        }));
      } catch (e) {}
    });
    await page.reload();
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(3000);
    const cont = await page.evaluate(() => {
      try {
        const list = document.getElementById('continueList');
        const cards = Array.from(list.querySelectorAll('.continue-card'));
        const lab = list.querySelector('.continue-local-label');
        const localIdx = cards.findIndex(c => /Local ep/.test(c.textContent));
        const labIdx = lab ? Array.from(list.children).indexOf(lab) : -1;
        const cardIdx = localIdx >= 0 ? Array.from(list.children).indexOf(cards[localIdx]) : -1;
        return { cards: cards.length, lab: !!lab, labText: lab ? lab.textContent : '', localAfterLabel: labIdx >= 0 && cardIdx > labIdx };
      } catch (e) { return { err: 1 }; }
    });
    check('locals grouped under own label', cont.cards === 2 && cont.lab && cont.localAfterLabel, JSON.stringify(cont));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
