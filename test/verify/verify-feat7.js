// Focused test for the 7 new features. One YouTube slot max, short-lived,
// closes only its own instance.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-feat7');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2500);

  // ---- Speed memory: set 1.5x via popup, verify stored + message ----
  await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const r = f.getBoundingClientRect();
    window.__m = { x: r.left + 4, y: r.top + 4 };
  });
  const pt = await page.evaluate(() => window.__m);
  await page.mouse.move(pt.x, pt.y);
  await page.waitForFunction(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    return f && f.classList.contains('chrome-visible');
  }, { timeout: 8000 });
  await page.click('.screen-frame[data-slot="0"] .slot-settings-btn', { force: true });
  await page.waitForSelector('.slot-popup', { timeout: 5000 });
  const hasNote = await page.evaluate(() => !!document.querySelector('#slotNoteInp') && !!document.querySelector('#slotTagsInp'));
  check('slot popup has note + tags fields', hasNote === true);
  await page.click('.slot-popup-opts[data-k="speed"] button[data-v="1.5"]', { force: true });
  await page.waitForTimeout(800);
  const speedMsg = await page.evaluate(() => document.getElementById('errorLine').textContent);
  check('speed 1.5x applies', /1\.5/.test(speedMsg), speedMsg.slice(0, 60));
  await page.fill('#slotNoteInp', 'feat7note');
  await page.evaluate(() => document.getElementById('slotNoteInp').dispatchEvent(new Event('change', { bubbles: true })));
  await page.fill('#slotTagsInp', 'feat7tag');
  await page.evaluate(() => document.getElementById('slotTagsInp').dispatchEvent(new Event('change', { bubbles: true })));
  const dup = await page.evaluate(() => ({
    popups: document.querySelectorAll('.slot-popup').length,
    noteInputs: document.querySelectorAll('#slotNoteInp').length,
    firstVal: (document.querySelectorAll('#slotNoteInp')[0] || {}).value || '',
    secondVal: (document.querySelectorAll('#slotNoteInp')[1] || {}).value || 'n/a'
  }));
  console.log('DUPCHECK | ' + JSON.stringify(dup));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.evaluate(() => { try { closeSlotPopup(); } catch (e) {} try { document.querySelectorAll('.slot-popup').forEach(p => p.remove()); } catch (e2) {} });
  await page.waitForTimeout(300);

  // ---- Palette finds the slot by note/tag ----
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#palette.open', { timeout: 5000 });
  await page.fill('#paletteInput', '');
  await page.waitForTimeout(600);
  const palAll = await page.evaluate(() => document.getElementById('paletteList').textContent);
  console.log('PALALL | ' + palAll.slice(0, 400));
  await page.fill('#paletteInput', 'feat7note');
  await page.waitForTimeout(500);
  const palNote = await page.evaluate(() => document.getElementById('paletteList').textContent);
  check('palette finds slot by note', /feat7note/i.test(palNote), palNote.slice(0, 100));
  await page.fill('#paletteInput', 'jnqxac9ivrw');
  await page.waitForTimeout(500);
  const palId = await page.evaluate(() => document.getElementById('paletteList').textContent);
  console.log('PALID | ' + palId.slice(0, 200));
  const palArr = await page.evaluate(() => {
    try {
      const sl = (window.__deck25 && window.__deck25.slots) ? window.__deck25.slots() : 'n/a';
      const pid = (window.__deck25 && window.__deck25.slotParsedId) ? window.__deck25.slotParsedId(0) : 'n/a';
      return { slots: sl, parsedId0: pid };
    } catch (e) { return { err: String(e).slice(0, 100) }; }
  });
  console.log('PALARR | ' + JSON.stringify(palArr));
  await page.fill('#paletteInput', 'feat7tag');
  await page.waitForTimeout(500);
  const palTag = await page.evaluate(() => document.getElementById('paletteList').textContent);
  check('palette finds slot by tag', /feat7tag/i.test(palTag), palTag.slice(0, 100));
  await page.keyboard.press('Escape');

  // ---- Commands: pip-follow auto, syncseek, undo ----
  const pipMsg = await page.evaluate(() => { window.__deck25.run('/pip-follow auto'); return document.getElementById('errorLine').textContent; });
  const pipFlag = await page.evaluate(() => localStorage.getItem('deck_pip_follow_auto'));
  check('pip-follow auto arms', /auto-follows/i.test(pipMsg) && pipFlag === '1', pipMsg.slice(0, 70));
  await page.evaluate(() => { try { window.deck.closePipSlot && window.deck.closePipSlot('follow'); } catch (e) {} if (window.__deck25 && window.__deck25.run) window.__deck25.run('/pip-follow off'); });
  const syncMsg = await page.evaluate(() => { window.__deck25.run('/syncseek 30'); return document.getElementById('errorLine').textContent; });
  check('syncseek command runs', /30s/i.test(syncMsg), syncMsg.slice(0, 70));

  // ---- Multi undo: close, verify count, reopen ----
  await page.evaluate(() => { const b = document.querySelector('.screen-frame[data-slot="0"] .close-slot'); if (b) b.click(); });
  await page.waitForTimeout(800);
  const undoBtn = await page.evaluate(() => {
    const b = document.getElementById('undoCloseBtn');
    return b ? { visible: getComputedStyle(b).display !== 'none', text: b.textContent } : null;
  });
  check('undo button appears after close', !!undoBtn && undoBtn.visible, JSON.stringify(undoBtn));
  const undoMsg = await page.evaluate(() => { window.__deck25.run('/undo'); return document.getElementById('errorLine').textContent; });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 25000 });
  check('undo reopens the slot', /Reopened/i.test(undoMsg), undoMsg.slice(0, 70));

  // ---- Drag ghost hooks present ----
  const ghost = await page.evaluate(() => ({
    css: (() => { try { for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) { if (r.selectorText && r.selectorText.includes('[data-ghost]')) return true; } } catch (e) {} } return false; } catch (e) { return false; } })(),
    catcher: !!document.querySelector('.screen-frame[data-slot="0"] .drop-catcher')
  }));
  check('ghost preview CSS + drop catcher present', ghost.css === true && ghost.catcher === true, JSON.stringify(ghost));

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-FEAT7: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
