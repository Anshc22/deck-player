// Offline verify: slot right-click menu + YouTube comment URL preview.
// Usage: node test/verify/verify-slotctx-ytclink.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-slotctx-ytclink';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'slotctx-ytclink');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + String(detail).slice(0, 300) : ''));
}
const YT = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- 1. Slot context menu ----
  const YT1 = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
  await page.evaluate((u) => window.__deck25.loadSlot(u, 0), YT1);
  await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] iframe'), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1000);
  const menuText = await page.evaluate(() => {
    const fr = document.querySelector('.screen-frame[data-slot="0"]');
    if (!fr) return 'no-frame';
    const r = fr.getBoundingClientRect();
    fr.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }));
    const m = document.querySelector('.deck-ctx-menu');
    return m ? m.innerText : 'no-menu';
  });
  for (const item of ['Play this in another slot', 'Reload slot 1', 'Mute / unmute slot 1', 'Make slot 1 active', 'Screenshot slot 1', 'Open in browser', 'Close slot 1', 'Copy link']) {
    check('slot menu has "' + item + '"', menuText.includes(item), menuText.slice(0, 200));
  }
  // Mirror submenu -> Slot 2 gets the same video.
  const mirror = await page.evaluate(() => {
    const mirBtn = Array.from(document.querySelectorAll('.deck-ctx-menu .ctx-item')).find(b => b.textContent.includes('Play this in another slot'));
    if (!mirBtn) return 'no-mirror-btn';
    mirBtn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    const sub = document.querySelector('.deck-ctx-menu.ctx-submenu');
    if (!sub) return 'no-submenu';
    return Array.from(sub.querySelectorAll('.ctx-item')).map(b => b.textContent).join(' | ').slice(0, 200);
  });
  check('mirror submenu lists remaining slots', /Slot 2/.test(mirror) && /Slot 9/.test(mirror) && !/Slot 1 /.test(mirror), mirror);
  await page.locator('.deck-ctx-menu.ctx-submenu .ctx-item', { hasText: 'Slot 2' }).first().click();
  await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="1"] iframe'), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);
  const slot1Media = await page.evaluate((u) => {
    const fr = document.querySelector('.screen-frame[data-slot="1"] iframe');
    if (!fr) return 'empty';
    return /jNQXAC9IVRw/.test(fr.src) ? 'same-video' : 'other-video:' + fr.src.slice(0, 80);
  }, YT1);
  check('mirror plays same video in slot 2', slot1Media === 'same-video', slot1Media);
  await page.screenshot({ path: path.join(OUT, 'slot-menu.png') }).catch(() => {});
  await page.keyboard.press('Escape');

  // ---- 2. YouTube comment URL preview ----
  await page.evaluate((u) => window.__deck25.commentsOpen(u), YT);
  await page.waitForTimeout(2500);
  await page.evaluate((u) => window.__deck25.commentsInject(u, 'Check open.spotify.com/show/00T4qHBsTe8gfLDICRit7s and https://example.com/x at 1:23'), YT);
  await page.waitForTimeout(800);
  const linkInfo = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('#ytcModal .ytc-text a.chat-link'));
    return links.map(a => a.getAttribute('data-url'));
  });
  check('bare spotify URL becomes preview link', linkInfo.includes('https://open.spotify.com/show/00T4qHBsTe8gfLDICRit7s'), JSON.stringify(linkInfo));
  check('https URL becomes preview link', linkInfo.includes('https://example.com/x'), JSON.stringify(linkInfo));
  const tsKept = await page.evaluate(() => !!document.querySelector('#ytcModal .ytc-text .ytc-ts[data-t="83"]'));
  check('timestamp button still works', tsKept);
  await page.screenshot({ path: path.join(OUT, 'comments-links.png') }).catch(() => {});
  // Hover -> preview pane (accepts title or graceful error).
  const sel = '#ytcModal .ytc-text a.chat-link';
  await page.hover(sel).catch(() => {});
  let prev = null;
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(1200);
    await page.hover(sel).catch(() => {});
    prev = await page.evaluate(() => {
      const el = document.getElementById('linkPreview');
      if (!el || el.style.display === 'none') return null;
      return { title: (el.querySelector('.lp-title') || {}).textContent || null, host: (el.querySelector('.lp-host') || {}).textContent || null, err: (el.querySelector('.lp-error') || {}).textContent || null };
    });
    if (prev && (prev.title || prev.err)) break;
  }
  check('comment link hover shows preview pane', !!prev && (!!prev.title || !!prev.err), JSON.stringify(prev));
  await page.screenshot({ path: path.join(OUT, 'comments-preview.png') }).catch(() => {});
  // Click -> no in-app navigation, still one window.
  const before = page.url();
  await page.click(sel, { force: true }).catch(() => {});
  await page.waitForTimeout(1500);
  check('comment link click does not navigate deck', page.url() === before && app.windows().length === 1, 'same=' + (page.url() === before) + ' wins=' + app.windows().length);

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-SLOTCTX-YTCLINK: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
