// Full QA sweep: clicks every button / control in the real app (isolated profile),
// records page errors, console errors, visible feedback and UI-probe issues.
// Report-only. Native dialogs, openExternal and login-item writes are stubbed.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
// DECK_EXE=path	o\Deck.exe tests the packaged build instead of the source tree.
const DECK_EXE = process.env.DECK_EXE || '';
const LAUNCH_EXE = DECK_EXE || ELECTRON;
const launchArgs = (profile) => DECK_EXE ? ['--user-data-dir=' + profile] : ['--user-data-dir=' + profile, '.'];
const PROFILE = path.join(__dirname, '.tmp-qa');
const OUT = path.join(__dirname, '..', 'output', process.env.QA_OUT || 'qa-run');
const SHOTS = path.join(OUT, 'shots');
const MEDIA = path.join(OUT, 'media');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
[PROFILE, OUT, SHOTS, MEDIA].forEach(d => fs.mkdirSync(d, { recursive: true }));
// QA_PROFILE_SRC=<copy of a real profile>: run against the user's own setup (copied, never the original).
if (process.env.QA_PROFILE_SRC) fs.cpSync(process.env.QA_PROFILE_SRC, PROFILE, { recursive: true });

// probeInPage lives in audit-ui.js (which runs on require) — lift its source.
const auditSrc = fs.readFileSync(path.join(__dirname, '..', 'audit-ui.js'), 'utf8');
const probeSrc = auditSrc.slice(auditSrc.indexOf('function probeInPage'), auditSrc.indexOf('module.exports'));

const log = [];
const out = (s) => { console.log(s); log.push(s); };
const findings = [];
const find = (area, msg) => { findings.push(area + ' | ' + msg); out('  !! ' + area + ' | ' + msg); };

