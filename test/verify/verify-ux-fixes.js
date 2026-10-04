// Light single-slot verification of the latest UX fixes. No media streaming,
// so this stays cheap on RAM.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-ux-fixes');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 180)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- 1. Tooltips must never contain a URL ----
  const tipProbe = await page.evaluate(() => {
    const out = {};
    const el = document.getElementById('favChips');
    // Force a few tooltips through the real bubble and inspect the rendered text.
    const samples = [
      ['layoutToggle', document.getElementById('layoutToggle')],
      ['moreBtn', document.getElementById('moreBtn')],
      ['settingsBtn', document.getElementById('settingsBtn')],
      ['favAddBtn', document.getElementById('favAddBtn')],
      ['urlInput', document.getElementById('urlInput')]
    ];
    for (const [name, node] of samples) {
      if (!node) { out[name] = 'MISSING'; continue; }
      node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
      const tip = document.getElementById('deckFloatTip');
      out[name] = tip && tip.classList.contains('show') ? tip.textContent : '(no tip)';
    }
    return out;
  });
  const tipVals = Object.values(tipProbe);
  const noUrlTips = tipVals.every((t) => !/https?:\/\/|www\./i.test(String(t)));
  check('tooltips contain no URLs', noUrlTips, JSON.stringify(tipProbe).slice(0, 200));

  // Direct unit check of the sanitizer through a real URL-bearing tooltip.
  const urlTip = await page.evaluate(() => {
    const el = document.getElementById('favAddBtn');
    el.setAttribute('data-tip', 'https://open.spotify.com/playlist/abc123 — drag to slot or queue');
    el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
    const tip = document.getElementById('deckFloatTip');
    return tip ? tip.textContent : '';
  });
  check('URL stripped from a URL-bearing tooltip', !/https?:\/\//i.test(urlTip) && urlTip.length > 0, JSON.stringify(urlTip));

  // ---- 2. Tick / cross must not overlap card text ----
  // Seed a resume point so real continue cards render (no media streaming).
  await page.evaluate(() => {
    const u = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
    localStorage.setItem('deck_resume_v1', JSON.stringify({ [u]: { t: 65, ts: Date.now(), label: 'Overlay check', dur: 600 } }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(700);
    const n = await page.evaluate(() => document.querySelectorAll('.continue-card').length);
    if (n > 0) break;
  }
  const cardProbe = await page.evaluate(() => {
    const cards = document.querySelectorAll('.continue-card');
    if (!cards.length) return { cards: 0 };
    const c = cards[0];
    const head = c.querySelector('.cc-head');
    const x = c.querySelector('.cc-x');
    const done = c.querySelector('.cc-done');
    const pr = head ? parseFloat(getComputedStyle(head).paddingRight) || 0 : 0;
    const overlaps = (() => {
      let bad = false;
      [x, done].forEach((btn) => {
        if (!btn) return;
        const b = btn.getBoundingClientRect();
        const lab = c.querySelector('.cc-label');
        if (!lab) return;
        const l = lab.getBoundingClientRect();
        if (b.left < l.right - 1 && b.right > l.left + 1 && b.top < l.bottom - 1 && b.bottom > l.top + 1) bad = true;
      });
      return bad;
    })();
    return { cards: cards.length, padRight: pr, overlaps };
  });
  check('continue cards reserve room for tick/cross', cardProbe.cards > 0 && cardProbe.padRight >= 40 && !cardProbe.overlaps, JSON.stringify(cardProbe));

  // ---- 3. Layout uses the side space ----
  await page.setViewportSize({ width: 2200, height: 1000 }).catch(() => {});
  await page.waitForTimeout(500);
  const layout = await page.evaluate(() => {
    const deck = document.querySelector('.deck');
    const chat = document.querySelector('.chat-panel');
    return {
      deckW: deck ? Math.round(deck.getBoundingClientRect().width) : 0,
      maxW: deck ? getComputedStyle(deck).maxWidth : '',
      chatW: chat ? Math.round(chat.getBoundingClientRect().width) : 0,
      overflow: document.documentElement.scrollWidth - window.innerWidth
    };
  });
  check('shell widens on a wide window', layout.deckW >= 2000, JSON.stringify(layout));
  check('no horizontal overflow at 2200px', layout.overflow <= 1, 'overflow=' + layout.overflow);

  // ---- 4. Deck child window must be reported as "child", not "background" ----
  const bridge = await page.evaluate(() => typeof window.deck.onChildWindow === 'function');
  check('preload exposes onChildWindow bridge', bridge === true);

  await page.evaluate(() => {
    window.__childEvents = [];
    if (window.deck && window.deck.onChildWindow) window.deck.onChildWindow((d) => window.__childEvents.push(d));
  });
  await page.evaluate(() => window.deck.openChatWindow({ html: '<!DOCTYPE html><body style="background:#111;color:#eee">chat</body>' }));
  await page.waitForTimeout(1500);
  const openedState = await page.evaluate(() => (window.__childEvents || []).map((e) => !!e.open));
  check('opening a Deck child window reports open:true', openedState.indexOf(true) >= 0, JSON.stringify(openedState));
  await page.evaluate(() => window.deck.closeChatWindow());
  await page.waitForTimeout(1500);
  const closedState = await page.evaluate(() => (window.__childEvents || []).map((e) => !!e.open));
  check('closing it reports open:false', closedState.indexOf(false) >= 0, JSON.stringify(closedState));

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-UX-FIXES: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
