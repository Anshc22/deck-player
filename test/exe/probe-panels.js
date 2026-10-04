// Panels: transcript + AI recap open as separate windows with the same
// interactions (search, click-to-seek forwarded to main).
// Run: node test/exe/probe-panels.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-panels-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

const VID = 'jNQXAC9IVRw';
const SEGS = [
  { t: 0, d: 0, text: 'Me at the zoo, first line' },
  { t: 5, d: 0, text: 'Second line about elephants' },
  { t: 12, d: 0, text: 'Third line wraps up' }
];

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
    // Seed: transcript cache + fake AI key/model + cached recap (no network for data).
    await page.evaluate(([vid, segs]) => {
      try {
        localStorage.setItem('deck_transcript_v1', JSON.stringify({ [vid]: { segments: segs, lang: 'en', ts: Date.now() } }));
        localStorage.setItem('deck_ai_key', 'test-key');
        localStorage.setItem('deck_ai_model', 'test-model');
        localStorage.setItem('deck_ai_cache_v1', JSON.stringify({ ['recap:test-model:' + vid]: { v: 'Overview line.\nKey moments\n00:05 - elephants', ts: Date.now() } }));
      } catch (e) {}
    }, [VID, SEGS]);
    // Load the video in slot 0 (embed may buffer; parsed id is what matters).
    await page.evaluate((vid) => {
      try { window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=' + vid, 0); } catch (e) {}
    }, VID);
    await page.waitForTimeout(4000);
    // 1. Modal still works (unchanged behavior).
    const modalOk = await page.evaluate(() => { try { return window.__deck25.transcriptOpen(0); } catch (e) { return false; } });
    await page.waitForTimeout(800);
    const modalRows = await page.evaluate(() => document.querySelectorAll('#trModal #trList .nch-row').length);
    check('transcript modal unchanged', modalOk === true && modalRows === 3, 'rows=' + modalRows);
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'panels-01-modal.png') });
    await page.evaluate(() => { try { document.getElementById('trModal').remove(); } catch (e) {} });
    // 2. Transcript panel window.
    await page.evaluate(() => { try { window.__deck25.openPanel('transcript', { slot: 0 }); } catch (e) {} });
    let panel = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(1000);
      const wins = app.windows();
      if (wins.length > 1) { panel = wins[wins.length - 1]; break; }
    }
    check('transcript panel window opens', !!panel, '');
    if (panel) {
      await panel.waitForTimeout(4000);
      const rows = await panel.evaluate(() => document.querySelectorAll('#panelDoc #trList .nch-row').length);
      check('panel shows same transcript lines', rows === 3, 'rows=' + rows);
      await panel.screenshot({ path: path.join(PROJECT, 'test', 'output', 'panels-02-transcript.png') });
      // 3. Click-to-seek in panel forwards to main (observed via _lastSeek).
      await panel.evaluate(() => {
        const b = document.querySelector('#panelDoc #trList .nch-row [data-a="seek"]');
        if (b) b.click();
      });
      await page.waitForTimeout(800);
      const seek = await page.evaluate(() => { try { return window.__deck25._lastSeek; } catch (e) { return null; } });
      check('panel timestamp seeks main slot', !!(seek && seek.slot === 0 && seek.sec === 0), JSON.stringify(seek));
      try { await panel.close(); } catch (e) {}
    }
    // 4. AI recap panel (cached text, no AI network).
    await page.evaluate(() => { try { window.__deck25.openPanel('airecap', { slot: 0 }); } catch (e) {} });
    let rpanel = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(1000);
      const wins = app.windows();
      if (wins.length > 1) { rpanel = wins[wins.length - 1]; break; }
    }
    check('ai recap panel window opens', !!rpanel, '');
    if (rpanel) {
      await rpanel.waitForTimeout(4000);
      const txt = await rpanel.evaluate(() => { const el = document.querySelector('#panelDoc .ai-out'); return el ? el.textContent.slice(0, 60) : ''; });
      check('panel shows recap text', /Overview line/.test(txt), txt.slice(0, 40));
      // Recap timestamps become seek buttons too.
      const seekBtns = await rpanel.evaluate(() => document.querySelectorAll('#panelDoc .ai-t').length);
      check('recap timestamps are seek buttons', seekBtns >= 1, 'btns=' + seekBtns);
      await rpanel.screenshot({ path: path.join(PROJECT, 'test', 'output', 'panels-03-airecap.png') });
      try { await rpanel.close(); } catch (e) {}
    }
    // 5. Settings: auto-chapters default off, checkbox present, gate works.
    const auto0 = await page.evaluate(() => { try { return window.__deck25.aiAutoChapGet(); } catch (e) { return 'err'; } });
    check('auto-chapters default off', auto0 === false, String(auto0));
    const setBox = await page.evaluate(() => {
      try {
        document.getElementById('settingsBtn').click();
        return new Promise((res) => setTimeout(() => {
          const el = document.getElementById('setAiAutoChap');
          res(el ? { present: true, checked: el.checked } : { present: false });
        }, 600));
      } catch (e) { return { err: 1 }; }
    });
    check('setting checkbox present + off by default', setBox.present === true && setBox.checked === false, JSON.stringify(setBox));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
