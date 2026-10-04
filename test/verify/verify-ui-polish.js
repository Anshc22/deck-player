const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-ui-polish');
const SHOTS = path.join(__dirname, '..', 'output', 'shots-ui-polish');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({
    executablePath: ELECTRON,
    args: ['--user-data-dir=' + PROFILE, '.'],
    cwd: PROJECT,
    timeout: 60000
  });
  const page = await app.firstWindow({ timeout: 60000 });
  const errors = [];
  page.on('pageerror', e => errors.push(String((e && e.message) || e)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1200);

  const desktop = await page.evaluate(() => {
    const header = document.querySelector('header');
    const stage = document.getElementById('stage');
    const chat = document.getElementById('chatPanel');
    const primary = document.querySelector('button.load');
    return {
      stickyHeader: getComputedStyle(header).position === 'sticky',
      headerAligned: getComputedStyle(header).alignItems === 'center',
      noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
      stageHeight: Math.round(stage.getBoundingClientRect().height),
      chatHeight: Math.round(chat.getBoundingClientRect().height),
      primaryHeight: Math.round(primary.getBoundingClientRect().height),
      checkboxSizes: Array.from(document.querySelectorAll('input[type="checkbox"]')).map(el => {
        const style = getComputedStyle(el);
        return Math.round(parseFloat(style.width)) + 'x' + Math.round(parseFloat(style.height));
      }),
      textDim: getComputedStyle(document.body).getPropertyValue('--text-dim').trim()
    };
  });
  check('desktop hierarchy and header polish', desktop.stickyHeader && desktop.headerAligned, JSON.stringify(desktop));
  check('desktop content has no horizontal overflow', desktop.noHorizontalOverflow);
  check('all checkboxes are half-size', desktop.checkboxSizes.length > 0 && desktop.checkboxSizes.every(size => size === '10x10'), JSON.stringify(desktop.checkboxSizes));
  await page.screenshot({ path: path.join(SHOTS, 'desktop-empty.png'), fullPage: true, timeout: 15000 });

  // Keyboard focus must remain visible and legible. Text inputs deliberately
  // use a fill/border shift instead of an outline ring (see CSS), so verify
  // the ring on a button, which is designed to show it.
  await page.focus('#pinToggle');
  const focus = await page.evaluate(() => {
    const el = document.getElementById('pinToggle');
    const cs = getComputedStyle(el);
    return { style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor };
  });
  check('keyboard focus ring is present', focus.style !== 'none' && parseFloat(focus.width) >= 2, JSON.stringify(focus));

  // Responsive window: controls wrap without causing horizontal scroll.
  await page.setViewportSize({ width: 620, height: 720 });
  await page.waitForTimeout(400);
  const narrow = await page.evaluate(() => ({
    noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    urlWidth: Math.round(document.getElementById('urlInput').getBoundingClientRect().width),
    playWidth: Math.round(document.querySelector('button.load').getBoundingClientRect().width),
    headerBottom: Math.round(document.querySelector('header').getBoundingClientRect().bottom)
  }));
  check('narrow layout stays inside window', narrow.noHorizontalOverflow && narrow.urlWidth > 120 && narrow.playWidth > 50, JSON.stringify(narrow));
  await page.screenshot({ path: path.join(SHOTS, 'narrow-empty.png'), fullPage: true, timeout: 15000 });

  await page.setViewportSize({ width: 480, height: 720 });
  await page.waitForTimeout(300);
  const minimum = await page.evaluate(() => ({
    noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    headerBottom: Math.round(document.querySelector('header').getBoundingClientRect().bottom),
    play: document.querySelector('button.load').getBoundingClientRect().width
  }));
  check('minimum-width window remains usable', minimum.noHorizontalOverflow && minimum.play >= 48, JSON.stringify(minimum));
  await page.screenshot({ path: path.join(SHOTS, 'minimum-empty.png'), fullPage: true, timeout: 15000 });

  // Settings search remains sticky while the settings panel scrolls.
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  const stickySearch = await page.evaluate(() => getComputedStyle(document.querySelector('.settings-search-wrap')).position);
  check('settings search is sticky', stickySearch === 'sticky', stickySearch);
  await page.locator('#settingsModal .modal').evaluate(el => { el.scrollTop = 700; });
  await page.waitForTimeout(300);
  const stickyPos = await page.evaluate(() => {
    const wrap = document.querySelector('.settings-search-wrap').getBoundingClientRect();
    const modal = document.querySelector('#settingsModal .modal').getBoundingClientRect();
    return { top: wrap.top, modalTop: modal.top, inside: wrap.top >= modal.top - 1 && wrap.top < modal.bottom };
  });
  check('settings search stays in view while scrolling', stickyPos.inside, JSON.stringify(stickyPos));
  await page.keyboard.press('Escape');

  // Fresh renderer boot/page refresh check to catch stale UI state.
  await page.reload();
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  const refreshed = await page.evaluate(() => ({
    header: !!document.querySelector('header'),
    stage: !!document.getElementById('stage'),
    controls: !!document.getElementById('loadForm'),
    mixer: !!document.getElementById('mixerPanel')
  }));
  check('refresh restores core shell', refreshed.header && refreshed.stage && refreshed.controls && refreshed.mixer, JSON.stringify(refreshed));

  check('no renderer exceptions', errors.length === 0, errors.slice(0, 3).join(' | '));
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== UI POLISH: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
