// AI chapters paint onto the video strip (never a modal, never over YT
// chapters); auto-chapters gate + painter.
// Run: node test/exe/probe-aichap.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-aichap-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

const VID = 'jNQXAC9IVRw'; // Me at the zoo: 19s, effectively chapterless
const CHAPS = [{ t: 0, title: 'Intro' }, { t: 5, title: 'Elephants' }, { t: 12, title: 'Outro' }];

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
    // Fake AI setup + cached transcript/chapters (no AI network).
    await page.evaluate(([vid, chaps]) => {
      try {
        localStorage.setItem('deck_ai_key', 'test-key');
        localStorage.setItem('deck_ai_model', 'test-model');
        localStorage.setItem('deck_transcript_v1', JSON.stringify({ [vid]: { segments: [{ t: 0, d: 0, text: 'hello' }, { t: 9, d: 0, text: 'world' }], lang: 'en', ts: Date.now() } }));
        localStorage.setItem('deck_ai_cache_v1', JSON.stringify({ ['aichap:test-model:' + vid]: { v: chaps, ts: Date.now() } }));
      } catch (e) {}
    }, [VID, CHAPS]);
    await page.evaluate((vid) => { try { window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=' + vid, 0); } catch (e) {} }, VID);
    await page.waitForTimeout(12000); // YT strip attempt settles
    const strip0 = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return { err: 1 }; } });
    console.log('STRIP-YT | ' + JSON.stringify(strip0));
    // Manual AI chapters.
    await page.evaluate(() => { try { window.__deck25.aiChapters(0); } catch (e) {} });
    await page.waitForTimeout(3000);
    const strip1 = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return { err: 1 }; } });
    console.log('STRIP-AI | ' + JSON.stringify(strip1));
    const noModal = await page.evaluate(() => !document.getElementById('chaptersModal'));
    if (strip0 && !strip0.none && strip0.ai === 0) {
      check('YT chapters kept, AI did not replace', strip1.n === strip0.n && strip1.ai === 0, JSON.stringify(strip1));
    } else {
      check('AI chapters painted onto the strip', strip1.ai === 3 && strip1.n === 3, JSON.stringify(strip1));
    }
    check('no separate chapters window opened', noModal === true, '');
    // Precedence guard: a non-AI strip must survive aiChapters.
    await page.evaluate(() => {
      try {
        const st = document.querySelector('.screen-frame[data-slot="0"] .deck-chapters');
        if (st) { delete st.dataset.ai; st.querySelectorAll('button').forEach(b => { delete b.dataset.ai; }); }
      } catch (e) {}
    });
    const nBefore = (await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return {}; } })).n;
    await page.evaluate(() => { try { window.__deck25.aiChapters(0); } catch (e) {} });
    await page.waitForTimeout(2500);
    const after = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return {}; } });
    check('non-AI strip survives aiChapters', after.n === nBefore && (after.ai || 0) === 0, 'n ' + nBefore + '->' + after.n);
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'aichap-01-strip.png') });
    // Auto-chapters: ON paints, OFF does not.
    await page.evaluate(() => { try { window.__deck25.aiStripClear(0); } catch (e) {} });
    await page.evaluate(() => { try { localStorage.setItem('deck_ai_autochap', '1'); } catch (e) {} });
    await page.evaluate(() => { try { window.__deck25.autoChapRun(0); } catch (e) {} });
    await page.waitForTimeout(2500);
    const autoOn = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return {}; } });
    check('auto-chapters ON paints strip', (autoOn.ai || 0) === 3, JSON.stringify(autoOn));
    await page.evaluate(() => { try { window.__deck25.aiStripClear(0); } catch (e) {} });
    await page.evaluate(() => { try { localStorage.setItem('deck_ai_autochap', '0'); } catch (e) {} });
    await page.evaluate(() => { try { window.__deck25.autoChapRun(0); } catch (e) {} });
    await page.waitForTimeout(2500);
    const autoOff = await page.evaluate(() => { try { return window.__deck25.aiStripState(0); } catch (e) { return {}; } });
    check('auto-chapters OFF paints nothing', !!autoOff.none, JSON.stringify(autoOff));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