const YT = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const TW = 'https://www.twitch.tv/twitchgaming';
const YT2 = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  if (!process.env.QA_PROFILE_SRC) process.env.DECK_SKIP_UPDATE = '1'; else delete process.env.DECK_SKIP_UPDATE;
  const app = await electron.launch({ executablePath: LAUNCH_EXE, args: launchArgs(PROFILE), cwd: PROJECT, timeout: 60000 });
  const mainErrors = [];
  app.process().stderr.on('data', d => { const s = String(d); if (/error|exception|uncaught/i.test(s) && !/GPU|gpu_|DevTools|Autofill|ssl_client|cert/i.test(s)) mainErrors.push(s.trim().slice(0, 220)); });
  await app.evaluate(({ dialog, shell, app: a, ipcMain, BrowserWindow }, media) => {
    global.__qa = { dialogs: [], external: [] };
    dialog.showOpenDialog = async (w, o) => { global.__qa.dialogs.push('open:' + JSON.stringify((o || w || {}).properties || [])); return { canceled: false, filePaths: [media] }; };
    dialog.showSaveDialog = async () => { global.__qa.dialogs.push('save'); return { canceled: true }; };
    // Response 0 = the safe choice ("Reload" on the not-responding dialog).
    dialog.showMessageBox = async (w, o) => { global.__qa.dialogs.push('msg:' + ((o || w || {}).message || '')); return { response: 0 }; };
    // Never act on the user's real accounts from a sweep.
    for (const ch of ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'youtube-rate', 'twitch-send', 'youtube-send']) {
      if (ipcMain._invokeHandlers.has(ch)) { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => { global.__qa.dialogs.push('blocked:' + ch); return { ok: false, error: 'blocked by QA' }; }); }
    }
    const oq = a.quit.bind(a);
    a.quit = () => { console.log('QA app.quit called: ' + new Error().stack); oq(); };
    a.on('browser-window-created', (_e, w) => { const id = w.id; w.on('close', () => console.log('QA window ' + id + ' close: ' + new Error().stack.split('\n').slice(1, 7).join(' | '))); });
    const w0 = BrowserWindow.getAllWindows()[0];
    if (w0) w0.on('close', () => console.log('QA MAIN WINDOW close: ' + new Error().stack));
    shell.openExternal = async (u) => { global.__qa.external.push(u); };
    shell.showItemInFolder = (f) => { global.__qa.external.push('reveal:' + f); };
    a.setLoginItemSettings = (s) => { global.__qa.dialogs.push('loginItem:' + JSON.stringify(s)); };
  }, MEDIA);
  const page = await app.firstWindow({ timeout: 60000 });
  const stderrLog = fs.createWriteStream(path.join(OUT, 'main-stderr.log'));
  app.process().stderr.on('data', d => stderrLog.write(d));
  app.process().stdout.on('data', d => stderrLog.write(d));
  app.process().on('exit', (c, sig) => out('  !!! APP PROCESS EXIT code=' + c + ' sig=' + sig));
  page.on('close', () => out('  !!! MAIN PAGE CLOSED'));
  page.on('crash', () => out('  !!! MAIN PAGE CRASHED'));
  const pageErrors = [], consoleErrors = [];
  // Embed/Electron-internal noise: keyboard API from guest contexts, webview
  // internals, and guest-teardown races in disconnectedCallback (stack-proven,
  // harmless — slots still clear). Never Deck code.
  const deckNoise = /getLayoutMap|isExternalMethodAvailable|Invalid guestInstanceId/;
  page.on('pageerror', e => {
    const msg = String((e && e.message) || e).slice(0, 200);
    if (deckNoise.test(msg)) { out('    embed noise: ' + msg.slice(0, 120)); return; }
    pageErrors.push(msg);
  });
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  app.on('window', w => out('  (new window opened: ' + w.url().slice(0, 80) + ')'));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate((m) => window.deck.setSettings({ mediaSaveDir: m }), MEDIA);
  // Renderer file pickers would block; record instead of opening.
  await page.evaluate(() => {
    window.__qaFile = [];
    const orig = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () { if (this.type === 'file') { window.__qaFile.push(this.id); return; } return orig.call(this); };
    window.__qaClip = null;
  });
  await page.waitForTimeout(2500);

  const state = async () => page.evaluate(() => {
    const vis = (el) => { if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
    const openOverlays = [...document.querySelectorAll('.modal-backdrop.open, .palette-backdrop.open, [class*="modal"].open, .deck-panel, .deck25-panel, [role="dialog"]')].filter(vis).map(e => e.id || e.className.toString().slice(0, 40));
    const toasts = [...document.querySelectorAll('[class*="toast"]')].filter(vis).map(e => e.textContent.trim().slice(0, 100));
    return { err: (document.getElementById('errorLine') || {}).textContent || '', status: (document.getElementById('statusReadout') || {}).textContent || '', overlays: openOverlays, toasts, htmlLen: document.body.innerHTML.length, bodyCls: document.body.className + '|' + document.documentElement.className };
  });
  const clearAll = async () => {
    // Escape also clicks Stop all (bug found in this QA) — neuter that while dismissing popups.
    await page.evaluate(() => { document.getElementById('stopBtn').click = () => {}; }).catch(() => {});
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => { delete document.getElementById('stopBtn').click; }).catch(() => {});
    const modes = await page.evaluate(() => ['theater', 'mini-mode', 'slot-theater', 'audio-only'].filter(c => document.body.classList.contains(c)));
    if (modes.length) {
      out('    (resetting view modes: ' + modes.join(',') + ')');
      await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      if (modes.includes('theater')) { await page.keyboard.press('t'); await page.waitForTimeout(300); }
      if (modes.includes('slot-theater')) { await page.keyboard.press('Shift+T'); await page.waitForTimeout(300); }
      if (modes.includes('mini-mode')) { await page.evaluate(() => { const b = [...document.querySelectorAll('.mini-transport button')].find(x => /Leave/.test(x.title || x.getAttribute('data-tip') || '')); if (b) b.click(); }); await page.waitForTimeout(1200); }
      if (modes.includes('audio-only')) await page.evaluate(() => { const b = document.getElementById('audioOnlyToggle'); if (b) b.click(); });
      const left = await page.evaluate(() => ['theater', 'mini-mode', 'slot-theater', 'audio-only'].filter(c => document.body.classList.contains(c)));
      if (left.length) { find('modes', 'could not leave ' + left.join(',') + ' via its own control; forcing'); await page.evaluate(() => document.body.classList.remove('theater', 'mini-mode', 'slot-theater', 'audio-only')); }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await page.evaluate(async () => {
      try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) {}
      document.querySelectorAll('.layout-popup, .slot-popup').forEach(e => e.remove());
      try { window.deck.closeDeckWindow(); } catch (e) {}
      document.querySelectorAll('.modal-backdrop.open, .palette-backdrop.open').forEach(e => e.classList.remove('open'));
      const mm = document.getElementById('moreMenu'); if (mm) mm.classList.remove('open');
      if (document.activeElement) document.activeElement.blur();
    });
    await page.waitForTimeout(200);
  };
  let errMark = 0, conMark = 0;
  const clickTest = async (area, sel, opts = {}) => {
    try { return await clickTestInner(area, sel, opts); } catch (e) { find(area, sel + ' harness error: ' + String(e.message).split('\n')[0].slice(0, 140)); await clearAll().catch(() => {}); }
  };
  const clickTestInner = async (area, sel, opts = {}) => {
    const before = await state();
    const eb = pageErrors.length, cb = consoleErrors.length;
    if (opts.pre) await opts.pre();
    let clicked = false, why = '';
    try {
      const vis = await page.evaluate((s) => { const el = document.querySelector(s); if (!el) return 'missing'; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); if (cs.display === 'none' || r.width === 0) return 'hidden'; if (el.disabled) return 'disabled'; return 'ok'; }, sel);
      if (vis !== 'ok') { why = vis; if (vis === 'missing') { find(area, sel + ' not found in DOM'); return; } }
      if (vis === 'ok') { await page.click(sel, { timeout: 3000, ...(opts.click || {}) }); clicked = true; }
      else { await page.evaluate((s) => document.querySelector(s).click(), sel); clicked = true; why += ' (JS click)'; }
    } catch (e) { why = 'click failed: ' + String(e.message).split('\n')[0].slice(0, 120); }
    await page.waitForTimeout(opts.wait || 700);
    const after = await state();
    const label = await page.evaluate((s) => { const el = document.querySelector(s); return el ? (el.textContent || el.value || '').trim().slice(0, 50) : ''; }, sel);
    const newErr = pageErrors.slice(eb), newCon = consoleErrors.slice(cb);
    const changed = [];
    if (after.err !== before.err) changed.push('msg="' + after.err.slice(0, 140) + '"');
    if (after.status !== before.status) changed.push('status="' + after.status.slice(0, 60) + '"');
    if (JSON.stringify(after.overlays) !== JSON.stringify(before.overlays)) changed.push('overlays=' + JSON.stringify(after.overlays));
    if (after.toasts.length && JSON.stringify(after.toasts) !== JSON.stringify(before.toasts)) changed.push('toast=' + JSON.stringify(after.toasts).slice(0, 160));
    if (after.bodyCls !== before.bodyCls) changed.push('cls=' + after.bodyCls.slice(0, 80));
    if (Math.abs(after.htmlLen - before.htmlLen) > 0 && !changed.length) changed.push('dom±' + (after.htmlLen - before.htmlLen));
    out(`[${area}] ${sel} "${label}" ${clicked ? 'clicked' : 'NOT CLICKED'} ${why} -> ${changed.join(' ; ') || 'NO VISIBLE CHANGE'}`);
    newErr.forEach(e => find(area, `${sel} "${label}" threw page error: ${e}`));
    newCon.forEach(e => out('    console.error: ' + e));
    if (opts.shot) await page.screenshot({ path: path.join(SHOTS, opts.shot + '.png'), timeout: 10000 }).catch(() => {});
    if (!opts.keep) await clearAll();
    return { after, changed };
  };
  const probe = async (name) => {
    const r = await page.evaluate(`(${probeSrc.replace(/^function probeInPage/, 'function')})()`);
    const lines = [];
    if (r.hOverflow > 1) lines.push('horizontal overflow ' + r.hOverflow + 'px');
    const seen = new Set();
    r.clipped.forEach(c => { const k = c.el + c.text; if (!seen.has(k)) { seen.add(k); lines.push(`clipped ${c.el} "${c.text}" (${c.client}/${c.scroll})`); } });
    r.offscreen.slice(0, 10).forEach(o => lines.push(`offscreen ${o.el} x=${o.left}..${o.right}`));
    r.tiny.slice(0, 12).forEach(t => lines.push(`tiny ${t.el} ${t.w}x${t.h}`));
    r.overlap.forEach(o => lines.push(`overlap ${o.a}/${o.b} ${o.ox}x${o.oy}`));
    r.lowContrast.slice(0, 12).forEach(c => lines.push(`contrast ${c.el} "${c.text}" ${c.ratio}:1 need ${c.need}`));
    out(`  probe[${name}] ${lines.length} issues`);
    lines.forEach(l => out('    ' + l));
    await page.screenshot({ path: path.join(SHOTS, 'probe-' + name + '.png'), timeout: 10000 }).catch(() => {});
    return lines;
  };
  const load = async (url, slot) => {
    await clearAll();
    if (slot != null) await page.selectOption('#slotPicker', String(slot)).catch(() => {});
    await page.fill('#urlInput', url);
    await page.click('button.load');
    await page.waitForTimeout(3500);
  };

  // ============ PHASE 1: empty state ============
  out('\n==== PHASE 1: empty state, header ====');
  await page.screenshot({ path: path.join(SHOTS, '00-launch.png') , timeout: 10000 }).catch(() => {});
  await probe('empty-1440');
  const initialLabels = await page.evaluate(() => ({ layout: layoutToggle && layoutToggle.textContent, chat: document.getElementById('chatToggle').textContent }));
  out('initial ' + JSON.stringify(initialLabels));
  for (const s of ['#layoutToggle', '#mixerToggle', '#focusToggle', '#chatToggle', '#chatToggle', '#settingsBtn', '#pinToggle', '#pinToggle']) {
    await clickTest('header', s, { shot: 'hdr-' + s.slice(1) });
  }
  // layout chooser
  const layouts = [];
  for (const n of [2, 4, 6, 9, 1]) {
    await page.click('#layoutToggle'); await page.waitForTimeout(300);
    if (n === 9) await page.screenshot({ path: path.join(SHOTS, 'layout-popup.png') , timeout: 10000 }).catch(() => {});
    await page.click('.layout-popup button[data-n="' + n + '"]').catch(e => find('layout', 'chooser ' + n + ' click failed'));
    await page.waitForTimeout(400);
    layouts.push(n + '=>' + await page.evaluate(() => document.getElementById('layoutToggle').textContent + ':' + [...document.querySelectorAll('.screen-frame')].filter(f => getComputedStyle(f).display !== 'none').length));
    if (n === 9) await probe('layout-9-empty');
  }
  out('layout chooser: ' + layouts.join(' | '));
  await page.screenshot({ path: path.join(SHOTS, 'layout-after-cycle.png') , timeout: 10000 }).catch(() => {});

  out('\n==== PHASE 1b: More menu (empty) ====');
  await page.click('#moreBtn'); await page.waitForTimeout(400);
  const menuItems = await page.evaluate(() => [...document.querySelectorAll('#moreMenu button')].map(b => ({ id: b.id, text: b.textContent.trim() })));
  out('More menu items: ' + menuItems.length);
  const mm = await page.evaluate(() => { const m = document.getElementById('moreMenu'); const r = m.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: m.scrollHeight, vh: innerHeight, scroll: getComputedStyle(m).overflowY }; });
  out('More menu geometry ' + JSON.stringify(mm));
  await page.screenshot({ path: path.join(SHOTS, 'more-menu.png') , timeout: 10000 }).catch(() => {});
  const texts = {}; menuItems.forEach(m => { texts[m.text] = (texts[m.text] || 0) + 1; });
  await clearAll();
  const skipEmpty = new Set(['updateBtn', 'miniToggle', 'spotifyLoginBtn']);
  for (const m of menuItems) {
    if (!m.id || skipEmpty.has(m.id)) continue;
    await clickTest('more(empty)', '#' + m.id, { pre: async () => { await page.click('#moreBtn', { force: true }); await page.waitForTimeout(250); }, shot: 'more-empty-' + m.id, wait: 900 });
  }
  // stop the window recording started above and check it saves
  if (await page.evaluate(() => /Stop/.test(document.getElementById('recordSlotBtn').textContent))) {
    await page.click('#moreBtn', { force: true }); await page.waitForTimeout(200); await page.click('#recordSlotBtn');
    await page.waitForFunction(() => /saved|failed|error/i.test(document.getElementById('errorLine').textContent), null, { timeout: 60000 }).catch(() => {});
    out('record stop -> ' + await page.evaluate(() => document.getElementById('errorLine').textContent));
    out('media dir: ' + JSON.stringify(fs.readdirSync(MEDIA).map(f => f + ':' + fs.statSync(path.join(MEDIA, f)).size)));
    await clearAll();
  }
  await clickTest('more(empty)', '#updateBtn', { pre: async () => { await page.click('#moreBtn', { force: true }); await page.waitForTimeout(250); }, wait: 2500 });

  out('\n==== PHASE 1c: controls bar / library (empty) ====');
  for (const s of ['#pasteBtn', '#openFileBtn', '#favAddBtn', 'button.load', '#stopBtn', '#libraryToggle', '#libraryToggle', '#presetsBtn', '#syncAllBtn', '#continueResumeAll', '#continueClear', '#wlClearDone']) {
    await clickTest('controls(empty)', s, { wait: 900 });
  }
  // bad URL
  await page.fill('#urlInput', 'not a url at all'); await page.click('button.load'); await page.waitForTimeout(800);
  out('bad url -> ' + JSON.stringify(await state()));
  await page.fill('#urlInput', 'https://example.com/video'); await page.click('button.load'); await page.waitForTimeout(800);
  out('unsupported url -> ' + JSON.stringify(await state()));
  await clearAll();

  // ============ PHASE 2: load content ============
  out('\n==== PHASE 2: load YouTube + Twitch ====');
  await load(YT, 0);
  out('after YT load: ' + JSON.stringify(await state()));
  await page.screenshot({ path: path.join(SHOTS, '10-yt-loaded.png') , timeout: 10000 }).catch(() => {});
  await page.evaluate(() => { const b = document.getElementById('layoutToggle'); });
  // go to 2 layout then load twitch in slot 2
  await page.click('#layoutToggle'); await page.waitForTimeout(300); await page.click('.layout-popup button[data-n="2"]'); await page.waitForTimeout(500);
  await load(TW, 1);
  await page.keyboard.press('Alt+1'); await page.waitForTimeout(300);
  await page.waitForTimeout(4000);
  out('after TW load: ' + JSON.stringify(await state()));
  await page.screenshot({ path: path.join(SHOTS, '11-two-loaded.png') , timeout: 10000 }).catch(() => {});
  await probe('two-loaded');
  const slotInfo = await page.evaluate(() => [...document.querySelectorAll('.screen-frame')].filter(f => f.style.display !== 'none').map(f => ({ slot: f.dataset.slot, buttons: [...f.querySelectorAll('button')].filter(b => getComputedStyle(b).display !== 'none').map(b => (b.className || '') + ':' + b.textContent.trim() + ':' + (b.title || '')), html: f.querySelector('.screen').innerHTML.slice(0, 120) })));
  out('slot chrome: ' + JSON.stringify(slotInfo, null, 1));
  const chatInfo = await page.evaluate(() => ({ tabs: document.getElementById('chatTabs').textContent, body: document.getElementById('chatBody').innerHTML.slice(0, 200) }));
  out('chat: ' + JSON.stringify(chatInfo));

  out('\n==== PHASE 2b: slot chrome buttons ====');
  const reveal = async (slot) => {
    const b = await page.evaluate((s) => { const r = document.querySelector('.screen-frame[data-slot="' + s + '"]').getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4 }; }, slot);
    await page.mouse.move(b.x + 2, b.y + 2); await page.mouse.move(b.x, b.y); await page.waitForTimeout(250);
  };
  const slotBtns = await page.evaluate(() => [...document.querySelectorAll('.screen-frame[data-slot="0"] button')].map(b => ({ cls: b.className.split(' ')[0], text: b.textContent.trim(), title: b.title })));
  out('slot0 buttons: ' + JSON.stringify(slotBtns));
  for (const b of slotBtns) {
    if (!b.cls || /close-slot/.test(b.cls)) continue;
    await clickTest('slot0', `.screen-frame[data-slot="0"] .${b.cls}`, { pre: () => reveal(0), click: { force: true }, wait: 1200, shot: 'slot0-' + b.cls });
  }
  // volume slider
  await page.evaluate(() => { const s = document.querySelector('.vol-slider[data-slot="0"]'); s.value = 40; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); });
  out('vol slider -> ' + await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] .vol-val').textContent));

  out('\n==== PHASE 2c: More menu (loaded) ====');
  const skipLoaded = new Set(['updateBtn', 'spotifyLoginBtn', 'miniToggle', 'fullscreenSlotBtn']);
  for (const m of menuItems) {
    if (!m.id || skipLoaded.has(m.id)) continue;
    await clickTest('more(loaded)', '#' + m.id, { pre: async () => { await page.click('#moreBtn', { force: true }); await page.waitForTimeout(250); }, shot: 'more-loaded-' + m.id, wait: 1300 });
  }
  // toggles that change state — undo
  await page.evaluate(() => { try { window.deck.closePipAll(); } catch (e) {} });
  // mini + fullscreen separately
  await clickTest('more(loaded)', '#miniToggle', { pre: async () => { await page.click('#moreBtn', { force: true }); await page.waitForTimeout(250); }, wait: 1500, shot: 'mini', keep: true });
  out('mini state: ' + JSON.stringify(await page.evaluate(() => window.deck.getMiniState())) + ' viewport ' + JSON.stringify(page.viewportSize()));
  await page.screenshot({ path: path.join(SHOTS, 'mini-bar.png') , timeout: 10000 }).catch(() => {}); await page.evaluate(() => { const b = [...document.querySelectorAll('.mini-transport button')].find(x => /Leave/.test(x.title || x.getAttribute('data-tip') || '')); if (b) b.click(); }); await page.waitForTimeout(1500); out('mini-mode class after leave: ' + await page.evaluate(() => document.body.classList.contains('mini-mode'))); await clearAll();
  await page.setViewportSize({ width: 1440, height: 900 });
  await clickTest('more(loaded)', '#fullscreenSlotBtn', { pre: async () => { await page.click('#moreBtn', { force: true }); await page.waitForTimeout(250); }, wait: 1500, shot: 'fs-slot', keep: true });
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  out('after fs escape fullscreenElement=' + await page.evaluate(() => !!document.fullscreenElement));
  await clearAll();

  out('\n==== PHASE 2d: queue panel ====');
  await page.evaluate(() => { const q = document.getElementById('queuePanel'); if (!q.classList.contains('open') && getComputedStyle(q).display === 'none') document.getElementById('queueToggleBtn').click(); });
  await page.waitForTimeout(400);
  for (const s of ['#queueAddBtn', '#queueAddBtn', '#queueToolsBtn', '#qTopBtn', '#qBottomBtn', '#qSavePlBtn', '#plLoadBtn', '#plShareBtn', '#plImportBtn', '#qRemoveSelBtn', '#queueClearBtn']) {
    await clickTest('queue', s, { wait: 900, shot: 'queue-' + s.slice(1), keep: /queueAdd|queueTools/.test(s) });
    if (/qSavePl|plImport/.test(s)) await clearAll();
  }
  out('queue html: ' + (await page.evaluate(() => document.getElementById('queueList').innerHTML.slice(0, 300))));
  await page.screenshot({ path: path.join(SHOTS, 'queue-panel.png') , timeout: 10000 }).catch(() => {});
  await clearAll();

  out('\n==== PHASE 2e: mixer ====');
  await page.click('#mixerToggle'); await page.waitForTimeout(600);
  const mixBtns = await page.evaluate(() => [...document.querySelectorAll('#mixerPanel button')].map((b, i) => { b.setAttribute('data-qa', 'mix' + i); return { i, id: b.id, text: b.textContent.trim(), title: b.title }; }));
  out('mixer buttons: ' + JSON.stringify(mixBtns.map(b => b.text)));
  await page.screenshot({ path: path.join(SHOTS, 'mixer.png') , timeout: 10000 }).catch(() => {});
  await probe('mixer');
  // Click every mixer button by its label: clicking re-renders the panel, so
  // positional indexes go stale after the first click that changes the DOM.
  const mixSeen = new Set();
  for (let round = 0; round < 40; round++) {
    const next = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('#mixerPanel button')];
      const pick = btns.find(x => x.id !== 'mixerClose' && !x.dataset.qaDone);
      if (!pick) return null;
      pick.dataset.qaDone = '1';
      const i = btns.indexOf(pick);
      pick.setAttribute('data-qa', 'mix' + i);
      return { i, text: pick.textContent.trim() };
    });
    if (!next) break;
    mixSeen.add(next.text);
    await clickTest('mixer', `[data-qa="mix${next.i}"]`, { keep: true, wait: 500 });
    await page.evaluate(() => { const p = document.getElementById('mixerPanel'); if (p.style.display === 'none') document.getElementById('mixerToggle').click(); });
    await page.keyboard.press('Escape');
  }
  out('mixer buttons clicked: ' + JSON.stringify([...mixSeen]));
  await clickTest('mixer', '#mixerClose');

  out('\n==== PHASE 2f: favorites / chips ====');
  await clickTest('library', '#favAddBtn', { wait: 900 });
  const chipsInfo = await page.evaluate(() => ({ fav: document.getElementById('favChips').innerHTML.slice(0, 300), recent: document.getElementById('chips').children.length }));
  out('chips: ' + JSON.stringify(chipsInfo));
  await page.fill('#librarySearch', 'live:live'); await page.waitForTimeout(500);
  out('search live:live -> fav visible ' + await page.evaluate(() => [...document.querySelectorAll('#favChips > *')].filter(c => c.style.display !== 'none').length));
  await page.fill('#librarySearch', ''); await clearAll();
  await probe('loaded-library');

  out('\n==== PHASE 2g: chat panel ====');
  for (const s of ['#cfBots', '#cfEmote', '#cfNew']) await clickTest('chat', s, { wait: 300 });
  await page.fill('#chatSearch', 'hello'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  out('chat search -> ' + JSON.stringify(await state()));
  await page.fill('#chatSearch', '');
  await page.evaluate(() => { const s = document.getElementById('chatOpacity'); s.value = 40; s.dispatchEvent(new Event('input', { bubbles: true })); });
  out('chat opacity 40 -> ' + await page.evaluate(() => getComputedStyle(document.getElementById('chatPanel')).opacity + ' / body ' + getComputedStyle(document.getElementById('chatBody')).opacity));
  await page.evaluate(() => { const s = document.getElementById('chatOpacity'); s.value = 92; s.dispatchEvent(new Event('input', { bubbles: true })); });
  const tabs = await page.evaluate(() => [...document.querySelectorAll('#chatTabs button, #chatTabs [role=tab], #chatTabs > *')].map(t => t.textContent.trim()));
  out('chat tabs: ' + JSON.stringify(tabs));

  // ============ PHASE 3: palette & commands ============
  out('\n==== PHASE 3: palette ====');
  await page.keyboard.press('Control+k'); await page.waitForTimeout(500);
  const pal = await page.evaluate(() => ({ open: document.getElementById('palette').classList.contains('open'), n: document.getElementById('paletteList').children.length, items: [...document.getElementById('paletteList').children].map(c => c.textContent.trim().slice(0, 60)) }));
  out('palette: open=' + pal.open + ' items=' + pal.n);
  fs.writeFileSync(path.join(OUT, 'palette-items.txt'), pal.items.join('\n'));
  await page.screenshot({ path: path.join(SHOTS, 'palette.png') , timeout: 10000 }).catch(() => {});
  await clearAll();
  const cmds = ['/help', '/mute 1', '/unmute 1', '/mute-all', '/unmute-all', '/solo 1', '/solo off', '/focus 2', '/focus 1', '/theater 1', '/theater', '/layout 4', '/layout 2', '/grid handles', '/grid reset', '/swap 1 2', '/swap 1 2', '/move 1 2', '/move 2 1', '/retry 1', '/theme next', '/theme ocean', '/theme default', '/density compact', '/density comfortable', '/font 110', '/font 100', '/accent #37c871', '/accent reset', '/sleep 30', '/sleep off', '/preset save qa1', '/preset qa1', '/pip-follow off', '/shortcuts', '/bogus', '/layout 99', '/mute 12', '/font abc'];
  for (const c of cmds) {
    await clearAll();
    const eb = pageErrors.length;
    await page.fill('#urlInput', c); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
    const st = await state();
    out(`cmd ${c} -> msg="${st.err.slice(0, 130)}" overlays=${JSON.stringify(st.overlays)} layout=${await page.evaluate(() => document.getElementById('layoutToggle').textContent)} input="${await page.inputValue('#urlInput')}"`);
    pageErrors.slice(eb).forEach(e => find('command', c + ' threw ' + e));
    if (c === '/help' || c === '/shortcuts') await page.screenshot({ path: path.join(SHOTS, 'cmd-' + c.slice(1) + '.png') , timeout: 10000 }).catch(() => {});
  }
  await clearAll();

  // ============ PHASE 4: keyboard shortcuts ============
  out('\n==== PHASE 4: shortcuts ====');
  await page.evaluate(() => document.body.focus());
  const keys = ['m', 'm', 'Shift+M', 'Shift+M', 's', 's', 'f', 'f', 't', 't', 'Shift+T', 'Shift+T', ']', '[', 'k', 'k', 'j', 'l', '.', ',', 'Alt+2', 'Alt+1', 'Alt+H', 'Alt+H', 'Alt+G', 'Alt+T', 'Alt+X', 'Alt+X', 'r', 'Alt+B', 'p', '?', 'Escape'];
  for (const k of keys) {
    const eb = pageErrors.length;
    const before = await state();
    await page.keyboard.press(k); await page.waitForTimeout(500);
    const after = await state();
    const d = [];
    if (after.err !== before.err) d.push('msg="' + after.err.slice(0, 110) + '"');
    if (after.status !== before.status) d.push('status="' + after.status.slice(0, 50) + '"');
    if (after.bodyCls !== before.bodyCls) d.push('cls=' + after.bodyCls.slice(0, 70));
    if (JSON.stringify(after.overlays) !== JSON.stringify(before.overlays)) d.push('overlays=' + JSON.stringify(after.overlays));
    out(`key ${k} -> ${d.join(' ; ') || 'no visible change'}`);
    pageErrors.slice(eb).forEach(e => find('shortcut', k + ' threw ' + e));
    if (k === '?') await page.screenshot({ path: path.join(SHOTS, 'key-help.png') , timeout: 10000 }).catch(() => {});
  }
  await clearAll();

  // ============ PHASE 5: settings ============
  out('\n==== PHASE 5: settings ====');
  await page.click('#settingsBtn'); await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, 'settings-top.png') , timeout: 10000 }).catch(() => {});
  await probe('settings');
  const setGeom = await page.evaluate(() => { const m = document.querySelector('#settingsModal .modal'); const r = m.getBoundingClientRect(); return { h: r.height, scrollH: m.scrollHeight, vh: innerHeight, overflow: getComputedStyle(m).overflowY }; });
  out('settings geometry ' + JSON.stringify(setGeom));
  await page.fill('#settingsSearch', 'spotify'); await page.waitForTimeout(400);
  out('settings filter spotify: visible rows ' + await page.evaluate(() => [...document.querySelectorAll('#settingsModal .modal > *')].filter(e => getComputedStyle(e).display !== 'none').length));
  await page.screenshot({ path: path.join(SHOTS, 'settings-filter.png') , timeout: 10000 }).catch(() => {});
  await page.fill('#settingsSearch', 'zzzqqq'); await page.waitForTimeout(300);
  out('settings filter nomatch shown: ' + await page.evaluate(() => getComputedStyle(document.getElementById('settingsNoMatch')).display));
  await page.fill('#settingsSearch', ''); await page.waitForTimeout(300);
  const setBtns = await page.evaluate(() => [...document.querySelectorAll('#settingsModal button')].filter(b => b.id && !['settingsCancel', 'settingsSave'].includes(b.id)).map(b => b.id));
  out('settings buttons: ' + setBtns.join(','));
  const settingsSkip = new Set(['btnTwitchConnect', 'btnYtConnect', 'btnSpConnect', 'shortcutsReset']);
  for (const id of setBtns) {
    try {
      const isOpen = await page.evaluate(() => document.getElementById('settingsModal').classList.contains('open'));
      // Bounded reopen: the default 30s click would hang the whole sweep if
      // the button is ever covered when settings closed itself.
      if (!isOpen) { await page.click('#settingsBtn', { timeout: 5000 }); await page.waitForTimeout(400); }
      const pre = async () => { await page.evaluate((i) => document.getElementById(i).scrollIntoView({ block: 'center' }), id); };
      if (settingsSkip.has(id)) {
        // Connect buttons with no client id should say so, not open a browser.
        await clickTest('settings', '#' + id, { pre, keep: true, wait: 1500 });
      } else {
        await clickTest('settings', '#' + id, { pre, keep: true, wait: 1200, shot: 'set-' + id });
      }
    } catch (e) {
      find('settings', '#' + id + ' harness error: ' + String((e && e.message) || e).split('\n')[0].slice(0, 140));
      try { await page.click('#settingsBtn', { timeout: 5000 }); await page.waitForTimeout(400); } catch (_) {}
    }
    // close anything that opened above settings (but keep settings)
    await page.evaluate(() => { document.querySelectorAll('.modal-backdrop.open').forEach(e => { if (e.id !== 'settingsModal') e.classList.remove('open'); }); });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(200);
  }
  out('main-process stubs so far: ' + JSON.stringify(await app.evaluate(() => global.__qa)));
  out('file inputs clicked: ' + JSON.stringify(await page.evaluate(() => window.__qaFile)));
  await page.evaluate(() => { try { window.deck.closeDeckWindow(); } catch (e) {} });
  await clearAll();

  // Settings persistence: change several values, save, reload, verify.
  out('\n==== PHASE 5b: settings persistence ====');
  await page.click('#settingsBtn'); await page.waitForTimeout(500);
  const changes = { setLayout: '6', setMax: '3', setSeekBack: '15', setSeekFwd: '20', setLivePoll: '120', setScale: '1.1', setTheme: 'ocean', setDensity: 'compact', setFontScale: '1.1', setBgMode: 'always', setSpeedYoutube: '1.5', setChatSnap: 'left', setChatMode: 'side', setLayoutStyle: 'default', setUpdateChannel: 'beta', setTwitch: 'abc123', setLowLatency: true, setContrast: false, setAutoResume: false, setNotifyLive: true };
  for (const [id, v] of Object.entries(changes)) {
    await page.evaluate(([i, val]) => { const el = document.getElementById(i); if (!el) return; if (el.type === 'checkbox') el.checked = val; else el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]);
  }
  await page.click('#settingsSave'); await page.waitForTimeout(900);
  out('after save: ' + JSON.stringify(await state()));
  await page.screenshot({ path: path.join(SHOTS, 'after-settings-save.png') , timeout: 10000 }).catch(() => {});
  const eb5 = pageErrors.length;
  await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(3500);
  await page.evaluate(() => { const orig = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file') return; return orig.call(this); }; });
  await page.click('#settingsBtn'); await page.waitForTimeout(500);
  const got = await page.evaluate((ids) => Object.fromEntries(ids.map(i => { const el = document.getElementById(i); return [i, el ? (el.type === 'checkbox' ? el.checked : el.value) : 'MISSING']; })), Object.keys(changes));
  for (const [id, v] of Object.entries(changes)) if (String(got[id]) !== String(v)) find('settings-persist', `${id}: set ${v}, after reload ${got[id]}`);
  out('persist check: ' + JSON.stringify(got));
  out('layout after reload (default 6 saved): ' + await page.evaluate(() => document.getElementById('layoutToggle').textContent));
  pageErrors.slice(eb5).forEach(e => find('reload', e));
  // cancel should discard
  await page.evaluate(() => { const el = document.getElementById('setSeekBack'); el.value = '99'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('#settingsCancel'); await page.waitForTimeout(300);
  await page.click('#settingsBtn'); await page.waitForTimeout(300);
  out('cancel discards: setSeekBack=' + await page.inputValue('#setSeekBack'));
  // out-of-range numeric validation
  await page.fill('#setMax', '50'); await page.fill('#setLivePoll', '1'); await page.fill('#setSeekBack', '-5');
  await page.click('#settingsSave'); await page.waitForTimeout(600);
  const s2 = await page.evaluate(() => window.deck.getSettings());
  out('out-of-range save -> maxConcurrent=' + s2.maxConcurrent + ' livePoll=' + JSON.stringify(s2.livePollSec || s2.livePollSeconds || s2.livePoll) + ' seekBack=' + s2.seekBackSeconds + ' msg=' + (await state()).err);
  await page.screenshot({ path: path.join(SHOTS, 'after-reload-ocean.png') , timeout: 10000 }).catch(() => {});
  await probe('ocean-compact');
  await clearAll();

  // ============ PHASE 6: themes & sizes ============
  out('\n==== PHASE 6: themes ====');
  for (const t of ['default', 'midnight', 'ember', 'forest', 'mono', 'slate', 'sunset', 'ocean', 'rose', 'day', 'paper']) {
    await page.fill('#urlInput', '/theme ' + t); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    const lines = await probe('theme-' + t);
    const c = lines.filter(l => l.startsWith('contrast')).length;
    if (c) find('theme', `${t}: ${c} low-contrast text elements`);
  }
  await page.fill('#urlInput', '/theme default'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  out('\n==== PHASE 6b: sizes ====');
  for (const [w, h] of [[1920, 1080], [1100, 760], [900, 700], [700, 700], [500, 800]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(600);
    const lines = await probe(`size-${w}x${h}`);
    if (lines.some(l => l.startsWith('horizontal overflow'))) find('responsive', `${w}x${h}: horizontal overflow`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  out('\n==== SUMMARY ====');
  out('page errors (' + pageErrors.length + '):'); [...new Set(pageErrors)].forEach(e => out('  ' + e));
  out('console errors (' + consoleErrors.length + ', unique):'); [...new Set(consoleErrors)].slice(0, 40).forEach(e => out('  ' + e));
  out('main stderr errors:'); [...new Set(mainErrors)].slice(0, 20).forEach(e => out('  ' + e));
  out('stubs: ' + JSON.stringify(await app.evaluate(() => global.__qa)));
  out('findings:'); findings.forEach(f => out('  ' + f));
  fs.writeFileSync(path.join(OUT, 'qa-report.txt'), log.join('\n'));
  await app.close().catch(() => {});
})().catch(e => { console.error('HARNESS ERROR:', e); fs.writeFileSync(path.join(OUT, 'qa-report.txt'), log.join('\n') + '\nHARNESS ERROR ' + e.stack); process.exitCode = 2; });
