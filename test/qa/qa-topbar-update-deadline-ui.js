'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/topbar-update-deadline');

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-tud-qa-'));
  copyRealProfile(profile);
  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(2500);

  const pageErrors = [];
  win.on('pageerror', e => pageErrors.push(String(e)));

  // 1. Verify Deadline button is removed from Library section
  const deadlineCount = await win.evaluate(() => ({
    btn: document.querySelectorAll('#queuePanel .fx-deadline-btn, #fxDeadlineBtn').length,
    pill: document.querySelectorAll('#queuePanel .queue-deadline-pill').length
  }));
  console.log('DEADLINE_CHECK:', JSON.stringify(deadlineCount));
  assert.equal(deadlineCount.btn, 0, 'Deadline button must be removed from Library');
  assert.equal(deadlineCount.pill, 0, 'Deadline pill must be removed from Library');

  // 2. Verify update progress: start-only notification, filled circle, hover %, end/error notifications
  const updStart = await win.evaluate(() => {
    const err = document.getElementById('errorLine');
    err.textContent = '';
    window.__deck25.updateStatus({ state: 'downloading', version: '1.3.25', percent: 12 });
    const startMsg = err.textContent;
    err.textContent = '';
    window.__deck25.updateStatus({ state: 'downloading', version: '1.3.25', percent: 45 });
    window.__deck25.updateStatus({ state: 'downloading', version: '1.3.25', percent: 72 });
    const midMsg = err.textContent;
    const ring = document.getElementById('updateProgressRing');
    const disc = ring?.querySelector('.upd-ring-disc');
    const tip = ring?.querySelector('.upd-ring-tip');
    const pinnedUpd = document.querySelector('[data-pin-for="updateBtn"]');
    const hdrHasDownloadingText = Array.from(document.querySelectorAll('#deckTitlebar button')).some(
      b => !b.closest('#moreMenu') && b.offsetParent !== null && /downloading/i.test(b.textContent || '')
    );
    return {
      startMsg,
      midMsg,
      hasRing: !!ring,
      pctAttr: ring?.dataset?.percent,
      cssPct: disc?.style?.getPropertyValue('--upd-pct'),
      tipText: tip?.textContent,
      title: ring?.title,
      pinnedUpdTitle: pinnedUpd?.title || '',
      hdrHasDownloadingText
    };
  });
  console.log('UPDATE_PROGRESS:', JSON.stringify(updStart));
  assert.match(updStart.startMsg, /Downloading update v1\.3\.25/, 'must notify on download start');
  assert.equal(updStart.midMsg, '', 'must NOT notify on intermediate progress ticks');
  assert.equal(updStart.hasRing, true, 'top-bar filled circle must be visible');
  assert.equal(updStart.hdrHasDownloadingText, false, 'top bar must NOT show Downloading text by default');
  assert.equal(updStart.pctAttr, '72', 'ring percent must update to 72');
  assert.equal(updStart.cssPct, '72', 'CSS --upd-pct must be 72');
  assert.equal(updStart.tipText, '72%', 'hover tip must show 72%');

  // Hover the circle and screenshot (shows both the filled circle + 72% hover pill + clean Library without Deadline!)
  await win.hover('#updateProgressRing');
  await win.waitForTimeout(200);
  const tipOpacity = await win.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#updateProgressRing .upd-ring-tip')).opacity));
  assert.ok(tipOpacity > 0.8, 'hovering filled circle must show % pill, got opacity=' + tipOpacity);
  await win.screenshot({ path: path.join(OUT, '01-update-circle-and-clean-library.png') });

  // Verify error clears ring and notifies
  const updErr = await win.evaluate(() => {
    window.__deck25.updateStatus({ state: 'error', message: 'network timeout' });
    return {
      errMsg: document.getElementById('errorLine')?.textContent,
      hasRing: !!document.getElementById('updateProgressRing')
    };
  });
  console.log('UPDATE_ERR:', JSON.stringify(updErr));
  assert.match(updErr.errMsg, /Update error: network timeout/);
  assert.equal(updErr.hasRing, false, 'ring must disappear on error');

  // 3. Verify Settings top bar visibility option (Always visible vs Show on hover)
  await win.evaluate(() => { document.getElementById('settingsBtn')?.click(); });
  await win.waitForTimeout(350);
  // Click Layout & behavior in Settings sidebar
  await win.evaluate(() => {
    const item = Array.from(document.querySelectorAll('#settingsModal .set-nav .set-nav-item')).find(b => /layout & behavior/i.test(b.textContent || ''));
    if (item) item.click();
  });
  await win.waitForTimeout(250);
  const selCheck = await win.evaluate(() => {
    const sel = document.getElementById('setTopBarMode');
    return sel ? { value: sel.value, options: Array.from(sel.options).map(o => ({ v: o.value, t: o.textContent })) } : null;
  });
  console.log('SETTINGS_TOPBAR:', JSON.stringify(selCheck));
  assert.ok(selCheck, '#setTopBarMode must exist in Settings');
  assert.equal(selCheck.value, 'always', 'default top bar mode must be always');
  await win.screenshot({ path: path.join(OUT, '02-settings-topbar-option.png') });

  // Switch to Show on hover, close Settings, verify hidden by default and reveals on top-edge hover
  await win.selectOption('#setTopBarMode', 'hover');
  await win.evaluate(() => {
    const close = document.getElementById('settingsClose') || document.querySelector('#settingsModal .close');
    if (close) close.click();
    else document.getElementById('settingsModal')?.classList.remove('open');
  });
  await win.waitForTimeout(350);

  const hoverHidden = await win.evaluate(() => ({
    autoHide: document.documentElement.classList.contains('tb-auto-hide'),
    hoverOpen: document.documentElement.classList.contains('tb-hover-open'),
    zoneVisible: getComputedStyle(document.getElementById('deckTbHoverZone')).display !== 'none',
    tbOpacity: parseFloat(getComputedStyle(document.getElementById('deckTitlebar')).opacity)
  }));
  console.log('HOVER_HIDDEN:', JSON.stringify(hoverHidden));
  assert.equal(hoverHidden.autoHide, true);
  assert.equal(hoverHidden.zoneVisible, true);
  assert.equal(hoverHidden.tbOpacity, 0, 'top bar must be hidden when not hovered');

  // Hover top edge -> reveals top bar
  await win.mouse.move(400, 3);
  await win.waitForTimeout(250);
  const hoverRevealed = await win.evaluate(() => ({
    hoverOpen: document.documentElement.classList.contains('tb-hover-open'),
    tbOpacity: parseFloat(getComputedStyle(document.getElementById('deckTitlebar')).opacity)
  }));
  console.log('HOVER_REVEALED:', JSON.stringify(hoverRevealed));
  assert.equal(hoverRevealed.hoverOpen, true);
  assert.equal(hoverRevealed.tbOpacity, 1, 'top bar must reveal on top-edge hover');

  // Restore always mode
  await win.evaluate(() => window.__deck25.topBarMode('always'));
  await win.waitForTimeout(200);
  const restored = await win.evaluate(() => ({
    autoHide: document.documentElement.classList.contains('tb-auto-hide'),
    tbOpacity: parseFloat(getComputedStyle(document.getElementById('deckTitlebar')).opacity)
  }));
  assert.equal(restored.autoHide, false);
  assert.equal(restored.tbOpacity, 1);

  assert.equal(pageErrors.length, 0, 'pageErrors: ' + pageErrors.join('; '));
  console.log('TOPBAR_UPDATE_DEADLINE_QA: PASS');
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });